import * as XLSX from 'xlsx';
import jsPDF from 'jspdf';
import autoTable from 'jspdf-autotable';
import type {
  RoomEnvironment,
  ServiceItem,
  WireFormulaParams,
  WireMeasurement,
} from '../types';
import { uid } from './db';

export interface InitialWireQuantities {
  origem: 'laudo' | 'planilha' | 'nenhum';
  origemLabel: string;
  arquivo?: string;
  m15: number;
  m25: number;
  m40: number;
  totalM: number;
  unit15: number;
  unit25: number;
  unit40: number;
  custo15: number;
  custo25: number;
  custo40: number;
  custoTotal: number;
  remocaoM: number;
  eletrodutoM: number;
}

/**
 * Detecta se os ambientes da UH ainda são os 6 cômodos padrão fixos
 * gerados antes da leitura automática das áreas do PDF (total 40,40 m²).
 */
export function ehCroquiPadrao(ambientes: RoomEnvironment[]): boolean {
  if (!ambientes || ambientes.length !== 6) return false;
  const areaTotal = ambientes.reduce((acc, a) => acc + a.largura * a.comprimento, 0);
  const temSala = ambientes.some(
    (a) =>
      a.nome.toUpperCase().includes('SALA DE ESTAR') &&
      Math.abs(a.largura * a.comprimento - 11.2) <= 0.05
  );
  const temWcPadrao = ambientes.some(
    (a) =>
      a.ehBanheiro &&
      Math.abs(a.largura - 1.4) <= 0.02 &&
      Math.abs(a.comprimento - 2.0) <= 0.02
  );
  return Math.abs(areaTotal - 40.4) <= 0.2 && temSala && temWcPadrao;
}

function classificarCaboPorCodigoOuDesc(
  codigo: string,
  descricao: string
): '15' | '25' | '40' | 'remocao' | 'eletroduto' | null {
  const cod = String(codigo || '').trim().toUpperCase();
  const desc = String(descricao || '')
    .normalize('NFKD')
    .replace(/[\u0300-\u036f]/g, '')
    .toUpperCase();

  if (cod === '104792' || (desc.includes('REMOCAO') && desc.includes('CABO'))) {
    return 'remocao';
  }
  if (cod === '91834' || desc.includes('ELETRODUTO')) {
    return 'eletroduto';
  }

  // Ignora serviços de remoção, ponto paramétrico ou luminária
  if (desc.includes('REMOCAO') || desc.includes('COMPOSICAO PARAMETRICA')) {
    return null;
  }

  if (cod === '91924' || cod === '91925') return '15';
  if (cod === '91926') return '25';
  if (['91927', '91928', '91929', '91930', '91932'].includes(cod)) return '40';

  if (desc.includes('CABO') || desc.includes('FIO')) {
    if (/\b1[.,]5\s*MM/.test(desc)) return '15';
    if (/\b2[.,]5\s*MM/.test(desc)) return '25';
    if (/\b(?:4[.,]0|6[.,]0|4|6)\s*MM/.test(desc)) return '40';
  }

  return null;
}

/**
 * Extrai os quantitativos iniciais de cabos elétricos diretamente dos itens
 * já lidos do laudo PDF da UH (Morar Bem PE).
 */
export function extrairQuantitativoFiosDosItens(
  itens: ServiceItem[],
  params: WireFormulaParams,
  nomeArquivo?: string,
  tipoOrigem: 'pdf' | 'os_excel' = 'pdf'
): InitialWireQuantities {
  let m15 = 0;
  let m25 = 0;
  let m40 = 0;
  let custo15 = 0;
  let custo25 = 0;
  let custo40 = 0;
  let unit15 = params.precoMetro15;
  let unit25 = params.precoMetro25;
  let unit40 = params.precoMetro40;
  let remocaoM = 0;
  let eletrodutoM = 0;

  for (const it of itens) {
    const tipo = classificarCaboPorCodigoOuDesc(it.codigoSinapi, it.descricao);
    if (tipo === '15') {
      m15 += it.quantidade;
      custo15 += it.valorTotal;
      if (it.valorUnitario > 0) unit15 = it.valorUnitario;
    } else if (tipo === '25') {
      m25 += it.quantidade;
      custo25 += it.valorTotal;
      if (it.valorUnitario > 0) unit25 = it.valorUnitario;
    } else if (tipo === '40') {
      m40 += it.quantidade;
      custo40 += it.valorTotal;
      if (it.valorUnitario > 0) unit40 = it.valorUnitario;
    } else if (tipo === 'remocao') {
      remocaoM += it.quantidade;
    } else if (tipo === 'eletroduto') {
      eletrodutoM += it.quantidade;
    }
  }

  const totalM = Number((m15 + m25 + m40).toFixed(2));
  const custoTotal = Number((custo15 + custo25 + custo40).toFixed(2));
  const encontrou = totalM > 0;
  const labelBase =
    tipoOrigem === 'os_excel' ? 'Planilha OS Excel' : 'Laudo PDF';

  return {
    origem: encontrou ? (tipoOrigem === 'os_excel' ? 'planilha' : 'laudo') : 'nenhum',
    origemLabel: encontrou
      ? `Extraído de ${labelBase}${nomeArquivo ? ` (${nomeArquivo})` : ''}`
      : `Nenhum cabo elétrico identificado em ${labelBase} desta UH`,
    arquivo: nomeArquivo,
    m15: Number(m15.toFixed(2)),
    m25: Number(m25.toFixed(2)),
    m40: Number(m40.toFixed(2)),
    totalM,
    unit15: Number(unit15.toFixed(2)),
    unit25: Number(unit25.toFixed(2)),
    unit40: Number(unit40.toFixed(2)),
    custo15: Number(custo15.toFixed(2)),
    custo25: Number(custo25.toFixed(2)),
    custo40: Number(custo40.toFixed(2)),
    custoTotal,
    remocaoM: Number(remocaoM.toFixed(2)),
    eletrodutoM: Number(eletrodutoM.toFixed(2)),
  };
}

function parseNumeroPlanilha(val: unknown): number {
  if (typeof val === 'number') return Number.isFinite(val) ? val : 0;
  if (val === null || val === undefined) return 0;
  let s = String(val)
    .replace(/R\$/gi, '')
    .replace(/\b(?:M²|M2|M³|M3|UN|UND|M)\b/gi, '')
    .replace(/\s+/g, '')
    .trim();
  if (!s || s === '-' || s === '--') return 0;
  if (s.includes(',') && s.includes('.')) {
    s = s.replace(/\./g, '').replace(',', '.');
  } else if (s.includes(',')) {
    s = s.replace(',', '.');
  }
  const n = Number.parseFloat(s);
  return Number.isFinite(n) ? n : 0;
}

/**
 * Lê os quantitativos iniciais de cabos (1,5 / 2,5 / 4,0-6,0 mm²) de uma planilha
 * Excel/CSV (.xlsx, .xls, .csv) — compatível com OTIMIZADOR_*.xlsx, laudos individuais
 * (ex.: QAC_UO2_LE_...xlsx) e planilhas orçamentárias com múltiplas abas.
 */
export async function importarQuantitativoFiosPlanilha(
  file: File,
  params: WireFormulaParams
): Promise<InitialWireQuantities> {
  const buf = await file.arrayBuffer();
  const wb = XLSX.read(buf, { type: 'array', cellDates: false });

  // Priorizar aba LAUDO_ORIGINAL se existir (evita ler BANCO_SERVICOS como itens da obra)
  const orderedSheets = [...wb.SheetNames].sort((a, b) => {
    const score = (n: string) => {
      const u = n.toUpperCase();
      if (u.includes('LAUDO_ORIGINAL') || u.includes('ORCAMENTO')) return 0;
      if (u.includes('COMPLEMENTO')) return 1;
      if (u.includes('BANCO') || u.includes('MEMORIA')) return 9;
      return 2;
    };
    return score(a) - score(b);
  });

  let m15 = 0;
  let m25 = 0;
  let m40 = 0;
  let custo15 = 0;
  let custo25 = 0;
  let custo40 = 0;
  let unit15 = params.precoMetro15;
  let unit25 = params.precoMetro25;
  let unit40 = params.precoMetro40;
  let remocaoM = 0;
  let eletrodutoM = 0;

  for (const sheetName of orderedSheets) {
    const upperName = sheetName.toUpperCase();
    if (upperName.includes('BANCO_PRECO') || upperName.includes('BANCO_SERVICO')) {
      continue;
    }

    const ws = wb.Sheets[sheetName];
    const rows = XLSX.utils.sheet_to_json<unknown[]>(ws, { header: 1, defval: '' });
    if (rows.length === 0) continue;

    // Detectar colunas de código, descrição, quantidade, unitário e total
    let colCod = -1;
    let colDesc = -1;
    let colQtd = -1;
    let colUnit = -1;
    let colTot = -1;
    let startRow = 0;

    for (let r = 0; r < Math.min(30, rows.length); r++) {
      const normRow = (rows[r] || []).map((c) =>
        String(c || '')
          .normalize('NFKD')
          .replace(/[\u0300-\u036f]/g, '')
          .toLowerCase()
          .trim()
      );
      const foundCod = normRow.findIndex((c) => c.includes('sinapi') || c.includes('codigo') || c === 'cod' || c === 'cod.');
      const foundDesc = normRow.findIndex((c) => c.includes('descri') || c.includes('servico') || c.includes('discrimin'));
      const foundQtd = normRow.findIndex((c) => c.includes('qtd') || c.includes('quant'));
      if ((foundCod >= 0 || foundDesc >= 0) && foundQtd >= 0) {
        colCod = foundCod;
        colDesc = foundDesc;
        colQtd = foundQtd;
        colUnit = normRow.findIndex((c) => c.includes('unit'));
        colTot = normRow.findIndex((c) => c.includes('total'));
        startRow = r + 1;
        break;
      }
    }

    for (let r = startRow; r < rows.length; r++) {
      const row = rows[r] || [];
      const rowText = row.map((c) => String(c ?? '')).join(' ');
      if (!rowText.trim()) continue;

      const codCell = colCod >= 0 ? String(row[colCod] ?? '').trim() : '';
      const descCell = colDesc >= 0 ? String(row[colDesc] ?? '').trim() : rowText;
      const codMatch = (codCell || rowText).match(/\b(91924|91925|91926|91927|91928|91929|91930|91932|104792|91834)\b/);
      const tipo = classificarCaboPorCodigoOuDesc(
        codMatch?.[1] || codCell,
        descCell
      );
      if (!tipo) continue;

      let qtd = colQtd >= 0 ? parseNumeroPlanilha(row[colQtd]) : 0;
      let unit = colUnit >= 0 ? parseNumeroPlanilha(row[colUnit]) : 0;
      let tot = colTot >= 0 ? parseNumeroPlanilha(row[colTot]) : 0;

      // Fallback se não achou cabeçalho de coluna
      if (qtd <= 0 && colQtd < 0) {
        const nums = row
          .map((c) => parseNumeroPlanilha(c))
          .filter((n) => n > 0 && n < 5000);
        if (nums.length > 0) qtd = nums[0];
        if (nums.length >= 2) unit = nums[1];
        if (nums.length >= 3) tot = nums[2];
      }
      if (qtd <= 0 || qtd > 5000) continue;
      if (tot <= 0 && unit > 0) tot = Number((qtd * unit).toFixed(2));

      if (tipo === '15') {
        m15 += qtd;
        custo15 += tot;
        if (unit > 0) unit15 = unit;
      } else if (tipo === '25') {
        m25 += qtd;
        custo25 += tot;
        if (unit > 0) unit25 = unit;
      } else if (tipo === '40') {
        m40 += qtd;
        custo40 += tot;
        if (unit > 0) unit40 = unit;
      } else if (tipo === 'remocao') {
        remocaoM += qtd;
      } else if (tipo === 'eletroduto') {
        eletrodutoM += qtd;
      }
    }

    // Se já encontrou cabos na primeira aba prioritária, não soma abas secundárias para evitar duplicação
    if (m15 + m25 + m40 > 0) break;
  }

  if (custo15 === 0 && m15 > 0) custo15 = m15 * unit15;
  if (custo25 === 0 && m25 > 0) custo25 = m25 * unit25;
  if (custo40 === 0 && m40 > 0) custo40 = m40 * unit40;

  const totalM = Number((m15 + m25 + m40).toFixed(2));
  const custoTotal = Number((custo15 + custo25 + custo40).toFixed(2));

  return {
    origem: totalM > 0 ? 'planilha' : 'nenhum',
    origemLabel:
      totalM > 0
        ? `Importado da planilha: ${file.name}`
        : `Nenhum cabo 1,5/2,5/4,0 mm² encontrado em ${file.name}`,
    arquivo: file.name,
    m15: Number(m15.toFixed(2)),
    m25: Number(m25.toFixed(2)),
    m40: Number(m40.toFixed(2)),
    totalM,
    unit15: Number(unit15.toFixed(2)),
    unit25: Number(unit25.toFixed(2)),
    unit40: Number(unit40.toFixed(2)),
    custo15: Number(custo15.toFixed(2)),
    custo25: Number(custo25.toFixed(2)),
    custo40: Number(custo40.toFixed(2)),
    custoTotal,
    remocaoM: Number(remocaoM.toFixed(2)),
    eletrodutoM: Number(eletrodutoM.toFixed(2)),
  };
}

export interface WireCalculationResult {
  // Teórico (antes da calibração histórica)
  teorico15: number;
  teorico25: number;
  teorico40: number;
  teoricoTotal: number;
  // Calibrado (com K e b aprendidos das medições anteriores)
  calibrado15: number;
  calibrado25: number;
  calibrado40: number;
  calibradoTotal: number;
  // Custo estimado em material (R$)
  custoTeorico: number;
  custoCalibrado: number;
  // Detalhamento por cômodo
  detalhesComodos: Array<{
    nome: string;
    areaM2: number;
    perimetroM: number;
    m15: number;
    m25: number;
    m40: number;
  }>;
  totaisGeometricos: {
    areaTotalM2: number;
    pontosLuz: number;
    interruptores: number;
    tomadas10a: number;
    tomadas20a: number;
    chuveiros: number;
  };
}

export function calcularFiosPorCroqui(
  ambientes: RoomEnvironment[],
  params: WireFormulaParams
): WireCalculationResult {
  const perdaMult = 1 + Math.max(0, params.fatorPerdaPct) / 100;
  let total15Base = 0;
  let total25Base = 0;
  let total40Base = 0;

  let areaTotalM2 = 0;
  let pontosLuz = 0;
  let interruptores = 0;
  let tomadas10a = 0;
  let tomadas20a = 0;
  let chuveiros = 0;

  const detalhesComodos = ambientes.map((amb) => {
    const L = Math.max(0.5, amb.largura);
    const C = Math.max(0.5, amb.comprimento);
    const H = Math.max(2.0, amb.peDireito);
    const area = Number((L * C).toFixed(2));
    const perimetro = 2 * (L + C);
    const distQdc = Math.max(1.0, amb.distanciaQdcM || Math.sqrt(area) * 1.4);
    const isUmida =
      amb.ehBanheiro ||
      amb.nome.toUpperCase().includes('COZINHA') ||
      amb.nome.toUpperCase().includes('SERVI');

    areaTotalM2 += area;
    pontosLuz += amb.pontosLuz;
    interruptores += amb.interruptores;
    tomadas10a += amb.tomadas10a;
    tomadas20a += amb.tomadas20a;
    chuveiros += amb.pontoChuveiro;

    // 1) Circuito Iluminação (1,5 mm²): trecho horizontal + descida interruptor + folgas
    let m15 = 0;
    if (amb.pontosLuz > 0 || amb.interruptores > 0) {
      const horizIlum =
        (distQdc * 0.45 + perimetro * 0.22 * params.fatorPerimetroComodo) *
        params.fatorRotaHorizontal;
      const vertInt =
        amb.interruptores * Math.max(0.5, H - params.alturaInterruptor);
      const vertLuz = amb.pontosLuz * 0.2;
      const folgas15 = (amb.pontosLuz + amb.interruptores) * params.folgaPontoM;
      m15 =
        (horizIlum + vertInt + vertLuz) * params.condutoresIluminacao + folgas15;
      m15 *= perdaMult;
    }

    // 2) Circuito Tomadas TUG/TUE cozinha (2,5 mm²): trecho QDC + perimetral + descidas
    const totalTomadas = amb.tomadas10a + amb.tomadas20a;
    let m25 = 0;
    if (totalTomadas > 0) {
      const alturaTomada = isUmida
        ? params.alturaTomadaMedia
        : params.alturaTomadaBaixa;
      const horizTom =
        (distQdc * 0.72 + perimetro * params.fatorPerimetroComodo) *
        params.fatorRotaHorizontal;
      const descida = Math.max(0.4, H - alturaTomada);
      const vertTom = totalTomadas * descida;
      const folgas25 = totalTomadas * params.folgaPontoM;
      m25 = (horizTom + vertTom) * params.condutoresTomada + folgas25;
      m25 *= perdaMult;
    }

    // 3) Circuito Chuveiro / Alta Potência (4,0 / 6,0 mm²): circuito dedicado do QDC
    let m40 = 0;
    if (amb.pontoChuveiro > 0) {
      const horizChuv = distQdc * params.fatorRotaHorizontal;
      const vertChuv =
        Math.max(0.5, H - params.alturaChuveiro) +
        Math.max(0.8, H - 1.5); // descida chuveiro + subida QDC
      const folgas40 = amb.pontoChuveiro * (params.folgaPontoM + 0.25);
      m40 =
        amb.pontoChuveiro *
        ((horizChuv + vertChuv) * params.condutoresChuveiro + folgas40);
      m40 *= perdaMult;
    }

    total15Base += m15;
    total25Base += m25;
    total40Base += m40;

    return {
      nome: amb.nome,
      areaM2: area,
      perimetroM: Number(perimetro.toFixed(2)),
      m15: Number(m15.toFixed(1)),
      m25: Number(m25.toFixed(1)),
      m40: Number(m40.toFixed(1)),
    };
  });

  // Reserva técnica no QDC (por circuito principal)
  const teorico15 = Number(
    (total15Base + (pontosLuz > 0 ? params.reservaQdcM * params.condutoresIluminacao : 0)).toFixed(1)
  );
  const teorico25 = Number(
    (
      total25Base +
      (tomadas10a + tomadas20a > 0
        ? params.reservaQdcM * params.condutoresTomada * (tomadas20a > 0 ? 1.5 : 1)
        : 0)
    ).toFixed(1)
  );
  const teorico40 = Number(
    (total40Base + (chuveiros > 0 ? params.reservaQdcM * params.condutoresChuveiro : 0)).toFixed(1)
  );

  // Aplicação do fator de calibração histórica: M_cal = max(0, M_teo * K + b)
  const calibrado15 = Number(Math.max(0, teorico15 * params.k15 + params.b15).toFixed(1));
  const calibrado25 = Number(Math.max(0, teorico25 * params.k25 + params.b25).toFixed(1));
  const calibrado40 = Number(Math.max(0, teorico40 * params.k40 + params.b40).toFixed(1));

  const teoricoTotal = Number((teorico15 + teorico25 + teorico40).toFixed(1));
  const calibradoTotal = Number((calibrado15 + calibrado25 + calibrado40).toFixed(1));

  const custoTeorico = Number(
    (
      teorico15 * params.precoMetro15 +
      teorico25 * params.precoMetro25 +
      teorico40 * params.precoMetro40
    ).toFixed(2)
  );
  const custoCalibrado = Number(
    (
      calibrado15 * params.precoMetro15 +
      calibrado25 * params.precoMetro25 +
      calibrado40 * params.precoMetro40
    ).toFixed(2)
  );

  return {
    teorico15,
    teorico25,
    teorico40,
    teoricoTotal,
    calibrado15,
    calibrado25,
    calibrado40,
    calibradoTotal,
    custoTeorico,
    custoCalibrado,
    detalhesComodos,
    totaisGeometricos: {
      areaTotalM2: Number(areaTotalM2.toFixed(2)),
      pontosLuz,
      interruptores,
      tomadas10a,
      tomadas20a,
      chuveiros,
    },
  };
}

export interface CalibrationGaugeStats {
  gauge: '1.5' | '2.5' | '4.0';
  label: string;
  count: number;
  metodo: 'regressao' | 'razao' | 'sem_dados';
  suggestedK: number;
  suggestedB: number;
  ratioMedio: number;
  mapeOrcadoPct: number;
  mapeTeoricoPct: number;
  mapeCalibradoPct: number;
  rmseCalibrado: number;
  r2: number;
}

export interface CalibrationReport {
  amostrasValidas: number;
  gauges: CalibrationGaugeStats[];
  erroMedioOrcadoGeralPct: number;
  erroMedioTeoricoGeralPct: number;
  erroMedioCalibradoGeralPct: number;
  reducaoErroPct: number;
  reducaoSobreTeoricoPct: number;
  totalOrcadoM: number;
  totalTeoricoM: number;
  totalCalibradoSugeridoM: number;
  totalExecutadoM: number;
}

function fitGauge(
  pairs: Array<{ orcado: number; teorico: number; executado: number }>,
  gauge: '1.5' | '2.5' | '4.0',
  label: string
): CalibrationGaugeStats {
  const valid = pairs.filter((p) => p.teorico > 0 && p.executado > 0);
  const n = valid.length;
  if (n === 0) {
    return {
      gauge,
      label,
      count: 0,
      metodo: 'sem_dados',
      suggestedK: 1,
      suggestedB: 0,
      ratioMedio: 1,
      mapeOrcadoPct: 0,
      mapeTeoricoPct: 0,
      mapeCalibradoPct: 0,
      rmseCalibrado: 0,
      r2: 0,
    };
  }

  // Razão média ponderada (sum executado / sum teorico) — muito estável para amostras pequenas
  const sumTeo = valid.reduce((a, p) => a + p.teorico, 0);
  const sumExec = valid.reduce((a, p) => a + p.executado, 0);
  const ratioMedio = sumTeo > 0 ? sumExec / sumTeo : 1;

  let k = ratioMedio;
  let b = 0;
  let metodo: 'regressao' | 'razao' = 'razao';

  // Regressão linear simples se houver >= 4 medições com variância suficiente
  if (n >= 4) {
    const meanX = sumTeo / n;
    const meanY = sumExec / n;
    let num = 0;
    let den = 0;
    for (const p of valid) {
      num += (p.teorico - meanX) * (p.executado - meanY);
      den += (p.teorico - meanX) ** 2;
    }
    if (den > 1e-3) {
      const slope = num / den;
      const intercept = meanY - slope * meanX;
      // Limitar slope para evitar overfitting absurdo em amostras pequenas
      if (slope >= 0.5 && slope <= 2.2) {
        k = slope;
        b = Math.max(-25, Math.min(40, intercept));
        metodo = 'regressao';
      }
    }
  }

  const mape = (errs: number[]) =>
    errs.length ? (errs.reduce((a, e) => a + e, 0) / errs.length) * 100 : 0;

  const errsOrc = valid
    .filter((p) => p.orcado > 0)
    .map((p) => Math.abs(p.executado - p.orcado) / p.executado);
  const errsTeo = valid.map((p) => Math.abs(p.executado - p.teorico) / p.executado);
  const errsCal = valid.map((p) => {
    const pred = Math.max(0, p.teorico * k + b);
    return Math.abs(p.executado - pred) / p.executado;
  });

  const sqErrs = valid.map((p) => {
    const pred = Math.max(0, p.teorico * k + b);
    return (p.executado - pred) ** 2;
  });
  const rmseCalibrado = Math.sqrt(sqErrs.reduce((a, e) => a + e, 0) / n);

  const meanY = sumExec / n;
  const ssTot = valid.reduce((a, p) => a + (p.executado - meanY) ** 2, 0);
  const ssRes = sqErrs.reduce((a, e) => a + e, 0);
  const r2 = ssTot > 0 ? Math.max(0, 1 - ssRes / ssTot) : n > 0 ? 1 : 0;

  return {
    gauge,
    label,
    count: n,
    metodo,
    suggestedK: Number(k.toFixed(3)),
    suggestedB: Number(b.toFixed(1)),
    ratioMedio: Number(ratioMedio.toFixed(3)),
    mapeOrcadoPct: Number(mape(errsOrc).toFixed(1)),
    mapeTeoricoPct: Number(mape(errsTeo).toFixed(1)),
    mapeCalibradoPct: Number(mape(errsCal).toFixed(1)),
    rmseCalibrado: Number(rmseCalibrado.toFixed(1)),
    r2: Number(r2.toFixed(3)),
  };
}

export function analisarCalibracaoHistorica(
  history: WireMeasurement[]
): CalibrationReport {
  const g15 = fitGauge(
    history.map((m) => ({
      orcado: m.orcado15,
      teorico: m.teorico15,
      executado: m.executado15,
    })),
    '1.5',
    '1,5 mm² (Iluminação)'
  );
  const g25 = fitGauge(
    history.map((m) => ({
      orcado: m.orcado25,
      teorico: m.teorico25,
      executado: m.executado25,
    })),
    '2.5',
    '2,5 mm² (Tomadas)'
  );
  const g40 = fitGauge(
    history.map((m) => ({
      orcado: m.orcado40,
      teorico: m.teorico40,
      executado: m.executado40,
    })),
    '4.0',
    '4,0/6,0 mm² (Chuveiro/TUE)'
  );

  const validTotal = history.filter(
    (m) => m.executado15 + m.executado25 + m.executado40 > 0
  );

  let totalOrcadoM = 0;
  let totalTeoricoM = 0;
  let totalCalibradoSugeridoM = 0;
  let totalExecutadoM = 0;

  let sumErrOrc = 0;
  let countOrc = 0;
  let sumErrTeo = 0;
  let sumErrCal = 0;

  for (const m of validTotal) {
    const orc = m.orcado15 + m.orcado25 + m.orcado40;
    const teo = m.teorico15 + m.teorico25 + m.teorico40;
    const exec = m.executado15 + m.executado25 + m.executado40;
    const pred =
      Math.max(0, m.teorico15 * g15.suggestedK + g15.suggestedB) +
      Math.max(0, m.teorico25 * g25.suggestedK + g25.suggestedB) +
      Math.max(0, m.teorico40 * g40.suggestedK + g40.suggestedB);

    totalOrcadoM += orc;
    totalTeoricoM += teo;
    totalCalibradoSugeridoM += pred;
    totalExecutadoM += exec;

    if (orc > 0) {
      sumErrOrc += Math.abs(exec - orc) / exec;
      countOrc += 1;
    }
    if (teo > 0) {
      sumErrTeo += Math.abs(exec - teo) / exec;
    }
    sumErrCal += Math.abs(exec - pred) / exec;
  }

  const avgErrOrc = countOrc > 0 ? (sumErrOrc / countOrc) * 100 : 0;
  const avgErrTeo =
    validTotal.length > 0 ? (sumErrTeo / validTotal.length) * 100 : 0;
  const avgErrCal =
    validTotal.length > 0 ? (sumErrCal / validTotal.length) * 100 : 0;

  const reducao = avgErrOrc > 0 ? Math.max(0, avgErrOrc - avgErrCal) : 0;
  const reducaoTeo = avgErrTeo > 0 ? Math.max(0, avgErrTeo - avgErrCal) : 0;

  return {
    amostrasValidas: validTotal.length,
    gauges: [g15, g25, g40],
    erroMedioOrcadoGeralPct: Number(avgErrOrc.toFixed(1)),
    erroMedioTeoricoGeralPct: Number(avgErrTeo.toFixed(1)),
    erroMedioCalibradoGeralPct: Number(avgErrCal.toFixed(1)),
    reducaoErroPct: Number(reducao.toFixed(1)),
    reducaoSobreTeoricoPct: Number(reducaoTeo.toFixed(1)),
    totalOrcadoM: Number(totalOrcadoM.toFixed(1)),
    totalTeoricoM: Number(totalTeoricoM.toFixed(1)),
    totalCalibradoSugeridoM: Number(totalCalibradoSugeridoM.toFixed(1)),
    totalExecutadoM: Number(totalExecutadoM.toFixed(1)),
  };
}

export function gerarExemplosCalibracaoFios(): WireMeasurement[] {
  const now = new Date().toISOString();
  const base = [
    { selo: 'EXEMPLO-QD01-UH01', nucleo: 'Cabo Gato', mun: 'Olinda', area: 38.4, comodos: 5, luz: 5, tom: 12, o15: 55, o25: 90, o40: 22, t15: 62, t25: 108, t40: 24, e15: 76, e25: 132, e40: 28, data: '2026-09-12' },
    { selo: 'EXEMPLO-QD01-UH04', nucleo: 'Cabo Gato', mun: 'Olinda', area: 42.1, comodos: 6, luz: 6, tom: 15, o15: 62, o25: 105, o40: 24, t15: 71, t25: 124, t40: 27, e15: 86, e25: 151, e40: 31, data: '2026-09-25' },
    { selo: 'EXEMPLO-QD02-UH07', nucleo: 'Dois Irmãos 02', mun: 'Recife', area: 46.5, comodos: 6, luz: 6, tom: 16, o15: 70, o25: 112, o40: 26, t15: 78, t25: 136, t40: 29, e15: 95, e25: 166, e40: 34, data: '2026-10-08' },
    { selo: 'EXEMPLO-QD03-UH02', nucleo: 'Primavera 01', mun: 'Recife', area: 34.8, comodos: 5, luz: 5, tom: 11, o15: 50, o25: 82, o40: 20, t15: 57, t25: 98, t40: 22, e15: 69, e25: 119, e40: 25, data: '2026-10-19' },
    { selo: 'EXEMPLO-QD04-UH09', nucleo: 'Jardim São Paulo', mun: 'Recife', area: 50.2, comodos: 7, luz: 7, tom: 18, o15: 75, o25: 120, o40: 28, t15: 84, t25: 148, t40: 32, e15: 103, e25: 182, e40: 37, data: '2026-11-03' },
  ];
  return base.map((b) => ({
    id: uid('wire'),
    seloUh: b.selo,
    nucleo: b.nucleo,
    municipio: b.mun,
    data: b.data,
    areaTotalM2: b.area,
    qtdComodos: b.comodos,
    pontosLuz: b.luz,
    tomadasTotal: b.tom,
    temChuveiro: true,
    orcado15: b.o15,
    orcado25: b.o25,
    orcado40: b.o40,
    teorico15: b.t15,
    teorico25: b.t25,
    teorico40: b.t40,
    executado15: b.e15,
    executado25: b.e25,
    executado40: b.e40,
    observacao: 'Exemplo ilustrativo para testar a calibração — substitua pelos seus dados reais.',
    isSample: true,
    updatedAt: now,
  }));
}

export function exportarRelatorioFiosExcel(
  history: WireMeasurement[],
  params: WireFormulaParams
): Blob {
  const wb = XLSX.utils.book_new();
  const report = analisarCalibracaoHistorica(history);

  const resumoAoa = [
    ['RELATÓRIO DE ANÁLISE E CALIBRAÇÃO DE FIOS ELÉTRICOS'],
    [`Data: ${new Date().toLocaleDateString('pt-BR')} • Amostras Históricas: ${report.amostrasValidas}`],
    [],
    ['BITOLA', 'MED. VÁLIDAS', 'FATOR K SUGERIDO', 'OFFSET B (m)', 'ERRO ORÇADO (%)', 'ERRO TEÓRICO (%)', 'ERRO CALIBRADO (%)', 'RMSE (m)', 'R²'],
    ...report.gauges.map((g) => [
      g.label,
      g.count,
      g.suggestedK,
      g.suggestedB,
      g.mapeOrcadoPct,
      g.mapeTeoricoPct,
      g.mapeCalibradoPct,
      g.rmseCalibrado,
      g.r2,
    ]),
    [],
    ['PARÂMETROS ATIVOS DA FÓRMULA'],
    ['Fator Rota Horizontal', params.fatorRotaHorizontal],
    ['Fator Perímetro Cômodo', params.fatorPerimetroComodo],
    ['Fator Perda (%)', params.fatorPerdaPct],
    ['K 1,5 mm²', params.k15, 'b 1,5 mm²', params.b15],
    ['K 2,5 mm²', params.k25, 'b 2,5 mm²', params.b25],
    ['K 4,0/6,0 mm²', params.k40, 'b 4,0/6,0 mm²', params.b40],
  ];
  XLSX.utils.book_append_sheet(wb, XLSX.utils.aoa_to_sheet(resumoAoa), 'Calibracao_Formula');

  const histAoa = [
    ['UH / SELO', 'DATA', 'MUNICÍPIO', 'NÚCLEO', 'ÁREA (m²)', 'ORÇ. 1.5m', 'ORC. 2.5m', 'ORC. 4.0m', 'TEO. 1.5m', 'TEO. 2.5m', 'TEO. 4.0m', 'CAL. TOTAL (m)', 'EXEC. 1.5m', 'EXEC. 2.5m', 'EXEC. 4.0m', 'DESVIO ORÇ. TOTAL (%)', 'DESVIO TEO. (%)', 'DESVIO CAL. (%)', 'OBSERVAÇÃO'],
    ...history.map((m) => {
      const orcTot = m.orcado15 + m.orcado25 + m.orcado40;
      const teoTot = m.teorico15 + m.teorico25 + m.teorico40;
      const calTot =
        Math.max(0, m.teorico15 * params.k15 + params.b15) +
        Math.max(0, m.teorico25 * params.k25 + params.b25) +
        Math.max(0, m.teorico40 * params.k40 + params.b40);
      const execTot = m.executado15 + m.executado25 + m.executado40;
      const desvioOrc = orcTot > 0 ? Number((((execTot - orcTot) / orcTot) * 100).toFixed(1)) : 0;
      const desvioTeo = teoTot > 0 ? Number((((execTot - teoTot) / teoTot) * 100).toFixed(1)) : 0;
      const desvioCal = calTot > 0 ? Number((((execTot - calTot) / calTot) * 100).toFixed(1)) : 0;
      return [
        m.seloUh,
        m.data,
        m.municipio,
        m.nucleo,
        m.areaTotalM2,
        m.orcado15,
        m.orcado25,
        m.orcado40,
        m.teorico15,
        m.teorico25,
        m.teorico40,
        Number(calTot.toFixed(1)),
        m.executado15,
        m.executado25,
        m.executado40,
        desvioOrc,
        desvioTeo,
        desvioCal,
        m.observacao,
      ];
    }),
  ];
  XLSX.utils.book_append_sheet(wb, XLSX.utils.aoa_to_sheet(histAoa), 'Historico_Medicoes');

  const out = XLSX.write(wb, { bookType: 'xlsx', type: 'array' });
  const blob = new Blob([out], {
    type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
  });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = `Analise_Fios_Calibracao_${new Date().toISOString().slice(0, 10)}.xlsx`;
  document.body.appendChild(a);
  a.click();
  a.remove();
  URL.revokeObjectURL(url);
  return blob;
}

export function exportarRelatorioFiosPdf(
  history: WireMeasurement[],
  params: WireFormulaParams
): Blob {
  const doc = new jsPDF({ orientation: 'landscape', unit: 'mm', format: 'a4' });
  const report = analisarCalibracaoHistorica(history);

  doc.setFontSize(14);
  doc.setTextColor(15, 28, 63);
  doc.text('RELATÓRIO COMPARATIVO DE FIOS ELÉTRICOS & CALIBRAÇÃO DA FÓRMULA', 14, 16);
  doc.setFontSize(8.5);
  doc.setTextColor(71, 85, 105);
  doc.text(
    `Emitido em ${new Date().toLocaleString('pt-BR')}  |  Amostras: ${report.amostrasValidas}  |  Erro Orçado: ${report.erroMedioOrcadoGeralPct}%  |  Erro Teórico: ${report.erroMedioTeoricoGeralPct}%  |  Erro Calibrado: ${report.erroMedioCalibradoGeralPct}%`,
    14,
    22
  );

  autoTable(doc, {
    startY: 27,
    head: [['Bitola', 'Amostras', 'Método', 'K Sugerido', 'b (m)', 'Erro Orçado %', 'Erro Teórico %', 'Erro Calibrado %', 'RMSE (m)', 'R²']],
    body: report.gauges.map((g) => [
      g.label,
      g.count,
      g.metodo === 'regressao' ? 'Regressão' : g.metodo === 'razao' ? 'Razão' : '-',
      g.suggestedK,
      g.suggestedB,
      `${g.mapeOrcadoPct}%`,
      `${g.mapeTeoricoPct}%`,
      `${g.mapeCalibradoPct}%`,
      g.rmseCalibrado,
      g.r2,
    ]),
    headStyles: { fillColor: [15, 28, 63], textColor: 255, fontSize: 7.8 },
    bodyStyles: { fontSize: 7.8 },
    margin: { left: 14, right: 14 },
  });

  const y1 = (doc as unknown as { lastAutoTable?: { finalY: number } }).lastAutoTable?.finalY ?? 65;
  autoTable(doc, {
    startY: y1 + 6,
    head: [['UH / Selo', 'Data', 'Núcleo', 'Área (m²)', 'Orçado (m)', 'Teórico (m)', 'Calibrado (m)', 'Executado (m)', 'Desvio Orç.', 'Desvio Teo.', 'Desvio Cal.']],
    body: history.map((m) => {
      const orc = m.orcado15 + m.orcado25 + m.orcado40;
      const teo = m.teorico15 + m.teorico25 + m.teorico40;
      const exec = m.executado15 + m.executado25 + m.executado40;
      const cal =
        Math.max(0, m.teorico15 * params.k15 + params.b15) +
        Math.max(0, m.teorico25 * params.k25 + params.b25) +
        Math.max(0, m.teorico40 * params.k40 + params.b40);
      const dOrc = orc > 0 ? (((exec - orc) / orc) * 100).toFixed(1) + '%' : '-';
      const dTeo = teo > 0 ? (((exec - teo) / teo) * 100).toFixed(1) + '%' : '-';
      const dCal = cal > 0 ? (((exec - cal) / cal) * 100).toFixed(1) + '%' : '-';
      return [
        m.seloUh,
        m.data,
        m.nucleo,
        m.areaTotalM2.toFixed(1),
        orc.toFixed(1),
        teo.toFixed(1),
        cal.toFixed(1),
        exec.toFixed(1),
        dOrc,
        dTeo,
        dCal,
      ];
    }),
    headStyles: { fillColor: [5, 150, 105], textColor: 255, fontSize: 7.3 },
    bodyStyles: { fontSize: 7.1 },
    margin: { left: 14, right: 14 },
  });

  const blob = doc.output('blob');
  doc.save(`Analise_Fios_Calibracao_${new Date().toISOString().slice(0, 10)}.pdf`);
  return blob;
}

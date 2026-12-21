import * as XLSX from 'xlsx';
import type {
  AppDatabase,
  MorarBemUnit,
  SelosRecord,
  SinapiPriceEntry,
  WcSurveyRecord,
  WireFormulaParams,
} from '../types';
import { calcularFiosPorCroqui } from './wireEngine';
import { criarAmbientesPadraoUh, WC_CHECKLIST_ITEMS } from './sinapiDictionary';

export type ReconciliationStatus =
  | 'bateu'
  | 'divergencia'
  | 'so_pdf'
  | 'so_excel';

export interface ReconciliationRow {
  id: string;
  chave: string;
  selo: string;
  uh: string;
  proprietario: string;
  cpf: string;
  municipio: string;
  nucleo: string;
  status: ReconciliationStatus;
  matchMethod: string;
  // Valores originais enviados
  hasPdf: boolean;
  hasExcel: boolean;
  valorPdfOriginal: number;
  valorExcelOrcado: number;
  valorExcelMedido: number;
  diferencaPdfExcel: number; // PDF - Excel
  // Análise WC e Fiações
  wcStatusLabel: string;
  valorWcNoLaudo: number;
  acrescimoWcEstimado: number;
  fiosNoLaudo: number;
  custoFiosCalibrado: number;
  ajusteFiosLiquido: number; // max(0, custoCalibrado - fiosNoLaudo)
  // Consolidado pós-análise vs Teto
  valorBase: number;
  valorEstimadoPosAnalise: number;
  tetoPrograma: number;
  saldoTeto: number; // tetoPrograma - valorEstimadoPosAnalise
  acimaDoTeto: boolean;
  variacaoOriginalPct: number;
  // Referências para navegação
  morarBemUnit?: MorarBemUnit;
  selosRecord?: SelosRecord;
  wcSurvey?: WcSurveyRecord;
  detalhesWc: string[];
}

export interface ReconciliationSummary {
  totalLinhas: number;
  bateuCount: number;
  divergenciaCount: number;
  soPdfCount: number;
  soExcelCount: number;
  acimaTetoCount: number;
  somaPdfOriginal: number;
  somaExcelOrcado: number;
  somaDiferencaPdfExcel: number;
  somaAcrescimoWc: number;
  somaAjusteFios: number;
  somaEstimadoPosAnalise: number;
  tetoTotalAplicavel: number;
  saldoGlobalTeto: number;
}

function normText(s: string): string {
  return String(s || '')
    .normalize('NFKD')
    .replace(/[\u0300-\u036f]/g, '')
    .toUpperCase()
    .replace(/[_-]+/g, ' ')
    .replace(/[^A-Z0-9\s]/g, '')
    .replace(/\s+/g, ' ')
    .trim();
}

function normSeloKey(raw: string): string {
  const s = normText(raw).replace(/\s/g, '');
  if (!s) return '';
  return s.replace(/^QUADRA|^QD|^Q/, '').trim() || s;
}

function normUhKey(raw: string): string {
  const s = normText(raw).replace(/\s/g, '');
  const digits = s.replace(/\D/g, '');
  if (digits) return String(Number.parseInt(digits, 10));
  return s.replace(/^UH|^U/, '').trim();
}

function extractSeloUhFromSelos(r: SelosRecord): { selo: string; uh: string } {
  const sFromField = normSeloKey(r.quadra);
  const uFromField = normUhKey(r.uh);
  if (sFromField && uFromField) return { selo: sFromField, uh: uFromField };

  const combined = normText(r.quadraUh).replace(/\s/g, '');
  const m = combined.match(/^(?:QD|Q)?([A-Z]{1,3}|[0-9]{1,3})(?:UH|U|-|\/)?0*(\d+)$/);
  if (m) {
    return {
      selo: normSeloKey(m[1]),
      uh: String(Number.parseInt(m[2], 10)),
    };
  }
  return { selo: sFromField, uh: uFromField };
}

function extractCpfDigits(s: string): string {
  const m = String(s || '').match(/\d{3}\.?\d{3}\.?\d{3}-?\d{2}/);
  if (!m) return '';
  const d = m[0].replace(/\D/g, '');
  return d.length === 11 ? d : '';
}

function calcularFiosNoLaudo(unit?: MorarBemUnit): number {
  if (!unit) return 0;
  return unit.itens
    .filter((it) => {
      const t = normText(`${it.categoria} ${it.descricao}`);
      return (
        t.includes('FIO') ||
        t.includes('CABO DE COBRE') ||
        t.includes('CABO FLEX') ||
        t.includes('CONDUTOR') ||
        t.includes('ELETRODUTO') ||
        t.includes('CIRCUITO')
      );
    })
    .reduce((acc, it) => acc + it.valorTotal, 0);
}

function estimarImpactoWc(
  unit: MorarBemUnit | undefined,
  survey: WcSurveyRecord | undefined,
  sinapiBanco: Record<string, SinapiPriceEntry>
): {
  statusLabel: string;
  valorWcNoLaudo: number;
  acrescimoWc: number;
  detalhes: string[];
} {
  const getPreco = (cod: string, fallback: number) =>
    sinapiBanco[cod]?.precoUnitario || fallback;

  const valorWcNoLaudo = unit
    ? unit.itens
        .filter((it) => {
          const t = normText(`${it.categoria} ${it.descricao}`);
          return (
            t.includes('SANIT') ||
            t.includes('VASO') ||
            t.includes('LAVATORIO') ||
            t.includes('CHUVEIRO') ||
            t.includes('RALO') ||
            t.includes('BANHEIRO') ||
            t.includes('WC')
          );
        })
        .reduce((acc, it) => acc + it.valorTotal, 0)
    : 0;

  const wcCompsJaAdicionados = unit
    ? unit.complementos
        .filter((c) => c.incluir && normText(c.ambiente).includes('WC'))
        .reduce((acc, c) => acc + c.valorTotal, 0)
    : 0;

  const detalhes: string[] = [];

  if (survey) {
    if (survey.status === 'concluido') {
      return {
        statusLabel: 'WC Concluído',
        valorWcNoLaudo,
        acrescimoWc: 0,
        detalhes: ['Pesquisa WC marcada como concluída (sem acréscimo pendente).'],
      };
    }

    let somaPendentes = 0;
    const areaWc = Math.max(1.5, survey.larguraM * survey.comprimentoM);
    const paredeWc = Math.max(
      6,
      2 * (survey.larguraM + survey.comprimentoM) * Math.min(2.1, survey.peDireitoM)
    );

    for (const item of WC_CHECKLIST_ITEMS) {
      if (!survey.checklist[item.key]) {
        const unitP = getPreco(item.sinapi, item.precoRef || 95.0);
        const mult =
          item.sinapi === '87247'
            ? areaWc
            : item.sinapi === '87265'
              ? paredeWc
              : 1;
        const val = Number((unitP * mult).toFixed(2));
        somaPendentes += val;
        detalhes.push(`${item.label}: R$ ${val.toFixed(2)}`);
      }
    }

    const acrescimoWc = Number(
      Math.max(0, somaPendentes - wcCompsJaAdicionados).toFixed(2)
    );
    return {
      statusLabel:
        survey.status === 'ausente'
          ? 'WC Ausente (Vistoria)'
          : survey.status === 'existente_sem_reforma'
            ? 'WC Sem Reforma'
            : survey.status === 'atendido_complemento'
              ? 'WC c/ Complemento'
              : 'WC c/ Reforma',
      valorWcNoLaudo,
      acrescimoWc,
      detalhes:
        detalhes.length > 0
          ? detalhes
          : ['Todos os itens do checklist WC atendidos.'],
    };
  }

  // Sem pesquisa WC cadastrada: estima com base no diagnóstico do PDF
  if (!unit) {
    return {
      statusLabel: 'Sem Vistoria WC',
      valorWcNoLaudo: 0,
      acrescimoWc: 0,
      detalhes: ['Sem laudo PDF ou pesquisa WC vinculada.'],
    };
  }

  const diag = unit.cabecalho.diagnosticoWc;
  if (diag === 'concluido' || diag === 'existente_com_reforma') {
    return {
      statusLabel: diag === 'concluido' ? 'WC Concluído' : 'WC Previsto no Laudo',
      valorWcNoLaudo,
      acrescimoWc: 0,
      detalhes: ['Serviços sanitários já contemplados no laudo original.'],
    };
  }

  if (diag === 'atendido_complemento') {
    return {
      statusLabel: 'WC via Complemento',
      valorWcNoLaudo,
      acrescimoWc: Number(wcCompsJaAdicionados.toFixed(2)),
      detalhes: [`Complemento sanitário calculado: R$ ${wcCompsJaAdicionados.toFixed(2)}.`],
    };
  }

  // Ausente ou existente_sem_reforma: estima kit básico sanitário
  const kitBasico = [
    { cod: '86888', desc: 'Vaso sanitário c/ caixa acoplada', fb: 520.4 },
    { cod: '86889', desc: 'Lavatório louça branca c/ coluna', fb: 310.5 },
    { cod: '86906', desc: 'Chuveiro elétrico c/ braço', fb: 115.0 },
    { cod: '86931', desc: 'Kit acessórios banheiro', fb: 132.8 },
    { cod: '89707', desc: 'Ralo sifonado', fb: 45.2 },
  ];
  const somaKit = kitBasico.reduce((a, k) => {
    const p = getPreco(k.cod, k.fb);
    detalhes.push(`${k.desc}: R$ ${p.toFixed(2)}`);
    return a + p;
  }, 0);
  const acrescimoWc = Number(
    Math.max(0, somaKit - wcCompsJaAdicionados - valorWcNoLaudo).toFixed(2)
  );

  return {
    statusLabel:
      diag === 'ausente' ? 'WC Ausente (Estimado)' : 'WC Sem Reforma (Estimado)',
    valorWcNoLaudo,
    acrescimoWc,
    detalhes,
  };
}

function findMatchingWcSurvey(
  unit: MorarBemUnit | undefined,
  seloRecord: SelosRecord | undefined,
  surveys: WcSurveyRecord[]
): WcSurveyRecord | undefined {
  if (unit) {
    const byId = surveys.find((w) => w.morarBemId === unit.id);
    if (byId) return byId;
    const uKey = `${normSeloKey(unit.cabecalho.selo)}-${normUhKey(unit.cabecalho.unidadeHabitacional)}`;
    const byKey = surveys.find(
      (w) => normText(w.seloUh).replace(/\s/g, '').includes(uKey) || normText(w.beneficiario) === normText(unit.cabecalho.proprietario)
    );
    if (byKey) return byKey;
  }
  if (seloRecord) {
    const sNome = normText(seloRecord.beneficiario);
    if (sNome) {
      return surveys.find((w) => normText(w.beneficiario) === sNome);
    }
  }
  return undefined;
}

export function gerarCruzamentoCompleto(
  db: AppDatabase,
  tetoOverride?: number
): { rows: ReconciliationRow[]; summary: ReconciliationSummary } {
  const teto = Number.isFinite(tetoOverride) && (tetoOverride as number) > 0
    ? (tetoOverride as number)
    : db.tetoPrograma || 16000;

  const matchedSelosIds = new Set<string>();
  const rows: ReconciliationRow[] = [];

  const wf: WireFormulaParams = db.wireFormula;

  const findExcelMatch = (
    unit: MorarBemUnit
  ): { rec: SelosRecord; method: string } | null => {
    const candidates = db.selosRecords.filter((r) => !matchedSelosIds.has(r.id));

    // 1. Vínculo explícito
    const byLink = candidates.find((r) => r.morarBemId === unit.id);
    if (byLink) return { rec: byLink, method: 'Vínculo direto' };

    // 2. CPF (quando existir no campo observações ou beneficiário)
    const cpfUnit = unit.cabecalho.cpfLimpo;
    if (cpfUnit && cpfUnit.length === 11) {
      const byCpf = candidates.find(
        (r) =>
          extractCpfDigits(r.observacoes) === cpfUnit ||
          extractCpfDigits(r.beneficiario) === cpfUnit
      );
      if (byCpf) return { rec: byCpf, method: 'CPF' };
    }

    // 3. Quadra/Selo + UH (normalizados: QA/A + U01/1)
    const uSelo = normSeloKey(unit.cabecalho.selo || unit.cabecalho.quadra);
    const uUh = normUhKey(unit.cabecalho.unidadeHabitacional);
    if (uSelo && uUh) {
      const byKey = candidates.find((r) => {
        const k = extractSeloUhFromSelos(r);
        return k.selo === uSelo && k.uh === uUh;
      });
      if (byKey) return { rec: byKey, method: `Selo ${uSelo} · UH ${uUh}` };
    }

    // 4. Nome do proprietário / beneficiário
    const uNome = normText(unit.cabecalho.proprietario);
    if (uNome.length >= 6) {
      const byName = candidates.find((r) => {
        const rNome = normText(r.beneficiario);
        return rNome.length >= 6 && (rNome === uNome || rNome.includes(uNome) || uNome.includes(rNome));
      });
      if (byName) return { rec: byName, method: 'Nome do proprietário' };
    }

    return null;
  };

  // Passo 1: Percorre todos os PDFs (Morar Bem) e cruza com Excel (Selos)
  for (const unit of db.morarBemUnits) {
    const match = findExcelMatch(unit);
    if (match) matchedSelosIds.add(match.rec.id);

    const excelRec = match?.rec;
    const valorPdf = Number(unit.valorOriginal.toFixed(2));
    const valorExcel = excelRec ? Number(excelRec.valorOrcado.toFixed(2)) : 0;
    const valorMedido = excelRec ? Number(excelRec.valorMedido.toFixed(2)) : 0;
    const diff = excelRec ? Number((valorPdf - valorExcel).toFixed(2)) : 0;

    let status: ReconciliationStatus = 'so_pdf';
    if (excelRec) {
      status = Math.abs(diff) <= 0.5 ? 'bateu' : 'divergencia';
    }

    const wcSurvey = findMatchingWcSurvey(unit, excelRec, db.wcSurveys);
    const wcEst = estimarImpactoWc(unit, wcSurvey, db.sinapiBanco);

    const ambientes =
      unit.ambientes.length > 0 ? unit.ambientes : criarAmbientesPadraoUh();
    const wireRes = calcularFiosPorCroqui(ambientes, wf);
    const fiosNoLaudo = Number(calcularFiosNoLaudo(unit).toFixed(2));
    const ajusteFiosLiquido = Number(
      Math.max(0, wireRes.custoCalibrado - fiosNoLaudo).toFixed(2)
    );

    const valorBase = valorPdf;
    const valorEstimadoPosAnalise = Number(
      (valorBase + wcEst.acrescimoWc + ajusteFiosLiquido).toFixed(2)
    );
    const saldoTeto = Number((teto - valorEstimadoPosAnalise).toFixed(2));
    const variacaoPct =
      valorBase > 0
        ? Number((((valorEstimadoPosAnalise - valorBase) / valorBase) * 100).toFixed(1))
        : 0;

    rows.push({
      id: `rec-pdf-${unit.id}`,
      chave: `${unit.cabecalho.selo}-${unit.cabecalho.unidadeHabitacional}`,
      selo: unit.cabecalho.selo || unit.cabecalho.quadra || '—',
      uh: unit.cabecalho.unidadeHabitacional || '—',
      proprietario: unit.cabecalho.proprietario || excelRec?.beneficiario || '—',
      cpf: unit.cabecalho.cpf || '—',
      municipio: unit.cabecalho.cidade || excelRec?.municipio || '—',
      nucleo: unit.cabecalho.poligonal || excelRec?.nucleo || '—',
      status,
      matchMethod: match?.method || 'Apenas no PDF',
      hasPdf: true,
      hasExcel: Boolean(excelRec),
      valorPdfOriginal: valorPdf,
      valorExcelOrcado: valorExcel,
      valorExcelMedido: valorMedido,
      diferencaPdfExcel: diff,
      wcStatusLabel: wcEst.statusLabel,
      valorWcNoLaudo: wcEst.valorWcNoLaudo,
      acrescimoWcEstimado: wcEst.acrescimoWc,
      fiosNoLaudo,
      custoFiosCalibrado: wireRes.custoCalibrado,
      ajusteFiosLiquido,
      valorBase,
      valorEstimadoPosAnalise,
      tetoPrograma: teto,
      saldoTeto,
      acimaDoTeto: valorEstimadoPosAnalise > teto + 0.01,
      variacaoOriginalPct: variacaoPct,
      morarBemUnit: unit,
      selosRecord: excelRec,
      wcSurvey,
      detalhesWc: wcEst.detalhes,
    });
  }

  // Passo 2: Inclui linhas do Excel (Selos) sem PDF correspondente
  for (const r of db.selosRecords) {
    if (matchedSelosIds.has(r.id)) continue;
    const k = extractSeloUhFromSelos(r);
    const wcSurvey = findMatchingWcSurvey(undefined, r, db.wcSurveys);
    const wcEst = estimarImpactoWc(undefined, wcSurvey, db.sinapiBanco);

    const valorBase = Number(r.valorOrcado.toFixed(2));
    const valorEstimadoPosAnalise = Number(
      (valorBase + wcEst.acrescimoWc).toFixed(2)
    );
    const saldoTeto = Number((teto - valorEstimadoPosAnalise).toFixed(2));
    const variacaoPct =
      valorBase > 0
        ? Number((((valorEstimadoPosAnalise - valorBase) / valorBase) * 100).toFixed(1))
        : 0;

    rows.push({
      id: `rec-xls-${r.id}`,
      chave: r.quadraUh || `${k.selo}-${k.uh}`,
      selo: k.selo || r.quadra || '—',
      uh: k.uh || r.uh || '—',
      proprietario: r.beneficiario || 'Não identificado',
      cpf: extractCpfDigits(r.observacoes) || '—',
      municipio: r.municipio || '—',
      nucleo: r.nucleo || '—',
      status: 'so_excel',
      matchMethod: 'Apenas no Excel',
      hasPdf: false,
      hasExcel: true,
      valorPdfOriginal: 0,
      valorExcelOrcado: valorBase,
      valorExcelMedido: Number(r.valorMedido.toFixed(2)),
      diferencaPdfExcel: Number((-valorBase).toFixed(2)),
      wcStatusLabel: wcEst.statusLabel,
      valorWcNoLaudo: wcEst.valorWcNoLaudo,
      acrescimoWcEstimado: wcEst.acrescimoWc,
      fiosNoLaudo: 0,
      custoFiosCalibrado: 0,
      ajusteFiosLiquido: 0,
      valorBase,
      valorEstimadoPosAnalise,
      tetoPrograma: teto,
      saldoTeto,
      acimaDoTeto: valorEstimadoPosAnalise > teto + 0.01,
      variacaoOriginalPct: variacaoPct,
      selosRecord: r,
      wcSurvey,
      detalhesWc: wcEst.detalhes,
    });
  }

  const summary: ReconciliationSummary = {
    totalLinhas: rows.length,
    bateuCount: rows.filter((r) => r.status === 'bateu').length,
    divergenciaCount: rows.filter((r) => r.status === 'divergencia').length,
    soPdfCount: rows.filter((r) => r.status === 'so_pdf').length,
    soExcelCount: rows.filter((r) => r.status === 'so_excel').length,
    acimaTetoCount: rows.filter((r) => r.acimaDoTeto).length,
    somaPdfOriginal: Number(
      rows.reduce((a, r) => a + r.valorPdfOriginal, 0).toFixed(2)
    ),
    somaExcelOrcado: Number(
      rows.reduce((a, r) => a + r.valorExcelOrcado, 0).toFixed(2)
    ),
    somaDiferencaPdfExcel: Number(
      rows
        .filter((r) => r.hasPdf && r.hasExcel)
        .reduce((a, r) => a + r.diferencaPdfExcel, 0)
        .toFixed(2)
    ),
    somaAcrescimoWc: Number(
      rows.reduce((a, r) => a + r.acrescimoWcEstimado, 0).toFixed(2)
    ),
    somaAjusteFios: Number(
      rows.reduce((a, r) => a + r.ajusteFiosLiquido, 0).toFixed(2)
    ),
    somaEstimadoPosAnalise: Number(
      rows.reduce((a, r) => a + r.valorEstimadoPosAnalise, 0).toFixed(2)
    ),
    tetoTotalAplicavel: Number((rows.length * teto).toFixed(2)),
    saldoGlobalTeto: Number(
      (rows.length * teto - rows.reduce((a, r) => a + r.valorEstimadoPosAnalise, 0)).toFixed(2)
    ),
  };

  return { rows, summary };
}

export function exportarCruzamentoExcel(
  rows: ReconciliationRow[],
  summary: ReconciliationSummary,
  tetoPrograma: number
): Blob {
  const wb = XLSX.utils.book_new();

  const resumoAoa = [
    ['CRUZAMENTO PDF (MORAR BEM) × EXCEL (SELOS) E ANÁLISE DE TETO (WC + FIAÇÕES)'],
    [`Emitido em: ${new Date().toLocaleString('pt-BR')} · Teto unitário do programa: R$ ${tetoPrograma.toFixed(2)}`],
    [],
    ['INDICADOR', 'QUANTIDADE / VALOR'],
    ['Total de Unidades Cruzadas', summary.totalLinhas],
    ['Bateram (PDF ≈ Excel)', summary.bateuCount],
    ['Com Divergência (PDF ≠ Excel)', summary.divergenciaCount],
    ['Apenas no PDF', summary.soPdfCount],
    ['Apenas no Excel', summary.soExcelCount],
    ['Acima do Teto Pós-Análise', summary.acimaTetoCount],
    ['Soma Original PDF (R$)', summary.somaPdfOriginal],
    ['Soma Orçado Excel (R$)', summary.somaExcelOrcado],
    ['Diferença Pares PDF - Excel (R$)', summary.somaDiferencaPdfExcel],
    ['Acréscimo Estimado WC (R$)', summary.somaAcrescimoWc],
    ['Ajuste Líquido Fiações (R$)', summary.somaAjusteFios],
    ['Total Estimado Pós-Análise (R$)', summary.somaEstimadoPosAnalise],
    ['Teto Global Aplicável (R$)', summary.tetoTotalAplicavel],
    ['Saldo Global do Teto (R$)', summary.saldoGlobalTeto],
  ];
  XLSX.utils.book_append_sheet(wb, XLSX.utils.aoa_to_sheet(resumoAoa), 'Resumo_Cruzamento');

  const detAoa = [
    [
      'SELO',
      'UH',
      'PROPRIETÁRIO / BENEFICIÁRIO',
      'CPF',
      'MUNICÍPIO',
      'NÚCLEO',
      'VÍNCULO',
      'STATUS CRUZAMENTO',
      'PDF ORIGINAL (R$)',
      'EXCEL ORÇADO (R$)',
      'DIF. PDF - EXCEL (R$)',
      'SITUAÇÃO WC',
      'ACRÉSC. WC (R$)',
      'FIOS NO LAUDO (R$)',
      'FIOS CALIBRADO (R$)',
      'AJUSTE FIOS (R$)',
      'TOTAL PÓS-ANÁLISE (R$)',
      'TETO PROGRAMA (R$)',
      'SALDO DO TETO (R$)',
      'SITUAÇÃO TETO',
    ],
    ...rows.map((r) => [
      r.selo,
      r.uh,
      r.proprietario,
      r.cpf,
      r.municipio,
      r.nucleo,
      r.matchMethod,
      r.status === 'bateu'
        ? 'BATEU'
        : r.status === 'divergencia'
          ? 'DIVERGÊNCIA'
          : r.status === 'so_pdf'
            ? 'SÓ PDF'
            : 'SÓ EXCEL',
      r.valorPdfOriginal,
      r.valorExcelOrcado,
      r.diferencaPdfExcel,
      r.wcStatusLabel,
      r.acrescimoWcEstimado,
      r.fiosNoLaudo,
      r.custoFiosCalibrado,
      r.ajusteFiosLiquido,
      r.valorEstimadoPosAnalise,
      r.tetoPrograma,
      r.saldoTeto,
      r.acimaDoTeto ? 'ACIMA DO TETO' : 'DENTRO DO TETO',
    ]),
  ];
  XLSX.utils.book_append_sheet(wb, XLSX.utils.aoa_to_sheet(detAoa), 'Cruzamento_Detalhado');

  const out = XLSX.write(wb, { bookType: 'xlsx', type: 'array' });
  const blob = new Blob([out], {
    type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
  });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = `Cruzamento_PDF_Excel_Teto_${new Date().toISOString().slice(0, 10)}.xlsx`;
  document.body.appendChild(a);
  a.click();
  a.remove();
  URL.revokeObjectURL(url);
  return blob;
}

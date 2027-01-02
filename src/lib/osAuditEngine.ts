import * as XLSX from 'xlsx';
import type {
  MorarBemUnit,
  OsExcelSnapshot,
  OsServiceCategory,
  ServiceItem,
  SinapiPriceEntry,
  WcExcelAnalysis,
} from '../types';
import {
  formatarSeloUhCodigo,
  limparNomeTitular,
  parseNomeArquivoLaudo,
} from './morarBemEngine';
import { analisarServicosWc } from './wcCeramicEngine';
import { normalizarChaveSelo } from './sinapiDictionary';
import { uid } from './db';

export const OS_SERVICE_META: Record<
  OsServiceCategory,
  { label: string; shortLabel: string; colorClass: string; order: number }
> = {
  fachada: {
    label: 'Fachada',
    shortLabel: 'Fachada',
    colorClass: 'bg-indigo-50 text-indigo-900 border-indigo-200',
    order: 1,
  },
  coberta: {
    label: 'Coberta / Telhado',
    shortLabel: 'Coberta',
    colorClass: 'bg-amber-50 text-amber-900 border-amber-200',
    order: 2,
  },
  eletrica: {
    label: 'Elétrica',
    shortLabel: 'Elétrica',
    colorClass: 'bg-yellow-50 text-yellow-900 border-yellow-200',
    order: 3,
  },
  reboco: {
    label: 'Reboco / Emboço',
    shortLabel: 'Reboco',
    colorClass: 'bg-stone-100 text-stone-900 border-stone-200',
    order: 4,
  },
  ceramica_wc: {
    label: 'Cerâmica WC',
    shortLabel: 'Cerâm. WC',
    colorClass: 'bg-emerald-50 text-emerald-900 border-emerald-200',
    order: 5,
  },
  ceramica_casa: {
    label: 'Cerâmica Casa',
    shortLabel: 'Cerâm. Casa',
    colorClass: 'bg-teal-50 text-teal-900 border-teal-200',
    order: 6,
  },
  forro: {
    label: 'Forro (PVC/Gesso)',
    shortLabel: 'Forro',
    colorClass: 'bg-sky-50 text-sky-900 border-sky-200',
    order: 7,
  },
  pintura: {
    label: 'Pintura Interna',
    shortLabel: 'Pintura',
    colorClass: 'bg-violet-50 text-violet-900 border-violet-200',
    order: 8,
  },
  hidraulica_wc: {
    label: 'Louças / Hidr. WC',
    shortLabel: 'Hidr./Louç.',
    colorClass: 'bg-cyan-50 text-cyan-900 border-cyan-200',
    order: 9,
  },
  esquadrias: {
    label: 'Esquadrias / Portas',
    shortLabel: 'Esquadrias',
    colorClass: 'bg-slate-100 text-slate-900 border-slate-200',
    order: 10,
  },
  outros: {
    label: 'Outros / Preliminares',
    shortLabel: 'Outros',
    colorClass: 'bg-slate-50 text-slate-700 border-slate-200',
    order: 11,
  },
};

const CODIGOS_CERAMICA_PISO_WC = new Set([
  '87246', '87247', '87248', '87249', '87250',
]);
const CODIGOS_CERAMICA_PISO_CASA = new Set([
  '87251', '87252', '87253', '87254', '87255', '87256', '87257', '87258', '87259',
]);
const CODIGOS_CERAMICA_PAREDE = new Set([
  '87260', '87261', '87262', '87263', '87264', '87265', '87266', '87267', '87268', '87269', '87270',
]);

const osNormCache = new Map<string, string>();
function norm(s: string): string {
  const raw = String(s || '');
  const cached = osNormCache.get(raw);
  if (cached !== undefined) return cached;
  const res = raw
    .normalize('NFKD')
    .replace(/[\u0300-\u036f]/g, '')
    .toUpperCase()
    .replace(/\s+/g, ' ')
    .trim();
  if (osNormCache.size > 4000) osNormCache.clear();
  osNormCache.set(raw, res);
  return res;
}

function isWcContextText(ctx: string): boolean {
  return /\b(BWC|BANHEIR|WC|SANIT|VASO|BACIA|CHUVEIRO|DUCHA|LAVATOR|RALO\s+SIFON|ASSENTO\s+SANIT|CAIXA\s+ACOPL|KIT\s+ACESSOR|BOX\s+DE\s+VIDRO|BOX\s+BLINDEX)\b/.test(
    ctx
  );
}

function isCeramicText(cod: string, ctx: string): boolean {
  if (/\b(REMOCAO|DEMOLICAO|RETIRADA|ARRANCAMENTO)\b/.test(ctx)) return false;
  if (
    CODIGOS_CERAMICA_PISO_WC.has(cod) ||
    CODIGOS_CERAMICA_PISO_CASA.has(cod) ||
    CODIGOS_CERAMICA_PAREDE.has(cod)
  ) {
    return true;
  }
  return /\b(REVESTIMENTO\s+CERAM|PISO\s+CERAM|CERAMICA|CERAMICO|AZULEJ|PORCELANAT|PLACAS?\s+TIPO\s+ESMALTAD|PLACA\s+ESMALTAD)\b/.test(
    ctx
  );
}

export interface CeramicInference {
  local: 'ceramica_wc' | 'ceramica_casa';
  confiancaPct: number;
  justificativas: string[];
}

/**
 * Infere probabilisticamente (até 90% por quantitativo/croqui, até 98% por menção explícita)
 * se um item de cerâmica foi aplicado no WC ou no restante da casa.
 */
export function inferirLocalCeramica(
  item: Pick<ServiceItem, 'codigoSinapi' | 'categoria' | 'descricao' | 'unidade' | 'quantidade'>,
  index: number,
  allItems: Array<Pick<ServiceItem, 'codigoSinapi' | 'categoria' | 'descricao'>>,
  unit?: MorarBemUnit
): CeramicInference {
  const cod = String(item.codigoSinapi || '').trim().toUpperCase();
  const ctx = norm(`${item.categoria} ${item.descricao}`);
  const descN = norm(item.descricao);
  const qtd = Number(item.quantidade) || 0;
  const isParede =
    CODIGOS_CERAMICA_PAREDE.has(cod) || /\b(PAREDE|AZULEJ|VERTICAL)\b/.test(descN);

  const just: string[] = [];
  let scoreWc = 0;
  let scoreCasa = 0;

  // 1) Menção explícita no texto
  if (/\b(BWC|BANHEIR|WC|SANIT|LAVABO|MOLHAD|BOX)\b/.test(ctx)) {
    return {
      local: 'ceramica_wc',
      confiancaPct: 98,
      justificativas: ['Descrição/categoria cita explicitamente WC/Banheiro.'],
    };
  }
  if (/\b(SALA|QUARTO|DORMITOR|CIRCULAC|CORREDOR|COZINHA|AREA\s+DE\s+SERV|VARANDA|CASA\s+TODA|GERAL)\b/.test(ctx)) {
    return {
      local: 'ceramica_casa',
      confiancaPct: 95,
      justificativas: ['Descrição/categoria cita explicitamente ambiente fora do WC.'],
    };
  }

  // 2) Cruzamento quantitativo (m²) com áreas do croqui/OCR da UH
  const ambWc = unit?.ambientes?.find((a) => a.ehBanheiro);
  const ocrWc = unit?.croquiOcr?.comodosDetectados?.find((c) => c.ehBanheiro);
  const wcArea = ocrWc?.areaM2 || ambWc?.areaM2 || 2.8;
  const wcPerim =
    ambWc && ambWc.largura > 0 && ambWc.comprimento > 0
      ? 2 * (ambWc.largura + ambWc.comprimento)
      : Math.sqrt(wcArea) * 4.1;
  const wcWallArea = wcPerim * Math.min(2.2, unit?.croquiOcr?.peDireito || ambWc?.peDireito || 2.5) * 0.85;

  const nonWcRooms = unit?.ambientes?.filter((a) => !a.ehBanheiro) || [];
  const areaCasaSemWc =
    nonWcRooms.reduce((a, r) => a + r.areaM2, 0) ||
    Math.max(0, (unit?.croquiOcr?.areaTotalM2 || 0) - wcArea);

  if (qtd > 0) {
    if (!isParede) {
      // Piso cerâmico
      if (Math.abs(qtd - wcArea) / Math.max(1, wcArea) <= 0.25) {
        scoreWc += 46;
        just.push(`Qtd (${qtd.toFixed(2)} m²) bate com área do WC no croqui (~${wcArea.toFixed(2)} m²).`);
      } else if (qtd <= 5.5) {
        scoreWc += 34;
        just.push(`Área típica de piso de banheiro (${qtd.toFixed(2)} m² ≤ 5,5 m²).`);
      } else if (qtd <= 8.5) {
        scoreWc += 10;
        scoreCasa += 14;
        just.push(`Área intermediária (${qtd.toFixed(2)} m²): possível WC amplo ou cozinha.`);
      } else if (areaCasaSemWc > 0 && Math.abs(qtd - areaCasaSemWc) / areaCasaSemWc <= 0.3) {
        scoreCasa += 46;
        just.push(`Qtd (${qtd.toFixed(2)} m²) compatível com área da casa (~${areaCasaSemWc.toFixed(1)} m²).`);
      } else if (qtd > 12) {
        scoreCasa += 40;
        just.push(`Área elevada (${qtd.toFixed(2)} m² > 12 m²): característica de piso da casa.`);
      }
    } else {
      // Parede cerâmica / azulejo
      if (Math.abs(qtd - wcWallArea) / Math.max(1, wcWallArea) <= 0.28) {
        scoreWc += 42;
        just.push(`Parede (${qtd.toFixed(2)} m²) bate com perímetro revestido do WC (~${wcWallArea.toFixed(1)} m²).`);
      } else if (qtd <= 20) {
        scoreWc += 28;
        just.push(`Metragem típica de parede de WC (${qtd.toFixed(2)} m² ≤ 20 m²).`);
      } else {
        scoreCasa += 24;
        just.push(`Parede extensa (${qtd.toFixed(2)} m² > 20 m²): provável cozinha/área interna.`);
      }
    }
  }

  // 3) Faixa SINAPI (PE)
  if (CODIGOS_CERAMICA_PISO_WC.has(cod)) {
    scoreWc += 20;
    just.push(`Código SINAPI ${cod} associado a ambiente pequeno (< 10 m²).`);
  } else if (CODIGOS_CERAMICA_PISO_CASA.has(cod)) {
    scoreCasa += 22;
    just.push(`Código SINAPI ${cod} associado a ambientes maiores (> 10 m²).`);
  } else if (CODIGOS_CERAMICA_PAREDE.has(cod)) {
    scoreWc += 18;
    just.push(`Código SINAPI ${cod} de revestimento cerâmico de parede.`);
  }

  // 4) Vizinhança na planilha/laudo (±3 linhas)
  let vizWc = false;
  let vizCasa = false;
  for (let j = Math.max(0, index - 3); j <= Math.min(allItems.length - 1, index + 3); j++) {
    if (j === index) continue;
    const nCtx = norm(`${allItems[j].categoria} ${allItems[j].descricao}`);
    if (isWcContextText(nCtx)) vizWc = true;
    if (/\b(FORRO|SALA|QUARTO|CONTRAPISO|FACHADA|TELHA)\b/.test(nCtx)) vizCasa = true;
  }
  if (vizWc) {
    scoreWc += 24;
    just.push('Item listado junto a serviços/louças de WC no laudo.');
  }
  if (vizCasa && !vizWc) {
    scoreCasa += 14;
    just.push('Item listado junto a serviços gerais da casa.');
  }

  const totalScore = scoreWc + scoreCasa;
  if (totalScore === 0) {
    return {
      local: isParede ? 'ceramica_wc' : 'ceramica_casa',
      confiancaPct: 55,
      justificativas: ['Sem referência explícita ou área do croqui; estimado pelo tipo.'],
    };
  }

  const local = scoreWc >= scoreCasa ? 'ceramica_wc' : 'ceramica_casa';
  const win = Math.max(scoreWc, scoreCasa);
  const rawPct = Math.round(52 + (win / Math.max(1, totalScore)) * 38);
  const confiancaPct = Math.min(90, Math.max(55, rawPct));

  return {
    local,
    confiancaPct,
    justificativas: just,
  };
}

export function classificarServicoOs(
  item: ServiceItem,
  index: number,
  allItems: ServiceItem[],
  unit?: MorarBemUnit
): { category: OsServiceCategory; ceramicInference?: CeramicInference } {
  const cod = String(item.codigoSinapi || '').trim().toUpperCase();
  const descN = norm(item.descricao);
  const catN = norm(item.categoria);
  const ctx = `${catN} ${descN}`;

  // 1) Cerâmica (prioriza inferência WC vs Casa)
  if (isCeramicText(cod, ctx)) {
    const inf = inferirLocalCeramica(item, index, allItems, unit);
    return { category: inf.local, ceramicInference: inf };
  }

  // 2) Hidráulica / Louças WC
  if (isWcContextText(ctx) && !/\b(CABO|FIO|DISJUNTOR|ELETRODUTO|TOMADA|INTERRUPTOR)\b/.test(ctx)) {
    return { category: 'hidraulica_wc' };
  }

  // 3) Fachada
  if (
    cod === 'COMP.11' ||
    cod === '87775' ||
    /\b(FACHADA|EXTERNA|EXTERNO|MURO|PLACA\s+DE\s+IDENTIFIC|CAL\s+PARA\s+PINTURA\s+EXT)\b/.test(ctx)
  ) {
    return { category: 'fachada' };
  }

  // 4) Coberta / Telhado
  if (
    /\b(TELHA|TELHADO|TELHAMENTO|TRAMA\s+DE\s+MADEIRA|CUMEEIRA|CALHA|MADEIRAMENTO|COBERTA|COBERTURA|MANTA\s+ASFALT|RIPAS|CAIBROS|TERCAS)\b/.test(
      ctx
    )
  ) {
    return { category: 'coberta' };
  }

  // 5) Forro
  if (/\b(FORRO|GESSO|PVC\s+FRISAD|REGUAS?\s+DE\s+PVC)\b/.test(ctx)) {
    return { category: 'forro' };
  }

  // 6) Elétrica
  if (
    /\b(ELETRIC|FIO|CABO\s+DE\s+COBRE|CABO\s+FLEX|CONDUTOR|DISJUNTOR|ELETRODUTO|TOMADA|INTERRUPTOR|LUMINAR|PLAFON|LAMPADA|QUADRO\s+DE\s+DISTRIB|QDC|CIRCUITO)\b/.test(
      ctx
    )
  ) {
    return { category: 'eletrica' };
  }

  // 7) Esquadrias / Portas / Janelas / Grades
  if (
    /\b(PORTA|JANELA|GRADE\s+DE\s+FERRO|GRADIL|ESQUADRIA|FECHADURA|VIDRO|BASCULANTE|VENEZIANA|PORTAO)\b/.test(
      ctx
    )
  ) {
    return { category: 'esquadrias' };
  }

  // 8) Reboco / Emboço / Chapisco
  if (/\b(CHAPISCO|EMBOCO|REBOCO|MASSA\s+UNICA|REGULARIZAC.*PAREDE)\b/.test(ctx)) {
    return { category: 'reboco' };
  }

  // 9) Pintura
  if (/\b(PINTURA|TINTA|SELADOR|MASSA\s+CORRIDA|MASSA\s+ACRILIC|TEXTURA|LATEX|ESMALTE\s+SINTET)\b/.test(ctx)) {
    return { category: 'pintura' };
  }

  return { category: 'outros' };
}

export interface LineCalcError {
  codigoSinapi: string;
  descricao: string;
  quantidade: number;
  valorUnitario: number;
  valorInformado: number;
  valorEsperado: number;
  diferenca: number;
}

export interface CalcAuditResult {
  totalItens: number;
  somaRealItens: number;
  totalReportado: number;
  erroSomaHeader: number; // somaReal - reportado
  errosLinha: LineCalcError[];
  temErro: boolean;
}

export function auditarCalculoItens(
  itens: ServiceItem[],
  totalReportadoHeader: number
): CalcAuditResult {
  const errosLinha: LineCalcError[] = [];
  let somaReal = 0;

  for (const it of itens) {
    const qtd = Number(it.quantidade) || 0;
    const unit = Number(it.valorUnitario) || 0;
    const informado = Number(it.valorTotal) || 0;
    somaReal += informado;

    if (qtd > 0 && unit > 0) {
      const esperado = Number((qtd * unit).toFixed(2));
      const dif = Number((informado - esperado).toFixed(2));
      // Tolerância realista para preços SINAPI/BDI com 4 casas decimais exibidos com 2
      const tolLinha = 0;
      if (Math.abs(dif) > tolLinha) {
        errosLinha.push({
          codigoSinapi: it.codigoSinapi || '—',
          descricao: it.descricao,
          quantidade: qtd,
          valorUnitario: unit,
          valorInformado: informado,
          valorEsperado: esperado,
          diferenca: dif,
        });
      }
    }
  }

  const somaRealItens = Number(somaReal.toFixed(2));
  const totalReportado = Number((totalReportadoHeader || 0).toFixed(2));
  const erroSomaHeader =
    totalReportado > 0 ? Number((somaRealItens - totalReportado).toFixed(2)) : 0;
  const tolHeader = 0;

  return {
    totalItens: itens.length,
    somaRealItens,
    totalReportado,
    erroSomaHeader,
    errosLinha,
    temErro: errosLinha.length > 0 || Math.abs(erroSomaHeader) > tolHeader,
  };
}

export interface ItemDivergence {
  codigoSinapi: string;
  descricao: string;
  tipo: 'so_pdf' | 'so_excel' | 'qtd_dif' | 'unit_dif' | 'total_dif';
  qtdPdf: number;
  qtdExcel: number;
  unitPdf: number;
  unitExcel: number;
  totalPdf: number;
  totalExcel: number;
  diferencaTotal: number;
}

export function compararItensPdfExcel(
  pdfItens: ServiceItem[],
  excelItens: ServiceItem[]
): ItemDivergence[] {
  const usedExcel = new Set<number>();
  const divs: ItemDivergence[] = [];

  const buildMatchKey = (it: ServiceItem, descNorm: string) => {
    const c = String(it.codigoSinapi || '').trim().toUpperCase();
    if (c && c !== '-' && c !== '—') return `COD:${c}`;
    return `DESC:${descNorm.slice(0, 32)}`;
  };

  // Pré-indexação O(I) para evitar comparação quadrática O(I²)
  const excelNorms = excelItens.map((e) => norm(e.descricao));
  const byKey = new Map<string, number[]>();
  const byPrefix20 = new Map<string, number[]>();
  for (let i = 0; i < excelItens.length; i++) {
    const k = buildMatchKey(excelItens[i], excelNorms[i]);
    const list = byKey.get(k);
    if (list) list.push(i);
    else byKey.set(k, [i]);

    const p20 = excelNorms[i].slice(0, 20);
    if (p20.length >= 10) {
      const plist = byPrefix20.get(p20);
      if (plist) plist.push(i);
      else byPrefix20.set(p20, [i]);
    }
  }

  const pickUnused = (arr: number[] | undefined): number => {
    if (!arr) return -1;
    for (let i = 0; i < arr.length; i++) {
      if (!usedExcel.has(arr[i])) return arr[i];
    }
    return -1;
  };

  for (const p of pdfItens) {
    const pNorm = norm(p.descricao);
    const pk = buildMatchKey(p, pNorm);
    let idx = pickUnused(byKey.get(pk));
    if (idx < 0) {
      const p20 = pNorm.slice(0, 20);
      if (p20.length >= 10) {
        idx = pickUnused(byPrefix20.get(p20));
      }
    }

    if (idx < 0) {
      divs.push({
        codigoSinapi: p.codigoSinapi || '—',
        descricao: p.descricao,
        tipo: 'so_pdf',
        qtdPdf: p.quantidade,
        qtdExcel: 0,
        unitPdf: p.valorUnitario,
        unitExcel: 0,
        totalPdf: p.valorTotal,
        totalExcel: 0,
        diferencaTotal: p.valorTotal,
      });
      continue;
    }

    usedExcel.add(idx);
    const e = excelItens[idx];
    const dQtd = Math.abs(p.quantidade - e.quantidade);
    const dUnit = Math.abs(p.valorUnitario - e.valorUnitario);
    const dTot = Number((p.valorTotal - e.valorTotal).toFixed(2));

    // Ignora diferenças de centavos de arredondamento (até R$ 0,50)
    if (Math.abs(dTot) > 0) {
      let tipo: ItemDivergence['tipo'] = 'total_dif';
      if (dUnit > 0.1) tipo = 'unit_dif';
      else if (dQtd > 0.02) tipo = 'qtd_dif';
      divs.push({
        codigoSinapi: p.codigoSinapi || e.codigoSinapi || '—',
        descricao: p.descricao || e.descricao,
        tipo,
        qtdPdf: p.quantidade,
        qtdExcel: e.quantidade,
        unitPdf: p.valorUnitario,
        unitExcel: e.valorUnitario,
        totalPdf: p.valorTotal,
        totalExcel: e.valorTotal,
        diferencaTotal: dTot,
      });
    }
  }

  for (let i = 0; i < excelItens.length; i++) {
    if (usedExcel.has(i)) continue;
    const e = excelItens[i];
    divs.push({
      codigoSinapi: e.codigoSinapi || '—',
      descricao: e.descricao,
      tipo: 'so_excel',
      qtdPdf: 0,
      qtdExcel: e.quantidade,
      unitPdf: 0,
      unitExcel: e.valorUnitario,
      totalPdf: 0,
      totalExcel: e.valorTotal,
      diferencaTotal: Number((-e.valorTotal).toFixed(2)),
    });
  }

  return divs.sort((a, b) => Math.abs(b.diferencaTotal) - Math.abs(a.diferencaTotal));
}

function parseNum(val: unknown): number {
  if (typeof val === 'number') return Number.isFinite(val) ? val : 0;
  if (val === null || val === undefined) return 0;
  let s = String(val)
    .replace(/R\$/gi, '')
    .replace(/\b(?:M²|M2|M³|M3|UN|UND|CJ|M)\b/gi, '')
    .replace(/\s+/g, '')
    .trim();
  if (!s || s === '-' || s === '--') return 0;
  if (s.includes(',') && s.includes('.')) s = s.replace(/\./g, '').replace(',', '.');
  else if (s.includes(',')) s = s.replace(',', '.');
  const n = Number.parseFloat(s);
  return Number.isFinite(n) ? n : 0;
}

function findColByPriority(
  headers: string[],
  matchGroups: Array<(c: string) => boolean>,
  excludeIdx: number[] = []
): number {
  for (const matcher of matchGroups) {
    const idx = headers.findIndex(
      (c, i) => !excludeIdx.includes(i) && c.length > 0 && matcher(c)
    );
    if (idx >= 0) return idx;
  }
  return -1;
}

function isPureCodeOrNumber(s: string): boolean {
  const t = s.trim();
  if (!t) return true;
  return /^[\d.,\-/\\:\s]+$/.test(t);
}

function roundMoney2(n: number): number {
  return Number((Number.isFinite(n) ? n : 0).toFixed(2));
}

function cleanCpf11(raw: unknown): string {
  const digits = String(raw ?? '').replace(/\D/g, '');
  if (!digits) return '';
  if (digits.length === 11) return digits;
  if (digits.length >= 7 && digits.length < 11) return digits.padStart(11, '0');
  return '';
}

interface Real19ColMap {
  laudo: number;
  dataVisita: number;
  titular: number;
  cpf: number;
  municipio: number;
  nucleo: number;
  poligonal: number;
  setor: number;
  quadra: number;
  unidade: number;
  lote: number;
  item: number;
  tipoServico: number;
  codigoSinapi: number;
  servico: number;
  unidadeMedida: number;
  quantidade: number;
  precoUnitario: number;
  valorTotal: number;
}

/**
 * Detecta o cabeçalho exato da 3ª linha (índice 2, ignorando linhas 1 e 2)
 * com as 19 colunas reais do modelo Morar Bem PE.
 */
function detectReal19Headers(row3: unknown[]): Real19ColMap | null {
  if (!row3 || row3.length < 10) return null;
  const cols = row3.map((c) => norm(String(c ?? '')));

  const findExactOrContains = (patterns: RegExp[]): number => {
    for (const re of patterns) {
      const idx = cols.findIndex((h) => h.length > 0 && re.test(h));
      if (idx >= 0) return idx;
    }
    return -1;
  };

  const map: Real19ColMap = {
    laudo: findExactOrContains([
      /^LAUDO$/,
      /^N[º°O.]?\s*(?:DO\s+)?LAUDO$/,
      /^NUM(?:ERO)?\s*(?:DO\s+)?LAUDO$/,
      /^LAUDO\s*N[º°O.]?$/,
      /\bLAUDO\b/,
    ]),
    dataVisita: findExactOrContains([/^DATA\s+DA?\s*VISITA$/, /DATA.*VISITA/]),
    titular: findExactOrContains([/^TITULAR$/, /PROPRIETARIO|BENEFICIARIO/]),
    cpf: findExactOrContains([/^CPF$/]),
    municipio: findExactOrContains([/^MUNICIPIO$/]),
    nucleo: findExactOrContains([/^NUCLEO$/]),
    poligonal: findExactOrContains([/^POLIGONAL$/]),
    setor: findExactOrContains([/^SETOR$/]),
    quadra: findExactOrContains([/^QUADRA$/]),
    unidade: findExactOrContains([/^UNIDADE$/]),
    lote: findExactOrContains([/^LOTE$/]),
    item: findExactOrContains([/^ITEM$/]),
    tipoServico: findExactOrContains([/^TIPO\s+DE\s+SERVICO$/, /TIPO.*SERVIC/]),
    codigoSinapi: findExactOrContains([/^CODIGO\s+SINAPI$/, /COD\.?\s*SINAPI/, /SINAPI/]),
    servico: findExactOrContains([/^SERVICO$/, /^DESCRICAO$/]),
    unidadeMedida: findExactOrContains([/^UNIDADE\s+(?:DE\s+)?MEDIDA$/, /^UNID\.?$/]),
    quantidade: findExactOrContains([/^QUANTIDADE$/, /^QTD\.?$/]),
    precoUnitario: findExactOrContains([/^PRECO\s+UNITARIO$/, /^VALOR\s+UNITARIO$/, /UNITARIO/]),
    valorTotal: findExactOrContains([/^VALOR\s+TOTAL$/, /^TOTAL$/]),
  };

  // Precisa confirmar as colunas-chave reais da linha 3
  const matchedCount = Object.values(map).filter((v) => v >= 0).length;
  const hasCore =
    map.cpf >= 0 &&
    map.codigoSinapi >= 0 &&
    map.quantidade >= 0 &&
    map.precoUnitario >= 0 &&
    map.valorTotal >= 0 &&
    (map.servico >= 0 || map.tipoServico >= 0);

  return hasCore && matchedCount >= 10 ? map : null;
}

export interface ParsedOsExcelRecord {
  snapshot: OsExcelSnapshot;
  wcAnalysis: WcExcelAnalysis;
  sinapiEntries: SinapiPriceEntry[];
}

/**
 * Extrai 1 ou mais OS (separadas por CPF de 11 dígitos) de um arquivo Excel real
 * cuja linha 3 contém o cabeçalho das 19 colunas oficiais.
 * Retorna lista vazia se o arquivo não seguir o layout de 19 colunas na linha 3.
 */
export async function extrairOsExcelPorCpf(file: File): Promise<ParsedOsExcelRecord[]> {
  const buf = await file.arrayBuffer();
  const wb = XLSX.read(buf, { type: 'array', cellDates: false });
  const parsedFn = parseNomeArquivoLaudo(file.name);

  for (const sheetName of wb.SheetNames) {
    const ws = wb.Sheets[sheetName];
    if (!ws) continue;
    const rows = XLSX.utils.sheet_to_json<unknown[]>(ws, { header: 1, defval: '' });
    if (rows.length < 4) continue;

    // Cabeçalho OBRIGATORIAMENTE na 3ª linha (índice 2; ignora linhas 1 e 2)
    const colMap = detectReal19Headers(rows[2] || []);
    if (!colMap) continue;

    const grouped = new Map<
      string,
      {
        cpfLimpo: string;
        titular: string;
        laudo: string;
        dataVisita: string;
        municipio: string;
        nucleo: string;
        poligonal: string;
        setor: string;
        quadra: string;
        unidade: string;
        lote: string;
        itens: ServiceItem[];
      }
    >();

    for (let r = 3; r < rows.length; r++) {
      const row = rows[r] || [];
      if (row.every((c) => String(c ?? '').trim() === '')) continue;

      const cpfRaw = colMap.cpf >= 0 ? row[colMap.cpf] : '';
      const cpfLimpo = cleanCpf11(cpfRaw) || parsedFn.cpfLimpo || '';
      const titular = colMap.titular >= 0 ? String(row[colMap.titular] ?? '').trim() : '';
      const codSinapi = colMap.codigoSinapi >= 0 ? String(row[colMap.codigoSinapi] ?? '').trim() : '';
      const servico = colMap.servico >= 0 ? String(row[colMap.servico] ?? '').trim() : '';
      const tipoServico = colMap.tipoServico >= 0 ? String(row[colMap.tipoServico] ?? '').trim() : '';
      const und = colMap.unidadeMedida >= 0 ? String(row[colMap.unidadeMedida] ?? '').trim() : 'UN';
      const qtd = colMap.quantidade >= 0 ? parseNum(row[colMap.quantidade]) : 0;
      const unitP = colMap.precoUnitario >= 0 ? parseNum(row[colMap.precoUnitario]) : 0;
      const totRaw = colMap.valorTotal >= 0 ? parseNum(row[colMap.valorTotal]) : 0;

      // Ignora eventuais linhas de rodapé/totalização sem descrição ou sem valores
      const descCheck = norm(servico || tipoServico);
      if (/^(TOTAL\s+GERAL|SUBTOTAL|VALOR\s+TOTAL|TOTAL\s+DO\s+LAUDO)/.test(descCheck)) {
        continue;
      }
      if (!servico && !codSinapi) continue;
      if (qtd <= 0 && unitP <= 0 && totRaw <= 0) continue;

      const valorTotal = roundMoney2(totRaw > 0 ? totRaw : qtd * unitP);
      const valorUnitario = roundMoney2(unitP > 0 ? unitP : qtd > 0 ? valorTotal / qtd : 0);

      const groupKey = cpfLimpo || `SEM_CPF_${parsedFn.seloUh || file.name}`;
      let rec = grouped.get(groupKey);
      if (!rec) {
        rec = {
          cpfLimpo,
          titular: limparNomeTitular(titular || parsedFn.proprietario || ''),
          laudo: colMap.laudo >= 0 ? String(row[colMap.laudo] ?? '').trim() : '',
          dataVisita: colMap.dataVisita >= 0 ? String(row[colMap.dataVisita] ?? '').trim() : '',
          municipio: colMap.municipio >= 0 ? String(row[colMap.municipio] ?? '').trim() : '',
          nucleo: colMap.nucleo >= 0 ? String(row[colMap.nucleo] ?? '').trim() : '',
          poligonal: colMap.poligonal >= 0 ? String(row[colMap.poligonal] ?? '').trim() : '',
          setor: colMap.setor >= 0 ? String(row[colMap.setor] ?? '').trim() : '',
          quadra: colMap.quadra >= 0 ? String(row[colMap.quadra] ?? '').trim() : '',
          unidade: colMap.unidade >= 0 ? String(row[colMap.unidade] ?? '').trim() : '',
          lote: colMap.lote >= 0 ? String(row[colMap.lote] ?? '').trim() : '',
          itens: [],
        };
        grouped.set(groupKey, rec);
      } else {
        if (!rec.laudo && colMap.laudo >= 0) {
          const nextLaudo = String(row[colMap.laudo] ?? '').trim();
          if (nextLaudo) rec.laudo = nextLaudo;
        }
        if (!rec.titular && titular) {
          rec.titular = limparNomeTitular(titular);
        }
      }

      rec.itens.push({
        id: uid('xlsi'),
        codigoSinapi: codSinapi ? codSinapi.toUpperCase() : '-',
        categoria: tipoServico || 'SERVIÇOS DE REFORMA',
        descricao: servico || tipoServico || `SERVIÇO ${codSinapi}`,
        unidade: und ? und.toUpperCase() : 'UN',
        quantidade: Number(qtd.toFixed(4)),
        valorUnitario,
        valorTotal,
      });
    }

    if (grouped.size === 0) continue;

    const results: ParsedOsExcelRecord[] = [];
    for (const rec of grouped.values()) {
      const totalCalculado = roundMoney2(
        rec.itens.reduce((acc, it) => acc + it.valorTotal, 0)
      );
      const wcRes = analisarServicosWc(rec.itens, 'excel');
      const seloFromRow =
        rec.quadra && rec.unidade
          ? formatarSeloUhCodigo(rec.quadra, rec.unidade)
          : '';
      const seloUh = parsedFn.matchedPattern
        ? formatarSeloUhCodigo(parsedFn.seloUh)
        : seloFromRow;
      const seloNorm = normalizarChaveSelo(seloUh || rec.quadra || '');

      const sinapiEntries: SinapiPriceEntry[] = rec.itens
        .filter((it) => it.codigoSinapi && it.codigoSinapi !== '-' && it.valorUnitario > 0)
        .map((it) => ({
          codigo: it.codigoSinapi.trim().toUpperCase(),
          selo: seloNorm,
          categoria: it.categoria,
          descricao: it.descricao,
          unidade: it.unidade,
          precoUnitario: it.valorUnitario,
          ocorrencias: 1,
          laudos: [file.name],
        }));

      results.push({
        snapshot: {
          arquivo: file.name,
          cpfLimpo: rec.cpfLimpo,
          seloUh,
          proprietario: rec.titular,
          laudo: rec.laudo || undefined,
          dataVisita: rec.dataVisita || undefined,
          municipio: rec.municipio || undefined,
          nucleo: rec.nucleo || undefined,
          poligonal: rec.poligonal || undefined,
          setor: rec.setor || undefined,
          quadra: rec.quadra || undefined,
          unidade: rec.unidade || undefined,
          lote: rec.lote || undefined,
          cabecalhoLinha3: true,
          totalReportado: totalCalculado,
          totalCalculado,
          erroSoma: 0,
          itens: rec.itens,
          updatedAt: new Date().toISOString(),
        },
        wcAnalysis: {
          arquivo: file.name,
          temCeramicaWc: wcRes.temCeramicaWc,
          areaCeramicaPisoM2: wcRes.areaCeramicaPisoM2,
          areaCeramicaParedeM2: wcRes.areaCeramicaParedeM2,
          valorCeramicaWc: wcRes.valorCeramicaWc,
          outrosServicosTags: wcRes.outrosServicosTags,
          itensCeramica: wcRes.itensCeramica,
          itensOutrosWc: wcRes.itensOutrosWc,
          valorTotalWc: wcRes.valorTotalWc,
          updatedAt: new Date().toISOString(),
        },
        sinapiEntries,
      });
    }

    return results;
  }

  return [];
}

/**
 * Lê uma planilha Excel (.xlsx/.xls/.csv) de OS individual completa:
 * prioriza o layout real de 19 colunas na linha 3 (ignorando linhas 1 e 2).
 * Se não estiver nesse layout, utiliza detecção automática de fallback para compatibilidade legada.
 */
export async function importarOsExcelIndividual(file: File): Promise<{
  snapshot: OsExcelSnapshot;
  wcAnalysis: WcExcelAnalysis;
  sinapiEntries: SinapiPriceEntry[];
}> {
  const real19 = await extrairOsExcelPorCpf(file);
  if (real19.length === 1) {
    return real19[0];
  }
  if (real19.length > 1) {
    return real19[0];
  }

  const buf = await file.arrayBuffer();
  const wb = XLSX.read(buf, { type: 'array', cellDates: false });

  const sheetScore = (n: string) => {
    const u = norm(n);
    if (u.includes('LAUDO_ORIGINAL') || u.includes('LAUDO') || u.includes('ORCAMENTO')) return 0;
    if (u.includes('PLANILHA') || u.includes('SERVICO') || u.includes('OS')) return 1;
    if (u.includes('COMPLEMENTO')) return 2;
    if (u.includes('RESUMO')) return 3;
    if (u.includes('BANCO_PRECO') || u.includes('BANCO_SERVICO') || u.includes('CROQUI')) return 9;
    if (u.includes('MEMORIA')) return 8;
    return 4;
  };

  const orderedSheets = [...wb.SheetNames].sort((a, b) => sheetScore(a) - sheetScore(b));
  const primarySheets = orderedSheets.filter((n) => sheetScore(n) < 8);
  const fallbackSheets = orderedSheets.filter((n) => sheetScore(n) >= 8);

  const parsedFn = parseNomeArquivoLaudo(file.name);
  let headerCpf = parsedFn.cpfLimpo || '';
  let headerLaudo = '';
  let totalReportado = 0;
  const itens: ServiceItem[] = [];

  const extractFromSheets = (sheetList: string[]) => {
    for (const sheetName of sheetList) {
      const ws = wb.Sheets[sheetName];
      if (!ws) continue;
      const rows = XLSX.utils.sheet_to_json<unknown[]>(ws, { header: 1, defval: '' });
      if (rows.length === 0) continue;

      // CPF nas primeiras linhas
      if (!headerCpf) {
        for (let r = 0; r < Math.min(30, rows.length); r++) {
          const lineText = (rows[r] || []).map((c) => String(c || '')).join(' ');
          const cpfM = lineText.match(/\b(\d{3}\.?\d{3}\.?\d{3}-?\d{2})\b/);
          if (cpfM) {
            const d = cleanCpf11(cpfM[1]);
            if (d.length === 11) {
              headerCpf = d;
              break;
            }
          }
        }
      }

      const maxHeaderScan = Math.min(120, rows.length);
      let colCod = -1;
      let colCat = -1;
      let colDesc = -1;
      let colUnd = -1;
      let colQtd = -1;
      let colUnit = -1;
      let colTot = -1;
      let colLaudo = -1;
      let startRow = -1;

      const detectHeaderAt = (headerRow: string[]) => {
        const descIdx = findColByPriority(headerRow, [
          (c) => c.includes('descri') || c.includes('discrimin') || c.includes('especific'),
          (c) =>
            c.includes('servico') ||
            c.includes('atividade') ||
            c.includes('composic') ||
            c.includes('elemento') ||
            c.includes('etapa'),
          (c) => c.includes('objeto') || c.includes('produto') || c.includes('material') || c.includes('nome'),
        ]);

        const codIdx = findColByPriority(
          headerRow,
          [
            (c) => c.includes('sinapi'),
            (c) => c.includes('codigo') || c === 'cod' || c === 'cod.' || c.startsWith('cod '),
            (c) => c.includes('referencia') || c === 'ref' || c === 'ref.' || c.includes('insumo'),
          ],
          descIdx >= 0 ? [descIdx] : []
        );

        const qtdIdx = findColByPriority(
          headerRow,
          [
            (c) =>
              (c.includes('qtd') ||
                c.includes('qtde') ||
                c.includes('qnt') ||
                c.includes('quant') ||
                c === 'qt' ||
                c === 'qt.') &&
              !c.includes('%'),
            (c) => c.includes('medid') && !c.includes('valor') && !c.includes('total') && !c.includes('%'),
          ],
          [descIdx, codIdx].filter((i) => i >= 0)
        );

        const undIdx = findColByPriority(
          headerRow,
          [(c) => c === 'un' || c === 'un.' || c === 'und' || c === 'und.' || c.includes('unid') || c === 'u.m.'],
          [descIdx, codIdx, qtdIdx].filter((i) => i >= 0)
        );

        const unitIdx = findColByPriority(
          headerRow,
          [
            (c) => c.includes('unit') && c.includes('bdi'),
            (c) => c.includes('unit') || c.includes('p.unit') || c.includes('v.unit') || c.includes('preco u'),
            (c) => c.includes('unitario') || c.includes('vl. unit') || c.includes('val. unit'),
          ],
          [descIdx, codIdx, qtdIdx, undIdx].filter((i) => i >= 0)
        );

        const totIdx = findColByPriority(
          headerRow,
          [
            (c) => c.includes('total') && c.includes('bdi') && !c.includes('sub'),
            (c) => (c.includes('valor tot') || c.includes('v.total') || c.includes('preco tot') || c.includes('custo tot')) && !c.includes('sub'),
            (c) => c.includes('total') && !c.includes('sub') && !c.includes('geral'),
            (c) => c.includes('total') || c.includes('custo') || c === 'valor' || c.includes('valor (r$)') || c.includes('valor r$'),
          ],
          [descIdx, codIdx, qtdIdx, undIdx, unitIdx].filter((i) => i >= 0)
        );

        const catIdx = findColByPriority(
          headerRow,
          [(c) => c.includes('categ') || c.includes('grupo') || c.includes('ambien') || c.includes('fonte') || c.includes('base')],
          [descIdx, codIdx, qtdIdx, undIdx, unitIdx, totIdx].filter((i) => i >= 0)
        );

        const ok =
          descIdx >= 0 && (qtdIdx >= 0 || totIdx >= 0 || unitIdx >= 0);
        if (!ok && codIdx >= 0 && qtdIdx >= 0) {
          // Fallback extremo: se só achou código + qtd, tenta pegar a maior coluna textual à direita do código
          const fallbackDesc = findColByPriority(
            headerRow,
            [(c) => c === 'item' || c.length >= 3],
            [codIdx, qtdIdx, undIdx, unitIdx, totIdx].filter((i) => i >= 0)
          );
          if (fallbackDesc >= 0) {
            return {
              ok: true,
              codIdx,
              catIdx,
              descIdx: fallbackDesc,
              undIdx,
              qtdIdx,
              unitIdx,
              totIdx,
            };
          }
        }
        return { ok, codIdx, catIdx, descIdx, undIdx, qtdIdx, unitIdx, totIdx };
      };

      for (let r = 0; r < maxHeaderScan; r++) {
        const row1 = (rows[r] || []).map((c) => norm(String(c || '')).toLowerCase());
        const d1 = detectHeaderAt(row1);
        if (d1.ok && d1.unitIdx >= 0 && d1.totIdx >= 0) {
          colCod = d1.codIdx;
          colCat = d1.catIdx;
          colDesc = d1.descIdx;
          colUnd = d1.undIdx;
          colQtd = d1.qtdIdx;
          colUnit = d1.unitIdx;
          colTot = d1.totIdx;
          startRow = r + 1;
          break;
        }

        // Tenta cabeçalho duplo (células mescladas em 2 linhas)
        if (r + 1 < maxHeaderScan) {
          const row2 = (rows[r + 1] || []).map((c) => norm(String(c || '')).toLowerCase());
          const width = Math.max(row1.length, row2.length);
          const merged = Array.from({ length: width }, (_, idx) =>
            `${row1[idx] || ''} ${row2[idx] || ''}`.trim()
          );
          const d2 = detectHeaderAt(merged);
          if (d2.ok && (d2.unitIdx >= 0 || d2.totIdx >= 0) && (!d1.ok || (d2.unitIdx >= 0 && d2.totIdx >= 0))) {
            colCod = d2.codIdx;
            colCat = d2.catIdx;
            colDesc = d2.descIdx;
            colUnd = d2.undIdx;
            colQtd = d2.qtdIdx;
            colUnit = d2.unitIdx;
            colTot = d2.totIdx;
            startRow = r + 2;
            break;
          }
        }

        if (d1.ok) {
          colCod = d1.codIdx;
          colCat = d1.catIdx;
          colDesc = d1.descIdx;
          colUnd = d1.undIdx;
          colQtd = d1.qtdIdx;
          colUnit = d1.unitIdx;
          colTot = d1.totIdx;
          startRow = r + 1;
          break;
        }
      }

      if (startRow < 0) continue;

      const headerSourceRow = (rows[startRow - 1] || []).map((c) => norm(String(c || '')).toLowerCase());
      colLaudo = headerSourceRow.findIndex(
        (c) =>
          c === 'laudo' ||
          /^n[º°o.]?\s*(?:do\s+)?laudo$/.test(c) ||
          /^num(?:ero)?\s*(?:do\s+)?laudo$/.test(c) ||
          /^laudo\s*n[º°o.]?$/.test(c) ||
          /\blaudo\b/.test(c)
      );

      const sheetItens: ServiceItem[] = [];
      for (let r = startRow; r < rows.length; r++) {
        const row = rows[r] || [];
        if (row.every((c) => String(c || '').trim() === '')) continue;

        if (!headerLaudo && colLaudo >= 0) {
          const lVal = String(row[colLaudo] ?? '').trim();
          if (lVal) headerLaudo = lVal;
        }

        const cod = colCod >= 0 ? String(row[colCod] || '').trim() : '';
        const cat = colCat >= 0 ? String(row[colCat] || '').trim() : '';
        let desc = colDesc >= 0 ? String(row[colDesc] || '').trim() : '';
        const und = colUnd >= 0 ? String(row[colUnd] || '').trim() : 'UN';
        const qtd = colQtd >= 0 ? parseNum(row[colQtd]) : 0;
        const unitP = colUnit >= 0 ? parseNum(row[colUnit]) : 0;
        const tot = colTot >= 0 ? parseNum(row[colTot]) : 0;

        // Se a célula de descrição estiver vazia ou for só numeração (ex: "1.1"), procura o texto real na linha
        if (!desc || isPureCodeOrNumber(desc)) {
          const textCandidate = row
            .map((cell, ci) => ({
              ci,
              txt: String(cell || '').trim(),
            }))
            .filter(
              (x) =>
                x.ci !== colCod &&
                x.ci !== colUnd &&
                x.ci !== colQtd &&
                x.ci !== colUnit &&
                x.ci !== colTot &&
                x.txt.length >= 6 &&
                !isPureCodeOrNumber(x.txt)
            )
            .sort((a, b) => b.txt.length - a.txt.length)[0];
          if (textCandidate) {
            desc = textCandidate.txt;
          }
        }

        const rowJoined = norm(row.map((c) => String(c || '')).join(' '));
        if (
          /^(SUBTOTAL|TOTAL\s+GERAL|VALOR\s+TOTAL|TOTAL\s+DO\s+LAUDO|TOTAL\s+DA\s+OS|TOTAL\s+ORCAD|TOTAL\s+COM\s+BDI|TOTAL\s+SEM\s+BDI)/.test(
            norm(desc)
          ) ||
          /\b(TOTAL\s+GERAL|VALOR\s+TOTAL\s+DA\s+OS|TOTAL\s+DO\s+LAUDO|TOTAL\s+DO\s+ORCAMENTO)\b/.test(
            rowJoined
          )
        ) {
          const numericCandidates = row
            .map((c) => parseNum(c))
            .filter((n) => Number.isFinite(n) && n > 100 && n < 500000);
          const cand = tot > 0 ? tot : numericCandidates.length > 0 ? Math.max(...numericCandidates) : 0;
          if (Number.isFinite(cand) && cand > totalReportado) {
            totalReportado = cand;
          }
          continue;
        }

        if (!desc || desc.length < 4 || isPureCodeOrNumber(desc)) continue;
        // Ignora repetição de cabeçalho no meio da planilha
        if (/^(DESCRICAO|DISCRIMINACAO|SERVICO|ESPECIFICACAO)$/.test(norm(desc))) continue;
        if (qtd <= 0 && tot <= 0 && unitP <= 0) continue;

        const finalTot = tot > 0 ? tot : Number((qtd * unitP).toFixed(2));
        const finalUnit = unitP > 0 ? unitP : qtd > 0 ? Number((finalTot / qtd).toFixed(2)) : 0;

        sheetItens.push({
          id: uid('xlsi'),
          codigoSinapi: cod || '-',
          categoria: cat || sheetName,
          descricao: desc,
          unidade: und || 'UN',
          quantidade: qtd,
          valorUnitario: finalUnit,
          valorTotal: finalTot,
        });
      }

      if (sheetItens.length > 0) {
        itens.push(...sheetItens);
        const upName = norm(sheetName);
        if (
          sheetItens.length >= 5 &&
          (upName.includes('LAUDO_ORIGINAL') || upName.includes('ORCAMENTO') || upName.includes('LAUDO'))
        ) {
          break;
        }
      }
    }
  };

  extractFromSheets(primarySheets);
  if (itens.length === 0 && fallbackSheets.length > 0) {
    extractFromSheets(fallbackSheets);
  }

  const totalCalculado = Number(itens.reduce((a, it) => a + it.valorTotal, 0).toFixed(2));
  const finalReportado = totalReportado > 0 ? Number(totalReportado.toFixed(2)) : totalCalculado;
  const erroSoma = Number((totalCalculado - finalReportado).toFixed(2));

  const wcRes = analisarServicosWc(itens, 'excel');
  const seloNorm = normalizarChaveSelo(parsedFn.seloUh || parsedFn.selo || '');

  const sinapiEntries: SinapiPriceEntry[] = itens
    .filter((it) => it.codigoSinapi && it.codigoSinapi !== '-' && it.valorUnitario > 0)
    .map((it) => ({
      codigo: it.codigoSinapi.trim().toUpperCase(),
      selo: seloNorm,
      categoria: it.categoria,
      descricao: it.descricao,
      unidade: it.unidade,
      precoUnitario: it.valorUnitario,
      ocorrencias: 1,
      laudos: [file.name],
    }));

  return {
    snapshot: {
      arquivo: file.name,
      cpfLimpo: headerCpf,
      seloUh: parsedFn.matchedPattern ? formatarSeloUhCodigo(parsedFn.seloUh) : '',
      proprietario: parsedFn.matchedPattern ? limparNomeTitular(parsedFn.proprietario) : '',
      laudo: headerLaudo || undefined,
      totalReportado: finalReportado,
      totalCalculado,
      erroSoma,
      itens,
      updatedAt: new Date().toISOString(),
    },
    wcAnalysis: {
      arquivo: file.name,
      temCeramicaWc: wcRes.temCeramicaWc,
      areaCeramicaPisoM2: wcRes.areaCeramicaPisoM2,
      areaCeramicaParedeM2: wcRes.areaCeramicaParedeM2,
      valorCeramicaWc: wcRes.valorCeramicaWc,
      outrosServicosTags: wcRes.outrosServicosTags,
      itensCeramica: wcRes.itensCeramica,
      itensOutrosWc: wcRes.itensOutrosWc,
      valorTotalWc: wcRes.valorTotalWc,
      updatedAt: new Date().toISOString(),
    },
    sinapiEntries,
  };
}

export interface CategoryLineItem {
  codigoSinapi: string;
  descricao: string;
  unidade: string;
  quantidade: number;
  valorUnitario: number;
  valorTotal: number;
}

export interface CategorySummary {
  category: OsServiceCategory;
  label: string;
  count: number;
  totalValor: number;
  confiancaMedia?: number;
  justificativaTop?: string;
  itens: CategoryLineItem[];
}

export interface ElectricalAuditIssue {
  severidade: 'critico' | 'alerta';
  titulo: string;
  detalhe: string;
}

export interface ElectricalAuditSummary {
  totalItens: number;
  valorTotal: number;
  metrosCabo15: number;
  metrosCabo25: number;
  metrosCabo40Plus: number;
  temChuveiro: boolean;
  temQdcOuDisjuntor: boolean;
  temPontosOuTomadas: boolean;
  divergenciasEletricas: number;
  errosCalculoEletrico: number;
  alertas: ElectricalAuditIssue[];
  temProblema: boolean;
}

export interface OsServiceAuditSummary {
  categorias: CategorySummary[];
  calculoPdf: CalcAuditResult | null;
  calculoExcel: CalcAuditResult | null;
  divergenciasItens: ItemDivergence[];
  ceramicaWcInferida: boolean;
  ceramicaWcConfiancaPct: number;
  ceramicaWcJustificativa: string;
  omissaoCeramicaWc: boolean;
  custoCeramicaWcEstimado: number;
  eletrica: ElectricalAuditSummary;
  temAlgumErroCalculo: boolean;
}

function isElectricalText(ctx: string): boolean {
  return /\b(ELETRIC|CABO\s+DE?\s*COBRE|FIO\s+(?:FLEXIV|SOLIDO|COBRE)|DISJUNT|QUADRO\s+DE\s+DISTRIB|QDC|TOMADA|INTERRUPTOR|ELETRODUT|CONDUIT|LUMINAR|PONTO\s+DE\s+(?:LUZ|TOMADA)|CAIXA\s+4X2|CAIXA\s+4X4|DR\b|DPS\b|ATERRAMENTO|CHUVEIRO\s+ELETRIC)\b/.test(
    ctx
  );
}

function parseCableGauge(descN: string): '1.5' | '2.5' | '4.0+' | null {
  if (/\b(?:CABO|FIO|CONDUTOR)\b/.test(descN) || /\bMM2\b|\bMM²\b/.test(descN)) {
    if (/(?:^|[^\d])(?:4[.,]0|4|6[.,]0|6|10[.,]0|10)\s*(?:MM2|MM²|MM)\b/.test(descN)) {
      return '4.0+';
    }
    if (/(?:^|[^\d])2[.,]5\s*(?:MM2|MM²|MM)\b/.test(descN)) {
      return '2.5';
    }
    if (/(?:^|[^\d])1[.,]5\s*(?:MM2|MM²|MM)\b/.test(descN)) {
      return '1.5';
    }
  }
  return null;
}

export function auditarParteEletrica(
  sourceItems: ServiceItem[],
  divergenciasItens: ItemDivergence[],
  calculoPdf: CalcAuditResult | null,
  calculoExcel: CalcAuditResult | null,
  unit?: MorarBemUnit
): ElectricalAuditSummary {
  let totalItens = 0;
  let valorTotal = 0;
  let metrosCabo15 = 0;
  let metrosCabo25 = 0;
  let metrosCabo40Plus = 0;
  let temChuveiro = false;
  let temQdcOuDisjuntor = false;
  let temDisjuntorChuveiro = false;
  let temPontosOuTomadas = false;

  for (const it of sourceItems) {
    const descN = norm(it.descricao);
    const ctx = norm(`${it.categoria} ${it.descricao}`);
    const isElec = isElectricalText(ctx);
    const gauge = parseCableGauge(descN);

    // A simple plastic shower is hydraulic, not proof of an electric shower circuit.
    if (/\bCHUVEIRO\b/.test(descN) && !/PLASTICO|BRANCO SIMPLES/.test(descN)) {
      temChuveiro = true;
    }

    if (!isElec && !gauge) continue;

    totalItens += 1;
    valorTotal += Number(it.valorTotal) || 0;

    if (/\b(QDC|QUADRO\s+DE\s+DISTRIB|DISJUNTOR|DR\b|DPS\b|ATERRAMENTO)\b/.test(descN)) {
      temQdcOuDisjuntor = true;
      if (/\b(32\s*A|40\s*A|50\s*A|BIPOLAR|CHUVEIRO)\b/.test(descN)) {
        temDisjuntorChuveiro = true;
      }
    }

    if (/\b(TOMADA|INTERRUPTOR|PONTO\s+DE\s+LUZ|LUMINAR|LAMPADA|CAIXA\s+4X2)\b/.test(descN)) {
      temPontosOuTomadas = true;
    }

    const un = norm(it.unidade);
    const qtd = Number(it.quantidade) || 0;
    if (gauge && (!un || un === 'M' || un === 'ML' || un === 'MT' || un === 'METRO' || un === 'METROS')) {
      if (gauge === '1.5') metrosCabo15 += qtd;
      else if (gauge === '2.5') metrosCabo25 += qtd;
      else metrosCabo40Plus += qtd;
    }
  }

  const divergenciasEletricas = divergenciasItens.filter((d) =>
    isElectricalText(norm(d.descricao))
  ).length;

  const errosCalculoEletrico = [
    ...(calculoPdf?.errosLinha || []),
    ...(calculoExcel?.errosLinha || []),
  ].filter((e) => isElectricalText(norm(e.descricao))).length;

  const alertas: ElectricalAuditIssue[] = [];

  if (errosCalculoEletrico > 0) {
    alertas.push({
      severidade: 'critico',
      titulo: 'Erro de cálculo em item elétrico',
      detalhe: `${errosCalculoEletrico} linha(s) elétrica(s) com Qtd × Unitário diferente do total informado.`,
    });
  }

  if (divergenciasEletricas > 0) {
    alertas.push({
      severidade: 'critico',
      titulo: 'Divergência PDF × Excel na elétrica',
      detalhe: `${divergenciasEletricas} item(ns) elétrico(s) diferente(s) ou ausente(s) entre PDF e planilha.`,
    });
  }

  if (temChuveiro && metrosCabo40Plus <= 0 && totalItens > 0) {
    alertas.push({
      severidade: 'critico',
      titulo: 'Chuveiro sem cabo 4,0 / 6,0 mm²',
      detalhe: 'Há chuveiro previsto na OS, mas nenhum metro de cabo dedicado (4,0/6,0 mm²) foi identificado.',
    });
  }

  if (temChuveiro && !temDisjuntorChuveiro && totalItens > 0) {
    alertas.push({
      severidade: 'alerta',
      titulo: 'Verificar disjuntor do chuveiro (32A/40A)',
      detalhe: 'Não foi encontrado disjuntor de proteção compatível para circuito de chuveiro.',
    });
  }

  if (temPontosOuTomadas && metrosCabo15 <= 0 && metrosCabo25 <= 0) {
    alertas.push({
      severidade: 'critico',
      titulo: 'Pontos/tomadas sem fiação (1,5 ou 2,5 mm²)',
      detalhe: 'Foram lançados pontos, tomadas ou interruptores sem metragem de cabo correspondente.',
    });
  }

  if (totalItens >= 4 && !temQdcOuDisjuntor) {
    alertas.push({
      severidade: 'alerta',
      titulo: 'Sem QDC / disjuntor identificado',
      detalhe: 'Há vários itens elétricos na OS, mas nenhum quadro (QDC) ou disjuntor de proteção.',
    });
  }

  // Comparação rápida com área do croqui (regra prática: ~2,2m de cabo 1,5 e ~5,5m de cabo 2,5 por m² de UH)
  const areaUh = unit?.ambientes?.reduce((acc, a) => acc + (a.areaM2 || 0), 0) || 0;
  if (areaUh >= 18 && totalItens > 0) {
    const refTotal = areaUh * 6.5;
    const orcTotal = metrosCabo15 + metrosCabo25 + metrosCabo40Plus;
    if (orcTotal > 0 && orcTotal < refTotal * 0.45) {
      alertas.push({
        severidade: 'alerta',
        titulo: 'Metragem de cabos abaixo do croqui',
        detalhe: `Lançado ${orcTotal.toFixed(1)} m para ${areaUh.toFixed(1)} m² de área — conferir subdimensionamento na aba Fios.`,
      });
    } else if (orcTotal > refTotal * 1.9) {
      alertas.push({
        severidade: 'alerta',
        titulo: 'Metragem de cabos muito acima do croqui',
        detalhe: `Lançado ${orcTotal.toFixed(1)} m para ${areaUh.toFixed(1)} m² de área — conferir possível duplicidade.`,
      });
    }
  }

  return {
    totalItens,
    valorTotal: Number(valorTotal.toFixed(2)),
    metrosCabo15: Number(metrosCabo15.toFixed(1)),
    metrosCabo25: Number(metrosCabo25.toFixed(1)),
    metrosCabo40Plus: Number(metrosCabo40Plus.toFixed(1)),
    temChuveiro,
    temQdcOuDisjuntor,
    temPontosOuTomadas,
    divergenciasEletricas,
    errosCalculoEletrico,
    alertas,
    temProblema: alertas.length > 0,
  };
}

interface CachedAuditEntry {
  itensRef: ServiceItem[];
  itensLen: number;
  excelRef: OsExcelSnapshot | undefined;
  excelLen: number;
  valorOriginal: number;
  diagWc: MorarBemUnit['cabecalho']['diagnosticoWc'];
  result: OsServiceAuditSummary;
}

const unitAuditCache = new WeakMap<
  MorarBemUnit,
  WeakMap<Record<string, SinapiPriceEntry>, CachedAuditEntry>
>();

export function auditarServicosUnidade(
  unit: MorarBemUnit | undefined,
  sinapiDoSelo: Record<string, SinapiPriceEntry>
): OsServiceAuditSummary {
  const emptyCalc: CalcAuditResult | null = null;
  if (!unit) {
    return {
      categorias: [],
      calculoPdf: emptyCalc,
      calculoExcel: emptyCalc,
      divergenciasItens: [],
      ceramicaWcInferida: false,
      ceramicaWcConfiancaPct: 0,
      ceramicaWcJustificativa: '',
      omissaoCeramicaWc: false,
      custoCeramicaWcEstimado: 0,
      eletrica: {
        totalItens: 0,
        valorTotal: 0,
        metrosCabo15: 0,
        metrosCabo25: 0,
        metrosCabo40Plus: 0,
        temChuveiro: false,
        temQdcOuDisjuntor: false,
        temPontosOuTomadas: false,
        divergenciasEletricas: 0,
        errosCalculoEletrico: 0,
        alertas: [],
        temProblema: false,
      },
      temAlgumErroCalculo: false,
    };
  }

  let bySinapi = unitAuditCache.get(unit);
  if (bySinapi) {
    const cached = bySinapi.get(sinapiDoSelo);
    if (
      cached &&
      cached.itensRef === unit.itens &&
      cached.itensLen === unit.itens.length &&
      cached.excelRef === unit.osExcelSnapshot &&
      cached.excelLen === (unit.osExcelSnapshot?.itens.length || 0) &&
      cached.valorOriginal === unit.valorOriginal &&
      cached.diagWc === unit.cabecalho.diagnosticoWc
    ) {
      return cached.result;
    }
  }

  // Mantém itens do PDF puros na auditoria PDF × Excel para evitar dupla contagem com Adição/Supressão
  const purePdfItems = unit.itens;
  const calculoPdf = purePdfItems.length > 0 ? auditarCalculoItens(purePdfItems, unit.valorOriginal) : null;
  const calculoExcel = unit.osExcelSnapshot
    ? auditarCalculoItens(unit.osExcelSnapshot.itens, unit.osExcelSnapshot.totalReportado)
    : null;
  const divergenciasItens =
    purePdfItems.length > 0 && unit.osExcelSnapshot && unit.osExcelSnapshot.itens.length > 0
      ? compararItensPdfExcel(purePdfItems, unit.osExcelSnapshot.itens)
      : [];

  // Classificação nas categorias principais (usa PDF; se vazio, usa Excel OS snapshot)
  const sourceItems = purePdfItems.length > 0 ? purePdfItems : unit.osExcelSnapshot?.itens || [];
  const map = new Map<
    OsServiceCategory,
    {
      count: number;
      total: number;
      confSum: number;
      confCount: number;
      just: string;
      itens: CategoryLineItem[];
    }
  >();

  let bestWcConf = 0;
  let bestWcJust = '';

  sourceItems.forEach((it, idx) => {
    const res = classificarServicoOs(it, idx, sourceItems, unit);
    const cur = map.get(res.category) || {
      count: 0,
      total: 0,
      confSum: 0,
      confCount: 0,
      just: '',
      itens: [],
    };
    cur.count += 1;
    cur.total += Number(it.valorTotal) || 0;
    cur.itens.push({
      codigoSinapi: String(it.codigoSinapi || '').trim(),
      descricao: String(it.descricao || 'Item sem descrição').trim(),
      unidade: String(it.unidade || '').trim(),
      quantidade: Number(it.quantidade) || 0,
      valorUnitario: Number(it.valorUnitario) || 0,
      valorTotal: Number(it.valorTotal) || 0,
    });
    if (res.ceramicInference) {
      cur.confSum += res.ceramicInference.confiancaPct;
      cur.confCount += 1;
      if (!cur.just && res.ceramicInference.justificativas[0]) {
        cur.just = res.ceramicInference.justificativas[0];
      }
      if (
        res.category === 'ceramica_wc' &&
        res.ceramicInference.confiancaPct > bestWcConf
      ) {
        bestWcConf = res.ceramicInference.confiancaPct;
        bestWcJust = res.ceramicInference.justificativas[0] || '';
      }
    }
    map.set(res.category, cur);
  });

  const categorias: CategorySummary[] = Array.from(map.entries())
    .map(([category, v]) => ({
      category,
      label: OS_SERVICE_META[category].label,
      count: v.count,
      totalValor: Number(v.total.toFixed(2)),
      confiancaMedia: v.confCount > 0 ? Math.round(v.confSum / v.confCount) : undefined,
      justificativaTop: v.just || undefined,
      itens: v.itens.sort((a, b) => b.valorTotal - a.valorTotal),
    }))
    .sort((a, b) => OS_SERVICE_META[a.category].order - OS_SERVICE_META[b.category].order);

  const ceramicaWcInferida = map.has('ceramica_wc');
  const temHidrWc = map.has('hidraulica_wc');
  const omissaoCeramicaWc = !ceramicaWcInferida && (temHidrWc || unit.cabecalho.diagnosticoWc === 'ausente');

  // Estimativa de cerâmica WC ausente usando SINAPI do próprio Selo
  const ambWc = unit.ambientes?.find((a) => a.ehBanheiro);
  const areaPisoWc = Math.max(2.2, ambWc?.areaM2 || 2.8);
  const areaParedeWc = Math.max(
    9.0,
    ambWc ? 2 * (ambWc.largura + ambWc.comprimento) * 1.8 : 11.5
  );
  const unitPiso = sinapiDoSelo['87247']?.precoUnitario || 75.37;
  const unitParede = sinapiDoSelo['87265']?.precoUnitario || 64.2;
  const custoCeramicaWcEstimado = omissaoCeramicaWc
    ? Number((areaPisoWc * unitPiso + areaParedeWc * unitParede).toFixed(2))
    : 0;

  const eletrica = auditarParteEletrica(
    sourceItems,
    divergenciasItens,
    calculoPdf,
    calculoExcel,
    unit
  );

  const result: OsServiceAuditSummary = {
    categorias,
    calculoPdf,
    calculoExcel,
    divergenciasItens,
    ceramicaWcInferida,
    ceramicaWcConfiancaPct: bestWcConf,
    ceramicaWcJustificativa: bestWcJust,
    omissaoCeramicaWc,
    custoCeramicaWcEstimado,
    eletrica,
    temAlgumErroCalculo: Boolean(calculoPdf?.temErro || calculoExcel?.temErro),
  };

  if (!bySinapi) {
    bySinapi = new WeakMap();
    unitAuditCache.set(unit, bySinapi);
  }
  bySinapi.set(sinapiDoSelo, {
    itensRef: unit.itens,
    itensLen: unit.itens.length,
    excelRef: unit.osExcelSnapshot,
    excelLen: unit.osExcelSnapshot?.itens.length || 0,
    valorOriginal: unit.valorOriginal,
    diagWc: unit.cabecalho.diagnosticoWc,
    result,
  });

  return result;
}

import type { AppDatabase, MorarBemUnit, ServiceItem } from '../types';
import { formatarSeloUhCodigo, parseNomeArquivoLaudo } from './morarBemEngine';

/** Tolerância exclusiva da auditoria pré-execução (não altera os helpers legados de R$ 0,00). */
export const PRE_EXEC_TOLERANCIA = 0.05;

/** Critérios de grande divergência Excel × PDF que indicam planilha espelho desatualizada. */
export const PLANILHA_DESATUALIZADA_PCT = 30;
export const PLANILHA_DESATUALIZADA_VALOR = 2000;
export const PLANILHA_DESATUALIZADA_TAG = '⚠️ PLANILHA DESATUALIZADA (Excel ≠ PDF)';
export const PLANILHA_DESATUALIZADA_MSG =
  'O PDF reflete um escopo diferente do Excel — cobre a planilha espelho atualizada antes da execução.';

export type PreExecStatus = 'VERDE' | 'VERMELHO' | 'AMARELO';
export type PreExecParTipo = 'PAR_COMPLETO' | 'SO_PDF' | 'SO_EXCEL';
export type BasicGroupStatus =
  | 'PRESENTE'
  | 'AUSENCIA_JUSTIFICADA'
  | 'FALTANTE_SEM_JUSTIFICATIVA';

export interface BasicGroupDefinition {
  id:
    | 'fachada'
    | 'cobertura'
    | 'eletrica'
    | 'hidraulica'
    | 'revestimentos'
    | 'pintura'
    | 'forro_pvc';
  label: string;
  shortLabel: string;
  matchItem: (normCtx: string, codigo: string) => boolean;
  matchObsMention: RegExp;
  matchObsJustification: RegExp;
}

const GENERAL_REFUSAL_RE =
  /\b(?:morador(?:a)?|propriet[aá]ri[oa]|benefici[aá]ri[oa])\s+(?:n[aã]o\s+(?:desej|autoriz|aceit|quer|solicit|permit)|recus|dispens|optou\s+por\s+n[aã]o)|sem\s+interven[cç][aã]o|n[aã]o\s+h[aá]\s+(?:necessidade|interven[cç][aã]o)|j[aá]\s+(?:possui|executad|reformad|em\s+bom\s+estado|bom\s+estado|ok)/i;

export const SEVEN_BASIC_GROUPS: BasicGroupDefinition[] = [
  {
    id: 'fachada',
    label: 'FACHADA',
    shortLabel: 'Fachada',
    matchItem: (ctx, cod) =>
      cod === 'COMP.11' ||
      cod === '87775' ||
      /\b(FACHADA|PAREDES?\s+EXTERN|PINTURA\s+EXTERN|PLACA\s+DE\s+IDENTIFIC)/.test(ctx),
    matchObsMention: /\b(fachada|frente|externa|muro)\b/i,
    matchObsJustification:
      /\b(fachada|frente|externa|muro)\b[^.;]{0,70}(?:n[aã]o\s+(?:desej|autoriz|quer|precis|h[aá]|necessit)|recus|dispens|ok|bom\s+estado|preservad|sem\s+interven|j[aá]\s+(?:tem|possui|feito|reformad))|(?:n[aã]o\s+(?:desej|autoriz|quer|precis|h[aá])|recus|dispens|sem\s+interven)[^.;]{0,70}\b(fachada|frente|externa|muro)\b/i,
  },
  {
    id: 'cobertura',
    label: 'COBERTURAS E TELHADOS',
    shortLabel: 'Cobertura',
    matchItem: (ctx) =>
      /\b(TELHA|TELHADO|TELHAMENTO|COBERTA|COBERTURA|TRAMA\s+DE\s+MADEIRA|CUMEEIRA|CALHA|MADEIRAMENTO|RIPAS|CAIBROS|TERCAS|MANTA\s+ASFALT)/.test(
        ctx
      ),
    matchObsMention: /\b(cobertura|coberta|telhad[oa]|telha|laje)\b/i,
    matchObsJustification:
      /\b(cobertura|coberta|telhad[oa]|telha|laje)\b[^.;]{0,70}(?:n[aã]o\s+(?:desej|autoriz|quer|precis|h[aá]|necessit)|recus|dispens|ok|bom\s+estado|preservad|sem\s+interven|j[aá]\s+(?:tem|possui|feito|reformad|trocad))|(?:n[aã]o\s+(?:desej|autoriz|quer|precis|h[aá])|recus|dispens|sem\s+interven)[^.;]{0,70}\b(cobertura|coberta|telhad[oa]|telha|laje)\b/i,
  },
  {
    id: 'eletrica',
    label: 'INSTALAÇÕES ELÉTRICAS',
    shortLabel: 'Elétrica',
    matchItem: (ctx) =>
      /\b(ELETRIC|CABO\s+DE?\s*COBRE|CABO\s+FLEX|FIO\s+(?:FLEX|SOLIDO|COBRE)|CONDUTOR|DISJUNT|ELETRODUT|CONDUIT|TOMADA|INTERRUPTOR|LUMINAR|PLAFON|LAMPADA|QUADRO\s+DE\s+DISTRIB|QDC|CIRCUITO|ATERRAMENTO)/.test(
        ctx
      ),
    matchObsMention: /\b(el[eé]tric[ao]s?|fia[cç][aã]o|energia|tomadas?|qdc|disjuntor(?:es)?)\b/i,
    matchObsJustification:
      /\b(el[eé]tric[ao]s?|fia[cç][aã]o|energia|tomadas?|qdc|disjuntor(?:es)?)\b[^.;]{0,70}(?:n[aã]o\s+(?:desej|autoriz|quer|precis|h[aá]|necessit)|recus|dispens|ok|bom\s+estado|preservad|sem\s+interven|j[aá]\s+(?:tem|possui|feito|reformad|nova))|(?:n[aã]o\s+(?:desej|autoriz|quer|precis|h[aá])|recus|dispens|sem\s+interven)[^.;]{0,70}\b(el[eé]tric[ao]s?|fia[cç][aã]o|energia|tomadas?|qdc|disjuntor(?:es)?)\b/i,
  },
  {
    id: 'hidraulica',
    label: 'INSTALAÇÕES HIDRÁULICAS',
    shortLabel: 'Hidráulica / WC',
    matchItem: (ctx) =>
      /\b(HIDRAUL|HIDROSSANIT|SANIT|BANHEIR|BWC|WC\b|VASO|BACIA|CAIXA\s+ACOPL|LAVATOR|CHUVEIRO|DUCHA|TORNEIRA|RALO|ESGOTO|AGUA\s+FRIA|TUBO\s+PVC|SIFAO|ASSENTO\s+SANIT|KIT\s+ACESS)/.test(
        ctx
      ),
    matchObsMention: /\b(hidr[aá]ulic[ao]s?|banheiro|bwc|wc|sanit[aá]ri[ao]s?|vaso|esgoto|[aá]gua|encanamento|lou[cç]as?)\b/i,
    matchObsJustification:
      /\b(hidr[aá]ulic[ao]s?|banheiro|bwc|wc|sanit[aá]ri[ao]s?|vaso|esgoto|[aá]gua|encanamento|lou[cç]as?)\b[^.;]{0,75}(?:n[aã]o\s+(?:desej|autoriz|quer|precis|h[aá]|necessit)|recus|dispens|ok|bom\s+estado|preservad|sem\s+interven|j[aá]\s+(?:tem|possui|feito|reformad|novo))|(?:n[aã]o\s+(?:desej|autoriz|quer|precis|h[aá])|recus|dispens|sem\s+interven)[^.;]{0,75}\b(hidr[aá]ulic[ao]s?|banheiro|bwc|wc|sanit[aá]ri[ao]s?|vaso|esgoto|[aá]gua|encanamento|lou[cç]as?)\b/i,
  },
  {
    id: 'revestimentos',
    label: 'REVESTIMENTOS',
    shortLabel: 'Revestimentos',
    matchItem: (ctx, cod) =>
      ['87246', '87247', '87248', '87249', '87250', '87251', '87260', '87265', '87267', '87529', '87535', '87878', '87879'].includes(
        cod
      ) ||
      /\b(REVESTIMENT|REBOCO|EMBOCO|CHAPISCO|MASSA\s+UNICA|CERAMIC|AZULEJ|PORCELANAT|PISO\s+CERAM|CONTRAPISO)/.test(
        ctx
      ),
    matchObsMention: /\b(revestimentos?|reboco|embo[cç]o|chapisco|cer[aâ]micas?|azulejos?|piso|paredes?)\b/i,
    matchObsJustification:
      /\b(revestimentos?|reboco|embo[cç]o|chapisco|cer[aâ]micas?|azulejos?|piso|paredes?)\b[^.;]{0,70}(?:n[aã]o\s+(?:desej|autoriz|quer|precis|h[aá]|necessit)|recus|dispens|ok|bom\s+estado|preservad|sem\s+interven|j[aá]\s+(?:tem|possui|feito|reformad|revestid))|(?:n[aã]o\s+(?:desej|autoriz|quer|precis|h[aá])|recus|dispens|sem\s+interven)[^.;]{0,70}\b(revestimentos?|reboco|embo[cç]o|chapisco|cer[aâ]micas?|azulejos?|piso|paredes?)\b/i,
  },
  {
    id: 'pintura',
    label: 'PINTURA EM PAREDES INTERNAS',
    shortLabel: 'Pintura Interna',
    matchItem: (ctx) =>
      /\b(PINTURA|TINTA|SELADOR|MASSA\s+CORRIDA|MASSA\s+ACRILIC|LATEX|TEXTURA)/.test(ctx),
    matchObsMention: /\b(pintura|tinta|pintar|paredes?\s+intern\w*)\b/i,
    matchObsJustification:
      /\b(pintura|tinta|pintar|paredes?\s+intern\w*)\b[^.;]{0,70}(?:n[aã]o\s+(?:desej|autoriz|quer|precis|h[aá]|necessit)|recus|dispens|ok|bom\s+estado|preservad|sem\s+interven|j[aá]\s+(?:tem|possui|feito|pintad|reformad))|(?:n[aã]o\s+(?:desej|autoriz|quer|precis|h[aá])|recus|dispens|sem\s+interven)[^.;]{0,70}\b(pintura|tinta|pintar|paredes?\s+intern\w*)\b/i,
  },
  {
    id: 'forro_pvc',
    label: 'FORRO PVC',
    shortLabel: 'Forro PVC',
    matchItem: (ctx, cod) =>
      ['96111', '96485'].includes(cod) ||
      /\b(FORRO|PVC\s+FRISAD|REGUAS?\s+DE\s+PVC|GESSO)/.test(ctx),
    matchObsMention: /\b(forro|pvc|teto|gesso)\b/i,
    matchObsJustification:
      /\b(forro|pvc|teto|gesso)\b[^.;]{0,70}(?:n[aã]o\s+(?:desej|autoriz|quer|precis|h[aá]|necessit)|recus|dispens|ok|bom\s+estado|preservad|sem\s+interven|j[aá]\s+(?:tem|possui|feito|instalad|laje))|(?:n[aã]o\s+(?:desej|autoriz|quer|precis|h[aá])|recus|dispens|sem\s+interven)[^.;]{0,70}\b(forro|pvc|teto|gesso)\b/i,
  },
];

export function round2(n: number): number {
  return Number((Number.isFinite(n) ? n : 0).toFixed(2));
}

export function round4(n: number): number {
  return Number((Number.isFinite(n) ? n : 0).toFixed(4));
}

function normText(raw: string): string {
  return String(raw || '')
    .normalize('NFKD')
    .replace(/[\u0300-\u036f]/g, '')
    .toUpperCase()
    .replace(/\s+/g, ' ')
    .trim();
}

export function normalizarCpf11(raw?: string | null): string {
  const digits = String(raw || '').replace(/\D/g, '');
  if (!digits) return '';
  if (digits.length === 11) return digits;
  if (digits.length >= 7 && digits.length < 11) return digits.padStart(11, '0');
  return '';
}

export function mascararCpfLgpd(raw?: string | null): string {
  const cpf = normalizarCpf11(raw);
  if (cpf.length !== 11) return 'Não informado';
  return `***.***.${cpf.slice(6, 9)}-**`;
}

export interface BasicGroupCheck {
  id: BasicGroupDefinition['id'];
  label: string;
  shortLabel: string;
  status: BasicGroupStatus;
  itensCount: number;
  valorTotal: number;
  evidencia: string;
}

export interface SinapiGroupedComparisonRow {
  codigoSinapi: string;
  descricao: string;
  unidade: string;
  lineCountExcel: number;
  lineCountPdf: number;
  qtdExcel: number;
  qtdPdf: number;
  difQtd: number;
  /** Preços unitários ORIGINAIS do Excel deste exato par CPF + Selo (nunca misturados com outro Selo). */
  unitPricesExcel: number[];
  /** Preços unitários ORIGINAIS do PDF deste exato par CPF + Selo (nunca misturados com outro Selo). */
  unitPricesPdf: number[];
  unitDisplayExcel: number;
  unitDisplayPdf: number;
  totalExcel: number;
  totalPdf: number;
  difTotal: number;
  /** Divergência de preço unitário dentro do próprio par CPF + Selo (tolerância R$ 0,05). */
  divergenciaUnitario: boolean;
  /** Divergência de preços unitários distintos para o mesmo SINAPI dentro de um mesmo arquivo. */
  inconsistenciaUnitarioInterna: boolean;
  divergenciaQtd: boolean;
  divergenciaTotal: boolean;
  somenteExcel: boolean;
  somentePdf: boolean;
  divergente: boolean;
}

export interface PreExecAuditRow {
  id: string;
  /** Identificação do par CPF + Selo (preços validados exclusivamente dentro deste par). */
  cpfLimpo: string;
  cpfMascarado: string;
  selo: string;
  laudo: string;
  titular: string;
  poligonal: string;
  municipio: string;
  parTipo: PreExecParTipo;
  hasExcel: boolean;
  hasPdf: boolean;
  valorExcel: number | null;
  valorPdf: number | null;
  /** Excel − PDF quando par completo; senão diferença contra Teto Orçamentário Padrão. */
  diferenca: number;
  /** Diferença contra o Teto Orçamentário Padrão configurado. */
  diferencaTeto: number;
  acimaDoTeto: boolean;
  /** Diferença percentual absoluta entre Excel e PDF (referência: PDF). */
  diferencaPercentual: number | null;
  /** Verdadeiro quando |Excel − PDF| > 30% ou > R$ 2.000,00 em par completo. */
  planilhaDesatualizada: boolean;
  status: PreExecStatus;
  statusLabel: string;
  motivoAlerta: string;
  resumoObservacao: string;
  observacoesLiteral: string;
  paginaObservacoes: number | null;
  /** Comparação agrupada por Código SINAPI dentro deste exato CPF + Selo. */
  sinapiComparativo: SinapiGroupedComparisonRow[];
  sinapiDivergentesCount: number;
  divergenciasUnitarioCount: number;
  /** Auditoria dos 7 grupos básicos × quadro OBSERVAÇÕES do PDF. */
  gruposBasicos: BasicGroupCheck[];
  servicosFaltantesSemJustificativa: string[];
  /** Espaço reservado Fase 2 (croqui + valores pagos pós-obra). */
  valorPagoFase2?: number;
  dataPagamentoFase2?: string;
  temCroquiFase2: boolean;
  nomeArquivoPdf?: string;
  nomeArquivoExcel?: string;
  unit?: MorarBemUnit;
}

export interface PreExecBatchSummary {
  totalSelos: number;
  dentroOrcamentoQtd: number;
  dentroOrcamentoValor: number;
  foraOuRiscoQtd: number;
  foraOuRiscoValor: number;
  semParQtd: number;
  semParValor: number;
  soPdfQtd: number;
  soExcelQtd: number;
  tetoPadrao: number;
  orcamentoTotalTeto: number;
  valorTotalProjetado: number;
  /** Positivo = estouro previsto; negativo ou zero = dentro do orçamento do lote. */
  saldoOuEstouro: number;
  percentualTeto: number;
  acimaTetoQtd: number;
  acimaTetoExcessoValor: number;
  divergenciasUnitarioTotal: number;
  servicosFaltantesTotal: number;
}

/**
 * Remove zeros à esquerda da parte numérica do código do Selo, mantendo '0' se o número for zero.
 * Ex.: "A01" -> "A1", "A02" -> "A2", "G01" -> "G1", "A22" -> "A22", "A202" -> "A202", "A00" -> "A0".
 */
export function formatarSeloSemZeros(raw?: string | null): string {
  const s = String(raw || '').trim().toUpperCase();
  if (!s || s === '—' || s === '-') return s || '—';
  const m = s.match(/^([A-Z]+)[-\s_·]*(\d+)$/);
  if (m) {
    const num = m[2].replace(/^0+/, '') || '0';
    return `${m[1]}${num}`;
  }
  return s;
}

function resolveSeloDisplay(unit: MorarBemUnit): string {
  const fromPdfName = unit.nomeArquivoPdf
    ? parseNomeArquivoLaudo(unit.nomeArquivoPdf)
    : null;
  if (fromPdfName?.matchedPattern && fromPdfName.seloUh) {
    return formatarSeloSemZeros(fromPdfName.seloUh);
  }

  const fromExcelName = unit.osExcelSnapshot?.arquivo
    ? parseNomeArquivoLaudo(unit.osExcelSnapshot.arquivo)
    : null;
  if (fromExcelName?.matchedPattern && fromExcelName.seloUh) {
    return formatarSeloSemZeros(fromExcelName.seloUh);
  }

  if (unit.osExcelSnapshot?.seloUh) {
    return formatarSeloSemZeros(formatarSeloUhCodigo(unit.osExcelSnapshot.seloUh));
  }

  return formatarSeloSemZeros(
    formatarSeloUhCodigo(
      unit.cabecalho.selo || unit.cabecalho.quadra || '',
      unit.cabecalho.unidadeHabitacional,
      unit.nomeArquivoPdf
    )
  );
}

function getGroupingKey(it: ServiceItem): { key: string; codigoDisplay: string } {
  const rawCod = String(it.codigoSinapi || '').trim().toUpperCase();
  if (rawCod && rawCod !== '-' && rawCod !== '—' && rawCod !== '0') {
    return { key: `SINAPI:${rawCod}`, codigoDisplay: rawCod };
  }
  const descKey = normText(it.descricao).slice(0, 48) || 'SEM_DESCRICAO';
  return { key: `DESC:${descKey}`, codigoDisplay: '—' };
}

function uniqueRoundedPrices(prices: number[]): number[] {
  const out: number[] = [];
  for (const raw of prices) {
    const p = round2(raw);
    if (p <= 0) continue;
    if (!out.some((x) => Math.abs(x - p) <= 0.005)) out.push(p);
  }
  return out.sort((a, b) => a - b);
}

/**
 * Agrupa e soma Quantidade e Valor Total por Código SINAPI estritamente dentro
 * de um único par CPF + Selo. Nunca mistura, substitui ou faz média de Preço unitário
 * com outro Selo ou tabela global.
 */
function compararSinapiDentroDoSelo(
  excelItens: ServiceItem[],
  pdfItens: ServiceItem[]
): SinapiGroupedComparisonRow[] {
  interface Bucket {
    codigoSinapi: string;
    descricao: string;
    unidade: string;
    lineCountExcel: number;
    lineCountPdf: number;
    qtdExcel: number;
    qtdPdf: number;
    unitExcelRaw: number[];
    unitPdfRaw: number[];
    totalExcel: number;
    totalPdf: number;
  }

  const map = new Map<string, Bucket>();

  const ensure = (it: ServiceItem): Bucket => {
    const { key, codigoDisplay } = getGroupingKey(it);
    let b = map.get(key);
    if (!b) {
      b = {
        codigoSinapi: codigoDisplay,
        descricao: String(it.descricao || '').trim(),
        unidade: String(it.unidade || '').trim().toUpperCase(),
        lineCountExcel: 0,
        lineCountPdf: 0,
        qtdExcel: 0,
        qtdPdf: 0,
        unitExcelRaw: [],
        unitPdfRaw: [],
        totalExcel: 0,
        totalPdf: 0,
      };
      map.set(key, b);
    } else if (!b.descricao && it.descricao) {
      b.descricao = String(it.descricao).trim();
    }
    if (!b.unidade && it.unidade) {
      b.unidade = String(it.unidade).trim().toUpperCase();
    }
    return b;
  };

  for (const it of excelItens) {
    const b = ensure(it);
    b.lineCountExcel += 1;
    b.qtdExcel = round4(b.qtdExcel + (Number(it.quantidade) || 0));
    b.totalExcel = round2(b.totalExcel + round2(Number(it.valorTotal) || 0));
    if (Number(it.valorUnitario) > 0) b.unitExcelRaw.push(Number(it.valorUnitario));
  }

  for (const it of pdfItens) {
    const b = ensure(it);
    b.lineCountPdf += 1;
    b.qtdPdf = round4(b.qtdPdf + (Number(it.quantidade) || 0));
    b.totalPdf = round2(b.totalPdf + round2(Number(it.valorTotal) || 0));
    if (Number(it.valorUnitario) > 0) b.unitPdfRaw.push(Number(it.valorUnitario));
  }

  const hasExcelSide = excelItens.length > 0;
  const hasPdfSide = pdfItens.length > 0;
  const rows: SinapiGroupedComparisonRow[] = [];

  for (const b of map.values()) {
    const unitPricesExcel = uniqueRoundedPrices(b.unitExcelRaw);
    const unitPricesPdf = uniqueRoundedPrices(b.unitPdfRaw);

    const internalExcelDiff =
      unitPricesExcel.length > 1 &&
      unitPricesExcel[unitPricesExcel.length - 1] - unitPricesExcel[0] > PRE_EXEC_TOLERANCIA;
    const internalPdfDiff =
      unitPricesPdf.length > 1 &&
      unitPricesPdf[unitPricesPdf.length - 1] - unitPricesPdf[0] > PRE_EXEC_TOLERANCIA;
    const inconsistenciaUnitarioInterna = internalExcelDiff || internalPdfDiff;

    const unitDisplayExcel = unitPricesExcel[0] ?? 0;
    const unitDisplayPdf = unitPricesPdf[0] ?? 0;

    const difQtd = round4(b.qtdExcel - b.qtdPdf);
    const difTotal = round2(b.totalExcel - b.totalPdf);

    const somenteExcel = hasExcelSide && hasPdfSide && b.lineCountExcel > 0 && b.lineCountPdf === 0;
    const somentePdf = hasExcelSide && hasPdfSide && b.lineCountPdf > 0 && b.lineCountExcel === 0;

    // Compara preços unitários ORIGINAIS apenas entre o Excel e o PDF deste mesmo par CPF + Selo
    let divergenciaUnitario = false;
    if (b.lineCountExcel > 0 && b.lineCountPdf > 0 && unitPricesExcel.length > 0 && unitPricesPdf.length > 0) {
      const anyMismatch =
        unitPricesExcel.some((px) =>
          unitPricesPdf.every((pp) => Math.abs(px - pp) > PRE_EXEC_TOLERANCIA)
        ) ||
        unitPricesPdf.some((pp) =>
          unitPricesExcel.every((px) => Math.abs(pp - px) > PRE_EXEC_TOLERANCIA)
        );
      divergenciaUnitario = anyMismatch;
    }

    const divergenciaQtd = hasExcelSide && hasPdfSide && Math.abs(difQtd) > 0.02;
    const divergenciaTotal = hasExcelSide && hasPdfSide && Math.abs(difTotal) > PRE_EXEC_TOLERANCIA;

    const divergente =
      somenteExcel ||
      somentePdf ||
      divergenciaQtd ||
      divergenciaTotal ||
      divergenciaUnitario ||
      inconsistenciaUnitarioInterna;

    rows.push({
      codigoSinapi: b.codigoSinapi,
      descricao: b.descricao || `Item ${b.codigoSinapi}`,
      unidade: b.unidade || 'UN',
      lineCountExcel: b.lineCountExcel,
      lineCountPdf: b.lineCountPdf,
      qtdExcel: b.qtdExcel,
      qtdPdf: b.qtdPdf,
      difQtd,
      unitPricesExcel,
      unitPricesPdf,
      unitDisplayExcel,
      unitDisplayPdf,
      totalExcel: b.totalExcel,
      totalPdf: b.totalPdf,
      difTotal,
      divergenciaUnitario,
      inconsistenciaUnitarioInterna,
      divergenciaQtd,
      divergenciaTotal,
      somenteExcel,
      somentePdf,
      divergente,
    });
  }

  return rows.sort((a, b) => {
    if (a.divergente !== b.divergente) return a.divergente ? -1 : 1;
    if (Math.abs(b.difTotal) !== Math.abs(a.difTotal)) {
      return Math.abs(b.difTotal) - Math.abs(a.difTotal);
    }
    return a.codigoSinapi.localeCompare(b.codigoSinapi, 'pt-BR');
  });
}

function auditarSeteGruposBasicos(
  pdfItens: ServiceItem[],
  observacoesLiteral: string
): BasicGroupCheck[] {
  const obsClean = String(observacoesLiteral || '').replace(/\s+/g, ' ').trim();
  const hasGeneralRefusal = GENERAL_REFUSAL_RE.test(obsClean);
  // Pré-normaliza cada item uma única vez (evita repetir NFKD 7x por item)
  const normItems = pdfItens.map((it) => ({
    ctx: normText(`${it.categoria} ${it.descricao}`),
    cod: String(it.codigoSinapi || '').trim().toUpperCase(),
    valorTotal: round2(Number(it.valorTotal) || 0),
  }));

  return SEVEN_BASIC_GROUPS.map((g) => {
    let itensCount = 0;
    let valorTotal = 0;
    for (const it of normItems) {
      if (g.matchItem(it.ctx, it.cod)) {
        itensCount += 1;
        valorTotal = round2(valorTotal + it.valorTotal);
      }
    }

    if (itensCount > 0) {
      return {
        id: g.id,
        label: g.label,
        shortLabel: g.shortLabel,
        status: 'PRESENTE',
        itensCount,
        valorTotal,
        evidencia: `${itensCount} item(ns) no Quadro Resumido`,
      };
    }

    // Ausente no Quadro Resumido: verifica justificativa literal no quadro OBSERVAÇÕES
    const matchSpecific = obsClean.match(g.matchObsJustification);
    if (matchSpecific) {
      return {
        id: g.id,
        label: g.label,
        shortLabel: g.shortLabel,
        status: 'AUSENCIA_JUSTIFICADA',
        itensCount: 0,
        valorTotal: 0,
        evidencia: `Ausência justificada: "${matchSpecific[0].trim().slice(0, 80)}"`,
      };
    }

    if (hasGeneralRefusal && g.matchObsMention.test(obsClean)) {
      const m = obsClean.match(g.matchObsMention);
      const start = Math.max(0, (m?.index ?? 0) - 25);
      const snippet = obsClean.slice(start, Math.min(obsClean.length, start + 90)).trim();
      return {
        id: g.id,
        label: g.label,
        shortLabel: g.shortLabel,
        status: 'AUSENCIA_JUSTIFICADA',
        itensCount: 0,
        valorTotal: 0,
        evidencia: `Ausência justificada: "${snippet}"`,
      };
    }

    return {
      id: g.id,
      label: g.label,
      shortLabel: g.shortLabel,
      status: 'FALTANTE_SEM_JUSTIFICATIVA',
      itensCount: 0,
      valorTotal: 0,
      evidencia: obsClean
        ? 'Ausente no PDF e sem justificativa encontrada nas Observações'
        : 'Ausente no PDF (quadro Observações vazio)',
    };
  });
}

function summarizeObs(obs: string): string {
  const clean = String(obs || '').replace(/\s+/g, ' ').trim();
  if (!clean) return '';
  return clean.length > 96 ? `${clean.slice(0, 93).trim()}...` : clean;
}

const BRL_SHORT_FORMATTER = new Intl.NumberFormat('pt-BR', {
  style: 'currency',
  currency: 'BRL',
  minimumFractionDigits: 2,
  maximumFractionDigits: 2,
});

function formatBRLShort(v: number): string {
  return BRL_SHORT_FORMATTER.format(Number.isFinite(v) ? v : 0);
}

function cleanTitularDisplay(raw: string): string {
  return (
    String(raw || '')
      .trim()
      .replace(/(?:\.(?:xlsx|xls|xlsm|csv|pdf))+(?:\s*\(\d+\))?$/i, '')
      .replace(/\s+/g, ' ')
      .trim() || 'Beneficiário'
  );
}

export function buildPreExecAudit(
  db: AppDatabase,
  tetoPadraoInput?: number
): { rows: PreExecAuditRow[]; summary: PreExecBatchSummary } {
  const tetoPadrao = Number(
    Number.isFinite(tetoPadraoInput) && (tetoPadraoInput as number) > 0
      ? tetoPadraoInput
      : db.tetoPrograma || 16200
  );

  const rows: PreExecAuditRow[] = [];
  const seenCpfs = new Set<string>();

  // Deduplica unidades repetidas com o mesmo CPF (evita linhas duplicadas e soma em dobro no orçamento)
  const uniqueUnits: MorarBemUnit[] = [];
  const unitIdxByCpf = new Map<string, number>();
  for (const unit of db.morarBemUnits) {
    const cpfKey = normalizarCpf11(
      unit.cabecalho.cpfLimpo || unit.cabecalho.cpf || unit.osExcelSnapshot?.cpfLimpo
    );
    if (cpfKey.length === 11) {
      const exIdx = unitIdxByCpf.get(cpfKey);
      if (exIdx !== undefined) {
        const ex = uniqueUnits[exIdx];
        const exHasPdf = Boolean(ex.nomeArquivoPdf && ex.nomeArquivoPdf.trim().length > 0);
        const curHasPdf = Boolean(unit.nomeArquivoPdf && unit.nomeArquivoPdf.trim().length > 0);
        const exHasExcel = Boolean(ex.osExcelSnapshot && ex.osExcelSnapshot.itens.length > 0);
        const curHasExcel = Boolean(unit.osExcelSnapshot && unit.osExcelSnapshot.itens.length > 0);
        const mergedExcel = curHasExcel && !exHasExcel ? unit.osExcelSnapshot : ex.osExcelSnapshot;
        const mergedPdfBase = curHasPdf && !exHasPdf ? unit : ex;
        const bestLaudo =
          String(mergedExcel?.laudo || '').trim() ||
          String(unit.osExcelSnapshot?.laudo || '').trim() ||
          String(ex.osExcelSnapshot?.laudo || '').trim();
        uniqueUnits[exIdx] = {
          ...mergedPdfBase,
          osExcelSnapshot: mergedExcel
            ? { ...mergedExcel, laudo: bestLaudo || mergedExcel.laudo }
            : mergedExcel,
          wcAnaliseExcel: mergedPdfBase.wcAnaliseExcel || unit.wcAnaliseExcel || ex.wcAnaliseExcel,
          valorPago: mergedPdfBase.valorPago ?? unit.valorPago ?? ex.valorPago,
          dataPagamento: mergedPdfBase.dataPagamento || unit.dataPagamento || ex.dataPagamento,
        };
        continue;
      }
      unitIdxByCpf.set(cpfKey, uniqueUnits.length);
    }
    uniqueUnits.push(unit);
  }

  for (const unit of uniqueUnits) {
    const cpfLimpo = normalizarCpf11(
      unit.cabecalho.cpfLimpo || unit.cabecalho.cpf || unit.osExcelSnapshot?.cpfLimpo
    );
    if (cpfLimpo) seenCpfs.add(cpfLimpo);

    const hasPdf = Boolean(unit.nomeArquivoPdf && unit.nomeArquivoPdf.trim().length > 0);
    const hasExcel = Boolean(unit.osExcelSnapshot && unit.osExcelSnapshot.itens.length > 0);

    const pdfItens = hasPdf ? unit.itens || [] : [];
    const excelItens = hasExcel ? unit.osExcelSnapshot?.itens || [] : [];

    const valorPdfCalc = hasPdf
      ? round2(
          unit.leituraPdf?.totalDeclarado && unit.leituraPdf.totalDeclarado > 0
            ? unit.leituraPdf.totalDeclarado
            : unit.valorOriginal > 0
              ? unit.valorOriginal
              : pdfItens.reduce((a, i) => a + round2(i.valorTotal), 0)
        )
      : null;

    const valorExcelCalc = hasExcel
      ? round2(
          unit.osExcelSnapshot?.totalCalculado && unit.osExcelSnapshot.totalCalculado > 0
            ? unit.osExcelSnapshot.totalCalculado
            : excelItens.reduce((a, i) => a + round2(i.valorTotal), 0)
        )
      : null;

    const selo = resolveSeloDisplay(unit);
    const laudo = String(unit.osExcelSnapshot?.laudo || '').trim() || '—';
    const titular = cleanTitularDisplay(
      unit.osExcelSnapshot?.proprietario ||
        unit.cabecalho.proprietario ||
        'Beneficiário'
    );
    const observacoesLiteral = (
      unit.leituraPdf?.observacoes ||
      (hasPdf ? unit.cabecalho.diagnosticoInicial : '') ||
      ''
    ).trim();

    // Agrupamento SINAPI estritamente dentro deste par CPF + Selo (zero mistura de preços entre Selos)
    const sinapiComparativo = compararSinapiDentroDoSelo(excelItens, pdfItens);
    const sinapiDivergentesCount = sinapiComparativo.filter((r) => r.divergente).length;
    const divergenciasUnitarioCount = sinapiComparativo.filter(
      (r) => r.divergenciaUnitario || r.inconsistenciaUnitarioInterna
    ).length;

    const gruposBasicos = hasPdf
      ? auditarSeteGruposBasicos(pdfItens, observacoesLiteral)
      : [];
    const servicosFaltantesSemJustificativa = gruposBasicos
      .filter((g) => g.status === 'FALTANTE_SEM_JUSTIFICATIVA')
      .map((g) => g.shortLabel);

    let parTipo: PreExecParTipo;
    let status: PreExecStatus;
    let statusLabel: string;
    let diferenca: number;
    let diferencaPercentual: number | null = null;
    let planilhaDesatualizada = false;
    let refValorTeto = 0;
    const motivos: string[] = [];

    if (hasExcel && hasPdf && valorExcelCalc !== null && valorPdfCalc !== null) {
      parTipo = 'PAR_COMPLETO';
      diferenca = round2(valorExcelCalc - valorPdfCalc);
      refValorTeto = valorExcelCalc;
      const absDiff = Math.abs(diferenca);
      const baseRef = valorPdfCalc > 0 ? valorPdfCalc : valorExcelCalc;
      diferencaPercentual = baseRef > 0 ? round2((absDiff / baseRef) * 100) : 0;
      planilhaDesatualizada =
        absDiff > PLANILHA_DESATUALIZADA_VALOR ||
        diferencaPercentual > PLANILHA_DESATUALIZADA_PCT;
      const totalDivergente = absDiff > PRE_EXEC_TOLERANCIA;
      const acimaTeto = valorExcelCalc > tetoPadrao + PRE_EXEC_TOLERANCIA;

      if (planilhaDesatualizada) {
        motivos.push(PLANILHA_DESATUALIZADA_TAG);
      }
      if (totalDivergente) {
        motivos.push(
          `Excel ≠ PDF (${diferenca > 0 ? '+' : ''}${formatBRLShort(diferenca)}${
            diferencaPercentual !== null ? ` · ${diferencaPercentual.toFixed(1).replace('.', ',')}%` : ''
          })`
        );
      }
      if (divergenciasUnitarioCount > 0) {
        motivos.push(`${divergenciasUnitarioCount} preço(s) unit. div. no selo ${selo}`);
      } else if (sinapiDivergentesCount > 0) {
        motivos.push(`${sinapiDivergentesCount} cód. SINAPI div.`);
      }
      if (servicosFaltantesSemJustificativa.length > 0) {
        motivos.push(
          `Faltante sem justificativa: ${servicosFaltantesSemJustificativa.join(', ')}`
        );
      }
      if (acimaTeto) {
        motivos.push(
          `Acima do teto (+${formatBRLShort(round2(valorExcelCalc - tetoPadrao))})`
        );
      }

      if (
        totalDivergente ||
        sinapiDivergentesCount > 0 ||
        servicosFaltantesSemJustificativa.length > 0 ||
        acimaTeto
      ) {
        status = 'VERMELHO';
        if (servicosFaltantesSemJustificativa.length > 0 && !totalDivergente && sinapiDivergentesCount === 0) {
          statusLabel = 'RISCO DE ESTOURO';
        } else {
          statusLabel = 'FORA / DIVERGÊNCIA';
        }
      } else {
        status = 'VERDE';
        statusLabel = 'DENTRO DO ORÇAMENTO';
      }
    } else if (hasPdf && valorPdfCalc !== null) {
      parTipo = 'SO_PDF';
      refValorTeto = valorPdfCalc;
      diferenca = round2(valorPdfCalc - tetoPadrao);
      status = 'AMARELO';
      statusLabel = 'SÓ PDF (SEM EXCEL)';
      if (valorPdfCalc > tetoPadrao + PRE_EXEC_TOLERANCIA) {
        motivos.push(`Acima do teto (+${formatBRLShort(diferenca)})`);
      } else {
        motivos.push(`Abaixo do teto (${formatBRLShort(round2(tetoPadrao - valorPdfCalc))} saldo)`);
      }
      if (servicosFaltantesSemJustificativa.length > 0) {
        motivos.push(
          `Faltante s/ justif.: ${servicosFaltantesSemJustificativa.join(', ')}`
        );
      }
      if (divergenciasUnitarioCount > 0) {
        motivos.push(`${divergenciasUnitarioCount} preço(s) unit. interno(s) div.`);
      }
    } else {
      parTipo = 'SO_EXCEL';
      refValorTeto = valorExcelCalc ?? 0;
      diferenca = round2(refValorTeto - tetoPadrao);
      status = 'AMARELO';
      statusLabel = 'SÓ EXCEL (SEM PDF)';
      if (refValorTeto > tetoPadrao + PRE_EXEC_TOLERANCIA) {
        motivos.push(`Acima do teto (+${formatBRLShort(diferenca)})`);
      } else {
        motivos.push(`Dentro do teto (${formatBRLShort(round2(tetoPadrao - refValorTeto))} saldo)`);
      }
      if (divergenciasUnitarioCount > 0) {
        motivos.push(`${divergenciasUnitarioCount} preço(s) unit. interno(s) div.`);
      }
    }

    const resumoObs = summarizeObs(observacoesLiteral);
    const motivoAlerta =
      motivos.length > 0
        ? motivos.join(' · ')
        : resumoObs || 'Excel e PDF conferidos (tolerância R$ 0,05)';

    rows.push({
      id: unit.id,
      cpfLimpo,
      cpfMascarado: mascararCpfLgpd(cpfLimpo),
      selo: selo || '—',
      laudo: laudo || '—',
      titular,
      poligonal: unit.osExcelSnapshot?.poligonal || unit.cabecalho.poligonal || '—',
      municipio: unit.osExcelSnapshot?.municipio || unit.cabecalho.cidade || '—',
      parTipo,
      hasExcel,
      hasPdf,
      valorExcel: valorExcelCalc,
      valorPdf: valorPdfCalc,
      diferenca,
      diferencaTeto: round2(refValorTeto - tetoPadrao),
      acimaDoTeto: refValorTeto > tetoPadrao + PRE_EXEC_TOLERANCIA,
      diferencaPercentual,
      planilhaDesatualizada,
      status,
      statusLabel,
      motivoAlerta,
      resumoObservacao: resumoObs,
      observacoesLiteral,
      paginaObservacoes: unit.leituraPdf?.paginaObservacoes ?? null,
      sinapiComparativo,
      sinapiDivergentesCount,
      divergenciasUnitarioCount,
      gruposBasicos,
      servicosFaltantesSemJustificativa,
      valorPagoFase2: unit.valorPago,
      dataPagamentoFase2: unit.dataPagamento,
      temCroquiFase2: Boolean(unit.croquiOcr || (unit.ambientes && unit.ambientes.length > 0)),
      nomeArquivoPdf: unit.nomeArquivoPdf || undefined,
      nomeArquivoExcel: unit.osExcelSnapshot?.arquivo || undefined,
      unit,
    });
  }

  // Registros apenas na planilha consolidada Selos (sem MorarBemUnit correspondente por CPF)
  for (const rec of db.selosRecords) {
    const cpfLimpo = normalizarCpf11(rec.cpfLimpo);
    if (cpfLimpo && seenCpfs.has(cpfLimpo)) continue;
    if (cpfLimpo) seenCpfs.add(cpfLimpo);
    const valExcel = round2(Number(rec.valorOrcado) || 0);
    const difTeto = round2(valExcel - tetoPadrao);
    const acima = valExcel > tetoPadrao + PRE_EXEC_TOLERANCIA;

    rows.push({
      id: `selos-${rec.id}`,
      cpfLimpo,
      cpfMascarado: mascararCpfLgpd(cpfLimpo),
      selo: formatarSeloSemZeros(formatarSeloUhCodigo(rec.quadra || rec.quadraUh || '', rec.uh)),
      laudo: String(rec.boletimMedicao || '').trim() || '—',
      titular: cleanTitularDisplay(rec.beneficiario || 'Beneficiário (Planilha Selos)'),
      poligonal: rec.poligonal || rec.nucleo || '—',
      municipio: rec.municipio || '—',
      parTipo: 'SO_EXCEL',
      hasExcel: true,
      hasPdf: false,
      valorExcel: valExcel,
      valorPdf: null,
      diferenca: difTeto,
      diferencaTeto: difTeto,
      acimaDoTeto: acima,
      diferencaPercentual: null,
      planilhaDesatualizada: false,
      status: 'AMARELO',
      statusLabel: 'SÓ EXCEL (SEM PDF)',
      motivoAlerta: acima
        ? `Só planilha Selos · Acima do teto (+${formatBRLShort(difTeto)})`
        : `Só planilha Selos · Dentro do teto (${formatBRLShort(round2(tetoPadrao - valExcel))} saldo)`,
      resumoObservacao: summarizeObs(rec.observacoes || ''),
      observacoesLiteral: rec.observacoes || '',
      paginaObservacoes: null,
      sinapiComparativo: [],
      sinapiDivergentesCount: 0,
      divergenciasUnitarioCount: 0,
      gruposBasicos: [],
      servicosFaltantesSemJustificativa: [],
      valorPagoFase2: rec.valorPago,
      dataPagamentoFase2: rec.dataLiquidacao || undefined,
      temCroquiFase2: false,
    });
  }

  // Ordenação executiva: 🔴 primeiro (maior risco), depois 🟡, depois 🟢
  const orderRank: Record<PreExecStatus, number> = {
    VERMELHO: 0,
    AMARELO: 1,
    VERDE: 2,
  };
  rows.sort((a, b) => {
    if (orderRank[a.status] !== orderRank[b.status]) {
      return orderRank[a.status] - orderRank[b.status];
    }
    if (Math.abs(b.diferenca) !== Math.abs(a.diferenca)) {
      return Math.abs(b.diferenca) - Math.abs(a.diferenca);
    }
    return a.selo.localeCompare(b.selo, 'pt-BR');
  });

  const summary: PreExecBatchSummary = {
    totalSelos: rows.length,
    dentroOrcamentoQtd: 0,
    dentroOrcamentoValor: 0,
    foraOuRiscoQtd: 0,
    foraOuRiscoValor: 0,
    semParQtd: 0,
    semParValor: 0,
    soPdfQtd: 0,
    soExcelQtd: 0,
    tetoPadrao: round2(tetoPadrao),
    orcamentoTotalTeto: round2(rows.length * tetoPadrao),
    valorTotalProjetado: 0,
    saldoOuEstouro: 0,
    percentualTeto: 0,
    acimaTetoQtd: 0,
    acimaTetoExcessoValor: 0,
    divergenciasUnitarioTotal: 0,
    servicosFaltantesTotal: 0,
  };

  for (const r of rows) {
    const refVal = r.valorExcel ?? r.valorPdf ?? 0;
    summary.valorTotalProjetado = round2(summary.valorTotalProjetado + refVal);
    if (r.acimaDoTeto) {
      summary.acimaTetoQtd += 1;
      summary.acimaTetoExcessoValor = round2(
        summary.acimaTetoExcessoValor + Math.max(0, refVal - tetoPadrao)
      );
    }
    summary.divergenciasUnitarioTotal += r.divergenciasUnitarioCount;
    if (r.servicosFaltantesSemJustificativa.length > 0) {
      summary.servicosFaltantesTotal += 1;
    }
    if (r.status === 'VERDE') {
      summary.dentroOrcamentoQtd += 1;
      summary.dentroOrcamentoValor = round2(summary.dentroOrcamentoValor + refVal);
    } else if (r.status === 'VERMELHO') {
      summary.foraOuRiscoQtd += 1;
      summary.foraOuRiscoValor = round2(summary.foraOuRiscoValor + refVal);
    } else {
      summary.semParQtd += 1;
      summary.semParValor = round2(summary.semParValor + refVal);
      if (r.parTipo === 'SO_PDF') summary.soPdfQtd += 1;
      else summary.soExcelQtd += 1;
    }
  }

  summary.saldoOuEstouro = round2(summary.valorTotalProjetado - summary.orcamentoTotalTeto);
  summary.percentualTeto =
    summary.orcamentoTotalTeto > 0
      ? round2((summary.valorTotalProjetado / summary.orcamentoTotalTeto) * 100)
      : 0;

  return { rows, summary };
}

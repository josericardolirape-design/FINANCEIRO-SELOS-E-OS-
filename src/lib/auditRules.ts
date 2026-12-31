import * as XLSX from 'xlsx';
import type { MorarBemUnit, ServiceItem } from '../types';
import type { ReconciliationRow } from './reconciliationEngine';

export type AuditStatus =
  | 'CONFORME'
  | 'DIVERGENTE'
  | 'AUSENTE_NO_EXCEL'
  | 'AUSENTE_NO_PDF';

export type WcDecision = 'SIM' | 'NÃO' | 'PARCIAL' | 'INDETERMINADO';

export type DivergenciaTipo =
  | 'PDF_EXCEL'
  | 'EXTRACTED_DECLARED'
  | 'LINHA_CALCULO'
  | 'LEITURA_INCOMPLETA';

export interface BasicServiceDef {
  id: string;
  label: string;
  shortLabel: string;
  sourceCategories: string[];
}

/** 8 serviços básicos obrigatórios conforme especificação de auditoria. */
export const EIGHT_BASIC_SERVICES: BasicServiceDef[] = [
  {
    id: 'fachada',
    label: 'FACHADA',
    shortLabel: 'Fachada',
    sourceCategories: ['fachada'],
  },
  {
    id: 'cobertura',
    label: 'COBERTURAS E TELHADOS',
    shortLabel: 'Cobertura',
    sourceCategories: ['coberta'],
  },
  {
    id: 'eletrica',
    label: 'INSTALAÇÕES ELÉTRICAS',
    shortLabel: 'Elétrica',
    sourceCategories: ['eletrica'],
  },
  {
    id: 'hidraulica',
    label: 'INSTALAÇÕES HIDRÁULICAS',
    shortLabel: 'Hidráulica',
    sourceCategories: ['hidraulica_wc'],
  },
  {
    id: 'paredes',
    label: 'PAREDES (REVESTIMENTOS/REBOCO)',
    shortLabel: 'Paredes',
    sourceCategories: ['reboco'],
  },
  {
    id: 'pintura',
    label: 'PINTURA EM PAREDES INTERNAS',
    shortLabel: 'Pintura',
    sourceCategories: ['pintura'],
  },
  {
    id: 'forro',
    label: 'FORRO PVC',
    shortLabel: 'Forro PVC',
    sourceCategories: ['forro'],
  },
  {
    id: 'ceramica',
    label: 'REVESTIMENTO CERÂMICO',
    shortLabel: 'Cerâmica',
    sourceCategories: ['ceramica_wc', 'ceramica_casa'],
  },
];

// ============================================================
// CPF (chave única · normalização · validação DV · máscara LGPD)
// ============================================================

export function normalizarCpf(raw?: string | null): string {
  const digits = String(raw || '').replace(/\D/g, '');
  if (!digits) return '';
  if (digits.length === 11) return digits;
  if (digits.length >= 7 && digits.length < 11) {
    return digits.padStart(11, '0');
  }
  return '';
}

export function validarCpf(raw?: string | null): boolean {
  const cpf = normalizarCpf(raw);
  if (cpf.length !== 11) return false;
  if (/^(\d)\1{10}$/.test(cpf)) return false;

  let sum1 = 0;
  for (let i = 0; i < 9; i++) {
    sum1 += Number(cpf[i]) * (10 - i);
  }
  let dv1 = (sum1 * 10) % 11;
  if (dv1 === 10) dv1 = 0;
  if (dv1 !== Number(cpf[9])) return false;

  let sum2 = 0;
  for (let i = 0; i < 10; i++) {
    sum2 += Number(cpf[i]) * (11 - i);
  }
  let dv2 = (sum2 * 10) % 11;
  if (dv2 === 10) dv2 = 0;
  return dv2 === Number(cpf[10]);
}

/** Mascara LGPD obrigatória: ***.***.123-** */
export function mascararCpf(raw?: string | null): string {
  const cpf = normalizarCpf(raw);
  if (cpf.length !== 11) return 'Não informado';
  return `***.***.${cpf.slice(6, 9)}-**`;
}

// ============================================================
// SELO (agrupamento, NÃO único)
// Regra: prefixo = letras antes do 1º bloco;
// selo = prefixo.slice(1).toUpperCase() + String(parseInt(dígitos do 2º bloco))
// Ex.: QA_U01 -> A1, QAB_U02 -> AB2, QAJ_U08 -> AJ8, QA_U121 -> A121
// ============================================================

export interface ParsedSelo {
  valid: boolean;
  selo: string;
  prefixo: string;
  blocoNumero: number | null;
}

export function parseSeloFromCodigo(raw?: string | null): ParsedSelo {
  const s = String(raw || '').trim().toUpperCase();
  if (!s) return { valid: false, selo: '', prefixo: '', blocoNumero: null };

  // Padrão explícito QA_U01, QAB_U02, QAJ_U08, QA_U121, QA-U01, QA U01
  const m = s.match(/^([A-Z]+)[_\-\s]+[A-Z]*0*(\d+)/);
  if (m) {
    const prefixo = m[1];
    if (!prefixo.startsWith('Q') || prefixo.length < 2) {
      return { valid: false, selo: s, prefixo, blocoNumero: null };
    }
    const num = Number.parseInt(m[2], 10);
    if (!Number.isFinite(num)) {
      return { valid: false, selo: s, prefixo, blocoNumero: null };
    }
    return {
      valid: true,
      selo: `${prefixo.slice(1)}${num}`,
      prefixo,
      blocoNumero: num,
    };
  }

  // Fallback quando já vem como "A1", "AB2", "AJ08", "A121"
  const mShort = s.match(/^([A-Z]{1,4})0*(\d+)$/);
  if (mShort) {
    const letters = mShort[1];
    const num = Number.parseInt(mShort[2], 10);
    if (letters.startsWith('Q') && letters.length >= 2) {
      return {
        valid: true,
        selo: `${letters.slice(1)}${num}`,
        prefixo: letters,
        blocoNumero: num,
      };
    }
    return {
      valid: true,
      selo: `${letters}${num}`,
      prefixo: `Q${letters}`,
      blocoNumero: num,
    };
  }

  return { valid: false, selo: s, prefixo: '', blocoNumero: null };
}

// ============================================================
// Decisão WC literal (SIM / NÃO / PARCIAL / INDETERMINADO)
// ============================================================

export interface WcDecisionResult {
  decisao: WcDecision;
  trechoLiteral: string;
  evidencia: string;
  impactoReais: number;
  conflitoRevisao: boolean;
}

const WC_REFUSAL_RE =
  /(?:n[aã]o\s+(?:autoriz|desej|aceit|quer|permit|solicit)|recus\w+|dispens\w+|sem\s+(?:reforma\s+no\s+|servi[cç]o\s+no\s+)?(?:wc|banheiro)|banheiro\s+(?:n[aã]o|sem|dispens|ok|bom\s+estado|novo|reformado)|wc\s+(?:em\s+bom\s+estado|preservad|ok|novo|reformado))/i;
const WC_REQUEST_RE =
  /(?:banheiro|wc|b\.?w\.?c|sanit[aá]ri|vaso|lavat[oó]rio|chuveiro|box|cer[aâ]mic\w*\s+(?:no\s+)?(?:wc|banheiro))/i;
const WC_CERAMIC_RE =
  /(?:cer[aâ]mic|revestiment\w*\s+(?:piso|parede)|porcelanato|azulej)/i;
const WC_LOUCAS_RE =
  /(?:vaso|bacia\s+sanit|caixa\s+acopl|lavat[oó]rio|pia|chuveiro|ducha|torneira|ralo\s+sifon|assento\s+sanit|kit\s+acess)/i;

function extractLiteralExcerpt(text: string, regex: RegExp): string {
  const clean = text.replace(/\s+/g, ' ').trim();
  if (!clean) return '';
  const m = clean.match(regex);
  if (!m || m.index === undefined) return clean.slice(0, 140);
  const start = Math.max(0, m.index - 45);
  const end = Math.min(clean.length, m.index + m[0].length + 75);
  const prefix = start > 0 ? '…' : '';
  const suffix = end < clean.length ? '…' : '';
  return `${prefix}${clean.slice(start, end).trim()}${suffix}`;
}

export function decidirWcLiteral(
  unit?: MorarBemUnit,
  row?: ReconciliationRow
): WcDecisionResult {
  const obs = unit?.leituraPdf?.observacoes || unit?.cabecalho.diagnosticoInicial || '';
  const pdfItens = unit?.itens || [];
  const excelItens = unit?.osExcelSnapshot?.itens || [];
  const itens = pdfItens.length > 0 ? pdfItens : excelItens;

  const wcItems = itens.filter((i) =>
    WC_REQUEST_RE.test(`${i.categoria} ${i.descricao}`)
  );
  const hasCeramicItem = wcItems.some((i) =>
    WC_CERAMIC_RE.test(`${i.categoria} ${i.descricao}`)
  );
  const hasLoucasItem = wcItems.some((i) =>
    WC_LOUCAS_RE.test(`${i.categoria} ${i.descricao}`)
  );

  const hasRefusalObs = WC_REFUSAL_RE.test(obs);
  const hasWcMentionObs = WC_REQUEST_RE.test(obs);
  const impactoReais = Number(
    (row?.acrescimoWcEstimado || row?.audit?.custoCeramicaWcEstimado || 0).toFixed(2)
  );
  const pagina = unit?.leituraPdf?.paginaObservacoes;
  const pageTag = pagina ? `PDF pág. ${pagina}` : unit?.nomeArquivoPdf ? 'PDF' : 'Sem PDF';

  // Conflito explícito: observação recusa/preserva WC, mas orçamento tem louças/cerâmica
  if (hasRefusalObs && (hasLoucasItem || hasCeramicItem)) {
    return {
      decisao: 'PARCIAL',
      trechoLiteral: extractLiteralExcerpt(obs, WC_REFUSAL_RE),
      evidencia: `Conflito: ${pageTag} indica recusa/preservação, mas há ${wcItems.length} item(ns) de WC/louças`,
      impactoReais,
      conflitoRevisao: true,
    };
  }

  if (hasRefusalObs && !hasLoucasItem && !hasCeramicItem) {
    return {
      decisao: 'NÃO',
      trechoLiteral: extractLiteralExcerpt(obs, WC_REFUSAL_RE),
      evidencia: `${pageTag} · recusa/preservação confirmada sem louças no orçamento`,
      impactoReais: 0,
      conflitoRevisao: false,
    };
  }

  if (hasCeramicItem && hasLoucasItem) {
    return {
      decisao: 'SIM',
      trechoLiteral: hasWcMentionObs ? extractLiteralExcerpt(obs, WC_REQUEST_RE) : '',
      evidencia: `${pageTag} · cerâmica + louças presentes (${wcItems.length} item(ns))`,
      impactoReais: 0,
      conflitoRevisao: false,
    };
  }

  if (hasCeramicItem || hasLoucasItem) {
    return {
      decisao: 'PARCIAL',
      trechoLiteral: hasWcMentionObs ? extractLiteralExcerpt(obs, WC_REQUEST_RE) : '',
      evidencia: `${pageTag} · ${hasCeramicItem ? 'cerâmica sem louças' : 'louças sem cerâmica'} (${wcItems.length} item(ns))`,
      impactoReais,
      conflitoRevisao: false,
    };
  }

  if (hasWcMentionObs) {
    return {
      decisao: 'INDETERMINADO',
      trechoLiteral: extractLiteralExcerpt(obs, WC_REQUEST_RE),
      evidencia: `${pageTag} · WC mencionado na observação, sem item correspondente no quadro`,
      impactoReais,
      conflitoRevisao: true,
    };
  }

  if (unit?.wcAnaliseExcel?.temCeramicaWc) {
    return {
      decisao: 'SIM',
      trechoLiteral: '',
      evidencia: 'Planilha OS Excel · cerâmica WC identificada',
      impactoReais: 0,
      conflitoRevisao: false,
    };
  }

  return {
    decisao: 'INDETERMINADO',
    trechoLiteral: obs ? obs.slice(0, 120) : '',
    evidencia: unit ? `${pageTag} · sem menção conclusiva a WC` : 'Sem PDF anexado',
    impactoReais,
    conflitoRevisao: false,
  };
}

// ============================================================
// Auditoria consolidada por CPF (Painel Financeiro + Auditoria PDF × Excel)
// ============================================================

export interface AuditedCpfRow {
  row: ReconciliationRow;
  cpfLimpo: string;
  cpfMascarado: string;
  cpfValido: boolean;
  seloAgrupamento: string;
  auditStatus: AuditStatus;
  totalPdfItens: number;
  totalDeclaradoPdf: number;
  totalExcel: number;
  difPdfExcel: number;
  difExtraidoDeclarado: number;
  erroCalculoLinhaCount: number;
  leituraIncompleta: boolean;
  divergenciaTipos: DivergenciaTipo[];
  evidencia: string;
  wc: WcDecisionResult;
}

export interface StatusTotals {
  status: AuditStatus;
  label: string;
  qtd: number;
  totalPdf: number;
  totalExcel: number;
  diferenca: number;
}

export interface DivergenciaImpactoRow {
  tipo: DivergenciaTipo;
  label: string;
  qtd: number;
  impactoPositivo: number;
  impactoNegativo: number;
  impactoLiquido: number;
}

export interface WcSummaryRow {
  decisao: WcDecision;
  qtd: number;
  conflitos: number;
  impactoReais: number;
}

export interface FinancialAuditSummary {
  totalCpfs: number;
  totalPdfItens: number;
  totalDeclaradoPdf: number;
  totalExcel: number;
  diferencaPdfExcel: number;
  diferencaPdfExtraidoDeclarado: number;
  impactoDivPositivo: number;
  impactoDivNegativo: number;
  impactoDivLiquido: number;
  pctConforme: number;
  porStatus: StatusTotals[];
  divergenciasPorTipo: DivergenciaImpactoRow[];
  wcResumo: WcSummaryRow[];
  orfaosExcel: number; // AUSENTE_NO_EXCEL (tem PDF, sem Excel)
  orfaosPdf: number;   // AUSENTE_NO_PDF (tem Excel, sem PDF)
}

function round2(n: number): number {
  return Number((Number.isFinite(n) ? n : 0).toFixed(2));
}

function sumItems(items: ServiceItem[]): number {
  return round2(items.reduce((acc, i) => acc + (i.valorTotal || 0), 0));
}

export function buildAuditedDataset(rows: ReconciliationRow[]): {
  audited: AuditedCpfRow[];
  summary: FinancialAuditSummary;
} {
  const audited: AuditedCpfRow[] = [];

  const statusMap = new Map<AuditStatus, StatusTotals>([
    ['CONFORME', { status: 'CONFORME', label: 'CONFORME', qtd: 0, totalPdf: 0, totalExcel: 0, diferenca: 0 }],
    ['DIVERGENTE', { status: 'DIVERGENTE', label: 'DIVERGENTE', qtd: 0, totalPdf: 0, totalExcel: 0, diferenca: 0 }],
    ['AUSENTE_NO_EXCEL', { status: 'AUSENTE_NO_EXCEL', label: 'AUSENTE_NO_EXCEL', qtd: 0, totalPdf: 0, totalExcel: 0, diferenca: 0 }],
    ['AUSENTE_NO_PDF', { status: 'AUSENTE_NO_PDF', label: 'AUSENTE_NO_PDF', qtd: 0, totalPdf: 0, totalExcel: 0, diferenca: 0 }],
  ]);

  const divMap = new Map<DivergenciaTipo, DivergenciaImpactoRow>([
    ['PDF_EXCEL', { tipo: 'PDF_EXCEL', label: 'PDF ≠ Excel', qtd: 0, impactoPositivo: 0, impactoNegativo: 0, impactoLiquido: 0 }],
    ['EXTRACTED_DECLARED', { tipo: 'EXTRACTED_DECLARED', label: 'Extraído ≠ Declarado (PDF)', qtd: 0, impactoPositivo: 0, impactoNegativo: 0, impactoLiquido: 0 }],
    ['LINHA_CALCULO', { tipo: 'LINHA_CALCULO', label: 'Erro de cálculo (Qtd × Unit)', qtd: 0, impactoPositivo: 0, impactoNegativo: 0, impactoLiquido: 0 }],
    ['LEITURA_INCOMPLETA', { tipo: 'LEITURA_INCOMPLETA', label: 'Leitura PDF incompleta', qtd: 0, impactoPositivo: 0, impactoNegativo: 0, impactoLiquido: 0 }],
  ]);

  const wcMap = new Map<WcDecision, WcSummaryRow>([
    ['SIM', { decisao: 'SIM', qtd: 0, conflitos: 0, impactoReais: 0 }],
    ['NÃO', { decisao: 'NÃO', qtd: 0, conflitos: 0, impactoReais: 0 }],
    ['PARCIAL', { decisao: 'PARCIAL', qtd: 0, conflitos: 0, impactoReais: 0 }],
    ['INDETERMINADO', { decisao: 'INDETERMINADO', qtd: 0, conflitos: 0, impactoReais: 0 }],
  ]);

  let totalPdfItens = 0;
  let totalDeclaradoPdf = 0;
  let totalExcel = 0;
  let difPdfExcelPareado = 0;
  let difExtraidoDeclGlobal = 0;

  for (const r of rows) {
    const unit = r.morarBemUnit;
    const cpfLimpo = normalizarCpf(r.cpfLimpo || r.cpf);
    const cpfValido = validarCpf(cpfLimpo);
    const cpfMascarado = mascararCpf(cpfLimpo);
    const parsedSelo = parseSeloFromCodigo(
      r.selo && r.selo !== '—' ? `${r.selo}${r.uh && r.uh !== '—' ? r.uh : ''}` : r.chave
    );
    const seloAgrupamento = parsedSelo.selo || r.selo || '—';

    const pdfItemsSum = r.hasPdf && unit && unit.itens.length > 0 ? sumItems(unit.itens) : r.hasPdf ? round2(r.valorPdfOriginal) : 0;
    const pdfDeclared = r.hasPdf
      ? round2(
          unit?.leituraPdf?.totalDeclarado && unit.leituraPdf.totalDeclarado > 0
            ? unit.leituraPdf.totalDeclarado
            : r.valorPdfOriginal
        )
      : 0;
    const excelVal = r.hasExcel ? round2(r.valorExcelOrcado) : 0;

    const difPdfExcel = r.hasPdf && r.hasExcel ? round2(pdfItemsSum - excelVal) : 0;
    const difExtraidoDeclarado = r.hasPdf ? round2(pdfItemsSum - pdfDeclared) : 0;

    const leitura = unit?.leituraPdf;
    const leituraIncompleta = Boolean(
      r.hasPdf &&
        leitura &&
        unit &&
        leitura.quantidadeDeclarada !== null &&
        leitura.quantidadeDeclarada !== unit.itens.length
    );

    const erroLinhaPdf = r.audit.calculoPdf?.errosLinha.length || 0;
    const erroLinhaExcel = r.audit.calculoExcel?.errosLinha.length || 0;
    const erroCalculoLinhaCount = erroLinhaPdf + erroLinhaExcel;

    const divergenciaTipos: DivergenciaTipo[] = [];
    const evidencias: string[] = [];

    if (r.hasPdf && r.hasExcel && difPdfExcel !== 0) {
      divergenciaTipos.push('PDF_EXCEL');
      const dRow = divMap.get('PDF_EXCEL')!;
      dRow.qtd += 1;
      if (difPdfExcel > 0) dRow.impactoPositivo = round2(dRow.impactoPositivo + difPdfExcel);
      else dRow.impactoNegativo = round2(dRow.impactoNegativo + difPdfExcel);
      dRow.impactoLiquido = round2(dRow.impactoLiquido + difPdfExcel);
      const pag = leitura?.paginaObservacoes ? `PDF pág. ${leitura.paginaObservacoes}` : 'PDF';
      evidencias.push(`${pag} × Excel (${difPdfExcel > 0 ? '+' : ''}R$ ${difPdfExcel.toFixed(2)})`);
    }

    if (r.hasPdf && difExtraidoDeclarado !== 0) {
      divergenciaTipos.push('EXTRACTED_DECLARED');
      const dRow = divMap.get('EXTRACTED_DECLARED')!;
      dRow.qtd += 1;
      if (difExtraidoDeclarado > 0) {
        dRow.impactoPositivo = round2(dRow.impactoPositivo + difExtraidoDeclarado);
      } else {
        dRow.impactoNegativo = round2(dRow.impactoNegativo + difExtraidoDeclarado);
      }
      dRow.impactoLiquido = round2(dRow.impactoLiquido + difExtraidoDeclarado);
      evidencias.push(`Soma itens PDF ≠ declarado (${difExtraidoDeclarado > 0 ? '+' : ''}R$ ${difExtraidoDeclarado.toFixed(2)})`);
    }

    if (erroCalculoLinhaCount > 0) {
      divergenciaTipos.push('LINHA_CALCULO');
      const dRow = divMap.get('LINHA_CALCULO')!;
      dRow.qtd += 1;
      const errDiff = round2(
        [
          ...(r.audit.calculoPdf?.errosLinha || []),
          ...(r.audit.calculoExcel?.errosLinha || []),
        ].reduce((acc, e) => acc + e.diferenca, 0)
      );
      if (errDiff > 0) dRow.impactoPositivo = round2(dRow.impactoPositivo + errDiff);
      else dRow.impactoNegativo = round2(dRow.impactoNegativo + errDiff);
      dRow.impactoLiquido = round2(dRow.impactoLiquido + errDiff);
      const firstErr =
        r.audit.calculoPdf?.errosLinha[0] || r.audit.calculoExcel?.errosLinha[0];
      if (firstErr) {
        evidencias.push(
          `Linha #${firstErr.codigoSinapi || firstErr.descricao.slice(0, 18)} (dif. R$ ${firstErr.diferenca.toFixed(2)})`
        );
      }
    }

    if (leituraIncompleta) {
      divergenciaTipos.push('LEITURA_INCOMPLETA');
      const dRow = divMap.get('LEITURA_INCOMPLETA')!;
      dRow.qtd += 1;
      evidencias.push(
        `PDF: ${unit?.itens.length || 0}/${leitura?.quantidadeDeclarada ?? '?'} itens lidos`
      );
    }

    let auditStatus: AuditStatus;
    if (!r.hasExcel && r.hasPdf) {
      auditStatus = 'AUSENTE_NO_EXCEL';
      evidencias.push(unit?.nomeArquivoPdf ? `Apenas ${unit.nomeArquivoPdf}` : 'Sem planilha Excel');
    } else if (!r.hasPdf && r.hasExcel) {
      auditStatus = 'AUSENTE_NO_PDF';
      evidencias.push(
        unit?.osExcelSnapshot?.arquivo
          ? `Apenas ${unit.osExcelSnapshot.arquivo}`
          : 'Sem laudo PDF'
      );
    } else if (divergenciaTipos.length > 0) {
      auditStatus = 'DIVERGENTE';
    } else {
      auditStatus = 'CONFORME';
      evidencias.push(
        leitura?.paginaObservacoes
          ? `PDF pág. ${leitura.paginaObservacoes} = Excel`
          : 'PDF = Excel (exato)'
      );
    }

    const st = statusMap.get(auditStatus)!;
    st.qtd += 1;
    st.totalPdf = round2(st.totalPdf + pdfItemsSum);
    st.totalExcel = round2(st.totalExcel + excelVal);
    st.diferenca = round2(st.totalPdf - st.totalExcel);

    totalPdfItens = round2(totalPdfItens + pdfItemsSum);
    totalDeclaradoPdf = round2(totalDeclaradoPdf + pdfDeclared);
    totalExcel = round2(totalExcel + excelVal);
    if (r.hasPdf && r.hasExcel) {
      difPdfExcelPareado = round2(difPdfExcelPareado + difPdfExcel);
    }
    if (r.hasPdf) {
      difExtraidoDeclGlobal = round2(difExtraidoDeclGlobal + difExtraidoDeclarado);
    }

    const wc = decidirWcLiteral(unit, r);
    const wcRow = wcMap.get(wc.decisao)!;
    wcRow.qtd += 1;
    if (wc.conflitoRevisao) wcRow.conflitos += 1;
    wcRow.impactoReais = round2(wcRow.impactoReais + wc.impactoReais);

    audited.push({
      row: r,
      cpfLimpo,
      cpfMascarado,
      cpfValido,
      seloAgrupamento,
      auditStatus,
      totalPdfItens: pdfItemsSum,
      totalDeclaradoPdf: pdfDeclared,
      totalExcel: excelVal,
      difPdfExcel,
      difExtraidoDeclarado,
      erroCalculoLinhaCount,
      leituraIncompleta,
      divergenciaTipos,
      evidencia: evidencias.join(' · ') || '—',
      wc,
    });
  }

  const porStatus = Array.from(statusMap.values());
  const divergenciasPorTipo = Array.from(divMap.values());
  const wcResumo = Array.from(wcMap.values());

  const conformeQtd = statusMap.get('CONFORME')!.qtd;
  const pctConforme =
    audited.length > 0 ? round2((conformeQtd / audited.length) * 100) : 0;

  const pdfExcelDiv = divMap.get('PDF_EXCEL')!;
  const extraidoDeclDiv = divMap.get('EXTRACTED_DECLARED')!;

  return {
    audited,
    summary: {
      totalCpfs: audited.length,
      totalPdfItens,
      totalDeclaradoPdf,
      totalExcel,
      diferencaPdfExcel: difPdfExcelPareado,
      diferencaPdfExtraidoDeclarado: difExtraidoDeclGlobal,
      impactoDivPositivo: round2(pdfExcelDiv.impactoPositivo + extraidoDeclDiv.impactoPositivo),
      impactoDivNegativo: round2(pdfExcelDiv.impactoNegativo + extraidoDeclDiv.impactoNegativo),
      impactoDivLiquido: round2(pdfExcelDiv.impactoLiquido + extraidoDeclDiv.impactoLiquido),
      pctConforme,
      porStatus,
      divergenciasPorTipo,
      wcResumo,
      orfaosExcel: statusMap.get('AUSENTE_NO_EXCEL')!.qtd,
      orfaosPdf: statusMap.get('AUSENTE_NO_PDF')!.qtd,
    },
  };
}

// ============================================================
// Exportação XLSX LGPD (CPF sempre mascarado!)
// ============================================================

export function exportarResumoAuditoriaLgpd(
  audited: AuditedCpfRow[],
  summary: FinancialAuditSummary
): void {
  const wb = XLSX.utils.book_new();

  const resumoAoa = [
    ['AUDITORIA FINANCEIRA PDF × EXCEL — RESUMO (LGPD)'],
    [`Emitido em: ${new Date().toLocaleString('pt-BR')}`],
    [],
    ['INDICADOR FINANCEIRO', 'VALOR (R$) / %'],
    ['Total PDF (itens extraídos)', summary.totalPdfItens],
    ['Total Excel', summary.totalExcel],
    ['Total Declarado (PDF)', summary.totalDeclaradoPdf],
    ['Diferença PDF − Excel (pareados)', summary.diferencaPdfExcel],
    ['Diferença PDF extraído − declarado', summary.diferencaPdfExtraidoDeclarado],
    ['Impacto divergências (+)', summary.impactoDivPositivo],
    ['Impacto divergências (−)', summary.impactoDivNegativo],
    ['Impacto divergências (líquido)', summary.impactoDivLiquido],
    ['% CONFORME', `${summary.pctConforme.toFixed(1)}%`],
    [],
    ['STATUS', 'QTD', 'TOTAL PDF (R$)', 'TOTAL EXCEL (R$)', 'DIFERENÇA (R$)'],
    ...summary.porStatus.map((s) => [s.label, s.qtd, s.totalPdf, s.totalExcel, s.diferenca]),
    [],
    ['DIVERGÊNCIA POR TIPO', 'QTD', 'IMPACTO + (R$)', 'IMPACTO − (R$)', 'LÍQUIDO (R$)'],
    ...summary.divergenciasPorTipo.map((d) => [
      d.label,
      d.qtd,
      d.impactoPositivo,
      d.impactoNegativo,
      d.impactoLiquido,
    ]),
    [],
    ['DECISÃO WC', 'QTD', 'CONFLITOS', 'IMPACTO (R$)'],
    ...summary.wcResumo.map((w) => [w.decisao, w.qtd, w.conflitos, w.impactoReais]),
  ];

  XLSX.utils.book_append_sheet(
    wb,
    XLSX.utils.aoa_to_sheet(resumoAoa),
    'Resumo_Financeiro'
  );

  const detHeader = [
    'CPF (MASCARADO)',
    'CPF VÁLIDO',
    'SELO',
    'POLIGONAL',
    'STATUS',
    'TOTAL PDF (R$)',
    'TOTAL DECL. PDF (R$)',
    'TOTAL EXCEL (R$)',
    'DIF. PDF−EXCEL (R$)',
    'DIF. EXTR.−DECL. (R$)',
    'WC DECISÃO',
    'WC IMPACTO (R$)',
    'EVIDÊNCIA',
  ];

  const detBody = audited.map((a) => [
    a.cpfMascarado,
    a.cpfValido ? 'SIM' : 'VERIFICAR',
    a.seloAgrupamento,
    a.row.poligonal,
    a.auditStatus,
    a.totalPdfItens,
    a.totalDeclaradoPdf,
    a.totalExcel,
    a.difPdfExcel,
    a.difExtraidoDeclarado,
    a.wc.decisao,
    a.wc.impactoReais,
    a.evidencia,
  ]);

  XLSX.utils.book_append_sheet(
    wb,
    XLSX.utils.aoa_to_sheet([detHeader, ...detBody]),
    'Auditoria_CPF_LGPD'
  );

  const out = XLSX.write(wb, { bookType: 'xlsx', type: 'array' });
  const blob = new Blob([out], {
    type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
  });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = `Auditoria_Financeira_PDF_x_Excel_LGPD_${new Date().toISOString().slice(0, 10)}.xlsx`;
  document.body.appendChild(a);
  a.click();
  a.remove();
  URL.revokeObjectURL(url);
}

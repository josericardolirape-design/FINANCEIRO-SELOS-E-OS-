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
import {
  classificarStatusWcBinario,
  criarAmbientesPadraoUh,
  obterBancoSinapiPorSelo,
  WC_CHECKLIST_ITEMS,
} from './sinapiDictionary';
import {
  cruzarCeramicaWc,
  type WcCrossCheckResult,
} from './wcCeramicEngine';
import {
  auditarServicosUnidade,
  OS_SERVICE_META,
  type OsServiceAuditSummary,
} from './osAuditEngine';
import { normalizarPoligonal, normalizarMunicipio } from './morarBemEngine';
import { analisarExecucaoLaudo } from './laudoAnalysis';

export type ReconciliationStatus =
  | 'bateu'
  | 'divergencia'
  | 'so_pdf'
  | 'so_excel';

export type EstouroRiskLevel = 'estourado' | 'alto' | 'medio' | 'baixo';

export interface ReconciliationRow {
  id: string;
  chave: string;
  selo: string;
  uh: string;
  proprietario: string;
  cpf: string;
  cpfLimpo: string;
  municipio: string;
  nucleo: string;
  poligonal: string;
  status: ReconciliationStatus;
  matchMethod: string;
  // Valores originais enviados
  hasPdf: boolean;
  hasExcel: boolean;
  leituraParcialExcel: boolean;
  valorPdfOriginal: number;
  valorExcelOrcado: number;
  valorExcelMedido: number;
  diferencaPdfExcel: number; // PDF - Excel
  // Valor já pago (executado)
  valorPago: number;
  saldoAPagar: number;
  // Adição & Supressão manual e Sugestão de Adequação
  valorAdicoes: number;
  valorSupressoes: number;
  saldoAdequacao: number; // adicoes - supressoes
  itensAdicionadosResumo: string[];
  itensSuprimidosResumo: string[];
  sugestaoAdequacao: string;
  // Análise WC e Fiações
  wcStatusLabel: string;
  valorWcNoLaudo: number;
  acrescimoWcEstimado: number;
  fiosNoLaudo: number;
  custoFiosCalibrado: number;
  ajusteFiosLiquido: number; // max(0, custoCalibrado - fiosNoLaudo)
  // Consolidado pós-análise vs Teto (R$ 16.200,00 padrão)
  valorBase: number;
  valorEstimadoPosAnalise: number;
  /** Custo Real Auditado: base + ajustes de erro/serviços faltantes - recusas (simulador). */
  valorAuditadoReal: number;
  estouroProjetado: number; // max(0, valorAuditadoReal - tetoPrograma)
  reservaFaltantes: number;
  tetoPrograma: number;
  saldoTeto: number; // tetoPrograma - valorEstimadoPosAnalise
  acimaDoTeto: boolean;
  riscoEstouro: EstouroRiskLevel;
  variacaoOriginalPct: number;
  // Referências para navegação
  morarBemUnit?: MorarBemUnit;
  selosRecord?: SelosRecord;
  wcSurvey?: WcSurveyRecord;
  detalhesWc: string[];
  ceramicaWc: WcCrossCheckResult;
  // Auditoria de cálculos e categorias principais
  audit: OsServiceAuditSummary;
}

export interface ReconciliationSummary {
  totalLinhas: number;
  bateuCount: number;
  divergenciaCount: number;
  soPdfCount: number;
  soExcelCount: number;
  acimaTetoCount: number;
  altoRiscoCount: number;
  comErroCalculoCount: number;
  comErroEletricaCount: number;
  omissaoCeramicaWcCount: number;
  pagosCount: number;
  comAdequacaoCount: number;
  somaPdfOriginal: number;
  somaExcelOrcado: number;
  somaDiferencaPdfExcel: number;
  somaAcrescimoWc: number;
  somaAjusteFios: number;
  somaAdicoes: number;
  somaSupressoes: number;
  somaEstimadoPosAnalise: number;
  somaValorAuditadoReal: number;
  somaEstouroProjetado: number;
  somaValorPago: number;
  somaSaldoAPagar: number;
  tetoTotalAplicavel: number;
  saldoGlobalTeto: number;
  comCeramicaWcCount: number;
  semCeramicaWcCount: number;
  apenasOutrosWcCount: number;
  divergenciaCeramicaCount: number;
}

const reconNormCache = new Map<string, string>();
function normText(s: string): string {
  const raw = String(s || '');
  const cached = reconNormCache.get(raw);
  if (cached !== undefined) return cached;
  const res = raw
    .normalize('NFKD')
    .replace(/[\u0300-\u036f]/g, '')
    .toUpperCase()
    .replace(/[_-]+/g, ' ')
    .replace(/[^A-Z0-9\s]/g, '')
    .replace(/\s+/g, ' ')
    .trim();
  if (reconNormCache.size > 4000) reconNormCache.clear();
  reconNormCache.set(raw, res);
  return res;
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

function classificarRiscoEstouro(valorPos: number, teto: number): EstouroRiskLevel {
  if (valorPos > teto) return 'estourado';
  const ratio = teto > 0 ? valorPos / teto : 0;
  if (ratio >= 0.95) return 'alto';
  if (ratio >= 0.85) return 'medio';
  return 'baixo';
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
        .filter(
          (c) =>
            c.incluir &&
            c.tipo !== 'supressao' &&
            normText(c.ambiente).includes('WC')
        )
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
        classificarStatusWcBinario(survey.status) === 'conforme'
          ? 'WC Conforme'
          : 'WC Ausente',
      valorWcNoLaudo,
      acrescimoWc,
      detalhes:
        detalhes.length > 0
          ? detalhes
          : ['Todos os itens do checklist WC atendidos.'],
    };
  }

  if (!unit) {
    return {
      statusLabel: 'Sem Vistoria WC',
      valorWcNoLaudo: 0,
      acrescimoWc: 0,
      detalhes: ['Sem laudo PDF ou pesquisa WC vinculada.'],
    };
  }

  const diag = unit.cabecalho.diagnosticoWc;
  if (classificarStatusWcBinario(diag) === 'conforme') {
    return {
      statusLabel: 'WC Conforme',
      valorWcNoLaudo,
      acrescimoWc: 0,
      detalhes: ['Serviços sanitários já contemplados no laudo original.'],
    };
  }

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
    statusLabel: 'WC Ausente',
    valorWcNoLaudo,
    acrescimoWc,
    detalhes,
  };
}

function cleanBeneficiarioName(raw: string | undefined): string {
  return String(raw || '')
    .replace(/\.(?:xlsx|xls|xlsm|csv|pdf)$/i, '')
    .replace(/\s+/g, ' ')
    .trim();
}

function buildSugestaoAdequacao(params: {
  omissaoCeramicaWc: boolean;
  acrescimoWc: number;
  temProblemaEletrica: boolean;
  ajusteFios: number;
  acimaDoTeto: boolean;
  saldoTeto: number;
  adicoesCount: number;
  supressoesCount: number;
}): string {
  const parts: string[] = [];
  if (params.omissaoCeramicaWc && params.acrescimoWc > 0) {
    parts.push(`+ Cerâm. WC (R$ ${params.acrescimoWc.toFixed(0)})`);
  }
  if (params.temProblemaEletrica && params.ajusteFios > 20) {
    parts.push(`+ Fiação (R$ ${params.ajusteFios.toFixed(0)})`);
  } else if (params.temProblemaEletrica) {
    parts.push('Revisar elétrica');
  }
  if (params.acimaDoTeto && params.saldoTeto < -0.5) {
    parts.push(`Estouro de R$ ${Math.abs(params.saldoTeto).toFixed(0)}; preservar serviços necessários`);
  }
  if (parts.length > 0) return parts.join(' · ');
  if (params.adicoesCount > 0 || params.supressoesCount > 0) {
    return `Ajustado (+${params.adicoesCount} / -${params.supressoesCount})`;
  }
  return 'Conforme';
}

interface ReconCacheEntry {
  units: AppDatabase['morarBemUnits'];
  selos: AppDatabase['selosRecords'];
  wc: AppDatabase['wcSurveys'];
  sinapi: AppDatabase['sinapiBanco'];
  sinapiPorSelo: AppDatabase['sinapiPorSelo'];
  wireFormula: AppDatabase['wireFormula'];
  teto: number;
  result: { rows: ReconciliationRow[]; summary: ReconciliationSummary };
}
let reconCache: ReconCacheEntry | null = null;

export interface AuditReserveParams {
  custoWcFaltante: number;
  custoEletricaFaltante: number;
  custoOutrosFaltantes: number;
}
export const DEFAULT_RESERVE_PARAMS: AuditReserveParams = { custoWcFaltante: 2800, custoEletricaFaltante: 1800, custoOutrosFaltantes: 1200 };

export function gerarCruzamentoCompleto(
  db: AppDatabase,
  tetoOverride?: number,
  reserveParams?: Partial<AuditReserveParams>
): { rows: ReconciliationRow[]; summary: ReconciliationSummary } {
  const teto =
    Number.isFinite(tetoOverride) && (tetoOverride as number) > 0
      ? (tetoOverride as number)
      : db.tetoPrograma || 16200;
  const reserves: AuditReserveParams = { ...DEFAULT_RESERVE_PARAMS, ...(reserveParams || {}) };

  if (
    reconCache &&
    reconCache.units === db.morarBemUnits &&
    reconCache.selos === db.selosRecords &&
    reconCache.wc === db.wcSurveys &&
    reconCache.sinapi === db.sinapiBanco &&
    reconCache.sinapiPorSelo === db.sinapiPorSelo &&
    reconCache.wireFormula === db.wireFormula &&
    reconCache.teto === teto
  ) {
    return reconCache.result;
  }

  const matchedSelosIds = new Set<string>();
  const rows: ReconciliationRow[] = [];
  const wf: WireFormulaParams = db.wireFormula;

  // Pré-indexação O(N+M) para evitar varreduras quadráticas com centenas de selos
  const selosByCpf = new Map<string, SelosRecord[]>();
  const selosByLink = new Map<string, SelosRecord[]>();
  const selosByKey = new Map<string, SelosRecord[]>();
  const selosMeta: Array<{
    rec: SelosRecord;
    cpf: string;
    selo: string;
    uh: string;
    nomeNorm: string;
  }> = [];

  const pushToMap = (
    map: Map<string, SelosRecord[]>,
    key: string,
    rec: SelosRecord
  ) => {
    if (!key) return;
    const arr = map.get(key);
    if (arr) arr.push(rec);
    else map.set(key, [rec]);
  };

  for (const r of db.selosRecords) {
    const cpf =
      (r.cpfLimpo && r.cpfLimpo.length === 11 ? r.cpfLimpo : '') ||
      extractCpfDigits(r.observacoes) ||
      extractCpfDigits(r.beneficiario);
    const k = extractSeloUhFromSelos(r);
    const nomeNorm = normText(cleanBeneficiarioName(r.beneficiario));
    pushToMap(selosByCpf, cpf, r);
    if (r.morarBemId) pushToMap(selosByLink, r.morarBemId, r);
    if (k.selo && k.uh) pushToMap(selosByKey, `${k.selo}|${k.uh}`, r);
    selosMeta.push({ rec: r, cpf, selo: k.selo, uh: k.uh, nomeNorm });
  }

  const pickUnmatched = (arr: SelosRecord[] | undefined): SelosRecord | undefined => {
    if (!arr) return undefined;
    for (let i = 0; i < arr.length; i++) {
      if (!matchedSelosIds.has(arr[i].id)) return arr[i];
    }
    return undefined;
  };

  // Pré-indexação de CPF -> Selo
  const cpfToSeloMap = new Map<string, string>();
  for (const u of db.morarBemUnits) {
    const cpf = u.cabecalho.cpfLimpo;
    if (cpf && cpf.length === 11 && !cpfToSeloMap.has(cpf)) {
      const s = u.cabecalho.selo || u.cabecalho.quadra || '';
      if (s) cpfToSeloMap.set(cpf, s);
    }
  }

  // Pré-indexação de pesquisas WC
  const wcByCpf = new Map<string, WcSurveyRecord>();
  const wcById = new Map<string, WcSurveyRecord>();
  const wcByNome = new Map<string, WcSurveyRecord>();
  const wcNormalized: Array<{
    survey: WcSurveyRecord;
    seloUhCompact: string;
    nomeNorm: string;
  }> = [];
  for (const w of db.wcSurveys) {
    const wCpf = String(w.cpf || '').replace(/\D/g, '');
    if (wCpf && !wcByCpf.has(wCpf)) wcByCpf.set(wCpf, w);
    if (w.morarBemId && !wcById.has(w.morarBemId)) wcById.set(w.morarBemId, w);
    const nomeNorm = normText(w.beneficiario);
    if (nomeNorm && !wcByNome.has(nomeNorm)) wcByNome.set(nomeNorm, w);
    wcNormalized.push({
      survey: w,
      seloUhCompact: normText(w.seloUh).replace(/\s/g, ''),
      nomeNorm,
    });
  }

  const findWcIndexed = (
    unit: MorarBemUnit | undefined,
    seloRecord: SelosRecord | undefined
  ): WcSurveyRecord | undefined => {
    if (wcNormalized.length === 0) return undefined;
    if (unit) {
      if (unit.cabecalho.cpfLimpo) {
        const byCpf = wcByCpf.get(unit.cabecalho.cpfLimpo);
        if (byCpf) return byCpf;
      }
      const byId = wcById.get(unit.id);
      if (byId) return byId;
      const uKey = `${normSeloKey(unit.cabecalho.selo)}-${normUhKey(unit.cabecalho.unidadeHabitacional)}`;
      const uNome = normText(cleanBeneficiarioName(unit.cabecalho.proprietario));
      if (uNome) {
        const byNome = wcByNome.get(uNome);
        if (byNome) return byNome;
      }
      if (uKey && uKey !== '-') {
        for (let i = 0; i < wcNormalized.length; i++) {
          if (wcNormalized[i].seloUhCompact.includes(uKey)) {
            return wcNormalized[i].survey;
          }
        }
      }
    }
    if (seloRecord) {
      const sNome = normText(cleanBeneficiarioName(seloRecord.beneficiario));
      if (sNome) return wcByNome.get(sNome);
    }
    return undefined;
  };

  const findExcelMatch = (
    unit: MorarBemUnit
  ): { rec: SelosRecord; method: string } | null => {
    if (selosMeta.length === 0) return null;

    const cpfUnit =
      unit.cabecalho.cpfLimpo && unit.cabecalho.cpfLimpo.length === 11
        ? unit.cabecalho.cpfLimpo
        : '';

    const isCpfCompatible = (rec: SelosRecord): boolean => {
      if (!cpfUnit) return true;
      const rCpf =
        rec.cpfLimpo && rec.cpfLimpo.length === 11 ? rec.cpfLimpo : '';
      return !rCpf || rCpf === cpfUnit;
    };

    const pickCompatible = (
      arr: SelosRecord[] | undefined
    ): SelosRecord | undefined => {
      if (!arr) return undefined;
      for (let i = 0; i < arr.length; i++) {
        const cand = arr[i];
        if (!matchedSelosIds.has(cand.id) && isCpfCompatible(cand)) {
          return cand;
        }
      }
      return undefined;
    };

    // 1. CPF como chave mestra
    if (cpfUnit) {
      const byCpf = pickUnmatched(selosByCpf.get(cpfUnit));
      if (byCpf) return { rec: byCpf, method: 'CPF' };
    }

    // 2. Vínculo explícito (somente se não houver conflito de CPF)
    const byLink = pickCompatible(selosByLink.get(unit.id));
    if (byLink) return { rec: byLink, method: 'Vínculo direto' };

    // 3. Fallback por Selo/UH apenas quando pelo menos um lado não possui CPF
    const uSelo = normSeloKey(unit.cabecalho.selo || unit.cabecalho.quadra);
    const uUh = normUhKey(unit.cabecalho.unidadeHabitacional);
    if (uSelo && uUh) {
      const candidates = selosByKey.get(`${uSelo}|${uUh}`);
      if (candidates) {
        for (let i = 0; i < candidates.length; i++) {
          const cand = candidates[i];
          if (matchedSelosIds.has(cand.id)) continue;
          const rCpf =
            cand.cpfLimpo && cand.cpfLimpo.length === 11 ? cand.cpfLimpo : '';
          if (cpfUnit && rCpf && rCpf !== cpfUnit) continue;
          if (!cpfUnit || !rCpf) {
            return { rec: cand, method: `Selo ${uSelo} · UH ${uUh}` };
          }
        }
      }
    }

    // 4. Nome do proprietário / beneficiário (somente fallback sem conflito de CPF)
    const uNome = normText(cleanBeneficiarioName(unit.cabecalho.proprietario));
    if (uNome.length >= 6) {
      for (let i = 0; i < selosMeta.length; i++) {
        const m = selosMeta[i];
        if (matchedSelosIds.has(m.rec.id)) continue;
        if (cpfUnit && m.cpf && m.cpf !== cpfUnit) continue;
        if (!cpfUnit || !m.cpf) {
          if (
            m.nomeNorm.length >= 6 &&
            (m.nomeNorm === uNome ||
              m.nomeNorm.includes(uNome) ||
              uNome.includes(m.nomeNorm))
          ) {
            return { rec: m.rec, method: 'Nome do proprietário' };
          }
        }
      }
    }

    return null;
  };

  // Passo 1: PDFs (Morar Bem) cruzados com Excel individual (osExcelSnapshot) e Excel Consolidado (Selos)
  for (const unit of db.morarBemUnits) {
    const match = findExcelMatch(unit);
    if (match) matchedSelosIds.add(match.rec.id);

    const excelRec = match?.rec;
    const osXls = unit.osExcelSnapshot;
    const hasPdf = Boolean(unit.nomeArquivoPdf) || unit.itens.length > 0;
    const hasExcel = Boolean(excelRec || osXls);
    const valorPdf = hasPdf ? Number(unit.valorOriginal.toFixed(2)) : 0;
    // Prioriza total reportado quando a leitura linha-a-linha do Excel estiver parcial (> R$ 50 de diferença)
    let leituraParcialExcel = false;
    let valorExcel = 0;
    if (osXls) {
      if (
        osXls.totalReportado > 0 &&
        Math.abs(osXls.totalCalculado - osXls.totalReportado) > 50
      ) {
        valorExcel = Number(osXls.totalReportado.toFixed(2));
        leituraParcialExcel = true;
      } else {
        valorExcel = Number(
          (osXls.totalCalculado > 0
            ? osXls.totalCalculado
            : osXls.totalReportado
          ).toFixed(2)
        );
      }
    } else if (excelRec) {
      valorExcel = Number(excelRec.valorOrcado.toFixed(2));
    }
    const valorMedido = excelRec ? Number(excelRec.valorMedido.toFixed(2)) : 0;
    const diff = hasPdf && hasExcel ? Number((valorPdf - valorExcel).toFixed(2)) : 0;

    let status: ReconciliationStatus = 'so_pdf';
    if (hasPdf && hasExcel) {
      // Zero tolerance: every cent difference is a documentary divergence.
      status = diff === 0 ? 'bateu' : 'divergencia';
    } else if (!hasPdf && hasExcel) {
      status = 'so_excel';
    }

    const wcSurvey = findWcIndexed(unit, excelRec);
    const seloUnit =
      unit.cabecalho.selo ||
      (unit.cabecalho.cpfLimpo ? cpfToSeloMap.get(unit.cabecalho.cpfLimpo) : '') ||
      unit.cabecalho.quadra;
    const sinapiDoSelo = obterBancoSinapiPorSelo(
      db.sinapiPorSelo,
      db.sinapiBanco,
      seloUnit
    );
    const wcEst = estimarImpactoWc(unit, wcSurvey, sinapiDoSelo);
    const audit = auditarServicosUnidade(unit, sinapiDoSelo);
    const analiseLaudo = hasPdf ? analisarExecucaoLaudo(unit) : null;

    const ambientes =
      unit.ambientes;
    const wireRes = calcularFiosPorCroqui(ambientes, wf);
    const fiosNoLaudo = Number(calcularFiosNoLaudo(unit).toFixed(2));
    const ajusteFiosLiquido = Number(
      (!hasPdf && unit.ambientes.length > 0 ? Math.max(0, wireRes.custoCalibrado - fiosNoLaudo) : 0).toFixed(2)
    );

    // Adições e Supressões lançadas manualmente para este selo
    const ativos = (unit.complementos || []).filter((c) => c.incluir);
    const adicoesAtivas = ativos.filter((c) => c.tipo !== 'supressao');
    const supressoesAtivas = ativos.filter((c) => c.tipo === 'supressao');
    const valorAdicoes = Number(
      adicoesAtivas.reduce((a, c) => a + Math.abs(c.valorTotal || 0), 0).toFixed(2)
    );
    const valorSupressoes = Number(
      supressoesAtivas.reduce((a, c) => a + Math.abs(c.valorTotal || 0), 0).toFixed(2)
    );
    const saldoAdequacao = Number((valorAdicoes - valorSupressoes).toFixed(2));
    const itensAdicionadosResumo = adicoesAtivas.map((c) =>
      (c.descricao || 'Serviço').slice(0, 32)
    );
    const itensSuprimidosResumo = supressoesAtivas.map((c) =>
      (c.descricao || 'Serviço').slice(0, 32)
    );

    const hasWcAdjustments = adicoesAtivas.some(c => /WC|BANHEIRO|SANIT|CERAM/i.test(`${c.ambiente} ${c.descricao}`));
    const hasWireAdjustments = ativos.some(c => /FIO|CABO|EL[EÉ]TR/i.test(`${c.ambiente} ${c.descricao}`));
    const acrescimoWcTotal = Number(
      (hasWcAdjustments || (hasPdf && !wcSurvey) ? 0 : Math.max(wcEst.acrescimoWc, audit.custoCeramicaWcEstimado)).toFixed(2)
    );
    const valorBase = hasPdf
      ? analiseLaudo?.leituraCompleta ? analiseLaudo.somaCorrigida : valorPdf
      : valorExcel > 0
        ? valorExcel
        : audit.calculoExcel && audit.calculoExcel.somaRealItens > 0
          ? audit.calculoExcel.somaRealItens
          : 0;
    const valorEstimadoPosAnalise = Number(
      Math.max(
        0,
        valorBase + acrescimoWcTotal + (hasWireAdjustments ? 0 : ajusteFiosLiquido) + saldoAdequacao
      ).toFixed(2)
    );
    // Custo Real Auditado: base + erros/serviços faltantes (reserva técnica) - recusas
    const baseAuditada = (hasPdf && hasExcel && status === 'divergencia')
      ? Math.max(valorPdf, valorExcel)
      : valorBase;
    const obsUpper = String(unit.cabecalho.observacoes || '').toUpperCase();
    const temRecusaObs = /\b(RECUS|NÃO AUTORIZ|NAO AUTORIZ|NÃO ACEIT|NAO ACEIT|DISPENS)\b/.test(obsUpper);
    let reservaFaltantes = 0;
    const wcFaltante = audit.omissaoCeramicaWc || /\bAUSENTE|OMISS|NÃO POSSUI WC|NAO POSSUI WC\b/i.test(audit.notasWc || '');
    if (wcFaltante && !temRecusaObs && acrescimoWcTotal <= 0) reservaFaltantes += reserves.custoWcFaltante;
    const eletricaFaltante = !!audit.eletrica?.temProblema && !temRecusaObs && ajusteFiosLiquido <= 0;
    if (eletricaFaltante) reservaFaltantes += reserves.custoEletricaFaltante;
    const categoriasComValor = new Set((audit.categorias || []).map((c: any) => c.category));
    const outrosFaltantes = ['forro_pvc','cobertura','reboco_parede','pintura','piso_ceramico'].filter((cat) => !categoriasComValor.has(cat));
    if (outrosFaltantes.length > 0 && !temRecusaObs) reservaFaltantes += reserves.custoOutrosFaltantes;
    const valorAuditadoReal = Number(Math.max(0, baseAuditada + acrescimoWcTotal + (hasWireAdjustments ? 0 : ajusteFiosLiquido) + reservaFaltantes + saldoAdequacao).toFixed(2));
    const estouroProjetado = Number(Math.max(0, valorAuditadoReal - teto).toFixed(2));
    const saldoTeto = Number((teto - valorAuditadoReal).toFixed(2));
    const acimaDoTeto = valorAuditadoReal > teto;
    const variacaoPct =
      valorBase > 0
        ? Number(
            (((valorEstimadoPosAnalise - valorBase) / valorBase) * 100).toFixed(1)
          )
        : 0;

    const valorPago = Number(
      (
        typeof unit.valorPago === 'number'
          ? unit.valorPago
          : typeof excelRec?.valorPago === 'number'
            ? excelRec.valorPago
            : 0
      ).toFixed(2)
    );
    const saldoAPagar = Number(
      Math.max(0, valorEstimadoPosAnalise - valorPago).toFixed(2)
    );

    const matchMethodLabel = osXls
      ? match
        ? `${match.method} + OS Excel`
        : 'CPF / OS Excel'
      : match?.method || 'Apenas no PDF';

    const proprietarioLimpo =
      cleanBeneficiarioName(unit.cabecalho.proprietario) ||
      cleanBeneficiarioName(excelRec?.beneficiario) ||
      '—';

    // PDF is primary; Excel fills only a missing identification.
    const poligonalRaw =
      (unit.cabecalho.poligonal && unit.cabecalho.poligonal !== '—'
        ? unit.cabecalho.poligonal
        : '') ||
      (excelRec?.poligonal && excelRec.poligonal !== '—' ? excelRec.poligonal : '') ||
      excelRec?.nucleo ||
      '—';
    const poligonal = normalizarPoligonal(poligonalRaw);

    const sugestaoAdequacao = analiseLaudo
      ? [
          ...analiseLaudo.alertas,
          ...(analiseLaudo.correcoes.length ? [`${analiseLaudo.correcoes.length} correção(ões) de cálculo identificada(s)`] : []),
          ...analiseLaudo.recomendacoes.filter(r => r.status !== 'previsto').map(r => `${r.grupo}: ${r.status === 'preservar' ? 'preservar' : 'verificar observações'}`),
          ...(audit.eletrica.temProblema ? ['Elétrica: conferir necessidades e quantitativos'] : []),
          ...(audit.omissaoCeramicaWc ? ['Cerâmica WC: ajuste necessário, quantificação pendente'] : []),
          ...(acimaDoTeto ? ['Estouro do teto; preservar serviços necessários'] : []),
        ].join(' · ') || 'Executar serviços conforme o laudo'
      : buildSugestaoAdequacao({
      omissaoCeramicaWc: audit.omissaoCeramicaWc,
      acrescimoWc: acrescimoWcTotal,
      temProblemaEletrica: audit.eletrica.temProblema,
      ajusteFios: ajusteFiosLiquido,
      acimaDoTeto,
      saldoTeto,
      adicoesCount: adicoesAtivas.length,
      supressoesCount: supressoesAtivas.length,
    });

    rows.push({
      id: `rec-pdf-${unit.id}`,
      chave: `${unit.cabecalho.selo}-${unit.cabecalho.unidadeHabitacional}`,
      selo: unit.cabecalho.selo || unit.cabecalho.quadra || '—',
      uh: unit.cabecalho.unidadeHabitacional || '—',
      proprietario: proprietarioLimpo,
      cpf: unit.cabecalho.cpf || '—',
      cpfLimpo: unit.cabecalho.cpfLimpo || '',
      municipio: normalizarMunicipio(unit.cabecalho.cidade || excelRec?.municipio || ''),
      nucleo: poligonal,
      poligonal,
      status,
      matchMethod: matchMethodLabel,
      hasPdf,
      hasExcel,
      leituraParcialExcel,
      valorPdfOriginal: valorPdf,
      valorExcelOrcado: valorExcel,
      valorExcelMedido: valorMedido,
      diferencaPdfExcel: diff,
      valorPago,
      saldoAPagar,
      valorAdicoes,
      valorSupressoes,
      saldoAdequacao,
      itensAdicionadosResumo,
      itensSuprimidosResumo,
      sugestaoAdequacao,
      wcStatusLabel: audit.omissaoCeramicaWc
        ? 'Cerâm. WC Omitida'
        : wcEst.statusLabel,
      valorWcNoLaudo: wcEst.valorWcNoLaudo,
      acrescimoWcEstimado: acrescimoWcTotal,
      fiosNoLaudo,
      custoFiosCalibrado: wireRes.custoCalibrado,
      ajusteFiosLiquido,
      valorBase,
      valorEstimadoPosAnalise,
      valorAuditadoReal,
      estouroProjetado,
      reservaFaltantes,
      tetoPrograma: teto,
      saldoTeto,
      acimaDoTeto,
      riscoEstouro: classificarRiscoEstouro(valorAuditadoReal, teto),
      variacaoOriginalPct: variacaoPct,
      morarBemUnit: unit,
      selosRecord: excelRec,
      wcSurvey,
      detalhesWc: audit.omissaoCeramicaWc
        ? [
            `Omissão crítica: Cerâmica no WC não identificada (est. R$ ${audit.custoCeramicaWcEstimado.toFixed(2)})`,
            ...wcEst.detalhes,
          ]
        : wcEst.detalhes,
      ceramicaWc: cruzarCeramicaWc(unit, wcSurvey),
      audit,
    });
  }

  // Passo 2: Linhas do Excel (Selos) sem PDF correspondente
  for (let i = 0; i < selosMeta.length; i++) {
    const meta = selosMeta[i];
    const r = meta.rec;
    if (matchedSelosIds.has(r.id)) continue;
    const wcSurvey = findWcIndexed(undefined, r);
    const cpfExcel = meta.cpf;
    const seloExcel =
      (cpfExcel ? cpfToSeloMap.get(cpfExcel) : '') || meta.selo || r.quadra;
    const sinapiDoSelo = obterBancoSinapiPorSelo(
      db.sinapiPorSelo,
      db.sinapiBanco,
      seloExcel
    );
    const wcEst = estimarImpactoWc(undefined, wcSurvey, sinapiDoSelo);
    const audit = auditarServicosUnidade(undefined, sinapiDoSelo);

    const valorBase = Number(r.valorOrcado.toFixed(2));
    const valorEstimadoPosAnalise = Number(
      (valorBase + wcEst.acrescimoWc).toFixed(2)
    );
    const reservaFaltantes = 0; // sem PDF: sem evidência de faltantes além do WC estimado
    const valorAuditadoReal = Number(Math.max(0, valorBase + wcEst.acrescimoWc + reservaFaltantes).toFixed(2));
    const estouroProjetado = Number(Math.max(0, valorAuditadoReal - teto).toFixed(2));
    const saldoTeto = Number((teto - valorAuditadoReal).toFixed(2));
    const acimaDoTeto = valorAuditadoReal > teto;
    const variacaoPct =
      valorBase > 0
        ? Number(
            (((valorEstimadoPosAnalise - valorBase) / valorBase) * 100).toFixed(1)
          )
        : 0;
    const valorPago = Number((r.valorPago || 0).toFixed(2));
    const saldoAPagar = Number(
      Math.max(0, valorEstimadoPosAnalise - valorPago).toFixed(2)
    );
    const poligonal = normalizarPoligonal(r.poligonal || r.nucleo || '—');
    const sugestaoAdequacao = buildSugestaoAdequacao({
      omissaoCeramicaWc: false,
      acrescimoWc: wcEst.acrescimoWc,
      temProblemaEletrica: false,
      ajusteFios: 0,
      acimaDoTeto,
      saldoTeto,
      adicoesCount: 0,
      supressoesCount: 0,
    });

    rows.push({
      id: `rec-xls-${r.id}`,
      chave: r.quadraUh || `${meta.selo}-${meta.uh}`,
      selo: meta.selo || r.quadra || '—',
      uh: meta.uh || r.uh || '—',
      proprietario: cleanBeneficiarioName(r.beneficiario) || 'Não identificado',
      cpf: cpfExcel
        ? `${cpfExcel.slice(0, 3)}.${cpfExcel.slice(3, 6)}.${cpfExcel.slice(6, 9)}-${cpfExcel.slice(9)}`
        : '—',
      cpfLimpo: cpfExcel,
      municipio: normalizarMunicipio(r.municipio || ''),
      nucleo: poligonal,
      poligonal,
      status: 'so_excel',
      matchMethod: 'Apenas no Excel',
      hasPdf: false,
      hasExcel: true,
      leituraParcialExcel: false,
      valorPdfOriginal: 0,
      valorExcelOrcado: valorBase,
      valorExcelMedido: Number(r.valorMedido.toFixed(2)),
      diferencaPdfExcel: Number((-valorBase).toFixed(2)),
      valorPago,
      saldoAPagar,
      valorAdicoes: 0,
      valorSupressoes: 0,
      saldoAdequacao: 0,
      itensAdicionadosResumo: [],
      itensSuprimidosResumo: [],
      sugestaoAdequacao,
      wcStatusLabel: wcEst.statusLabel,
      valorWcNoLaudo: wcEst.valorWcNoLaudo,
      acrescimoWcEstimado: wcEst.acrescimoWc,
      fiosNoLaudo: 0,
      custoFiosCalibrado: 0,
      ajusteFiosLiquido: 0,
      valorBase,
      valorEstimadoPosAnalise,
      valorAuditadoReal,
      estouroProjetado,
      reservaFaltantes,
      tetoPrograma: teto,
      saldoTeto,
      acimaDoTeto,
      riscoEstouro: classificarRiscoEstouro(valorAuditadoReal, teto),
      variacaoOriginalPct: variacaoPct,
      selosRecord: r,
      wcSurvey,
      detalhesWc: wcEst.detalhes,
      ceramicaWc: cruzarCeramicaWc(undefined, wcSurvey),
      audit,
    });
  }

  const somaEstimadoPosAnalise = Number(
    rows.reduce((a, r) => a + r.valorEstimadoPosAnalise, 0).toFixed(2)
  );
  const somaValorAuditadoReal = Number(
    rows.reduce((a, r) => a + (r.valorAuditadoReal || 0), 0).toFixed(2)
  );
  const somaEstouroProjetado = Number(
    rows.reduce((a, r) => a + (r.estouroProjetado || 0), 0).toFixed(2)
  );
  const somaValorPago = Number(
    rows.reduce((a, r) => a + r.valorPago, 0).toFixed(2)
  );

  const summary: ReconciliationSummary = {
    totalLinhas: rows.length,
    bateuCount: rows.filter((r) => r.status === 'bateu').length,
    divergenciaCount: rows.filter((r) => r.status === 'divergencia').length,
    soPdfCount: rows.filter((r) => r.status === 'so_pdf').length,
    soExcelCount: rows.filter((r) => r.status === 'so_excel').length,
    acimaTetoCount: rows.filter((r) => r.acimaDoTeto).length,
    altoRiscoCount: rows.filter(
      (r) => r.riscoEstouro === 'alto' || r.riscoEstouro === 'estourado'
    ).length,
    comErroCalculoCount: rows.filter((r) => r.audit.temAlgumErroCalculo).length,
    comErroEletricaCount: rows.filter((r) => r.audit.eletrica.temProblema).length,
    omissaoCeramicaWcCount: rows.filter((r) => r.audit.omissaoCeramicaWc).length,
    pagosCount: rows.filter((r) => r.valorPago > 0).length,
    comAdequacaoCount: rows.filter(
      (r) => r.valorAdicoes > 0 || r.valorSupressoes > 0
    ).length,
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
    somaAdicoes: Number(
      rows.reduce((a, r) => a + r.valorAdicoes, 0).toFixed(2)
    ),
    somaSupressoes: Number(
      rows.reduce((a, r) => a + r.valorSupressoes, 0).toFixed(2)
    ),
    somaEstimadoPosAnalise,
    somaValorAuditadoReal,
    somaEstouroProjetado,
    somaValorPago,
    somaSaldoAPagar: Number(
      rows.reduce((a, r) => a + r.saldoAPagar, 0).toFixed(2)
    ),
    tetoTotalAplicavel: Number((rows.length * teto).toFixed(2)),
    saldoGlobalTeto: Number((rows.length * teto - somaValorAuditadoReal).toFixed(2)),
    comCeramicaWcCount: rows.filter((r) => r.ceramicaWc.ceramicaWcFinal).length,
    semCeramicaWcCount: rows.filter((r) => !r.ceramicaWc.ceramicaWcFinal).length,
    apenasOutrosWcCount: rows.filter((r) => r.ceramicaWc.apenasOutrosServicos)
      .length,
    divergenciaCeramicaCount: rows.filter((r) => r.ceramicaWc.divergenciaCeramica)
      .length,
  };

  const result = { rows, summary };
  reconCache = {
    units: db.morarBemUnits,
    selos: db.selosRecords,
    wc: db.wcSurveys,
    sinapi: db.sinapiBanco,
    sinapiPorSelo: db.sinapiPorSelo,
    wireFormula: db.wireFormula,
    teto,
    result,
  };
  return result;
}

export function exportarCruzamentoExcel(
  rows: ReconciliationRow[],
  summary: ReconciliationSummary,
  tetoPrograma: number
): Blob {
  const wb = XLSX.utils.book_new();

  const resumoAoa = [
    ['ANÁLISE SERVIÇOS OS E ADEQUAÇÃO FINANCEIRA (PDF × EXCEL · TETO R$ 16.200,00)'],
    [`Emitido em: ${new Date().toLocaleString('pt-BR')} · Teto unitário: R$ ${tetoPrograma.toFixed(2)}`],
    [],
    ['INDICADOR', 'QUANTIDADE / VALOR'],
    ['Total de Unidades / CPFs', summary.totalLinhas],
    ['Bateram (PDF ≈ Excel)', summary.bateuCount],
    ['Com Divergência (PDF ≠ Excel)', summary.divergenciaCount],
    ['Com Erro de Cálculo Interno (Qtd × Unit)', summary.comErroCalculoCount],
    ['Com Alerta/Erro na Parte Elétrica', summary.comErroEletricaCount],
    ['Omissão Crítica de Cerâmica no WC', summary.omissaoCeramicaWcCount],
    ['Acima do Teto Pós-Análise', summary.acimaTetoCount],
    ['Alto Risco / Estourado (>= 95% teto)', summary.altoRiscoCount],
    ['Selos com Valor Pago registrado', summary.pagosCount],
    ['Total Pago (R$)', summary.somaValorPago],
    ['Saldo a Pagar Estimado (R$)', summary.somaSaldoAPagar],
    ['Soma Original PDF (R$)', summary.somaPdfOriginal],
    ['Soma Orçado Excel (R$)', summary.somaExcelOrcado],
    ['Diferença Pares PDF - Excel (R$)', summary.somaDiferencaPdfExcel],
    ['Acréscimo Estimado WC (R$)', summary.somaAcrescimoWc],
    ['Ajuste Líquido Fiações (R$)', summary.somaAjusteFios],
    ['Total Estimado Pós-Análise (R$)', summary.somaEstimadoPosAnalise],
    ['Teto Global Aplicável (R$)', summary.tetoTotalAplicavel],
    ['Saldo Global do Teto (R$)', summary.saldoGlobalTeto],
  ];
  XLSX.utils.book_append_sheet(
    wb,
    XLSX.utils.aoa_to_sheet(resumoAoa),
    'Resumo_Auditoria'
  );

  const detAoa = [
    [
      'CPF',
      'SELO',
      'UH',
      'PROPRIETÁRIO / BENEFICIÁRIO',
      'MUNICÍPIO',
      'POLIGONAL',
      'VÍNCULO',
      'STATUS CRUZAMENTO',
      'ERRO CÁLCULO INTERNO',
      'PDF ORIGINAL (R$)',
      'EXCEL ORÇADO (R$)',
      'DIF. PDF - EXCEL (R$)',
      'SUGESTÃO DE ADEQUAÇÃO',
      'ADIÇÕES (R$)',
      'SUPRESSÕES (R$)',
      'SALDO ADEQUAÇÃO (R$)',
      'SERVIÇOS ADIC. / SUP.',
      'VALOR PAGO (R$)',
      'SALDO A PAGAR (R$)',
      'CERÂMICA WC (INFERIDA)',
      'CONFIANÇA LOCAL (%)',
      'OMISSÃO CERÂMICA WC',
      'ACRÉSC. WC (R$)',
      'AJUSTE FIOS (R$)',
      'ALERTA ELÉTRICA',
      'DETALHES ELÉTRICA',
      'TOTAL PÓS-ANÁLISE (R$)',
      'TETO PROGRAMA (R$)',
      'SALDO DO TETO (R$)',
      'RISCO DE ESTOURO',
    ],
    ...rows.map((r) => [
      r.cpf,
      r.selo,
      r.uh,
      r.proprietario,
      r.municipio,
      r.poligonal,
      r.matchMethod,
      r.status === 'bateu'
        ? 'BATEU'
        : r.status === 'divergencia'
          ? 'DIVERGÊNCIA'
          : r.status === 'so_pdf'
            ? 'SÓ PDF'
            : 'SÓ EXCEL',
      r.audit.temAlgumErroCalculo ? 'SIM' : 'NÃO',
      r.valorPdfOriginal,
      r.valorExcelOrcado,
      r.diferencaPdfExcel,
      r.sugestaoAdequacao,
      r.valorAdicoes,
      r.valorSupressoes,
      r.saldoAdequacao,
      [
        ...r.itensAdicionadosResumo.map((x) => `+ ${x}`),
        ...r.itensSuprimidosResumo.map((x) => `- ${x}`),
      ].join(' | ') || '—',
      r.valorPago,
      r.saldoAPagar,
      r.ceramicaWc.ceramicaWcFinal || r.audit.ceramicaWcInferida ? 'SIM' : 'NÃO',
      r.audit.ceramicaWcConfiancaPct || 0,
      r.audit.omissaoCeramicaWc ? 'OMITIDA' : 'OK',
      r.acrescimoWcEstimado,
      r.ajusteFiosLiquido,
      r.audit.eletrica.temProblema ? 'ALERTA' : 'OK',
      r.audit.eletrica.alertas.map((a) => a.titulo).join(' | ') || 'OK',
      r.valorEstimadoPosAnalise,
      r.tetoPrograma,
      r.saldoTeto,
      r.riscoEstouro.toUpperCase(),
    ]),
  ];
  XLSX.utils.book_append_sheet(
    wb,
    XLSX.utils.aoa_to_sheet(detAoa),
    'Auditoria_OS'
  );

  // Aba de compilação por categoria de serviço principal
  const catOrder = Object.keys(OS_SERVICE_META) as Array<keyof typeof OS_SERVICE_META>;
  const servHeader = [
    'CPF',
    'SELO',
    'UH',
    'BENEFICIÁRIO',
    ...catOrder.map((k) => `${OS_SERVICE_META[k].label} (R$)`),
  ];
  const servRows = rows
    .filter((r) => r.audit.categorias.length > 0)
    .map((r) => {
      const m = new Map(r.audit.categorias.map((c) => [c.category, c.totalValor]));
      return [
        r.cpf,
        r.selo,
        r.uh,
        r.proprietario,
        ...catOrder.map((k) => m.get(k) || 0),
      ];
    });
  XLSX.utils.book_append_sheet(
    wb,
    XLSX.utils.aoa_to_sheet([servHeader, ...servRows]),
    'Servicos_Principais'
  );

  const out = XLSX.write(wb, { bookType: 'xlsx', type: 'array' });
  const blob = new Blob([out], {
    type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
  });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = `Analise_Servicos_OS_Adequacao_${new Date().toISOString().slice(0, 10)}.xlsx`;
  document.body.appendChild(a);
  a.click();
  a.remove();
  URL.revokeObjectURL(url);
  return blob;
}

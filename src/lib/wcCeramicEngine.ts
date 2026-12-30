import * as XLSX from 'xlsx';
import type {
  MorarBemUnit,
  ServiceItem,
  WcExcelAnalysis,
  WcServiceSummaryItem,
  WcSurveyRecord,
} from '../types';
import { parseNomeArquivoLaudo } from './morarBemEngine';

export interface WcAnalysisResult {
  temCeramicaWc: boolean;
  areaCeramicaPisoM2: number;
  areaCeramicaParedeM2: number;
  valorCeramicaWc: number;
  outrosServicosTags: string[];
  itensCeramica: WcServiceSummaryItem[];
  itensOutrosWc: WcServiceSummaryItem[];
  valorTotalWc: number;
}

export type WcCeramicaFlag = 'sim' | 'nao' | 'sem_dados';

export interface WcCrossCheckResult {
  ceramicaWcFinal: boolean;
  ceramicaWcPdf: WcCeramicaFlag;
  ceramicaWcExcel: WcCeramicaFlag;
  ceramicaWcVistoria: boolean;
  divergenciaCeramica: boolean;
  fonteLabel: string;
  areaCeramicaPisoM2: number;
  areaCeramicaParedeM2: number;
  valorCeramicaWc: number;
  outrosServicosTags: string[];
  outrosServicosPdf: string[];
  outrosServicosExcel: string[];
  apenasOutrosServicos: boolean;
  temAlgumServicoWc: boolean;
  itensCeramica: WcServiceSummaryItem[];
  itensOutrosWc: WcServiceSummaryItem[];
  valorTotalWcPdf: number;
  valorTotalWcExcel: number;
  arquivoExcel?: string;
  situacaoResumo: string;
}

const CODIGOS_CERAMICA_PISO = new Set([
  '87246',
  '87247',
  '87248',
  '87249',
  '87250',
  '87251',
  '87252',
  '87253',
  '87254',
  '87255',
  '87256',
  '87257',
  '87258',
  '87259',
]);

const CODIGOS_CERAMICA_PAREDE = new Set([
  '87260',
  '87261',
  '87262',
  '87263',
  '87264',
  '87265',
  '87266',
  '87267',
  '87268',
  '87269',
  '87270',
]);

const CODIGOS_CERAMICA_AUX = new Set(['87271', '87272', '87273', '87274']);

const CODIGOS_WC_NAO_CERAMICA: Record<string, string> = {
  '86888': 'Bacia / Vaso',
  'COMP.12': 'Bacia / Vaso',
  '86889': 'Pia / Lavatório',
  '86943': 'Pia / Lavatório',
  '86906': 'Chuveiro',
  '86931': 'Acessórios WC',
  '100849': 'Assento sanit.',
  '89707': 'Ralo / Esgoto',
  '89714': 'Ralo / Esgoto',
  '89356': 'Água fria',
  '90447': 'Ralo / Esgoto',
  '94569': 'Ralo / Esgoto',
  '90844': 'Porta WC',
  '28.01.06U': 'Bacia / Vaso',
};

const wcNormCache = new Map<string, string>();
function norm(s: string): string {
  const raw = String(s || '');
  const cached = wcNormCache.get(raw);
  if (cached !== undefined) return cached;
  const res = raw
    .normalize('NFKD')
    .replace(/[\u0300-\u036f]/g, '')
    .toUpperCase()
    .replace(/\s+/g, ' ')
    .trim();
  if (wcNormCache.size > 4000) wcNormCache.clear();
  wcNormCache.set(raw, res);
  return res;
}

function ehRemocaoOuDemolicao(descNorm: string): boolean {
  return /\b(REMOCAO|DEMOLICAO|RETIRADA|LIMPEZA|DESMONTAGEM|ARRANCAMENTO)\b/.test(
    descNorm
  );
}

function classificarOutroServicoWc(
  cod: string,
  descNorm: string,
  catNorm: string
): string | null {
  const mapped = CODIGOS_WC_NAO_CERAMICA[cod];
  if (mapped) return mapped;

  const ctx = `${catNorm} ${descNorm}`;

  if (/\b(VASO\s+SANIT|BACIA\s+SANIT|CAIXA\s+ACOPLADA)\b/.test(ctx)) {
    return 'Bacia / Vaso';
  }
  if (/\b(CHUVEIRO|DUCHA)\b/.test(ctx)) {
    return 'Chuveiro';
  }
  if (/\b(LAVATORIO|PIA\s+(?:DE\s+)?BANHEIR|CUBA\s+(?:DE\s+)?BANHEIR|TORNEIRA.*LAVATOR)\b/.test(ctx)) {
    return 'Pia / Lavatório';
  }
  if (/\bASSENTO\s+SANIT\b/.test(ctx)) {
    return 'Assento sanit.';
  }
  if (/\b(RALO\s+SIFONAD|ESGOTO.*BANHEIR|RAMAL.*DESCARGA|SIFAO\b|ENGATE\s+FLEX)\b/.test(ctx)) {
    return 'Ralo / Esgoto';
  }
  if (/\b(KIT\s+ACESSOR|PAPELEIRA|SABONETEIRA|PORTA\s+TOALHA)\b/.test(ctx)) {
    return 'Acessórios WC';
  }
  if (/\b(BOX\s+DE\s+VIDRO|BOX\s+BLINDEX|BOX\s+ACRILIC|DIVISORIA.*BANHEIR)\b/.test(ctx)) {
    return 'Box / Vidro';
  }
  if (/\bPORTA.*(?:BANHEIR|BWC|WC)\b/.test(ctx)) {
    return 'Porta WC';
  }
  if (
    /\b(BANHEIR|BWC|\bWC\b)\b/.test(ctx) &&
    /\b(IMPERMEAB|MANTA|HIDRO|AGUA\s+FRIA|REGISTRO|TORNEIRA|VALVULA|DESCARGA)\b/.test(
      ctx
    )
  ) {
    return /\bIMPERMEAB/.test(ctx) ? 'Impermeab. WC' : 'Hidráulica WC';
  }

  return null;
}

function classificarTipoCeramica(
  cod: string,
  descNorm: string,
  catNorm: string
): 'ceramica_piso' | 'ceramica_parede' | 'ceramica_outro' | null {
  if (ehRemocaoOuDemolicao(descNorm)) return null;
  if (/\b(CONCRETO|CHAPISCO|EMBOCO|REBOCO|MASSA\s+CORRIDA|PINTURA|TEXTURA|FORRO|TELHA|TELHADO|TELHAMENTO)\b/.test(descNorm)) {
    if (!/\b(CERAM|AZULEJ|PORCELANAT)\b/.test(descNorm)) return null;
  }

  if (CODIGOS_CERAMICA_PAREDE.has(cod)) return 'ceramica_parede';
  if (CODIGOS_CERAMICA_PISO.has(cod)) return 'ceramica_piso';
  if (CODIGOS_CERAMICA_AUX.has(cod)) return 'ceramica_outro';

  const ctx = `${catNorm} ${descNorm}`;
  const temPalavraCeramica =
    /\b(REVESTIMENTO\s+CERAM|PISO\s+CERAM|CERAMICA|CERAMICO|AZULEJ|PORCELANAT|PLACAS?\s+TIPO\s+ESMALTAD|PLACA\s+ESMALTAD)\b/.test(
      ctx
    );

  if (!temPalavraCeramica) return null;

  if (/\b(PAREDE|AZULEJ|VERTICAL|FACHADA)\b/.test(descNorm)) {
    return 'ceramica_parede';
  }
  if (/\b(PISO|PAVIMENT|CHAO|ASSENTAMENTO\s+DE\s+PISO)\b/.test(descNorm)) {
    return 'ceramica_piso';
  }
  if (/\b(RODAPE|REJUNTE)\b/.test(descNorm)) {
    return 'ceramica_outro';
  }
  return 'ceramica_piso';
}

function ehIndicadorExplicitoWc(descNorm: string, catNorm: string): boolean {
  const ctx = `${catNorm} ${descNorm}`;
  return /\b(BWC|BANHEIR|WC|SANIT|LAVABO|MOLHAD|BOX)\b/.test(ctx);
}

/**
 * Analisa uma lista ordenada de serviços (vinda do PDF ou do Excel) para distinguir:
 * 1) Se há serviço de CERÂMICA no WC (piso/parede/azulejo/porcelanato)
 * 2) Quais OUTROS serviços de WC existem (ex.: troca de bacia, chuveiro, pia/lavatório, ralo)
 */
const wcAnalysisCachePdf = new WeakMap<object, { len: number; result: WcAnalysisResult }>();
const wcAnalysisCacheExcel = new WeakMap<object, { len: number; result: WcAnalysisResult }>();

export function analisarServicosWc(
  itens: Array<
    Pick<
      ServiceItem,
      'codigoSinapi' | 'categoria' | 'descricao' | 'unidade' | 'quantidade' | 'valorTotal'
    >
  >,
  origem: 'pdf' | 'excel'
): WcAnalysisResult {
  const cacheMap = origem === 'pdf' ? wcAnalysisCachePdf : wcAnalysisCacheExcel;
  const cached = cacheMap.get(itens);
  if (cached && cached.len === itens.length) {
    return cached.result;
  }
  const itensCeramica: WcServiceSummaryItem[] = [];
  const itensOutrosWc: WcServiceSummaryItem[] = [];
  const tagsSet = new Set<string>();

  let areaCeramicaPisoM2 = 0;
  let areaCeramicaParedeM2 = 0;
  let valorCeramicaWc = 0;
  let valorTotalWc = 0;

  // Pré-computa flags de contexto de WC por índice (para detectar blocos agrupados no laudo)
  const isWcContext = itens.map((it) => {
    const cod = String(it.codigoSinapi || '').trim().toUpperCase();
    const descN = norm(it.descricao);
    const catN = norm(it.categoria);
    return (
      ehIndicadorExplicitoWc(descN, catN) ||
      Boolean(classificarOutroServicoWc(cod, descN, catN))
    );
  });

  // Marca também se existe algum serviço explícito de WC em qualquer lugar da lista
  const temAlgumContextoWcNoLaudo = isWcContext.some(Boolean);

  for (let i = 0; i < itens.length; i++) {
    const it = itens[i];
    const cod = String(it.codigoSinapi || '').trim().toUpperCase();
    const descN = norm(it.descricao);
    const catN = norm(it.categoria);
    const undN = norm(it.unidade);
    const qtd = Number(it.quantidade) || 0;
    const total = Number(it.valorTotal) || 0;

    // 1) Serviço de WC não-cerâmico (bacia, chuveiro, pia, ralo, etc.)
    const tagOutro = classificarOutroServicoWc(cod, descN, catN);
    if (tagOutro) {
      tagsSet.add(tagOutro);
      itensOutrosWc.push({
        codigoSinapi: cod || '—',
        descricao: it.descricao,
        categoria: it.categoria,
        unidade: it.unidade,
        quantidade: qtd,
        valorTotal: total,
        tipo: 'outro_wc',
        tag: tagOutro,
        origem,
      });
      valorTotalWc += total;
      continue;
    }

    // 2) Serviço de Cerâmica — verifica se pertence ao WC
    const tipoCer = classificarTipoCeramica(cod, descN, catN);
    if (!tipoCer) continue;

    // Pula rodapé/rejunte isolado se for único, mas guarda como ceramica_outro se houver contexto WC
    const explicitoWc = ehIndicadorExplicitoWc(descN, catN);

    // Janela de vizinhança no laudo (itens logo antes/depois costumam ser do mesmo cômodo!)
    let vizinhoEhWc = false;
    for (let j = Math.max(0, i - 3); j <= Math.min(itens.length - 1, i + 3); j++) {
      if (j !== i && isWcContext[j]) {
        vizinhoEhWc = true;
        break;
      }
    }

    // Critérios de certeza de que a cerâmica pertence ao WC / área molhada:
    // - Explicitamente marcada como BWC/WC/Banheiro/Área molhada
    // - Parede cerâmica / azulejo (em reformas Morar Bem PE quase sempre é WC/Cozinha)
    // - Piso cerâmico próximo a um bloco de WC no laudo ou com área típica de banheiro (<= 6,5 m²)
    // - Ou em laudos sem marcação explícita de cômodo, quando há serviços de WC e código de cerâmica
    const ehAreaTipicaWc =
      tipoCer === 'ceramica_piso' &&
      (undN === 'M²' || undN === 'M2' || undN === 'M') &&
      qtd > 0 &&
      qtd <= 6.5;

    const pertenceAoWc =
      explicitoWc ||
      (tipoCer === 'ceramica_parede' && (vizinhoEhWc || temAlgumContextoWcNoLaudo || qtd <= 25)) ||
      (tipoCer === 'ceramica_piso' && (vizinhoEhWc || ehAreaTipicaWc)) ||
      (tipoCer === 'ceramica_outro' && (explicitoWc || vizinhoEhWc));

    if (!pertenceAoWc) continue;

    itensCeramica.push({
      codigoSinapi: cod || '—',
      descricao: it.descricao,
      categoria: it.categoria,
      unidade: it.unidade,
      quantidade: qtd,
      valorTotal: total,
      tipo: tipoCer,
      origem,
    });

    valorCeramicaWc += total;
    valorTotalWc += total;
    if (tipoCer === 'ceramica_piso' && qtd > 0) {
      areaCeramicaPisoM2 += qtd;
    } else if (tipoCer === 'ceramica_parede' && qtd > 0) {
      areaCeramicaParedeM2 += qtd;
    }
  }

  // Tem cerâmica no WC quando existe piso ou parede cerâmica (ignora apenas rejunte/rodapé isolado)
  const temCeramicaWc = itensCeramica.some(
    (c) => c.tipo === 'ceramica_piso' || c.tipo === 'ceramica_parede'
  );

  // Ordena tags de outros serviços colocando Bacia, Chuveiro e Pia primeiro
  const prioridade = [
    'Bacia / Vaso',
    'Chuveiro',
    'Pia / Lavatório',
    'Assento sanit.',
    'Acessórios WC',
    'Ralo / Esgoto',
    'Água fria',
    'Hidráulica WC',
    'Impermeab. WC',
    'Porta WC',
    'Box / Vidro',
  ];
  const outrosServicosTags = Array.from(tagsSet).sort((a, b) => {
    const ia = prioridade.indexOf(a);
    const ib = prioridade.indexOf(b);
    return (ia === -1 ? 99 : ia) - (ib === -1 ? 99 : ib);
  });

  const result: WcAnalysisResult = {
    temCeramicaWc,
    areaCeramicaPisoM2: Number(areaCeramicaPisoM2.toFixed(2)),
    areaCeramicaParedeM2: Number(areaCeramicaParedeM2.toFixed(2)),
    valorCeramicaWc: Number(valorCeramicaWc.toFixed(2)),
    outrosServicosTags,
    itensCeramica,
    itensOutrosWc,
    valorTotalWc: Number(valorTotalWc.toFixed(2)),
  };
  cacheMap.set(itens, { len: itens.length, result });
  return result;
}

function parseNumExcel(val: unknown): number {
  if (typeof val === 'number') return Number.isFinite(val) ? val : 0;
  if (val === null || val === undefined) return 0;
  let s = String(val)
    .replace(/R\$/gi, '')
    .replace(/\b(?:M²|M2|M³|M3|UN|UND|CJ|M)\b/gi, '')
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
 * Lê uma planilha Excel (.xlsx/.xls/.csv) de laudo individual e extrai
 * os serviços de CERÂMICA no WC e outros serviços (bacia, chuveiro, pia...).
 */
export async function analisarPlanilhaWcExcel(file: File): Promise<{
  analysis: WcExcelAnalysis;
  cpfLimpo: string;
  seloUh: string;
  proprietario: string;
}> {
  const buf = await file.arrayBuffer();
  const wb = XLSX.read(buf, { type: 'array', cellDates: false });

  const orderedSheets = [...wb.SheetNames].sort((a, b) => {
    const score = (n: string) => {
      const u = n.toUpperCase();
      if (u.includes('LAUDO_ORIGINAL') || u.includes('ORCAMENTO')) return 0;
      if (u.includes('COMPLEMENTO')) return 1;
      if (u.includes('RESUMO')) return 2;
      if (u.includes('BANCO') || u.includes('MEMORIA') || u.includes('CROQUI')) return 9;
      return 3;
    };
    return score(a) - score(b);
  });

  const extractedItems: Array<
    Pick<
      ServiceItem,
      'codigoSinapi' | 'categoria' | 'descricao' | 'unidade' | 'quantidade' | 'valorTotal'
    >
  > = [];
  let headerCpf = '';

  for (const sheetName of orderedSheets) {
    const upName = sheetName.toUpperCase();
    if (
      upName.includes('BANCO_PRECO') ||
      upName.includes('BANCO_SERVICO') ||
      upName.includes('MEMORIA')
    ) {
      continue;
    }

    const ws = wb.Sheets[sheetName];
    const rows = XLSX.utils.sheet_to_json<unknown[]>(ws, {
      header: 1,
      defval: '',
    });
    if (rows.length === 0) continue;

    // Detecta CPF eventualmente presente nas primeiras linhas
    if (!headerCpf) {
      for (let r = 0; r < Math.min(20, rows.length); r++) {
        const lineText = (rows[r] || []).map((c) => String(c || '')).join(' ');
        const cpfM = lineText.match(/\b(\d{3}\.?\d{3}\.?\d{3}-?\d{2})\b/);
        if (cpfM) {
          const d = cpfM[1].replace(/\D/g, '');
          if (d.length === 11) {
            headerCpf = d;
            break;
          }
        }
      }
    }

    let colCod = -1;
    let colCat = -1;
    let colDesc = -1;
    let colUnd = -1;
    let colQtd = -1;
    let colTot = -1;
    let startRow = 0;

    for (let r = 0; r < Math.min(35, rows.length); r++) {
      const normRow = (rows[r] || []).map((c) => norm(String(c || '')).toLowerCase());
      const fCod = normRow.findIndex(
        (c) =>
          c.includes('sinapi') ||
          c.includes('codigo') ||
          c === 'cod' ||
          c === 'cod.'
      );
      const fDesc = normRow.findIndex(
        (c) =>
          c.includes('descri') ||
          c.includes('discrimin') ||
          c.includes('servico') ||
          c.includes('item')
      );
      const fQtd = normRow.findIndex((c) => c.includes('qtd') || c.includes('quant'));
      if ((fCod >= 0 || fDesc >= 0) && fQtd >= 0) {
        colCod = fCod;
        colDesc = fDesc;
        colQtd = fQtd;
        colCat = normRow.findIndex(
          (c) => c.includes('categ') || c.includes('grupo') || c.includes('ambien')
        );
        colUnd = normRow.findIndex((c) => c === 'un' || c === 'und' || c.includes('unid'));
        colTot = normRow.findIndex((c) => c.includes('total'));
        startRow = r + 1;
        break;
      }
    }

    for (let r = startRow; r < rows.length; r++) {
      const row = rows[r] || [];
      if (row.every((c) => String(c || '').trim() === '')) continue;

      let cod = colCod >= 0 ? String(row[colCod] || '').trim() : '';
      let cat = colCat >= 0 ? String(row[colCat] || '').trim() : '';
      let desc = colDesc >= 0 ? String(row[colDesc] || '').trim() : '';
      let und = colUnd >= 0 ? String(row[colUnd] || '').trim() : '';
      let qtd = colQtd >= 0 ? parseNumExcel(row[colQtd]) : 0;
      let tot = colTot >= 0 ? parseNumExcel(row[colTot]) : 0;

      // Fallback para linhas sem cabeçalho claro (varre a linha inteira)
      if (!desc) {
        const texts = row.map((c) => String(c || '').trim()).filter(Boolean);
        const longest = texts.sort((a, b) => b.length - a.length)[0] || '';
        if (longest.length < 6) continue;
        desc = longest;
        const codMatch = texts.find((t) => /^(?:COMP\.\d+|C\d{4}|\d{2}\.\d{2}\.\d{2}U?|\d{5,6})$/i.test(t));
        if (codMatch) cod = codMatch;
        if (!qtd) {
          const numCandidate = row
            .map((c) => parseNumExcel(c))
            .find((n) => n > 0 && n < 5000);
          qtd = numCandidate || 0;
        }
      }

      if (!desc || desc.length < 4) continue;
      const dUp = norm(desc);
      // Ignora linhas de subtotal/total geral
      if (/^(SUBTOTAL|TOTAL\s+GERAL|VALOR\s+TOTAL|TOTAL\s+DO\s+LAUDO)\b/.test(dUp)) {
        continue;
      }

      extractedItems.push({
        codigoSinapi: cod,
        categoria: cat || sheetName,
        descricao: desc,
        unidade: und || 'UN',
        quantidade: qtd,
        valorTotal: tot,
      });
    }

    // Se já encontramos itens numa aba principal de laudo/orçamento, evita duplicar com abas de resumo
    if (
      extractedItems.length >= 5 &&
      (upName.includes('LAUDO_ORIGINAL') || upName.includes('ORCAMENTO'))
    ) {
      break;
    }
  }

  const res = analisarServicosWc(extractedItems, 'excel');
  const parsedFn = parseNomeArquivoLaudo(file.name);

  return {
    analysis: {
      arquivo: file.name,
      temCeramicaWc: res.temCeramicaWc,
      areaCeramicaPisoM2: res.areaCeramicaPisoM2,
      areaCeramicaParedeM2: res.areaCeramicaParedeM2,
      valorCeramicaWc: res.valorCeramicaWc,
      outrosServicosTags: res.outrosServicosTags,
      itensCeramica: res.itensCeramica,
      itensOutrosWc: res.itensOutrosWc,
      valorTotalWc: res.valorTotalWc,
      updatedAt: new Date().toISOString(),
    },
    cpfLimpo: parsedFn.cpfLimpo || headerCpf,
    seloUh: parsedFn.matchedPattern ? parsedFn.seloUh : '',
    proprietario: parsedFn.matchedPattern ? parsedFn.proprietario : '',
  };
}

/**
 * Cruza as informações de CERÂMICA no WC (e outros serviços WC como bacia, chuveiro e pia)
 * entre PDF (MorarBemUnit), Excel (wcAnaliseExcel) e Vistoria manual (WcSurveyRecord).
 */
export function cruzarCeramicaWc(
  unit?: MorarBemUnit,
  survey?: WcSurveyRecord
): WcCrossCheckResult {
  const activeComps = unit ? unit.complementos.filter((c) => c.incluir) : [];
  const hasPdfItems = Boolean(unit && (unit.itens.length > 0 || activeComps.length > 0));
  const pdfItens = unit
    ? activeComps.length > 0
      ? [...unit.itens, ...activeComps]
      : unit.itens
    : [];
  const pdfRes = hasPdfItems ? analisarServicosWc(pdfItens, 'pdf') : null;
  const xlsRes = unit?.wcAnaliseExcel || null;

  const ceramicaWcVistoria = Boolean(
    survey?.checklist?.revestimentoPiso || survey?.checklist?.revestimentoParede
  );

  const ceramicaWcPdf: WcCeramicaFlag = pdfRes
    ? pdfRes.temCeramicaWc
      ? 'sim'
      : 'nao'
    : 'sem_dados';
  const ceramicaWcExcel: WcCeramicaFlag = xlsRes
    ? xlsRes.temCeramicaWc
      ? 'sim'
      : 'nao'
    : 'sem_dados';

  const divergenciaCeramica =
    ceramicaWcPdf !== 'sem_dados' &&
    ceramicaWcExcel !== 'sem_dados' &&
    ceramicaWcPdf !== ceramicaWcExcel;

  const ceramicaWcFinal =
    ceramicaWcPdf === 'sim' ||
    ceramicaWcExcel === 'sim' ||
    ceramicaWcVistoria;

  const fontes: string[] = [];
  if (ceramicaWcPdf === 'sim') fontes.push('PDF');
  if (ceramicaWcExcel === 'sim') fontes.push('Excel');
  if (ceramicaWcVistoria) fontes.push('Vistoria');
  const fonteLabel =
    fontes.length > 0
      ? fontes.join(' + ')
      : ceramicaWcPdf === 'nao' && ceramicaWcExcel === 'nao'
        ? 'PDF + Excel'
        : ceramicaWcPdf === 'nao'
          ? 'PDF'
          : ceramicaWcExcel === 'nao'
            ? 'Excel'
            : 'Sem dados';

  const outrosSet = new Set<string>();
  pdfRes?.outrosServicosTags.forEach((t) => outrosSet.add(t));
  xlsRes?.outrosServicosTags.forEach((t) => outrosSet.add(t));
  if (survey) {
    if (survey.checklist.vasoAcoplado) outrosSet.add('Bacia / Vaso');
    if (survey.checklist.chuveiroEletrico) outrosSet.add('Chuveiro');
    if (survey.checklist.lavatorio) outrosSet.add('Pia / Lavatório');
    if (survey.checklist.assentoSanitario) outrosSet.add('Assento sanit.');
    if (survey.checklist.kitAcessorios) outrosSet.add('Acessórios WC');
    if (survey.checklist.raloSifonado || survey.checklist.esgoto100mm) {
      outrosSet.add('Ralo / Esgoto');
    }
    if (survey.checklist.pontoAguaFria) outrosSet.add('Água fria');
    if (survey.checklist.portaWc60) outrosSet.add('Porta WC');
  }
  const outrosServicosTags = Array.from(outrosSet);

  const areaCeramicaPisoM2 = Number(
    Math.max(
      pdfRes?.areaCeramicaPisoM2 || 0,
      xlsRes?.areaCeramicaPisoM2 || 0
    ).toFixed(2)
  );
  const areaCeramicaParedeM2 = Number(
    Math.max(
      pdfRes?.areaCeramicaParedeM2 || 0,
      xlsRes?.areaCeramicaParedeM2 || 0
    ).toFixed(2)
  );
  const valorCeramicaWc = Number(
    Math.max(pdfRes?.valorCeramicaWc || 0, xlsRes?.valorCeramicaWc || 0).toFixed(2)
  );

  const itensCeramica: WcServiceSummaryItem[] = [
    ...(pdfRes?.itensCeramica || []),
    ...(xlsRes?.itensCeramica || []),
  ];
  const itensOutrosWc: WcServiceSummaryItem[] = [
    ...(pdfRes?.itensOutrosWc || []),
    ...(xlsRes?.itensOutrosWc || []),
  ];

  const apenasOutrosServicos = !ceramicaWcFinal && outrosServicosTags.length > 0;
  const temAlgumServicoWc = ceramicaWcFinal || outrosServicosTags.length > 0;

  let situacaoResumo = 'Sem serviços de WC identificados';
  if (divergenciaCeramica) {
    situacaoResumo = `Divergência: PDF ${ceramicaWcPdf === 'sim' ? 'com cerâmica' : 'sem cerâmica'} × Excel ${ceramicaWcExcel === 'sim' ? 'com cerâmica' : 'sem cerâmica'}`;
  } else if (ceramicaWcFinal) {
    situacaoResumo = `Com cerâmica no WC (${fonteLabel})`;
  } else if (apenasOutrosServicos) {
    situacaoResumo = `Sem cerâmica — apenas ${outrosServicosTags.slice(0, 3).join(', ')}`;
  }

  return {
    ceramicaWcFinal,
    ceramicaWcPdf,
    ceramicaWcExcel,
    ceramicaWcVistoria,
    divergenciaCeramica,
    fonteLabel,
    areaCeramicaPisoM2,
    areaCeramicaParedeM2,
    valorCeramicaWc,
    outrosServicosTags,
    outrosServicosPdf: pdfRes?.outrosServicosTags || [],
    outrosServicosExcel: xlsRes?.outrosServicosTags || [],
    apenasOutrosServicos,
    temAlgumServicoWc,
    itensCeramica,
    itensOutrosWc,
    valorTotalWcPdf: pdfRes?.valorTotalWc || 0,
    valorTotalWcExcel: xlsRes?.valorTotalWc || 0,
    arquivoExcel: xlsRes?.arquivo,
    situacaoResumo,
  };
}

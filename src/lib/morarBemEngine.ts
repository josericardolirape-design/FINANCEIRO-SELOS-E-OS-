import * as XLSX from 'xlsx';
import jsPDF from 'jspdf';
import autoTable from 'jspdf-autotable';
import * as pdfjsLib from 'pdfjs-dist';
import pdfWorkerUrl from 'pdfjs-dist/build/pdf.worker.min.mjs?url';
import type {
  ComplementItem,
  MorarBemUnit,
  RoomEnvironment,
  ServiceItem,
  SinapiPriceEntry,
  WcDiagnosticStatus,
} from '../types';
import {
  TETO_ORCAMENTO_MORAR_BEM,
  criarAmbientesPadraoUh,
  normalizarChaveSelo,
  obterBancoSinapiPorSelo,
} from './sinapiDictionary';
import { uid } from './db';
import { localizarQuadroPrincipal } from './laudoAnalysis';

pdfjsLib.GlobalWorkerOptions.workerSrc = pdfWorkerUrl;

function converterParaFloat(val: unknown): number {
  if (typeof val === 'number') return Number.isFinite(val) ? val : 0;
  if (!val) return 0;
  let s = String(val)
    .replace(/\u00a0/g, ' ')
    .replace(/[\r\n]+/g, ' ')
    .replace(/R\$/g, '')
    .replace(/\s/g, '')
    .trim();
  if (!s || s === '-' || s === '--') return 0;
  if (s.includes('/') || (s.includes('-') && !s.startsWith('-'))) return 0;
  if (s.includes(',') && s.includes('.')) {
    s = s.replace(/\./g, '').replace(',', '.');
  } else if (s.includes(',')) {
    s = s.replace(',', '.');
  }
  const n = Number.parseFloat(s);
  return Number.isFinite(n) ? n : 0;
}

export function normalizarCpf(raw: string): string {
  const d = String(raw || '').replace(/\D/g, '');
  return d.length === 11 ? d : '';
}

export function formatarCpf(raw: string): string {
  const d = String(raw || '').replace(/\D/g, '');
  if (d.length === 11) {
    return `${d.slice(0, 3)}.${d.slice(3, 6)}.${d.slice(6, 9)}-${d.slice(9)}`;
  }
  return String(raw || '').trim() || 'Não informado';
}

export interface ParsedLaudoFilename {
  selo: string; // ex: "A" (de QA)
  quadra: string; // ex: "A" (de QA)
  unidadeHabitacional: string; // ex: "1" (de U01)
  seloUh: string; // ex: "A01" (de QA + U01)
  tipoLaudo: string; // ex: "LE"
  cpfLimpo: string; // ex: "07944015464"
  cpfFormatado: string; // ex: "079.440.154-64"
  proprietario: string; // ex: "Maria da Conceicao da Silva Oliveira"
  matchedPattern: boolean;
}

function stripLeadingZerosNumber(digits: string): string {
  const cleaned = String(digits || '').replace(/\D/g, '');
  if (!cleaned) return '';
  return cleaned.replace(/^0+/, '') || '0';
}

export function limparNomeTitular(raw?: string | null): string {
  return String(raw || '')
    .trim()
    .replace(/(?:\.(?:xlsx|xls|xlsm|csv|pdf))+(?:\s*\(\d+\))?$/i, '')
    .replace(/[_-]+/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

/**
 * Formata o código exibido de Selo / UH sem zeros à esquerda no número: A1, B2, G1, A22, A202...
 * Ex.: ("QA", "U01") -> "A1", ("A", "01") -> "A1", ("A", "00") -> "A0", ou a partir de nomeArquivoPdf.
 */
export function formatarSeloUhCodigo(
  seloRaw: string,
  uhRaw?: string,
  nomeArquivoPdf?: string
): string {
  if (nomeArquivoPdf) {
    const parsed = parseNomeArquivoLaudo(nomeArquivoPdf);
    if (parsed.matchedPattern && parsed.seloUh) {
      return parsed.seloUh;
    }
  }

  const seloLimpo = String(seloRaw || '')
    .trim()
    .toUpperCase()
    .replace(/^(?:QUADRA|QD|SELO|RH)\s*/i, '')
    .trim();

  // Caso já venha no formato "QA - UH 01", "QD A - RH 1", "A · UH 6" ou "QA_U01"
  const comboMatch = seloLimpo.match(
    /^Q?([A-Z0-9]+?)\s*(?:[-_/·]|\s+(?:UH|RH)\s+)\s*(?:UH|RH|U)?\s*(\d+)$/i
  );
  if (comboMatch && !uhRaw) {
    const letra = comboMatch[1].replace(/^Q(?=[A-Z])/i, '') || comboMatch[1];
    const num = stripLeadingZerosNumber(comboMatch[2]);
    return `${letra}${num}`;
  }

  // Se seloRaw já for "A01", "G01", "A22" ou "A202" e não houver uhRaw separada
  const compactMatch = seloLimpo.match(/^Q?([A-Z]+)(\d+)$/i);
  if (compactMatch && (!uhRaw || uhRaw === '—' || uhRaw === '-')) {
    const num = stripLeadingZerosNumber(compactMatch[2]);
    return `${compactMatch[1].toUpperCase()}${num}`;
  }

  const letraSelo =
    seloLimpo
      .replace(/\b(?:UH|RH)\b/gi, '')
      .replace(/[^A-Z0-9]/g, '')
      .replace(/^Q(?=[A-Z0-9])/i, '') || seloLimpo;

  const uhDigits = String(uhRaw || '')
    .replace(/\b(?:UH|RH)\b/gi, '')
    .replace(/\D/g, '');
  if (letraSelo && uhDigits) {
    const numNorm = stripLeadingZerosNumber(uhDigits);
    const embeddedMatch = letraSelo.match(/^([A-Z]+)(\d+)$/);
    if (embeddedMatch && stripLeadingZerosNumber(embeddedMatch[2]) === numNorm) {
      return `${embeddedMatch[1]}${numNorm}`;
    }
    return `${letraSelo}${numNorm}`;
  }

  const uhTexto = String(uhRaw || '')
    .trim()
    .toUpperCase()
    .replace(/^(?:U(?:H)?|R(?:H)?)\s*/i, '');
  if (letraSelo && uhTexto && uhTexto !== '—' && uhTexto !== '-') {
    return `${letraSelo}${uhTexto}`;
  }

  return letraSelo || String(seloRaw || '').trim() || '—';
}

/**
 * Interpreta nomes padronizados de laudo no formato:
 * QA_U01_LE_07944015464_Maria_da_Conceicao_da_Silva_Oliveira(.pdf/.xlsx)
 * Aceita "_" (underscore) ou "-" (hífen) como separador.
 * - selo: letra após o prefixo Q antes do 1º separador ("QA" -> "A")
 * - unidadeHabitacional: número entre o 1º e o 2º separador sem zeros à esquerda ("U01" -> "1")
 * - seloUh: código combinado sem zeros à esquerda ("A1", "G1", "A22", "A202")
 * - cpf: 11 dígitos após o 3º separador
 * - proprietario: nome após o CPF, sem extensões nem separadores "_" ou "-"
 */
export function parseNomeArquivoLaudo(filename: string): ParsedLaudoFilename {
  const baseName = String(filename || '')
    .replace(/(?:\.(?:pdf|xlsx|xls|xlsm|csv))+(?:\s*\(\d+\))?$/i, '')
    .trim();

  const parts = baseName.split(/[_-]+/).filter(Boolean);

  if (parts.length >= 5) {
    const p0 = parts[0].toUpperCase();
    const p1 = parts[1].toUpperCase();
    const p2 = parts[2].toUpperCase();
    const cpfDigits = parts[3].replace(/\D/g, '');

    if (cpfDigits.length === 11) {
      const selo = p0.replace(/^Q(?=[A-Z0-9])/i, '').trim() || p0.charAt(0);
      const uhDigits = p1.replace(/\D/g, '');
      const unidadeHabitacional = uhDigits
        ? stripLeadingZerosNumber(uhDigits)
        : p1;
      const seloUh = uhDigits
        ? `${selo}${stripLeadingZerosNumber(uhDigits)}`
        : `${selo}${p1}`;
      const proprietario = limparNomeTitular(parts.slice(4).join(' '));

      return {
        selo,
        quadra: selo,
        unidadeHabitacional,
        seloUh,
        tipoLaudo: p2,
        cpfLimpo: cpfDigits,
        cpfFormatado: formatarCpf(cpfDigits),
        proprietario,
        matchedPattern: true,
      };
    }
  }

  return {
    selo: '',
    quadra: '',
    unidadeHabitacional: '',
    seloUh: '',
    tipoLaudo: '',
    cpfLimpo: '',
    cpfFormatado: '',
    proprietario: '',
    matchedPattern: false,
  };
}

const POLIGONAL_MINOR_WORDS = new Set(['da', 'de', 'do', 'das', 'dos', 'e', 'em']);

function titleCasePtBr(raw: string): string {
  return raw
    .split(/\s+/)
    .filter(Boolean)
    .map((word, idx) => {
      if (word === '/') return '/';
      if (word.includes('/')) {
        return word
          .split('/')
          .map((part) => (part.trim() ? titleCasePtBr(part.trim()) : ''))
          .filter(Boolean)
          .join(' / ');
      }
      const lower = word.toLowerCase();
      if (/^pol\.?$/i.test(word)) return 'Pol';
      if (/^\d+$/.test(word)) return String(Number.parseInt(word, 10));
      if (idx > 0 && POLIGONAL_MINOR_WORDS.has(lower)) return lower;
      return lower.charAt(0).toUpperCase() + lower.slice(1);
    })
    .join(' ');
}

/**
 * Converte formatos com número à frente (ex: "1 — Mustardinha", "02 - Dois Irmãos", "3. Rio Doce", "1 Mustardinha")
 * ou com zeros à esquerda ("MUSTARDINHA POL 01") para o padrão limpo "Mustardinha Pol 1".
 */
export function formatarPoligonal(raw: string | undefined | null): string {
  const cleaned = String(raw || '').replace(/\s+/g, ' ').trim();
  if (!cleaned || cleaned === '-' || cleaned === '—' || cleaned === '–') {
    return '—';
  }
  const normalizedSpaces = cleaned.replace(/\s*\/\s*/g, ' / ');
  // Caso "1 — Mustardinha", "01 - Mustardinha", "1. Mustardinha", "1 / Mustardinha", "1 Mustardinha"
  const m = normalizedSpaces.match(/^0*(\d{1,3})\s*(?:[—–\-.:/|]+\s*|\s+)(.+)$/);
  if (m) {
    const num = Number.parseInt(m[1], 10);
    const nomeRaw = m[2].replace(/^(?:0*\d{1,3}\s*[—–\-.:/|]+\s*)+/, '').trim();
    if (nomeRaw.length >= 2 && Number.isFinite(num)) {
      const existingPol = nomeRaw.match(/^(.+?)\s+pol\.?\s*0*(\d+)$/i);
      if (existingPol) {
        return `${titleCasePtBr(existingPol[1])} Pol ${Number.parseInt(existingPol[2], 10)}`;
      }
      return `${titleCasePtBr(nomeRaw)} Pol ${num}`;
    }
  }
  // Caso "MUSTARDINHA POL 01" ou "Mustardinha - Pol 1"
  const trailingPol = normalizedSpaces.match(/^(.+?)\s*(?:[—–\-.:|]+\s*)?pol\.?\s*0*(\d+)$/i);
  if (trailingPol && trailingPol[1].trim().length >= 2) {
    const num = Number.parseInt(trailingPol[2], 10);
    return `${titleCasePtBr(trailingPol[1].trim())} Pol ${num}`;
  }
  return titleCasePtBr(normalizedSpaces);
}

/**
 * Chave canônica para deduplicação (ignora acentos, caixa, pontuação e zeros à esquerda).
 */
export function chaveCanonicaPoligonal(raw: string | undefined | null): string {
  const fmt = formatarPoligonal(raw);
  if (!fmt || fmt === '—') return '';
  return fmt
    .normalize('NFKD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/\s*\/\s*/g, '/')
    .replace(/\s+/g, ' ')
    .trim();
}

export function normalizarPoligonal(raw: string): string {
  if (!raw) return '—';
  const formatted = formatarPoligonal(raw);
  if (!formatted || formatted === '—') return '—';
  const s = formatted.toUpperCase();
  if (['CABO GATO', 'PEIXINHOS', 'ABO GATO'].some((k) => s.includes(k))) {
    const polMatch = formatted.match(/\bPol\s+(\d+)\b/i);
    return polMatch ? `Cabo Gato / Peixinhos Pol ${polMatch[1]}` : 'Cabo Gato / Peixinhos';
  }
  return formatted.length >= 2 ? formatted : '—';
}

export function normalizarMunicipio(raw: string): string {
  if (!raw) return '—';
  let s = String(raw).replace(/\u2013|\u2014/g, '-').trim();
  if (!s || s === '-' || s === '—') return '—';
  s = s.replace(/^MUNIC[IÍ]PIO\s*[:\-]\s*/i, '').trim();
  s = s.toUpperCase().replace(/\s+/g, ' ').trim();
  if (!s || s === '-' || s === '—') return '—';
  return s;
}

const TERMOS_INVALIDOS_SERVICO = [
  'QUANTIDADE DE SERVIÇOS',
  'QUANTIDADE DE SERVICOS',
  'QTD DE SERVIÇOS',
  'TOTAL DE SERVIÇOS',
  'VALOR TOTAL ESTIMADO',
  'TOTAL GERAL',
  'TOTAL DO LAUDO',
  'TOTAL DA PLANILHA',
  'TOTAL DA O.S',
  'TOTAL DA OS',
  'SUBTOTAL',
  'VALOR GLOBAL',
  'TOTAL ORÇADO',
  'ENCARGOS SOCIAIS',
  'DISCRIMINAÇÃO DO SERVIÇO',
  'CRONOGRAMA',
];

function ehDescricaoInvalida(desc: string): boolean {
  const s = desc.trim().toUpperCase();
  if (s.length < 4) return true;
  if (TERMOS_INVALIDOS_SERVICO.some((t) => s.includes(t))) return true;
  if (s.startsWith('TOTAL ') || s.startsWith('SUBTOTAL') || s.startsWith('VALOR TOTAL')) {
    return true;
  }
  return false;
}

function normalizarDesc(desc: string): string {
  return desc
    .normalize('NFKD')
    .replace(/[\u0300-\u036f]/g, '')
    .toUpperCase()
    .replace(/^(?:ITEM\s*)?\d+(?:[.-]\d+)*[\s:.-]*/, '')
    .replace(/[^A-Z0-9]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

export function deduplicarServicos(itens: ServiceItem[]): ServiceItem[] {
  const result: ServiceItem[] = [];
  for (const novo of itens) {
    const dup = result.find((ex) => {
      const mesmoValor = Math.abs(ex.valorTotal - novo.valorTotal) <= 0.05;
      if (
        ex.codigoSinapi !== '-' &&
        novo.codigoSinapi !== '-' &&
        ex.codigoSinapi === novo.codigoSinapi &&
        mesmoValor
      ) {
        return true;
      }
      const d1 = normalizarDesc(ex.descricao);
      const d2 = normalizarDesc(novo.descricao);
      if (d1 && d2 && d1 === d2 && mesmoValor) return true;
      return false;
    });
    if (dup) {
      if (dup.codigoSinapi === '-' && novo.codigoSinapi !== '-') {
        dup.codigoSinapi = novo.codigoSinapi;
      }
      if (novo.descricao.length > dup.descricao.length) {
        dup.descricao = novo.descricao;
      }
    } else {
      result.push({ ...novo });
    }
  }
  return result;
}

export function gerarComplementosDentroDoTeto(
  itensOriginais: ServiceItem[],
  ambientes: RoomEnvironment[],
  valorOriginal: number,
  limite: number,
  sinapiBanco: Record<string, SinapiPriceEntry>,
  diagnosticoWc: WcDiagnosticStatus
): ComplementItem[] {
  // Compatibility name: necessary quantities are no longer reduced to fit the cap.
  const complementos: ComplementItem[] = [];
  const existing = new Set(itensOriginais.map(i => i.codigoSinapi));
  const add = (code: string, quantity: number, room: string, reason: string) => {
    if (quantity <= 0 || existing.has(code)) return;
    const price = sinapiBanco[code];
    if (!price || price.precoUnitario <= 0) return;
    complementos.push({id:uid('comp'),codigoSinapi:code,categoria:price.categoria,descricao:price.descricao,unidade:price.unidade,quantidade:quantity,valorUnitario:price.precoUnitario,valorTotal:Number((quantity*price.precoUnitario).toFixed(2)),ambiente:room,motivoAdicao:reason,incluir:true,tipo:'adicao'});
  };
  if (diagnosticoWc === 'ausente' || diagnosticoWc === 'existente_sem_reforma') {
    for (const code of ['86888','86889','86906']) add(code,1,'BANHEIRO / WC','Proposta de atendimento sanitário: conferir necessidade em campo');
  }
  for (const room of ambientes) {
    add('87247',room.areaM2,room.nome,'Proposta baseada na área cadastrada, sem corte pelo teto; conferir execução');
    add('87535',room.rebocoM2,room.nome,'Proposta baseada no reboco cadastrado, sem corte pelo teto; conferir execução');
  }
  return complementos;
}

interface PdfLine {
  y: number;
  text: string;
  items: Array<{ x: number; str: string }>;
}

interface PdfPageData {
  pageNum: number;
  lines: PdfLine[];
  text: string;
}

const REGEX_CODIGO_SERVICO =
  /\b(COMP\.\d+|C\d{4,5}|\d{2}\.\d{2}\.\d{2}[A-Z]?|\d{5,6})\b/i;

const REGEX_QTD_UNID =
  /(\d{1,3}(?:\.\d{3})*,\d{2}|\d+,\d{2})\s*(M²|M2|M³|M3|UN|UND|CJ|KG|VB|PT|PC|PÇ|MÊS|MES|M|L|H)(?=$|\s|[,;.)])/i;

const REGEX_LOGRADOURO =
  /^(?:RUA|TRAVESSA|TRV|TV\.?|AV\.?|AVENIDA|ALAMEDA|ESTRADA|BECO|LARGO|RODOVIA|VILA|CONJUNTO|LOT\.?|LOTEAMENTO)\b/i;

function pareceLogradouro(valor: string): boolean {
  const v = valor.trim().toUpperCase();
  if (!v || v.length < 3) return true;
  if (REGEX_LOGRADOURO.test(v)) return true;
  if (/^\d+$/.test(v)) return true;
  return false;
}

function normalizarUnidadeMedida(raw: string): string {
  const u = raw.trim().toUpperCase();
  if (u === 'M2') return 'M²';
  if (u === 'M3') return 'M³';
  if (u === 'UND') return 'UN';
  return u;
}

function limparDescricaoServico(raw: string, cod: string): string {
  let d = raw
    .replace(/\s+/g, ' ')
    .replace(/[-–]\s*C[ÓO]DIGO\s*:\s*[A-Z0-9.]+/gi, '')
    .replace(/C[ÓO]DIGO\s*:\s*[A-Z0-9.]+/gi, '')
    .trim();
  if (cod && cod !== '-') {
    const escaped = cod.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    d = d.replace(new RegExp(`\\b${escaped}\\b`, 'gi'), '').trim();
  }
  return d
    .replace(/^[-–:.,;\s]+/, '')
    .replace(/[-–:.,;\s]+$/, '')
    .replace(/\s+/g, ' ')
    .trim();
}

/**
 * Encontra dimensões L × C cuja multiplicação é igual (ou o mais próximo possível)
 * à área real extraída do laudo, mantendo proporção realista de cômodo.
 */
function calcularDimensoesParaArea(
  areaM2: number,
  ehBanheiro: boolean,
  perimetroLiquido?: number
): { largura: number; comprimento: number } {
  const target = Number(areaM2.toFixed(2));
  if (target <= 0) {
    return ehBanheiro
      ? { largura: 1.4, comprimento: 2.0 }
      : { largura: 2.5, comprimento: 3.0 };
  }

  // Se temos o perímetro real estimado (ex.: via impermeabilização/reboco),
  // inclui uma leve preferência por proporção próxima do perímetro real.
  const perimRef =
    perimetroLiquido && perimetroLiquido > 2.5
      ? perimetroLiquido + 0.7 // soma vão médio da porta (~0,70m)
      : 0;

  const minL = ehBanheiro ? 0.85 : 1.2;
  const idealRatio = ehBanheiro ? 1.65 : 1.35;
  const maxL = Math.max(minL, Math.sqrt(target));

  let bestL = Number(Math.sqrt(target / idealRatio).toFixed(2));
  let bestC = Number((target / bestL).toFixed(2));
  let bestScore = Number.POSITIVE_INFINITY;

  for (let lInt = Math.round(minL * 100); lInt <= Math.round(maxL * 100); lInt++) {
    const l = lInt / 100;
    const c = Number((target / l).toFixed(2));
    if (c < l) continue;
    const errArea = Math.abs(l * c - target);
    const ratio = c / l;
    let score = errArea * 2000 + Math.abs(ratio - idealRatio) * 1.2;
    if (perimRef > 0) {
      const p = 2 * (l + c);
      score += Math.abs(p - perimRef) * 0.4;
    }
    if (lInt % 5 === 0) score -= 0.05;
    if (score < bestScore) {
      bestScore = score;
      bestL = l;
      bestC = c;
    }
  }

  return {
    largura: Number(bestL.toFixed(2)),
    comprimento: Number(bestC.toFixed(2)),
  };
}

async function extrairPaginasPdf(file: File): Promise<PdfPageData[]> {
  const arrayBuffer = await file.arrayBuffer();
  const pdf = await pdfjsLib.getDocument({ data: arrayBuffer }).promise;
  const pages: PdfPageData[] = [];

  for (let p = 1; p <= pdf.numPages; p++) {
    const page = await pdf.getPage(p);
    const content = await page.getTextContent();
    const rowMap = new Map<number, Array<{ x: number; str: string }>>();

    for (const item of content.items) {
      if ('str' in item && item.str.trim()) {
        const y = Math.round(item.transform[5] / 4) * 4;
        if (!rowMap.has(y)) rowMap.set(y, []);
        rowMap.get(y)!.push({
          x: Math.round(item.transform[4]),
          str: item.str.trim(),
        });
      }
    }

    const sortedY = Array.from(rowMap.keys()).sort((a, b) => b - a);
    const lines: PdfLine[] = sortedY.map((y) => {
      const items = rowMap.get(y)!.sort((a, b) => a.x - b.x);
      return {
        y,
        items,
        text: items.map((i) => i.str).join(' '),
      };
    });

    pages.push({
      pageNum: p,
      lines,
      text: lines.map((l) => l.text).join('\n'),
    });
  }

  return pages;
}

export async function extrairTextoPdf(file: File): Promise<string> {
  const pages = await extrairPaginasPdf(file);
  return pages.map((p) => p.text).join('\n');
}

interface HeaderExtraido {
  poligonal: string;
  setor: string;
  quadra: string;
  unidadeHabitacional: string;
  proprietario: string;
  cpf: string;
  rg: string;
  telefone: string;
  endereco: string;
  cep: string;
  bairro: string;
  cidade: string;
}

function extrairHeaderPagina1(page: PdfPageData | undefined): HeaderExtraido {
  const out: HeaderExtraido = {
    poligonal: '',
    setor: '',
    quadra: '',
    unidadeHabitacional: '',
    proprietario: '',
    cpf: '',
    rg: '',
    telefone: '',
    endereco: '',
    cep: '',
    bairro: '',
    cidade: '',
  };
  if (!page) return out;

  const fullText = page.text.replace(/\s+/g, ' ');

  // 1) Declaração de Autorização de Serviços (sem ambiguidade entre colunas!)
  const declNomeCpf = fullText.match(
    /\bEU,\s*([^,]+?),\s*PORTADOR\s+DO\s+DOCUMENTO\s+CPF\s*([\d.\-\s]{11,16})/i
  );
  if (declNomeCpf) {
    out.proprietario = declNomeCpf[1].trim();
    out.cpf = declNomeCpf[2].replace(/\D/g, '');
  }

  const declEnd = fullText.match(
    /LOCALIZADO\s+NA\s*\(?[ÀA]\)?\s*(.+?),\s*BAIRRO\s+(.+?),\s*MUNIC[ÍI]PIO\s+DE\s+(.+?),\s*CEP\s*([\d.\-]{8,10})/i
  );
  if (declEnd) {
    out.endereco = declEnd[1].trim();
    out.bairro = declEnd[2].trim();
    out.cidade = declEnd[3].trim();
    out.cep = declEnd[4].trim();
  }

  // 2) Tabela do cabeçalho por coordenadas X (cabeçalho imediatamente acima da linha de valores)
  const findColValue = (
    headerLineIdx: number,
    headers: Array<{ key: keyof HeaderExtraido; match: RegExp }>
  ) => {
    const hLine = page.lines[headerLineIdx];
    // localizar primeira linha abaixo que não seja parte do próprio cabeçalho quebrado
    let valLineIdx = headerLineIdx + 1;
    while (valLineIdx < page.lines.length) {
      const candidate = page.lines[valLineIdx].text.toUpperCase();
      if (candidate === 'HABITACIONAL' || candidate === 'UNIDADE') {
        valLineIdx += 1;
        continue;
      }
      if (page.lines[valLineIdx].y < hLine.y - 36) return;
      break;
    }
    const vLine = page.lines[valLineIdx];
    if (!vLine) return;

    const cols: Array<{ key: keyof HeaderExtraido; xCenter: number }> = [];
    for (const h of headers) {
      const item = hLine.items.find((it) => h.match.test(it.str));
      if (item) {
        cols.push({ key: h.key, xCenter: item.x });
      }
    }
    if (cols.length === 0) return;
    cols.sort((a, b) => a.xCenter - b.xCenter);

    // Agrupar tokens da linha de valor pela coluna mais próxima à esquerda / centro
    const buckets = new Map<keyof HeaderExtraido, string[]>();
    cols.forEach((c) => buckets.set(c.key, []));

    for (const tok of vLine.items) {
      let bestKey = cols[0].key;
      let bestDist = Number.POSITIVE_INFINITY;
      for (let i = 0; i < cols.length; i++) {
        const leftBound = i === 0 ? -999 : (cols[i - 1].xCenter + cols[i].xCenter) / 2 - 20;
        const rightBound =
          i === cols.length - 1 ? 9999 : (cols[i].xCenter + cols[i + 1].xCenter) / 2 - 20;
        if (tok.x >= leftBound && tok.x < rightBound) {
          bestKey = cols[i].key;
          bestDist = 0;
          break;
        }
        const dist = Math.abs(tok.x - cols[i].xCenter);
        if (dist < bestDist) {
          bestDist = dist;
          bestKey = cols[i].key;
        }
      }
      buckets.get(bestKey)?.push(tok.str);
    }

    for (const [k, arr] of buckets.entries()) {
      const val = arr.join(' ').trim();
      if (!val || val === '—' || val === '--' || val === '-') continue;
      if (!out[k]) {
        out[k] = val;
      }
    }
  };

  for (let i = 0; i < page.lines.length; i++) {
    const up = page.lines[i].text.toUpperCase();
    if (up.includes('POLIGONAL') && up.includes('QUADRA')) {
      findColValue(i, [
        { key: 'poligonal', match: /POLIGONAL/i },
        { key: 'setor', match: /SETOR/i },
        { key: 'quadra', match: /QUADRA/i },
        { key: 'unidadeHabitacional', match: /HABITACIONAL|UNIDADE/i },
      ]);
    } else if (up.includes('PROPRIET') && up.includes('CPF')) {
      findColValue(i, [
        { key: 'proprietario', match: /PROPRIET/i },
        { key: 'cpf', match: /^CPF$/i },
        { key: 'rg', match: /^RG$/i },
        { key: 'telefone', match: /TELEFONE|TEL/i },
      ]);
    } else if (up.includes('ENDERE') && up.includes('MUNIC')) {
      findColValue(i, [
        { key: 'endereco', match: /ENDERE/i },
        { key: 'cep', match: /^CEP$/i },
        { key: 'bairro', match: /BAIRRO/i },
        { key: 'cidade', match: /MUNIC/i },
      ]);
    }
  }

  // Fallback regex simples apenas se ainda estiver vazio
  if (!out.cpf) {
    const m =
      fullText.match(/CPF[:\s]*([\d.\-]{11,14})/i) ||
      fullText.match(/\b(\d{3}\.\d{3}\.\d{3}-\d{2})\b/);
    if (m) out.cpf = m[1].replace(/\D/g, '');
  }
  if (!out.poligonal) {
    const m = fullText.match(/POLIGONAL[:\s]+([A-Za-zÀ-ú0-9 /\-—]{3,50})/i);
    if (m) out.poligonal = m[1].trim();
  }
  // Garantir que cidade nunca seja logradouro
  if (pareceLogradouro(out.cidade)) {
    out.cidade = '';
  }

  return out;
}

export function extrairItensDoQuadroResumido(
  pages: PdfPageData[],
  startIdx: number,
  sinapiDoSelo: Record<string, SinapiPriceEntry>
): ServiceItem[] {
  const itens: ServiceItem[] = [];
  const headerKeywords = /^(?:QUADRO RESUMIDO|TIPO\s+DESCRI|CÓD\.?\s*SINAPI|SINAPI\s+UNITÁRIO|QUANTIDADE DE SERVIÇOS|PÁGINA\s+\d+)/i;
  // Descriptions end with their own CÓDIGO marker, even when they cross a page.
  // Read this column separately so neighboring rows and reference codes do not leak in.
  const descriptionsByCode = new Map<string, string[]>();
  let descriptionBuffer = '';
  let finishedPrincipal = false;
  for (const page of pages.slice(startIdx)) {
    for (const line of page.lines) {
      if (/QUADRO RESUMIDO DE SERVI[ÇC]OS (?:EXTRAS|ADITIVOS)/i.test(line.text)) { finishedPrincipal = true; break; }
      if (headerKeywords.test(line.text.trim())) continue;
      const text = line.items.filter(item => item.x >= 160 && item.x < 345).map(item => item.str).join(' ').trim();
      if (!text || /^(?:DESCRI[ÇC][ÃA]O|VALOR|QUANTIDADE|UNIT[ÁA]RIO|TOTAL)$/i.test(text)) continue;
      descriptionBuffer = `${descriptionBuffer} ${text}`.trim();
      const end = descriptionBuffer.match(/C[ÓO]DIGO\s*:\s*([A-Z0-9.]+)/i);
      if (end) {
        const code = end[1].toUpperCase();
        const queue = descriptionsByCode.get(code) || [];
        queue.push(limparDescricaoServico(descriptionBuffer.slice(0, end.index), code));
        descriptionsByCode.set(code, queue);
        descriptionBuffer = descriptionBuffer.slice((end.index || 0) + end[0].length).trim();
      }
    }
    if (finishedPrincipal) break;
  }

  for (let p = startIdx; p < pages.length; p++) {
    const page = pages[p];
    // A page may contain the last principal services before the extras heading.
    const extrasIdx = page.lines.findIndex(l => /QUADRO RESUMIDO DE SERVI[ÇC]OS (?:EXTRAS|ADITIVOS)/i.test(l.text));
    const principalLines = extrasIdx >= 0 ? page.lines.slice(0, extrasIdx) : page.lines;
    const principalPage = { ...page, lines: principalLines };

    // Encontrar todas as linhas-âncora de serviço nesta página
    const anchors: Array<{
      lineIdx: number;
      y: number;
      codigo: string;
      quantidade: number;
      unidade: string;
      valorUnitario: number;
      valorTotal: number;
      categoria: string;
    }> = [];

    for (let i = 0; i < principalPage.lines.length; i++) {
      const line = principalPage.lines[i];
      if (headerKeywords.test(line.text.trim())) continue;
      if (/QUANTIDADE DE SERVI[ÇC]OS/i.test(line.text)) continue;

      // Procurar itens no lado direito (colunas CÓD. SINAPI, QTD, UNIT, TOTAL)
      const codItem = line.items.find(
        (it) => it.x >= 350 && it.x <= 420 && REGEX_CODIGO_SERVICO.test(it.str)
      );
      const qtdMatch = line.text.match(REGEX_QTD_UNID);
      if (!codItem || !qtdMatch) continue;

      const codMatch = codItem.str.match(REGEX_CODIGO_SERVICO);
      if (!codMatch) continue;
      const codigo = codMatch[1].toUpperCase();

      // Ignorar códigos que são apenas valores monetários/anos ou descrição solta sem colunas numéricas
      const rightNums = line.items
        .filter((it) => it.x >= 390)
        .map((it) => it.str)
        .join(' ');
      const moneyMatches = Array.from(
        rightNums.matchAll(/(?:R\$\s*)?(\d{1,3}(?:\.\d{3})*,\d{2}|\d+,\d{2})/g)
      ).map((m) => converterParaFloat(m[1]));

      if (moneyMatches.length < 2) continue;

      const valorTotal = moneyMatches[moneyMatches.length - 1];
      const valorUnitario = moneyMatches[moneyMatches.length - 2];
      const quantidade = converterParaFloat(qtdMatch[1]);
      const unidade = normalizarUnidadeMedida(qtdMatch[2]);

      if (valorTotal < 0.05 || valorTotal > 25000 || quantidade <= 0) continue;

      const catTokens = line.items
        .filter((it) => it.x < 160)
        .map((it) => it.str)
        .join(' ')
        .trim();

      anchors.push({
        lineIdx: i,
        y: line.y,
        codigo,
        quantidade: Number(quantidade.toFixed(2)),
        unidade,
        valorUnitario: Number(valorUnitario.toFixed(2)),
        valorTotal: Number(valorTotal.toFixed(2)),
        categoria: catTokens,
      });
    }

    // Reconstruir descrição e categoria a partir das linhas vizinhas de cada âncora
    for (let a = 0; a < anchors.length; a++) {
      const anc = anchors[a];
      const sinapiInfo = sinapiDoSelo[anc.codigo];
      const prevAnchorIdx = a === 0 ? -1 : anchors[a - 1].lineIdx;
      const nextAnchorIdx =
        a === anchors.length - 1 ? principalPage.lines.length : anchors[a + 1].lineIdx;

      const descStart =
        prevAnchorIdx === -1
          ? Math.max(0, anc.lineIdx - 8)
          : Math.max(prevAnchorIdx + 1, Math.floor((prevAnchorIdx + anc.lineIdx) / 2) + 1);
      const descEnd =
        nextAnchorIdx === principalPage.lines.length
          ? Math.min(principalPage.lines.length - 1, anc.lineIdx + 8)
          : Math.min(nextAnchorIdx - 1, Math.ceil((anc.lineIdx + nextAnchorIdx) / 2));

      const descParts: string[] = [];
      const catParts: string[] = anc.categoria ? [anc.categoria] : [];

      for (let li = descStart; li <= descEnd; li++) {
        const l = principalPage.lines[li];
        if (!l || headerKeywords.test(l.text.trim())) continue;
        if (/QUANTIDADE DE SERVI[ÇC]OS|P[ÁA]GINA\s+\d+/i.test(l.text)) continue;

        const midDesc = l.items
          .filter((it) => it.x >= 160 && it.x < 355)
          .map((it) => it.str)
          .join(' ')
          .trim();
        if (midDesc) {
          // Se aparece "CÓDIGO: <outro>" antes da âncora atual, reiniciar buffer para não herdar texto do item anterior
          const codInMid = midDesc.match(/C[ÓO]DIGO\s*:\s*([A-Z0-9.]+)/i);
          if (codInMid && codInMid[1].toUpperCase() !== anc.codigo && li < anc.lineIdx) {
            descParts.length = 0;
            continue;
          }
          descParts.push(midDesc);
          if (codInMid && codInMid[1].toUpperCase() === anc.codigo && li >= anc.lineIdx) {
            break;
          }
        }

        const leftCat = l.items
          .filter((it) => it.x < 160 && Math.abs(l.y - anc.y) <= 24)
          .map((it) => it.str)
          .join(' ')
          .trim();
        if (leftCat && !catParts.includes(leftCat)) {
          catParts.push(leftCat);
        }
      }

      const descRaw = descriptionsByCode.get(anc.codigo)?.shift() || limparDescricaoServico(descParts.join(' '), anc.codigo);
      const descricaoFinal = (
        descRaw.length >= 6
          ? descRaw
          : sinapiInfo?.descricao || `SERVIÇO ${anc.codigo}`
      ).toUpperCase();

      const catFinal = (
        catParts.join(' ').replace(/\s+/g, ' ').trim() ||
        sinapiInfo?.categoria ||
        'SERVIÇOS DE REFORMA'
      ).toUpperCase();

      if (!ehDescricaoInvalida(descricaoFinal)) {
        itens.push({
          id: uid('srv'),
          codigoSinapi: anc.codigo,
          categoria: catFinal,
          descricao: descricaoFinal,
          unidade: anc.unidade || sinapiInfo?.unidade || 'UN',
          quantidade: anc.quantidade,
          valorUnitario: anc.valorUnitario,
          valorTotal: anc.valorTotal,
        });
      }
    }
    if (extrasIdx >= 0) break;
  }

  return itens;
}

function extrairItensPaginasIlustradas(
  pages: PdfPageData[],
  endExclusive: number,
  sinapiDoSelo: Record<string, SinapiPriceEntry>
): ServiceItem[] {
  const itens: ServiceItem[] = [];
  for (let p = 0; p < endExclusive; p++) {
    const page = pages[p];
    for (let i = 0; i < page.lines.length; i++) {
      const line = page.lines[i];
      const codMatch = line.text.match(REGEX_CODIGO_SERVICO);
      const qtdMatch = line.text.match(REGEX_QTD_UNID);
      if (!codMatch || !qtdMatch) continue;
      const codigo = codMatch[1].toUpperCase();

      // Nas páginas ilustradas, o VALOR TOTAL costuma quebrar na linha imediatamente abaixo!
      const nextLine = page.lines[i + 1];
      const combinedRight = [
        line.items.filter((it) => it.x >= 440).map((it) => it.str).join(' '),
        nextLine && Math.abs(line.y - nextLine.y) <= 18
          ? nextLine.items.filter((it) => it.x >= 440).map((it) => it.str).join(' ')
          : '',
      ]
        .join(' ')
        .trim();

      const nums = Array.from(
        combinedRight.matchAll(/(?:R\$\s*)?(\d{1,3}(?:\.\d{3})*,\d{2}|\d+,\d{2})/g)
      ).map((m) => converterParaFloat(m[1]));
      if (nums.length < 2) continue;

      const valorUnitario = nums[0];
      const valorTotal = nums[nums.length - 1];
      const quantidade = converterParaFloat(qtdMatch[1]);
      const unidade = normalizarUnidadeMedida(qtdMatch[2]);
      if (valorTotal < 0.05 || valorTotal > 25000 || quantidade <= 0) continue;

      const descParts: string[] = [];
      for (let k = 0; k <= 5 && i + k < page.lines.length; k++) {
        const lk = page.lines[i + k];
        if (k > 0 && lk.y < line.y - 80) break;
        const txt = lk.items
          .filter((it) => it.x >= 210 && it.x < 405)
          .map((it) => it.str)
          .join(' ')
          .trim();
        if (txt) descParts.push(txt);
      }

      const sinapiInfo = sinapiDoSelo[codigo];
      const descRaw = limparDescricaoServico(descParts.join(' '), codigo);
      const descFinal = (
        descRaw.length >= 6
          ? descRaw
          : sinapiInfo?.descricao || `SERVIÇO ${codigo}`
      ).toUpperCase();

      const catLeft = line.items
        .filter((it) => it.x < 170)
        .map((it) => it.str)
        .join(' ')
        .trim();

      if (!ehDescricaoInvalida(descFinal)) {
        itens.push({
          id: uid('srv'),
          codigoSinapi: codigo,
          categoria: (catLeft || sinapiInfo?.categoria || 'SERVIÇOS DE REFORMA').toUpperCase(),
          descricao: descFinal,
          unidade: unidade || sinapiInfo?.unidade || 'UN',
          quantidade: Number(quantidade.toFixed(2)),
          valorUnitario: Number(valorUnitario.toFixed(2)),
          valorTotal: Number(valorTotal.toFixed(2)),
        });
      }
    }
  }
  return deduplicarServicos(itens);
}

interface RoomBlockEvent {
  codigo: string;
  categoria: string;
  descricao: string;
  quantidade: number;
  unidade: string;
  legendas: string;
}

function extrairEventosComLegendas(
  pages: PdfPageData[],
  endExclusive: number
): { eventos: RoomBlockEvent[]; observacoes: string; dataVisita: string } {
  const eventos: RoomBlockEvent[] = [];
  let observacoes = '';
  let dataVisita = '';

  for (let p = 1; p < endExclusive; p++) {
    const page = pages[p];
    const anchors: Array<{
      lineIdx: number;
      y: number;
      codigo: string;
      categoria: string;
      quantidade: number;
      unidade: string;
    }> = [];

    for (let i = 0; i < page.lines.length; i++) {
      const l = page.lines[i];
      if (/QUANTIDADE DE SERVI[ÇC]OS/i.test(l.text)) continue;

      const dataM = l.text.match(/DATA DA VISITA[:\s]*(\d{2}\/\d{2}\/\d{4})/i);
      if (dataM) dataVisita = dataM[1];

      const codItem = l.items.find(
        (it) => it.x >= 150 && it.x <= 245 && REGEX_CODIGO_SERVICO.test(it.str)
      );
      const qtdM = l.text.match(REGEX_QTD_UNID);
      if (!codItem || !qtdM) continue;
      const cm = codItem.str.match(REGEX_CODIGO_SERVICO);
      if (!cm) continue;

      const cat = l.items
        .filter((it) => it.x < codItem.x - 4)
        .map((it) => it.str)
        .join(' ')
        .trim();

      anchors.push({
        lineIdx: i,
        y: l.y,
        codigo: cm[1].toUpperCase(),
        categoria: cat,
        quantidade: converterParaFloat(qtdM[1]),
        unidade: normalizarUnidadeMedida(qtdM[2]),
      });
    }

    for (let a = 0; a < anchors.length; a++) {
      const anc = anchors[a];
      const nextY =
        a === anchors.length - 1 ? 25 : anchors[a + 1].y + 8;

      const descParts: string[] = [];
      const legParts: string[] = [];

      for (let li = anc.lineIdx; li < page.lines.length; li++) {
        const l = page.lines[li];
        if (l.y < nextY) break;
        if (/P[ÁA]GINA\s+\d+|QUANTIDADE DE SERVI[ÇC]OS|VALOR TOTAL ESTIMADO|DATA DA VISITA/i.test(l.text)) {
          break;
        }
        // Legendas de foto/croqui ficam abaixo do texto do serviço (gap vertical maior ou centralizadas)
        const dMid = l.items
          .filter((it) => it.x >= 210 && it.x < 405 && l.y >= anc.y - 105)
          .map((it) => it.str)
          .join(' ')
          .trim();
        if (dMid && l.y >= anc.y - 105) {
          descParts.push(dMid);
        } else if (l.y < anc.y - 105) {
          legParts.push(l.text);
        }
      }

      eventos.push({
        codigo: anc.codigo,
        categoria: anc.categoria.toUpperCase(),
        descricao: descParts.join(' ').toUpperCase(),
        quantidade: Number(anc.quantidade.toFixed(2)),
        unidade: anc.unidade,
        legendas: legParts.join(' ').toUpperCase(),
      });
    }

    // Capturar bloco de OBSERVAÇÕES se existir na página
    const obsIdx = page.lines.findIndex((l) => /^OBSERVA[ÇC][ÕO]ES$/i.test(l.text.trim()));
    if (obsIdx >= 0) {
      const block = page.lines
        .slice(obsIdx + 1)
        .filter((l) => !/P[ÁA]GINA\s+\d+|QUADRO RESUMIDO DE SERVI[ÇC]OS/i.test(l.text))
        .map((l) => l.text)
        .join(' ')
        .trim();
      observacoes = [observacoes, block].filter(Boolean).join(' ');
    }
  }

  return { eventos, observacoes, dataVisita };
}

interface DetectedRoom {
  nome: string;
  ehBanheiro: boolean;
  areaM2: number;
  rebocoM2: number;
  pinturaM2: number;
  peDireito: number;
  perimetroLiquido?: number;
}

function extrairAmbientesReaisDoPdf(
  eventos: RoomBlockEvent[],
  itens: ServiceItem[]
): { ambientes: RoomEnvironment[]; extraiuReais: boolean } {
  // Usar eventos das páginas ilustradas (pois carregam as legendas do croqui!);
  // se não houver eventos ilustrados, usar a lista de itens do Quadro Resumido.
  const fonte: RoomBlockEvent[] =
    eventos.length > 0
      ? eventos
      : itens.map((it) => ({
          codigo: it.codigoSinapi,
          categoria: it.categoria,
          descricao: it.descricao,
          quantidade: it.quantidade,
          unidade: it.unidade,
          legendas: '',
        }));

  // 1) Agrupar blocos iniciados por serviços de PISO (97634, 87620, 87247) com área em M²
  const pisoCodes = new Set(['97634', '87620', '87247']);
  const roomBlocks: Array<{
    areaPiso: number;
    rebocoM2: number;
    pinturaM2: number;
    impermeabM2: number;
    ceramicaParedeM2: number;
    peDireito: number;
    textContext: string;
    hasWcItem: boolean;
    hasQuartoSalaItem: boolean;
    hasCozinhaItem: boolean;
    hasAreaServicoItem: boolean;
  }> = [];

  for (let i = 0; i < fonte.length; i++) {
    const ev = fonte[i];
    const ehPiso =
      (pisoCodes.has(ev.codigo) || ev.categoria.includes('PISO')) &&
      ev.unidade === 'M²' &&
      ev.quantidade >= 0.8 &&
      ev.quantidade <= 80;

    if (ehPiso) {
      const current = roomBlocks[roomBlocks.length - 1];
      const mesmoBlocoPiso =
        current &&
        Math.abs(current.areaPiso - ev.quantidade) <= 0.05 &&
        !current.hasWcItem &&
        current.rebocoM2 === 0;

      if (mesmoBlocoPiso) {
        current.textContext += ` ${ev.legendas} ${ev.descricao}`;
      } else if (
        !current ||
        Math.abs(current.areaPiso - ev.quantidade) > 0.05 ||
        current.rebocoM2 > 0
      ) {
        roomBlocks.push({
          areaPiso: ev.quantidade,
          rebocoM2: 0,
          pinturaM2: 0,
          impermeabM2: 0,
          ceramicaParedeM2: 0,
          peDireito: 2.7,
          textContext: `${ev.categoria} ${ev.descricao} ${ev.legendas}`,
          hasWcItem: false,
          hasQuartoSalaItem: false,
          hasCozinhaItem: false,
          hasAreaServicoItem: false,
        });
      }
      continue;
    }

    const active = roomBlocks[roomBlocks.length - 1];
    if (!active) continue;

    // Interromper associação quando chegar em TRANSPORTES / ESCADA / FACHADA
    if (ev.categoria.includes('TRANSPORTE') || ev.categoria.includes('FACHADA')) {
      continue;
    }

    const ctx = `${ev.categoria} ${ev.descricao} ${ev.legendas}`;
    active.textContext += ` ${ctx}`;

    // Capturar altura das paredes citada em legendas (ex.: "ALTURA DE 2,80M")
    const altM = ev.legendas.match(
      /(?:CHAPISCO|MASSA\s+[ÚU]NICA|REBOCO|EMBO[ÇC]O).*?ALTURA\s+DE\s+(\d(?:[.,]\d{1,2})?)\s*M\b/i
    );
    if (altM) {
      const h = converterParaFloat(altM[1]);
      if (h >= 2.1 && h <= 4.0) active.peDireito = h;
    }

    // Reboco / massa única (ignora "EMBAIXO DA ESCADA" ou trechos isolados pequenos após esquadria)
    const isEscada = /ESCADA|MURO|FACHADA/i.test(ev.legendas);
    if (
      !isEscada &&
      ev.unidade === 'M²' &&
      (ev.codigo === '87529' || ev.codigo === '87535' || ev.codigo === '87879')
    ) {
      if (ev.quantidade > active.rebocoM2 && ev.quantidade >= 4) {
        active.rebocoM2 = ev.quantidade;
      }
    }
    if (!isEscada && ev.unidade === 'M²' && ev.codigo === '88489') {
      if (ev.quantidade > active.pinturaM2) active.pinturaM2 = ev.quantidade;
    }
    if (ev.unidade === 'M²' && ev.codigo === '98555') {
      active.impermeabM2 = ev.quantidade;
    }
    if (ev.unidade === 'M²' && ev.codigo === '87267') {
      active.ceramicaParedeM2 = ev.quantidade;
    }

    if (
      ['COMP.12', '86888', '86889', '86906', '86943', '100849', '28.01.06U', '94569'].includes(
        ev.codigo
      ) ||
      /\b(?:BANHEIRO|BWC|WC|VASO\s+SANIT|CHUVEIRO|LAVAT[ÓO]RIO)\b/i.test(ctx)
    ) {
      active.hasWcItem = true;
    }
    if (
      ev.codigo === '94570' ||
      /\b(?:QUARTO|SALA|DORMIT[ÓO]RIO)\b/i.test(ev.legendas)
    ) {
      active.hasQuartoSalaItem = true;
    }
    if (/\b(?:COZINHA|PIA|BANCADA)\b/i.test(ev.legendas)) {
      active.hasCozinhaItem = true;
    }
    if (/\b(?:[ÁA]REA\s+DE\s+SERVI[ÇC]O|LAVANDERIA|TANQUE)\b/i.test(ev.legendas)) {
      active.hasAreaServicoItem = true;
    }
  }

  const detected: DetectedRoom[] = [];
  let quartoIdx = 0;

  for (const b of roomBlocks) {
    const isWc =
      b.hasWcItem ||
      b.impermeabM2 > 0 ||
      b.ceramicaParedeM2 > 0 ||
      (b.areaPiso > 0 && b.areaPiso <= 3.6 && !b.hasCozinhaItem && !b.hasAreaServicoItem);

    let nome = '';
    if (isWc && !detected.some((d) => d.ehBanheiro)) {
      nome = 'BANHEIRO / WC';
    } else if (b.hasCozinhaItem) {
      nome = 'COZINHA';
    } else if (b.hasAreaServicoItem) {
      nome = 'ÁREA DE SERVIÇO';
    } else if (b.hasQuartoSalaItem) {
      quartoIdx += 1;
      nome = quartoIdx === 1 ? 'QUARTO / SALA' : `QUARTO ${String(quartoIdx).padStart(2, '0')}`;
    } else {
      quartoIdx += 1;
      nome = quartoIdx === 1 ? 'SALA / QUARTO' : `CÔMODO ${String(quartoIdx).padStart(2, '0')}`;
    }

    // Se for BWC e houver impermeabilização (piso + paredes 1,00m), obter perímetro líquido real!
    const perimetroLiquido =
      isWc && b.impermeabM2 > b.areaPiso + 1.5
        ? Number((b.impermeabM2 - b.areaPiso).toFixed(2))
        : undefined;

    detected.push({
      nome,
      ehBanheiro: isWc && !detected.some((d) => d.ehBanheiro),
      areaM2: Number(b.areaPiso.toFixed(2)),
      rebocoM2: Number((b.rebocoM2 || 0).toFixed(2)),
      pinturaM2: Number((b.pinturaM2 || 0).toFixed(2)),
      peDireito: Number((b.peDireito || 2.7).toFixed(2)),
      perimetroLiquido,
    });
  }

  // Fallback se não houve bloco de PISO explícito, mas há Impermeabilização (98555)
  // ou Forro PVC (96485)
  if (detected.length === 0) {
    return { ambientes: criarAmbientesPadraoUh(), extraiuReais: false };
  }

  // Garantir sempre ao menos 1 ambiente marcado como banheiro (mantendo áreas reais)
  if (!detected.some((d) => d.ehBanheiro)) {
    const wcFallback = criarAmbientesPadraoUh().find((a) => a.ehBanheiro);
    if (wcFallback) {
      detected.push({
        nome: wcFallback.nome,
        ehBanheiro: true,
        areaM2: wcFallback.areaM2,
        rebocoM2: wcFallback.rebocoM2,
        pinturaM2: wcFallback.pinturaM2,
        peDireito: wcFallback.peDireito,
      });
    }
  }

  // Contagens elétricas reais extraídas do laudo para distribuir nos ambientes
  const qtdLuz =
    itens.find((i) => i.codigoSinapi === '103782')?.quantidade ||
    itens.find((i) => i.codigoSinapi === 'COMP.14')?.quantidade ||
    detected.length;
  const qtdInt =
    itens.find((i) => i.codigoSinapi === 'COMP.14')?.quantidade || detected.length;
  const qtdTug =
    (itens.find((i) => i.codigoSinapi === 'COMP.15')?.quantidade || 0) +
    (itens.find((i) => i.codigoSinapi === '92008')?.quantidade || 0);
  const temChuveiro = itens.some(
    (i) =>
      i.codigoSinapi === '28.01.06U' ||
      i.codigoSinapi === '86906' ||
      i.descricao.includes('CHUVEIRO')
  );

  const nonWcCount = Math.max(1, detected.filter((d) => !d.ehBanheiro).length);
  const luzRestante = Math.max(0, Math.round(qtdLuz) - 1);
  const tugRestante = Math.max(0, Math.round(qtdTug) - 1);

  const ambientes: RoomEnvironment[] = detected.map((d, idx) => {
    const dims = calcularDimensoesParaArea(d.areaM2, d.ehBanheiro, d.perimetroLiquido);
    const perim = 2 * (dims.largura + dims.comprimento);
    const rebocoPadrao = Number((perim * d.peDireito * 0.88).toFixed(2));
    const rebocoFinal = d.rebocoM2 > 0 ? d.rebocoM2 : rebocoPadrao;
    const pinturaFinal = d.pinturaM2 > 0 ? d.pinturaM2 : d.ehBanheiro ? 0 : rebocoFinal;

    return {
      id: `amb-${idx + 1}-${d.ehBanheiro ? 'wc' : 'r'}`,
      nome: d.nome,
      largura: dims.largura,
      comprimento: dims.comprimento,
      peDireito: d.peDireito,
      areaM2: d.areaM2,
      rebocoM2: rebocoFinal,
      pinturaM2: pinturaFinal,
      rodapeM: Number(Math.max(0, perim - 0.8).toFixed(2)),
      ehBanheiro: d.ehBanheiro,
      pontosLuz: d.ehBanheiro
        ? 1
        : Math.max(1, Math.round(luzRestante / nonWcCount)),
      interruptores: d.ehBanheiro
        ? 1
        : Math.max(1, Math.round(Math.max(0, Math.round(qtdInt) - 1) / nonWcCount)),
      tomadas10a: d.ehBanheiro
        ? 1
        : Math.max(1, Math.round(tugRestante / nonWcCount)),
      tomadas20a: d.nome.includes('COZINHA') ? 2 : 0,
      pontoChuveiro: d.ehBanheiro && temChuveiro ? 1 : 0,
      distanciaQdcM: d.ehBanheiro ? 4.5 : 3.0 + idx * 1.2,
    };
  });

  return { ambientes, extraiuReais: true };
}

export async function processarLaudoPdf(
  file: File,
  sinapiBancoGlobal: Record<string, SinapiPriceEntry>,
  sinapiPorSelo?: Record<string, Record<string, SinapiPriceEntry>>
): Promise<{
  unit: MorarBemUnit;
  seloChave: string;
  novosPrecos: SinapiPriceEntry[];
}> {
  const pages = await extrairPaginasPdf(file);
  const texto = pages.map((p) => p.text).join('\n');
  const baseName = file.name.replace(/\.pdf$/i, '');
  const parsedFn = parseNomeArquivoLaudo(file.name);

  // 1) Cabeçalho estruturado da página 1 (prioriza Declaração + colunas por coordenada X)
  const hdr = extrairHeaderPagina1(pages[0]);

  const cpfMatchFn = baseName.match(/(?:^|[_ -])(\d{11})(?:[_ -]|$)/);
  const cpfInternoPdf = normalizarCpf(hdr.cpf || '');
  const cpfRaw =
    cpfInternoPdf.length === 11
      ? cpfInternoPdf
      : parsedFn.matchedPattern
        ? parsedFn.cpfLimpo
        : hdr.cpf || cpfMatchFn?.[1] || '';

  const quadraRaw = (hdr.quadra || '—').trim().toUpperCase();
  const quadra = parsedFn.matchedPattern ? parsedFn.quadra : quadraRaw;
  const uhRaw = (hdr.unidadeHabitacional || '—').trim().toUpperCase();
  const uh = parsedFn.matchedPattern
    ? parsedFn.unidadeHabitacional
    : /^\d+$/.test(uhRaw)
      ? String(Number.parseInt(uhRaw, 10))
      : uhRaw;
  const selo = parsedFn.matchedPattern
    ? parsedFn.selo
    : quadra !== '—' && uh !== '—'
      ? `QD ${quadra} - UH ${uh}`
      : baseName.split(/[_-]+/)[0] || '1';

  let proprietario = parsedFn.matchedPattern
    ? parsedFn.proprietario
    : hdr.proprietario.trim();
  if (!proprietario && cpfMatchFn) {
    proprietario = baseName
      .slice(cpfMatchFn.index! + cpfMatchFn[0].length)
      .replace(/[_-]+/g, ' ')
      .replace(/\s+/g, ' ')
      .trim();
  }
  if (!proprietario) {
    const parts = baseName.split(/[_-]+/);
    proprietario =
      parts.length > 1
        ? parts.slice(1).join(' ').replace(/\s+/g, ' ').trim()
        : 'Beneficiário Cadastrado';
  }

  const seloChave = normalizarChaveSelo(selo);
  // Busca do banco SINAPI estritamente pelo Selo correspondente (com fallback global se ainda não houver preço no Selo)
  const sinapiDoSelo = obterBancoSinapiPorSelo(
    sinapiPorSelo,
    sinapiBancoGlobal,
    seloChave
  );

  // 2) Localizar QUADRO RESUMIDO DE SERVIÇOS (evita duplicação com páginas ilustradas!)
  const quadroIdx = localizarQuadroPrincipal(pages.map(p => p.text));

  const itens =
    quadroIdx >= 0
      ? extrairItensDoQuadroResumido(pages, quadroIdx, sinapiDoSelo)
      : extrairItensPaginasIlustradas(pages, pages.length, sinapiDoSelo);

  const somaItens = Number(itens.reduce((acc, i) => acc + i.valorTotal, 0).toFixed(2));

  // 3) Detectar valor total oficial declarado do laudo
  const totalRegex = [
    /VALOR\s+TOTAL\s+ESTIMADO\s*\(?LAUDO\)?[:\s-]*R?\$?\s*([\d.,]+)/i,
    /(?:VALOR\s+TOTAL\s+DA\s+OS|VALOR\s+DA\s+OS|TOTAL\s+GERAL|VALOR\s+TOTAL\s+DOS\s+SERVI[ÇC]OS)[:\s-]*R?\$?\s*([\d.,]+)/i,
    /QUANTIDADE\s+DE\s+SERVI[ÇC]OS\s*:?\s*\d+\s+R?\$?\s*([\d.,]+)/i,
    /TOTAL[:\s]+R\$\s*([\d.,]+)/i,
  ];
  let valorOficial = 0;
  for (const re of totalRegex) {
    const m = texto.match(re);
    if (m) {
      const v = converterParaFloat(m[1]);
      if (v >= 100 && v <= 60000) {
        valorOficial = v;
        break;
      }
    }
  }

  const valorFinal = valorOficial > 0 ? valorOficial : somaItens;
  const diferencaQuadro = Number((somaItens - valorFinal).toFixed(2));
  const countMatch = texto.match(/QUANTIDADE\s+DE\s+SERVI[ÇC]OS\s*(?:\(PRINCIPAIS\))?\s*:\s*(\d+)/i);
  const quantidadeDeclarada = countMatch ? Number(countMatch[1]) : null;
  let auditoria = diferencaQuadro === 0
    ? `Soma do quadro igual ao total do laudo (${itens.length} serviços).`
    : `Divergência entre soma do quadro e total do laudo: R$ ${diferencaQuadro.toFixed(2)}. Conferir sem alterar o valor declarado.`;
  if (quantidadeDeclarada !== null && quantidadeDeclarada !== itens.length) {
    auditoria += ` Leitura incompleta: ${itens.length} de ${quantidadeDeclarada} serviços.`;
  }

  // 4) Extrair áreas reais dos cômodos / WC a partir dos serviços e legendas do PDF
  const illustratedEnd = quadroIdx >= 0 ? quadroIdx : pages.length;
  const { eventos, observacoes: obsIlustradas, dataVisita } = extrairEventosComLegendas(
    pages,
    illustratedEnd
  );

  // Captura literal do quadro OBSERVAÇÕES também nas páginas finais (antes das assinaturas)
  let obsFinal = obsIlustradas;
  let paginaObservacoes: number | null =
    pages.find((p) => p.lines.some((l) => /^OBSERVA[ÇC][ÕO]ES\b/i.test(l.text.trim())))?.pageNum ??
    null;
  if (!obsFinal) {
    const collectedObs: string[] = [];
    for (const page of pages) {
      const obsIdx = page.lines.findIndex((l) =>
        /^OBSERVA[ÇC][ÕO]ES\s*:?$/i.test(l.text.trim()) ||
        /^OBSERVA[ÇC][ÕO]ES\s*:/i.test(l.text.trim())
      );
      if (obsIdx < 0) continue;
      if (paginaObservacoes === null) paginaObservacoes = page.pageNum;
      const inlineText = page.lines[obsIdx].text
        .replace(/^OBSERVA[ÇC][ÕO]ES\s*:?\s*/i, '')
        .trim();
      if (inlineText) collectedObs.push(inlineText);
      for (let li = obsIdx + 1; li < page.lines.length; li++) {
        const txt = page.lines[li].text.trim();
        if (
          /^(?:QUADRO\s+RESUMIDO\s+DE\s+SERVI[ÇC]OS|SERVI[ÇC]OS\s+(?:EXTRAS|ADITIVOS)|ASSINATURA|RESPONS[ÁA]VEL\s+T[ÉE]CNICO|P[ÁA]GINA\s+\d+|PROPRIET[ÁA]RIO\s*:)/i.test(
            txt
          )
        ) {
          break;
        }
        if (txt) collectedObs.push(txt);
      }
    }
    obsFinal = collectedObs.join(' ').replace(/\s+/g, ' ').trim();
  }
  const observacoes = obsFinal;

  // Detecta presença de blocos SERVIÇOS EXTRAS e SERVIÇOS ADITIVOS no resumo final
  const extrasMatch = texto.match(
    /QUANTIDADE\s+DE\s+SERVI[ÇC]OS\s*\(EXTRAS\)\s*:?\s*(\d+)(?:\s+R?\$?\s*([\d.,]+))?/i
  );
  const aditivosMatch = texto.match(
    /QUANTIDADE\s+DE\s+SERVI[ÇC]OS\s*\(ADITIVOS\)\s*:?\s*(\d+)(?:\s+R?\$?\s*([\d.,]+))?/i
  );
  const servicosExtrasCount = extrasMatch ? Number(extrasMatch[1]) : undefined;
  const valorExtras = extrasMatch?.[2] ? converterParaFloat(extrasMatch[2]) : undefined;
  const servicosAditivosCount = aditivosMatch ? Number(aditivosMatch[1]) : undefined;
  const valorAditivos = aditivosMatch?.[2] ? converterParaFloat(aditivosMatch[2]) : undefined;

  const { ambientes, extraiuReais } = extrairAmbientesReaisDoPdf(eventos, itens);

  if (extraiuReais) {
    const wc = ambientes.find((a) => a.ehBanheiro);
    if (wc) {
      auditoria += ` Área real BWC: ${wc.areaM2.toFixed(2).replace('.', ',')} m².`;
    }
  }

  const hasWc = itens.some((i) =>
    ['SANIT', 'CHUVEIRO', 'VASO', 'BANHEIRO', 'ESGOTO PARA BANHEIRO'].some((k) =>
      i.descricao.toUpperCase().includes(k)
    )
  );
  const textoUp = texto.toUpperCase();
  const diagnosticoWc: WcDiagnosticStatus = hasWc
    ? 'existente_com_reforma'
    : textoUp.includes('BANHEIRO') || textoUp.includes('BWC') || textoUp.includes('WC')
      ? 'existente_sem_reforma'
      : 'ausente';

  const saldoInicial = Number(Math.max(0, TETO_ORCAMENTO_MORAR_BEM - valorFinal).toFixed(2));
  // Observations guide documentary suggestions. Missing measurements are not extra costs.
  const complementos: ComplementItem[] = [];

  // Atualizar preços encontrados isoladamente no bucket do Selo correspondente
  const novosPrecos: SinapiPriceEntry[] = [];
  for (const it of itens) {
    if (it.codigoSinapi !== '-' && it.valorUnitario > 0.05) {
      const existingInSelo = sinapiPorSelo?.[seloChave]?.[it.codigoSinapi];
      novosPrecos.push({
        codigo: it.codigoSinapi,
        selo: seloChave,
        categoria: it.categoria,
        descricao: it.descricao,
        unidade: it.unidade,
        precoUnitario: it.valorUnitario,
        ocorrencias: (existingInSelo?.ocorrencias || 0) + 1,
        laudos: Array.from(new Set([...(existingInSelo?.laudos || []), file.name])),
      });
    }
  }

  const cidadeLimpa =
    hdr.cidade && !pareceLogradouro(hdr.cidade)
      ? hdr.cidade.toUpperCase()
      : 'RECIFE';
  const bairroLimpo = (hdr.bairro || 'Não informado').trim().toUpperCase();
  const enderecoLimpo = (hdr.endereco || `Imóvel ${selo}`).trim().toUpperCase();

  const now = new Date().toISOString();
  const unit: MorarBemUnit = {
    id: uid('mb'),
    nomeArquivoPdf: file.name,
    leituraPdf: {
      observacoes,
      paginaObservacoes,
      quantidadeDeclarada,
      totalDeclarado: valorFinal,
      dataVisita: dataVisita || undefined,
      servicosExtrasCount,
      valorExtras,
      servicosAditivosCount,
      valorAditivos,
    },
    cabecalho: {
      selo,
      poligonal: normalizarPoligonal(hdr.poligonal || ''),
      setor: hdr.setor?.trim() || '—',
      quadra,
      unidadeHabitacional: uh,
      proprietario: limparNomeTitular(proprietario) || 'Beneficiário Cadastrado',
      cpf: formatarCpf(cpfRaw),
      cpfLimpo: normalizarCpf(cpfRaw),
      rg: hdr.rg?.trim() || '—',
      telefone: hdr.telefone?.trim() || 'Não informado',
      bairro: bairroLimpo,
      cidade: cidadeLimpa,
      estado: 'PE',
      endereco: enderecoLimpo,
      cep: hdr.cep?.trim() || 'Não informado',
      diagnosticoInicial:
        observacoes || 'Reformas prioritárias e melhorias de salubridade habitacional',
      diagnosticoWc,
      valorTotalLaudo: valorFinal,
      auditoriaReconciliacao: auditoria,
    },
    itens,
    complementos,
    ambientes,
    limiteOrcamento: TETO_ORCAMENTO_MORAR_BEM,
    valorOriginal: valorFinal,
    saldoInicial,
    createdAt: now,
    updatedAt: now,
  };

  return { unit, seloChave, novosPrecos };
}

/**
 * Mescla novas unidades com a lista existente usando o CPF (11 dígitos) como chave principal.
 * Nunca mescla apenas pelo código do Selo/UH (evita sobrescrever pessoas diferentes com o mesmo selo).
 * Se nenhum dos dois lados possuir CPF válido, usa o nome do arquivo como fallback.
 */
export function mesclarUnidadesMorarBem(
  atuais: MorarBemUnit[],
  novas: MorarBemUnit[]
): MorarBemUnit[] {
  const result = [...atuais];
  const byId = new Map<string, number>();
  const byCpf = new Map<string, number>();
  const byFileNoCpf = new Map<string, number>();

  const normFile = (s?: string) => (s || '').trim().toLowerCase();

  for (let i = 0; i < result.length; i++) {
    const ex = result[i];
    byId.set(ex.id, i);
    const exCpf = ex.cabecalho.cpfLimpo;
    if (exCpf && exCpf.length === 11) {
      if (!byCpf.has(exCpf)) byCpf.set(exCpf, i);
    } else {
      const pdfKey = normFile(ex.nomeArquivoPdf);
      const xlsKey = normFile(ex.osExcelSnapshot?.arquivo);
      if (pdfKey) byFileNoCpf.set(`pdf:${pdfKey}`, i);
      if (xlsKey) byFileNoCpf.set(`xls:${xlsKey}`, i);
    }
  }

  for (const nova of novas) {
    const cpfN = nova.cabecalho.cpfLimpo;
    const hasCpfN = Boolean(cpfN && cpfN.length === 11);
    let idx = byId.get(nova.id);

    if (idx === undefined && hasCpfN) {
      idx = byCpf.get(cpfN);
    }

    if (idx === undefined && !hasCpfN) {
      const pdfKey = normFile(nova.nomeArquivoPdf);
      const xlsKey = normFile(nova.osExcelSnapshot?.arquivo);
      if (pdfKey) idx = byFileNoCpf.get(`pdf:${pdfKey}`);
      if (idx === undefined && xlsKey) idx = byFileNoCpf.get(`xls:${xlsKey}`);
    }

    if (idx !== undefined && idx >= 0) {
      const ex = result[idx];
      const novaIsExcelOnly = !nova.nomeArquivoPdf && Boolean(nova.osExcelSnapshot);
      const exHasPdf = Boolean(ex.nomeArquivoPdf);

      // Se os dados forem exatamente iguais, preserva o registro intacto (evita escrita no Firestore)
      const sameExcel =
        ex.osExcelSnapshot &&
        nova.osExcelSnapshot &&
        ex.osExcelSnapshot.arquivo === nova.osExcelSnapshot.arquivo &&
        Math.abs(
          (ex.osExcelSnapshot.totalCalculado || 0) -
            (nova.osExcelSnapshot.totalCalculado || 0)
        ) < 0.01 &&
        ex.osExcelSnapshot.itens.length === nova.osExcelSnapshot.itens.length;

      if (novaIsExcelOnly && sameExcel && ex.updatedAt === nova.updatedAt) {
        continue;
      }

      if (novaIsExcelOnly && exHasPdf) {
        // Anexa snapshot Excel OS sem apagar dados extraídos do PDF
        result[idx] = {
          ...ex,
          osExcelSnapshot: nova.osExcelSnapshot,
          wcAnaliseExcel: nova.wcAnaliseExcel || ex.wcAnaliseExcel,
          valorPago: ex.valorPago ?? nova.valorPago,
          dataPagamento: ex.dataPagamento || nova.dataPagamento,
          updatedAt: nova.updatedAt || new Date().toISOString(),
        };
      } else {
        // Atualiza mantendo id/createdAt e preservando snapshot/pagamentos existentes
        result[idx] = {
          ...nova,
          id: ex.id,
          createdAt: ex.createdAt,
          complementos: ex.complementos.length > 0 ? ex.complementos : nova.complementos,
          osExcelSnapshot: nova.osExcelSnapshot || ex.osExcelSnapshot,
          wcAnaliseExcel: nova.wcAnaliseExcel || ex.wcAnaliseExcel,
          valorPago: nova.valorPago ?? ex.valorPago,
          dataPagamento: nova.dataPagamento || ex.dataPagamento,
          updatedAt: nova.updatedAt || new Date().toISOString(),
        };
      }
    } else {
      const nextIndex = result.length;
      result.push(nova);
      byId.set(nova.id, nextIndex);
      if (hasCpfN) byCpf.set(cpfN, nextIndex);
      else {
        const pdfKey = normFile(nova.nomeArquivoPdf);
        const xlsKey = normFile(nova.osExcelSnapshot?.arquivo);
        if (pdfKey) byFileNoCpf.set(`pdf:${pdfKey}`, nextIndex);
        if (xlsKey) byFileNoCpf.set(`xls:${xlsKey}`, nextIndex);
      }
    }
  }
  return result;
}

export function gerarSvgCroqui(unit: MorarBemUnit): string {
  const { selo, proprietario } = unit.cabecalho;
  const cols = 3;
  const boxW = 260;
  const boxH = 155;
  const gap = 22;
  const padX = 36;
  const padY = 92;

  const boxes = unit.ambientes
    .map((amb, idx) => {
      const col = idx % cols;
      const row = Math.floor(idx / cols);
      const x = padX + col * (boxW + gap);
      const y = padY + row * (boxH + gap);
      const bg = amb.ehBanheiro ? '#dbeafe' : '#f8fafc';
      const bd = amb.ehBanheiro ? '#2563eb' : '#475569';
      return `<g transform="translate(${x}, ${y})">
        <rect width="${boxW}" height="${boxH}" fill="${bg}" stroke="${bd}" stroke-width="2" rx="6"/>
        <text x="14" y="26" font-family="Arial, sans-serif" font-size="12" font-weight="bold" fill="#0f172a">${amb.nome}</text>
        <text x="14" y="54" font-family="Arial, sans-serif" font-size="11" fill="#334155">Dimensões: ${amb.largura.toFixed(2)}m x ${amb.comprimento.toFixed(2)}m (H=${amb.peDireito.toFixed(2)}m)</text>
        <text x="14" y="76" font-family="Arial, sans-serif" font-size="11" fill="#1e3a8a" font-weight="bold">Área Piso: ${amb.areaM2.toFixed(2)} m²  |  Reboco: ${amb.rebocoM2.toFixed(2)} m²</text>
        <text x="14" y="102" font-family="Arial, sans-serif" font-size="10.5" fill="#475569">Pontos: ${amb.pontosLuz} luz • ${amb.interruptores} int. • ${amb.tomadas10a} TUG 10A</text>
        <text x="14" y="120" font-family="Arial, sans-serif" font-size="10.5" fill="#475569">${amb.tomadas20a} TUE 20A${amb.pontoChuveiro > 0 ? ` • ${amb.pontoChuveiro} chuveiro` : ''} • QDC: ${amb.distanciaQdcM.toFixed(1)}m</text>
      </g>`;
    })
    .join('\n');

  const rows = Math.max(1, Math.ceil(unit.ambientes.length / cols));
  const width = padX * 2 + cols * boxW + (cols - 1) * gap;
  const height = padY + rows * boxH + (rows - 1) * gap + 42;

  return `<?xml version="1.0" encoding="UTF-8"?>
<svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="${height}" viewBox="0 0 ${width} ${height}">
  <rect width="${width}" height="${height}" fill="#ffffff"/>
  <rect width="${width}" height="64" fill="#1e3a8a"/>
  <text x="24" y="39" font-family="Arial, sans-serif" font-size="16" font-weight="bold" fill="#ffffff">CROQUI TÉCNICO DE AMBIENTES — MORAR BEM PE (${selo} • ${proprietario})</text>
  ${boxes}
</svg>`;
}

export function baixarSvgCroqui(unit: MorarBemUnit): void {
  const svg = gerarSvgCroqui(unit);
  const blob = new Blob([svg], { type: 'image/svg+xml;charset=utf-8' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  const safeSelo = unit.cabecalho.selo.replace(/[^A-Za-z0-9_]/g, '_');
  a.href = url;
  a.download = `PLANTA_BAIXA_${safeSelo}.svg`;
  document.body.appendChild(a);
  a.click();
  a.remove();
  URL.revokeObjectURL(url);
}

// Exporta 00_RESUMO_GERAL_CONSOLIDADO.xlsx (SEM as antigas colunas Q e R de Gradil!)
export function exportarResumoGeralMorarBem(
  units: MorarBemUnit[],
  sinapiBanco: Record<string, SinapiPriceEntry>
): Blob {
  const wb = XLSX.utils.book_new();
  const lastR = units.length + 2;

  const headers = [
    'N°',
    'POLIGONAL',
    'SETOR',
    'QUADRA',
    'UH',
    'SELO',
    'BENEFICIÁRIO',
    'BAIRRO',
    'MUNICÍPIO',
    'PREVISTO BASE (R$)',
    'AJUSTES LÍQUIDOS (R$)',
    'TOTAL ADEQUADO (R$)',
    'TETO (R$)',
    'SALDO FINAL (R$)',
    'STATUS TETO',
    'DIAGNÓSTICO WC',
    'AUDITORIA / OBSERVAÇÕES',
    'CPF',
    'RG',
    'TELEFONE',
    'ENDEREÇO',
    'CEP',
  ];

  const aoa: Array<Array<string | number | { f: string }>> = [
    [
      'TOTAL GERAL CONSOLIDADO DO LOTE:',
      '',
      '',
      '',
      '',
      '',
      '',
      `${units.length} UHs`,
      '',
      units.length ? { f: `SUM(J3:J${lastR})` } : 0,
      units.length ? { f: `SUM(K3:K${lastR})` } : 0,
      units.length ? { f: `SUM(L3:L${lastR})` } : 0,
      units.length ? { f: `SUM(M3:M${lastR})` } : 0,
      { f: 'MAX(0,M1-L1)' },
      'RESUMO GERAL',
    ],
    headers,
  ];

  units.forEach((u, idx) => {
    const r = idx + 3;
    const compTot = u.complementos
      .filter((c) => c.incluir)
      .reduce((acc, c) => acc + (c.tipo === 'supressao' ? -Math.abs(c.valorTotal) : Math.abs(c.valorTotal)), 0);
    const hasWc = u.itens.some((it) =>
      ['SANIT', 'CHUVEIRO', 'VASO'].some((k) => it.descricao.toUpperCase().includes(k))
    );
    aoa.push([
      idx + 1,
      formatarPoligonal(u.cabecalho.poligonal),
      u.cabecalho.setor,
      u.cabecalho.quadra,
      u.cabecalho.unidadeHabitacional,
      u.cabecalho.selo,
      u.cabecalho.proprietario,
      u.cabecalho.bairro,
      u.cabecalho.cidade,
      u.valorOriginal,
      Number(compTot.toFixed(2)),
      { f: `J${r}+K${r}` },
      u.limiteOrcamento,
      { f: `MAX(0,M${r}-L${r})` },
      { f: `IF(ROUND(L${r},2)<=ROUND(M${r},2),"DENTRO DO TETO","ESTOURO")` },
      hasWc ? 'CONTEMPLADO (LAUDO)' : 'ATENDIDO (COMPLEMENTO)',
      u.cabecalho.auditoriaReconciliacao,
      u.cabecalho.cpf,
      u.cabecalho.rg,
      u.cabecalho.telefone,
      u.cabecalho.endereco,
      u.cabecalho.cep,
    ]);
  });

  const ws = XLSX.utils.aoa_to_sheet(aoa);
  ws['!merges'] = [{ s: { r: 0, c: 0 }, e: { r: 0, c: 6 } }];
  ws['!autofilter'] = { ref: `A2:V${lastR}` };
  XLSX.utils.book_append_sheet(wb, ws, '00_RESUMO_GERAL');

  // Aba BANCO_PRECOS_LAUDOS
  const precosAoa: Array<Array<string | number>> = [
    [
      'CÓDIGO SINAPI',
      'CATEGORIA',
      'DISCRIMINAÇÃO DO SERVIÇO OFICIAL (AF_PE)',
      'UNIDADE',
      'PREÇO UNITÁRIO (R$)',
      'OCORRÊNCIAS',
      'LAUDOS DE ORIGEM',
    ],
  ];
  Object.values(sinapiBanco).forEach((s) => {
    precosAoa.push([
      s.codigo,
      s.categoria,
      s.descricao,
      s.unidade,
      s.precoUnitario,
      s.ocorrencias,
      s.laudos.join('; '),
    ]);
  });
  const wsPrecos = XLSX.utils.aoa_to_sheet(precosAoa);
  XLSX.utils.book_append_sheet(wb, wsPrecos, 'BANCO_PRECOS_LAUDOS');

  const out = XLSX.write(wb, { bookType: 'xlsx', type: 'array' });
  const blob = new Blob([out], {
    type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
  });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = '00_RESUMO_GERAL_CONSOLIDADO.xlsx';
  document.body.appendChild(a);
  a.click();
  a.remove();
  URL.revokeObjectURL(url);
  return blob;
}

export function exportarPlanilhaIndividualUh(
  unit: MorarBemUnit,
  sinapiBanco: Record<string, SinapiPriceEntry>
): Blob {
  const wb = XLSX.utils.book_new();
  const compAtivos = unit.complementos.filter((c) => c.incluir);
  const compTotal = compAtivos.reduce((acc, c) => acc + (c.tipo === 'supressao' ? -Math.abs(c.valorTotal) : Math.abs(c.valorTotal)), 0);
  const valorFinal = unit.valorOriginal + compTotal;

  // Aba 1: RESUMO
  const resumoAoa = [
    ['GOVERNO DE PERNAMBUCO • PROGRAMA MORAR BEM PE'],
    [`ORÇAMENTO EXECUTIVO CONSOLIDADO — ${unit.cabecalho.selo}`],
    [],
    ['1. IDENTIFICAÇÃO DA UNIDADE'],
    ['Poligonal', unit.cabecalho.poligonal],
    ['Setor / Quadra / UH', `${unit.cabecalho.setor} / ${unit.cabecalho.quadra} / ${unit.cabecalho.unidadeHabitacional}`],
    ['Beneficiário', unit.cabecalho.proprietario],
    ['CPF', unit.cabecalho.cpf],
    ['Endereço', unit.cabecalho.endereco],
    ['Município / UF', `${unit.cabecalho.cidade} - ${unit.cabecalho.estado}`],
    [],
    ['2. QUADRO RESUMO FINANCEIRO'],
    ['Teto Orçamentário', unit.limiteOrcamento],
    ['Valor Original (OS)', unit.valorOriginal],
    ['Saldo Inicial', Math.max(0, unit.limiteOrcamento - unit.valorOriginal)],
    ['Complementos Propostos', compTotal],
    ['Valor Final Proposto', valorFinal],
    ['Situação', valorFinal <= unit.limiteOrcamento ? 'DENTRO DO TETO' : 'ESTOURO'],
  ];
  XLSX.utils.book_append_sheet(wb, XLSX.utils.aoa_to_sheet(resumoAoa), 'RESUMO');

  // Aba 2: LAUDO_ORIGINAL
  const laudoAoa: Array<Array<string | number>> = [
    ['ITEM', 'CÓDIGO SINAPI', 'GRUPO', 'DESCRIÇÃO', 'UNID', 'QTD', 'UNITÁRIO (R$)', 'TOTAL (R$)'],
    ...unit.itens.map((it, idx) => [
      idx + 1,
      it.codigoSinapi,
      it.categoria,
      it.descricao,
      it.unidade,
      it.quantidade,
      it.valorUnitario,
      it.valorTotal,
    ]),
  ];
  XLSX.utils.book_append_sheet(wb, XLSX.utils.aoa_to_sheet(laudoAoa), 'LAUDO_ORIGINAL');

  // Aba 3: COMPLEMENTOS
  const compAoa: Array<Array<string | number>> = [
    ['ITEM', 'CÓDIGO SINAPI', 'AMBIENTE', 'GRUPO', 'DESCRIÇÃO', 'UNID', 'QTD', 'UNITÁRIO (R$)', 'TOTAL (R$)', 'JUSTIFICATIVA'],
    ...compAtivos.map((c, idx) => [
      idx + 1,
      c.codigoSinapi,
      c.ambiente,
      c.categoria,
      c.descricao,
      c.unidade,
      c.quantidade,
      c.valorUnitario,
      c.valorTotal,
      c.motivoAdicao,
    ]),
  ];
  XLSX.utils.book_append_sheet(wb, XLSX.utils.aoa_to_sheet(compAoa), 'COMPLEMENTOS');

  // Aba 4: MEMORIA_CALCULO
  const memAoa: Array<Array<string | number>> = [
    ['ITEM', 'AMBIENTE', 'LARGURA (m)', 'COMPRIMENTO (m)', 'PÉ-DIREITO (m)', 'ÁREA PISO (m²)', 'REBOCO (m²)', 'PINTURA (m²)', 'RODAPÉ (m)', 'LUZ', 'INT', 'TUG 10A', 'TUE 20A', 'CHUV.'],
    ...unit.ambientes.map((a, idx) => [
      idx + 1,
      a.nome,
      a.largura,
      a.comprimento,
      a.peDireito,
      a.areaM2,
      a.rebocoM2,
      a.pinturaM2,
      a.rodapeM,
      a.pontosLuz,
      a.interruptores,
      a.tomadas10a,
      a.tomadas20a,
      a.pontoChuveiro,
    ]),
  ];
  XLSX.utils.book_append_sheet(wb, XLSX.utils.aoa_to_sheet(memAoa), 'MEMORIA_CALCULO');

  // Aba 5: BANCO_SERVICOS
  const bancoAoa: Array<Array<string | number>> = [
    ['CÓDIGO SINAPI', 'CATEGORIA', 'DESCRIÇÃO', 'UNIDADE', 'PREÇO UNITÁRIO (R$)'],
    ...Object.values(sinapiBanco).map((s) => [s.codigo, s.categoria, s.descricao, s.unidade, s.precoUnitario]),
  ];
  XLSX.utils.book_append_sheet(wb, XLSX.utils.aoa_to_sheet(bancoAoa), 'BANCO_SERVICOS');

  const out = XLSX.write(wb, { bookType: 'xlsx', type: 'array' });
  const blob = new Blob([out], {
    type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
  });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  const safeSelo = unit.cabecalho.selo.replace(/[^A-Za-z0-9_]/g, '_');
  a.href = url;
  a.download = `OTIMIZADOR_${safeSelo}.xlsx`;
  document.body.appendChild(a);
  a.click();
  a.remove();
  URL.revokeObjectURL(url);
  return blob;
}

export function exportarPdfUnificadoUh(unit: MorarBemUnit): Blob {
  const doc = new jsPDF({ orientation: 'portrait', unit: 'mm', format: 'a4' });
  const cab = unit.cabecalho;
  const compAtivos = unit.complementos.filter((c) => c.incluir);
  const vComp = compAtivos.reduce((acc, c) => acc + (c.tipo === 'supressao' ? -Math.abs(c.valorTotal) : Math.abs(c.valorTotal)), 0);
  const vFinal = unit.valorOriginal + vComp;
  const saldo = Math.max(0, unit.limiteOrcamento - vFinal);
  const fmtBRL = (v: number) =>
    new Intl.NumberFormat('pt-BR', { style: 'currency', currency: 'BRL' }).format(v);

  doc.setFontSize(13);
  doc.setTextColor(30, 58, 138);
  doc.text('MORAR BEM PE — RELATÓRIO EXECUTIVO UNIFICADO', 14, 16);
  doc.setFontSize(10);
  doc.setTextColor(15, 23, 42);
  doc.text(`${cab.selo} • ${cab.proprietario}`, 14, 22);

  autoTable(doc, {
    startY: 27,
    theme: 'grid',
    body: [
      ['Poligonal', formatarPoligonal(cab.poligonal), 'CPF', cab.cpf],
      ['Setor / QD / UH', `${cab.setor} • ${cab.quadra} • ${cab.unidadeHabitacional}`, 'Município', `${cab.cidade}/${cab.estado}`],
      ['Endereço', cab.endereco, 'Telefone', cab.telefone],
    ],
    bodyStyles: { fontSize: 8 },
    margin: { left: 14, right: 14 },
  });

  const y1 = (doc as unknown as { lastAutoTable?: { finalY: number } }).lastAutoTable?.finalY ?? 50;
  autoTable(doc, {
    startY: y1 + 5,
    head: [['DISCRIMINAÇÃO FINANCEIRA', 'VALOR (R$)', 'SITUAÇÃO']],
    body: [
      ['Teto Máximo do Programa', fmtBRL(unit.limiteOrcamento), 'Limite Regulamentar'],
      ['Valor Original do Laudo (OS)', fmtBRL(unit.valorOriginal), 'Documento importado'],
      ['Total de Complementos Propostos', fmtBRL(vComp), `${compAtivos.length} serviços`],
      ['VALOR TOTAL FINAL PROPOSTO', fmtBRL(vFinal), vFinal <= unit.limiteOrcamento ? 'DENTRO DO TETO' : 'ESTOURO'],
      ['Saldo Remanescente', fmtBRL(saldo), `${((vFinal / unit.limiteOrcamento) * 100).toFixed(1)}% utilizado`],
    ],
    headStyles: { fillColor: [30, 58, 138], textColor: 255, fontSize: 8.5 },
    bodyStyles: { fontSize: 8.5 },
    margin: { left: 14, right: 14 },
  });

  const y2 = (doc as unknown as { lastAutoTable?: { finalY: number } }).lastAutoTable?.finalY ?? 95;
  autoTable(doc, {
    startY: y2 + 6,
    head: [['CÓD.', 'AMBIENTE', 'DESCRIÇÃO DO COMPLEMENTO', 'UND', 'QTD', 'UNIT.', 'TOTAL']],
    body: compAtivos.map((c) => [
      c.codigoSinapi,
      c.ambiente,
      c.descricao,
      c.unidade,
      c.quantidade.toFixed(2),
      c.valorUnitario.toFixed(2),
      c.valorTotal.toFixed(2),
    ]),
    headStyles: { fillColor: [5, 150, 105], textColor: 255, fontSize: 7.5 },
    bodyStyles: { fontSize: 7 },
    margin: { left: 14, right: 14 },
  });

  const safeSelo = cab.selo.replace(/[^A-Za-z0-9_]/g, '_');
  return doc.output('blob');
}

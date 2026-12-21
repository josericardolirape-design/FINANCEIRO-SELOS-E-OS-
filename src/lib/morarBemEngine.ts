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
} from './sinapiDictionary';
import { uid } from './db';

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
  tipoLaudo: string; // ex: "LE"
  cpfLimpo: string; // ex: "07944015464"
  cpfFormatado: string; // ex: "079.440.154-64"
  proprietario: string; // ex: "Maria da Conceicao da Silva Oliveira"
  matchedPattern: boolean;
}

/**
 * Interpreta nomes padronizados de laudo no formato:
 * QA_U01_LE_07944015464_Maria_da_Conceicao_da_Silva_Oliveira(.pdf)
 * Aceita "_" (underscore) ou "-" (hífen) como separador.
 * - selo: letra após o prefixo Q antes do 1º separador ("QA" -> "A")
 * - unidadeHabitacional: número entre o 1º e o 2º separador sem zeros à esquerda ("U01" -> "1")
 * - cpf: 11 dígitos após o 3º separador
 * - proprietario: nome após o CPF, sem separadores "_" ou "-"
 */
export function parseNomeArquivoLaudo(filename: string): ParsedLaudoFilename {
  const baseName = String(filename || '')
    .replace(/\.pdf$/i, '')
    .trim();

  const parts = baseName.split(/[_-]+/).filter(Boolean);

  if (parts.length >= 5) {
    const p0 = parts[0].toUpperCase();
    const p1 = parts[1].toUpperCase();
    const p2 = parts[2].toUpperCase();
    const cpfDigits = parts[3].replace(/\D/g, '');

    if (cpfDigits.length === 11) {
      const selo = p0.replace(/^Q/i, '').trim() || p0.charAt(0);
      const uhDigits = p1.replace(/\D/g, '');
      const unidadeHabitacional = uhDigits
        ? String(Number.parseInt(uhDigits, 10))
        : p1;
      const proprietario = parts
        .slice(4)
        .join(' ')
        .replace(/[_-]+/g, ' ')
        .replace(/\s+/g, ' ')
        .trim();

      return {
        selo,
        quadra: selo,
        unidadeHabitacional,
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
    tipoLaudo: '',
    cpfLimpo: '',
    cpfFormatado: '',
    proprietario: '',
    matchedPattern: false,
  };
}

export function normalizarPoligonal(raw: string): string {
  if (!raw) return '—';
  const s = raw.trim().toUpperCase();
  if (['CABO GATO', 'PEIXINHOS', 'ABO GATO'].some((k) => s.includes(k))) {
    return 'CABO GATO / PEIXINHOS';
  }
  if (['DOIS IRMÃOS', 'DOIS IRMAOS'].some((k) => s.includes(k))) {
    return 'DOIS IRMÃOS 02 / DOIS IRMÃOS';
  }
  if (s.includes('SÃO PAULO') || s.includes('SAO PAULO')) {
    return 'JARDIM SÃO PAULO';
  }
  if (s.includes('PRIMAVERA')) return 'PRIMAVERA 01';
  if (s.includes('SONHO MEU')) return 'SONHO MEU';
  if (s.includes('RIO DOCE')) return 'RIO DOCE';
  return s.length >= 2 ? s : '—';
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
  const complementos: ComplementItem[] = [];
  let saldo = Number(Math.max(0, limite - valorOriginal).toFixed(2));
  if (saldo < 1) return complementos;

  const getPreco = (cod: string, fallback: number) =>
    sinapiBanco[cod]?.precoUnitario || fallback;

  const prSelador = getPreco('88484', 7.4);
  const prPiso = getPreco('87247', 75.37);
  const prReboco = getPreco('87535', 36.8);

  // 0. Se WC ausente ou sem reforma, incluir kit básico sanitário se couber no saldo
  const temWcNoLaudo = itensOriginais.some((i) =>
    ['SANIT', 'VASO', 'CHUVEIRO', 'LAVATÓRIO', 'LAVATORIO'].some((k) =>
      i.descricao.toUpperCase().includes(k)
    )
  );
  if (
    !temWcNoLaudo &&
    (diagnosticoWc === 'ausente' || diagnosticoWc === 'existente_sem_reforma')
  ) {
    const wcKit = [
      { cod: '86888', desc: sinapiBanco['86888']?.descricao || 'VASO SANITÁRIO SIFONADO COM CAIXA ACOPLADA', unit: getPreco('86888', 520.4), cat: 'INSTALAÇÕES SANITÁRIAS / WC' },
      { cod: '86889', desc: sinapiBanco['86889']?.descricao || 'LAVATÓRIO LOUÇA BRANCA COM COLUNA', unit: getPreco('86889', 310.5), cat: 'INSTALAÇÕES SANITÁRIAS / WC' },
      { cod: '86906', desc: sinapiBanco['86906']?.descricao || 'CHUVEIRO ELÉTRICO COMUM COM BRAÇO', unit: getPreco('86906', 115.0), cat: 'INSTALAÇÕES SANITÁRIAS / WC' },
    ];
    for (const w of wcKit) {
      if (saldo >= w.unit) {
        complementos.push({
          id: uid('comp'),
          codigoSinapi: w.cod,
          ambiente: 'BANHEIRO / WC',
          categoria: w.cat,
          descricao: w.desc,
          unidade: 'UN',
          quantidade: 1,
          valorUnitario: w.unit,
          valorTotal: w.unit,
          motivoAdicao: 'Atendimento sanitário (WC) via complemento regulamentar',
          incluir: true,
        });
        saldo = Number((saldo - w.unit).toFixed(2));
      }
    }
  }

  // 1. Selador prévio obrigatório se houver pintura
  const temPintura = itensOriginais.some((i) =>
    i.descricao.toUpperCase().includes('PINTURA')
  );
  if (temPintura && saldo >= prSelador * 5) {
    let areaSel = Math.min(35, Number((saldo / prSelador).toFixed(2)));
    while (Number((areaSel * prSelador).toFixed(2)) > saldo && areaSel > 0) {
      areaSel = Number((areaSel - 0.01).toFixed(2));
    }
    if (areaSel >= 1) {
      const vSel = Number((areaSel * prSelador).toFixed(2));
      complementos.push({
        id: uid('comp'),
        codigoSinapi: '88484',
        ambiente: 'ÁREA EXTERNA / FACHADA',
        categoria: 'PINTURA',
        descricao: 'APLICAÇÃO DE FUNDO SELADOR ACRÍLICO EM PAREDES, UMA DEMÃO',
        unidade: 'M²',
        quantidade: areaSel,
        valorUnitario: prSelador,
        valorTotal: vSel,
        motivoAdicao: 'Regra Executiva Morar Bem PE: Selador prévio à pintura',
        incluir: true,
      });
      saldo = Number((saldo - vSel).toFixed(2));
    }
  }

  // 2. Revestimento cerâmico de piso por cômodo
  for (const amb of ambientes) {
    if (saldo < prPiso * 0.5) break;
    let qtd = Math.min(amb.areaM2, Number((saldo / prPiso).toFixed(2)));
    while (Number((qtd * prPiso).toFixed(2)) > saldo && qtd > 0) {
      qtd = Number((qtd - 0.01).toFixed(2));
    }
    if (qtd >= 0.5) {
      const vTot = Number((qtd * prPiso).toFixed(2));
      complementos.push({
        id: uid('comp'),
        codigoSinapi: '87247',
        ambiente: amb.nome,
        categoria: 'PISOS E REVESTIMENTOS',
        descricao:
          sinapiBanco['87247']?.descricao ||
          'REVESTIMENTO CERÂMICO PARA PISO 35X35 CM',
        unidade: 'M²',
        quantidade: qtd,
        valorUnitario: prPiso,
        valorTotal: vTot,
        motivoAdicao: `Prioridade 1: Revestimento cerâmico no cômodo ${amb.nome}`,
        incluir: true,
      });
      saldo = Number((saldo - vTot).toFixed(2));
    }
  }

  // 3. Reboco interno por cômodo
  for (const amb of ambientes) {
    if (saldo < prReboco * 0.5) break;
    let qtd = Math.min(amb.rebocoM2, Number((saldo / prReboco).toFixed(2)));
    while (Number((qtd * prReboco).toFixed(2)) > saldo && qtd > 0) {
      qtd = Number((qtd - 0.01).toFixed(2));
    }
    if (qtd >= 0.5) {
      const vTot = Number((qtd * prReboco).toFixed(2));
      complementos.push({
        id: uid('comp'),
        codigoSinapi: '87535',
        ambiente: amb.nome,
        categoria: 'PAREDES E REVESTIMENTOS',
        descricao:
          sinapiBanco['87535']?.descricao ||
          'EMBOÇO / REBOCO INTERNO PARA RECEBIMENTO DE PINTURA, ESPESSURA 15MM',
        unidade: 'M²',
        quantidade: qtd,
        valorUnitario: prReboco,
        valorTotal: vTot,
        motivoAdicao: `Prioridade 2: Reboco interno de paredes no cômodo ${amb.nome}`,
        incluir: true,
      });
      saldo = Number((saldo - vTot).toFixed(2));
    }
  }

  // Trava matemática definitiva de teto (R$ 16.000,00)
  const somaComps = complementos.reduce((acc, c) => acc + c.valorTotal, 0);
  if (valorOriginal + somaComps > limite) {
    let excesso = Number((valorOriginal + somaComps - limite).toFixed(2));
    for (let i = complementos.length - 1; i >= 0 && excesso > 0; i--) {
      const c = complementos[i];
      if (c.valorTotal <= excesso) {
        excesso = Number((excesso - c.valorTotal).toFixed(2));
        c.quantidade = 0;
        c.valorTotal = 0;
        c.incluir = false;
      } else {
        const novoV = Number((c.valorTotal - excesso).toFixed(2));
        let novaQtd = Number((novoV / c.valorUnitario).toFixed(2));
        while (Number((novaQtd * c.valorUnitario).toFixed(2)) > novoV && novaQtd > 0) {
          novaQtd = Number((novaQtd - 0.01).toFixed(2));
        }
        c.quantidade = novaQtd;
        c.valorTotal = Number((novaQtd * c.valorUnitario).toFixed(2));
        excesso = 0;
      }
    }
    return complementos.filter((c) => c.incluir && c.quantidade > 0);
  }

  return complementos;
}

export async function extrairTextoPdf(file: File): Promise<string> {
  const arrayBuffer = await file.arrayBuffer();
  const pdf = await pdfjsLib.getDocument({ data: arrayBuffer }).promise;
  let fullText = '';
  for (let p = 1; p <= pdf.numPages; p++) {
    const page = await pdf.getPage(p);
    const content = await page.getTextContent();
    const lines = new Map<number, string[]>();
    for (const item of content.items) {
      if ('str' in item && item.str.trim()) {
        const y = Math.round(item.transform[5] / 4) * 4;
        if (!lines.has(y)) lines.set(y, []);
        lines.get(y)!.push(item.str);
      }
    }
    const sortedY = Array.from(lines.keys()).sort((a, b) => b - a);
    for (const y of sortedY) {
      fullText += lines.get(y)!.join(' ') + '\n';
    }
  }
  return fullText;
}

export async function processarLaudoPdf(
  file: File,
  sinapiBanco: Record<string, SinapiPriceEntry>
): Promise<{
  unit: MorarBemUnit;
  novosPrecos: SinapiPriceEntry[];
}> {
  const texto = await extrairTextoPdf(file);
  const baseName = file.name.replace(/\.pdf$/i, '');
  const parsedFn = parseNomeArquivoLaudo(file.name);

  // Extrair metadados básicos do nome do arquivo (prioritário quando no padrão) e do texto do PDF
  const cpfMatchFn = baseName.match(/(?:^|[_ -])(\d{11})(?:[_ -]|$)/);
  const cpfMatchTxt =
    texto.match(/CPF[:\s]*([\d.-]{11,14})/i) ||
    texto.match(/\b(\d{3}\.\d{3}\.\d{3}-\d{2})\b/);
  const cpfRaw = parsedFn.matchedPattern
    ? parsedFn.cpfLimpo
    : cpfMatchTxt?.[1] || cpfMatchFn?.[1] || '';

  const quadraMatch = texto.match(/QUADRA[:\s]+([A-Za-z0-9-]{1,6})/i);
  const uhMatch = texto.match(/(?:UNIDADE HABITACIONAL|\bUH\b)[:\s]+([A-Za-z0-9-]{1,6})/i);
  const setorMatch = texto.match(/SETOR[:\s]+([A-Za-z0-9-]{1,6})/i);
  const poligonalMatch = texto.match(/POLIGONAL[:\s]+([A-Za-zÀ-ú0-9 /\-]{3,40})/i);
  const benefMatch = texto.match(
    /(?:PROPRIET[ÁA]RIO|BENEFICI[ÁA]RIO)[:\s]+([A-Za-zÀ-ú\s]{4,60})/i
  );
  const munMatch = texto.match(/(?:MUNIC[ÍI]PIO|CIDADE)[:\s]+([A-Za-zÀ-ú\s]{3,30})/i);
  const bairroMatch = texto.match(/BAIRRO[:\s]+([A-Za-zÀ-ú\s]{3,30})/i);
  const endMatch = texto.match(/ENDERE[ÇC]O[:\s]+([A-Za-zÀ-ú0-9,.\-/\s]{5,70})/i);
  const telMatch = texto.match(/(?:TELEFONE|CELULAR|TEL)[:\s]+([\d()\-\s]{8,18})/i);
  const cepMatch = texto.match(/CEP[:\s]+([\d.-]{8,10})/i);

  const quadra = parsedFn.matchedPattern
    ? parsedFn.quadra
    : (quadraMatch?.[1] || '—').trim().toUpperCase();
  const uhRaw = (uhMatch?.[1] || '—').trim().toUpperCase();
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
    : benefMatch?.[1]?.split(/\n|CPF|RG/i)[0]?.trim() || '';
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

  // Extrair linhas de serviços SINAPI com valores monetários
  const itensBrutos: ServiceItem[] = [];
  const linhas = texto.split('\n');
  for (const linha of linhas) {
    const l = linha.trim();
    if (l.length < 10) continue;
    const codMatch = l.match(/\b(\d{5,6})\b/);
    const nums = Array.from(l.matchAll(/(?:R\$\s*)?(\d{1,3}(?:\.\d{3})*,\d{2}|\d+,\d{2})/g)).map(
      (m) => converterParaFloat(m[1])
    );
    if (codMatch && nums.length >= 2) {
      const cod = codMatch[1];
      const sinapiInfo = sinapiBanco[cod];
      const vTot = nums[nums.length - 1];
      const vUnit = nums.length >= 3 ? nums[nums.length - 2] : vTot;
      const qtd =
        nums.length >= 3
          ? nums[nums.length - 3]
          : vUnit > 0
            ? Number((vTot / vUnit).toFixed(2))
            : 1;
      const descExtraida = l
        .replace(cod, '')
        .replace(/(?:R\$\s*)?\d{1,3}(?:\.\d{3})*,\d{2}/g, '')
        .replace(/\s+/g, ' ')
        .trim();
      const desc =
        sinapiInfo?.descricao || (descExtraida.length >= 6 ? descExtraida : `Serviço SINAPI ${cod}`);
      if (!ehDescricaoInvalida(desc) && vTot >= 0.05 && vTot <= 16000) {
        itensBrutos.push({
          id: uid('srv'),
          codigoSinapi: cod,
          categoria: sinapiInfo?.categoria || 'SERVIÇOS DE REFORMA',
          descricao: desc.toUpperCase(),
          unidade: sinapiInfo?.unidade || 'UN',
          quantidade: qtd > 0 && qtd <= 10000 ? Number(qtd.toFixed(2)) : 1,
          valorUnitario: vUnit > 0 ? Number(vUnit.toFixed(2)) : Number(vTot.toFixed(2)),
          valorTotal: Number(vTot.toFixed(2)),
        });
      }
    }
  }

  const itens = deduplicarServicos(itensBrutos);
  const somaItens = Number(itens.reduce((acc, i) => acc + i.valorTotal, 0).toFixed(2));

  // Detectar valor total oficial declarado da OS
  const totalRegex = [
    /(?:VALOR\s+TOTAL\s+DA\s+OS|VALOR\s+DA\s+OS|TOTAL\s+GERAL|VALOR\s+TOTAL\s+ESTIMADO|VALOR\s+TOTAL\s+DOS\s+SERVI[ÇC]OS)[:\s-]*R?\$?\s*([\d.,]+)/i,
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

  let valorFinal = somaItens;
  let auditoria = 'Conferido pela soma dos serviços tabulados.';
  if (valorOficial > 0 && valorOficial <= TETO_ORCAMENTO_MORAR_BEM) {
    if (Math.abs(valorOficial - somaItens) <= 0.1) {
      valorFinal = valorOficial;
      auditoria = '100% de paridade exata com a OS original do laudo.';
    } else if (somaItens > TETO_ORCAMENTO_MORAR_BEM || somaItens === 0) {
      valorFinal = valorOficial;
      auditoria = `Valor oficial da OS restabelecido (R$ ${valorOficial.toFixed(2)}).`;
    } else {
      valorFinal = valorOficial;
      auditoria = `Valor oficial da OS identificado (${itens.length} serviços extraídos).`;
    }
  } else if (somaItens > TETO_ORCAMENTO_MORAR_BEM) {
    valorFinal = Number((somaItens / 2).toFixed(2));
    auditoria = 'Possível duplicação de itens no PDF detectada; revise os serviços.';
  }

  const hasWc = itens.some((i) =>
    ['SANIT', 'CHUVEIRO', 'VASO'].some((k) => i.descricao.toUpperCase().includes(k))
  );
  const textoUp = texto.toUpperCase();
  const diagnosticoWc: WcDiagnosticStatus = hasWc
    ? 'existente_com_reforma'
    : textoUp.includes('BANHEIRO') || textoUp.includes('WC')
      ? 'existente_sem_reforma'
      : 'ausente';

  const ambientes = criarAmbientesPadraoUh();
  const saldoInicial = Number(Math.max(0, TETO_ORCAMENTO_MORAR_BEM - valorFinal).toFixed(2));
  const complementos = gerarComplementosDentroDoTeto(
    itens,
    ambientes,
    valorFinal,
    TETO_ORCAMENTO_MORAR_BEM,
    sinapiBanco,
    diagnosticoWc
  );

  // Atualizar preços encontrados
  const novosPrecos: SinapiPriceEntry[] = [];
  for (const it of itens) {
    if (it.codigoSinapi !== '-' && it.valorUnitario > 0.05) {
      const existing = sinapiBanco[it.codigoSinapi];
      novosPrecos.push({
        codigo: it.codigoSinapi,
        categoria: it.categoria,
        descricao: it.descricao,
        unidade: it.unidade,
        precoUnitario: it.valorUnitario,
        ocorrencias: (existing?.ocorrencias || 0) + 1,
        laudos: Array.from(new Set([...(existing?.laudos || []), file.name])),
      });
    }
  }

  const now = new Date().toISOString();
  const unit: MorarBemUnit = {
    id: uid('mb'),
    nomeArquivoPdf: file.name,
    cabecalho: {
      selo,
      poligonal: normalizarPoligonal(poligonalMatch?.[1] || ''),
      setor: setorMatch?.[1]?.trim() || '—',
      quadra,
      unidadeHabitacional: uh,
      proprietario: proprietario.replace(/[_-]+/g, ' ').replace(/\s+/g, ' ').trim(),
      cpf: formatarCpf(cpfRaw),
      cpfLimpo: normalizarCpf(cpfRaw),
      rg: '—',
      telefone: telMatch?.[1]?.trim() || 'Não informado',
      bairro: (bairroMatch?.[1]?.split(/\n/)[0] || 'Primavera').trim().toUpperCase(),
      cidade: (munMatch?.[1]?.split(/\n/)[0] || 'Recife').trim().toUpperCase(),
      estado: 'PE',
      endereco: (endMatch?.[1]?.split(/\n/)[0] || `Imóvel ${selo}`).trim().toUpperCase(),
      cep: cepMatch?.[1]?.trim() || 'Não informado',
      diagnosticoInicial: 'Reformas prioritárias e melhorias de salubridade habitacional',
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

  return { unit, novosPrecos };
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
    'VALOR ORIGINAL (R$)',
    'COMPLEMENTOS (R$)',
    'VALOR FINAL (R$)',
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
      .reduce((acc, c) => acc + c.valorTotal, 0);
    const hasWc = u.itens.some((it) =>
      ['SANIT', 'CHUVEIRO', 'VASO'].some((k) => it.descricao.toUpperCase().includes(k))
    );
    aoa.push([
      idx + 1,
      u.cabecalho.poligonal,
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
  const compTotal = compAtivos.reduce((acc, c) => acc + c.valorTotal, 0);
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
  const vComp = compAtivos.reduce((acc, c) => acc + c.valorTotal, 0);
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
      ['Poligonal', cab.poligonal, 'CPF', cab.cpf],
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
      ['Valor Original do Laudo (OS)', fmtBRL(unit.valorOriginal), 'Validado'],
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
  const blob = doc.output('blob');
  doc.save(`RELATORIO_UNIFICADO_${safeSelo}.pdf`);
  return blob;
}

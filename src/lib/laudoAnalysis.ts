import type { MorarBemUnit, ServiceItem } from '../types';

export interface LaudoRecommendation {
  grupo: string;
  status: 'previsto' | 'verificar' | 'preservar' | 'restricao' | 'conflito';
  evidencias: string[];
  servicos: ServiceItem[];
  sugestao: string;
}

const normCache = new Map<string, string>();
const normalize = (text: string): string => {
  const raw = String(text || '');
  const cached = normCache.get(raw);
  if (cached !== undefined) return cached;
  const res = raw.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toUpperCase();
  if (normCache.size > 4000) normCache.clear();
  normCache.set(raw, res);
  return res;
};

const RESTRICTED_RE = /NAO (?:DESEJA|QUER|AUTORIZA)|RECUS[AOU]|SEM AUTORIZACAO/;
const PRESERVED_RE = /BOM ESTADO|BOAS CONDICOES|NAO NECESSITA|SEM NECESSIDADE/;

/** Scan backwards, retaining the beginning when the principal heading repeats. */
export function localizarQuadroPrincipal(textosPaginas: string[]): number {
  let inicio = -1;
  for (let index = textosPaginas.length - 1; index >= 0; index--) {
    const text = normalize(textosPaginas[index] || '');
    if (/(?:^|\n)\s*QUADRO RESUMIDO DE SERVICOS\s*(?:\n|$)/.test(text)) inicio = index;
  }
  return inicio;
}

const scopes = [
  { grupo: 'Fachada', pattern: /FACHADA/ },
  { grupo: 'Coberta / Telhado', pattern: /COBERTA|TELHADO|TELHA\b|COBERTURA/ },
  { grupo: 'Elétrica', pattern: /ELETRIC|CIRCUITO|CABOS?\b|DISJUNTOR|QUADRO DE DISTRIBUICAO|TOMADA|LUMINARIA|INTERRUPTOR|ELETRODUTO|ATERRAMENTO/ },
  { grupo: 'Hidrossanitária / Banheiro', pattern: /HIDROSSANIT|HIDRAULIC|SANITARIO|LOUCAS|LAVATORIO|CHUVEIRO|AGUA FRIA|ESGOTO|REGISTRO DE PRESSAO/ },
  { grupo: 'Cerâmica / Pisos / Paredes', pattern: /CERAMIC|REVESTIMENTO|PISO|REBOCO|EMBOCO|CHAPISCO|REGULARIZACAO|PAREDES/ },
  { grupo: 'Portas / Esquadrias', pattern: /PORTA\b|ESQUADRIA|SANFONADA|GRADES/ },
  { grupo: 'Transportes', pattern: /TRANSPORTE|ENTULHO|CARGA.*DESCARGA/ },
];

export interface LaudoAnalysisResult {
  observacoes: string;
  recomendacoes: LaudoRecommendation[];
  somaQuadro: number;
  somaCorrigida: number;
  correcoes: Array<{ item: ServiceItem; esperado: number; valido: boolean }>;
  leituraCompleta: boolean;
  totalDeclarado: number;
  diferenca: number;
  quantidadeDeclarada: number | null | undefined;
  alertas: string[];
}

interface CachedLaudoEntry {
  itensRef: ServiceItem[];
  itensLen: number;
  valorOriginal: number;
  observacoes: string;
  totalDeclarado: number;
  quantidadeDeclarada: number | null | undefined;
  result: LaudoAnalysisResult;
}

const laudoAnalysisCache = new WeakMap<MorarBemUnit, CachedLaudoEntry>();

/** Documentary suggestions never constitute authorization or invent quantities/prices. */
export function analisarExecucaoLaudo(unit: MorarBemUnit): LaudoAnalysisResult {
  const observacoes = unit.leituraPdf?.observacoes ?? unit.cabecalho.diagnosticoInicial ?? '';
  const totalDeclarado = unit.leituraPdf?.totalDeclarado ?? unit.valorOriginal;
  const quantidadeDeclarada = unit.leituraPdf?.quantidadeDeclarada;

  const cached = laudoAnalysisCache.get(unit);
  if (
    cached &&
    cached.itensRef === unit.itens &&
    cached.itensLen === unit.itens.length &&
    cached.valorOriginal === unit.valorOriginal &&
    cached.observacoes === observacoes &&
    cached.totalDeclarado === totalDeclarado &&
    cached.quantidadeDeclarada === quantidadeDeclarada
  ) {
    return cached.result;
  }

  const normalizedSentences = observacoes
    .split(/(?:\.(?:\s|$)|\n)+/)
    .map((s) => s.trim())
    .filter(Boolean)
    .map((raw) => {
      const n = normalize(raw);
      return {
        raw,
        norm: n,
        restricted: RESTRICTED_RE.test(n),
        preserved: PRESERVED_RE.test(n),
      };
    });

  const normalizedItems = unit.itens.map((item) => ({
    item,
    norm: normalize(`${item.categoria} ${item.descricao}`),
  }));

  const recomendacoes: LaudoRecommendation[] = [];
  for (const scope of scopes) {
    const matchedEv = normalizedSentences.filter((s) => scope.pattern.test(s.norm));
    const matchedSrv = normalizedItems.filter((s) => scope.pattern.test(s.norm));
    if (!matchedEv.length && !matchedSrv.length) continue;

    const evidencias = matchedEv.map((s) => s.raw);
    const servicos = matchedSrv.map((s) => s.item);
    const restricted = matchedEv.some((s) => s.restricted);
    const preserved = matchedEv.some((s) => s.preserved);
    const status: LaudoRecommendation['status'] = restricted || preserved
      ? servicos.length ? 'conflito' : restricted ? 'restricao' : 'preservar'
      : evidencias.length && !servicos.length ? 'verificar' : 'previsto';
    const sugestao = status === 'conflito'
      ? 'O texto e o quadro precisam ser conciliados. Conferir com o responsável técnico antes de alterar serviços ou valores.'
      : status === 'restricao'
        ? 'Respeitar a restrição registrada. Uma necessidade técnica deve ser avaliada separadamente; não presumir autorização.'
        : status === 'preservar'
          ? 'Preservar o elemento descrito como adequado; não sugerir reforma apenas para utilizar o saldo do teto.'
          : status === 'verificar'
            ? 'Intervenção mencionada sem item correspondente identificado. Conferir a leitura e obter quantidade e preço antes de calcular eventual adição.'
            : `Executar os ${servicos.length} serviços relacionados conforme o quadro e as orientações do laudo, sem duplicá-los como adições.`;
    recomendacoes.push({ grupo: scope.grupo, status, evidencias, servicos, sugestao });
  }

  let somaQuadroRaw = 0;
  let somaCorrigidaRaw = 0;
  let allValid = true;
  const correcoes: Array<{ item: ServiceItem; esperado: number; valido: boolean }> = [];

  for (let i = 0; i < unit.itens.length; i++) {
    const item = unit.itens[i];
    somaQuadroRaw += item.valorTotal;
    const esperado = Number((item.quantidade * item.valorUnitario).toFixed(2));
    const valido =
      Number.isFinite(item.quantidade) &&
      item.quantidade > 0 &&
      Number.isFinite(item.valorUnitario) &&
      item.valorUnitario > 0;
    if (!valido) allValid = false;
    else if (Number((esperado - item.valorTotal).toFixed(2)) !== 0) {
      correcoes.push({ item, esperado, valido });
    }
    somaCorrigidaRaw += valido ? esperado : item.valorTotal;
  }

  const somaQuadro = Number(somaQuadroRaw.toFixed(2));
  const diferenca = Number((somaQuadro - totalDeclarado).toFixed(2));
  const somaCorrigida = Number(somaCorrigidaRaw.toFixed(2));
  const leituraCompleta =
    quantidadeDeclarada != null && unit.itens.length === quantidadeDeclarada && allValid;

  const alertas: string[] = [];
  if (quantidadeDeclarada != null && unit.itens.length !== quantidadeDeclarada) {
    alertas.push(`Leitura incompleta: ${unit.itens.length} de ${quantidadeDeclarada} serviços declarados. Conferir o PDF; o Excel é um apoio opcional.`);
  }
  if (diferenca !== 0) {
    alertas.push(`A soma do quadro difere do total declarado em R$ ${diferenca.toFixed(2).replace('.', ',')}. Não corrigir silenciosamente o laudo.`);
  }
  if (!observacoes.trim()) {
    alertas.push('Observações não identificadas. Conferir o PDF antes de concluir a análise.');
  }

  const result: LaudoAnalysisResult = {
    observacoes,
    recomendacoes,
    somaQuadro,
    somaCorrigida,
    correcoes,
    leituraCompleta,
    totalDeclarado,
    diferenca,
    quantidadeDeclarada,
    alertas,
  };

  laudoAnalysisCache.set(unit, {
    itensRef: unit.itens,
    itensLen: unit.itens.length,
    valorOriginal: unit.valorOriginal,
    observacoes,
    totalDeclarado,
    quantidadeDeclarada,
    result,
  });

  return result;
}
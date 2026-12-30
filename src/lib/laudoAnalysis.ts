import type { MorarBemUnit, ServiceItem } from '../types';

export interface LaudoRecommendation {
  grupo: string;
  status: 'previsto' | 'verificar' | 'preservar' | 'restricao' | 'conflito';
  evidencias: string[];
  servicos: ServiceItem[];
  sugestao: string;
}

const normalize = (text: string) => text.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toUpperCase();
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

/** Documentary suggestions never constitute authorization or invent quantities/prices. */
export function analisarExecucaoLaudo(unit: MorarBemUnit) {
  const observacoes = unit.leituraPdf?.observacoes ?? unit.cabecalho.diagnosticoInicial ?? '';
  const sentences = observacoes.split(/(?:\.(?:\s|$)|\n)+/).map(s => s.trim()).filter(Boolean);
  const recomendacoes: LaudoRecommendation[] = [];
  for (const scope of scopes) {
    const evidencias = sentences.filter(s => scope.pattern.test(normalize(s)));
    const servicos = unit.itens.filter(s => scope.pattern.test(normalize(`${s.categoria} ${s.descricao}`)));
    if (!evidencias.length && !servicos.length) continue;
    const restricted = evidencias.some(s => /NAO (?:DESEJA|QUER|AUTORIZA)|RECUS[AOU]|SEM AUTORIZACAO/.test(normalize(s)));
    const preserved = evidencias.some(s => /BOM ESTADO|BOAS CONDICOES|NAO NECESSITA|SEM NECESSIDADE/.test(normalize(s)));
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
  const somaQuadro = Number(unit.itens.reduce((sum, item) => sum + item.valorTotal, 0).toFixed(2));
  const totalDeclarado = unit.leituraPdf?.totalDeclarado ?? unit.valorOriginal;
  const diferenca = Number((somaQuadro - totalDeclarado).toFixed(2));
  const quantidadeDeclarada = unit.leituraPdf?.quantidadeDeclarada;
  const calculos = unit.itens.map(item => ({
    item,
    esperado: Number((item.quantidade * item.valorUnitario).toFixed(2)),
    valido: Number.isFinite(item.quantidade) && item.quantidade > 0 && Number.isFinite(item.valorUnitario) && item.valorUnitario > 0,
  }));
  const correcoes = calculos.filter(c => c.valido && Number((c.esperado - c.item.valorTotal).toFixed(2)) !== 0);
  const somaCorrigida = Number(calculos.reduce((sum, c) => sum + (c.valido ? c.esperado : c.item.valorTotal), 0).toFixed(2));
  const leituraCompleta = quantidadeDeclarada != null && unit.itens.length === quantidadeDeclarada && calculos.every(c => c.valido);
  const alertas: string[] = [];
  if (quantidadeDeclarada != null && unit.itens.length !== quantidadeDeclarada) {
    alertas.push(`Leitura incompleta: ${unit.itens.length} de ${quantidadeDeclarada} serviços declarados. Conferir o PDF; o Excel é um apoio opcional.`);
  }
  if (diferenca !== 0) alertas.push(`A soma do quadro difere do total declarado em R$ ${diferenca.toFixed(2).replace('.', ',')}. Não corrigir silenciosamente o laudo.`);
  if (!observacoes.trim()) alertas.push('Observações não identificadas. Conferir o PDF antes de concluir a análise.');
  return { observacoes, recomendacoes, somaQuadro, somaCorrigida, correcoes, leituraCompleta, totalDeclarado, diferenca, quantidadeDeclarada, alertas };
}
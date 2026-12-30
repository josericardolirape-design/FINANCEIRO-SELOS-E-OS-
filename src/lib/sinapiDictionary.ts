import type {
  MorarBemUnit,
  RoomEnvironment,
  SinapiPriceEntry,
  WcChecklistState,
} from '../types';

export const TETO_ORCAMENTO_MORAR_BEM = 16200.0;

export const DICIONARIO_SINAPI_PE: Record<
  string,
  { desc: string; grupo: string; und: string; unit: number }
> = {
  '87247': {
    desc: 'REVESTIMENTO CERÂMICO PARA PISO COM PLACAS TIPO ESMALTADA 35X35 CM APLICADA EM AMBIENTES DE ÁREA ENTRE 5M2 E 10 M2. AF_02/2023_PE',
    grupo: 'PISOS E REVESTIMENTOS',
    und: 'M²',
    unit: 75.37,
  },
  '87251': {
    desc: 'REVESTIMENTO CERÂMICO PARA PISO COM PLACAS TIPO ESMALTADA EXTRA 35X35 CM',
    grupo: 'PISOS E REVESTIMENTOS',
    und: 'M²',
    unit: 58.45,
  },
  '96111': {
    desc: 'FORRO EM RÉGUAS DE PVC, FRISADO, PARA AMBIENTES RESIDENCIAIS, INCLUSIVE ESTRUTURA DE FIXAÇÃO E ACABAMENTOS',
    grupo: 'FORROS E COBERTURA',
    und: 'M²',
    unit: 54.8,
  },
  '87265': {
    desc: 'REVESTIMENTO CERÂMICO PARA PAREDES COM PLACAS TIPO ESMALTADA 20X20 CM',
    grupo: 'PISOS E REVESTIMENTOS',
    und: 'M²',
    unit: 64.2,
  },
  '87271': {
    desc: 'RODAPÉ CERÂMICO DE 7CM DE ALTURA COM PLACAS TIPO ESMALTADA EXTRA',
    grupo: 'PISOS E REVESTIMENTOS',
    und: 'M',
    unit: 14.8,
  },
  '87241': {
    desc: 'CONTRAPISO EM ARGAMASSA TRAÇO 1:4 (CIMENTO E AREIA), ESP. 3CM',
    grupo: 'PISOS E REVESTIMENTOS',
    und: 'M²',
    unit: 39.9,
  },
  '87535': {
    desc: 'EMBOÇO / REBOCO INTERNO PARA RECEBIMENTO DE PINTURA, ESPESSURA 15MM',
    grupo: 'PAREDES E REVESTIMENTOS',
    und: 'M²',
    unit: 36.8,
  },
  '87529': {
    desc: 'EMBOÇO OU MASSA ÚNICA EM ARGAMASSA TRAÇO 1:2:8, APLICADA MANUALMENTE',
    grupo: 'PAREDES E REVESTIMENTOS',
    und: 'M²',
    unit: 42.15,
  },
  '87775': {
    desc: 'EMBOÇO OU MASSA ÚNICA EM ARGAMASSA PARA FACHADAS E PAREDES EXTERNAS',
    grupo: 'PAREDES E REVESTIMENTOS',
    und: 'M²',
    unit: 68.64,
  },
  '87878': {
    desc: 'CHAPISCO APLICADO EM ALVENARIA COM COLHER DE PEDREIRO',
    grupo: 'PAREDES E REVESTIMENTOS',
    und: 'M²',
    unit: 9.65,
  },
  '87905': {
    desc: 'CHAPISCO APLICADO EM ALVENARIA COM ROLO OU COLHER DE PEDREIRO',
    grupo: 'PAREDES E REVESTIMENTOS',
    und: 'M²',
    unit: 9.44,
  },
  '88484': {
    desc: 'APLICAÇÃO DE FUNDO SELADOR ACRÍLICO EM PAREDES, UMA DEMÃO',
    grupo: 'PINTURA',
    und: 'M²',
    unit: 7.4,
  },
  '88485': {
    desc: 'APLICAÇÃO DE FUNDO SELADOR ACRÍLICO EM PAREDES, UMA DEMÃO',
    grupo: 'PINTURA',
    und: 'M²',
    unit: 7.4,
  },
  '88489': {
    desc: 'APLICAÇÃO MANUAL DE PINTURA COM TINTA LÁTEX ACRÍLICA EM PAREDES, DUAS DEMÃOS',
    grupo: 'PINTURA',
    und: 'M²',
    unit: 18.75,
  },
  '88497': {
    desc: 'APLICAÇÃO DE MASSA CORRIDA / ACRÍLICA EM PAREDES INTERNAS, DUAS DEMÃOS',
    grupo: 'PINTURA',
    und: 'M²',
    unit: 21.3,
  },
  '88411': {
    desc: 'APLICAÇÃO MANUAL DE MASSA CORRIDA ACRÍLICA EM PAREDES, DUAS DEMÃOS',
    grupo: 'PINTURA',
    und: 'M²',
    unit: 21.3,
  },
  '86888': {
    desc: 'VASO SANITÁRIO SIFONADO COM CAIXA ACOPLADA LOUÇA BRANCA, INCLUSO ENGATE FLEXÍVEL',
    grupo: 'INSTALAÇÕES SANITÁRIAS / WC',
    und: 'UN',
    unit: 520.4,
  },
  '86889': {
    desc: 'LAVATÓRIO LOUÇA BRANCA COM COLUNA SUSPENSA, TORNEIRA CROMADA E SIFÃO PVC',
    grupo: 'INSTALAÇÕES SANITÁRIAS / WC',
    und: 'UN',
    unit: 310.5,
  },
  '86906': {
    desc: 'CHUVEIRO ELÉTRICO COMUM CORPO PLÁSTICO, TIPO DUCHA, INCLUSO BRAÇO E INSTALAÇÃO',
    grupo: 'INSTALAÇÕES SANITÁRIAS / WC',
    und: 'UN',
    unit: 115.0,
  },
  '86931': {
    desc: 'KIT ACESSÓRIOS PARA BANHEIRO EM METAL CROMADO 5 PEÇAS (PAPELEIRA, SABONETEIRA, CABIDE, PORTA TOALHA)',
    grupo: 'INSTALAÇÕES SANITÁRIAS / WC',
    und: 'CJ',
    unit: 145.2,
  },
  '89356': {
    desc: 'PONTO DE ÁGUA FRIA PVC SOLDÁVEL DN 25MM COM CONEXÕES E REGISTRO',
    grupo: 'INSTALAÇÕES HIDROSSANITÁRIAS',
    und: 'UN',
    unit: 95.0,
  },
  '89707': {
    desc: 'RALO SIFONADO CÔNICO PVC DN 100 X 40 MM COM GRELHA REDONDA BRANCA',
    grupo: 'INSTALAÇÕES SANITÁRIAS / WC',
    und: 'UN',
    unit: 48.7,
  },
  '89714': {
    desc: 'TUBO PVC RIGIDO SOLDAVEL ESGOTO DN 100 MM INSTALADO EM RAMAL DE DESCARGA',
    grupo: 'INSTALAÇÕES SANITÁRIAS / WC',
    und: 'M',
    unit: 38.6,
  },
  '90447': {
    desc: 'TUBULAÇÃO DE ESGOTO EM PVC DN 40MM COM CONEXÕES',
    grupo: 'INSTALAÇÕES HIDROSSANITÁRIAS',
    und: 'M',
    unit: 38.5,
  },
  '97647': {
    desc: 'REMOÇÃO DE TELHAS DE FIBROCIMENTO OU CERÂMICA DE FORMA MANUAL',
    grupo: 'COBERTURAS E TELHADOS',
    und: 'M²',
    unit: 4.2,
  },
  '97650': {
    desc: 'REMOÇÃO DE TRAMA DE MADEIRA PARA COBERTURA',
    grupo: 'COBERTURAS E TELHADOS',
    und: 'M²',
    unit: 9.09,
  },
  '92543': {
    desc: 'TRAMA DE MADEIRA COMPOSTA POR TERÇAS PARA TELHADOS',
    grupo: 'COBERTURAS E TELHADOS',
    und: 'M²',
    unit: 28.41,
  },
  '94210': {
    desc: 'TELHAMENTO COM TELHA ONDULADA DE FIBROCIMENTO E=6MM',
    grupo: 'COBERTURAS E TELHADOS',
    und: 'M²',
    unit: 68.9,
  },
  '94213': {
    desc: 'TELHAMENTO COM TELHA FIBROCIMENTO ONDULADA E = 6 MM, COM FIXAÇÃO INCLUSA',
    grupo: 'COBERTURAS E TELHADOS',
    und: 'M²',
    unit: 68.9,
  },
  '94223': {
    desc: 'CUMEEIRA PARA TELHA DE FIBROCIMENTO ONDULADA',
    grupo: 'COBERTURAS E TELHADOS',
    und: 'M',
    unit: 113.48,
  },
  '98557': {
    desc: 'IMPERMEABILIZAÇÃO DE SUPERFÍCIE COM MANTA ASFÁLTICA ELABORADA COM ASFALTO POLÍMERO ELASTOMÉRICO',
    grupo: 'COBERTURA E IMPERMEABILIZAÇÃO',
    und: 'M²',
    unit: 89.2,
  },
  '93654': {
    desc: 'DISJUNTOR MONOPOLAR TIPO DIN, CORRENTE NOMINAL DE 10A A 32A',
    grupo: 'INSTALAÇÕES ELÉTRICAS',
    und: 'UN',
    unit: 17.5,
  },
  '93656': {
    desc: 'DISJUNTOR MONOPOLAR TIPO DIN, CORRENTE NOMINAL DE 40A A 50A',
    grupo: 'INSTALAÇÕES ELÉTRICAS',
    und: 'UN',
    unit: 19.13,
  },
  '93658': {
    desc: 'DISJUNTOR TRIPOLAR TIPO DIN, CORRENTE NOMINAL DE 10A A 50A',
    grupo: 'INSTALAÇÕES ELÉTRICAS',
    und: 'UN',
    unit: 30.16,
  },
  '91924': {
    desc: 'CABO DE COBRE FLEXÍVEL ISOLADO, 1,5 MM², ANTI-CHAMA 450/750V',
    grupo: 'INSTALAÇÕES ELÉTRICAS',
    und: 'M',
    unit: 3.6,
  },
  '91925': {
    desc: 'CABO DE COBRE FLEXÍVEL ISOLADO, 2,5 MM², ANTI-CHAMA 450/750V',
    grupo: 'INSTALAÇÕES ELÉTRICAS',
    und: 'M',
    unit: 5.2,
  },
  '91928': {
    desc: 'CABO DE COBRE FLEXÍVEL ISOLADO, 4,0 MM², ANTI-CHAMA 450/750V',
    grupo: 'INSTALAÇÕES ELÉTRICAS',
    und: 'M',
    unit: 8.1,
  },
  '91926': {
    desc: 'INTERRUPTOR SIMPLES (1 MÓDULO) COM PLACA 4X2 - FORNECIMENTO E INSTALAÇÃO',
    grupo: 'INSTALAÇÕES ELÉTRICAS',
    und: 'UN',
    unit: 28.5,
  },
  '91937': {
    desc: 'TOMADA 2P+T 10A COM PLACA 4X2 - FORNECIMENTO E INSTALAÇÃO',
    grupo: 'INSTALAÇÕES ELÉTRICAS',
    und: 'UN',
    unit: 32.1,
  },
  '91959': {
    desc: 'INTERRUPTOR SIMPLES (2 MÓDULOS), 10A/250V, COM PLACA',
    grupo: 'INSTALAÇÕES ELÉTRICAS',
    und: 'UN',
    unit: 52.31,
  },
  '97588': {
    desc: 'LUMINÁRIA TIPO PLAFON COM LÂMPADA LED 12W SOBREPOR',
    grupo: 'INSTALAÇÕES ELÉTRICAS',
    und: 'UN',
    unit: 45.0,
  },
  '101876': {
    desc: 'QUADRO DE DISTRIBUIÇÃO DE ENERGIA EM PVC, DE EMBUTIR, PARA ATÉ 12 DISJUNTORES',
    grupo: 'INSTALAÇÕES ELÉTRICAS',
    und: 'UN',
    unit: 126.93,
  },
  '100849': {
    desc: 'ASSENTO SANITÁRIO CONVENCIONAL - FORNECIMENTO E INSTALAÇÃO',
    grupo: 'INSTALAÇÕES HIDROSSANITÁRIAS',
    und: 'UN',
    unit: 39.32,
  },
  '100701': {
    desc: 'GRADE DE FERRO PARA JANELA OU FECHAMENTO EM PERFIS TUBULARES DE AÇO INCLUSO FIXAÇÃO EM ALVENARIA',
    grupo: 'ESQUADRIAS E ELEMENTOS DE FERRO',
    und: 'M²',
    unit: 218.4,
  },
  '99861': {
    desc: 'GRADIL DE PROTEÇÃO EM BARRA CHATA DE FERRO / AÇO COM PINTURA ANTICORROSIVA E ESMALTE SINTÉTICO',
    grupo: 'ESQUADRIAS E ELEMENTOS DE FERRO',
    und: 'M²',
    unit: 245.8,
  },
  '100860': {
    desc: 'GRADE DE PROTEÇÃO DE FERRO TUBULAR/BARRA CHATA COM PINTURA ANTICORROSIVA',
    grupo: 'ESQUADRIAS E ELEMENTOS DE FERRO',
    und: 'M²',
    unit: 218.4,
  },
  '90842': {
    desc: 'PORTA LISA DE MADEIRA PARA INTERIOR COM FECHADURA E DOBRADIÇAS 70X210 CM COMPLETA',
    grupo: 'ESQUADRIAS E PORTAS',
    und: 'UN',
    unit: 420.0,
  },
  '90844': {
    desc: 'PORTA LISA DE MADEIRA PARA INTERIOR COM FECHADURA TIPO BANHEIRO 60X210 CM COMPLETA',
    grupo: 'ESQUADRIAS E PORTAS',
    und: 'UN',
    unit: 395.0,
  },
  '91316': {
    desc: 'JANELA DE ALUMÍNIO DE CORRER 2 FOLHAS COM VIDRO 100X120 CM',
    grupo: 'ESQUADRIAS E PORTAS',
    und: 'M²',
    unit: 340.0,
  },
  'COMP.11': {
    desc: 'FACHADA - PLACA DE IDENTIFICAÇÃO EM ACRÍLICO COM IMPRESSÃO DIGITAL DO PROGRAMA MORAR BEM PE',
    grupo: 'ELEMENTOS COMPLEMENTARES',
    und: 'UN',
    unit: 26.49,
  },
  'COMP.10': {
    desc: 'TRANSPORTE HORIZONTAL MANUAL DE MATERIAIS DE CONSTRUÇÃO ATÉ 30 METROS EM CANTEIRO DE OBRA',
    grupo: 'TRANSPORTES E LOGÍSTICA',
    und: 'UN',
    unit: 51.0,
  },
};

export const LISTA_AMBIENTES_PADRAO = [
  'SALA DE ESTAR / JANTAR',
  'QUARTO 01 (PRINCIPAL)',
  'QUARTO 02',
  'COZINHA',
  'BANHEIRO / WC',
  'ÁREA DE SERVIÇO',
  'ÁREA EXTERNA / FACHADA',
  'GERAL DA UH',
];

export function criarSinapiBancoInicial(): Record<string, SinapiPriceEntry> {
  const banco: Record<string, SinapiPriceEntry> = {};
  for (const [codigo, info] of Object.entries(DICIONARIO_SINAPI_PE)) {
    banco[codigo] = {
      codigo,
      categoria: info.grupo,
      descricao: info.desc,
      unidade: info.und,
      precoUnitario: info.unit,
      ocorrencias: 1,
      laudos: ['SINAPI PE Base'],
    };
  }
  return banco;
}

export function recalcularMetricasAmbiente(
  largura: number,
  comprimento: number,
  peDireito: number
) {
  const L = Math.max(0, Number(largura) || 0);
  const C = Math.max(0, Number(comprimento) || 0);
  const H = Math.max(2.0, Number(peDireito) || 2.7);
  const areaM2 = Number((L * C).toFixed(2));
  const perimetro = 2 * (L + C);
  // Desconto médio de vãos (~12% porta/janela)
  const rebocoM2 = Number((perimetro * H * 0.88).toFixed(2));
  const pinturaM2 = rebocoM2;
  const rodapeM = Number(Math.max(0, perimetro - 0.8).toFixed(2));
  return { areaM2, rebocoM2, pinturaM2, rodapeM };
}

export function criarAmbientesPadraoUh(): RoomEnvironment[] {
  const base: Array<Omit<RoomEnvironment, 'id' | 'areaM2' | 'rebocoM2' | 'pinturaM2' | 'rodapeM'>> = [
    {
      nome: 'SALA DE ESTAR / JANTAR',
      largura: 3.2,
      comprimento: 3.5,
      peDireito: 2.7,
      ehBanheiro: false,
      pontosLuz: 1,
      interruptores: 1,
      tomadas10a: 3,
      tomadas20a: 0,
      pontoChuveiro: 0,
      distanciaQdcM: 2.5,
    },
    {
      nome: 'QUARTO 01 (PRINCIPAL)',
      largura: 2.8,
      comprimento: 3.2,
      peDireito: 2.7,
      ehBanheiro: false,
      pontosLuz: 1,
      interruptores: 1,
      tomadas10a: 3,
      tomadas20a: 0,
      pontoChuveiro: 0,
      distanciaQdcM: 5.5,
    },
    {
      nome: 'QUARTO 02',
      largura: 2.8,
      comprimento: 3.0,
      peDireito: 2.7,
      ehBanheiro: false,
      pontosLuz: 1,
      interruptores: 1,
      tomadas10a: 2,
      tomadas20a: 0,
      pontoChuveiro: 0,
      distanciaQdcM: 6.2,
    },
    {
      nome: 'COZINHA',
      largura: 2.2,
      comprimento: 2.6,
      peDireito: 2.7,
      ehBanheiro: false,
      pontosLuz: 1,
      interruptores: 1,
      tomadas10a: 2,
      tomadas20a: 2,
      pontoChuveiro: 0,
      distanciaQdcM: 4.5,
    },
    {
      nome: 'BANHEIRO / WC',
      largura: 1.4,
      comprimento: 2.0,
      peDireito: 2.7,
      ehBanheiro: true,
      pontosLuz: 1,
      interruptores: 1,
      tomadas10a: 1,
      tomadas20a: 0,
      pontoChuveiro: 1,
      distanciaQdcM: 5.0,
    },
    {
      nome: 'ÁREA DE SERVIÇO',
      largura: 1.5,
      comprimento: 2.2,
      peDireito: 2.7,
      ehBanheiro: false,
      pontosLuz: 1,
      interruptores: 1,
      tomadas10a: 1,
      tomadas20a: 1,
      pontoChuveiro: 0,
      distanciaQdcM: 6.8,
    },
  ];

  return base.map((amb, idx) => {
    const m = recalcularMetricasAmbiente(amb.largura, amb.comprimento, amb.peDireito);
    return {
      ...amb,
      ...m,
      id: `amb-${idx + 1}-${amb.ehBanheiro ? 'wc' : 'r'}`,
    };
  });
}

export type WcStatusBinario = 'conforme' | 'ausente';

export function classificarStatusWcBinario(
  status?: string | null
): WcStatusBinario {
  if (
    status === 'existente_com_reforma' ||
    status === 'atendido_complemento' ||
    status === 'concluido' ||
    status === 'conforme'
  ) {
    return 'conforme';
  }
  return 'ausente';
}

export const WC_CHECKLIST_ITEMS: Array<{
  key: keyof WcChecklistState;
  label: string;
  sinapi: string;
  precoRef: number;
}> = [
  { key: 'vasoAcoplado', label: 'Vaso sanitário com caixa acoplada', sinapi: '86888', precoRef: 520.4 },
  { key: 'lavatorio', label: 'Lavatório com coluna, torneira e sifão', sinapi: '86889', precoRef: 310.5 },
  { key: 'chuveiroEletrico', label: 'Chuveiro elétrico com braço', sinapi: '86906', precoRef: 115.0 },
  { key: 'kitAcessorios', label: 'Kit acessórios 5 peças', sinapi: '86931', precoRef: 145.2 },
  { key: 'assentoSanitario', label: 'Assento sanitário convencional', sinapi: '100849', precoRef: 39.32 },
  { key: 'raloSifonado', label: 'Ralo sifonado PVC 100x40mm', sinapi: '89707', precoRef: 48.7 },
  { key: 'esgoto100mm', label: 'Tubo esgoto PVC DN 100mm', sinapi: '89714', precoRef: 38.6 },
  { key: 'pontoAguaFria', label: 'Ponto água fria PVC DN 25mm', sinapi: '89356', precoRef: 95.0 },
  { key: 'revestimentoPiso', label: 'Piso cerâmico esmaltado 35x35', sinapi: '87247', precoRef: 75.37 },
  { key: 'revestimentoParede', label: 'Revestimento parede 20x20', sinapi: '87265', precoRef: 64.2 },
  { key: 'portaWc60', label: 'Porta madeira banheiro 60x210', sinapi: '90844', precoRef: 395.0 },
  { key: 'circuitoEletrico4mm', label: 'Circuito elétrico chuveiro 4mm²', sinapi: '91928', precoRef: 8.1 },
];

export function criarChecklistWcVazio(): WcChecklistState {
  return {
    vasoAcoplado: false,
    lavatorio: false,
    chuveiroEletrico: false,
    kitAcessorios: false,
    raloSifonado: false,
    esgoto100mm: false,
    pontoAguaFria: false,
    assentoSanitario: false,
    revestimentoPiso: false,
    revestimentoParede: false,
    portaWc60: false,
    circuitoEletrico4mm: false,
  };
}

/**
 * Normaliza o identificador do Selo para ser usado como chave do banco SINAPI por Selo.
 * Ex: "QA" -> "A", "Selo A" -> "A", "QD B" -> "B", "C" -> "C".
 */
export function normalizarChaveSelo(raw: string): string {
  const s = String(raw || '')
    .normalize('NFKD')
    .replace(/[\u0300-\u036f]/g, '')
    .toUpperCase()
    .replace(/\b(SELO|QUADRA|QD)\b/g, '')
    .replace(/[^A-Z0-9]/g, '')
    .trim();
  if (!s) return 'GERAL';
  const normalized = s.replace(/^Q(?=[A-Z0-9])/, '') || s;
  return normalized.match(/^([A-Z]+)\d+$/)?.[1] || normalized;
}

/**
 * Cada CPF tem seu Selo: busca o Selo correspondente ao CPF já cadastrado nas UHs.
 */
export function resolverSeloPorCpf(
  units: MorarBemUnit[],
  cpf: string
): string {
  const digits = String(cpf || '').replace(/\D/g, '');
  if (digits.length !== 11) return '';
  const found = units.find((u) => u.cabecalho.cpfLimpo === digits);
  return found ? normalizarChaveSelo(found.cabecalho.selo || found.cabecalho.quadra) : '';
}

/**
 * Retorna um dicionário SINAPI escopado para o Selo informado:
 * os preços unitários definidos para AQUELE Selo têm prioridade absoluta
 * sobre a tabela de referência global, mesmo quando a descrição é idêntica.
 */
const sinapiMergeCache = new WeakMap<
  Record<string, SinapiPriceEntry>,
  WeakMap<Record<string, SinapiPriceEntry>, Record<string, SinapiPriceEntry>>
>();

export function obterBancoSinapiPorSelo(
  sinapiPorSelo: Record<string, Record<string, SinapiPriceEntry>> | undefined,
  sinapiGlobal: Record<string, SinapiPriceEntry>,
  seloRaw: string
): Record<string, SinapiPriceEntry> {
  const key = normalizarChaveSelo(seloRaw);
  const bucket = sinapiPorSelo?.[key];
  if (!bucket || Object.keys(bucket).length === 0) {
    return sinapiGlobal;
  }
  let inner = sinapiMergeCache.get(sinapiGlobal);
  if (!inner) {
    inner = new WeakMap();
    sinapiMergeCache.set(sinapiGlobal, inner);
  }
  const cached = inner.get(bucket);
  if (cached) return cached;
  const merged = {
    ...sinapiGlobal,
    ...bucket,
  };
  inner.set(bucket, merged);
  return merged;
}

/**
 * Busca o preço unitário de um código SINAPI respeitando exclusivamente o Selo correspondente.
 */
export function obterPrecoSinapiPorSelo(
  sinapiPorSelo: Record<string, Record<string, SinapiPriceEntry>> | undefined,
  sinapiGlobal: Record<string, SinapiPriceEntry>,
  seloRaw: string,
  codigo: string,
  fallback = 0
): number {
  const key = normalizarChaveSelo(seloRaw);
  const seloPrice = sinapiPorSelo?.[key]?.[codigo]?.precoUnitario;
  if (typeof seloPrice === 'number' && seloPrice > 0) return seloPrice;
  const globalPrice = sinapiGlobal?.[codigo]?.precoUnitario;
  if (typeof globalPrice === 'number' && globalPrice > 0) return globalPrice;
  return fallback;
}

/**
 * Mescla novos preços extraídos de um laudo apenas no bucket do Selo correspondente,
 * preservando intactos os preços unitários de outros Selos.
 */
export function mesclarPrecosNoBancoPorSelo(
  sinapiPorSeloAtual: Record<string, Record<string, SinapiPriceEntry>> | undefined,
  seloRaw: string,
  novosPrecos: SinapiPriceEntry[]
): Record<string, Record<string, SinapiPriceEntry>> {
  const key = normalizarChaveSelo(seloRaw);
  const next: Record<string, Record<string, SinapiPriceEntry>> = {
    ...(sinapiPorSeloAtual || {}),
  };
  const bucket: Record<string, SinapiPriceEntry> = { ...(next[key] || {}) };

  for (const p of novosPrecos) {
    if (!p.codigo || p.codigo === '-' || p.precoUnitario <= 0) continue;
    const prev = bucket[p.codigo];
    bucket[p.codigo] = {
      ...p,
      selo: key,
      ocorrencias: (prev?.ocorrencias || 0) + 1,
      laudos: Array.from(new Set([...(prev?.laudos || []), ...p.laudos])),
    };
  }

  next[key] = bucket;
  return next;
}

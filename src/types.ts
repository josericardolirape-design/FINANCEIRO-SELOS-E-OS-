export type AppRoute =
  | 'dashboard'
  | 'biblioteca'
  | 'auditoria'
  | 'poligonais'
  | 'cruzamento'
  | 'quantitativos'
  | 'relatorios'
  | 'sync';

export type SelosStatusCategory = 'concluida' | 'em_andamento' | 'a_iniciar' | 'vazio';

export interface SelosRecord {
  id: string;
  municipio: string;
  nucleo: string;
  poligonal: string;
  quadra: string;
  uh: string;
  quadraUh: string; // Concatenação Coluna E + G
  valorOrcado: number; // Coluna E
  valorMedido: number; // Coluna F
  // Coluna G (SALDO) = valorOrcado - valorMedido
  // Coluna H (% Medição) = valorOrcado > 0 ? valorMedido / valorOrcado : 0
  analiseRaw: string; // Coluna K Original (em branco quando traço/vazio)
  statusCategory: SelosStatusCategory;
  // Campos da aba Valores_Detalhados (19 colunas)
  colHOriginal: string;
  beneficiario: string;
  saldoExecutar: number;
  retencaoTecnica: number;
  valorLiquido: number;
  boletimMedicao: string;
  notaFiscal: string;
  dataLiquidacao: string;
  situacaoPagamento: string;
  dataExecucao: string;
  observacoes: string;
  cpfLimpo?: string;
  valorPago?: number;
  morarBemId?: string;
  updatedAt: string;
}

export interface ServiceItem {
  id: string;
  codigoSinapi: string;
  categoria: string;
  descricao: string;
  unidade: string;
  quantidade: number;
  valorUnitario: number;
  valorTotal: number;
}

export interface ComplementItem extends ServiceItem {
  ambiente: string;
  motivoAdicao: string;
  incluir: boolean;
  tipo?: 'adicao' | 'supressao';
}

export interface RoomEnvironment {
  id: string;
  nome: string;
  largura: number;
  comprimento: number;
  peDireito: number;
  areaM2: number;
  rebocoM2: number;
  pinturaM2: number;
  rodapeM: number;
  ehBanheiro: boolean;
  // Variáveis para cálculo de fios elétricos baseado no croqui
  pontosLuz: number;
  interruptores: number;
  tomadas10a: number;
  tomadas20a: number;
  pontoChuveiro: number;
  distanciaQdcM: number;
}

export type WcDiagnosticStatus =
  | 'ausente'
  | 'existente_sem_reforma'
  | 'existente_com_reforma'
  | 'atendido_complemento'
  | 'concluido';

export interface MorarBemHeader {
  selo: string;
  poligonal: string;
  setor: string;
  quadra: string;
  unidadeHabitacional: string;
  proprietario: string;
  cpf: string;
  cpfLimpo: string;
  rg: string;
  telefone: string;
  bairro: string;
  cidade: string;
  estado: string;
  endereco: string;
  cep: string;
  diagnosticoInicial: string;
  diagnosticoWc: WcDiagnosticStatus;
  valorTotalLaudo: number;
  auditoriaReconciliacao: string;
}

export interface MorarBemUnit {
  id: string;
  nomeArquivoPdf?: string;
  leituraPdf?: {
    observacoes: string;
    paginaObservacoes: number | null;
    quantidadeDeclarada: number | null;
    totalDeclarado: number;
    dataVisita?: string;
    valorExtras?: number;
    valorAditivos?: number;
    servicosExtrasCount?: number;
    servicosAditivosCount?: number;
  };
  cabecalho: MorarBemHeader;
  itens: ServiceItem[];
  complementos: ComplementItem[];
  ambientes: RoomEnvironment[];
  limiteOrcamento: number; // Padrão R$ 16.000,00
  valorOriginal: number;
  saldoInicial: number;
  fiosPlanilha?: {
    m15: number;
    m25: number;
    m40: number;
    totalM: number;
    custoTotal: number;
    unit15: number;
    unit25: number;
    unit40: number;
    custo15: number;
    custo25: number;
    custo40: number;
    remocaoM: number;
    eletrodutoM: number;
    arquivo: string;
    updatedAt: string;
  };
  croquiOcr?: {
    peDireito?: number;
    areaTotalM2?: number;
    cotasCm: number[];
    comodosDetectados: Array<{
      nome: string;
      areaM2: number;
      ehBanheiro: boolean;
      largura?: number;
      comprimento?: number;
    }>;
    rawText: string;
    ocrAt: string;
  };
  wcAnaliseExcel?: WcExcelAnalysis;
  osExcelSnapshot?: OsExcelSnapshot;
  valorPago?: number;
  dataPagamento?: string;
  createdAt: string;
  updatedAt: string;
}

export type OsServiceCategory =
  | 'fachada'
  | 'eletrica'
  | 'coberta'
  | 'reboco'
  | 'ceramica_wc'
  | 'ceramica_casa'
  | 'forro'
  | 'pintura'
  | 'esquadrias'
  | 'hidraulica_wc'
  | 'outros';

export interface OsExcelSnapshot {
  arquivo: string;
  cpfLimpo: string;
  seloUh: string;
  proprietario: string;
  laudo?: string;
  dataVisita?: string;
  municipio?: string;
  nucleo?: string;
  poligonal?: string;
  setor?: string;
  quadra?: string;
  unidade?: string;
  lote?: string;
  cabecalhoLinha3?: boolean;
  totalReportado: number;
  totalCalculado: number;
  erroSoma: number;
  itens: ServiceItem[];
  updatedAt: string;
}

export interface WcServiceSummaryItem {
  codigoSinapi: string;
  descricao: string;
  categoria: string;
  unidade: string;
  quantidade: number;
  valorTotal: number;
  tipo: 'ceramica_piso' | 'ceramica_parede' | 'ceramica_outro' | 'outro_wc';
  tag?: string;
  origem: 'pdf' | 'excel';
}

export interface WcExcelAnalysis {
  arquivo: string;
  temCeramicaWc: boolean;
  areaCeramicaPisoM2: number;
  areaCeramicaParedeM2: number;
  valorCeramicaWc: number;
  outrosServicosTags: string[];
  itensCeramica: WcServiceSummaryItem[];
  itensOutrosWc: WcServiceSummaryItem[];
  valorTotalWc: number;
  updatedAt: string;
}

export interface SinapiPriceEntry {
  codigo: string;
  selo?: string;
  categoria: string;
  descricao: string;
  unidade: string;
  precoUnitario: number;
  ocorrencias: number;
  laudos: string[];
}

export interface WireFormulaParams {
  // Fatores geométricos de rota em eletroduto
  fatorRotaHorizontal: number; // Padrão 1.28
  fatorPerimetroComodo: number; // Fração do perímetro do cômodo percorrida por circuito (padrão 0.45)
  // Alturas padrão de instalação (m)
  alturaInterruptor: number; // 1.10m
  alturaTomadaBaixa: number; // 0.30m
  alturaTomadaMedia: number; // 1.20m (cozinha/WC/serviço)
  alturaChuveiro: number; // 2.10m
  folgaPontoM: number; // 0.35m por ponto/caixa
  reservaQdcM: number; // 1.50m por circuito no QDC
  // Perdas e emendas (%)
  fatorPerdaPct: number; // 8%
  // Condutores por trecho (fase+neutro+retorno / fase+neutro+terra)
  condutoresIluminacao: number; // 2.5 média (fase+neutro+retorno parcial)
  condutoresTomada: number; // 3 (fase+neutro+terra)
  condutoresChuveiro: number; // 3 (fase+neutro+terra)
  // Fatores de calibração histórica aprendidos: M_cal = M_teo * K + b
  k15: number;
  b15: number;
  k25: number;
  b25: number;
  k40: number;
  b40: number;
  // Preço médio por metro (opcional para impacto financeiro R$)
  precoMetro15: number;
  precoMetro25: number;
  precoMetro40: number;
  ultimaCalibracao?: string;
}

export interface WireMeasurement {
  id: string;
  seloUh: string;
  nucleo: string;
  municipio: string;
  morarBemId?: string;
  data: string;
  areaTotalM2: number;
  qtdComodos: number;
  pontosLuz: number;
  tomadasTotal: number;
  temChuveiro: boolean;
  // Orçado inicial (planilha / laudo) em metros
  orcado15: number;
  orcado25: number;
  orcado40: number;
  // Calculado pela fórmula teórica (antes da calibração) em metros
  teorico15: number;
  teorico25: number;
  teorico40: number;
  // Executado real medido em obra (para calibração!)
  executado15: number;
  executado25: number;
  executado40: number;
  observacao: string;
  isSample?: boolean;
  updatedAt: string;
}

export interface WcChecklistState {
  vasoAcoplado: boolean; // 86888
  lavatorio: boolean; // 86889
  chuveiroEletrico: boolean; // 86906
  kitAcessorios: boolean; // 86931
  raloSifonado: boolean; // 89707
  esgoto100mm: boolean; // 89714
  pontoAguaFria: boolean; // 89356
  assentoSanitario: boolean; // 100849
  revestimentoPiso: boolean; // 87247
  revestimentoParede: boolean; // 87265
  portaWc60: boolean; // 90844
  circuitoEletrico4mm: boolean; // TUE chuveiro
}

export interface WcSurveyRecord {
  id: string;
  seloUh: string;
  beneficiario: string;
  cpf?: string;
  municipio: string;
  nucleo: string;
  poligonal: string;
  morarBemId?: string;
  status: WcDiagnosticStatus;
  larguraM: number;
  comprimentoM: number;
  peDireitoM: number;
  hidraulicaOk: boolean;
  eletricaChuveiroOk: boolean;
  checklist: WcChecklistState;
  tecnico: string;
  dataVistoria: string;
  observacoes: string;
  updatedAt: string;
}

export interface PoligonalRecord {
  id: string;
  nome: string; // Ex.: "Mustardinha Pol 1"
  fiscais: string[]; // Equipe de supervisão (2 ou mais fiscais)
  uhsAutorizadas: number; // Quantidade de UH / selos autorizada a executar
  observacoes?: string;
  updatedAt: string;
}

export interface AppDatabase {
  schemaVersion: number;
  lastModified: string;
  tetoPrograma: number;
  selosRecords: SelosRecord[];
  morarBemUnits: MorarBemUnit[];
  sinapiBanco: Record<string, SinapiPriceEntry>;
  sinapiPorSelo: Record<string, Record<string, SinapiPriceEntry>>;
  wireFormula: WireFormulaParams;
  wireMeasurements: WireMeasurement[];
  wcSurveys: WcSurveyRecord[];
  poligonais?: PoligonalRecord[];
}

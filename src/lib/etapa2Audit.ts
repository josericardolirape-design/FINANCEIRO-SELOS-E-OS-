import type { MorarBemUnit, ServiceItem } from '../types';
import { round2, round4, type PreExecAuditRow } from './preExecAudit';

function norm(raw?: string | null): string {
  return String(raw || '')
    .normalize('NFKD')
    .replace(/[\u0300-\u036f]/g, '')
    .toUpperCase()
    .replace(/\s+/g, ' ')
    .trim();
}

export interface CroquiAreaComparisonRow {
  id: string;
  label: string;
  unidade: string;
  croquiQtd: number | null;
  orcadoQtd: number;
  diferenca: number | null;
  status: 'OK' | 'DIVERGENTE' | 'SEM_COTA';
  detalhe: string;
}

export interface CroquiRoomSummary {
  nome: string;
  areaM2: number;
  rebocoM2: number;
  pinturaM2: number;
  ehBanheiro: boolean;
}

export type WcVerdict = 'SIM' | 'NAO' | 'RECUSADO_PELO_MORADOR';

export interface WcComponentStatus {
  id: 'hidraulica' | 'ceramica' | 'porta_sanfonada' | 'forro_pvc';
  label: string;
  presente: boolean;
  itensCount: number;
  valorTotal: number;
}

export interface WcEtapa2Audit {
  veredito: WcVerdict;
  vereditoLabel: 'SIM' | 'NÃO' | 'RECUSADO PELO MORADOR';
  recusaExplicita: boolean;
  economiaPotencial: boolean;
  riscoEstouro: boolean;
  valorTotalWc: number;
  valorEconomiaPotencial: number;
  trechoLiteral: string;
  justificativa: string;
  componentes: WcComponentStatus[];
}

export interface ElectricalItemCheck {
  id: 'fio_15' | 'fio_25' | 'eletroduto' | 'qdc' | 'disjuntor' | 'pontos';
  label: string;
  codigoRef: string;
  unidade: string;
  qtdPdf: number;
  qtdExcel: number;
  valorTotal: number;
  presente: boolean;
}

export type ElectricalVerdict =
  | 'COMPATIVEL'
  | 'RECUSADO_PELO_MORADOR'
  | 'INCOMPLETO'
  | 'ECONOMIA_POTENCIAL';

export interface ElectricalEtapa2Audit {
  veredito: ElectricalVerdict;
  vereditoLabel: string;
  recusaExplicita: boolean;
  comodosQtd: number;
  trechoLiteral: string;
  resumo: string;
  itens: ElectricalItemCheck[];
  valorTotalEletrica: number;
}

export interface Etapa2AuditResult {
  temCroquiExplicito: boolean;
  origemAreas: 'CROQUI_OCR' | 'AMBIENTES_PDF' | 'ESTIMATIVA_PADRAO' | 'SEM_DADOS';
  areaTotalCroquiM2: number | null;
  dimensoesDetectadas: string[];
  comodos: CroquiRoomSummary[];
  areasComparativo: CroquiAreaComparisonRow[];
  wc: WcEtapa2Audit;
  eletrica: ElectricalEtapa2Audit;
}

const WC_REFUSAL_RE =
  /\b(?:banheiro|bwc|wc|sanit[aá]ri[oa]s?|hidr[aá]ulic[ao]s?|lou[cç]as?)[^.;]{0,75}(?:n[aã]o\s+(?:desej|autoriz|aceit|quer|precis|h[aá]|necessit|solicit)|recus|dispens|optou\s+por\s+n[aã]o|bom\s+estado|preservad|sem\s+interven|j[aá]\s+(?:tem|possui|feito|reformad|novo))|(?:n[aã]o\s+(?:desej|autoriz|aceit|quer|precis|h[aá]|solicit)|recus|dispens|sem\s+interven|optou\s+por\s+n[aã]o)[^.;]{0,75}\b(?:banheiro|bwc|wc|sanit[aá]ri[oa]s?|hidr[aá]ulic[ao]s?|lou[cç]as?)\b/i;

const ELEC_REFUSAL_RE =
  /\b(?:el[eé]tric[ao]s?|fia[cç][aã]o|energia|tomadas?|qdc|disjuntor(?:es)?|eletroduto)[^.;]{0,75}(?:n[aã]o\s+(?:desej|autoriz|aceit|quer|precis|h[aá]|necessit|solicit)|recus|dispens|optou\s+por\s+n[aã]o|bom\s+estado|preservad|sem\s+interven|j[aá]\s+(?:tem|possui|feito|reformad|nova))|(?:n[aã]o\s+(?:desej|autoriz|aceit|quer|precis|h[aã]|solicit)|recus|dispens|sem\s+interven|optou\s+por\s+n[aã]o)[^.;]{0,75}\b(?:el[eé]tric[ao]s?|fia[cç][aã]o|energia|tomadas?|qdc|disjuntor(?:es)?|eletroduto)\b/i;

const DIMENSION_RE =
  /\b(\d{1,2}[.,]\d{1,2})\s*[xX×]\s*(\d{1,2}[.,]\d{1,2})\s*m?\b/g;

function extractLiteralExcerpt(text: string, re: RegExp): string {
  const clean = String(text || '').replace(/\s+/g, ' ').trim();
  if (!clean) return '';
  const m = clean.match(re);
  if (!m || m.index === undefined) return '';
  const start = Math.max(0, m.index - 20);
  const end = Math.min(clean.length, m.index + m[0].length + 40);
  return clean.slice(start, end).trim();
}

function sumMatchingQtyAndValue(
  items: ServiceItem[],
  predicate: (ctx: string, cod: string, un: string) => boolean
): { qtd: number; valor: number; count: number } {
  let qtd = 0;
  let valor = 0;
  let count = 0;
  for (const it of items) {
    const cod = String(it.codigoSinapi || '').trim().toUpperCase();
    const un = norm(it.unidade);
    const ctx = norm(`${it.categoria} ${it.descricao}`);
    if (predicate(ctx, cod, un)) {
      qtd = round4(qtd + (Number(it.quantidade) || 0));
      valor = round2(valor + round2(Number(it.valorTotal) || 0));
      count += 1;
    }
  }
  return { qtd, valor, count };
}

function isDefaultTemplateRooms(unit?: MorarBemUnit): boolean {
  if (!unit || !unit.ambientes || unit.ambientes.length === 0) return true;
  // Detecta se os ambientes são apenas o template genérico sem extração real de croqui
  if (unit.croquiOcr && unit.croquiOcr.comodosDetectados.length > 0) return false;
  const totalArea = unit.ambientes.reduce((a, r) => a + (Number(r.areaM2) || 0), 0);
  const hasRealRebocoOrPintura = unit.ambientes.some(
    (r) => (Number(r.rebocoM2) || 0) > 0 || (Number(r.pinturaM2) || 0) > 0
  );
  if (hasRealRebocoOrPintura) return false;
  // Template padrão tem exatamente 4 ambientes somando ~30–40m² com nomes genéricos
  const defaultNames = new Set(['SALA', 'COZINHA', 'QUARTO 01', 'BANHEIRO / WC', 'BANHEIRO']);
  const allDefault =
    unit.ambientes.length <= 5 &&
    unit.ambientes.every((r) => defaultNames.has(norm(r.nome)));
  return allDefault && totalArea > 0;
}

function extractDimensionsFromText(text: string): string[] {
  const found: string[] = [];
  const seen = new Set<string>();
  let m: RegExpExecArray | null;
  DIMENSION_RE.lastIndex = 0;
  while ((m = DIMENSION_RE.exec(text)) !== null && found.length < 8) {
    const a = Number.parseFloat(m[1].replace(',', '.'));
    const b = Number.parseFloat(m[2].replace(',', '.'));
    if (!Number.isFinite(a) || !Number.isFinite(b) || a <= 0.4 || b <= 0.4 || a > 30 || b > 30) {
      continue;
    }
    const label = `${m[1].replace('.', ',')} × ${m[2].replace('.', ',')} m (${round2(a * b).toFixed(2).replace('.', ',')} m²)`;
    if (!seen.has(label)) {
      seen.add(label);
      found.push(label);
    }
  }
  return found;
}

export function buildEtapa2Audit(row: PreExecAuditRow): Etapa2AuditResult {
  const unit = row.unit;
  const pdfItens = row.hasPdf ? unit?.itens || [] : [];
  const excelItens = row.hasExcel ? unit?.osExcelSnapshot?.itens || [] : [];
  const activeItems = pdfItens.length > 0 ? pdfItens : excelItens;

  const obsText = (row.observacoesLiteral || unit?.leituraPdf?.observacoes || '').trim();
  const croquiText = (unit?.croquiOcr?.rawText || '').trim();
  const combinedNarrative = [obsText, croquiText].filter(Boolean).join(' · ');

  // 1) Cômodos e Áreas (Croqui/Ambientes PDF × Quadro Resumido)
  const ocrComodos = unit?.croquiOcr?.comodosDetectados || [];
  const ambList = unit?.ambientes || [];
  const usingOcr = ocrComodos.length > 0;
  const usingRealAmb = !usingOcr && ambList.length > 0 && !isDefaultTemplateRooms(unit);

  const origemAreas: Etapa2AuditResult['origemAreas'] = usingOcr
    ? 'CROQUI_OCR'
    : usingRealAmb
      ? 'AMBIENTES_PDF'
      : ambList.length > 0 && (row.hasPdf || unit?.croquiOcr?.areaTotalM2)
        ? 'ESTIMATIVA_PADRAO'
        : 'SEM_DADOS';

  const temCroquiExplicito =
    usingOcr || usingRealAmb || Boolean(unit?.croquiOcr?.areaTotalM2 && unit.croquiOcr.areaTotalM2 > 0);

  const comodos: CroquiRoomSummary[] = usingOcr
    ? ocrComodos.map((c) => ({
        nome: c.nome,
        areaM2: round2(c.areaM2),
        rebocoM2: 0,
        pinturaM2: 0,
        ehBanheiro: Boolean(c.ehBanheiro),
      }))
    : ambList.map((r) => ({
        nome: r.nome,
        areaM2: round2(r.areaM2),
        rebocoM2: round2(r.rebocoM2),
        pinturaM2: round2(r.pinturaM2),
        ehBanheiro: Boolean(r.ehBanheiro),
      }));

  const sumComodosArea = round2(comodos.reduce((a, r) => a + r.areaM2, 0));
  const areaTotalCroquiM2 =
    unit?.croquiOcr?.areaTotalM2 && unit.croquiOcr.areaTotalM2 > 0
      ? round2(unit.croquiOcr.areaTotalM2)
      : temCroquiExplicito && sumComodosArea > 0
        ? sumComodosArea
        : null;

  const sumRebocoCroqui = round2(comodos.reduce((a, r) => a + r.rebocoM2, 0));
  const sumPinturaCroqui = round2(comodos.reduce((a, r) => a + r.pinturaM2, 0));
  const wcRoomArea = round2(
    comodos.filter((c) => c.ehBanheiro).reduce((a, r) => a + r.areaM2, 0)
  );

  // Quantitativos reais somados no laudo (Quadro Resumido PDF ou fallback Excel)
  const pisoOrc = sumMatchingQtyAndValue(
    activeItems,
    (ctx, cod, un) =>
      un.includes('M') &&
      (['87246', '87247', '87248', '87249', '87250', '87251', '87620', '94570'].includes(cod) ||
        /\b(PISO\s+CERAM|REVESTIMENTO\s+DE\s+PISO|CONTRAPISO)\b/.test(ctx))
  );
  const rebocoOrc = sumMatchingQtyAndValue(
    activeItems,
    (ctx, cod, un) =>
      un.includes('M') &&
      (['87529', '87535', '87878', '87879'].includes(cod) ||
        /\b(REBOCO|EMBOCO|MASSA\s+UNICA|CHAPISCO)\b/.test(ctx))
  );
  const pinturaOrc = sumMatchingQtyAndValue(
    activeItems,
    (ctx, cod, un) =>
      un.includes('M') &&
      (['88489', '88485', '88487', '88497'].includes(cod) ||
        /\b(PINTURA|LATEX|TINTA\s+ACRIL)\b/.test(ctx))
  );
  const ceramicaParedeWcOrc = sumMatchingQtyAndValue(
    activeItems,
    (ctx, cod, un) =>
      un.includes('M') &&
      (cod === '87267' || /\b(CERAMIC\w*.*PARED|AZULEJ|PARED\w*.*CERAMIC)/.test(ctx))
  );
  const forroOrc = sumMatchingQtyAndValue(
    activeItems,
    (ctx, cod, un) =>
      un.includes('M') && (['96111', '96485'].includes(cod) || /\bFORRO\b/.test(ctx))
  );

  const makeAreaRow = (
    id: string,
    label: string,
    croquiVal: number | null,
    orcVal: number,
    detalhe: string
  ): CroquiAreaComparisonRow => {
    if (croquiVal === null || croquiVal <= 0) {
      return {
        id,
        label,
        unidade: 'm²',
        croquiQtd: null,
        orcadoQtd: orcVal,
        diferenca: null,
        status: 'SEM_COTA',
        detalhe,
      };
    }
    const diff = round2(orcVal - croquiVal);
    // Tolerância de 10% ou 1,5 m² para folgas geométricas de corte/arredondamento
    const tol = Math.max(1.5, croquiVal * 0.1);
    return {
      id,
      label,
      unidade: 'm²',
      croquiQtd: croquiVal,
      orcadoQtd: orcVal,
      diferenca: diff,
      status: Math.abs(diff) <= tol ? 'OK' : 'DIVERGENTE',
      detalhe,
    };
  };

  const areasComparativo: CroquiAreaComparisonRow[] = [
    makeAreaRow(
      'piso',
      'Piso / Área Total dos Cômodos',
      areaTotalCroquiM2,
      pisoOrc.qtd,
      areaTotalCroquiM2
        ? `${comodos.length} cômodo(s) detectado(s)`
        : 'Sem cota de área total explícita no croqui/PDF'
    ),
    makeAreaRow(
      'reboco',
      'Reboco / Revestimento de Parede',
      sumRebocoCroqui > 0 ? sumRebocoCroqui : null,
      rebocoOrc.qtd,
      sumRebocoCroqui > 0
        ? 'Somado dos cômodos extraídos do PDF'
        : 'Sem cota de parede individualizada no croqui'
    ),
    makeAreaRow(
      'pintura',
      'Pintura em Paredes Internas',
      sumPinturaCroqui > 0 ? sumPinturaCroqui : null,
      pinturaOrc.qtd,
      sumPinturaCroqui > 0
        ? 'Somado dos cômodos extraídos do PDF'
        : 'Sem cota de pintura individualizada no croqui'
    ),
    makeAreaRow(
      'wc_parede',
      'Cerâmica Parede WC',
      null,
      ceramicaParedeWcOrc.qtd,
      wcRoomArea > 0 && temCroquiExplicito
        ? `Área de piso do WC: ${wcRoomArea.toFixed(2).replace('.', ',')} m²`
        : 'Conferido no item de WC (sem altura de revestimento no croqui)'
    ),
    makeAreaRow(
      'forro',
      'Forro PVC',
      areaTotalCroquiM2,
      forroOrc.qtd,
      areaTotalCroquiM2
        ? 'Confrontado contra área total dos cômodos'
        : 'Sem cota de teto explícita no croqui'
    ),
  ];

  const dimensoesDetectadas = extractDimensionsFromText(
    [croquiText, obsText, ...activeItems.map((i) => i.descricao)].join(' ')
  );

  // 2) Auditoria Específica do WC (Banheiro)
  const wcHidraulica = sumMatchingQtyAndValue(
    activeItems,
    (ctx, cod) =>
      ['86888', '86889', '86906', '86943', '100849', '28.01.06U', 'COMP.12'].includes(cod) ||
      /\b(VASO|BACIA\s+SANIT|CAIXA\s+ACOPL|LAVATOR|CHUVEIRO|DUCHA|TORNEIRA|RALO|ESGOTO|SIFAO|ASSENTO\s+SANIT|KIT\s+ACESS.*BWC|HIDRAUL|HIDROSSANIT)\b/.test(
        ctx
      )
  );
  const wcCeramica = sumMatchingQtyAndValue(
    activeItems,
    (ctx, cod) =>
      ['87247', '87265', '87267', '98555'].includes(cod) ||
      /\b(CERAMIC\w*.*(?:WC|BWC|BANH|PARED)|IMPERMEAB.*(?:WC|BWC|BANH|BOX)|AZULEJ)/.test(ctx)
  );
  const wcPorta = sumMatchingQtyAndValue(
    activeItems,
    (ctx) =>
      /\b(PORTA\s+SANFONAD|SANFONADA|PORTA\s+(?:DE\s+)?(?:PVC|ALUMINIO).*(?:WC|BWC|BANH))\b/.test(
        ctx
      )
  );
  const wcForro = sumMatchingQtyAndValue(
    activeItems,
    (ctx, cod) =>
      ['96111', '96485'].includes(cod) || /\bFORRO\s+(?:DE\s+)?PVC\b/.test(ctx)
  );

  const recusaWc = WC_REFUSAL_RE.test(combinedNarrative);
  const trechoWc = recusaWc
    ? extractLiteralExcerpt(combinedNarrative, WC_REFUSAL_RE)
    : extractLiteralExcerpt(
        combinedNarrative,
        /\b(banheiro|bwc|wc|sanit[aá]ri[oa]s?|hidr[aá]ulic[ao]s?|lou[cç]as?)\b/i
      );

  const hasCoreWc = wcHidraulica.count > 0 || wcCeramica.count > 0 || wcPorta.count > 0;
  const valorTotalWc = round2(wcHidraulica.valor + wcCeramica.valor + wcPorta.valor);
  const valorTotalWcComForro = round2(valorTotalWc + wcForro.valor);

  let vereditoWc: WcVerdict;
  let vereditoWcLabel: WcEtapa2Audit['vereditoLabel'];
  let economiaPotencialWc = false;
  let riscoEstouroWc = false;
  let justificativaWc = '';

  if (recusaWc && hasCoreWc) {
    vereditoWc = 'RECUSADO_PELO_MORADOR';
    vereditoWcLabel = 'RECUSADO PELO MORADOR';
    economiaPotencialWc = true;
    justificativaWc = `Economia potencial: morador recusou/preservou o WC nas observações, mas há itens de banheiro orçados (${valorTotalWc.toLocaleString('pt-BR', { style: 'currency', currency: 'BRL' })}).`;
  } else if (recusaWc && !hasCoreWc) {
    vereditoWc = 'RECUSADO_PELO_MORADOR';
    vereditoWcLabel = 'RECUSADO PELO MORADOR';
    justificativaWc = 'Recusa/preservação do WC confirmada nas observações, sem itens de banheiro orçados.';
  } else if (hasCoreWc) {
    vereditoWc = 'SIM';
    vereditoWcLabel = 'SIM';
    justificativaWc = 'WC contemplado no orçamento (confira abaixo os 4 componentes: hidráulica, cerâmica, porta sanfonada e forro PVC).';
  } else {
    vereditoWc = 'NAO';
    vereditoWcLabel = 'NÃO';
    riscoEstouroWc = true;
    justificativaWc = 'Risco de estouro: nenhum item de banheiro (hidráulica/cerâmica/porta sanfonada) encontrado e sem recusa nas observações.';
  }

  const wc: WcEtapa2Audit = {
    veredito: vereditoWc,
    vereditoLabel: vereditoWcLabel,
    recusaExplicita: recusaWc,
    economiaPotencial: economiaPotencialWc,
    riscoEstouro: riscoEstouroWc,
    valorTotalWc: valorTotalWcComForro,
    valorEconomiaPotencial: economiaPotencialWc ? valorTotalWc : 0,
    trechoLiteral: trechoWc,
    justificativa: justificativaWc,
    componentes: [
      {
        id: 'hidraulica',
        label: 'Hidráulica / Louças',
        presente: wcHidraulica.count > 0,
        itensCount: wcHidraulica.count,
        valorTotal: wcHidraulica.valor,
      },
      {
        id: 'ceramica',
        label: 'Revest. Cerâmico WC',
        presente: wcCeramica.count > 0,
        itensCount: wcCeramica.count,
        valorTotal: wcCeramica.valor,
      },
      {
        id: 'porta_sanfonada',
        label: 'Porta Sanfonada',
        presente: wcPorta.count > 0,
        itensCount: wcPorta.count,
        valorTotal: wcPorta.valor,
      },
      {
        id: 'forro_pvc',
        label: 'Forro PVC',
        presente: wcForro.count > 0,
        itensCount: wcForro.count,
        valorTotal: wcForro.valor,
      },
    ],
  };

  // 3) Auditoria de Instalações Elétricas (Fiação, Eletroduto, QDC, Disjuntores e Pontos)
  const checkElec = (
    id: ElectricalItemCheck['id'],
    label: string,
    codigoRef: string,
    unidade: string,
    pred: (ctx: string, cod: string) => boolean
  ): ElectricalItemCheck => {
    const p = sumMatchingQtyAndValue(pdfItens, (ctx, cod) => pred(ctx, cod));
    const e = sumMatchingQtyAndValue(excelItens, (ctx, cod) => pred(ctx, cod));
    const refQtd = pdfItens.length > 0 ? p.qtd : e.qtd;
    const refVal = pdfItens.length > 0 ? p.valor : e.valor;
    return {
      id,
      label,
      codigoRef,
      unidade,
      qtdPdf: p.qtd,
      qtdExcel: e.qtd,
      valorTotal: refVal,
      presente: refQtd > 0,
    };
  };

  const elecItens: ElectricalItemCheck[] = [
    checkElec(
      'fio_15',
      'Fiação 1,5 mm²',
      '91924',
      'm',
      (ctx, cod) => cod === '91924' || /\b(?:CABO|FIO).*1[.,]5\s*MM/.test(ctx)
    ),
    checkElec(
      'fio_25',
      'Fiação 2,5 mm²',
      '91926',
      'm',
      (ctx, cod) => cod === '91926' || /\b(?:CABO|FIO).*2[.,]5\s*MM/.test(ctx)
    ),
    checkElec(
      'eletroduto',
      'Eletrodutos',
      '91834',
      'm',
      (ctx, cod) => cod === '91834' || /\b(ELETRODUT|CONDUIT)/.test(ctx)
    ),
    checkElec(
      'qdc',
      'Quadro de Distribuição (QDC)',
      '101876',
      'un',
      (ctx, cod) => cod === '101876' || /\b(QUADRO\s+DE\s+DISTRIB|QDC)\b/.test(ctx)
    ),
    checkElec(
      'disjuntor',
      'Disjuntores',
      '—',
      'un',
      (ctx) => /\bDISJUNT/.test(ctx)
    ),
    checkElec(
      'pontos',
      'Tomadas, Interruptores e Luminárias',
      '—',
      'un',
      (ctx) => /\b(TOMADA|INTERRUPTOR|LUMINAR|PLAFON|LAMPADA)\b/.test(ctx)
    ),
  ];

  const recusaElec = ELEC_REFUSAL_RE.test(combinedNarrative);
  const trechoElec = recusaElec
    ? extractLiteralExcerpt(combinedNarrative, ELEC_REFUSAL_RE)
    : extractLiteralExcerpt(
        combinedNarrative,
        /\b(el[eé]tric[ao]s?|fia[cç][aã]o|energia|tomadas?|qdc|disjuntor(?:es)?)\b/i
      );

  const hasAnyWire = elecItens[0].presente || elecItens[1].presente;
  const hasAnyElec = elecItens.some((i) => i.presente);
  const hasQdcAndDisj = elecItens[3].presente && elecItens[4].presente;
  const valorTotalEletrica = round2(elecItens.reduce((a, i) => a + i.valorTotal, 0));

  let vereditoElec: ElectricalVerdict;
  let vereditoElecLabel: string;
  let resumoElec: string;

  if (recusaElec && hasAnyElec) {
    vereditoElec = 'ECONOMIA_POTENCIAL';
    vereditoElecLabel = 'RECUSADA C/ ITENS ORÇADOS';
    resumoElec = `Economia potencial: há recusa explícita da parte elétrica nas observações, mas existem itens orçados (${valorTotalEletrica.toLocaleString('pt-BR', { style: 'currency', currency: 'BRL' })}).`;
  } else if (recusaElec && !hasAnyElec) {
    vereditoElec = 'RECUSADO_PELO_MORADOR';
    vereditoElecLabel = 'RECUSADO PELO MORADOR';
    resumoElec = 'Recusa explícita da reforma elétrica confirmada nas observações, sem itens orçados.';
  } else if (hasAnyWire && hasQdcAndDisj && elecItens[2].presente) {
    vereditoElec = 'COMPATIVEL';
    vereditoElecLabel = 'COMPATÍVEL';
    resumoElec = `Kit elétrico completo identificado (fiação, eletroduto, QDC e disjuntores) para ${comodos.length || 'os'} cômodo(s).`;
  } else if (hasAnyElec) {
    const faltam = elecItens.filter((i) => !i.presente).map((i) => i.label);
    vereditoElec = 'INCOMPLETO';
    vereditoElecLabel = 'INCOMPLETO / CONFERIR';
    resumoElec = `Itens elétricos parciais no laudo. Ausentes: ${faltam.join(', ')}.`;
  } else {
    vereditoElec = 'INCOMPLETO';
    vereditoElecLabel = 'AUSENTE S/ JUSTIFICATIVA';
    resumoElec = 'Nenhum item elétrico (91924, 91926, 91834, 101876 ou disjuntores) encontrado e sem recusa nas observações.';
  }

  return {
    temCroquiExplicito,
    origemAreas,
    areaTotalCroquiM2,
    dimensoesDetectadas,
    comodos,
    areasComparativo,
    wc,
    eletrica: {
      veredito: vereditoElec,
      vereditoLabel: vereditoElecLabel,
      recusaExplicita: recusaElec,
      comodosQtd: comodos.length,
      trechoLiteral: trechoElec,
      resumo: resumoElec,
      itens: elecItens,
      valorTotalEletrica,
    },
  };
}

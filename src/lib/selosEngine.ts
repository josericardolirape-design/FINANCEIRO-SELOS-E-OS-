import * as XLSX from 'xlsx';
import jsPDF from 'jspdf';
import autoTable from 'jspdf-autotable';
import type { SelosRecord, SelosStatusCategory } from '../types';
import { uid } from './db';
import { normalizarPoligonal } from './morarBemEngine';

export function normalizarTexto(val: unknown): string {
  if (val === null || val === undefined) return '';
  return String(val)
    .trim()
    .toLowerCase()
    .normalize('NFKD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/[^a-z0-9]/g, '');
}

export function ehTracoOuVazio(val: unknown): boolean {
  if (val === null || val === undefined) return true;
  const s = String(val).trim();
  if (!s) return true;
  const lower = s.toLowerCase();
  if (['', '-', '—', '–', '―', '--', '---', 'nan', 'null', 'none', 'nat'].includes(lower)) {
    return true;
  }
  return s.replace(/[\s\-_—–―]/g, '') === '';
}

export function extrairNumeroMonetario(val: unknown): number {
  if (val === null || val === undefined || val === '') return 0;
  if (typeof val === 'number') return Number.isFinite(val) ? val : 0;
  const s = String(val).trim();
  let limpo = s.replace(/[^\d,.-]/g, '');
  if (!limpo) return 0;
  if (limpo.includes(',') && limpo.includes('.')) {
    limpo = limpo.replace(/\./g, '').replace(',', '.');
  } else if (limpo.includes(',')) {
    limpo = limpo.replace(',', '.');
  }
  const n = Number.parseFloat(limpo);
  return Number.isFinite(n) ? n : 0;
}

export function formatarDataBR(val: unknown): string {
  if (val === null || val === undefined || val === '') return '';
  if (val instanceof Date && !Number.isNaN(val.getTime())) {
    const d = String(val.getDate()).padStart(2, '0');
    const m = String(val.getMonth() + 1).padStart(2, '0');
    return `${d}/${m}/${val.getFullYear()}`;
  }
  const s = String(val).trim();
  const matchBr = s.match(/^(\d{1,2})[/.-](\d{1,2})[/.-](\d{4})/);
  if (matchBr) {
    return `${matchBr[1].padStart(2, '0')}/${matchBr[2].padStart(2, '0')}/${matchBr[3]}`;
  }
  const matchIso = s.match(/^(\d{4})[/.-](\d{1,2})[/.-](\d{1,2})/);
  if (matchIso) {
    return `${matchIso[3].padStart(2, '0')}/${matchIso[2].padStart(2, '0')}/${matchIso[1]}`;
  }
  return s;
}

export function classificarStatusSelos(raw: unknown): {
  label: string;
  category: SelosStatusCategory;
} {
  if (ehTracoOuVazio(raw)) {
    return { label: '', category: 'vazio' };
  }
  const s = String(raw).trim();
  const norm = normalizarTexto(s);
  if (norm.includes('conclu') || norm.includes('finaliz')) {
    return { label: s || 'Concluída', category: 'concluida' };
  }
  if (norm.includes('andamento')) {
    return { label: s || 'Em Andamento', category: 'em_andamento' };
  }
  if (
    ['iniciar', 'iniciad', 'naoiniciado', 'pendente', 'atrasad', 'bloquead'].some((k) =>
      norm.includes(k)
    )
  ) {
    return { label: s || 'A Iniciar', category: 'a_iniciar' };
  }
  return { label: '', category: 'vazio' };
}

function sanitizarNomeAba(nome: string): string {
  const clean = String(nome || 'Sem_Nome')
    .replace(/[\\/?*[\]:']/g, '_')
    .trim();
  return clean.slice(0, 31) || 'Sem_Nome';
}

export async function importarPlanilhaSelos(file: File): Promise<{
  records: SelosRecord[];
  headerRowIndex: number;
  sheetName: string;
}> {
  const buffer = await file.arrayBuffer();
  const wb = XLSX.read(buffer, { type: 'array', cellDates: true });
  const sheetName = wb.SheetNames[0];
  const ws = wb.Sheets[sheetName];
  const rows = XLSX.utils.sheet_to_json<unknown[]>(ws, { header: 1, defval: '' });

  // Detecção automática da linha do cabeçalho (mesma heurística do Python)
  const palavrasChave = [
    'nucleo',
    'lote',
    'setor',
    'quadra',
    'status',
    'execucao',
    'codigo',
    'selo',
    'obra',
    'data',
    'municipio',
    'construtora',
    'uh',
    'orcado',
    'medido',
    'analise',
  ];

  let headerRowIndex = 0;
  let bestScore = -1;
  const maxScan = Math.min(25, rows.length);
  for (let i = 0; i < maxScan; i++) {
    const row = rows[i] || [];
    const normCells = row.map((c) => normalizarTexto(c));
    const pontos = normCells.filter((c) =>
      palavrasChave.some((pk) => pk && c.includes(pk))
    ).length;
    if (pontos >= 2 && pontos > bestScore) {
      bestScore = pontos;
      headerRowIndex = i;
    }
  }

  const headers = (rows[headerRowIndex] || []).map((h) => String(h ?? '').trim());
  const normHeaders = headers.map((h) => normalizarTexto(h));

  const findCol = (keywords: string[], fallbackIdx: number | null): number | null => {
    for (let i = 0; i < normHeaders.length; i++) {
      if (keywords.some((k) => normHeaders[i].includes(k))) return i;
    }
    return fallbackIdx !== null && fallbackIdx < headers.length ? fallbackIdx : null;
  };

  const idxMunicipio = findCol(['municipio', 'cidade'], 0);
  const idxNucleo = findCol(['nucleo'], 1);
  // Prioriza cabeçalho explícito "poligonal"; se não achar, verifica se a Coluna G (índice 6) contém nome de poligonal
  let idxPoligonal = findCol(['poligonal'], null);
  const idxQuadra = findCol(['quadra'], 4);
  const idxUhHeader = findCol(['unidadehabitacional', 'uh'], null);
  if (idxPoligonal === null && headers.length > 6) {
    const colGSamples = rows
      .slice(headerRowIndex + 1, headerRowIndex + 8)
      .map((r) => String(r?.[6] ?? '').trim())
      .filter((s) => s.length >= 4 && s !== '-');
    const colGLooksLikePoligonal = colGSamples.some(
      (s) => /^\d{1,3}\s*[—–\-.:/]+\s*[A-Za-zÀ-ÿ]/.test(s) || /[A-Za-zÀ-ÿ]{4,}/.test(s)
    );
    if (colGLooksLikePoligonal && idxUhHeader !== 6) {
      idxPoligonal = 6;
    } else if (headers.length > 2) {
      idxPoligonal = 2;
    }
  }
  const idxUh =
    idxUhHeader !== null
      ? idxUhHeader
      : idxPoligonal === 6
        ? null
        : 6 < headers.length
          ? 6
          : null;
  const idxQuadraUhPronta = findCol(['quadrauh', 'uhquadra'], null);
  const idxColH = 7 < headers.length ? 7 : null;
  const idxBenef = findCol(['beneficiario', 'morador', 'titular'], 8);
  const idxAnalise =
    normHeaders.length > 10 &&
    ['status', 'analise', 'situacao', 'execu'].some((k) => normHeaders[10].includes(k))
      ? 10
      : findCol(['statusobra', 'statusexec', 'analise', 'situacao', 'status'], 10);
  const idxOrcado = findCol(['valororcado', 'orcado'], headers.length > 20 ? 20 : 4);
  const idxMedido = findCol(['valormedido', 'medido'], headers.length > 21 ? 21 : 5);
  const idxSaldoExec = findCol(['saldoaexecutar', 'saldoexec'], 22);
  const idxRetencao = findCol(['retencao'], 24);
  const idxLiquido = findCol(['liquido'], 25);
  const idxBm = findCol(['boletim', 'bm'], 26);
  const idxNf = findCol(['notafiscal', 'fatura', 'nf'], 27);
  const idxDataLiq = findCol(['dataliquidacao', 'liquidacao'], 28);
  const idxSitPgto = findCol(['situacaodopagamento', 'pagamento'], 29);
  const idxDataExec = findCol(['dataexecucao', 'execucao'], 14);
  const idxObs = findCol(['observa', 'valoresunitarios'], 17);

  const records: SelosRecord[] = [];
  const now = new Date().toISOString();

  const ehPlanilhaIndividualLaudo =
    normHeaders.some((h) => h.includes('sinapi') || h.includes('precounitario') || h.includes('valorunitario')) &&
    !normHeaders.some((h) => h.includes('valororcado') || h.includes('valormedido'));

  if (ehPlanilhaIndividualLaudo) {
    return { records: [], headerRowIndex, sheetName };
  }

  for (let r = headerRowIndex + 1; r < rows.length; r++) {
    const row = rows[r];
    if (!row || row.every((c) => ehTracoOuVazio(c))) continue;

    const get = (idx: number | null) =>
      idx !== null && idx >= 0 && idx < row.length ? row[idx] : '';

    const municipio = String(get(idxMunicipio) || 'RECIFE').trim();
    const rawNucleo = String(get(idxNucleo) || '').trim();
    const nucleo = rawNucleo ? normalizarPoligonal(rawNucleo) : '';
    const rawPoligonal = String(get(idxPoligonal) || '').trim();
    const poligonal = rawPoligonal ? normalizarPoligonal(rawPoligonal) : '';
    const quadra = String(get(idxQuadra) || '').trim();
    const uh = String(get(idxUh) || '').trim();

    let quadraUh = '';
    if (idxQuadraUhPronta !== null) {
      quadraUh = String(get(idxQuadraUhPronta) || '').trim();
    }
    if (!quadraUh) {
      quadraUh = quadra && uh ? `${quadra}${uh}` : quadra || uh || '-';
    }

    const valorOrcado = extrairNumeroMonetario(get(idxOrcado));
    const valorMedido = extrairNumeroMonetario(get(idxMedido));
    const saldoCalculado = Number((valorOrcado - valorMedido).toFixed(2));
    const statusInfo = classificarStatusSelos(get(idxAnalise));

    const retencaoRaw = extrairNumeroMonetario(get(idxRetencao));
    const retencaoTecnica =
      retencaoRaw > 0 ? retencaoRaw : Number((valorMedido * 0.05).toFixed(2));
    const liquidoRaw = extrairNumeroMonetario(get(idxLiquido));
    const valorLiquido =
      liquidoRaw > 0 ? liquidoRaw : Number((valorMedido - retencaoTecnica).toFixed(2));

    const saldoExecRaw = extrairNumeroMonetario(get(idxSaldoExec));
    const saldoExecutar = saldoExecRaw !== 0 ? saldoExecRaw : saldoCalculado;

    // Ignorar linhas de totalização óbvias
    const joinedCheck = `${municipio} ${nucleo}`.toUpperCase();
    if (joinedCheck.includes('TOTAL GERAL') || joinedCheck.includes('TOTAL CONSOLIDADO')) {
      continue;
    }

    // Ignorar linhas totalmente sem valor financeiro, sem beneficiário e sem status (ruído de laudos avulsos)
    const beneficiarioStr = String(get(idxBenef) || '').trim();
    if (
      valorOrcado === 0 &&
      valorMedido === 0 &&
      !beneficiarioStr &&
      statusInfo.category === 'vazio'
    ) {
      continue;
    }

    records.push({
      id: uid('selo'),
      municipio: municipio || 'RECIFE',
      nucleo: nucleo || 'Sem Núcleo',
      poligonal,
      quadra,
      uh,
      quadraUh,
      valorOrcado,
      valorMedido,
      analiseRaw: statusInfo.label,
      statusCategory: statusInfo.category,
      colHOriginal: String(get(idxColH) || '').trim(),
      beneficiario: beneficiarioStr,
      saldoExecutar,
      retencaoTecnica,
      valorLiquido,
      boletimMedicao: String(get(idxBm) || '').trim(),
      notaFiscal: String(get(idxNf) || '').trim(),
      dataLiquidacao: formatarDataBR(get(idxDataLiq)),
      situacaoPagamento:
        String(get(idxSitPgto) || '').trim() ||
        (saldoCalculado <= 0 && valorOrcado > 0 ? 'Liquidado' : 'Em Aberto'),
      dataExecucao: formatarDataBR(get(idxDataExec)),
      observacoes: String(get(idxObs) || '').trim(),
      updatedAt: now,
    });
  }

  return { records, headerRowIndex, sheetName };
}

function buildResumoSheet(records: SelosRecord[], titulo: string): XLSX.WorkSheet {
  const n = records.length;
  const uLin = 6 + Math.max(n, 1);

  const aoa: Array<Array<string | number | { f: string }>> = [
    [titulo],
    [`Total de ${n} registros consolidados • Coluna G: SALDO (=E-F) • Coluna I: Análise`],
    [''],
    [
      `TOTAL CONSOLIDADO (${n} REGISTROS)`,
      '',
      '',
      '',
      { f: `SUM(E7:E${uLin})` },
      { f: `SUM(F7:F${uLin})` },
      { f: 'E4-F4' },
      { f: 'IF(E4>0,F4/E4,0)' },
      'STATUS',
    ],
    [''],
    [
      '[A] Município',
      '[B] Núcleo',
      '[C] Poligonal',
      '[D] Quadra / UH',
      '[E] Valor Orçado',
      '[F] Valor Medido',
      '[G] SALDO (E - F)',
      '[H] % Medição',
      '[I] Análise',
    ],
  ];

  records.forEach((rec, i) => {
    const r = 7 + i;
    aoa.push([
      rec.municipio,
      rec.nucleo,
      rec.poligonal,
      rec.quadraUh,
      Number(rec.valorOrcado.toFixed(2)),
      Number(rec.valorMedido.toFixed(2)),
      { f: `E${r}-F${r}` },
      { f: `IF(E${r}>0,F${r}/E${r},0)` },
      rec.analiseRaw || '',
    ]);
  });

  const ws = XLSX.utils.aoa_to_sheet(aoa);
  ws['!merges'] = [
    { s: { r: 0, c: 0 }, e: { r: 0, c: 8 } },
    { s: { r: 1, c: 0 }, e: { r: 1, c: 8 } },
    { s: { r: 3, c: 0 }, e: { r: 3, c: 3 } },
  ];
  ws['!cols'] = [
    { wch: 18 },
    { wch: 24 },
    { wch: 22 },
    { wch: 16 },
    { wch: 18 },
    { wch: 18 },
    { wch: 18 },
    { wch: 14 },
    { wch: 18 },
  ];

  // Formatação monetária e percentual
  for (let r = 4; r <= uLin; r++) {
    if (r === 5 || r === 6) continue;
    for (const c of ['E', 'F', 'G']) {
      const cell = ws[`${c}${r}`];
      if (cell) cell.z = '"R$ "#,##0.00;[Red]"-R$ "#,##0.00;"-"';
    }
    const pctCell = ws[`H${r}`];
    if (pctCell) pctCell.z = '0.0%';
  }

  ws['!autofilter'] = { ref: `A6:I${uLin}` };
  return ws;
}

export function gerarWorkbookSelos(records: SelosRecord[]): XLSX.WorkBook {
  const wb = XLSX.utils.book_new();

  // Aba 1: Resumo_Valores (Geral)
  const wsResumo = buildResumoSheet(
    records,
    'PROJETO VALORES SELOS • QUADRO RESUMO DE VALORES E EXECUÇÃO'
  );
  XLSX.utils.book_append_sheet(wb, wsResumo, 'Resumo_Valores');

  // Abas por Município
  const municipios = Array.from(
    new Set(records.map((r) => r.municipio.trim().toUpperCase()).filter(Boolean))
  );
  municipios.forEach((mun) => {
    const subset = records.filter((r) => r.municipio.trim().toUpperCase() === mun);
    if (subset.length === 0) return;
    let sheetTitle = sanitizarNomeAba(mun);
    if (['Resumo_Valores', 'Valores_Detalhados'].includes(sheetTitle)) {
      sheetTitle = `Mun_${sheetTitle}`.slice(0, 31);
    }
    const wsMun = buildResumoSheet(
      subset,
      `PROJETO VALORES SELOS • MUNICÍPIO: ${mun} • QUADRO RESUMO`
    );
    XLSX.utils.book_append_sheet(wb, wsMun, sheetTitle);
  });

  // Aba Valores_Detalhados (19 colunas)
  const n = records.length;
  const uLin = 6 + Math.max(n, 1);
  const aoaDet: Array<Array<string | number | { f: string }>> = [
    ['PROJETO VALORES SELOS • DETALHAMENTO DE VALORES, MEDIÇÕES E EXECUÇÃO'],
    [`Planilha Detalhada • Coluna G: SALDO (=E-F) • ${n} Registros`],
    [''],
    [
      `TOTAL GERAL CONSOLIDADO (${n} REGISTROS)`,
      '',
      '',
      '',
      { f: `SUM(E7:E${uLin})` },
      { f: `SUM(F7:F${uLin})` },
      { f: 'E4-F4' },
      '-',
      '-',
      { f: `SUM(J7:J${uLin})` },
      { f: 'IF(E4>0,F4/E4,0)' },
      { f: `SUM(L7:L${uLin})` },
      { f: `SUM(M7:M${uLin})` },
      '-',
      '-',
      '-',
      '-',
      '-',
      '-',
    ],
    [''],
    [
      '[A] Município',
      '[B] Núcleo',
      '[C] Poligonal',
      '[D] Quadra / UH',
      '[E] Valor Orçado',
      '[F] Valor Medido',
      '[G] SALDO (E - F)',
      '[H] UH/QD (Col H)',
      '[I] Beneficiário',
      '[J] Saldo a Executar',
      '[K] % Medição',
      '[L] Retenção Técnica',
      '[M] Valor Líquido',
      '[N] Nº Boletim Medição',
      '[O] Nota Fiscal / Fatura',
      '[P] Data Liquidação',
      '[Q] Situação Pagamento',
      '[R] Data Execução',
      '[S] Observações',
    ],
  ];

  records.forEach((rec, i) => {
    const r = 7 + i;
    const pct = rec.valorOrcado > 0 ? rec.valorMedido / rec.valorOrcado : 0;
    aoaDet.push([
      rec.municipio,
      rec.nucleo,
      rec.poligonal,
      rec.quadraUh,
      rec.valorOrcado,
      rec.valorMedido,
      { f: `E${r}-F${r}` },
      rec.colHOriginal,
      rec.beneficiario,
      rec.saldoExecutar,
      pct,
      rec.retencaoTecnica,
      rec.valorLiquido,
      rec.boletimMedicao,
      rec.notaFiscal,
      rec.dataLiquidacao,
      rec.situacaoPagamento,
      rec.dataExecucao,
      rec.observacoes,
    ]);
  });

  const wsDet = XLSX.utils.aoa_to_sheet(aoaDet);
  wsDet['!merges'] = [
    { s: { r: 0, c: 0 }, e: { r: 0, c: 18 } },
    { s: { r: 1, c: 0 }, e: { r: 1, c: 18 } },
    { s: { r: 3, c: 0 }, e: { r: 3, c: 3 } },
  ];
  wsDet['!cols'] = [
    { wch: 16 },
    { wch: 22 },
    { wch: 20 },
    { wch: 15 },
    { wch: 17 },
    { wch: 17 },
    { wch: 17 },
    { wch: 14 },
    { wch: 28 },
    { wch: 17 },
    { wch: 13 },
    { wch: 17 },
    { wch: 17 },
    { wch: 18 },
    { wch: 18 },
    { wch: 16 },
    { wch: 18 },
    { wch: 16 },
    { wch: 26 },
  ];
  for (let r = 4; r <= uLin; r++) {
    if (r === 5 || r === 6) continue;
    for (const c of ['E', 'F', 'G', 'J', 'L', 'M']) {
      const cell = wsDet[`${c}${r}`];
      if (cell) cell.z = '"R$ "#,##0.00;[Red]"-R$ "#,##0.00;"-"';
    }
    const pctCell = wsDet[`K${r}`];
    if (pctCell) pctCell.z = '0.0%';
  }
  wsDet['!autofilter'] = { ref: `A6:S${uLin}` };
  XLSX.utils.book_append_sheet(wb, wsDet, 'Valores_Detalhados');

  return wb;
}

export function exportarSelosExcel(records: SelosRecord[]): Blob {
  const wb = gerarWorkbookSelos(records);
  const out = XLSX.write(wb, { bookType: 'xlsx', type: 'array' });
  const blob = new Blob([out], {
    type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
  });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  const dt = new Date().toLocaleDateString('pt-BR').replace(/\//g, '-');
  a.href = url;
  a.download = `Projeto_Valores_Selos_Consolidado_${dt}.xlsx`;
  document.body.appendChild(a);
  a.click();
  a.remove();
  URL.revokeObjectURL(url);
  return blob;
}

export function gerarPdfSelosPorNucleo(
  nomeNucleo: string,
  records: SelosRecord[]
): jsPDF {
  const doc = new jsPDF({ orientation: 'landscape', unit: 'mm', format: 'a4' });
  const agora = new Date().toLocaleString('pt-BR');

  const emAndamento = records.filter((r) => r.statusCategory === 'em_andamento');
  const concluidas = records.filter((r) => r.statusCategory === 'concluida');
  const totalRel = emAndamento.length + concluidas.length;

  doc.setFontSize(14);
  doc.setTextColor(30, 58, 138);
  doc.text(`PROJETO VALORES SELOS • NÚCLEO: ${nomeNucleo.toUpperCase()}`, 14, 16);

  doc.setFontSize(9.5);
  doc.setTextColor(30, 41, 59);
  doc.text("RELATÓRIO DE OBRAS • STATUS 'EM ANDAMENTO' E 'CONCLUÍDAS'", 14, 22);

  doc.setFontSize(8.5);
  doc.setTextColor(71, 85, 105);
  doc.text(
    `Emitido em: ${agora}  |  Total no relatório: ${totalRel} — Em Andamento: ${emAndamento.length} • Concluídas: ${concluidas.length}`,
    14,
    27
  );

  const fmtBRL = (v: number) =>
    new Intl.NumberFormat('pt-BR', { style: 'currency', currency: 'BRL' }).format(v);

  const columns = [
    'Município',
    'Núcleo',
    'Poligonal',
    'Quadra/UH',
    'Beneficiário',
    'Orçado',
    'Medido',
    'Saldo (E-F)',
    'Status',
    'Data Exec.',
  ];

  const mapRows = (list: SelosRecord[], statusLabel: string) =>
    list.map((r) => [
      r.municipio,
      r.nucleo,
      r.poligonal,
      r.quadraUh,
      r.beneficiario || '-',
      fmtBRL(r.valorOrcado),
      fmtBRL(r.valorMedido),
      fmtBRL(r.valorOrcado - r.valorMedido),
      statusLabel,
      r.dataExecucao || '-',
    ]);

  // Seção Em Andamento
  doc.setFillColor(254, 243, 199);
  doc.rect(14, 31, 269, 7, 'F');
  doc.setTextColor(146, 64, 14);
  doc.setFontSize(9);
  doc.text(`EM ANDAMENTO — ${emAndamento.length} registro(s)`, 17, 35.8);

  autoTable(doc, {
    startY: 39,
    head: [columns],
    body:
      emAndamento.length > 0
        ? mapRows(emAndamento, 'Em andamento')
        : [['Nenhum registro em andamento', '', '', '', '', '', '', '', '', '']],
    theme: 'grid',
    headStyles: { fillColor: [30, 58, 138], textColor: 255, fontSize: 7.5 },
    bodyStyles: { fontSize: 7.2, textColor: [30, 41, 59] },
    alternateRowStyles: { fillColor: [248, 250, 252] },
    margin: { left: 14, right: 14 },
  });

  const lastY = (doc as unknown as { lastAutoTable?: { finalY: number } }).lastAutoTable
    ?.finalY ?? 70;

  // Seção Concluídas
  const startConc = lastY + 8;
  doc.setFillColor(220, 252, 231);
  doc.rect(14, startConc, 269, 7, 'F');
  doc.setTextColor(22, 101, 52);
  doc.setFontSize(9);
  doc.text(`CONCLUÍDAS — ${concluidas.length} registro(s)`, 17, startConc + 4.8);

  autoTable(doc, {
    startY: startConc + 8,
    head: [columns],
    body:
      concluidas.length > 0
        ? mapRows(concluidas, 'Concluída')
        : [['Nenhum registro concluído', '', '', '', '', '', '', '', '', '']],
    theme: 'grid',
    headStyles: { fillColor: [30, 58, 138], textColor: 255, fontSize: 7.5 },
    bodyStyles: { fontSize: 7.2, textColor: [30, 41, 59] },
    alternateRowStyles: { fillColor: [248, 250, 252] },
    margin: { left: 14, right: 14 },
  });

  const totalPages = doc.getNumberOfPages();
  for (let p = 1; p <= totalPages; p++) {
    doc.setPage(p);
    doc.setFontSize(7.5);
    doc.setTextColor(100, 116, 139);
    doc.text(`PROJETO VALORES SELOS • ${nomeNucleo.toUpperCase()}`, 14, 202);
    doc.text(`Página ${p} de ${totalPages}`, 283, 202, { align: 'right' });
  }

  return doc;
}

export function baixarPdfSelosNucleo(nomeNucleo: string, records: SelosRecord[]): Blob {
  const doc = gerarPdfSelosPorNucleo(nomeNucleo, records);
  const safeName = nomeNucleo.replace(/[^\w-]/g, '_');
  const blob = doc.output('blob');
  doc.save(`${safeName}.pdf`);
  return blob;
}

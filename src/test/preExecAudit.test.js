import { describe, expect, test } from 'bun:test';
import * as XLSX from 'xlsx';
import {
  buildPreExecAudit,
  formatarSeloSemZeros,
  mascararCpfLgpd,
  normalizarCpf11,
  PLANILHA_DESATUALIZADA_TAG,
  PRE_EXEC_TOLERANCIA,
} from '../lib/preExecAudit';
import { extrairOsExcelPorCpf } from '../lib/osAuditEngine';
import { mesclarUnidadesMorarBem } from '../lib/morarBemEngine';
import { createEmptyDatabase } from '../lib/db';
import { buildEtapa2Audit } from '../lib/etapa2Audit';

function makeBaseUnit(overrides = {}) {
  const now = '2027-01-02T00:00:00.000Z';
  return {
    id: 'u1',
    nomeArquivoPdf: 'QA_U01_LE_07944015464_Maria_Silva.pdf',
    leituraPdf: {
      observacoes: '',
      paginaObservacoes: 6,
      quantidadeDeclarada: 7,
      totalDeclarado: 1000,
    },
    cabecalho: {
      selo: 'A',
      poligonal: 'Mustardinha Pol 1',
      setor: '1',
      quadra: 'A',
      unidadeHabitacional: '1',
      proprietario: 'Maria Silva',
      cpf: '079.440.154-64',
      cpfLimpo: '07944015464',
      rg: '—',
      telefone: '—',
      bairro: '—',
      cidade: 'RECIFE',
      estado: 'PE',
      endereco: '—',
      cep: '—',
      diagnosticoInicial: '',
      diagnosticoWc: 'existente_com_reforma',
      valorTotalLaudo: 1000,
      auditoriaReconciliacao: '',
    },
    itens: [
      { id: '1', codigoSinapi: 'COMP.11', categoria: 'FACHADA', descricao: 'Placa fachada', unidade: 'UN', quantidade: 1, valorUnitario: 100, valorTotal: 100 },
      { id: '2', codigoSinapi: '94210', categoria: 'COBERTURAS E TELHADOS', descricao: 'Telhamento', unidade: 'M²', quantidade: 2, valorUnitario: 50, valorTotal: 100 },
      { id: '3', codigoSinapi: '91924', categoria: 'INSTALAÇÕES ELÉTRICAS', descricao: 'Cabo 1,5mm2', unidade: 'M', quantidade: 10, valorUnitario: 5, valorTotal: 50 },
      { id: '4', codigoSinapi: '91924', categoria: 'INSTALAÇÕES ELÉTRICAS', descricao: 'Cabo 1,5mm2', unidade: 'M', quantidade: 10, valorUnitario: 5, valorTotal: 50 },
      { id: '5', codigoSinapi: '86888', categoria: 'INSTALAÇÕES HIDRÁULICAS', descricao: 'Vaso sanitário', unidade: 'UN', quantidade: 1, valorUnitario: 300, valorTotal: 300 },
      { id: '6', codigoSinapi: '87535', categoria: 'REVESTIMENTOS', descricao: 'Reboco interno', unidade: 'M²', quantidade: 4, valorUnitario: 50, valorTotal: 200 },
      { id: '7', codigoSinapi: '88489', categoria: 'PINTURA EM PAREDES INTERNAS', descricao: 'Pintura látex', unidade: 'M²', quantidade: 5, valorUnitario: 20, valorTotal: 100 },
      { id: '8', codigoSinapi: '96111', categoria: 'FORRO PVC', descricao: 'Forro PVC', unidade: 'M²', quantidade: 2, valorUnitario: 50, valorTotal: 100 },
    ],
    complementos: [],
    ambientes: [],
    limiteOrcamento: 16200,
    valorOriginal: 1000,
    saldoInicial: 15200,
    osExcelSnapshot: {
      arquivo: 'QA_U01_LE_07944015464_Maria_Silva.xlsx',
      cpfLimpo: '07944015464',
      seloUh: 'A01',
      proprietario: 'Maria Silva',
      laudo: 'L-101',
      totalReportado: 1000,
      totalCalculado: 1000,
      erroSoma: 0,
      itens: [
        { id: 'e1', codigoSinapi: 'COMP.11', categoria: 'FACHADA', descricao: 'Placa fachada', unidade: 'UN', quantidade: 1, valorUnitario: 100, valorTotal: 100 },
        { id: 'e2', codigoSinapi: '94210', categoria: 'COBERTURAS E TELHADOS', descricao: 'Telhamento', unidade: 'M²', quantidade: 2, valorUnitario: 50, valorTotal: 100 },
        { id: 'e3', codigoSinapi: '91924', categoria: 'INSTALAÇÕES ELÉTRICAS', descricao: 'Cabo 1,5mm2', unidade: 'M', quantidade: 20, valorUnitario: 5, valorTotal: 100 },
        { id: 'e4', codigoSinapi: '86888', categoria: 'INSTALAÇÕES HIDRÁULICAS', descricao: 'Vaso sanitário', unidade: 'UN', quantidade: 1, valorUnitario: 300, valorTotal: 300 },
        { id: 'e5', codigoSinapi: '87535', categoria: 'REVESTIMENTOS', descricao: 'Reboco interno', unidade: 'M²', quantidade: 4, valorUnitario: 50, valorTotal: 200 },
        { id: 'e6', codigoSinapi: '88489', categoria: 'PINTURA EM PAREDES INTERNAS', descricao: 'Pintura látex', unidade: 'M²', quantidade: 5, valorUnitario: 20, valorTotal: 100 },
        { id: 'e7', codigoSinapi: '96111', categoria: 'FORRO PVC', descricao: 'Forro PVC', unidade: 'M²', quantidade: 2, valorUnitario: 50, valorTotal: 100 },
      ],
      updatedAt: now,
    },
    createdAt: now,
    updatedAt: now,
    ...overrides,
  };
}

describe('Auditoria Pré-Execução (Semáforo de Estouro)', () => {
  test('normaliza CPF preservando zeros à esquerda e mascara LGPD', () => {
    expect(normalizarCpf11('079.440.154-64')).toBe('07944015464');
    expect(normalizarCpf11('7944015464')).toBe('07944015464');
    expect(mascararCpfLgpd('079.440.154-64')).toBe('***.***.154-**');
  });

  test('agrupa por Código SINAPI e aplica tolerância exclusiva de R$ 0,05', () => {
    expect(PRE_EXEC_TOLERANCIA).toBe(0.05);
    const db = createEmptyDatabase();
    const uOk = makeBaseUnit({
      osExcelSnapshot: {
        ...makeBaseUnit().osExcelSnapshot,
        totalReportado: 1000.04,
        totalCalculado: 1000.04,
      },
    });
    db.morarBemUnits = [uOk];
    const resOk = buildPreExecAudit(db, 16200);
    expect(resOk.rows[0].status).toBe('VERDE');
    const sinapi91924 = resOk.rows[0].sinapiComparativo.find((s) => s.codigoSinapi === '91924');
    expect(sinapi91924?.qtdPdf).toBe(20);
    expect(sinapi91924?.qtdExcel).toBe(20);
    expect(sinapi91924?.lineCountPdf).toBe(2);
    expect(sinapi91924?.divergente).toBe(false);

    const uDiv = makeBaseUnit({
      osExcelSnapshot: {
        ...makeBaseUnit().osExcelSnapshot,
        totalReportado: 1000.06,
        totalCalculado: 1000.06,
      },
    });
    db.morarBemUnits = [uDiv];
    const resDiv = buildPreExecAudit(db, 16200);
    expect(resDiv.rows[0].status).toBe('VERMELHO');
  });

  test('trava de preços por Selo: nunca mistura unitários entre Selo A01 e Selo A02', () => {
    const db = createEmptyDatabase();
    const uA01 = makeBaseUnit({
      id: 'u-a01',
      nomeArquivoPdf: 'QA_U01_LE_11111111111_Ana.pdf',
      cabecalho: { ...makeBaseUnit().cabecalho, selo: 'A', unidadeHabitacional: '1', cpfLimpo: '11111111111', proprietario: 'Ana' },
    });
    const uA02Base = makeBaseUnit({
      id: 'u-a02',
      nomeArquivoPdf: 'QA_U02_LE_22222222222_Bia.pdf',
      cabecalho: { ...makeBaseUnit().cabecalho, selo: 'A', unidadeHabitacional: '2', cpfLimpo: '22222222222', proprietario: 'Bia', valorTotalLaudo: 1040 },
      valorOriginal: 1040,
      leituraPdf: { observacoes: '', paginaObservacoes: 6, quantidadeDeclarada: 8, totalDeclarado: 1040 },
    });
    // No Selo A02, o mesmo SINAPI 91924 custa R$ 7,00 (data-base diferente do A01 que custa R$ 5,00)
    uA02Base.itens = uA02Base.itens.map((it) =>
      it.codigoSinapi === '91924' ? { ...it, valorUnitario: 7, valorTotal: 70 } : it
    );
    uA02Base.osExcelSnapshot = {
      ...uA02Base.osExcelSnapshot,
      arquivo: 'QA_U02_LE_22222222222_Bia.xlsx',
      cpfLimpo: '22222222222',
      seloUh: 'A02',
      proprietario: 'Bia',
      totalReportado: 1040,
      totalCalculado: 1040,
      itens: uA02Base.osExcelSnapshot.itens.map((it) =>
        it.codigoSinapi === '91924' ? { ...it, valorUnitario: 7, valorTotal: 140 } : it
      ),
    };

    db.morarBemUnits = [uA01, uA02Base];
    const res = buildPreExecAudit(db, 16200);
    const rowA1 = res.rows.find((r) => r.selo === 'A1');
    const rowA2 = res.rows.find((r) => r.selo === 'A2');
    expect(rowA1?.status).toBe('VERDE');
    expect(rowA2?.status).toBe('VERDE');
    expect(rowA1?.sinapiComparativo.find((s) => s.codigoSinapi === '91924')?.unitPricesExcel).toEqual([5]);
    expect(rowA2?.sinapiComparativo.find((s) => s.codigoSinapi === '91924')?.unitPricesExcel).toEqual([7]);
    expect(res.summary.divergenciasUnitarioTotal).toBe(0);
  });

  test('Só PDF não bloqueia e confronta contra Teto Orçamentário Padrão', () => {
    const db = createEmptyDatabase();
    const uOnlyPdf = makeBaseUnit({
      osExcelSnapshot: undefined,
      valorOriginal: 17000,
      leituraPdf: { observacoes: '', paginaObservacoes: 6, quantidadeDeclarada: 8, totalDeclarado: 17000 },
    });
    db.morarBemUnits = [uOnlyPdf];
    const res = buildPreExecAudit(db, 16200);
    expect(res.rows[0].status).toBe('AMARELO');
    expect(res.rows[0].statusLabel).toBe('SÓ PDF (SEM EXCEL)');
    expect(res.rows[0].acimaDoTeto).toBe(true);
    expect(res.rows[0].diferenca).toBe(800);
  });

  test('audita os 7 grupos básicos × quadro OBSERVAÇÕES (justificada vs risco de estouro)', () => {
    const db = createEmptyDatabase();
    const withoutElec = (obs) => {
      const base = makeBaseUnit();
      base.itens = base.itens.filter((i) => i.codigoSinapi !== '91924');
      base.osExcelSnapshot.itens = base.osExcelSnapshot.itens.filter((i) => i.codigoSinapi !== '91924');
      base.valorOriginal = 900;
      base.leituraPdf = { observacoes: obs, paginaObservacoes: 6, quantidadeDeclarada: 6, totalDeclarado: 900 };
      base.osExcelSnapshot.totalReportado = 900;
      base.osExcelSnapshot.totalCalculado = 900;
      return base;
    };

    db.morarBemUnits = [withoutElec('')];
    const resRisco = buildPreExecAudit(db, 16200);
    expect(resRisco.rows[0].status).toBe('VERMELHO');
    expect(resRisco.rows[0].statusLabel).toBe('RISCO DE ESTOURO');
    expect(resRisco.rows[0].servicosFaltantesSemJustificativa).toContain('Elétrica');

    db.morarBemUnits = [withoutElec('Morador não deseja intervenção nas instalações elétricas.')];
    const resJust = buildPreExecAudit(db, 16200);
    expect(resJust.rows[0].status).toBe('VERDE');
    expect(resJust.rows[0].servicosFaltantesSemJustificativa).toEqual([]);
  });

  test('parser Excel lê exatamente cabeçalho na linha 3 (19 colunas) e arredonda floating artifacts', async () => {
    const wb = XLSX.utils.book_new();
    const aoa = [
      ['TÍTULO DO RELATÓRIO — LINHA 1'],
      ['METADADOS — LINHA 2'],
      [
        'Laudo', 'Data visita', 'Titular', 'CPF', 'Município', 'Núcleo', 'Poligonal',
        'Setor', 'Quadra', 'Unidade', 'Lote', 'Item', 'Tipo de serviço', 'Código SINAPI',
        'Serviço', 'Unidade medida', 'Quantidade', 'Preço unitário', 'Valor total',
      ],
      [
        'L-202', '10/01/2027', 'João Souza', '079.440.154-64', 'RECIFE', 'N1', 'Pol 1',
        'S1', 'QA', 'U01', 'L1', '1', 'REVESTIMENTOS', '87535',
        'Reboco interno', 'M²', 10, 42.16, 421.59999999999997,
      ],
    ];
    XLSX.utils.book_append_sheet(wb, XLSX.utils.aoa_to_sheet(aoa), 'Dados');
    const buf = XLSX.write(wb, { bookType: 'xlsx', type: 'array' });
    const file = new File([buf], 'QA_U01_LE_07944015464_Joao_Souza.xlsx');

    const records = await extrairOsExcelPorCpf(file);
    expect(records.length).toBe(1);
    expect(records[0].snapshot.cabecalhoLinha3).toBe(true);
    expect(records[0].snapshot.cpfLimpo).toBe('07944015464');
    expect(records[0].snapshot.laudo).toBe('L-202');
    expect(records[0].snapshot.itens[0].valorTotal).toBe(421.6);
    expect(records[0].snapshot.totalCalculado).toBe(421.6);
  });

  test('pareamento automático por CPF interno funciona em qualquer ordem e com nomes diferentes', () => {
    const base = makeBaseUnit();
    // Caso 1: Pasta Excel carregada primeiro (sem PDF, nome genérico)
    const excelOnly = {
      ...base,
      id: 'xls-1',
      nomeArquivoPdf: '',
      itens: [],
      leituraPdf: undefined,
      osExcelSnapshot: { ...base.osExcelSnapshot, arquivo: 'lote_planilha_01.xlsx' },
    };
    const db = createEmptyDatabase();
    db.morarBemUnits = mesclarUnidadesMorarBem([], [excelOnly]);
    const beforePdf = buildPreExecAudit(db, 16200);
    expect(beforePdf.rows[0].status).toBe('AMARELO');
    expect(beforePdf.rows[0].parTipo).toBe('SO_EXCEL');

    // Pasta PDF carregada depois (sem Excel, nome totalmente diferente, mesmo CPF interno)
    const pdfOnly = {
      ...base,
      id: 'pdf-1',
      nomeArquivoPdf: 'SCAN_LAUDO_DIFERENTE.pdf',
      osExcelSnapshot: undefined,
    };
    db.morarBemUnits = mesclarUnidadesMorarBem(db.morarBemUnits, [pdfOnly]);
    const afterPdf = buildPreExecAudit(db, 16200);
    expect(afterPdf.rows.length).toBe(1);
    expect(afterPdf.rows[0].parTipo).toBe('PAR_COMPLETO');
    expect(afterPdf.rows[0].status).toBe('VERDE');

    // Caso 2: PDF carregado primeiro mesmo com 0 itens extraídos + Excel carregado depois
    const pdfSemItens = {
      ...base,
      id: 'pdf-empty',
      nomeArquivoPdf: 'LAUDO_CAPA_SEM_ITENS.pdf',
      itens: [],
      osExcelSnapshot: undefined,
    };
    const merged2 = mesclarUnidadesMorarBem([pdfSemItens], [excelOnly]);
    expect(merged2.length).toBe(1);
    expect(merged2[0].nomeArquivoPdf).toBe('LAUDO_CAPA_SEM_ITENS.pdf');
    expect(merged2[0].osExcelSnapshot?.arquivo).toBe('lote_planilha_01.xlsx');
  });

  test('normaliza Selo sem zeros à esquerda, exibe Laudo real sem fallback UH, limpa extensões do Titular e calcula veredito do lote', () => {
    expect(formatarSeloSemZeros('A01')).toBe('A1');
    expect(formatarSeloSemZeros('A02')).toBe('A2');
    expect(formatarSeloSemZeros('G01')).toBe('G1');
    expect(formatarSeloSemZeros('A22')).toBe('A22');
    expect(formatarSeloSemZeros('A202')).toBe('A202');
    expect(formatarSeloSemZeros('A00')).toBe('A0');

    const db = createEmptyDatabase();
    const uComLaudo = makeBaseUnit({
      id: 'u-laudo',
      nomeArquivoPdf: 'QG_U01_LE_11111111111_Estelita_Maria.pdf',
      cabecalho: {
        ...makeBaseUnit().cabecalho,
        selo: 'G',
        quadra: 'G',
        unidadeHabitacional: '1',
        cpfLimpo: '11111111111',
        proprietario: 'ESTELITA MARIA DA SILVA.xlsx',
      },
      osExcelSnapshot: {
        ...makeBaseUnit().osExcelSnapshot,
        arquivo: 'ESTELITA MARIA DA SILVA.xlsx',
        seloUh: 'G01',
        cpfLimpo: '11111111111',
        proprietario: 'ESTELITA MARIA DA SILVA.xlsx',
        laudo: '9206',
        totalCalculado: 18000,
        totalReportado: 18000,
      },
    });
    const uSemLaudo = makeBaseUnit({
      id: 'u-sem-laudo',
      nomeArquivoPdf: 'QB_U02_LE_22222222222_Amara_Leite.pdf',
      cabecalho: {
        ...makeBaseUnit().cabecalho,
        selo: 'B',
        quadra: 'B',
        unidadeHabitacional: '2',
        cpfLimpo: '22222222222',
        proprietario: 'Amara Leite da Silva.pdf',
      },
      osExcelSnapshot: {
        ...makeBaseUnit().osExcelSnapshot,
        arquivo: 'Amara Leite da Silva.xlsx',
        seloUh: 'B02',
        cpfLimpo: '22222222222',
        proprietario: 'Amara Leite da Silva.pdf',
        laudo: '',
        totalCalculado: 15000,
        totalReportado: 15000,
      },
    });

    db.morarBemUnits = [uComLaudo, uSemLaudo];
    const res = buildPreExecAudit(db, 16200);
    const rowG1 = res.rows.find((r) => r.selo === 'G1');
    const rowB2 = res.rows.find((r) => r.selo === 'B2');

    expect(rowG1?.laudo).toBe('9206');
    expect(rowG1?.titular).toBe('ESTELITA MARIA DA SILVA');
    expect(rowB2?.laudo).toBe('—');
    expect(rowB2?.titular).toBe('Amara Leite da Silva');

    expect(res.summary.orcamentoTotalTeto).toBe(32400);
    expect(res.summary.valorTotalProjetado).toBe(33000);
    expect(res.summary.saldoOuEstouro).toBe(600);
    expect(res.summary.acimaTetoQtd).toBe(1);
    expect(res.summary.acimaTetoExcessoValor).toBe(1800);
    expect(res.summary.percentualTeto).toBe(101.85);
  });

  test('parser Excel captura coluna Nº Laudo mesmo preenchida só na 2ª linha do CPF e remove zeros do Selo', async () => {
    const { formatarSeloUhCodigo, limparNomeTitular, parseNomeArquivoLaudo } = await import(
      '../lib/morarBemEngine'
    );
    expect(formatarSeloUhCodigo('A01')).toBe('A1');
    expect(formatarSeloUhCodigo('A02')).toBe('A2');
    expect(formatarSeloUhCodigo('G01')).toBe('G1');
    expect(formatarSeloUhCodigo('A22')).toBe('A22');
    expect(formatarSeloUhCodigo('A202')).toBe('A202');
    expect(formatarSeloUhCodigo('A00')).toBe('A0');
    expect(parseNomeArquivoLaudo('QG_U01_LE_11111111111_Estelita_Silva.xlsx').seloUh).toBe('G1');
    expect(parseNomeArquivoLaudo('QG_U01_LE_11111111111_Estelita_Silva.xlsx').proprietario).toBe(
      'Estelita Silva'
    );
    expect(limparNomeTitular('ESTELITA MARIA DA SILVA.xlsx')).toBe('ESTELITA MARIA DA SILVA');
    expect(limparNomeTitular('Amara Leite da Silva.pdf')).toBe('Amara Leite da Silva');

    const wb = XLSX.utils.book_new();
    const aoa = [
      ['TÍTULO'],
      ['META'],
      [
        'Nº Laudo', 'Data visita', 'Titular', 'CPF', 'Município', 'Núcleo', 'Poligonal',
        'Setor', 'Quadra', 'Unidade', 'Lote', 'Item', 'Tipo de serviço', 'Código SINAPI',
        'Serviço', 'Unidade medida', 'Quantidade', 'Preço unitário', 'Valor total',
      ],
      [
        '', '10/01/2027', 'Maria Teste.xlsx', '079.440.154-64', 'RECIFE', 'N1', 'Pol 1',
        'S1', 'QG', 'U01', 'L1', '1', 'REVESTIMENTOS', '87535',
        'Reboco interno', 'M²', 10, 42, 420,
      ],
      [
        '4380', '10/01/2027', 'Maria Teste.xlsx', '079.440.154-64', 'RECIFE', 'N1', 'Pol 1',
        'S1', 'QG', 'U01', 'L1', '2', 'PINTURA', '88489',
        'Pintura látex', 'M²', 5, 20, 100,
      ],
    ];
    XLSX.utils.book_append_sheet(wb, XLSX.utils.aoa_to_sheet(aoa), 'Dados');
    const buf = XLSX.write(wb, { bookType: 'xlsx', type: 'array' });
    const file = new File([buf], 'Maria Teste.xlsx');

    const records = await extrairOsExcelPorCpf(file);
    expect(records.length).toBe(1);
    expect(records[0].snapshot.laudo).toBe('4380');
    expect(records[0].snapshot.seloUh).toBe('G1');
    expect(records[0].snapshot.proprietario).toBe('Maria Teste');
  });

  test('deduplica registros repetidos com o mesmo CPF sem dobrar linhas nem o orçamento do lote', () => {
    const db = createEmptyDatabase();
    const u1 = makeBaseUnit({
      id: 'dup-old-id',
      nomeArquivoPdf: 'QA_U01_LE_07944015464_Maria_Silva.pdf',
      osExcelSnapshot: { ...makeBaseUnit().osExcelSnapshot, laudo: '' },
    });
    const u2 = makeBaseUnit({
      id: 'dup-new-id',
      nomeArquivoPdf: '',
      osExcelSnapshot: { ...makeBaseUnit().osExcelSnapshot, laudo: '9206', totalCalculado: 1000 },
    });
    db.morarBemUnits = [u1, u2];
    const res = buildPreExecAudit(db, 16200);
    expect(res.rows.length).toBe(1);
    expect(res.rows[0].parTipo).toBe('PAR_COMPLETO');
    expect(res.rows[0].laudo).toBe('9206');
    expect(res.summary.totalSelos).toBe(1);
    expect(res.summary.valorTotalProjetado).toBe(1000);
    expect(res.summary.orcamentoTotalTeto).toBe(16200);
  });

  test('classifica automaticamente como PLANILHA DESATUALIZADA quando |Excel - PDF| > 30% ou > R$ 2.000,00', () => {
    const db = createEmptyDatabase();

    // Caso 1: > 30% mesmo com valor absoluto < R$ 2.000,00 (PDF = 1000, Excel = 1350 -> 35%)
    const uPct = makeBaseUnit({
      id: 'u-pct',
      osExcelSnapshot: { ...makeBaseUnit().osExcelSnapshot, totalCalculado: 1350, totalReportado: 1350 },
    });
    db.morarBemUnits = [uPct];
    const rowPct = buildPreExecAudit(db, 16200).rows[0];
    expect(rowPct.planilhaDesatualizada).toBe(true);
    expect(rowPct.diferencaPercentual).toBe(35);
    expect(rowPct.motivoAlerta.startsWith(PLANILHA_DESATUALIZADA_TAG)).toBe(true);

    // Caso 2: > R$ 2.000,00 mesmo com percentual <= 30% (PDF = 10000, Excel = 12200 -> 22% / +R$ 2.200)
    const uVal = makeBaseUnit({
      id: 'u-val',
      valorOriginal: 10000,
      leituraPdf: { observacoes: '', paginaObservacoes: 6, quantidadeDeclarada: 7, totalDeclarado: 10000 },
      osExcelSnapshot: { ...makeBaseUnit().osExcelSnapshot, totalCalculado: 12200, totalReportado: 12200 },
    });
    db.morarBemUnits = [uVal];
    const rowVal = buildPreExecAudit(db, 16200).rows[0];
    expect(rowVal.planilhaDesatualizada).toBe(true);
    expect(rowVal.diferencaPercentual).toBe(22);
    expect(rowVal.motivoAlerta).toContain(PLANILHA_DESATUALIZADA_TAG);

    // Caso 3: <= 30% e <= R$ 2.000,00 -> não recebe a tag
    const uSmall = makeBaseUnit({
      id: 'u-small',
      osExcelSnapshot: { ...makeBaseUnit().osExcelSnapshot, totalCalculado: 1200, totalReportado: 1200 },
    });
    db.morarBemUnits = [uSmall];
    const rowSmall = buildPreExecAudit(db, 16200).rows[0];
    expect(rowSmall.planilhaDesatualizada).toBe(false);
    expect(rowSmall.diferencaPercentual).toBe(20);
    expect(rowSmall.motivoAlerta).not.toContain(PLANILHA_DESATUALIZADA_TAG);

    // Caso 4: Sem par (Só PDF) -> não dispara
    const uOnlyPdf = makeBaseUnit({ id: 'u-only-pdf', osExcelSnapshot: undefined });
    db.morarBemUnits = [uOnlyPdf];
    const rowOnlyPdf = buildPreExecAudit(db, 16200).rows[0];
    expect(rowOnlyPdf.planilhaDesatualizada).toBe(false);
    expect(rowOnlyPdf.diferencaPercentual).toBeNull();
  });
});

describe('Etapa 2 — Leitura de Croqui, Áreas, WC e Fiação', () => {
  test('compara áreas extraídas do croqui/ambientes com o quadro resumido e detecta dimensões', () => {
    const db = createEmptyDatabase();
    const u = makeBaseUnit({
      ambientes: [
        { id: 'a1', nome: 'SALA', areaM2: 12, rebocoM2: 20, pinturaM2: 20, ehBanheiro: false },
        { id: 'a2', nome: 'COZINHA', areaM2: 8, rebocoM2: 10, pinturaM2: 10, ehBanheiro: false },
        { id: 'a3', nome: 'WC', areaM2: 3, rebocoM2: 0, pinturaM2: 0, ehBanheiro: true },
      ],
      itens: [
        { id: 'p1', codigoSinapi: '87246', categoria: 'PISO', descricao: 'Revestimento de piso cerâmico 3,00x4,00m', unidade: 'M²', quantidade: 23.5, valorUnitario: 60, valorTotal: 1410 },
        { id: 'r1', codigoSinapi: '87535', categoria: 'REVESTIMENTOS', descricao: 'Reboco interno', unidade: 'M²', quantidade: 30, valorUnitario: 50, valorTotal: 1500 },
        { id: 'pt1', codigoSinapi: '88489', categoria: 'PINTURA', descricao: 'Pintura látex', unidade: 'M²', quantidade: 50, valorUnitario: 20, valorTotal: 1000 },
        { id: 'f1', codigoSinapi: '96111', categoria: 'FORRO PVC', descricao: 'Forro PVC', unidade: 'M²', quantidade: 23, valorUnitario: 40, valorTotal: 920 },
      ],
      osExcelSnapshot: { ...makeBaseUnit().osExcelSnapshot, itens: [] },
    });
    db.morarBemUnits = [u];
    const row = buildPreExecAudit(db, 16200).rows[0];
    const etapa2 = buildEtapa2Audit(row);

    expect(etapa2.temCroquiExplicito).toBe(true);
    expect(etapa2.origemAreas).toBe('AMBIENTES_PDF');
    expect(etapa2.areaTotalCroquiM2).toBe(23);
    expect(etapa2.dimensoesDetectadas.length).toBeGreaterThan(0);

    const piso = etapa2.areasComparativo.find((r) => r.id === 'piso');
    const reboco = etapa2.areasComparativo.find((r) => r.id === 'reboco');
    const pintura = etapa2.areasComparativo.find((r) => r.id === 'pintura');
    const wcParede = etapa2.areasComparativo.find((r) => r.id === 'wc_parede');
    expect(piso?.status).toBe('OK');
    expect(reboco?.status).toBe('OK');
    expect(pintura?.status).toBe('DIVERGENTE');
    expect(pintura?.diferenca).toBe(20);
    expect(wcParede?.status).toBe('SEM_COTA');
    expect(wcParede?.detalhe).toContain('3,00 m²');
  });

  test('marca SEM_COTA e não inventa medidas quando há apenas template padrão sem extração', () => {
    const db = createEmptyDatabase();
    const u = makeBaseUnit({
      ambientes: [
        { id: 't1', nome: 'Sala', areaM2: 12, rebocoM2: 0, pinturaM2: 0, ehBanheiro: false },
        { id: 't2', nome: 'Cozinha', areaM2: 8, rebocoM2: 0, pinturaM2: 0, ehBanheiro: false },
        { id: 't3', nome: 'Quarto 01', areaM2: 10, rebocoM2: 0, pinturaM2: 0, ehBanheiro: false },
        { id: 't4', nome: 'Banheiro / WC', areaM2: 3, rebocoM2: 0, pinturaM2: 0, ehBanheiro: true },
      ],
    });
    db.morarBemUnits = [u];
    const row = buildPreExecAudit(db, 16200).rows[0];
    const etapa2 = buildEtapa2Audit(row);

    expect(etapa2.temCroquiExplicito).toBe(false);
    expect(etapa2.origemAreas).toBe('ESTIMATIVA_PADRAO');
    expect(etapa2.areaTotalCroquiM2).toBeNull();
    expect(etapa2.areasComparativo.every((a) => a.status === 'SEM_COTA')).toBe(true);
  });

  test('audita WC: SIM, NÃO (risco de estouro) e RECUSADO PELO MORADOR (com e sem economia potencial)', () => {
    const db = createEmptyDatabase();

    // 1) SIM: item hidráulico/sanitário presente sem recusa
    db.morarBemUnits = [makeBaseUnit()];
    const wcSim = buildEtapa2Audit(buildPreExecAudit(db, 16200).rows[0]).wc;
    expect(wcSim.vereditoLabel).toBe('SIM');
    expect(wcSim.economiaPotencial).toBe(false);
    expect(wcSim.riscoEstouro).toBe(false);

    // 2) NÃO: sem itens de WC e sem recusa -> risco de estouro
    const noWcUnit = makeBaseUnit();
    noWcUnit.itens = noWcUnit.itens.filter((i) => i.codigoSinapi !== '86888');
    db.morarBemUnits = [noWcUnit];
    const wcNao = buildEtapa2Audit(buildPreExecAudit(db, 16200).rows[0]).wc;
    expect(wcNao.vereditoLabel).toBe('NÃO');
    expect(wcNao.riscoEstouro).toBe(true);

    // 3) RECUSADO PELO MORADOR sem itens
    const refusedClean = makeBaseUnit({
      leituraPdf: {
        observacoes: 'Morador não deseja intervenção no banheiro pois já foi reformado.',
        paginaObservacoes: 6,
        quantidadeDeclarada: 6,
        totalDeclarado: 700,
      },
    });
    refusedClean.itens = refusedClean.itens.filter((i) => i.codigoSinapi !== '86888');
    db.morarBemUnits = [refusedClean];
    const wcRefOk = buildEtapa2Audit(buildPreExecAudit(db, 16200).rows[0]).wc;
    expect(wcRefOk.vereditoLabel).toBe('RECUSADO PELO MORADOR');
    expect(wcRefOk.economiaPotencial).toBe(false);
    expect(wcRefOk.riscoEstouro).toBe(false);

    // 4) RECUSADO PELO MORADOR com itens orçados -> economia potencial
    const refusedWithItems = makeBaseUnit({
      leituraPdf: {
        observacoes: 'Morador recusou reforma do WC e pediu para manter como está.',
        paginaObservacoes: 6,
        quantidadeDeclarada: 7,
        totalDeclarado: 1000,
      },
    });
    db.morarBemUnits = [refusedWithItems];
    const wcRefEcon = buildEtapa2Audit(buildPreExecAudit(db, 16200).rows[0]).wc;
    expect(wcRefEcon.vereditoLabel).toBe('RECUSADO PELO MORADOR');
    expect(wcRefEcon.economiaPotencial).toBe(true);
    expect(wcRefEcon.valorEconomiaPotencial).toBe(300);
  });

  test('audita instalações elétricas: COMPATIVEL, RECUSADO_PELO_MORADOR e ECONOMIA_POTENCIAL', () => {
    const db = createEmptyDatabase();

    // 1) COMPATIVEL: fiação 1,5 + 2,5 + eletroduto 91834 + QDC 101876 + disjuntor
    const elecOk = makeBaseUnit({
      itens: [
        { id: 'e1', codigoSinapi: '91924', categoria: 'ELÉTRICA', descricao: 'Cabo flexível 1,5mm²', unidade: 'M', quantidade: 30, valorUnitario: 5, valorTotal: 150 },
        { id: 'e2', codigoSinapi: '91926', categoria: 'ELÉTRICA', descricao: 'Cabo flexível 2,5mm²', unidade: 'M', quantidade: 40, valorUnitario: 7, valorTotal: 280 },
        { id: 'e3', codigoSinapi: '91834', categoria: 'ELÉTRICA', descricao: 'Eletroduto PVC 25mm', unidade: 'M', quantidade: 25, valorUnitario: 6, valorTotal: 150 },
        { id: 'e4', codigoSinapi: '101876', categoria: 'ELÉTRICA', descricao: 'Quadro de distribuição QDC', unidade: 'UN', quantidade: 1, valorUnitario: 120, valorTotal: 120 },
        { id: 'e5', codigoSinapi: '93653', categoria: 'ELÉTRICA', descricao: 'Disjuntor monopolar 16A', unidade: 'UN', quantidade: 3, valorUnitario: 25, valorTotal: 75 },
      ],
      osExcelSnapshot: { ...makeBaseUnit().osExcelSnapshot, itens: [] },
    });
    db.morarBemUnits = [elecOk];
    const elCompat = buildEtapa2Audit(buildPreExecAudit(db, 16200).rows[0]).eletrica;
    expect(elCompat.veredito).toBe('COMPATIVEL');
    expect(elCompat.valorTotalEletrica).toBe(775);

    // 2) RECUSADO_PELO_MORADOR sem itens
    const elecRefClean = makeBaseUnit({
      leituraPdf: {
        observacoes: 'Morador dispensou a troca da fiação elétrica por estar em bom estado.',
        paginaObservacoes: 6,
        quantidadeDeclarada: 5,
        totalDeclarado: 500,
      },
      itens: makeBaseUnit().itens.filter((i) => i.codigoSinapi !== '91924'),
      osExcelSnapshot: { ...makeBaseUnit().osExcelSnapshot, itens: [] },
    });
    db.morarBemUnits = [elecRefClean];
    const elRefOk = buildEtapa2Audit(buildPreExecAudit(db, 16200).rows[0]).eletrica;
    expect(elRefOk.veredito).toBe('RECUSADO_PELO_MORADOR');

    // 3) ECONOMIA_POTENCIAL: recusa explícita com itens elétricos orçados
    const elecRefWithItems = makeBaseUnit({
      leituraPdf: {
        observacoes: 'Morador não autorizou intervenção elétrica.',
        paginaObservacoes: 6,
        quantidadeDeclarada: 7,
        totalDeclarado: 1000,
      },
      osExcelSnapshot: { ...makeBaseUnit().osExcelSnapshot, itens: [] },
    });
    db.morarBemUnits = [elecRefWithItems];
    const elEcon = buildEtapa2Audit(buildPreExecAudit(db, 16200).rows[0]).eletrica;
    expect(elEcon.veredito).toBe('ECONOMIA_POTENCIAL');
    expect(elEcon.valorTotalEletrica).toBe(100);
  });
});

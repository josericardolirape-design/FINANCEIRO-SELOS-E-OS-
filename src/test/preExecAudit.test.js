import { describe, expect, test } from 'bun:test';
import * as XLSX from 'xlsx';
import {
  buildPreExecAudit,
  mascararCpfLgpd,
  normalizarCpf11,
  PRE_EXEC_TOLERANCIA,
} from '../lib/preExecAudit';
import { extrairOsExcelPorCpf } from '../lib/osAuditEngine';
import { mesclarUnidadesMorarBem } from '../lib/morarBemEngine';
import { createEmptyDatabase } from '../lib/db';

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
    const rowA01 = res.rows.find((r) => r.selo === 'A01');
    const rowA02 = res.rows.find((r) => r.selo === 'A02');
    expect(rowA01?.status).toBe('VERDE');
    expect(rowA02?.status).toBe('VERDE');
    expect(rowA01?.sinapiComparativo.find((s) => s.codigoSinapi === '91924')?.unitPricesExcel).toEqual([5]);
    expect(rowA02?.sinapiComparativo.find((s) => s.codigoSinapi === '91924')?.unitPricesExcel).toEqual([7]);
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
});

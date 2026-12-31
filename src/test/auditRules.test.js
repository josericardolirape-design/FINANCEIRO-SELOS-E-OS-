import { describe, expect, test } from 'bun:test';
import {
  decidirWcLiteral,
  mascararCpf,
  normalizarCpf,
  parseSeloFromCodigo,
  validarCpf,
} from '../lib/auditRules';
import { filtrarArquivosDuplicados } from '../lib/fileCollector';

describe('Regras obrigatórias de auditoria (LGPD, Selo, Duplicados, WC)', () => {
  test('normaliza e mascara CPF conforme LGPD', () => {
    expect(normalizarCpf('00123456789')).toBe('00123456789');
    expect(normalizarCpf('123456789')).toBe('00123456789');
    expect(mascararCpf('00123456789')).toBe('***.***.567-**');
    expect(mascararCpf('123')).toBe('Não informado');
  });

  test('valida dígito verificador de CPF', () => {
    expect(validarCpf('52998224725')).toBe(true);
    expect(validarCpf('52998224724')).toBe(false);
    expect(validarCpf('11111111111')).toBe(false);
  });

  test('converte código em selo de agrupamento conforme regra Q*', () => {
    expect(parseSeloFromCodigo('QA_U01')).toMatchObject({ valid: true, selo: 'A1' });
    expect(parseSeloFromCodigo('QAB_U02')).toMatchObject({ valid: true, selo: 'AB2' });
    expect(parseSeloFromCodigo('QAJ_U08')).toMatchObject({ valid: true, selo: 'AJ8' });
    expect(parseSeloFromCodigo('QA_U121')).toMatchObject({ valid: true, selo: 'A121' });
    expect(parseSeloFromCodigo('XA_U01').valid).toBe(false);
  });

  test('bloqueia cópias como DUPLICADO_POR_VERSAO e sem canônico como SEM_ARQUIVO_CANONICO', () => {
    const mk = (name, lastModified = 1000) =>
      ({ name, lastModified });

    const r1 = filtrarArquivosDuplicados(
      [mk('OS_01.pdf', 1000), mk('OS_01 (1).pdf', 2000), mk('OS_01 - cópia.pdf', 3000)],
      new Set()
    );
    expect(r1.uniqueFiles.map((f) => f.name)).toEqual(['OS_01.pdf']);
    expect(r1.blockedEntries.every((b) => b.reason === 'DUPLICADO_POR_VERSAO')).toBe(true);

    const r2 = filtrarArquivosDuplicados([mk('OS_99 (1).pdf', 2000)], new Set());
    expect(r2.uniqueFiles).toHaveLength(0);
    expect(r2.blockedEntries[0].reason).toBe('SEM_ARQUIVO_CANONICO');
  });

  test('decisão WC detecta conflito entre recusa literal e louças no orçamento', () => {
    const res = decidirWcLiteral({
      id: 'u1',
      nomeArquivoPdf: 'teste.pdf',
      leituraPdf: {
        observacoes: 'Beneficiário não autoriza reforma no banheiro.',
        paginaObservacoes: 3,
        quantidadeDeclarada: 1,
        totalDeclarado: 500,
      },
      itens: [
        {
          id: 'i1',
          codigoSinapi: '86888',
          categoria: 'WC',
          descricao: 'Vaso sanitário com caixa acoplada',
          unidade: 'UN',
          quantidade: 1,
          valorUnitario: 500,
          valorTotal: 500,
        },
      ],
      complementos: [],
      ambientes: [],
      cabecalho: {
        selo: 'A1',
        poligonal: '',
        setor: '',
        quadra: 'A',
        unidadeHabitacional: '1',
        proprietario: 'Teste',
        cpf: '',
        cpfLimpo: '',
        rg: '',
        telefone: '',
        bairro: '',
        cidade: '',
        estado: 'PE',
        endereco: '',
        cep: '',
        diagnosticoInicial: '',
        diagnosticoWc: 'ausente',
        valorTotalLaudo: 500,
        auditoriaReconciliacao: '',
      },
      limiteOrcamento: 16200,
      valorOriginal: 500,
      saldoInicial: 15700,
      createdAt: '',
      updatedAt: '',
    });
    expect(res.decisao).toBe('PARCIAL');
    expect(res.conflitoRevisao).toBe(true);
    expect(res.trechoLiteral.toLowerCase()).toContain('não autoriza');
  });
});

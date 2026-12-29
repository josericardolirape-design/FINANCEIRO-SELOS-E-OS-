import React, { useMemo, useState } from 'react';
import {
  ArrowRight,
  FolderUp,
  SlidersHorizontal,
  Table2,
  GitCompareArrows,
  Layers,
  Check,
} from 'lucide-react';
import type {
  AppDatabase,
  AppRoute,
  MorarBemUnit,
  SelosRecord,
  SinapiPriceEntry,
} from '../types';
import { formatCurrencyBRL } from '../lib/db';
import { gerarCruzamentoCompleto } from '../lib/reconciliationEngine';
import { formatarSeloUhCodigo } from '../lib/morarBemEngine';
import { ScrollableTable } from './ScrollableTable';

interface DashboardViewProps {
  db: AppDatabase;
  onNavigate: (route: AppRoute) => void;
  isCloudConnected: boolean;
  onChangeTetoPrograma: (novoTeto: number, aplicarNasUhs?: boolean) => void;
  onBatchImport?: (payload: {
    selosRecords: SelosRecord[];
    morarBemUnits: MorarBemUnit[];
    sinapiBanco: Record<string, SinapiPriceEntry>;
    sinapiPorSelo: Record<string, Record<string, SinapiPriceEntry>>;
  }) => void;
  onToast: (msg: string, tone?: 'ok' | 'err' | 'info') => void;
}

export const DashboardView: React.FC<DashboardViewProps> = ({
  db,
  onNavigate,
  onChangeTetoPrograma,
  onToast,
}) => {
  const [tetoInput, setTetoInput] = useState<string>(
    String(db.tetoPrograma || 16200)
  );
  React.useEffect(() => {
    setTetoInput(String(db.tetoPrograma || 16200));
  }, [db.tetoPrograma]);

  const { rows, summary } = useMemo(
    () => gerarCruzamentoCompleto(db, db.tetoPrograma || 16200),
    [
      db.morarBemUnits,
      db.selosRecords,
      db.wcSurveys,
      db.sinapiBanco,
      db.sinapiPorSelo,
      db.wireFormula,
      db.tetoPrograma,
    ]
  );

  const parseValor = (raw: string): number => {
    const s = raw.trim().replace(/[^\d.,]/g, '');
    if (!s) return NaN;
    if (s.includes(',') && s.includes('.')) {
      return Number(s.replace(/\./g, '').replace(',', '.'));
    }
    if (s.includes(',')) return Number(s.replace(',', '.'));
    if (/^\d+\.\d{1,2}$/.test(s)) return Number(s);
    return Number(s.replace(/\./g, ''));
  };

  const applyGlobalTeto = (aplicarEmTodos: boolean) => {
    const n = parseValor(tetoInput);
    if (!Number.isFinite(n) || n <= 0) {
      onToast('Informe um valor numérico válido para o teto global.', 'err');
      return;
    }
    const fixed = Number(n.toFixed(2));
    onChangeTetoPrograma(fixed, aplicarEmTodos);
    onToast(
      aplicarEmTodos
        ? `Teto global de ${formatCurrencyBRL(fixed)} aplicado em todos os selos.`
        : `Teto global atualizado para ${formatCurrencyBRL(fixed)}.`,
      'ok'
    );
  };

  const hasSelosBase = db.selosRecords.length > 0;
  const totalBase =
    rows.length > 0
      ? summary.somaEstimadoPosAnalise
      : hasSelosBase
        ? db.selosRecords.reduce((a, r) => a + r.valorOrcado, 0)
        : 0;
  const totalPago =
    rows.length > 0
      ? summary.somaValorPago
      : hasSelosBase
        ? db.selosRecords.reduce((a, r) => a + r.valorMedido, 0)
        : 0;
  const totalSaldo =
    rows.length > 0 ? summary.somaSaldoAPagar : totalBase - totalPago;

  const pendenciasTotal =
    summary.comErroEletricaCount +
    summary.comErroCalculoCount +
    summary.omissaoCeramicaWcCount;

  const previewRows = rows.slice(0, 18);

  const poligonalSummary = useMemo(() => {
    const catalogMap = new Map<
      string,
      { fiscais: string[]; uhsAutorizadas: number }
    >();
    for (const p of db.poligonais || []) {
      catalogMap.set(p.nome, { fiscais: p.fiscais, uhsAutorizadas: p.uhsAutorizadas });
    }
    const groups = new Map<
      string,
      {
        nome: string;
        count: number;
        totalPos: number;
        totalPago: number;
        acimaTeto: number;
        fiscais: string[];
        autorizadas: number;
      }
    >();
    for (const r of rows) {
      const key =
        r.poligonal && r.poligonal !== '—' ? r.poligonal : 'Sem poligonal';
      const cat = catalogMap.get(key);
      const cur = groups.get(key) || {
        nome: key,
        count: 0,
        totalPos: 0,
        totalPago: 0,
        acimaTeto: 0,
        fiscais: cat?.fiscais || [],
        autorizadas: cat?.uhsAutorizadas || 0,
      };
      cur.count += 1;
      cur.totalPos += r.valorEstimadoPosAnalise;
      cur.totalPago += r.valorPago;
      if (r.acimaDoTeto) cur.acimaTeto += 1;
      groups.set(key, cur);
    }
    return Array.from(groups.values()).sort((a, b) =>
      a.nome.localeCompare(b.nome, 'pt-BR')
    );
  }, [rows, db.poligonais]);

  return (
    <div className="space-y-5">
      {/* Cabeçalho direto ao ponto */}
      <div className="flex flex-col gap-3 sm:flex-row sm:items-end sm:justify-between">
        <div>
          <p className="text-xs font-medium text-[#857065]">
            Resumo executivo · Defina o parâmetro global e analise os selos linha a linha
          </p>
          <h1 className="mt-1 text-2xl font-extrabold tracking-tight text-[#2D1B14]">
            Visão Geral de Decisão
          </h1>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={() => onNavigate('biblioteca')}
            className="inline-flex min-h-[40px] items-center gap-2 rounded-xl bg-[#D94826] px-4 text-xs font-bold text-white transition-colors hover:bg-[#BE3C1E] whitespace-nowrap"
          >
            <FolderUp className="h-4 w-4" />
            <span>Enviar PDFs / Excel</span>
          </button>
          <button
            type="button"
            onClick={() => onNavigate('quantitativos')}
            className="inline-flex min-h-[40px] items-center gap-2 rounded-xl border border-[#E0D3C3] bg-white px-4 text-xs font-semibold text-[#2D1B14] hover:bg-[#F9F3EC] whitespace-nowrap"
          >
            <Layers className="h-4 w-4 text-[#C97A16]" />
            <span>Matriz de Atividades</span>
          </button>
        </div>
      </div>

      {/* 1º Passo: PARÂMETRO GLOBAL */}
      <section className="rounded-2xl border border-[#E8DFD3] bg-white p-4 sm:p-5">
        <div className="flex flex-col gap-4 lg:flex-row lg:items-center lg:justify-between">
          <div className="flex items-start gap-3">
            <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-[#FDF0EC] text-[#D94826]">
              <SlidersHorizontal className="h-4 w-4" />
            </div>
            <div>
              <h2 className="text-sm font-bold text-[#2D1B14]">
                Parâmetro Global · Teto por Selo
              </h2>
              <p className="mt-0.5 text-xs text-[#5E4B42]">
                Vale para todos os selos primeiro. Se precisar ajustar apenas um selo, clique nele dentro da Auditoria.
              </p>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <div className="flex items-stretch overflow-hidden rounded-xl border border-[#D8CBB9] bg-[#FCF9F4] focus-within:border-[#D94826]">
              <span className="flex items-center border-r border-[#E8DFD3] px-3 text-xs font-bold text-[#857065]">
                R$
              </span>
              <input
                type="text"
                inputMode="decimal"
                value={tetoInput}
                onChange={(e) => setTetoInput(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === 'Enter') applyGlobalTeto(true);
                }}
                aria-label="Teto global em reais"
                className="min-h-[38px] w-28 bg-white px-3 font-mono text-sm font-bold text-[#2D1B14] tabular-nums focus:outline-none"
              />
            </div>
            <button
              type="button"
              onClick={() => applyGlobalTeto(true)}
              className="inline-flex min-h-[38px] items-center gap-1.5 rounded-xl bg-[#2D1B14] px-4 text-xs font-bold text-white hover:bg-[#3F261C] whitespace-nowrap"
            >
              <Check className="h-3.5 w-3.5" />
              <span>Aplicar em todos</span>
            </button>
          </div>
        </div>
      </section>

      {/* 4 Indicadores Essenciais (limpos, sem borda grossa lateral) */}
      <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
        <div className="rounded-2xl border border-[#E8DFD3] bg-white p-4">
          <p className="text-xs font-medium text-[#857065]">Total Estimado (Pós-Análise)</p>
          <p className="mt-1.5 font-mono text-xl font-bold text-[#2D1B14] tabular-nums">
            {formatCurrencyBRL(totalBase)}
          </p>
          <p className="mt-1 text-[11px] text-[#5E4B42]">
            {rows.length} selo(s) avaliado(s)
          </p>
        </div>

        <div className="rounded-2xl border border-[#E8DFD3] bg-white p-4">
          <p className="text-xs font-medium text-[#857065]">Valor Já Pago / Medido</p>
          <p className="mt-1.5 font-mono text-xl font-bold text-[#2B7A4B] tabular-nums">
            {formatCurrencyBRL(totalPago)}
          </p>
          <p className="mt-1 text-[11px] text-[#5E4B42]">
            {summary.pagosCount} selo(s) com pagamento
          </p>
        </div>

        <div className="rounded-2xl border border-[#E8DFD3] bg-white p-4">
          <p className="text-xs font-medium text-[#857065]">Saldo a Pagar</p>
          <p
            className={`mt-1.5 font-mono text-xl font-bold tabular-nums ${
              totalSaldo < 0 ? 'text-[#B91C1C]' : 'text-[#2D1B14]'
            }`}
          >
            {formatCurrencyBRL(totalSaldo)}
          </p>
          <p className="mt-1 text-[11px] text-[#5E4B42]">
            {summary.acimaTetoCount > 0
              ? `${summary.acimaTetoCount} acima do teto`
              : 'Dentro do teto global'}
          </p>
        </div>

        <div className="rounded-2xl border border-[#E8DFD3] bg-white p-4">
          <p className="text-xs font-medium text-[#857065]">Pendências de Decisão</p>
          <p
            className={`mt-1.5 font-mono text-xl font-bold tabular-nums ${
              pendenciasTotal > 0 ? 'text-[#C97A16]' : 'text-[#2B7A4B]'
            }`}
          >
            {pendenciasTotal}
          </p>
          <p className="mt-1 text-[11px] text-[#5E4B42]">
            {summary.comErroEletricaCount} elétr. · {summary.omissaoCeramicaWcCount} WC ·{' '}
            {summary.comErroCalculoCount} cálculo
          </p>
        </div>
      </div>

      {/* Resumo por Poligonal (Coluna G do Excel + Cadastro Lateral) */}
      {poligonalSummary.length > 0 && (
        <section className="rounded-2xl border border-[#E8DFD3] bg-white">
          <div className="flex flex-col gap-2 border-b border-[#E8DFD3] px-4 py-3 sm:flex-row sm:items-center sm:justify-between">
            <div>
              <h2 className="text-sm font-bold text-[#2D1B14]">
                Resumo por Poligonal ({poligonalSummary.length})
              </h2>
              <p className="text-[11px] text-[#857065]">
                Agrupamento obtido pela Coluna G do Excel via CPF · gerencie fiscais e UHs autorizadas na aba Poligonais.
              </p>
            </div>
            <button
              type="button"
              onClick={() => onNavigate('poligonais')}
              className="inline-flex min-h-[32px] items-center gap-1 rounded-lg border border-[#E0D3C3] bg-[#FCF9F4] px-3 text-xs font-semibold text-[#2D1B14] hover:bg-[#F3E9DC] whitespace-nowrap self-start sm:self-auto"
            >
              <span>Gerenciar Poligonais →</span>
            </button>
          </div>
          <ScrollableTable>
            <table className="w-full min-w-[720px] border-collapse text-xs">
              <thead>
                <tr className="bg-[#F5ECE2] text-left font-semibold text-[#2D1B14]">
                  <th className="px-3.5 py-2.5">Poligonal</th>
                  <th className="px-3 py-2.5 text-center">Selos / Aut.</th>
                  <th className="px-3 py-2.5">Supervisão</th>
                  <th className="px-3 py-2.5 text-right">Pós-Análise</th>
                  <th className="px-3 py-2.5 text-right">Pago</th>
                  <th className="px-3 py-2.5 text-right">Saldo</th>
                  <th className="px-3 py-2.5 text-center">Acima Teto</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#EFE7DC]">
                {poligonalSummary.map((g) => (
                  <tr key={g.nome} className="hover:bg-[#FBF4EB]">
                    <td className="px-3.5 py-2 font-bold text-[#2D1B14] whitespace-nowrap">
                      {g.nome}
                    </td>
                    <td className="px-3 py-2 text-center font-mono text-[#5E4B42] whitespace-nowrap">
                      {g.count}
                      {g.autorizadas > 0 ? ` / ${g.autorizadas}` : ''}
                    </td>
                    <td className="px-3 py-2 text-[#5E4B42] max-w-[180px] truncate">
                      {g.fiscais.length > 0 ? g.fiscais.join(', ') : '—'}
                    </td>
                    <td className="px-3 py-2 text-right font-mono font-bold text-[#2D1B14] tabular-nums whitespace-nowrap">
                      {formatCurrencyBRL(g.totalPos)}
                    </td>
                    <td className="px-3 py-2 text-right font-mono text-[#2B7A4B] tabular-nums whitespace-nowrap">
                      {formatCurrencyBRL(g.totalPago)}
                    </td>
                    <td className="px-3 py-2 text-right font-mono text-[#5E4B42] tabular-nums whitespace-nowrap">
                      {formatCurrencyBRL(Math.max(0, g.totalPos - g.totalPago))}
                    </td>
                    <td className="px-3 py-2 text-center font-mono font-bold whitespace-nowrap">
                      <span className={g.acimaTeto > 0 ? 'text-[#B91C1C]' : 'text-[#2B7A4B]'}>
                        {g.acimaTeto}
                      </span>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </ScrollableTable>
        </section>
      )}

      {/* Tabela Direta estilo Excel (Selos empilhados um abaixo do outro) */}
      <section className="rounded-2xl border border-[#E8DFD3] bg-white">
        <div className="flex flex-col gap-2 border-b border-[#E8DFD3] px-4 py-3.5 sm:flex-row sm:items-center sm:justify-between">
          <div>
            <h2 className="text-sm font-bold text-[#2D1B14]">
              Selos em Fila ({rows.length})
            </h2>
            <p className="text-[11px] text-[#857065]">
              Memória de cálculo fica oculta para facilitar a leitura — clique em Auditoria para detalhar um selo.
            </p>
          </div>
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={() => onNavigate('cruzamento')}
              className="inline-flex min-h-[34px] items-center gap-1.5 rounded-lg border border-[#F2C3B5] bg-[#FDF0EC] px-3 text-xs font-bold text-[#9C2F16] hover:bg-[#FBE2DA] whitespace-nowrap"
            >
              <GitCompareArrows className="h-3.5 w-3.5" />
              <span>Abrir Auditoria Completa</span>
              <ArrowRight className="h-3.5 w-3.5" />
            </button>
          </div>
        </div>

        {previewRows.length === 0 ? (
          <div className="p-10 text-center">
            <p className="text-sm font-bold text-[#2D1B14]">
              Nenhum selo importado ainda
            </p>
            <p className="mx-auto mt-1 max-w-md text-xs text-[#5E4B42]">
              Envie seus PDFs e planilhas Excel na Biblioteca para ver todos os selos empilhados nesta tabela.
            </p>
            <button
              type="button"
              onClick={() => onNavigate('biblioteca')}
              className="mt-4 inline-flex min-h-[40px] items-center gap-2 rounded-xl bg-[#D94826] px-4 text-xs font-bold text-white hover:bg-[#BE3C1E]"
            >
              <FolderUp className="h-4 w-4" />
              <span>Ir para Biblioteca</span>
            </button>
          </div>
        ) : (
          <>
          <ScrollableTable>
            <table className="w-full min-w-[960px] border-collapse text-xs">
              <thead>
                <tr className="bg-[#2D1B14] text-left font-semibold text-[#F7F1E8]">
                  <th className="px-3.5 py-2.5">Selo</th>
                  <th className="px-3 py-2.5">Beneficiário</th>
                  <th className="px-3 py-2.5">Poligonal</th>
                  <th className="px-3 py-2.5 text-right">PDF</th>
                  <th className="px-3 py-2.5 text-right">Excel</th>
                  <th className="px-3 py-2.5">Sugestão</th>
                  <th className="px-3 py-2.5 text-right">Adequação</th>
                  <th className="px-3 py-2.5 text-right">Pós-Análise</th>
                  <th className="px-3 py-2.5 text-right">Pago</th>
                  <th className="px-3 py-2.5 text-center">Situação</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#EFE7DC]">
                {previewRows.map((r) => (
                  <tr
                    key={r.id}
                    onClick={() => onNavigate('cruzamento')}
                    className={`cursor-pointer transition-colors hover:bg-[#FBF4EB] ${
                      r.acimaDoTeto ? 'bg-[#FDF2F2]/60' : ''
                    }`}
                  >
                    <td className="px-3.5 py-2 font-mono font-bold text-[#2D1B14] whitespace-nowrap">
                      {formatarSeloUhCodigo(r.selo, r.uh)}
                    </td>
                    <td className="px-3 py-2 font-medium text-[#231611] max-w-[180px] truncate">
                      {r.proprietario}
                    </td>
                    <td className="px-3 py-2 text-[#5E4B42] max-w-[140px] truncate">
                      {r.poligonal}
                    </td>
                    <td className="px-3 py-2 text-right font-mono tabular-nums text-[#5E4B42] whitespace-nowrap">
                      {r.hasPdf ? formatCurrencyBRL(r.valorPdfOriginal) : '—'}
                    </td>
                    <td className="px-3 py-2 text-right font-mono tabular-nums text-[#5E4B42] whitespace-nowrap">
                      {r.hasExcel ? formatCurrencyBRL(r.valorExcelOrcado) : '—'}
                    </td>
                    <td className="px-3 py-2 max-w-[155px] truncate text-[11px] font-medium text-[#5E4B42]">
                      <span
                        className={
                          r.sugestaoAdequacao === 'Conforme'
                            ? 'text-[#2B7A4B]'
                            : 'text-[#9C2F16]'
                        }
                      >
                        {r.sugestaoAdequacao}
                      </span>
                    </td>
                    <td
                      className={`px-3 py-2 text-right font-mono font-semibold tabular-nums whitespace-nowrap ${
                        r.saldoAdequacao > 0
                          ? 'text-[#2B7A4B]'
                          : r.saldoAdequacao < 0
                            ? 'text-[#B91C1C]'
                            : 'text-[#C8B9AA]'
                      }`}
                    >
                      {r.valorAdicoes > 0 || r.valorSupressoes > 0
                        ? `${r.saldoAdequacao >= 0 ? '+' : ''}${formatCurrencyBRL(
                            r.saldoAdequacao
                          )}`
                        : '—'}
                    </td>
                    <td className="px-3 py-2 text-right font-mono font-bold tabular-nums text-[#2D1B14] whitespace-nowrap">
                      {formatCurrencyBRL(r.valorEstimadoPosAnalise)}
                    </td>
                    <td className="px-3 py-2 text-right font-mono tabular-nums text-[#2B7A4B] whitespace-nowrap">
                      {formatCurrencyBRL(r.valorPago)}
                    </td>
                    <td className="px-3 py-2 text-center font-semibold whitespace-nowrap">
                      <span
                        className={
                          r.acimaDoTeto
                            ? 'text-[#B91C1C]'
                            : r.audit.temAlgumErroCalculo || r.audit.eletrica.temProblema
                              ? 'text-[#C97A16]'
                              : 'text-[#2B7A4B]'
                        }
                      >
                        {r.acimaDoTeto
                          ? 'Acima teto'
                          : r.audit.temAlgumErroCalculo
                            ? 'Erro cálc.'
                            : r.audit.eletrica.temProblema
                              ? 'Alerta elétr.'
                              : 'OK'}
                      </span>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </ScrollableTable>
          {rows.length > previewRows.length && (
            <div className="flex items-center justify-between border-t border-[#EFE7DC] bg-[#FCF9F4] px-4 py-2.5 text-xs text-[#5E4B42]">
              <span>
                Mostrando {previewRows.length} de {rows.length} selos.
              </span>
              <button
                type="button"
                onClick={() => onNavigate('cruzamento')}
                className="font-bold text-[#D94826] hover:underline"
              >
                Ver todos os selos →
              </button>
            </div>
          )}
        </>
        )}
      </section>

      {/* Atalhos compactos (sem poluição de cards grandes) */}
      <div className="grid gap-3 sm:grid-cols-3">
        <button
          type="button"
          onClick={() => onNavigate('biblioteca')}
          className="flex items-center justify-between rounded-xl border border-[#E8DFD3] bg-white px-4 py-3 text-left transition-colors hover:border-[#D94826]"
        >
          <span className="text-xs font-bold text-[#2D1B14]">Biblioteca de Arquivos</span>
          <span className="font-mono text-[11px] text-[#857065]">
            {db.morarBemUnits.length} UH · {db.selosRecords.length} selos
          </span>
        </button>
        <button
          type="button"
          onClick={() => onNavigate('quantitativos')}
          className="flex items-center justify-between rounded-xl border border-[#E8DFD3] bg-white px-4 py-3 text-left transition-colors hover:border-[#D94826]"
        >
          <span className="text-xs font-bold text-[#2D1B14]">Quantitativos & Fios</span>
          <span className="font-mono text-[11px] text-[#857065]">
            {db.wireMeasurements.length} med. · {db.wcSurveys.length} WC
          </span>
        </button>
        <button
          type="button"
          onClick={() => onNavigate('relatorios')}
          className="flex items-center justify-between rounded-xl border border-[#E8DFD3] bg-white px-4 py-3 text-left transition-colors hover:border-[#D94826]"
        >
          <span className="inline-flex items-center gap-1.5 text-xs font-bold text-[#2D1B14]">
            <Table2 className="h-3.5 w-3.5 text-[#2B7A4B]" />
            Relatórios em Tabela
          </span>
          <span className="text-[11px] font-semibold text-[#2B7A4B]">XLSX / PDF →</span>
        </button>
      </div>
    </div>
  );
};

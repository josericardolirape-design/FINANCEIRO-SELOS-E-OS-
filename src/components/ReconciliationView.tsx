import React, { useMemo, useState } from 'react';
import {
  Download,
  Search,
  CheckCircle2,
  AlertTriangle,
  CloudUpload,
  Ruler,
  Bath,
  FileUp,
  ChevronDown,
  ChevronUp,
} from 'lucide-react';
import type { AppDatabase, MorarBemUnit } from '../types';
import { formatCurrencyBRL } from '../lib/db';
import {
  exportarCruzamentoExcel,
  gerarCruzamentoCompleto,
  type ReconciliationRow,
} from '../lib/reconciliationEngine';

interface ReconciliationViewProps {
  db: AppDatabase;
  onChangeTetoPrograma: (novoTeto: number, aplicarNasUhs: boolean) => void;
  onOpenMorarBem: (unit: MorarBemUnit) => void;
  onOpenFios: (unit: MorarBemUnit) => void;
  onOpenWc: () => void;
  onUploadBlobToDrive?: (
    name: string,
    blob: Blob,
    mimeType: string
  ) => Promise<void>;
  isDriveConnected: boolean;
  onToast: (msg: string, tone?: 'ok' | 'err' | 'info') => void;
}

type FilterMode =
  | 'todos'
  | 'bateu'
  | 'divergencia'
  | 'acima_teto'
  | 'so_pdf'
  | 'so_excel';

export const ReconciliationView: React.FC<ReconciliationViewProps> = ({
  db,
  onChangeTetoPrograma,
  onOpenMorarBem,
  onOpenFios,
  onOpenWc,
  onUploadBlobToDrive,
  isDriveConnected,
  onToast,
}) => {
  const [tetoInput, setTetoInput] = useState<string>(
    String(db.tetoPrograma || 16000)
  );
  React.useEffect(() => {
    setTetoInput(String(db.tetoPrograma || 16000));
  }, [db.tetoPrograma]);
  const [filter, setFilter] = useState<FilterMode>('todos');
  const [search, setSearch] = useState('');
  const [expandedId, setExpandedId] = useState<string | null>(null);

  const { rows, summary } = useMemo(
    () => gerarCruzamentoCompleto(db, db.tetoPrograma),
    [db]
  );

  const filteredRows = useMemo(() => {
    const q = search.trim().toLowerCase();
    return rows.filter((r) => {
      if (filter === 'bateu' && r.status !== 'bateu') return false;
      if (filter === 'divergencia' && r.status !== 'divergencia') return false;
      if (filter === 'acima_teto' && !r.acimaDoTeto) return false;
      if (filter === 'so_pdf' && r.status !== 'so_pdf') return false;
      if (filter === 'so_excel' && r.status !== 'so_excel') return false;
      if (!q) return true;
      return [
        r.selo,
        r.uh,
        r.proprietario,
        r.cpf,
        r.municipio,
        r.nucleo,
        r.wcStatusLabel,
      ]
        .join(' ')
        .toLowerCase()
        .includes(q);
    });
  }, [rows, filter, search]);

  const parseTeto = (raw: string): number => {
    const s = raw.trim().replace(/[^\d.,]/g, '');
    if (!s) return NaN;
    if (s.includes(',') && s.includes('.')) return Number(s.replace(/\./g, '').replace(',', '.'));
    if (s.includes(',')) return Number(s.replace(',', '.'));
    if (/^\d+\.\d{1,2}$/.test(s)) return Number(s);
    return Number(s.replace(/\./g, ''));
  };

  const handleApplyTeto = (aplicarNasUhs: boolean) => {
    const parsed = parseTeto(tetoInput);
    if (!Number.isFinite(parsed) || parsed <= 0) {
      onToast('Informe um valor válido maior que zero para o teto do programa.', 'err');
      return;
    }
    onChangeTetoPrograma(Number(parsed.toFixed(2)), aplicarNasUhs);
    onToast(
      aplicarNasUhs
        ? `Teto atualizado para ${formatCurrencyBRL(parsed)} e aplicado em todas as UHs.`
        : `Teto do programa atualizado para ${formatCurrencyBRL(parsed)}.`,
      'ok'
    );
  };

  const handleExport = async (alsoDrive = false) => {
    if (rows.length === 0) {
      onToast('Importe planilhas Excel ou laudos PDF antes de exportar o cruzamento.', 'info');
      return;
    }
    const blob = exportarCruzamentoExcel(rows, summary, db.tetoPrograma);
    onToast('Planilha de Cruzamento PDF × Excel e Análise de Teto baixada.', 'ok');
    if (alsoDrive && onUploadBlobToDrive) {
      const dt = new Date().toISOString().slice(0, 10);
      await onUploadBlobToDrive(
        `Cruzamento_PDF_Excel_Teto_${dt}.xlsx`,
        blob,
        'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet'
      );
    }
  };

  const statusLabel = (r: ReconciliationRow) => {
    if (r.status === 'bateu') return { text: 'Bateu', cls: 'bg-emerald-600 text-white' };
    if (r.status === 'divergencia')
      return { text: 'Divergência', cls: 'bg-amber-300 text-slate-950' };
    if (r.status === 'so_pdf') return { text: 'Só PDF', cls: 'bg-slate-200 text-slate-800' };
    return { text: 'Só Excel', cls: 'bg-blue-100 text-blue-900' };
  };

  return (
    <div className="space-y-6">
      <div className="flex flex-col gap-4 lg:flex-row lg:items-end lg:justify-between">
        <div>
          <p className="text-xs font-medium text-slate-500">
            Batimento PDF (Morar Bem) × Excel (Selos) · Impacto WC + Fiação Calibrada
          </p>
          <h1 className="mt-1 text-2xl font-bold tracking-tight text-slate-950">
            Cruzamento & Análise do Teto
          </h1>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={() => handleExport(false)}
            className="inline-flex min-h-[40px] items-center gap-2 rounded-lg border border-emerald-300 bg-emerald-50 px-4 py-2 text-sm font-semibold text-emerald-900 hover:bg-emerald-100 whitespace-nowrap"
          >
            <Download className="h-4 w-4" />
            <span>Exportar Cruzamento XLSX</span>
          </button>
          {isDriveConnected && (
            <button
              type="button"
              onClick={() => handleExport(true)}
              className="inline-flex min-h-[40px] items-center gap-2 rounded-lg border border-slate-300 bg-white px-3.5 py-2 text-sm font-medium text-slate-700 hover:bg-slate-50 whitespace-nowrap"
            >
              <CloudUpload className="h-4 w-4 text-blue-900" />
              <span>Enviar Drive</span>
            </button>
          )}
        </div>
      </div>

      {/* Caixa destacada para inserção do Teto do Programa */}
      <section className="rounded-xl border border-blue-200 bg-blue-50/60 p-5">
        <div className="flex flex-col gap-4 lg:flex-row lg:items-end lg:justify-between">
          <div>
            <label
              htmlFor="teto-programa-input"
              className="block text-sm font-semibold text-slate-950"
            >
              Teto do Programa por Unidade (R$)
            </label>
            <p className="mt-0.5 text-xs text-slate-600">
              Valor máximo permitido por UH usado para validar o cruzamento PDF × Excel e o valor estimado após WC e fiações.
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <div className="relative">
              <span className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 font-mono text-sm font-semibold text-slate-500">
                R$
              </span>
              <input
                id="teto-programa-input"
                type="text"
                inputMode="decimal"
                value={tetoInput}
                onChange={(e) => setTetoInput(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === 'Enter') handleApplyTeto(false);
                }}
                className="min-h-[42px] w-40 rounded-lg border border-slate-300 bg-white pl-10 pr-3 font-mono text-base font-bold text-slate-950 tabular-nums focus:border-blue-700 focus:outline-none focus:ring-2 focus:ring-blue-200"
                placeholder="16000"
              />
            </div>
            <button
              type="button"
              onClick={() => handleApplyTeto(false)}
              className="min-h-[42px] rounded-lg bg-blue-900 px-4 py-2 text-xs font-semibold text-white hover:bg-blue-800 whitespace-nowrap"
            >
              Definir Teto
            </button>
            <button
              type="button"
              onClick={() => handleApplyTeto(true)}
              className="min-h-[42px] rounded-lg border border-blue-300 bg-white px-4 py-2 text-xs font-semibold text-blue-900 hover:bg-blue-50 whitespace-nowrap"
              title="Atualiza também o limite individual das UHs já importadas no Morar Bem"
            >
              Aplicar em todas as UHs
            </button>
          </div>
        </div>
      </section>

      {/* KPIs de Batimento e Impacto */}
      <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
        <div className="rounded-xl border border-slate-200 bg-white p-5">
          <p className="text-xs font-medium text-slate-500">
            Valor Original (PDF × Excel)
          </p>
          <p className="mt-2 font-mono text-lg font-bold text-slate-950 tabular-nums">
            {formatCurrencyBRL(summary.somaPdfOriginal)}
          </p>
          <p className="mt-1 font-mono text-xs text-slate-600 tabular-nums">
            Excel: {formatCurrencyBRL(summary.somaExcelOrcado)}
          </p>
        </div>

        <div className="rounded-xl border border-slate-200 bg-white p-5">
          <p className="text-xs font-medium text-slate-500">
            Acréscimos WC + Fiações
          </p>
          <p className="mt-2 font-mono text-lg font-bold text-blue-900 tabular-nums">
            +{formatCurrencyBRL(summary.somaAcrescimoWc + summary.somaAjusteFios)}
          </p>
          <p className="mt-1 font-mono text-xs text-slate-600 tabular-nums">
            WC: {formatCurrencyBRL(summary.somaAcrescimoWc)} · Fios:{' '}
            {formatCurrencyBRL(summary.somaAjusteFios)}
          </p>
        </div>

        <div className="rounded-xl border border-slate-200 bg-white p-5">
          <p className="text-xs font-medium text-slate-500">
            Estimado Pós-Análise
          </p>
          <p
            className={`mt-2 font-mono text-lg font-bold tabular-nums ${
              summary.saldoGlobalTeto < 0 ? 'text-red-700' : 'text-emerald-800'
            }`}
          >
            {formatCurrencyBRL(summary.somaEstimadoPosAnalise)}
          </p>
          <p className="mt-1 font-mono text-xs text-slate-600 tabular-nums">
            Saldo global: {formatCurrencyBRL(summary.saldoGlobalTeto)}
          </p>
        </div>

        <div className="rounded-xl border border-slate-200 bg-white p-5">
          <p className="text-xs font-medium text-slate-500">
            Resultado do Batimento
          </p>
          <p className="mt-2 font-mono text-lg font-bold text-slate-950 tabular-nums">
            {summary.bateuCount} ok · {summary.divergenciaCount} div.
          </p>
          <p className="mt-1 text-xs text-slate-600">
            {summary.acimaTetoCount > 0 ? (
              <span className="font-semibold text-red-700">
                {summary.acimaTetoCount} acima do teto
              </span>
            ) : (
              'Todas dentro do teto'
            )}{' '}
            · {summary.soPdfCount} só PDF · {summary.soExcelCount} só Excel
          </p>
        </div>
      </div>

      {/* Filtros e Busca */}
      <div className="flex flex-col gap-3 rounded-xl border border-slate-200 bg-white p-4 sm:flex-row sm:items-center sm:justify-between">
        <div className="flex flex-wrap gap-1.5">
          {(
            [
              ['todos', `Todos (${rows.length})`],
              ['bateu', `Bateu (${summary.bateuCount})`],
              ['divergencia', `Divergência (${summary.divergenciaCount})`],
              ['acima_teto', `Acima do Teto (${summary.acimaTetoCount})`],
              ['so_pdf', `Só PDF (${summary.soPdfCount})`],
              ['so_excel', `Só Excel (${summary.soExcelCount})`],
            ] as Array<[FilterMode, string]>
          ).map(([key, label]) => (
            <button
              key={key}
              type="button"
              onClick={() => setFilter(key)}
              className={`min-h-[34px] rounded-lg px-3 py-1.5 text-xs font-semibold transition-colors whitespace-nowrap ${
                filter === key
                  ? 'bg-slate-900 text-white'
                  : 'border border-slate-200 bg-slate-50 text-slate-700 hover:bg-slate-100'
              }`}
            >
              {label}
            </button>
          ))}
        </div>

        <div className="relative w-full sm:w-64">
          <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" />
          <input
            type="text"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Buscar selo, UH, CPF, nome..."
            className="min-h-[36px] w-full rounded-lg border border-slate-300 bg-white pl-9 pr-3 text-xs text-slate-900 focus:border-blue-700 focus:outline-none"
          />
        </div>
      </div>

      {/* Tabela Comparativa */}
      {rows.length === 0 ? (
        <div className="rounded-xl border border-slate-200 bg-white p-10 text-center">
          <p className="text-base font-semibold text-slate-900">
            Nenhum dado para cruzar ainda
          </p>
          <p className="mx-auto mt-1.5 max-w-lg text-sm text-slate-600">
            Envie suas planilhas Excel na aba <strong>Projeto Valores Selos</strong> e os laudos PDF na aba <strong>Otimizador Morar Bem PE</strong> (ou use o envio em lote no <strong>Início</strong>) para bater os valores automaticamente.
          </p>
        </div>
      ) : (
        <div className="overflow-hidden rounded-xl border border-slate-200 bg-white">
          <div className="overflow-x-auto">
            <table className="w-full min-w-[980px] border-collapse text-xs">
              <thead>
                <tr className="border-b border-slate-200 bg-slate-50 text-left font-semibold text-slate-700">
                  <th className="px-3 py-3">Selo / UH</th>
                  <th className="px-3 py-3">Beneficiário</th>
                  <th className="px-3 py-3 text-right">PDF Original</th>
                  <th className="px-3 py-3 text-right">Excel Orçado</th>
                  <th className="px-3 py-3 text-right">Dif. PDF×Excel</th>
                  <th className="px-3 py-3 text-right">WC Est.</th>
                  <th className="px-3 py-3 text-right">Ajuste Fios</th>
                  <th className="px-3 py-3 text-right">Total Pós-Análise</th>
                  <th className="px-3 py-3 text-right">Saldo Teto</th>
                  <th className="px-3 py-3 text-center">Status</th>
                  <th className="px-2 py-3 w-8" />
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {filteredRows.map((r) => {
                  const badge = statusLabel(r);
                  const isOpen = expandedId === r.id;
                  return (
                    <React.Fragment key={r.id}>
                      <tr
                        onClick={() => setExpandedId(isOpen ? null : r.id)}
                        className={`cursor-pointer transition-colors hover:bg-slate-50 ${
                          r.acimaDoTeto ? 'bg-red-50/40' : ''
                        }`}
                      >
                        <td className="px-3 py-2.5 font-mono font-semibold text-slate-900 whitespace-nowrap">
                          {r.selo} · UH {r.uh}
                        </td>
                        <td className="px-3 py-2.5 text-slate-800 max-w-[200px] truncate">
                          {r.proprietario}
                        </td>
                        <td className="px-3 py-2.5 text-right font-mono tabular-nums text-slate-900 whitespace-nowrap">
                          {r.hasPdf ? formatCurrencyBRL(r.valorPdfOriginal) : '—'}
                        </td>
                        <td className="px-3 py-2.5 text-right font-mono tabular-nums text-slate-900 whitespace-nowrap">
                          {r.hasExcel ? formatCurrencyBRL(r.valorExcelOrcado) : '—'}
                        </td>
                        <td
                          className={`px-3 py-2.5 text-right font-mono font-semibold tabular-nums whitespace-nowrap ${
                            !r.hasPdf || !r.hasExcel
                              ? 'text-slate-400'
                              : Math.abs(r.diferencaPdfExcel) <= 0.5
                                ? 'text-emerald-700'
                                : 'text-amber-700'
                          }`}
                        >
                          {r.hasPdf && r.hasExcel
                            ? formatCurrencyBRL(r.diferencaPdfExcel)
                            : '—'}
                        </td>
                        <td className="px-3 py-2.5 text-right font-mono tabular-nums text-slate-700 whitespace-nowrap">
                          {r.acrescimoWcEstimado > 0
                            ? `+${formatCurrencyBRL(r.acrescimoWcEstimado)}`
                            : formatCurrencyBRL(0)}
                        </td>
                        <td className="px-3 py-2.5 text-right font-mono tabular-nums text-slate-700 whitespace-nowrap">
                          {r.ajusteFiosLiquido > 0
                            ? `+${formatCurrencyBRL(r.ajusteFiosLiquido)}`
                            : formatCurrencyBRL(0)}
                        </td>
                        <td className="px-3 py-2.5 text-right font-mono font-bold tabular-nums text-slate-950 whitespace-nowrap">
                          {formatCurrencyBRL(r.valorEstimadoPosAnalise)}
                        </td>
                        <td
                          className={`px-3 py-2.5 text-right font-mono font-bold tabular-nums whitespace-nowrap ${
                            r.acimaDoTeto ? 'text-red-700' : 'text-emerald-800'
                          }`}
                        >
                          {formatCurrencyBRL(r.saldoTeto)}
                        </td>
                        <td className="px-3 py-2.5 text-center whitespace-nowrap">
                          <span
                            className={`inline-block rounded px-2 py-0.5 text-[11px] font-bold ${badge.cls}`}
                          >
                            {badge.text}
                          </span>
                        </td>
                        <td className="px-2 py-2.5 text-slate-400">
                          {isOpen ? (
                            <ChevronUp className="h-4 w-4" />
                          ) : (
                            <ChevronDown className="h-4 w-4" />
                          )}
                        </td>
                      </tr>

                      {isOpen && (
                        <tr className="bg-slate-50/90">
                          <td colSpan={11} className="px-4 py-4">
                            <div className="grid gap-4 md:grid-cols-3">
                              <div className="rounded-lg border border-slate-200 bg-white p-3.5 space-y-1.5">
                                <p className="text-[11px] font-semibold uppercase tracking-wide text-slate-500">
                                  Original & Cruzamento ({r.matchMethod})
                                </p>
                                <p className="text-xs text-slate-700">
                                  CPF: <span className="font-mono">{r.cpf}</span>
                                </p>
                                <p className="text-xs text-slate-700">
                                  Município / Núcleo: {r.municipio} · {r.nucleo}
                                </p>
                                <p className="text-xs text-slate-700">
                                  PDF Original: <strong className="font-mono">{formatCurrencyBRL(r.valorPdfOriginal)}</strong>
                                </p>
                                <p className="text-xs text-slate-700">
                                  Excel Orçado: <strong className="font-mono">{formatCurrencyBRL(r.valorExcelOrcado)}</strong>
                                </p>
                                <p className="text-xs text-slate-700">
                                  Excel Medido: <strong className="font-mono">{formatCurrencyBRL(r.valorExcelMedido)}</strong>
                                </p>
                              </div>

                              <div className="rounded-lg border border-slate-200 bg-white p-3.5 space-y-1.5">
                                <p className="text-[11px] font-semibold uppercase tracking-wide text-slate-500">
                                  Análise WC ({r.wcStatusLabel})
                                </p>
                                <p className="text-xs text-slate-700">
                                  Já no laudo: <strong className="font-mono">{formatCurrencyBRL(r.valorWcNoLaudo)}</strong>
                                </p>
                                <p className="text-xs text-slate-700">
                                  Acréscimo WC estimado:{' '}
                                  <strong className="font-mono text-blue-900">
                                    +{formatCurrencyBRL(r.acrescimoWcEstimado)}
                                  </strong>
                                </p>
                                <ul className="mt-1 space-y-0.5 text-[11px] text-slate-500 max-h-24 overflow-auto">
                                  {r.detalhesWc.map((d, i) => (
                                    <li key={i}>• {d}</li>
                                  ))}
                                </ul>
                              </div>

                              <div className="rounded-lg border border-slate-200 bg-white p-3.5 space-y-1.5">
                                <p className="text-[11px] font-semibold uppercase tracking-wide text-slate-500">
                                  Análise de Fiação & Teto
                                </p>
                                <p className="text-xs text-slate-700">
                                  Fios no laudo: <strong className="font-mono">{formatCurrencyBRL(r.fiosNoLaudo)}</strong>
                                </p>
                                <p className="text-xs text-slate-700">
                                  Fios calibrado (croqui):{' '}
                                  <strong className="font-mono">{formatCurrencyBRL(r.custoFiosCalibrado)}</strong>
                                </p>
                                <p className="text-xs text-slate-700">
                                  Variação vs Original:{' '}
                                  <strong className="font-mono">
                                    {r.variacaoOriginalPct >= 0 ? '+' : ''}
                                    {r.variacaoOriginalPct}%
                                  </strong>
                                </p>
                                <div className="pt-1 flex items-center gap-1.5 text-xs font-semibold">
                                  {r.acimaDoTeto ? (
                                    <>
                                      <AlertTriangle className="h-4 w-4 text-red-700" />
                                      <span className="text-red-700">
                                        Acima do teto em {formatCurrencyBRL(Math.abs(r.saldoTeto))}
                                      </span>
                                    </>
                                  ) : (
                                    <>
                                      <CheckCircle2 className="h-4 w-4 text-emerald-700" />
                                      <span className="text-emerald-800">
                                        Dentro do teto (folga de {formatCurrencyBRL(r.saldoTeto)})
                                      </span>
                                    </>
                                  )}
                                </div>
                              </div>
                            </div>

                            <div className="mt-3 flex flex-wrap gap-2">
                              {r.morarBemUnit && (
                                <>
                                  <button
                                    type="button"
                                    onClick={() => onOpenMorarBem(r.morarBemUnit!)}
                                    className="inline-flex items-center gap-1.5 rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-xs font-semibold text-slate-800 hover:bg-slate-100"
                                  >
                                    <FileUp className="h-3.5 w-3.5" />
                                    <span>Abrir Laudo / Croqui</span>
                                  </button>
                                  <button
                                    type="button"
                                    onClick={() => onOpenFios(r.morarBemUnit!)}
                                    className="inline-flex items-center gap-1.5 rounded-lg border border-blue-200 bg-blue-50 px-3 py-1.5 text-xs font-semibold text-blue-900 hover:bg-blue-100"
                                  >
                                    <Ruler className="h-3.5 w-3.5" />
                                    <span>Ajustar Fiações</span>
                                  </button>
                                </>
                              )}
                              <button
                                type="button"
                                onClick={onOpenWc}
                                className="inline-flex items-center gap-1.5 rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-xs font-semibold text-slate-800 hover:bg-slate-100"
                              >
                                <Bath className="h-3.5 w-3.5" />
                                <span>Ir para Pesquisa WC</span>
                              </button>
                            </div>
                          </td>
                        </tr>
                      )}
                    </React.Fragment>
                  );
                })}
              </tbody>
            </table>
          </div>
        </div>
      )}
    </div>
  );
};

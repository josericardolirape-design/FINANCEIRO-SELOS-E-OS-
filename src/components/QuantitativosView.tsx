import React, { useMemo, useState } from 'react';
import * as XLSX from 'xlsx';
import {
  Bath,
  Download,
  Layers,
  Ruler,
  Search,
  ChevronDown,
  ChevronUp,
} from 'lucide-react';
import type {
  AppDatabase,
  MorarBemUnit,
  OsServiceCategory,
  WcSurveyRecord,
  WireFormulaParams,
  WireMeasurement,
} from '../types';
import { formatCurrencyBRL } from '../lib/db';
import { gerarCruzamentoCompleto } from '../lib/reconciliationEngine';
import { OS_SERVICE_META } from '../lib/osAuditEngine';
import { WireCalculatorView } from './WireCalculatorView';
import { WcSurveyView } from './WcSurveyView';

export type QuantitativosTab = 'servicos' | 'fios' | 'wc';

interface QuantitativosViewProps {
  db: AppDatabase;
  initialTab?: QuantitativosTab;
  activeWireUnitId: string | null;
  onChangeFormula: (next: WireFormulaParams) => void;
  onChangeHistory: (next: WireMeasurement[]) => void;
  onChangeWcSurveys: (next: WcSurveyRecord[]) => void;
  onUpdateUnits: (next: MorarBemUnit[]) => void;
  onToast: (msg: string, tone?: 'ok' | 'err' | 'info') => void;
}

const ORDERED_CATEGORIES = (
  Object.keys(OS_SERVICE_META) as OsServiceCategory[]
).sort((a, b) => OS_SERVICE_META[a].order - OS_SERVICE_META[b].order);

export const QuantitativosView: React.FC<QuantitativosViewProps> = ({
  db,
  initialTab = 'servicos',
  activeWireUnitId,
  onChangeFormula,
  onChangeHistory,
  onChangeWcSurveys,
  onUpdateUnits,
  onToast,
}) => {
  const [tab, setTab] = useState<QuantitativosTab>(initialTab);
  React.useEffect(() => {
    setTab(initialTab);
  }, [initialTab]);

  const [search, setSearch] = useState('');
  const [selectedCat, setSelectedCat] = useState<OsServiceCategory | 'todas'>('todas');
  const [expandedId, setExpandedId] = useState<string | null>(null);

  const { rows } = useMemo(
    () => gerarCruzamentoCompleto(db, db.tetoPrograma),
    [db]
  );

  // Compila todos os serviços (PDF ou OS Excel) para todas as 11 categorias
  const compiledRows = useMemo(
    () => rows.filter((r) => r.audit.categorias.length > 0),
    [rows]
  );

  const categoryTotals = useMemo(() => {
    const map = new Map<
      OsServiceCategory,
      { total: number; units: number; items: number }
    >();
    ORDERED_CATEGORIES.forEach((c) => map.set(c, { total: 0, units: 0, items: 0 }));

    for (const r of compiledRows) {
      for (const c of r.audit.categorias) {
        const cur = map.get(c.category);
        if (!cur) continue;
        cur.total += c.totalValor;
        cur.units += 1;
        cur.items += c.count;
      }
    }

    return ORDERED_CATEGORIES.map((category) => {
      const v = map.get(category)!;
      return {
        category,
        meta: OS_SERVICE_META[category],
        total: Number(v.total.toFixed(2)),
        units: v.units,
        items: v.items,
      };
    });
  }, [compiledRows]);

  const grandTotal = useMemo(
    () => categoryTotals.reduce((acc, c) => acc + c.total, 0),
    [categoryTotals]
  );

  const filteredRows = useMemo(() => {
    const q = search.trim().toLowerCase();
    const qDigits = q.replace(/\D/g, '');
    return compiledRows.filter((r) => {
      if (
        selectedCat !== 'todas' &&
        !r.audit.categorias.some((c) => c.category === selectedCat)
      ) {
        return false;
      }
      if (!q) return true;
      if (qDigits.length >= 4 && r.cpfLimpo.includes(qDigits)) return true;
      return [r.selo, r.uh, r.proprietario, r.cpf, r.municipio]
        .join(' ')
        .toLowerCase()
        .includes(q);
    });
  }, [compiledRows, selectedCat, search]);

  const handleExport = () => {
    if (compiledRows.length === 0) {
      onToast(
        'Envie os laudos PDF ou planilhas OS na aba Biblioteca antes de exportar.',
        'info'
      );
      return;
    }

    const wb = XLSX.utils.book_new();
    const header = [
      'CPF',
      'SELO',
      'UH',
      'BENEFICIÁRIO',
      ...ORDERED_CATEGORIES.map((k) => `${OS_SERVICE_META[k].label} (R$)`),
      'TOTAL SERVIÇOS (R$)',
    ];
    const body = filteredRows.map((r) => {
      const m = new Map(r.audit.categorias.map((c) => [c.category, c.totalValor]));
      const tot = r.audit.categorias.reduce((a, c) => a + c.totalValor, 0);
      return [
        r.cpf,
        r.selo,
        r.uh,
        r.proprietario,
        ...ORDERED_CATEGORIES.map((k) => m.get(k) || 0),
        Number(tot.toFixed(2)),
      ];
    });
    XLSX.utils.book_append_sheet(
      wb,
      XLSX.utils.aoa_to_sheet([header, ...body]),
      'Quantitativos_Servicos'
    );

    const out = XLSX.write(wb, { bookType: 'xlsx', type: 'array' });
    const blob = new Blob([out], {
      type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
    });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `Quantitativos_Todos_Servicos_${new Date().toISOString().slice(0, 10)}.xlsx`;
    document.body.appendChild(a);
    a.click();
    a.remove();
    URL.revokeObjectURL(url);
    onToast('Planilha de quantitativos de todos os serviços exportada.', 'ok');
  };

  return (
    <div className="space-y-6">
      <div className="flex flex-col gap-4 lg:flex-row lg:items-end lg:justify-between">
        <div>
          <p className="text-xs font-medium text-slate-500">
            Visão unificada de todos os serviços orçados · Elétrica · WC & Cerâmica · Preços por selo
          </p>
          <h1 className="mt-1 text-2xl font-bold tracking-tight text-slate-950">
            Quantitativos de Serviços
          </h1>
        </div>

        {/* Sub-abas unificadas */}
        <div className="flex items-center gap-1 rounded-xl border border-slate-200 bg-white p-1 shadow-xs self-start lg:self-auto">
          {(
            [
              ['servicos', 'Todos os Serviços', Layers],
              ['fios', 'Fios Elétricos', Ruler],
              ['wc', 'WC & Cerâmica', Bath],
            ] as Array<[QuantitativosTab, string, React.FC<{ className?: string }>]>
          ).map(([id, label, Icon]) => (
            <button
              key={id}
              type="button"
              onClick={() => setTab(id)}
              className={`inline-flex min-h-[36px] items-center gap-1.5 rounded-lg px-3 text-xs font-semibold transition-colors whitespace-nowrap ${
                tab === id
                  ? 'bg-[#0f1c3f] text-white shadow-xs'
                  : 'text-slate-600 hover:bg-slate-100 hover:text-slate-950'
              }`}
            >
              <Icon className="h-3.5 w-3.5 shrink-0" />
              <span>{label}</span>
            </button>
          ))}
        </div>
      </div>

      {tab === 'servicos' && (
        <div className="space-y-6">
          {/* Resumo clicável de TODAS as 11 categorias */}
          <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
            <button
              type="button"
              onClick={() => setSelectedCat('todas')}
              className={`rounded-2xl border p-4 text-left transition-all shadow-xs ${
                selectedCat === 'todas'
                  ? 'border-[#0f1c3f] bg-[#0f1c3f] text-white'
                  : 'border-slate-200/90 bg-white text-slate-900 hover:border-blue-300'
              }`}
            >
              <p
                className={`text-xs font-medium ${
                  selectedCat === 'todas' ? 'text-blue-200' : 'text-slate-500'
                }`}
              >
                Todos os Serviços ({compiledRows.length} UHs)
              </p>
              <p className="mt-1.5 font-mono text-lg font-bold tabular-nums">
                {formatCurrencyBRL(grandTotal)}
              </p>
              <p
                className={`mt-1 text-[11px] ${
                  selectedCat === 'todas' ? 'text-blue-100/80' : 'text-slate-500'
                }`}
              >
                Clique em qualquer categoria para filtrar
              </p>
            </button>

            {categoryTotals.map((c) => {
              const active = selectedCat === c.category;
              return (
                <button
                  key={c.category}
                  type="button"
                  onClick={() => setSelectedCat(active ? 'todas' : c.category)}
                  className={`rounded-2xl border p-4 text-left transition-all shadow-xs ${
                    active
                      ? 'border-blue-700 bg-blue-50 ring-2 ring-blue-100'
                      : 'border-slate-200/90 bg-white hover:border-blue-300'
                  }`}
                >
                  <p className="text-xs font-semibold text-slate-700">
                    {c.meta.label}
                  </p>
                  <p className="mt-1.5 font-mono text-lg font-bold text-slate-950 tabular-nums">
                    {formatCurrencyBRL(c.total)}
                  </p>
                  <p className="mt-1 font-mono text-[11px] text-slate-500 tabular-nums">
                    {c.units} UH(s) · {c.items} item(ns)
                  </p>
                </button>
              );
            })}
          </div>

          {/* Barra de busca e exportação */}
          <div className="flex flex-col gap-3 rounded-2xl border border-slate-200/90 bg-white p-4 shadow-xs sm:flex-row sm:items-center sm:justify-between">
            <div className="relative w-full sm:max-w-sm">
              <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" />
              <input
                type="text"
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                placeholder="Buscar por CPF, selo, UH ou beneficiário..."
                className="min-h-[38px] w-full rounded-xl border border-slate-300 bg-slate-50 pl-9 pr-3 text-xs text-slate-900 focus:border-blue-700 focus:bg-white focus:outline-none"
              />
            </div>

            <button
              type="button"
              onClick={handleExport}
              className="inline-flex min-h-[38px] items-center justify-center gap-2 rounded-xl border border-emerald-300 bg-emerald-50 px-4 text-xs font-semibold text-emerald-900 hover:bg-emerald-100 whitespace-nowrap"
            >
              <Download className="h-4 w-4" />
              <span>Exportar Quantitativos XLSX</span>
            </button>
          </div>

          {/* Matriz completa de serviços por CPF / Selo */}
          {compiledRows.length === 0 ? (
            <div className="rounded-2xl border border-slate-200/90 bg-white p-10 text-center shadow-xs">
              <p className="text-base font-semibold text-slate-900">
                Nenhum quantitativo de serviço compilado ainda
              </p>
              <p className="mx-auto mt-1.5 max-w-lg text-sm text-slate-600">
                Importe os laudos PDF ou planilhas individuais de OS na aba{' '}
                <strong>Biblioteca</strong> para auditar e comparar todas as categorias de serviço por CPF.
              </p>
            </div>
          ) : (
            <div className="overflow-hidden rounded-2xl border border-slate-200/90 bg-white shadow-xs">
              <div className="overflow-x-auto">
                <table className="w-full min-w-[1180px] border-collapse text-xs">
                  <thead>
                    <tr className="bg-[#0f1c3f] text-left font-semibold text-white">
                      <th className="px-3.5 py-3 sticky left-0 bg-[#0f1c3f] z-10">
                        Selo / CPF
                      </th>
                      <th className="px-3 py-3">Beneficiário</th>
                      {ORDERED_CATEGORIES.map((k) => (
                        <th key={k} className="px-2.5 py-3 text-right whitespace-nowrap">
                          {OS_SERVICE_META[k].shortLabel}
                        </th>
                      ))}
                      <th className="px-3 py-3 text-right whitespace-nowrap">Total</th>
                      <th className="px-2 py-3 w-8" />
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100">
                    {filteredRows.map((r) => {
                      const catMap = new Map(
                        r.audit.categorias.map((c) => [c.category, c])
                      );
                      const tot = r.audit.categorias.reduce(
                        (a, c) => a + c.totalValor,
                        0
                      );
                      const isExp = expandedId === r.id;
                      return (
                        <React.Fragment key={r.id}>
                          <tr
                            onClick={() => setExpandedId(isExp ? null : r.id)}
                            className="cursor-pointer hover:bg-blue-50/40"
                          >
                            <td className="px-3.5 py-2.5 sticky left-0 bg-white z-10 border-r border-slate-100">
                              <p className="font-mono font-bold text-slate-900">
                                {r.selo} · UH {r.uh}
                              </p>
                              <p className="font-mono text-[10px] text-slate-500">
                                {r.cpf}
                              </p>
                            </td>
                            <td className="px-3 py-2.5 font-medium text-slate-800 max-w-[180px] truncate">
                              {r.proprietario}
                            </td>
                            {ORDERED_CATEGORIES.map((k) => {
                              const v = catMap.get(k)?.totalValor || 0;
                              return (
                                <td
                                  key={k}
                                  className={`px-2.5 py-2.5 text-right font-mono tabular-nums whitespace-nowrap ${
                                    v > 0 ? 'text-slate-800' : 'text-slate-300'
                                  }`}
                                >
                                  {v > 0 ? formatCurrencyBRL(v) : '—'}
                                </td>
                              );
                            })}
                            <td className="px-3 py-2.5 text-right font-mono font-bold text-blue-950 tabular-nums whitespace-nowrap">
                              {formatCurrencyBRL(tot)}
                            </td>
                            <td className="px-2 py-2.5 text-slate-400">
                              {isExp ? (
                                <ChevronUp className="h-4 w-4" />
                              ) : (
                                <ChevronDown className="h-4 w-4" />
                              )}
                            </td>
                          </tr>
                          {isExp && (
                            <tr className="bg-slate-50/80">
                              <td colSpan={ORDERED_CATEGORIES.length + 4} className="p-4">
                                <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
                                  {r.audit.categorias.map((c) => (
                                    <div
                                      key={c.category}
                                      className="rounded-xl border border-slate-200 bg-white p-3"
                                    >
                                      <div className="flex items-center justify-between gap-2">
                                        <span className="text-xs font-bold text-slate-900">
                                          {c.label}
                                        </span>
                                        <span className="font-mono text-xs font-bold text-blue-950 tabular-nums">
                                          {formatCurrencyBRL(c.totalValor)}
                                        </span>
                                      </div>
                                      <p className="mt-1 text-[11px] text-slate-500">
                                        {c.count} item(ns)
                                        {c.confiancaMedia
                                          ? ` · confiança local ${c.confiancaMedia}%`
                                          : ''}
                                      </p>
                                      {c.justificativaTop && (
                                        <p className="mt-1 text-[11px] text-emerald-800">
                                          {c.justificativaTop}
                                        </p>
                                      )}
                                    </div>
                                  ))}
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
      )}

      {tab === 'fios' && (
        <WireCalculatorView
          units={db.morarBemUnits}
          activeUnitId={activeWireUnitId}
          formula={db.wireFormula}
          history={db.wireMeasurements}
          onChangeFormula={onChangeFormula}
          onChangeHistory={onChangeHistory}
          onUpdateUnits={onUpdateUnits}
          onToast={onToast}
        />
      )}

      {tab === 'wc' && (
        <WcSurveyView
          surveys={db.wcSurveys}
          morarBemUnits={db.morarBemUnits}
          onChange={onChangeWcSurveys}
          onUpdateUnits={onUpdateUnits}
          onToast={onToast}
        />
      )}
    </div>
  );
};

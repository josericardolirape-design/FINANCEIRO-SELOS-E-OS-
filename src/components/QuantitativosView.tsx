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
  Maximize2,
  X,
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
import { formatarSeloUhCodigo } from '../lib/morarBemEngine';
import { mascararCpf } from '../lib/auditRules';
import { QuantitativosWcView } from './QuantitativosWcView';
import { WireCalculatorView } from './WireCalculatorView';
import { WcSurveyView } from './WcSurveyView';
import { ScrollableTable } from './ScrollableTable';

export type QuantitativosTab = 'resumo8' | 'servicos' | 'fios' | 'wc';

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
  initialTab = 'resumo8',
  activeWireUnitId,
  onChangeFormula,
  onChangeHistory,
  onChangeWcSurveys,
  onUpdateUnits,
  onToast,
}) => {
  // abas unificadas: visão única com blocos colapsáveis (detalhes sob demanda)
  void initialTab;
  const [openSec, setOpenSec] = useState<{servicos:boolean; matriz:boolean; fios:boolean; wc:boolean}>({ servicos: false, matriz: false, fios: false, wc: false });
  const toggleSec = (k: 'servicos'|'matriz'|'fios'|'wc') => setOpenSec((p)=>({ ...p, [k]: !p[k] }));

  const [search, setSearch] = useState('');
  const [expandedId, setExpandedId] = useState<string | null>(null);
  const [selectedMemoryCat, setSelectedMemoryCat] =
    useState<OsServiceCategory | null>(null);
  const [selectedCat, setSelectedCat] = useState<OsServiceCategory | 'todas'>('todas');
  const [selectedPoligonal, setSelectedPoligonal] = useState<string>('todas');
  const [visibleCount, setVisibleCount] = useState(60);
  const [isMatrixExpanded, setIsMatrixExpanded] = useState(false);
  const memoryRef = React.useRef<HTMLDivElement>(null);

  React.useEffect(() => {
    setVisibleCount(60);
  }, [search, selectedCat, selectedPoligonal]);

  React.useEffect(() => {
    if (!isMatrixExpanded) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setIsMatrixExpanded(false);
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [isMatrixExpanded]);

  const { rows } = useMemo(
    () => gerarCruzamentoCompleto(db, db.tetoPrograma),
    [db]
  );

  const compiledRows = useMemo(
    () => rows.filter((r) => r.audit.categorias.length > 0),
    [rows]
  );

  const poligonaisDisponiveis = useMemo(() => {
    const set = new Set<string>();
    for (const r of compiledRows) {
      if (r.poligonal && r.poligonal !== '—') set.add(r.poligonal);
    }
    return Array.from(set).sort((a, b) => a.localeCompare(b, 'pt-BR'));
  }, [compiledRows]);

  const filteredRows = useMemo(() => {
    const q = search.trim().toLowerCase();
    const qDigits = q.replace(/\D/g, '');
    return compiledRows.filter((r) => {
      if (
        selectedPoligonal !== 'todas' &&
        (selectedPoligonal === '__sem__'
          ? r.poligonal && r.poligonal !== '—'
          : r.poligonal !== selectedPoligonal)
      ) {
        return false;
      }
      if (
        selectedCat !== 'todas' &&
        !r.audit.categorias.some((c) => c.category === selectedCat)
      ) {
        return false;
      }
      if (!q) return true;
      if (qDigits.length >= 4 && r.cpfLimpo.includes(qDigits)) return true;
      return [r.selo, r.uh, r.proprietario, r.cpf, r.municipio, r.poligonal]
        .join(' ')
        .toLowerCase()
        .includes(q);
    });
  }, [compiledRows, selectedCat, selectedPoligonal, search]);

  const columnTotals = useMemo(() => {
    const totals = new Map<OsServiceCategory, number>();
    ORDERED_CATEGORIES.forEach((k) => totals.set(k, 0));
    let grand = 0;

    for (const r of filteredRows) {
      for (const c of r.audit.categorias) {
        totals.set(c.category, (totals.get(c.category) || 0) + c.totalValor);
        grand += c.totalValor;
      }
    }
    return { totals, grand };
  }, [filteredRows]);

  const selectedRow = useMemo(
    () => (expandedId ? filteredRows.find((r) => r.id === expandedId) ?? null : null),
    [expandedId, filteredRows]
  );

  const handleSelectRow = (id: string, cat?: OsServiceCategory | null) => {
    const isSame = expandedId === id;
    if (cat) {
      setExpandedId(id);
      setSelectedMemoryCat(isSame && selectedMemoryCat === cat ? null : cat);
      window.setTimeout(() => {
        memoryRef.current?.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
      }, 60);
      return;
    }
    const next = isSame ? null : id;
    setExpandedId(next);
    setSelectedMemoryCat(null);
    if (next) {
      window.setTimeout(() => {
        memoryRef.current?.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
      }, 60);
    }
  };

  const handleExport = () => {
    if (compiledRows.length === 0) {
      onToast(
        'Envie os laudos PDF ou planilhas OS na Biblioteca antes de exportar.',
        'info'
      );
      return;
    }

    const wb = XLSX.utils.book_new();
    const header = [
      'POLIGONAL',
      'SELO',
      'UH',
      'CPF',
      'BENEFICIÁRIO',
      ...ORDERED_CATEGORIES.map((k) => `${OS_SERVICE_META[k].label} (R$)`),
      'TOTAL (R$)',
    ];
    const body = filteredRows.map((r) => {
      const m = new Map(r.audit.categorias.map((c) => [c.category, c.totalValor]));
      const tot = r.audit.categorias.reduce((a, c) => a + c.totalValor, 0);
      return [
        r.poligonal,
        r.selo,
        r.uh,
        r.cpf,
        r.proprietario,
        ...ORDERED_CATEGORIES.map((k) => m.get(k) || 0),
        Number(tot.toFixed(2)),
      ];
    });
    const footer = [
      '',
      'TOTAL GERAL',
      '',
      '',
      `${filteredRows.length} selo(s)`,
      ...ORDERED_CATEGORIES.map((k) => Number((columnTotals.totals.get(k) || 0).toFixed(2))),
      Number(columnTotals.grand.toFixed(2)),
    ];
    XLSX.utils.book_append_sheet(
      wb,
      XLSX.utils.aoa_to_sheet([header, ...body, footer]),
      'Matriz_Selos_Atividades'
    );

    const out = XLSX.write(wb, { bookType: 'xlsx', type: 'array' });
    const blob = new Blob([out], {
      type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
    });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `Matriz_Selos_Atividades_${new Date().toISOString().slice(0, 10)}.xlsx`;
    document.body.appendChild(a);
    a.click();
    a.remove();
    URL.revokeObjectURL(url);
    onToast('Planilha Matriz Selos × Atividades exportada.', 'ok');
  };

  return (
    <div className="space-y-5">
      <div className="flex flex-col gap-2">
        <div>
          <p className="text-xs font-medium text-[#857065]">Visão simples: quanto está dando errado financeiramente + detalhes técnicos sob demanda.</p>
          <h1 className="mt-1 text-2xl font-extrabold tracking-tight text-[#2D1B14]">Auditoria Financeira (Quantitativos)</h1>
        </div>
      </div>

      <div className="grid grid-cols-2 gap-3 md:grid-cols-5">
        <div className="rounded-xl border border-[#E8DFD3] bg-white p-3"><div className="text-[10px] uppercase tracking-wide text-[#857065]">Dif. PDF−Excel (R$)</div><div className="mt-1 font-mono text-base font-bold text-[#B85C3C]">{formatCurrencyBRL(rows.reduce((a,r)=>a+Number(r.diferencaPdfExcel||0),0))}</div><div className="text-[10px] text-[#857065]">soma das diferenças</div></div>
        <div className="rounded-xl border border-[#E8DFD3] bg-white p-3"><div className="text-[10px] uppercase tracking-wide text-[#857065]">Só PDF / Só Excel</div><div className="mt-1 font-mono text-base font-bold text-[#7A5B1A]">{rows.filter(r=>r.status==='so_pdf').length} / {rows.filter(r=>r.status==='so_excel').length}</div><div className="text-[10px] text-[#857065]">ausentes (pendência)</div></div>
        <div className="rounded-xl border border-[#E8DFD3] bg-white p-3"><div className="text-[10px] uppercase tracking-wide text-[#857065]">Divergentes</div><div className="mt-1 font-mono text-base font-bold text-[#B85C3C]">{rows.filter(r=>r.status==='divergencia').length}</div><div className="text-[10px] text-[#857065]">PDF × Excel não batem</div></div>
        <div className="rounded-xl border border-[#E8DFD3] bg-white p-3"><div className="text-[10px] uppercase tracking-wide text-[#857065]">Acima do teto</div><div className="mt-1 font-mono text-base font-bold text-[#B91C1C]">{rows.filter(r=>r.acimaDoTeto).length}</div><div className="text-[10px] text-[#857065]">risco financeiro</div></div>
        <div className="rounded-xl border border-[#E8DFD3] bg-white p-3"><div className="text-[10px] uppercase tracking-wide text-[#857065]">Conformes</div><div className="mt-1 font-mono text-base font-bold text-[#2B7A4B]">{rows.filter(r=>r.status==='bateu').length}</div><div className="text-[10px] text-[#857065]">de {rows.length} CPFs</div></div>
      </div>

      <div className="rounded-2xl border border-[#E8DFD3] bg-[#FCF9F4]">
        <button type="button" onClick={()=>toggleSec('servicos')} className="w-full cursor-pointer px-4 py-3 text-left text-sm font-bold text-[#2D1B14]">8 Serviços &amp; WC (detalhe) <span className="ml-2 text-[11px] font-normal text-[#857065]">— {openSec.servicos ? 'clique para recolher' : 'clique para abrir'}</span></button>
        {openSec.servicos && <div className="border-t border-[#E8DFD3] p-3"><QuantitativosWcView db={db} /></div>}
      </div>

      <div className="rounded-2xl border border-[#E8DFD3] bg-[#FCF9F4]">
        <button type="button" onClick={()=>toggleSec('matriz')} className="w-full cursor-pointer px-4 py-3 text-left text-sm font-bold text-[#2D1B14]">Matriz por Selo (detalhe) <span className="ml-2 text-[11px] font-normal text-[#857065]">— {openSec.matriz ? 'clique para recolher' : 'clique para abrir'}</span></button>
        {openSec.matriz && <div className="border-t border-[#E8DFD3] p-3 space-y-4">
          {/* Barra compacta de busca, filtro opcional e exportação */}
          <div className="flex flex-col gap-3 rounded-2xl border border-[#E8DFD3] bg-white p-3.5 sm:flex-row sm:items-center sm:justify-between">
            <div className="flex flex-1 flex-col gap-2 sm:flex-row sm:items-center">
              <div className="relative w-full sm:max-w-xs">
                <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-[#857065]" />
                <input
                  type="text"
                  value={search}
                  onChange={(e) => setSearch(e.target.value)}
                  placeholder="Filtrar CPF, selo ou beneficiário..."
                  className="min-h-[38px] w-full rounded-xl border border-[#E0D3C3] bg-[#FCF9F4] pl-9 pr-3 text-xs text-[#231611] focus:border-[#D94826] focus:bg-white focus:outline-none"
                />
              </div>
              <select
                value={selectedPoligonal}
                onChange={(e) => setSelectedPoligonal(e.target.value)}
                aria-label="Filtrar por poligonal"
                className="min-h-[38px] rounded-xl border border-[#E0D3C3] bg-[#FCF9F4] px-3 text-xs font-semibold text-[#2D1B14] focus:border-[#D94826] focus:outline-none"
              >
                <option value="todas">Todas as poligonais ({poligonaisDisponiveis.length})</option>
                {poligonaisDisponiveis.map((p) => (
                  <option key={p} value={p}>
                    {p}
                  </option>
                ))}
                <option value="__sem__">Sem poligonal</option>
              </select>
              <select
                value={selectedCat}
                onChange={(e) =>
                  setSelectedCat(e.target.value as OsServiceCategory | 'todas')
                }
                aria-label="Filtrar por atividade"
                className="min-h-[38px] rounded-xl border border-[#E0D3C3] bg-[#FCF9F4] px-3 text-xs font-semibold text-[#2D1B14] focus:border-[#D94826] focus:outline-none"
              >
                <option value="todas">Todas as atividades (11 colunas)</option>
                {ORDERED_CATEGORIES.map((k) => (
                  <option key={k} value={k}>
                    Apenas selos com {OS_SERVICE_META[k].label}
                  </option>
                ))}
              </select>
            </div>

            <div className="flex flex-wrap items-center gap-2 shrink-0">
              <span className="font-mono text-xs font-bold text-[#2D1B14] tabular-nums hidden md:inline mr-1">
                Total: {formatCurrencyBRL(columnTotals.grand)}
              </span>
              <button
                type="button"
                onClick={() => setIsMatrixExpanded(true)}
                className="inline-flex min-h-[38px] items-center justify-center gap-1.5 rounded-xl border border-[#D8CBB9] bg-[#FCF9F4] px-3.5 text-xs font-bold text-[#2D1B14] hover:bg-[#F3E9DC] whitespace-nowrap"
              >
                <Maximize2 className="h-3.5 w-3.5 text-[#D94826]" />
                <span>Ampliar quadro</span>
              </button>
              <button
                type="button"
                onClick={handleExport}
                className="inline-flex min-h-[38px] items-center justify-center gap-2 rounded-xl border border-[#BCE2C8] bg-[#EDF7F0] px-4 text-xs font-bold text-[#1F5A37] hover:bg-[#DDF0E3] whitespace-nowrap"
              >
                <Download className="h-4 w-4" />
                <span>Exportar XLSX</span>
              </button>
            </div>
          </div>

          {/* Matriz Excel direta: Selos em linhas × Atividades em colunas */}
          {compiledRows.length === 0 ? (
            <div className="rounded-2xl border border-[#E8DFD3] bg-white p-10 text-center">
              <p className="text-base font-bold text-[#2D1B14]">
                Nenhum serviço compilado ainda
              </p>
              <p className="mx-auto mt-1.5 max-w-lg text-sm text-[#5E4B42]">
                Importe os laudos PDF ou planilhas Excel na aba{' '}
                <strong>Biblioteca</strong> para montar a tabela de selos × atividades.
              </p>
            </div>
          ) : (
            <div className="space-y-4">
              <div className="rounded-2xl border border-[#E8DFD3] bg-white">
                <ScrollableTable>
                  <table className="w-full min-w-[1160px] border-collapse text-xs">
                    <thead>
                      <tr className="bg-[#2D1B14] text-left font-semibold text-[#F7F1E8]">
                        <th className="sticky left-0 z-10 bg-[#2D1B14] px-3 py-3 border-r border-white/10">
                          Selo
                        </th>
                        <th className="px-3 py-3 border-r border-white/10">Beneficiário</th>
                        {ORDERED_CATEGORIES.map((k) => (
                          <th
                            key={k}
                            className="px-2.5 py-3 text-right whitespace-nowrap border-r border-white/10"
                          >
                            {OS_SERVICE_META[k].shortLabel}
                          </th>
                        ))}
                        <th className="px-3 py-3 text-right whitespace-nowrap bg-[#3F261C]">
                          Total
                        </th>
                        <th className="px-2 py-3 w-10 text-center">Mem.</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-[#EFE7DC]">
                      {filteredRows.slice(0, visibleCount).map((r, idx) => {
                        const catMap = new Map(
                          r.audit.categorias.map((c) => [c.category, c])
                        );
                        const tot = r.audit.categorias.reduce(
                          (a, c) => a + c.totalValor,
                          0
                        );
                        const isExp = expandedId === r.id;
                        const rowBg = isExp
                          ? 'bg-[#FBF0E4]'
                          : idx % 2 === 1
                            ? 'bg-[#FCF9F4]'
                            : 'bg-white';
                        return (
                          <tr
                            key={r.id}
                            onClick={() => handleSelectRow(r.id)}
                            className={`cursor-pointer transition-colors hover:bg-[#FBF0E4] ${rowBg}`}
                          >
                            <td
                              className={`sticky left-0 z-10 border-r border-[#EFE7DC] px-3 py-2 whitespace-nowrap ${
                                isExp ? 'border-l-4 border-l-[#D94826]' : ''
                              } ${rowBg}`}
                            >
                              <p className="font-mono font-bold text-[#2D1B14]">
                                {formatarSeloUhCodigo(r.selo, r.uh)}
                              </p>
                              <p className="font-mono text-[10px] text-[#857065]">
                                {mascararCpf(r.cpfLimpo || r.cpf)}
                              </p>
                            </td>
                            <td className="border-r border-[#EFE7DC] px-3 py-2 font-medium text-[#231611] max-w-[165px] truncate">
                              {r.proprietario}
                            </td>
                            {ORDERED_CATEGORIES.map((k) => {
                              const v = catMap.get(k)?.totalValor || 0;
                              const isCellActive = isExp && selectedMemoryCat === k;
                              return (
                                <td
                                  key={k}
                                  onClick={(e) => {
                                    if (v > 0) {
                                      e.stopPropagation();
                                      handleSelectRow(r.id, k);
                                    }
                                  }}
                                  title={
                                    v > 0
                                      ? `Clique para ver os itens de ${OS_SERVICE_META[k].label}`
                                      : undefined
                                  }
                                  className={`border-r border-[#EFE7DC] px-2.5 py-2 text-right font-mono tabular-nums whitespace-nowrap ${
                                    v > 0
                                      ? isCellActive
                                        ? 'bg-[#D94826] font-bold text-white'
                                        : 'text-[#231611] hover:bg-[#F7DFD2] hover:underline'
                                      : 'text-[#C8B9AA]'
                                  }`}
                                >
                                  {v > 0 ? formatCurrencyBRL(v) : '—'}
                                </td>
                              );
                            })}
                            <td className="bg-[#FAF2E8] px-3 py-2 text-right font-mono font-bold text-[#2D1B14] tabular-nums whitespace-nowrap">
                              {formatCurrencyBRL(tot)}
                            </td>
                            <td className="px-2 py-2 text-center text-[#857065]">
                              {isExp ? (
                                <ChevronUp className="mx-auto h-4 w-4 text-[#D94826]" />
                              ) : (
                                <ChevronDown className="mx-auto h-4 w-4" />
                              )}
                            </td>
                          </tr>
                        );
                      })}
                    </tbody>
                    <tfoot>
                      <tr className="border-t-2 border-[#2D1B14] bg-[#F5ECE2] font-mono text-xs font-bold text-[#2D1B14]">
                        <td className="sticky left-0 z-10 bg-[#F5ECE2] px-3 py-3 border-r border-[#E8DFD3]">
                          TOTAL GERAL
                        </td>
                        <td className="px-3 py-3 font-sans border-r border-[#E8DFD3]">
                          {filteredRows.length} selo(s)
                        </td>
                        {ORDERED_CATEGORIES.map((k) => (
                          <td
                            key={k}
                            className="px-2.5 py-3 text-right tabular-nums whitespace-nowrap border-r border-[#E8DFD3]"
                          >
                            {formatCurrencyBRL(columnTotals.totals.get(k) || 0)}
                          </td>
                        ))}
                        <td className="bg-[#EADCCB] px-3 py-3 text-right tabular-nums whitespace-nowrap text-[#2D1B14]">
                          {formatCurrencyBRL(columnTotals.grand)}
                        </td>
                        <td />
                      </tr>
                    </tfoot>
                  </table>
                </ScrollableTable>
                {filteredRows.length > visibleCount && (
                  <div className="flex flex-wrap items-center justify-between gap-2 border-t border-[#EFE7DC] bg-[#FCF9F4] px-4 py-2.5 text-xs text-[#5E4B42]">
                    <span>
                      Mostrando <strong>{visibleCount}</strong> de{' '}
                      <strong>{filteredRows.length}</strong> selos (totais e exportação usam todos).
                    </span>
                    <div className="flex items-center gap-2">
                      <button
                        type="button"
                        onClick={() => setVisibleCount((c) => c + 60)}
                        className="rounded-lg border border-[#D8CBB9] bg-white px-3 py-1.5 font-semibold text-[#2D1B14] hover:bg-[#F5ECE2]"
                      >
                        Carregar mais 60
                      </button>
                      <button
                        type="button"
                        onClick={() => setVisibleCount(filteredRows.length)}
                        className="rounded-lg px-2.5 py-1.5 font-semibold text-[#D94826] hover:underline"
                      >
                        Mostrar todos
                      </button>
                    </div>
                  </div>
                )}
              </div>

              {selectedRow && (
                <div
                  ref={memoryRef}
                  className="rounded-2xl border border-[#D94826]/30 bg-[#FFFBF5] p-4 sm:p-5 shadow-sm space-y-4"
                >
                  <div className="flex flex-wrap items-start justify-between gap-2">
                    <div>
                      <p className="text-[11px] font-bold uppercase tracking-wide text-[#D94826]">
                        Memória de cálculo · clique em uma categoria para ver os itens
                      </p>
                      <h3 className="text-sm font-extrabold text-[#2D1B14]">
                        {formatarSeloUhCodigo(selectedRow.selo, selectedRow.uh)} — {selectedRow.proprietario}
                      </h3>
                    </div>
                    <button
                      type="button"
                      onClick={() => {
                        setExpandedId(null);
                        setSelectedMemoryCat(null);
                      }}
                      className="inline-flex min-h-[32px] items-center gap-1 rounded-lg border border-[#E0D3C3] bg-white px-2.5 text-xs font-semibold text-[#5E4B42] hover:bg-[#F5ECE2] hover:text-[#2D1B14]"
                    >
                      <X className="h-3.5 w-3.5" />
                      <span>Fechar</span>
                    </button>
                  </div>

                  <div className="grid gap-2.5 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4">
                    {selectedRow.audit.categorias.map((c) => {
                      const active = selectedMemoryCat === c.category;
                      return (
                        <button
                          key={c.category}
                          type="button"
                          onClick={() =>
                            setSelectedMemoryCat(active ? null : c.category)
                          }
                          className={`rounded-xl border p-3 text-left transition-colors ${
                            active
                              ? 'border-[#D94826] bg-[#FDF0EC] shadow-sm'
                              : 'border-[#E8DFD3] bg-white hover:border-[#D94826]/60 hover:bg-[#FFF9F2]'
                          }`}
                        >
                          <div className="flex items-start justify-between gap-2">
                            <span className="text-xs font-bold text-[#2D1B14]">
                              {c.label}
                            </span>
                            <span className="font-mono text-xs font-bold text-[#D94826] tabular-nums whitespace-nowrap">
                              {formatCurrencyBRL(c.totalValor)}
                            </span>
                          </div>
                          <p className="mt-1 text-[11px] text-[#857065]">
                            {c.count} item(ns)
                            {c.confiancaMedia ? ` · confiança ${c.confiancaMedia}%` : ''}
                            {' · '}
                            <span className="font-semibold text-[#D94826]">
                              {active ? 'ocultar itens' : 'ver itens'}
                            </span>
                          </p>
                          {c.justificativaTop && (
                            <p className="mt-1 text-[11px] text-[#2B7A4B]">
                              {c.justificativaTop}
                            </p>
                          )}
                        </button>
                      );
                    })}
                  </div>

                  {(() => {
                    const activeCat = selectedMemoryCat
                      ? selectedRow.audit.categorias.find(
                          (c) => c.category === selectedMemoryCat
                        ) ?? null
                      : null;
                    if (!activeCat) return null;
                    return (
                      <div className="overflow-hidden rounded-xl border border-[#E8DFD3] bg-white">
                        <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[#E8DFD3] bg-[#F5ECE2] px-4 py-2.5">
                          <div>
                            <p className="text-xs font-bold text-[#2D1B14]">
                              Itens em {activeCat.label} ({activeCat.itens.length})
                            </p>
                            {activeCat.category === 'outros' && (
                              <p className="text-[11px] text-[#5E4B42]">
                                Serviços do PDF/Excel que não se encaixaram nas outras 10 colunas (ex.: preliminares, demolição, limpeza, contrapiso, alvenaria, impermeabilização).
                              </p>
                            )}
                          </div>
                          <span className="font-mono text-xs font-extrabold text-[#2D1B14] tabular-nums">
                            Soma: {formatCurrencyBRL(activeCat.totalValor)}
                          </span>
                        </div>
                        <div className="table-scroll">
                          <table className="w-full min-w-[680px] border-collapse text-xs">
                            <thead>
                              <tr className="bg-[#2D1B14] text-left font-semibold text-[#F7F1E8]">
                                <th className="px-3 py-2 whitespace-nowrap">Código</th>
                                <th className="px-3 py-2">Descrição no PDF / Excel</th>
                                <th className="px-2.5 py-2 text-center">Unid.</th>
                                <th className="px-2.5 py-2 text-right">Qtd.</th>
                                <th className="px-2.5 py-2 text-right">Unitário</th>
                                <th className="px-3 py-2 text-right">Total</th>
                              </tr>
                            </thead>
                            <tbody className="divide-y divide-[#EFE7DC]">
                              {activeCat.itens.map((it, i) => (
                                <tr
                                  key={`${it.codigoSinapi}-${i}`}
                                  className={i % 2 === 1 ? 'bg-[#FCF9F4]' : 'bg-white'}
                                >
                                  <td className="px-3 py-2 font-mono text-[11px] font-semibold text-[#857065] whitespace-nowrap">
                                    {it.codigoSinapi || '—'}
                                  </td>
                                  <td className="px-3 py-2 text-[#231611]">
                                    {it.descricao}
                                  </td>
                                  <td className="px-2.5 py-2 text-center font-mono text-[11px] text-[#5E4B42] whitespace-nowrap">
                                    {it.unidade || '—'}
                                  </td>
                                  <td className="px-2.5 py-2 text-right font-mono tabular-nums text-[#5E4B42] whitespace-nowrap">
                                    {it.quantidade.toLocaleString('pt-BR', {
                                      maximumFractionDigits: 2,
                                    })}
                                  </td>
                                  <td className="px-2.5 py-2 text-right font-mono tabular-nums text-[#5E4B42] whitespace-nowrap">
                                    {formatCurrencyBRL(it.valorUnitario)}
                                  </td>
                                  <td className="px-3 py-2 text-right font-mono font-bold tabular-nums text-[#2D1B14] whitespace-nowrap">
                                    {formatCurrencyBRL(it.valorTotal)}
                                  </td>
                                </tr>
                              ))}
                            </tbody>
                          </table>
                        </div>
                      </div>
                    );
                  })()}
                </div>
              )}
            </div>
          )}
        </div>
        </div>}

      </div>

      <div className="rounded-2xl border border-[#E8DFD3] bg-[#FCF9F4]">
        <button type="button" onClick={()=>toggleSec('fios')} className="w-full cursor-pointer px-4 py-3 text-left text-sm font-bold text-[#2D1B14]">Fios Elétricos (detalhe) <span className="ml-2 text-[11px] font-normal text-[#857065]">— {openSec.fios ? 'clique para recolher' : 'clique para abrir'}</span></button>
        {openSec.fios && <div className="border-t border-[#E8DFD3] p-3">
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
        </div>}

      </div>

      <div className="rounded-2xl border border-[#E8DFD3] bg-[#FCF9F4]">
        <button type="button" onClick={()=>toggleSec('wc')} className="w-full cursor-pointer px-4 py-3 text-left text-sm font-bold text-[#2D1B14]">Vistoria WC (detalhe) <span className="ml-2 text-[11px] font-normal text-[#857065]">— {openSec.wc ? 'clique para recolher' : 'clique para abrir'}</span></button>
        {openSec.wc && <div className="border-t border-[#E8DFD3] p-3">
        <WcSurveyView
          surveys={db.wcSurveys}
          morarBemUnits={db.morarBemUnits}
          onChange={onChangeWcSurveys}
          onUpdateUnits={onUpdateUnits}
          onToast={onToast}
        />
        </div>}

      </div>

      {/* Pop-up grande ampliado da Matriz por Selo com X e indicação clara de fechamento */}
      {isMatrixExpanded && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-[#1D120D]/60 p-2 sm:p-4 backdrop-blur-[2px]"
          onClick={() => setIsMatrixExpanded(false)}
          role="dialog"
          aria-modal="true"
          aria-label="Matriz de Atividades por Selo ampliada"
        >
          <div
            className="flex h-[94vh] w-[97vw] max-w-[1600px] flex-col overflow-hidden rounded-2xl border border-[#E8DFD3] bg-[#FCF9F4] shadow-2xl"
            onClick={(e) => e.stopPropagation()}
          >
            {/* Topo do pop-up com busca, filtro, exportação e botão X bem visível */}
            <header className="flex flex-col gap-3 border-b border-[#E8DFD3] bg-white px-4 py-3.5 sm:px-6 lg:flex-row lg:items-center lg:justify-between">
              <div className="min-w-0">
                <p className="text-[11px] font-bold uppercase tracking-wide text-[#D94826]">
                  Visualização ampliada · {filteredRows.length} selo(s)
                </p>
                <h2 className="text-base sm:text-lg font-extrabold text-[#2D1B14]">
                  Matriz de Atividades por Selo
                </h2>
              </div>

              <div className="flex flex-wrap items-center gap-2">
                <div className="relative w-full sm:w-56">
                  <Search className="pointer-events-none absolute left-3 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-[#857065]" />
                  <input
                    type="text"
                    value={search}
                    onChange={(e) => setSearch(e.target.value)}
                    placeholder="Buscar selo, CPF ou nome..."
                    className="min-h-[36px] w-full rounded-xl border border-[#E0D3C3] bg-[#FCF9F4] pl-8 pr-3 text-xs text-[#231611] focus:border-[#D94826] focus:bg-white focus:outline-none"
                  />
                </div>
                <select
                  value={selectedPoligonal}
                  onChange={(e) => setSelectedPoligonal(e.target.value)}
                  aria-label="Filtrar por poligonal no pop-up"
                  className="min-h-[36px] rounded-xl border border-[#E0D3C3] bg-[#FCF9F4] px-3 text-xs font-semibold text-[#2D1B14] focus:border-[#D94826] focus:outline-none"
                >
                  <option value="todas">Todas poligonais</option>
                  {poligonaisDisponiveis.map((p) => (
                    <option key={p} value={p}>
                      {p}
                    </option>
                  ))}
                  <option value="__sem__">Sem poligonal</option>
                </select>
                <select
                  value={selectedCat}
                  onChange={(e) =>
                    setSelectedCat(e.target.value as OsServiceCategory | 'todas')
                  }
                  aria-label="Filtrar por atividade no pop-up"
                  className="min-h-[36px] rounded-xl border border-[#E0D3C3] bg-[#FCF9F4] px-3 text-xs font-semibold text-[#2D1B14] focus:border-[#D94826] focus:outline-none"
                >
                  <option value="todas">Todas as atividades</option>
                  {ORDERED_CATEGORIES.map((k) => (
                    <option key={k} value={k}>
                      {OS_SERVICE_META[k].label}
                    </option>
                  ))}
                </select>
                <button
                  type="button"
                  onClick={handleExport}
                  className="inline-flex min-h-[36px] items-center gap-1.5 rounded-xl border border-[#BCE2C8] bg-[#EDF7F0] px-3 text-xs font-bold text-[#1F5A37] hover:bg-[#DDF0E3] whitespace-nowrap"
                >
                  <Download className="h-3.5 w-3.5" />
                  <span>XLSX</span>
                </button>
                <button
                  type="button"
                  onClick={() => setIsMatrixExpanded(false)}
                  aria-label="Fechar quadro ampliado"
                  className="inline-flex min-h-[36px] items-center gap-1.5 rounded-xl bg-[#2D1B14] px-3.5 text-xs font-bold text-white hover:bg-[#D94826] transition-colors whitespace-nowrap"
                >
                  <X className="h-4 w-4" />
                  <span>Fechar</span>
                </button>
              </div>
            </header>

            {/* Tabela ampla com cabeçalho e primeiras colunas fixos */}
            <div className="flex-1 overflow-auto bg-white">
              <table className="w-full min-w-[1260px] border-collapse text-[13px]">
                <thead className="sticky top-0 z-20">
                  <tr className="bg-[#2D1B14] text-left text-xs font-semibold text-[#F7F1E8]">
                    <th className="sticky left-0 z-30 bg-[#2D1B14] px-4 py-3.5 border-r border-white/10 whitespace-nowrap">
                      Selo / CPF
                    </th>
                    <th className="sticky left-[120px] z-30 bg-[#2D1B14] px-4 py-3.5 border-r border-white/10 min-w-[220px]">
                      Beneficiário
                    </th>
                    {ORDERED_CATEGORIES.map((k) => (
                      <th
                        key={k}
                        className="px-3.5 py-3.5 text-right whitespace-nowrap border-r border-white/10"
                      >
                        {OS_SERVICE_META[k].shortLabel}
                      </th>
                    ))}
                    <th className="px-4 py-3.5 text-right whitespace-nowrap bg-[#3F261C]">
                      Total
                    </th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[#EFE7DC]">
                  {filteredRows.map((r, idx) => {
                    const catMap = new Map(
                      r.audit.categorias.map((c) => [c.category, c])
                    );
                    const tot = r.audit.categorias.reduce(
                      (a, c) => a + c.totalValor,
                      0
                    );
                    const isExp = expandedId === r.id;
                    const rowBg = isExp
                      ? 'bg-[#FBF0E4]'
                      : idx % 2 === 1
                        ? 'bg-[#FCF9F4]'
                        : 'bg-white';
                    return (
                      <tr
                        key={`modal-${r.id}`}
                        onClick={() => handleSelectRow(r.id)}
                        className={`cursor-pointer transition-colors hover:bg-[#FBF0E4] ${rowBg}`}
                      >
                        <td
                          className={`sticky left-0 z-10 w-[120px] min-w-[120px] border-r border-[#EFE7DC] px-4 py-3 whitespace-nowrap ${
                            isExp ? 'border-l-4 border-l-[#D94826]' : ''
                          } ${rowBg}`}
                        >
                          <p className="font-mono text-[13px] font-bold text-[#2D1B14]">
                            {formatarSeloUhCodigo(r.selo, r.uh)}
                          </p>
                          <p className="font-mono text-[10px] text-[#857065]">
                            {mascararCpf(r.cpfLimpo || r.cpf)}
                          </p>
                        </td>
                        <td
                          className={`sticky left-[120px] z-10 border-r border-[#EFE7DC] px-4 py-3 font-medium text-[#231611] min-w-[220px] max-w-[260px] truncate ${rowBg}`}
                        >
                          {r.proprietario}
                        </td>
                        {ORDERED_CATEGORIES.map((k) => {
                          const v = catMap.get(k)?.totalValor || 0;
                          const isCellActive = isExp && selectedMemoryCat === k;
                          return (
                            <td
                              key={k}
                              onClick={(e) => {
                                if (v > 0) {
                                  e.stopPropagation();
                                  handleSelectRow(r.id, k);
                                }
                              }}
                              className={`border-r border-[#EFE7DC] px-3.5 py-3 text-right font-mono tabular-nums whitespace-nowrap ${
                                v > 0
                                  ? isCellActive
                                    ? 'bg-[#D94826] font-bold text-white'
                                    : 'text-[#231611] hover:bg-[#F7DFD2] hover:underline'
                                  : 'text-[#C8B9AA]'
                              }`}
                            >
                              {v > 0 ? formatCurrencyBRL(v) : '—'}
                            </td>
                          );
                        })}
                        <td className="bg-[#FAF2E8] px-4 py-3 text-right font-mono font-bold text-[#2D1B14] tabular-nums whitespace-nowrap">
                          {formatCurrencyBRL(tot)}
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
                <tfoot className="sticky bottom-0 z-20">
                  <tr className="border-t-2 border-[#2D1B14] bg-[#F5ECE2] font-mono text-xs font-bold text-[#2D1B14]">
                    <td className="sticky left-0 z-30 bg-[#F5ECE2] px-4 py-3.5 border-r border-[#E8DFD3] whitespace-nowrap">
                      TOTAL GERAL
                    </td>
                    <td className="sticky left-[120px] z-30 bg-[#F5ECE2] px-4 py-3.5 font-sans border-r border-[#E8DFD3]">
                      {filteredRows.length} selo(s)
                    </td>
                    {ORDERED_CATEGORIES.map((k) => (
                      <td
                        key={k}
                        className="px-3.5 py-3.5 text-right tabular-nums whitespace-nowrap border-r border-[#E8DFD3]"
                      >
                        {formatCurrencyBRL(columnTotals.totals.get(k) || 0)}
                      </td>
                    ))}
                    <td className="bg-[#EADCCB] px-4 py-3.5 text-right tabular-nums whitespace-nowrap text-[#2D1B14]">
                      {formatCurrencyBRL(columnTotals.grand)}
                    </td>
                  </tr>
                </tfoot>
              </table>
            </div>

            {/* Painel inferior opcional quando clicar numa célula/linha dentro do pop-up */}
            {selectedRow && selectedMemoryCat && (() => {
              const activeCat = selectedRow.audit.categorias.find(
                (c) => c.category === selectedMemoryCat
              );
              if (!activeCat) return null;
              return (
                <div className="max-h-56 overflow-y-auto border-t-2 border-[#D94826]/40 bg-[#FFFBF5] px-5 py-3">
                  <div className="mb-2 flex items-center justify-between gap-2">
                    <p className="text-xs font-bold text-[#2D1B14]">
                      {formatarSeloUhCodigo(selectedRow.selo, selectedRow.uh)} ·{' '}
                      {activeCat.label} ({activeCat.itens.length} itens ·{' '}
                      <span className="font-mono text-[#D94826]">
                        {formatCurrencyBRL(activeCat.totalValor)}
                      </span>)
                    </p>
                    <button
                      type="button"
                      onClick={() => setSelectedMemoryCat(null)}
                      className="inline-flex items-center gap-1 rounded-lg border border-[#E0D3C3] bg-white px-2.5 py-1 text-[11px] font-semibold text-[#5E4B42] hover:bg-[#F5ECE2]"
                    >
                      <X className="h-3 w-3" />
                      <span>Ocultar itens</span>
                    </button>
                  </div>
                  <div className="grid gap-1.5 sm:grid-cols-2 lg:grid-cols-3">
                    {activeCat.itens.map((it, i) => (
                      <div
                        key={`mitem-${i}`}
                        className="flex items-start justify-between gap-2 rounded-lg border border-[#E8DFD3] bg-white px-3 py-2 text-[11px]"
                      >
                        <div className="min-w-0">
                          <p className="truncate font-medium text-[#231611]">
                            {it.descricao}
                          </p>
                          <p className="font-mono text-[10px] text-[#857065]">
                            {it.codigoSinapi || '—'} · {it.quantidade} {it.unidade}
                          </p>
                        </div>
                        <span className="font-mono font-bold text-[#2D1B14] whitespace-nowrap">
                          {formatCurrencyBRL(it.valorTotal)}
                        </span>
                      </div>
                    ))}
                  </div>
                </div>
              );
            })()}

            {/* Rodapé com dica clara de saída */}
            <footer className="flex flex-wrap items-center justify-between gap-2 border-t border-[#E8DFD3] bg-[#FCF9F4] px-5 py-2.5 text-xs text-[#5E4B42]">
              <span>
                Clique em qualquer valor para ver os itens · Pressione{' '}
                <kbd className="rounded border border-[#D8CBB9] bg-white px-1.5 py-0.5 font-mono text-[10px] font-bold text-[#2D1B14]">
                  ESC
                </kbd>{' '}
                ou clique fora para fechar
              </span>
              <button
                type="button"
                onClick={() => setIsMatrixExpanded(false)}
                className="inline-flex items-center gap-1 rounded-lg px-3 py-1 font-bold text-[#D94826] hover:bg-[#FDF0EC]"
              >
                <X className="h-3.5 w-3.5" />
                <span>Fechar janela</span>
              </button>
            </footer>
          </div>
        </div>
      )}
    </div>
  );
};

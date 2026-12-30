import { Fragment, useEffect, useMemo, useRef, useState } from 'react';
import {
  Check,
  ChevronDown,
  ChevronRight,
  Download,
  FileWarning,
  MapPin,
  Maximize2,
  Search,
  SlidersHorizontal,
  TrendingUp,
  Upload,
  Wallet,
  X,
  Zap,
} from 'lucide-react';
import type { AppDatabase, ComplementItem } from '../types';
import {
  exportarCruzamentoExcel,
  gerarCruzamentoCompleto,
  type ReconciliationRow,
} from '../lib/reconciliationEngine';
import { formatCurrencyBRL } from '../lib/db';
import { weightedPaidK } from '../lib/financeAnalysis';
import { chaveCanonicaPoligonal } from '../lib/morarBemEngine';
import { AdequacaoDrawer } from './AdequacaoDrawer';

type FilterMode =
  | 'todos'
  | 'acima_teto'
  | 'com_adequacao'
  | 'erro_eletrica'
  | 'omissao_wc'
  | 'erro_calculo'
  | 'divergencia'
  | 'pagos'
  | 'bateu'
  | 'so_excel'
  | 'pendentes';

interface Props {
  db: AppDatabase;
  onChange: (db: AppDatabase) => void;
  onChangeTetoPrograma: (novoTeto: number, aplicarNasUhs: boolean) => void;
  onOpenBiblioteca: () => void;
  onOpenOverview: () => void;
  onToast: (msg: string, tone?: 'ok' | 'err' | 'info') => void;
}

const DEFAULT_GROUP_LIMIT = 50;

function parseCurrencyInput(raw: string): number {
  const cleaned = raw.replace(/[^\d.,]/g, '').trim();
  if (!cleaned) return 0;
  if (cleaned.includes(',') && cleaned.includes('.')) {
    return Number.parseFloat(cleaned.replace(/\./g, '').replace(',', '.')) || 0;
  }
  if (cleaned.includes(',')) {
    return Number.parseFloat(cleaned.replace(',', '.')) || 0;
  }
  return Number.parseFloat(cleaned) || 0;
}

export function FinancialTable({
  db,
  onChange,
  onChangeTetoPrograma,
  onOpenBiblioteca,
  onOpenOverview,
  onToast,
}: Props) {
  const { rows, summary } = useMemo(
    () => gerarCruzamentoCompleto(db, db.tetoPrograma),
    [db]
  );

  const [filter, setFilter] = useState<FilterMode>('todos');
  const [poligonal, setPoligonal] = useState('todas');
  const [groupByPoligonal, setGroupByPoligonal] = useState(true);
  const [search, setSearch] = useState('');
  const [expanded, setExpanded] = useState<Record<string, boolean>>({});
  const [groupLimits, setGroupLimits] = useState<Record<string, number>>({});
  const [flatLimit, setFlatLimit] = useState(50);
  const [active, setActive] = useState<string | null>(null);
  const [large, setLarge] = useState(false);
  const [tetoInput, setTetoInput] = useState(String(db.tetoPrograma || 16200));

  const dialogRef = useRef<HTMLDialogElement>(null);

  useEffect(() => {
    setTetoInput(String(db.tetoPrograma || 16200));
  }, [db.tetoPrograma]);

  useEffect(() => {
    const dlg = dialogRef.current;
    if (!dlg) return;
    if (large && !dlg.open) dlg.showModal();
    else if (!large && dlg.open) dlg.close();
  }, [large]);

  const poligonalByKey = useMemo(() => {
    const map = new Map<string, NonNullable<AppDatabase['poligonais']>[number]>();
    for (const p of db.poligonais || []) {
      const k = chaveCanonicaPoligonal(p.nome);
      if (k) map.set(k, p);
    }
    return map;
  }, [db.poligonais]);

  const poligonaisOptions = useMemo(() => {
    const set = new Set<string>();
    for (const r of rows) {
      if (r.poligonal && r.poligonal !== '—') set.add(r.poligonal);
    }
    for (const p of db.poligonais || []) {
      if (p.nome && p.nome !== '—') set.add(p.nome);
    }
    return Array.from(set).sort((a, b) => a.localeCompare(b, 'pt-BR'));
  }, [rows, db.poligonais]);

  const hasSemPoligonal = useMemo(
    () => rows.some((r) => !r.poligonal || r.poligonal === '—'),
    [rows]
  );

  const pendentesCount = useMemo(
    () =>
      rows.filter(
        (r) =>
          !r.hasPdf ||
          Boolean(
            r.morarBemUnit?.leituraPdf &&
              (r.morarBemUnit.leituraPdf.quantidadeDeclarada !==
                r.morarBemUnit.itens.length ||
                Number(
                  (
                    r.morarBemUnit.itens.reduce((sum, i) => sum + i.valorTotal, 0) -
                    r.valorPdfOriginal
                  ).toFixed(2)
                ) !== 0)
          )
      ).length,
    [rows]
  );

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    return rows.filter((r) => {
      if (poligonal === '__sem__') {
        if (r.poligonal && r.poligonal !== '—') return false;
      } else if (poligonal !== 'todas' && r.poligonal !== poligonal) {
        return false;
      }
      if (
        q &&
        !`${r.selo}${r.uh} ${r.proprietario} ${r.cpf} ${r.poligonal}`
          .toLowerCase()
          .includes(q)
      ) {
        return false;
      }
      switch (filter) {
        case 'acima_teto':
          return r.acimaDoTeto;
        case 'com_adequacao':
          return r.valorAdicoes > 0 || r.valorSupressoes > 0;
        case 'erro_eletrica':
          return r.audit.eletrica.temProblema;
        case 'omissao_wc':
          return r.audit.omissaoCeramicaWc;
        case 'erro_calculo':
          return r.audit.temAlgumErroCalculo;
        case 'divergencia':
          return r.hasPdf && r.hasExcel && r.diferencaPdfExcel !== 0;
        case 'pagos':
          return r.valorPago > 0;
        case 'bateu':
          return r.status === 'bateu';
        case 'so_excel':
          return r.status === 'so_excel';
        case 'pendentes':
          return (
            !r.hasPdf ||
            Boolean(
              r.morarBemUnit?.leituraPdf &&
                (r.morarBemUnit.leituraPdf.quantidadeDeclarada !==
                  r.morarBemUnit.itens.length ||
                  Number(
                    (
                      r.morarBemUnit.itens.reduce((sum, i) => sum + i.valorTotal, 0) -
                      r.valorPdfOriginal
                    ).toFixed(2)
                  ) !== 0)
            )
          );
        default:
          return true;
      }
    });
  }, [rows, filter, poligonal, search]);

  const groups = useMemo(() => {
    const result = new Map<string, ReconciliationRow[]>();
    for (const row of filtered) {
      const name = !row.poligonal || row.poligonal === '—' ? 'Sem poligonal' : row.poligonal;
      const bucket = result.get(name);
      if (bucket) bucket.push(row);
      else result.set(name, [row]);
    }
    return [...result].sort((a, b) => a[0].localeCompare(b[0], 'pt-BR'));
  }, [filtered]);

  const activeRow = useMemo(
    () => (active ? rows.find((r) => r.id === active) || null : null),
    [rows, active]
  );

  const handleApplyTeto = () => {
    const val = parseCurrencyInput(tetoInput);
    if (!Number.isFinite(val) || val <= 0) {
      onToast('Informe um valor de teto válido maior que zero.', 'err');
      return;
    }
    onChangeTetoPrograma(Number(val.toFixed(2)), true);
    onToast(
      `Teto global atualizado para ${formatCurrencyBRL(val)} e aplicado em todas as UHs.`,
      'ok'
    );
  };

  const handleExport = () => {
    if (filtered.length === 0) {
      onToast('Não há linhas visíveis para exportar.', 'info');
      return;
    }
    exportarCruzamentoExcel(filtered, summary, db.tetoPrograma);
    onToast(`Planilha exportada com ${filtered.length} UH(s).`, 'ok');
  };

  function save(row: ReconciliationRow, next: ComplementItem[]) {
    if (!row.morarBemUnit) {
      onToast(
        'Importe o PDF desta UH na Biblioteca para registrar adições ou supressões.',
        'info'
      );
      return;
    }
    const now = new Date().toISOString();
    onChange({
      ...db,
      morarBemUnits: db.morarBemUnits.map((u) =>
        u.id === row.morarBemUnit?.id
          ? { ...u, complementos: next, updatedAt: now }
          : u
      ),
      lastModified: now,
    });
  }

  function pay(row: ReconciliationRow, paid: number) {
    if (!row.morarBemUnit && !row.selosRecord) return;
    const now = new Date().toISOString();
    onChange({
      ...db,
      morarBemUnits: row.morarBemUnit
        ? db.morarBemUnits.map((u) =>
            u.id === row.morarBemUnit?.id
              ? { ...u, valorPago: paid, updatedAt: now }
              : u
          )
        : db.morarBemUnits,
      selosRecords: row.selosRecord
        ? db.selosRecords.map((s) =>
            s.id === row.selosRecord?.id
              ? { ...s, valorPago: paid, updatedAt: now }
              : s
          )
        : db.selosRecords,
      lastModified: now,
    });
  }

  const totals = useMemo(
    () =>
      filtered.reduce(
        (a, r) => ({
          pdf: a.pdf + r.valorPdfOriginal,
          excel: a.excel + r.valorExcelOrcado,
          diff: a.diff + (r.hasPdf && r.hasExcel ? r.diferencaPdfExcel : 0),
          forecast: a.forecast + r.valorEstimadoPosAnalise,
          paid: a.paid + r.valorPago,
          overrun: a.overrun + Math.max(0, r.valorEstimadoPosAnalise - r.tetoPrograma),
        }),
        { pdf: 0, excel: 0, diff: 0, forecast: 0, paid: 0, overrun: 0 }
      ),
    [filtered]
  );

  const renderUhRow = (r: ReconciliationRow) => {
    const hasManual = r.valorAdicoes > 0 || r.valorSupressoes > 0;
    const overrun = Math.max(0, r.valorEstimadoPosAnalise - r.tetoPrograma);
    return (
      <tr key={r.id} className="border-t border-[#E8DFD3] hover:bg-[#FCF9F4]/70">
        <td className="px-3 py-2.5">
          <strong>
            {r.selo}
            {r.uh}
          </strong>
          {!groupByPoligonal && r.poligonal && r.poligonal !== '—' && (
            <span className="ml-1.5 text-[10px] font-medium text-[#857065]">
              · {r.poligonal}
            </span>
          )}
          <p className="max-w-52 truncate text-[#231611]">{r.proprietario}</p>
          <p className="font-mono text-[10px] text-[#857065]">{r.cpf}</p>
        </td>
        <td className="px-3 py-2.5 whitespace-nowrap">
          {r.hasPdf ? formatCurrencyBRL(r.valorPdfOriginal) : '—'}
        </td>
        <td className="px-3 py-2.5 whitespace-nowrap">
          {r.hasExcel ? formatCurrencyBRL(r.valorExcelOrcado) : '—'}
        </td>
        <td className="px-3 py-2.5 whitespace-nowrap">
          {r.hasPdf && r.hasExcel ? (
            <span
              className={
                r.diferencaPdfExcel !== 0
                  ? 'font-bold text-[#B42318]'
                  : 'text-[#2B7A4B]'
              }
            >
              {formatCurrencyBRL(r.diferencaPdfExcel)}
            </span>
          ) : (
            <span className="text-[#857065]">—</span>
          )}
        </td>
        <td className="px-3 py-2.5 whitespace-nowrap">
          <strong className="text-[#2D1B14]">
            {formatCurrencyBRL(r.valorEstimadoPosAnalise)}
          </strong>
          {hasManual && (
            <p className="font-mono text-[10px] text-[#857065]">
              +{formatCurrencyBRL(r.valorAdicoes)} / −{formatCurrencyBRL(r.valorSupressoes)}
            </p>
          )}
        </td>
        <td className="px-3 py-2.5">
          <input
            aria-label={`Valor pago ${r.selo}${r.uh}`}
            type="number"
            min="0"
            step="0.01"
            defaultValue={r.valorPago}
            key={`${r.id}-${r.valorPago}`}
            onBlur={(e) => {
              const paid = Number(e.target.value);
              if (Number.isFinite(paid) && paid >= 0 && paid !== r.valorPago) {
                pay(r, paid);
              }
            }}
            onKeyDown={(e) => {
              if (e.key === 'Enter') {
                (e.currentTarget as HTMLInputElement).blur();
              }
            }}
            className="w-24 rounded-lg border border-[#E0D3C3] bg-white px-2 py-1.5 font-mono text-xs"
          />
        </td>
        <td className="px-3 py-2.5 whitespace-nowrap">
          {r.valorPago > 0
            ? formatCurrencyBRL(r.valorPago - r.valorEstimadoPosAnalise)
            : '—'}
        </td>
        <td className="px-3 py-2.5 whitespace-nowrap">
          {r.valorPago > 0 && r.valorEstimadoPosAnalise > 0
            ? (r.valorPago / r.valorEstimadoPosAnalise).toFixed(4)
            : '—'}
        </td>
        <td className="px-3 py-2.5 whitespace-nowrap font-semibold text-[#B42318]">
          {formatCurrencyBRL(overrun)}
        </td>
        <td className="px-3 py-2.5">
          <button
            type="button"
            onClick={() => setActive(r.id)}
            className="whitespace-nowrap rounded-lg border border-[#E0D3C3] bg-white px-2.5 py-1.5 text-[11px] font-semibold text-[#2D1B14] hover:bg-[#F5ECE2]"
          >
            Analisar / Adequar
          </button>
        </td>
      </tr>
    );
  };

  const renderTable = () => (
    <div className="min-h-0 flex-1 overflow-auto rounded-2xl border border-[#E8DFD3] bg-[#FFFDF9]">
      <table className="w-full min-w-[1060px] text-xs tabular-nums">
        <thead className="sticky top-0 z-10 bg-[#F5ECE2] text-[#231611]">
          <tr>
            {[
              groupByPoligonal ? 'Poligonal / UH' : 'UH / Beneficiário',
              'PDF',
              'Excel',
              'Dif. documental',
              'Previsão corrigida',
              'Pago',
              'Desvio pago',
              'k',
              'Estouro teto',
              'Ações',
            ].map((h) => (
              <th key={h} className="whitespace-nowrap px-3 py-3 text-left font-bold">
                {h}
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {filtered.length === 0 ? (
            <tr>
              <td colSpan={10} className="px-6 py-16 text-center text-[#857065]">
                Nenhum registro encontrado. Importe os PDFs ou planilhas Excel na Biblioteca.
              </td>
            </tr>
          ) : groupByPoligonal ? (
            groups.map(([name, items]) => {
              const open = expanded[name] === true;
              const limit = groupLimits[name] ?? DEFAULT_GROUP_LIMIT;
              const sums = items.reduce(
                (a, r) => [
                  a[0] + r.valorPdfOriginal,
                  a[1] + r.valorExcelOrcado,
                  a[2] + (r.hasPdf && r.hasExcel ? r.diferencaPdfExcel : 0),
                  a[3] + r.valorEstimadoPosAnalise,
                  a[4] + r.valorPago,
                  a[5] + (r.valorPago > 0 ? r.valorPago - r.valorEstimadoPosAnalise : 0),
                  a[6] + Math.max(0, r.valorEstimadoPosAnalise - r.tetoPrograma),
                ],
                [0, 0, 0, 0, 0, 0, 0]
              );
              const k = weightedPaidK(
                items.map((r) => ({
                  forecast: r.valorEstimadoPosAnalise,
                  paid: r.valorPago,
                }))
              );
              const registration = poligonalByKey.get(chaveCanonicaPoligonal(name));

              return (
                <Fragment key={name}>
                  <tr className="border-t border-[#E8DFD3] bg-[#FCF9F4] font-semibold">
                    <td className="px-3 py-3">
                      <button
                        type="button"
                        aria-expanded={open}
                        onClick={() =>
                          setExpanded((prev) => ({ ...prev, [name]: !open }))
                        }
                        className="flex items-center gap-2 text-left text-[#2D1B14]"
                      >
                        {open ? <ChevronDown size={15} /> : <ChevronRight size={15} />}
                        <span>
                          {name} · {items.length} UH
                        </span>
                      </button>
                      {registration && (
                        <p className="mt-1 pl-5 text-[10px] font-normal text-[#857065]">
                          {registration.uhsAutorizadas > 0
                            ? `${registration.uhsAutorizadas} autorizadas`
                            : 'Limite não definido'}
                          {registration.fiscais.length > 0
                            ? ` · ${registration.fiscais.join(', ')}`
                            : ''}
                        </p>
                      )}
                    </td>
                    {[sums[0], sums[1], sums[2], sums[3], sums[4], sums[5]].map(
                      (v, i) => (
                        <td
                          key={i}
                          className={`whitespace-nowrap px-3 py-3 ${
                            i === 2 && v !== 0 ? 'text-[#B42318]' : ''
                          }`}
                        >
                          {formatCurrencyBRL(v)}
                        </td>
                      )
                    )}
                    <td className="whitespace-nowrap px-3">{k?.toFixed(4) ?? '—'}</td>
                    <td className="whitespace-nowrap px-3 text-[#B42318]">
                      {formatCurrencyBRL(sums[6])}
                    </td>
                    <td />
                  </tr>
                  {open && items.slice(0, limit).map(renderUhRow)}
                  {open && items.length > limit && (
                    <tr>
                      <td colSpan={10}>
                        <button
                          type="button"
                          onClick={() =>
                            setGroupLimits((prev) => ({
                              ...prev,
                              [name]: limit + 50,
                            }))
                          }
                          className="p-3 font-semibold text-[#D94826] hover:underline"
                        >
                          Carregar mais 50 UHs ({items.length - limit} restante(s))
                        </button>
                      </td>
                    </tr>
                  )}
                </Fragment>
              );
            })
          ) : (
            <>
              {filtered.slice(0, flatLimit).map(renderUhRow)}
              {filtered.length > flatLimit && (
                <tr>
                  <td colSpan={10}>
                    <button
                      type="button"
                      onClick={() => setFlatLimit((prev) => prev + 50)}
                      className="p-3 font-semibold text-[#D94826] hover:underline"
                    >
                      Carregar mais 50 UHs ({filtered.length - flatLimit} restante(s))
                    </button>
                  </td>
                </tr>
              )}
            </>
          )}
        </tbody>
        <tfoot className="sticky bottom-0 bg-[#F5ECE2] font-bold text-[#2D1B14]">
          <tr>
            <td className="px-3 py-3">TOTAL · {filtered.length} UH</td>
            <td className="whitespace-nowrap px-3">{formatCurrencyBRL(totals.pdf)}</td>
            <td className="whitespace-nowrap px-3">{formatCurrencyBRL(totals.excel)}</td>
            <td
              className={`whitespace-nowrap px-3 ${
                totals.diff !== 0 ? 'text-[#B42318]' : ''
              }`}
            >
              {formatCurrencyBRL(totals.diff)}
            </td>
            <td className="whitespace-nowrap px-3">{formatCurrencyBRL(totals.forecast)}</td>
            <td className="whitespace-nowrap px-3">{formatCurrencyBRL(totals.paid)}</td>
            <td colSpan={2} />
            <td className="whitespace-nowrap px-3 text-[#B42318]">
              {formatCurrencyBRL(totals.overrun)}
            </td>
            <td />
          </tr>
        </tfoot>
      </table>
    </div>
  );

  const filterChips: Array<[FilterMode, string]> = [
    ['todos', `Todos (${rows.length})`],
    ['acima_teto', `Acima Teto (${summary.acimaTetoCount})`],
    ['com_adequacao', `Adequados (${summary.comAdequacaoCount})`],
    ['erro_eletrica', `Elétrica (${summary.comErroEletricaCount})`],
    ['omissao_wc', `Omissão WC (${summary.omissaoCeramicaWcCount})`],
    ['erro_calculo', `Erro Cálculo (${summary.comErroCalculoCount})`],
    ['divergencia', `Divergência (${summary.divergenciaCount})`],
    ['pagos', `Pagos (${summary.pagosCount})`],
    ['bateu', `Bateu (${summary.bateuCount})`],
    ['so_excel', `Só Excel (${summary.soExcelCount})`],
    ['pendentes', `Pendentes (${pendentesCount})`],
  ];

  return (
    <section className="space-y-4">
      {/* Cabeçalho unificado */}
      <div className="flex flex-col gap-3 sm:flex-row sm:items-end sm:justify-between">
        <div>
          <p className="text-xs font-medium text-[#857065]">
            PDF como fonte principal · Excel opcional para conferência
          </p>
          <h1 className="mt-0.5 text-2xl font-extrabold tracking-tight text-[#2D1B14]">
            Análise Financeira &amp; Auditoria OS
          </h1>
        </div>
        <div className="flex flex-wrap gap-2">
          <button
            type="button"
            onClick={onOpenOverview}
            className="inline-flex min-h-[38px] items-center rounded-xl border border-[#D8CBB9] bg-white px-3.5 text-xs font-bold text-[#2D1B14] hover:bg-[#F5ECE2] whitespace-nowrap"
          >
            Visão geral
          </button>
          <button
            type="button"
            onClick={onOpenBiblioteca}
            className="inline-flex min-h-[38px] items-center gap-1.5 rounded-xl bg-[#D94826] px-4 text-xs font-bold text-white hover:bg-[#BE3C1E] whitespace-nowrap"
          >
            <Upload className="h-3.5 w-3.5" />
            <span>Enviar PDF / Excel</span>
          </button>
          <button
            type="button"
            onClick={handleExport}
            className="inline-flex min-h-[38px] items-center gap-1.5 rounded-xl border border-[#BCE2C8] bg-[#EDF7F0] px-3.5 text-xs font-bold text-[#1F5A37] hover:bg-[#DFF0E5] whitespace-nowrap"
          >
            <Download className="h-3.5 w-3.5" />
            <span>Exportar XLSX</span>
          </button>
          <button
            type="button"
            onClick={() => setLarge(true)}
            className="inline-flex min-h-[38px] items-center gap-1.5 rounded-xl border border-[#D8CBB9] bg-white px-3.5 text-xs font-bold text-[#2D1B14] hover:bg-[#F5ECE2] whitespace-nowrap"
          >
            <Maximize2 className="h-3.5 w-3.5" />
            <span>Ampliar planilha</span>
          </button>
        </div>
      </div>

      {/* Parâmetro Global · Teto Financeiro por Selo */}
      <section className="rounded-2xl border border-[#E8DFD3] bg-white p-4">
        <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
          <div className="flex items-center gap-3">
            <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-[#FDF0EC] text-[#D94826]">
              <SlidersHorizontal className="h-4 w-4" />
            </div>
            <div>
              <h2 className="text-sm font-bold text-[#2D1B14]">
                Parâmetro Global · Teto Financeiro por Selo ({formatCurrencyBRL(db.tetoPrograma || 16200)})
              </h2>
              <p className="mt-0.5 text-xs text-[#5E4B42]">
                Defina a regra geral aqui. Para detalhar observações ou adequar um selo, clique em <strong>Analisar / Adequar</strong>.
              </p>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2 shrink-0">
            <div className="flex items-stretch overflow-hidden rounded-xl border border-[#D8CBB9] bg-white focus-within:border-[#D94826]">
              <span className="flex items-center border-r border-[#E8DFD3] bg-[#FCF9F4] px-3 text-xs font-bold text-[#857065] select-none">
                R$
              </span>
              <input
                id="teto-programa-input"
                type="text"
                inputMode="decimal"
                value={tetoInput}
                onChange={(e) => setTetoInput(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === 'Enter') handleApplyTeto();
                }}
                className="min-h-[38px] w-28 bg-white px-3 font-mono text-sm font-bold text-[#2D1B14] tabular-nums focus:outline-none"
                placeholder="16.200,00"
                aria-label="Valor do teto financeiro em reais"
              />
            </div>
            <button
              type="button"
              onClick={handleApplyTeto}
              className="inline-flex min-h-[38px] items-center gap-1.5 rounded-xl bg-[#2D1B14] px-4 text-xs font-bold text-white transition-colors hover:bg-[#3F261C] whitespace-nowrap"
            >
              <Check className="h-3.5 w-3.5" />
              <span>Aplicar em todos</span>
            </button>
          </div>
        </div>
      </section>

      {/* 4 KPIs Limpos (mantidos da Auditoria) */}
      <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
        <div className="rounded-2xl border border-[#E8DFD3] bg-white p-4">
          <div className="flex items-center justify-between gap-2">
            <p className="text-xs font-medium text-[#857065]">Total Pago</p>
            <Wallet className="h-4 w-4 text-[#2B7A4B]" />
          </div>
          <p className="mt-2 font-mono text-xl font-bold text-[#2B7A4B] tabular-nums">
            {formatCurrencyBRL(summary.somaValorPago)}
          </p>
          <p className="mt-1 font-mono text-[11px] text-[#5E4B42] tabular-nums">
            Saldo: {formatCurrencyBRL(summary.somaSaldoAPagar)} · {summary.pagosCount} pago(s)
          </p>
        </div>

        <div className="rounded-2xl border border-[#E8DFD3] bg-white p-4">
          <div className="flex items-center justify-between gap-2">
            <p className="text-xs font-medium text-[#857065]">Divergências</p>
            <FileWarning className="h-4 w-4 text-[#C97A16]" />
          </div>
          <p className="mt-2 font-mono text-lg font-bold text-[#2D1B14] tabular-nums whitespace-nowrap">
            {summary.divergenciaCount} div. · {summary.comErroCalculoCount} erro(s)
          </p>
          <p className="mt-1 font-mono text-[11px] text-[#5E4B42] tabular-nums">
            PDF {formatCurrencyBRL(summary.somaPdfOriginal)}
          </p>
        </div>

        <div className="rounded-2xl border border-[#E8DFD3] bg-white p-4">
          <div className="flex items-center justify-between gap-2">
            <p className="text-xs font-medium text-[#857065]">Elétrica &amp; WC</p>
            <Zap className="h-4 w-4 text-[#C97A16]" />
          </div>
          <p className="mt-2 font-mono text-lg font-bold text-[#C97A16] tabular-nums whitespace-nowrap">
            {summary.comErroEletricaCount} elétr. · {summary.omissaoCeramicaWcCount} WC
          </p>
          <p className="mt-1 font-mono text-[11px] text-[#5E4B42] tabular-nums">
            WC +{formatCurrencyBRL(summary.somaAcrescimoWc)} · Fios +
            {formatCurrencyBRL(summary.somaAjusteFios)}
          </p>
        </div>

        <div className="rounded-2xl border border-[#E8DFD3] bg-white p-4">
          <div className="flex items-center justify-between gap-2">
            <p className="text-xs font-medium text-[#857065]">Projeção Pós-Análise</p>
            <TrendingUp className="h-4 w-4 text-[#D94826]" />
          </div>
          <p
            className={`mt-2 font-mono text-xl font-bold tabular-nums ${
              summary.saldoGlobalTeto < 0 ? 'text-[#B91C1C]' : 'text-[#2D1B14]'
            }`}
          >
            {formatCurrencyBRL(summary.somaEstimadoPosAnalise)}
          </p>
          <p className="mt-1 text-[11px] text-[#5E4B42]">
            {summary.acimaTetoCount > 0 ? (
              <span className="font-bold text-[#B91C1C]">
                {summary.acimaTetoCount} estourado(s)
              </span>
            ) : (
              'Dentro do teto'
            )}{' '}
            · {summary.altoRiscoCount} alto risco
          </p>
        </div>
      </div>

      {/* Busca, Poligonal e Filtros Rápidos */}
      <div className="flex flex-col gap-3 rounded-2xl border border-[#E8DFD3] bg-white p-3.5">
        <div className="flex flex-col gap-2 lg:flex-row lg:items-center lg:justify-between">
          <div className="flex flex-1 flex-col gap-2 sm:flex-row sm:items-center">
            <div className="relative w-full sm:max-w-xs">
              <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-[#857065]" />
              <input
                aria-label="Buscar CPF, selo, poligonal ou beneficiário"
                type="text"
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                placeholder="Buscar CPF, selo, poligonal ou nome..."
                className="min-h-[38px] w-full rounded-xl border border-[#E0D3C3] bg-[#FCF9F4] pl-9 pr-3 text-xs text-[#231611] focus:border-[#D94826] focus:bg-white focus:outline-none"
              />
            </div>

            <select
              aria-label="Filtrar poligonal"
              value={poligonal}
              onChange={(e) => setPoligonal(e.target.value)}
              className="min-h-[38px] rounded-xl border border-[#E0D3C3] bg-[#FCF9F4] px-3 text-xs font-semibold text-[#2D1B14] focus:border-[#D94826] focus:outline-none"
            >
              <option value="todas">
                Todas as poligonais ({poligonaisOptions.length})
              </option>
              {poligonaisOptions.map((p) => (
                <option key={p} value={p}>
                  {p}
                </option>
              ))}
              {hasSemPoligonal && <option value="__sem__">Sem poligonal</option>}
            </select>

            <button
              type="button"
              onClick={() => setGroupByPoligonal((g) => !g)}
              className={`inline-flex min-h-[38px] items-center justify-center gap-1.5 rounded-xl px-3 text-xs font-bold transition-colors whitespace-nowrap ${
                groupByPoligonal
                  ? 'bg-[#2D1B14] text-white'
                  : 'border border-[#E0D3C3] bg-[#FCF9F4] text-[#2D1B14] hover:bg-[#F3E9DC]'
              }`}
            >
              <MapPin className="h-3.5 w-3.5" />
              <span>Agrupar por Poligonal</span>
            </button>
          </div>

          <p className="text-[11px] text-[#857065]">
            Edite <strong className="text-[#2D1B14]">Pago</strong> direto na célula.
          </p>
        </div>

        <div className="flex flex-wrap gap-1.5">
          {filterChips.map(([key, label]) => (
            <button
              key={key}
              type="button"
              onClick={() => setFilter(key)}
              className={`min-h-[30px] rounded-lg px-2.5 py-1 text-xs font-semibold transition-colors whitespace-nowrap ${
                filter === key
                  ? 'bg-[#2D1B14] text-white'
                  : 'border border-[#E8DFD3] bg-[#FCF9F4] text-[#5E4B42] hover:bg-[#F3E9DC]'
              }`}
            >
              {label}
            </button>
          ))}
        </div>
      </div>

      {/* Planilha limpa */}
      {!large && renderTable()}

      {/* Pop-up ampliado */}
      <dialog
        ref={dialogRef}
        onCancel={() => setLarge(false)}
        onClose={() => setLarge(false)}
        onClick={(e) => {
          if (e.target === dialogRef.current) setLarge(false);
        }}
        aria-labelledby="financial-dialog-title"
        className="m-auto h-[92vh] w-[96vw] max-w-none rounded-2xl border border-[#E8DFD3] bg-[#FCF9F4] p-0 text-[#231611] shadow-2xl backdrop:bg-black/45"
      >
        <div className="flex h-full flex-col gap-3 p-4">
          <div className="flex items-center justify-between gap-3 border-b border-[#E8DFD3] pb-3">
            <div>
              <h2
                id="financial-dialog-title"
                className="text-base font-extrabold text-[#2D1B14]"
              >
                Planilha financeira ampliada
              </h2>
              <p className="text-xs text-[#857065]">
                {filtered.length} UH(s) · Pressione ESC ou clique em Fechar para sair
              </p>
            </div>
            <button
              type="button"
              onClick={() => setLarge(false)}
              aria-label="Fechar planilha ampliada"
              className="inline-flex min-h-[38px] items-center gap-1.5 rounded-xl border border-[#D8CBB9] bg-white px-3.5 text-xs font-bold text-[#2D1B14] hover:bg-[#F5ECE2]"
            >
              <X size={16} />
              <span>Fechar</span>
            </button>
          </div>
          {large && renderTable()}
        </div>
      </dialog>

      <AdequacaoDrawer
        row={activeRow}
        sinapiBanco={db.sinapiBanco}
        sinapiPorSelo={db.sinapiPorSelo}
        onClose={() => setActive(null)}
        onSaveComplementos={save}
        onToast={onToast}
      />
    </section>
  );
}

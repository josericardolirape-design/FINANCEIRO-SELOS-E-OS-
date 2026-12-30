import { Fragment, useEffect, useMemo, useRef, useState } from 'react';
import { ChevronDown, ChevronRight, Maximize2, X } from 'lucide-react';
import type { AppDatabase, ComplementItem } from '../types';
import { gerarCruzamentoCompleto, type ReconciliationRow } from '../lib/reconciliationEngine';
import { formatCurrencyBRL } from '../lib/db';
import { weightedPaidK } from '../lib/financeAnalysis';
import { chaveCanonicaPoligonal } from '../lib/morarBemEngine';
import { AdequacaoDrawer } from './AdequacaoDrawer';

interface Props {
  db: AppDatabase;
  onChange: (db: AppDatabase) => void;
  onOpenAudit: () => void;
  onOpenOverview: () => void;
  onToast: (msg: string, tone?: 'ok' | 'err' | 'info') => void;
}

const DEFAULT_GROUP_LIMIT = 50;

export function FinancialTable({
  db,
  onChange,
  onOpenAudit,
  onOpenOverview,
  onToast,
}: Props) {
  const { rows } = useMemo(
    () => gerarCruzamentoCompleto(db, db.tetoPrograma),
    [db]
  );

  const [filter, setFilter] = useState('todos');
  const [poligonal, setPoligonal] = useState('todas');
  const [search, setSearch] = useState('');
  const [expanded, setExpanded] = useState<Record<string, boolean>>({});
  const [groupLimits, setGroupLimits] = useState<Record<string, number>>({});
  const [active, setActive] = useState<string | null>(null);
  const [large, setLarge] = useState(false);

  const dialogRef = useRef<HTMLDialogElement>(null);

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

  const poligonaisOptions = useMemo(
    () =>
      Array.from(new Set(rows.map((r) => r.poligonal))).sort((a, b) =>
        a.localeCompare(b, 'pt-BR')
      ),
    [rows]
  );

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    return rows.filter((r) => {
      if (poligonal !== 'todas' && r.poligonal !== poligonal) return false;
      if (
        q &&
        !`${r.selo}${r.uh} ${r.proprietario} ${r.cpf}`.toLowerCase().includes(q)
      ) {
        return false;
      }
      if (filter === 'todos') return true;
      if (filter === 'divergencias') {
        return r.hasPdf && r.hasExcel && r.diferencaPdfExcel !== 0;
      }
      if (filter === 'estouro') return r.acimaDoTeto;
      if (filter === 'pendentes') {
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
      }
      return true;
    });
  }, [rows, filter, poligonal, search]);

  const groups = useMemo(() => {
    const result = new Map<string, ReconciliationRow[]>();
    for (const row of filtered) {
      const name = row.poligonal === '—' ? 'Sem poligonal' : row.poligonal;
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

  function save(row: ReconciliationRow, next: ComplementItem[]) {
    if (!row.morarBemUnit) {
      onToast(
        'Abra a Auditoria completa para criar a adequação de uma UH sem laudo.',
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
          forecast: a.forecast + r.valorEstimadoPosAnalise,
          paid: a.paid + r.valorPago,
          overrun: a.overrun + Math.max(0, r.valorEstimadoPosAnalise - r.tetoPrograma),
        }),
        { forecast: 0, paid: 0, overrun: 0 }
      ),
    [filtered]
  );

  const renderTable = () => (
    <div className="min-h-0 flex-1 overflow-auto rounded-xl border border-[#E8DFD3] bg-[#FFFDF9]">
      <table className="w-full min-w-[1100px] text-xs tabular-nums">
        <thead className="sticky top-0 z-10 bg-[#F5ECE2] text-[#231611]">
          <tr>
            {[
              'Poligonal / UH',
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
              <th key={h} className="whitespace-nowrap px-3 py-3 text-left">
                {h}
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {groups.map(([name, items]) => {
            const open = expanded[name] === true;
            const limit = groupLimits[name] ?? DEFAULT_GROUP_LIMIT;
            const sums = items.reduce(
              (a, r) => [
                a[0] + r.valorPdfOriginal,
                a[1] + r.valorExcelOrcado,
                a[2] + r.diferencaPdfExcel,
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
                      className="flex items-center gap-2 text-left"
                    >
                      {open ? <ChevronDown size={15} /> : <ChevronRight size={15} />}
                      <span>
                        {name} · {items.length} UH
                      </span>
                    </button>
                    {registration && (
                      <p className="mt-1 text-[10px] font-normal text-[#857065]">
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
                      <td key={i} className="px-3 py-3">
                        {formatCurrencyBRL(v)}
                      </td>
                    )
                  )}
                  <td className="px-3">{k?.toFixed(4) ?? '—'}</td>
                  <td className="px-3 text-[#B42318]">
                    {formatCurrencyBRL(sums[6])}
                  </td>
                  <td />
                </tr>
                {open &&
                  items.slice(0, limit).map((r) => (
                    <tr key={r.id} className="border-t border-[#E8DFD3]">
                      <td className="px-3 py-3">
                        <strong>
                          {r.selo}
                          {r.uh}
                        </strong>
                        <p className="max-w-48 truncate">{r.proprietario}</p>
                        <p className="text-[#857065]">{r.cpf}</p>
                      </td>
                      <td className="px-3">
                        {r.hasPdf ? formatCurrencyBRL(r.valorPdfOriginal) : 'Sem PDF'}
                      </td>
                      <td className="px-3">
                        {r.hasExcel ? formatCurrencyBRL(r.valorExcelOrcado) : 'Opcional'}
                      </td>
                      <td className="px-3">
                        {r.hasPdf && r.hasExcel ? (
                          <span
                            className={
                              r.diferencaPdfExcel !== 0
                                ? 'font-bold text-[#B42318]'
                                : ''
                            }
                          >
                            {formatCurrencyBRL(r.diferencaPdfExcel)}
                          </span>
                        ) : (
                          'Sem conferência Excel'
                        )}
                      </td>
                      <td className="px-3">
                        <strong>{formatCurrencyBRL(r.valorEstimadoPosAnalise)}</strong>
                        <p className="text-[10px] text-[#857065]">
                          +{formatCurrencyBRL(r.valorAdicoes)} / −
                          {formatCurrencyBRL(r.valorSupressoes)}
                        </p>
                        <p className="text-[10px] text-[#857065]">
                          Correção do PDF: {formatCurrencyBRL(r.valorBase - r.valorPdfOriginal)}
                        </p>
                        <p className="max-w-56 text-[10px] text-[#857065]">
                          {r.sugestaoAdequacao}
                        </p>
                      </td>
                      <td className="px-3">
                        <input
                          aria-label={`Valor pago ${r.selo}${r.uh}`}
                          type="number"
                          min="0"
                          step="0.01"
                          defaultValue={r.valorPago}
                          key={`${r.id}-${r.valorPago}`}
                          onBlur={(e) => {
                            const paid = Number(e.target.value);
                            if (
                              Number.isFinite(paid) &&
                              paid >= 0 &&
                              paid !== r.valorPago
                            ) {
                              pay(r, paid);
                            }
                          }}
                          className="w-24 rounded border border-[#E0D3C3] p-2"
                        />
                      </td>
                      <td className="px-3">
                        {r.valorPago > 0
                          ? formatCurrencyBRL(r.valorPago - r.valorEstimadoPosAnalise)
                          : '—'}
                      </td>
                      <td className="px-3">
                        {r.valorPago > 0 && r.valorEstimadoPosAnalise > 0
                          ? (r.valorPago / r.valorEstimadoPosAnalise).toFixed(4)
                          : '—'}
                      </td>
                      <td className="px-3 font-semibold text-[#B42318]">
                        {formatCurrencyBRL(
                          Math.max(0, r.valorEstimadoPosAnalise - r.tetoPrograma)
                        )}
                      </td>
                      <td className="px-3">
                        <button
                          type="button"
                          onClick={() => setActive(r.id)}
                          className="whitespace-nowrap rounded border border-[#E0D3C3] px-2.5 py-2 font-semibold hover:bg-[#F5ECE2]"
                        >
                          Analisar / Adequar
                        </button>
                      </td>
                    </tr>
                  ))}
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
          })}
          {filtered.length === 0 && (
            <tr>
              <td colSpan={10} className="px-6 py-16 text-center text-[#857065]">
                Nenhum registro. Importe os PDFs na Biblioteca; Excel é opcional.
              </td>
            </tr>
          )}
        </tbody>
        <tfoot className="sticky bottom-0 bg-[#F5ECE2] font-bold">
          <tr>
            <td className="p-3" colSpan={4}>
              TOTAL · {filtered.length} UH
            </td>
            <td className="px-3">{formatCurrencyBRL(totals.forecast)}</td>
            <td className="px-3">{formatCurrencyBRL(totals.paid)}</td>
            <td colSpan={2} />
            <td className="px-3 text-[#B42318]">
              {formatCurrencyBRL(totals.overrun)}
            </td>
            <td />
          </tr>
        </tfoot>
      </table>
    </div>
  );

  return (
    <section className="space-y-4">
      <div className="flex flex-wrap justify-between gap-3">
        <div>
          <h1 className="text-xl font-extrabold">
            Análise financeira por poligonal
          </h1>
          <p className="mt-1 text-xs text-[#857065]">
            PDF como fonte principal · Excel opcional para conferência
          </p>
        </div>
        <div className="flex flex-wrap gap-2">
          <button
            type="button"
            onClick={onOpenOverview}
            className="rounded-lg border border-[#E0D3C3] bg-[#FFFDF9] px-3 py-2 text-xs font-semibold hover:bg-[#F5ECE2]"
          >
            Visão geral e parâmetros
          </button>
          <button
            type="button"
            onClick={onOpenAudit}
            className="rounded-lg border border-[#E0D3C3] bg-[#FFFDF9] px-3 py-2 text-xs font-semibold hover:bg-[#F5ECE2]"
          >
            Auditoria completa
          </button>
          <button
            type="button"
            onClick={() => setLarge(true)}
            className="flex items-center gap-2 rounded-lg bg-[#D94826] px-3 py-2 text-xs font-semibold text-white hover:bg-[#BE3C1E]"
          >
            <Maximize2 size={14} />
            Ampliar planilha
          </button>
        </div>
      </div>

      <div className="flex flex-wrap gap-2">
        <input
          aria-label="Buscar UH, CPF ou beneficiário"
          placeholder="Buscar UH, CPF ou beneficiário"
          value={search}
          onChange={(e) => setSearch(e.target.value)}
          className="min-w-48 flex-1 rounded-lg border border-[#E0D3C3] bg-[#FFFDF9] p-2 text-xs"
        />
        <select
          aria-label="Filtrar poligonal"
          value={poligonal}
          onChange={(e) => setPoligonal(e.target.value)}
          className="rounded-lg border border-[#E0D3C3] bg-[#FFFDF9] p-2 text-xs"
        >
          <option value="todas">Todas as poligonais ({poligonaisOptions.length})</option>
          {poligonaisOptions.map((p) => (
            <option key={p} value={p}>
              {p}
            </option>
          ))}
        </select>
        <select
          aria-label="Filtrar análise financeira"
          value={filter}
          onChange={(e) => setFilter(e.target.value)}
          className="rounded-lg border border-[#E0D3C3] bg-[#FFFDF9] p-2 text-xs"
        >
          <option value="todos">Todas as UHs</option>
          <option value="divergencias">Diferenças PDF × Excel</option>
          <option value="estouro">Acima do teto</option>
          <option value="pendentes">Documentos / campo pendentes</option>
        </select>
      </div>

      {!large && renderTable()}

      <p className="text-[11px] leading-relaxed text-[#857065]">
        Previsão não comprova execução. Elétrica e cerâmica dependem do levantamento
        real; valores inferidos precisam de conferência. Nenhum serviço necessário é
        cortado para esconder estouro.
      </p>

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

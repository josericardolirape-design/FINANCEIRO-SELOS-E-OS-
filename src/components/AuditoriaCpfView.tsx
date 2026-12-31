import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  Download,
  Maximize2,
  Search,
  X,
} from 'lucide-react';
import type { AppDatabase, ComplementItem } from '../types';
import { formatCurrencyBRL } from '../lib/db';
import {
  gerarCruzamentoCompleto,
  type ReconciliationRow,
} from '../lib/reconciliationEngine';
import {
  buildAuditedDataset,
  exportarResumoAuditoriaLgpd,
  type AuditedCpfRow,
  type AuditStatus,
  type DivergenciaTipo,
} from '../lib/auditRules';
import { AdequacaoDrawer } from './AdequacaoDrawer';

interface AuditoriaCpfViewProps {
  db: AppDatabase;
  initialStatus?: AuditStatus | 'TODOS';
  onChange: (db: AppDatabase) => void;
  onToast: (msg: string, tone?: 'ok' | 'err' | 'info') => void;
}

const STATUS_BADGE: Record<AuditStatus, string> = {
  CONFORME: 'border-[#BCE2C8] bg-[#EDF7F0] text-[#1F5A37]',
  DIVERGENTE: 'border-[#F3C6C2] bg-[#FDECEA] text-[#B42318]',
  AUSENTE_NO_EXCEL: 'border-[#F0D5A8] bg-[#FEF6E7] text-[#9A5B0C]',
  AUSENTE_NO_PDF: 'border-[#E0D3C3] bg-[#F7F1E8] text-[#5E4B42]',
};

const PAGE_STEP = 60;

export const AuditoriaCpfView: React.FC<AuditoriaCpfViewProps> = ({
  db,
  initialStatus = 'TODOS',
  onChange,
  onToast,
}) => {
  const { rows } = useMemo(
    () => gerarCruzamentoCompleto(db, db.tetoPrograma),
    [db]
  );

  const { audited, summary } = useMemo(
    () => buildAuditedDataset(rows),
    [rows]
  );

  const [statusFilter, setStatusFilter] = useState<AuditStatus | 'TODOS'>(initialStatus);
  const [divFilter, setDivFilter] = useState<DivergenciaTipo | 'TODOS'>('TODOS');
  const [poligonal, setPoligonal] = useState('todas');
  const [search, setSearch] = useState('');
  const [visibleLimit, setVisibleLimit] = useState(PAGE_STEP);
  const [activeId, setActiveId] = useState<string | null>(null);
  const [expanded, setExpanded] = useState(false);

  const dialogRef = useRef<HTMLDialogElement>(null);

  useEffect(() => {
    setStatusFilter(initialStatus);
  }, [initialStatus]);

  useEffect(() => {
    setVisibleLimit(PAGE_STEP);
  }, [statusFilter, divFilter, poligonal, search]);

  useEffect(() => {
    const dlg = dialogRef.current;
    if (!dlg) return;
    if (expanded && !dlg.open) dlg.showModal();
    else if (!expanded && dlg.open) dlg.close();
  }, [expanded]);

  const poligonaisOptions = useMemo(() => {
    const set = new Set<string>();
    for (const a of audited) {
      if (a.row.poligonal && a.row.poligonal !== '—') set.add(a.row.poligonal);
    }
    return Array.from(set).sort((a, b) => a.localeCompare(b, 'pt-BR'));
  }, [audited]);

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    return audited.filter((a) => {
      if (statusFilter !== 'TODOS' && a.auditStatus !== statusFilter) return false;
      if (divFilter !== 'TODOS' && !a.divergenciaTipos.includes(divFilter)) {
        return false;
      }
      if (poligonal === '__sem__') {
        if (a.row.poligonal && a.row.poligonal !== '—') return false;
      } else if (poligonal !== 'todas' && a.row.poligonal !== poligonal) {
        return false;
      }
      if (q) {
        // Permite busca por selo, poligonal, nome ou últimos dígitos visíveis
        const hay =
          `${a.cpfMascarado} ${a.seloAgrupamento} ${a.row.poligonal} ${a.row.proprietario} ${a.evidencia}`.toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    });
  }, [audited, statusFilter, divFilter, poligonal, search]);

  const totals = useMemo(() => {
    let pdf = 0;
    let excel = 0;
    let diff = 0;
    let pago = 0;
    for (const a of filtered) {
      pdf += a.totalPdfItens;
      excel += a.totalExcel;
      if (a.row.hasPdf && a.row.hasExcel) diff += a.difPdfExcel;
      pago += a.row.valorPago || 0;
    }
    return { pdf, excel, diff, pago };
  }, [filtered]);

  const activeRow: ReconciliationRow | null = useMemo(() => {
    if (!activeId) return null;
    return rows.find((r) => r.id === activeId) || null;
  }, [rows, activeId]);

  const handleSaveComplementos = (row: ReconciliationRow, next: ComplementItem[]) => {
    if (!row.morarBemUnit) {
      onToast('Importe o PDF desta UH para registrar adições ou supressões.', 'info');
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
  };

  const handleSavePago = (row: ReconciliationRow, paid: number) => {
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
  };

  const handleExport = () => {
    if (filtered.length === 0) {
      onToast('Não há linhas visíveis para exportar.', 'info');
      return;
    }
    exportarResumoAuditoriaLgpd(filtered, summary);
    onToast(`Auditoria exportada (${filtered.length} CPFs mascarados · LGPD).`, 'ok');
  };

  const renderTable = () => (
    <div className="min-h-0 flex-1 overflow-auto rounded-2xl border border-[#E8DFD3] bg-white">
      <table className="w-full min-w-[1040px] text-xs tabular-nums">
        <thead className="sticky top-0 z-10 bg-[#F5ECE2] text-left font-bold text-[#231611]">
          <tr>
            <th className="px-4 py-3 whitespace-nowrap">CPF (mascarado)</th>
            <th className="px-3 py-3 whitespace-nowrap">Selo</th>
            <th className="px-3 py-3 whitespace-nowrap">Status</th>
            <th className="px-3 py-3 text-right whitespace-nowrap">Total PDF (R$)</th>
            <th className="px-3 py-3 text-right whitespace-nowrap">Total Excel (R$)</th>
            <th className="px-3 py-3 text-right whitespace-nowrap">Diferença (R$)</th>
            <th className="px-3 py-3 whitespace-nowrap">Pago (real)</th>
            <th className="px-3 py-3">Evidência (página/linha)</th>
            <th className="px-3 py-3 whitespace-nowrap">Ação</th>
          </tr>
        </thead>
        <tbody className="divide-y divide-[#EFE7DC]">
          {filtered.length === 0 ? (
            <tr>
              <td colSpan={9} className="px-6 py-14 text-center text-[#857065]">
                Nenhum CPF encontrado para os filtros selecionados.
              </td>
            </tr>
          ) : (
            filtered.slice(0, visibleLimit).map((a: AuditedCpfRow) => (
              <tr key={a.row.id} className="hover:bg-[#FCF9F4]">
                <td className="px-4 py-2.5 whitespace-nowrap">
                  <p className="font-mono font-bold text-[#2D1B14]">
                    {a.cpfMascarado}
                  </p>
                  {!a.cpfValido && (
                    <p className="text-[10px] font-semibold text-[#B42318]">
                      DV inválido
                    </p>
                  )}
                </td>
                <td className="px-3 py-2.5 whitespace-nowrap">
                  <p className="font-mono font-bold text-[#2D1B14]">
                    {a.seloAgrupamento}
                  </p>
                  {a.row.poligonal && a.row.poligonal !== '—' && (
                    <p className="max-w-[140px] truncate text-[10px] text-[#857065]">
                      {a.row.poligonal}
                    </p>
                  )}
                </td>
                <td className="px-3 py-2.5 whitespace-nowrap">
                  <span
                    className={`inline-flex items-center rounded-md border px-2 py-0.5 font-mono text-[10px] font-bold ${STATUS_BADGE[a.auditStatus]}`}
                  >
                    {a.auditStatus}
                  </span>
                </td>
                <td className="px-3 py-2.5 text-right font-mono whitespace-nowrap text-[#2D1B14]">
                  {a.row.hasPdf ? formatCurrencyBRL(a.totalPdfItens) : '—'}
                </td>
                <td className="px-3 py-2.5 text-right font-mono whitespace-nowrap text-[#2D1B14]">
                  {a.row.hasExcel ? formatCurrencyBRL(a.totalExcel) : '—'}
                </td>
                <td
                  className={`px-3 py-2.5 text-right font-mono font-bold whitespace-nowrap ${
                    a.row.hasPdf && a.row.hasExcel
                      ? a.difPdfExcel !== 0
                        ? 'text-[#B42318]'
                        : 'text-[#1F5A37]'
                      : 'text-[#857065]'
                  }`}
                >
                  {a.row.hasPdf && a.row.hasExcel
                    ? `${a.difPdfExcel > 0 ? '+' : ''}${formatCurrencyBRL(a.difPdfExcel)}`
                    : '—'}
                </td>
                <td className="px-3 py-2.5 whitespace-nowrap">
                  <input
                    aria-label={`Valor pago ${a.cpfMascarado}`}
                    type="number"
                    min="0"
                    step="0.01"
                    defaultValue={a.row.valorPago}
                    key={`${a.row.id}-${a.row.valorPago}`}
                    onBlur={(e) => {
                      const paid = Number(e.target.value);
                      if (Number.isFinite(paid) && paid >= 0 && paid !== a.row.valorPago) {
                        handleSavePago(a.row, paid);
                      }
                    }}
                    onKeyDown={(e) => {
                      if (e.key === 'Enter') (e.currentTarget as HTMLInputElement).blur();
                    }}
                    className="w-24 rounded-lg border border-[#E0D3C3] bg-white px-2 py-1 font-mono text-xs"
                  />
                </td>
                <td className="max-w-[260px] truncate px-3 py-2.5 text-[11px] text-[#5E4B42]" title={a.evidencia}>
                  {a.evidencia}
                </td>
                <td className="px-3 py-2.5 whitespace-nowrap">
                  <button
                    type="button"
                    onClick={() => setActiveId(a.row.id)}
                    className="rounded-lg border border-[#E0D3C3] bg-white px-2.5 py-1.5 text-[11px] font-semibold text-[#2D1B14] hover:bg-[#F5ECE2]"
                  >
                    Analisar
                  </button>
                </td>
              </tr>
            ))
          )}
        </tbody>
        <tfoot className="sticky bottom-0 bg-[#F5ECE2] font-mono text-xs font-bold text-[#2D1B14]">
          <tr>
            <td colSpan={3} className="px-4 py-3 font-sans">
              TOTAL · {filtered.length} CPF(s)
            </td>
            <td className="px-3 py-3 text-right whitespace-nowrap">
              {formatCurrencyBRL(totals.pdf)}
            </td>
            <td className="px-3 py-3 text-right whitespace-nowrap">
              {formatCurrencyBRL(totals.excel)}
            </td>
            <td
              className={`px-3 py-3 text-right whitespace-nowrap ${
                totals.diff !== 0 ? 'text-[#B42318]' : 'text-[#1F5A37]'
              }`}
            >
              {totals.diff > 0 ? '+' : ''}
              {formatCurrencyBRL(totals.diff)}
            </td>
            <td className="px-3 py-3 whitespace-nowrap">
              {formatCurrencyBRL(totals.pago)}
            </td>
            <td colSpan={2} />
          </tr>
        </tfoot>
      </table>
      {filtered.length > visibleLimit && (
        <div className="border-t border-[#EFE7DC] bg-[#FCF9F4] px-4 py-2.5 text-center">
          <button
            type="button"
            onClick={() => setVisibleLimit((v) => v + PAGE_STEP)}
            className="text-xs font-bold text-[#D94826] hover:underline"
          >
            Carregar mais {PAGE_STEP} CPFs ({filtered.length - visibleLimit} restante(s))
          </button>
        </div>
      )}
    </div>
  );

  return (
    <section className="space-y-4">
      <div className="flex flex-col gap-3 sm:flex-row sm:items-end sm:justify-between">
        <div>
          <p className="text-xs font-medium text-[#857065]">
            Chave única: CPF mascarado (LGPD) · selo usado apenas para agrupamento
          </p>
          <h1 className="mt-0.5 text-2xl font-extrabold tracking-tight text-[#2D1B14]">
            Auditoria Financeira PDF × Excel
          </h1>
        </div>
        <div className="flex flex-wrap gap-2">
          <button
            type="button"
            onClick={handleExport}
            className="inline-flex min-h-[38px] items-center gap-1.5 rounded-xl border border-[#BCE2C8] bg-[#EDF7F0] px-3.5 text-xs font-bold text-[#1F5A37] hover:bg-[#DFF0E5] whitespace-nowrap"
          >
            <Download className="h-3.5 w-3.5" />
            <span>Exportar XLSX (LGPD)</span>
          </button>
          <button
            type="button"
            onClick={() => setExpanded(true)}
            className="inline-flex min-h-[38px] items-center gap-1.5 rounded-xl border border-[#D8CBB9] bg-white px-3.5 text-xs font-bold text-[#2D1B14] hover:bg-[#F5ECE2] whitespace-nowrap"
          >
            <Maximize2 className="h-3.5 w-3.5" />
            <span>Ampliar tabela</span>
          </button>
        </div>
      </div>

      {/* Filtros limpos */}
      <div className="flex flex-col gap-3 rounded-2xl border border-[#E8DFD3] bg-white p-4">
        <div className="flex flex-wrap gap-1.5">
          {(
            [
              ['TODOS', `Todos (${summary.totalCpfs})`],
              ...summary.porStatus.map(
                (s) => [s.status, `${s.label} (${s.qtd})`] as [AuditStatus, string]
              ),
            ] as Array<[AuditStatus | 'TODOS', string]>
          ).map(([key, label]) => (
            <button
              key={key}
              type="button"
              onClick={() => setStatusFilter(key)}
              className={`min-h-[32px] rounded-lg px-3 text-xs font-semibold transition-colors whitespace-nowrap ${
                statusFilter === key
                  ? 'bg-[#2D1B14] text-white'
                  : 'border border-[#E8DFD3] bg-[#FCF9F4] text-[#5E4B42] hover:bg-[#F3E9DC]'
              }`}
            >
              {label}
            </button>
          ))}
        </div>

        <div className="flex flex-col gap-2 sm:flex-row sm:items-center">
          <div className="relative w-full sm:max-w-xs">
            <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-[#857065]" />
            <input
              type="text"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Buscar selo, poligonal ou evidência..."
              className="min-h-[38px] w-full rounded-xl border border-[#E0D3C3] bg-[#FCF9F4] pl-9 pr-3 text-xs text-[#231611] focus:border-[#D94826] focus:bg-white focus:outline-none"
            />
          </div>

          <select
            aria-label="Filtrar por tipo de divergência"
            value={divFilter}
            onChange={(e) => setDivFilter(e.target.value as DivergenciaTipo | 'TODOS')}
            className="min-h-[38px] rounded-xl border border-[#E0D3C3] bg-[#FCF9F4] px-3 text-xs font-semibold text-[#2D1B14] focus:border-[#D94826] focus:outline-none"
          >
            <option value="TODOS">Todos os tipos de divergência</option>
            {summary.divergenciasPorTipo.map((d) => (
              <option key={d.tipo} value={d.tipo}>
                {d.label} ({d.qtd})
              </option>
            ))}
          </select>

          <select
            aria-label="Filtrar por poligonal"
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
            <option value="__sem__">Sem poligonal</option>
          </select>
        </div>
      </div>

      {!expanded && renderTable()}

      <dialog
        ref={dialogRef}
        onCancel={() => setExpanded(false)}
        onClose={() => setExpanded(false)}
        onClick={(e) => {
          if (e.target === dialogRef.current) setExpanded(false);
        }}
        className="m-auto h-[92vh] w-[96vw] max-w-none rounded-2xl border border-[#E8DFD3] bg-[#FCF9F4] p-0 text-[#231611] shadow-2xl backdrop:bg-black/45"
      >
        <div className="flex h-full flex-col gap-3 p-4">
          <div className="flex items-center justify-between gap-3 border-b border-[#E8DFD3] pb-3">
            <h2 className="text-base font-extrabold text-[#2D1B14]">
              Auditoria Financeira PDF × Excel · {filtered.length} CPF(s)
            </h2>
            <button
              type="button"
              onClick={() => setExpanded(false)}
              className="inline-flex min-h-[36px] items-center gap-1.5 rounded-xl border border-[#D8CBB9] bg-white px-3 text-xs font-bold text-[#2D1B14] hover:bg-[#F5ECE2]"
            >
              <X className="h-4 w-4" />
              <span>Fechar</span>
            </button>
          </div>
          {expanded && renderTable()}
        </div>
      </dialog>

      <AdequacaoDrawer
        row={activeRow}
        sinapiBanco={db.sinapiBanco}
        sinapiPorSelo={db.sinapiPorSelo}
        onClose={() => setActiveId(null)}
        onSaveComplementos={handleSaveComplementos}
        onToast={onToast}
      />
    </section>
  );
};

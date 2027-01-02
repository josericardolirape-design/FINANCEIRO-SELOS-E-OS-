import React, { useEffect, useMemo, useState } from 'react';
import {
  X,
  CheckCircle2,
  AlertTriangle,
  ShieldCheck,
  FileText,
  Layers,
  Clock,
} from 'lucide-react';
import type { PreExecAuditRow } from '../lib/preExecAudit';
import { PRE_EXEC_TOLERANCIA } from '../lib/preExecAudit';
import { formatCurrencyBRL } from '../lib/db';

interface AuditoriaAvancadaDrawerProps {
  row: PreExecAuditRow | null;
  onClose: () => void;
  onSaveValorPago?: (unitId: string, valorPago: number | undefined) => void;
}

function fmtPriceList(prices: number[]): string {
  if (prices.length === 0) return '—';
  return prices.map((p) => formatCurrencyBRL(p)).join(' / ');
}

export const AuditoriaAvancadaDrawer: React.FC<AuditoriaAvancadaDrawerProps> = ({
  row,
  onClose,
  onSaveValorPago,
}) => {
  const [onlyDivergent, setOnlyDivergent] = useState(false);
  const [pagoInput, setPagoInput] = useState('');

  useEffect(() => {
    if (!row) return;
    setOnlyDivergent(false);
    setPagoInput(
      typeof row.valorPagoFase2 === 'number' && row.valorPagoFase2 > 0
        ? String(row.valorPagoFase2)
        : ''
    );
  }, [row]);

  useEffect(() => {
    if (!row) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [row, onClose]);

  const sinapiRows = useMemo(() => {
    if (!row) return [];
    return onlyDivergent
      ? row.sinapiComparativo.filter((r) => r.divergente)
      : row.sinapiComparativo;
  }, [row, onlyDivergent]);

  if (!row) return null;

  const statusTone =
    row.status === 'VERDE'
      ? 'text-[#1F5A37]'
      : row.status === 'VERMELHO'
        ? 'text-[#991B1B]'
        : 'text-[#8A500B]';

  const handleSavePago = () => {
    if (!row.unit || !onSaveValorPago) return;
    const cleaned = pagoInput.replace(/\./g, '').replace(',', '.').trim();
    if (!cleaned) {
      onSaveValorPago(row.unit.id, undefined);
      return;
    }
    const parsed = Number.parseFloat(cleaned);
    if (Number.isFinite(parsed) && parsed >= 0) {
      onSaveValorPago(row.unit.id, Number(parsed.toFixed(2)));
    }
  };

  return (
    <div
      className="fixed inset-0 z-50 flex justify-end bg-[#1D120E]/50"
      onClick={onClose}
      role="dialog"
      aria-modal="true"
      aria-label={`Auditoria Avançada — Selo ${row.selo}`}
    >
      <div
        className="flex h-full w-full max-w-[960px] flex-col overflow-hidden border-l border-[#E8DFD3] bg-[#FCF9F4] shadow-2xl"
        onClick={(e) => e.stopPropagation()}
      >
        {/* Header fixo com identificação + resumo financeiro */}
        <header className="sticky top-0 z-10 shrink-0 border-b border-[#E8DFD3] bg-white px-6 py-4">
          <div className="flex items-start justify-between gap-4">
            <div className="min-w-0">
              <div className="flex flex-wrap items-center gap-x-2 gap-y-1 text-xs text-[#6E5A50]">
                <span className="font-mono font-semibold text-[#2D1B14]">
                  Selo {row.selo}
                </span>
                <span aria-hidden="true">·</span>
                <span className="font-mono">{row.cpfMascarado}</span>
                <span aria-hidden="true">·</span>
                <span>Laudo {row.laudo}</span>
                <span aria-hidden="true">·</span>
                <span className={`font-semibold ${statusTone}`}>
                  {row.statusLabel}
                </span>
              </div>
              <h2 className="mt-1 truncate font-display text-lg font-bold text-[#2D1B14]">
                {row.titular}
              </h2>
            </div>

            <button
              type="button"
              onClick={onClose}
              className="inline-flex h-9 w-9 shrink-0 items-center justify-center rounded-lg border border-[#E0D3C3] bg-[#FCF9F4] text-[#5E4B42] transition-colors hover:bg-[#F2E9DD] hover:text-[#2D1B14]"
              aria-label="Fechar Auditoria Avançada"
            >
              <X className="h-4 w-4" />
            </button>
          </div>

          {/* Resumo financeiro fixo no cabeçalho */}
          <div className="mt-3 grid grid-cols-2 gap-3 border-t border-[#EFE7DC] pt-3 sm:grid-cols-4 sm:gap-4">
            <div>
              <p className="text-[11px] font-medium text-[#7D6859]">Valor Excel</p>
              <p className="mt-0.5 font-mono text-sm font-bold text-[#2D1B14] tabular-nums sm:text-base">
                {row.valorExcel !== null ? formatCurrencyBRL(row.valorExcel) : '—'}
              </p>
            </div>
            <div>
              <p className="text-[11px] font-medium text-[#7D6859]">Valor PDF (Laudo)</p>
              <p className="mt-0.5 font-mono text-sm font-bold text-[#2D1B14] tabular-nums sm:text-base">
                {row.valorPdf !== null ? formatCurrencyBRL(row.valorPdf) : '—'}
              </p>
            </div>
            <div>
              <p className="text-[11px] font-medium text-[#7D6859]">
                {row.parTipo === 'PAR_COMPLETO' ? 'Diferença (Excel − PDF)' : 'Diferença vs Teto'}
              </p>
              <p
                className={`mt-0.5 font-mono text-sm font-bold tabular-nums sm:text-base ${
                  row.parTipo === 'PAR_COMPLETO' && Math.abs(row.diferenca) > PRE_EXEC_TOLERANCIA
                    ? 'text-[#991B1B]'
                    : row.acimaDoTeto
                      ? 'text-[#991B1B]'
                      : 'text-[#1F5A37]'
                }`}
              >
                {row.diferenca > 0 ? '+' : ''}
                {formatCurrencyBRL(row.diferenca)}
              </p>
            </div>
            <div>
              <p className="text-[11px] font-medium text-[#7D6859]">Tolerância aplicada</p>
              <p className="mt-0.5 font-mono text-sm font-bold text-[#5E4B42] tabular-nums sm:text-base">
                {formatCurrencyBRL(PRE_EXEC_TOLERANCIA)}
              </p>
            </div>
          </div>
        </header>

        {/* Body com rolagem vertical interna */}
        <div className="min-h-0 flex-1 space-y-6 overflow-y-auto px-6 py-5">

          {/* (a) Texto literal de OBSERVAÇÕES + 7 grupos básicos */}
          <section className="space-y-3">
            <div className="flex items-center justify-between gap-2">
              <h3 className="flex items-center gap-2 font-display text-sm font-bold text-[#2D1B14]">
                <FileText className="h-4 w-4 text-[#D94826]" />
                <span>a. Observações literais do PDF</span>
              </h3>
              {row.paginaObservacoes && (
                <span className="text-xs text-[#7D6859]">
                  Página {row.paginaObservacoes}
                </span>
              )}
            </div>

            <div className="rounded-xl border border-[#E8DFD3] bg-white p-4">
              {row.observacoesLiteral ? (
                <p className="whitespace-pre-wrap text-sm leading-relaxed text-[#2D1B14]">
                  {row.observacoesLiteral}
                </p>
              ) : (
                <p className="text-sm text-[#857065]">
                  Nenhum texto registrado no quadro OBSERVAÇÕES deste documento.
                </p>
              )}
            </div>

            {row.gruposBasicos.length > 0 && (
              <div className="overflow-hidden rounded-xl border border-[#E8DFD3] bg-white">
                <div className="border-b border-[#EFE7DC] bg-[#FBF6EE] px-4 py-2 text-xs font-semibold text-[#5E4B42]">
                  Auditoria dos 7 grupos básicos no Quadro Resumido do PDF
                </div>
                <table className="w-full text-xs">
                  <tbody className="divide-y divide-[#EFE7DC]">
                    {row.gruposBasicos.map((g) => (
                      <tr key={g.id} className="hover:bg-[#FCF9F4]">
                        <td className="px-4 py-2.5 font-semibold text-[#2D1B14] whitespace-nowrap">
                          {g.label}
                        </td>
                        <td className="px-3 py-2.5 whitespace-nowrap">
                          {g.status === 'PRESENTE' ? (
                            <span className="inline-flex items-center gap-1 font-semibold text-[#1F5A37]">
                              <CheckCircle2 className="h-3.5 w-3.5" />
                              Presente
                            </span>
                          ) : g.status === 'AUSENCIA_JUSTIFICADA' ? (
                            <span className="inline-flex items-center gap-1 font-semibold text-[#1F5A37]">
                              <ShieldCheck className="h-3.5 w-3.5" />
                              Ausência Justificada (OK)
                            </span>
                          ) : (
                            <span className="inline-flex items-center gap-1 font-semibold text-[#991B1B]">
                              <AlertTriangle className="h-3.5 w-3.5" />
                              Risco de Estouro (Faltante)
                            </span>
                          )}
                        </td>
                        <td className="px-3 py-2.5 text-[#5E4B42]">
                          {g.evidencia}
                        </td>
                        <td className="px-4 py-2.5 text-right font-mono font-semibold text-[#2D1B14] tabular-nums whitespace-nowrap">
                          {g.valorTotal > 0 ? formatCurrencyBRL(g.valorTotal) : '—'}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </section>

          {/* (b) Tabela comparativa agrupada por Código SINAPI */}
          <section className="space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div>
                <h3 className="flex items-center gap-2 font-display text-sm font-bold text-[#2D1B14]">
                  <Layers className="h-4 w-4 text-[#D94826]" />
                  <span>
                    b. Comparativo agrupado por Código SINAPI ({sinapiRows.length})
                  </span>
                </h3>
                <p className="mt-0.5 text-xs text-[#7D6859]">
                  Trava ativa: preços unitários originais validados exclusivamente dentro do par{' '}
                  <span className="font-mono font-semibold text-[#2D1B14]">
                    {row.cpfMascarado} · Selo {row.selo}
                  </span>
                  , sem média ou substituição por outros Selos.
                </p>
              </div>

              {row.sinapiDivergentesCount > 0 && (
                <div className="flex items-center gap-1 rounded-lg bg-[#F2E9DD] p-1">
                  <button
                    type="button"
                    onClick={() => setOnlyDivergent(false)}
                    className={`rounded-md px-2.5 py-1 text-xs font-semibold transition-colors whitespace-nowrap ${
                      !onlyDivergent
                        ? 'bg-white text-[#2D1B14] shadow-sm'
                        : 'text-[#5E4B42] hover:text-[#2D1B14]'
                    }`}
                  >
                    Todos ({row.sinapiComparativo.length})
                  </button>
                  <button
                    type="button"
                    onClick={() => setOnlyDivergent(true)}
                    className={`rounded-md px-2.5 py-1 text-xs font-semibold transition-colors whitespace-nowrap ${
                      onlyDivergent
                        ? 'bg-white text-[#991B1B] shadow-sm'
                        : 'text-[#5E4B42] hover:text-[#2D1B14]'
                    }`}
                  >
                    Divergentes ({row.sinapiDivergentesCount})
                  </button>
                </div>
              )}
            </div>

            <div className="overflow-hidden rounded-xl border border-[#E8DFD3] bg-white">
              {sinapiRows.length === 0 ? (
                <p className="px-4 py-8 text-center text-xs text-[#857065]">
                  Nenhum item SINAPI disponível para comparação neste registro.
                </p>
              ) : (
                <div className="table-scroll">
                  <table className="w-full min-w-[780px] text-xs tabular-nums">
                    <thead className="border-b border-[#E8DFD3] bg-[#FBF6EE] text-left font-semibold text-[#5E4B42]">
                      <tr>
                        <th className="px-3 py-2.5 whitespace-nowrap">Cód. SINAPI</th>
                        <th className="px-3 py-2.5">Descrição</th>
                        <th className="px-2 py-2.5 text-right whitespace-nowrap">Qtd Excel</th>
                        <th className="px-2 py-2.5 text-right whitespace-nowrap">Qtd PDF</th>
                        <th className="px-2 py-2.5 text-right whitespace-nowrap">Unit. Excel</th>
                        <th className="px-2 py-2.5 text-right whitespace-nowrap">Unit. PDF</th>
                        <th className="px-2 py-2.5 text-right whitespace-nowrap">Total Excel</th>
                        <th className="px-2 py-2.5 text-right whitespace-nowrap">Total PDF</th>
                        <th className="px-3 py-2.5 text-right whitespace-nowrap">Dif. (R$)</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-[#EFE7DC]">
                      {sinapiRows.map((it, idx) => (
                        <tr
                          key={`${it.codigoSinapi}-${idx}`}
                          className={
                            it.divergente ? 'bg-[#FDF4F3] hover:bg-[#FCECE9]' : 'hover:bg-[#FCF9F4]'
                          }
                        >
                          <td className="px-3 py-2 font-mono font-semibold text-[#2D1B14] whitespace-nowrap">
                            {it.codigoSinapi}
                            {(it.lineCountExcel > 1 || it.lineCountPdf > 1) && (
                              <span className="ml-1 font-sans text-[10px] font-normal text-[#857065]">
                                ({Math.max(it.lineCountExcel, it.lineCountPdf)} lin.)
                              </span>
                            )}
                          </td>
                          <td className="max-w-[230px] px-3 py-2 text-[#231611]">
                            <p className="truncate" title={it.descricao}>
                              {it.descricao}
                            </p>
                            {it.divergente && (
                              <p className="mt-0.5 text-[10px] font-semibold text-[#991B1B]">
                                {[
                                  it.somenteExcel && 'Só no Excel',
                                  it.somentePdf && 'Só no PDF',
                                  it.divergenciaUnitario && `Unit. dif. no selo ${row.selo}`,
                                  it.inconsistenciaUnitarioInterna && 'Unit. múltiplo no mesmo arquivo',
                                  it.divergenciaQtd && 'Qtd divergente',
                                  it.divergenciaTotal && 'Total divergente',
                                ]
                                  .filter(Boolean)
                                  .join(' · ')}
                              </p>
                            )}
                          </td>
                          <td className="px-2 py-2 text-right font-mono text-[#2D1B14] whitespace-nowrap">
                            {it.lineCountExcel > 0 ? it.qtdExcel.toFixed(2) : '—'}
                          </td>
                          <td className="px-2 py-2 text-right font-mono text-[#2D1B14] whitespace-nowrap">
                            {it.lineCountPdf > 0 ? it.qtdPdf.toFixed(2) : '—'}
                          </td>
                          <td
                            className={`px-2 py-2 text-right font-mono whitespace-nowrap ${
                              it.divergenciaUnitario || it.inconsistenciaUnitarioInterna
                                ? 'font-bold text-[#991B1B]'
                                : 'text-[#5E4B42]'
                            }`}
                          >
                            {fmtPriceList(it.unitPricesExcel)}
                          </td>
                          <td
                            className={`px-2 py-2 text-right font-mono whitespace-nowrap ${
                              it.divergenciaUnitario || it.inconsistenciaUnitarioInterna
                                ? 'font-bold text-[#991B1B]'
                                : 'text-[#5E4B42]'
                            }`}
                          >
                            {fmtPriceList(it.unitPricesPdf)}
                          </td>
                          <td className="px-2 py-2 text-right font-mono text-[#2D1B14] whitespace-nowrap">
                            {it.lineCountExcel > 0 ? formatCurrencyBRL(it.totalExcel) : '—'}
                          </td>
                          <td className="px-2 py-2 text-right font-mono text-[#2D1B14] whitespace-nowrap">
                            {it.lineCountPdf > 0 ? formatCurrencyBRL(it.totalPdf) : '—'}
                          </td>
                          <td
                            className={`px-3 py-2 text-right font-mono font-semibold whitespace-nowrap ${
                              Math.abs(it.difTotal) > PRE_EXEC_TOLERANCIA
                                ? 'text-[#991B1B]'
                                : 'text-[#1F5A37]'
                            }`}
                          >
                            {it.difTotal > 0 ? '+' : ''}
                            {formatCurrencyBRL(it.difTotal)}
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}
            </div>
          </section>

          {/* (c) Espaço reservado Fase 2 */}
          <section className="space-y-3 border-t border-[#E8DFD3] pt-5">
            <h3 className="flex items-center gap-2 font-display text-sm font-bold text-[#2D1B14]">
              <Clock className="h-4 w-4 text-[#857065]" />
              <span>c. Fase 2 — Croqui e Valores Pagos Pós-Obra</span>
            </h3>

            <div className="grid gap-4 rounded-xl border border-[#E8DFD3] bg-white p-4 sm:grid-cols-2">
              <div>
                <p className="text-xs font-semibold text-[#5E4B42]">
                  Leitura de croqui (reservado)
                </p>
                <p className="mt-1 text-xs leading-relaxed text-[#857065]">
                  {row.unit?.croquiOcr?.areaTotalM2
                    ? `Área explícita detectada no OCR: ${row.unit.croquiOcr.areaTotalM2.toFixed(2)} m² (sem escala).`
                    : 'Aguardando integração da conferência de cômodos, áreas, WC e fiação da Fase 2.'}
                </p>
              </div>
              <div>
                <label
                  htmlFor="fase2-valor-pago"
                  className="block text-xs font-semibold text-[#5E4B42]"
                >
                  Valor pago real pós-obra (R$)
                </label>
                <div className="mt-1.5 flex items-center gap-2">
                  <input
                    id="fase2-valor-pago"
                    type="text"
                    inputMode="decimal"
                    value={pagoInput}
                    onChange={(e) => setPagoInput(e.target.value)}
                    placeholder="Ex.: 15850,00"
                    disabled={!row.unit || !onSaveValorPago}
                    className="h-9 w-full rounded-lg border border-[#D8CBB9] bg-[#FCF9F4] px-3 font-mono text-xs text-[#2D1B14] focus:border-[#D94826] focus:bg-white focus:outline-none disabled:opacity-50"
                  />
                  {row.unit && onSaveValorPago && (
                    <button
                      type="button"
                      onClick={handleSavePago}
                      className="h-9 shrink-0 rounded-lg bg-[#2D1B14] px-4 text-xs font-semibold text-white transition-colors hover:bg-[#3F291E] whitespace-nowrap"
                    >
                      Salvar
                    </button>
                  )}
                </div>
              </div>
            </div>
          </section>
        </div>
      </div>
    </div>
  );
};

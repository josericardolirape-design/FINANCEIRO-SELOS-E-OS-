import React, { useEffect, useMemo, useState } from 'react';
import {
  X,
  CheckCircle2,
  AlertTriangle,
  ShieldCheck,
  FileText,
  Layers,
  Zap,
  Droplets,
  Ruler,
  Wallet,
} from 'lucide-react';
import type { PreExecAuditRow } from '../lib/preExecAudit';
import {
  PLANILHA_DESATUALIZADA_MSG,
  PLANILHA_DESATUALIZADA_TAG,
  PRE_EXEC_TOLERANCIA,
} from '../lib/preExecAudit';
import { buildEtapa2Audit } from '../lib/etapa2Audit';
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

  const etapa2 = useMemo(() => (row ? buildEtapa2Audit(row) : null), [row]);

  if (!row || !etapa2) return null;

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
        {/* Header fixo reorganizado: Linha 1 = Titular · Linha 2 = Metadados · Linha 3 = Resumo Financeiro */}
        <header className="sticky top-0 z-20 shrink-0 border-b border-[#E8DFD3] bg-white px-6 py-4">
          <div className="flex items-start justify-between gap-4">
            <div className="min-w-0">
              {/* Linha 1: Nome Completo do Titular */}
              <h2 className="font-display text-lg font-extrabold leading-snug text-[#2D1B14] sm:text-xl">
                {row.titular}
              </h2>
              {/* Linha 2: Metadados limpos */}
              <div className="mt-1 flex flex-wrap items-center gap-x-2 gap-y-1 text-xs text-[#6E5A50]">
                <span className="font-mono font-bold text-[#2D1B14]">
                  Selo {row.selo}
                </span>
                <span aria-hidden="true">·</span>
                <span className="font-mono">Laudo {row.laudo}</span>
                <span aria-hidden="true">·</span>
                <span className="font-mono">CPF {row.cpfMascarado}</span>
                <span aria-hidden="true">·</span>
                <span className={`font-semibold ${statusTone}`}>
                  {row.statusLabel}
                </span>
              </div>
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

          {/* Linha 3: Resumo financeiro fixo no cabeçalho */}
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

          {row.planilhaDesatualizada && (
            <div className="mt-3 rounded-lg border border-[#EAB6AE] bg-[#FDF1EF] px-3 py-2 text-xs text-[#7F1D1D]">
              <p className="font-bold">
                {PLANILHA_DESATUALIZADA_TAG}
                {row.diferencaPercentual !== null && (
                  <span className="ml-1.5 font-mono font-semibold text-[#991B1B]">
                    · {row.diferencaPercentual.toFixed(1).replace('.', ',')}% de diferença
                  </span>
                )}
              </p>
              <p className="mt-0.5 text-[11px] leading-snug text-[#8C2D23]">
                {PLANILHA_DESATUALIZADA_MSG}
              </p>
            </div>
          )}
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

          {/* (c) Etapa 2 Ativa: Croqui, Áreas, WC, Fiação e Pós-Obra */}
          <section className="space-y-4 border-t border-[#E8DFD3] pt-5">
            <h3 className="flex items-center gap-2 font-display text-sm font-bold text-[#2D1B14]">
              <Ruler className="h-4 w-4 text-[#D94826]" />
              <span>c. Etapa 2 — Croqui, Áreas, WC, Instalações Elétricas e Pago Pós-Obra</span>
            </h3>

            {/* 1. Conferência de Cômodos e Áreas (Piso e Parede) */}
            <div className="overflow-hidden rounded-xl border border-[#E8DFD3] bg-white">
              <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[#EFE7DC] bg-[#FBF6EE] px-4 py-2.5">
                <span className="text-xs font-semibold text-[#2D1B14]">
                  Conferência de Cômodos e Áreas (Piso e Parede)
                </span>
                <span className="text-[11px] text-[#7D6859]">
                  {etapa2.origemAreas === 'CROQUI_OCR'
                    ? 'Extraído do OCR do croqui'
                    : etapa2.origemAreas === 'AMBIENTES_PDF'
                      ? 'Extraído das páginas intermediárias do PDF'
                      : etapa2.origemAreas === 'ESTIMATIVA_PADRAO'
                        ? 'Sem cota explícita no texto do PDF (template base)'
                        : 'Sem dados de croqui carregados'}
                </span>
              </div>

              {etapa2.dimensoesDetectadas.length > 0 && (
                <div className="border-b border-[#EFE7DC] bg-[#FCF9F4] px-4 py-2 text-[11px] text-[#5E4B42]">
                  <strong className="text-[#2D1B14]">Cotas detectadas no texto:</strong>{' '}
                  {etapa2.dimensoesDetectadas.join(' · ')}
                </div>
              )}

              <div className="table-scroll">
                <table className="w-full min-w-[600px] text-xs tabular-nums">
                  <thead className="border-b border-[#EFE7DC] text-left font-semibold text-[#5E4B42]">
                    <tr>
                      <th className="px-4 py-2">Serviço / Frente</th>
                      <th className="px-3 py-2 text-right whitespace-nowrap">Área/Cota no Croqui</th>
                      <th className="px-3 py-2 text-right whitespace-nowrap">Orçado no Laudo</th>
                      <th className="px-3 py-2 text-right whitespace-nowrap">Diferença</th>
                      <th className="px-4 py-2">Observação</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-[#EFE7DC]">
                    {etapa2.areasComparativo.map((a) => (
                      <tr key={a.id} className={a.status === 'DIVERGENTE' ? 'bg-[#FDF4F3]' : 'hover:bg-[#FCF9F4]'}>
                        <td className="px-4 py-2 font-semibold text-[#2D1B14] whitespace-nowrap">
                          {a.label}
                        </td>
                        <td className="px-3 py-2 text-right font-mono text-[#5E4B42] whitespace-nowrap">
                          {a.croquiQtd !== null
                            ? `${a.croquiQtd.toFixed(2).replace('.', ',')} ${a.unidade}`
                            : '—'}
                        </td>
                        <td className="px-3 py-2 text-right font-mono text-[#2D1B14] whitespace-nowrap">
                          {a.orcadoQtd > 0
                            ? `${a.orcadoQtd.toFixed(2).replace('.', ',')} ${a.unidade}`
                            : '—'}
                        </td>
                        <td
                          className={`px-3 py-2 text-right font-mono font-semibold whitespace-nowrap ${
                            a.status === 'DIVERGENTE'
                              ? 'text-[#991B1B]'
                              : a.status === 'OK'
                                ? 'text-[#1F5A37]'
                                : 'text-[#857065]'
                          }`}
                        >
                          {a.diferenca !== null
                            ? `${a.diferenca > 0 ? '+' : ''}${a.diferenca.toFixed(2).replace('.', ',')} ${a.unidade}`
                            : '—'}
                        </td>
                        <td className="px-4 py-2 text-[#5E4B42]">{a.detalhe}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>

              {etapa2.comodos.length > 0 && etapa2.temCroquiExplicito && (
                <div className="border-t border-[#EFE7DC] bg-[#FCF9F4] px-4 py-2.5 text-[11px] text-[#5E4B42]">
                  <strong className="text-[#2D1B14]">Cômodos identificados ({etapa2.comodos.length}):</strong>{' '}
                  {etapa2.comodos
                    .map((c) => `${c.nome}${c.areaM2 > 0 ? ` (${c.areaM2.toFixed(2).replace('.', ',')} m²)` : ''}`)
                    .join(' · ')}
                </div>
              )}
            </div>

            {/* 2. Auditoria Específica do WC (Banheiro) */}
            <div className="overflow-hidden rounded-xl border border-[#E8DFD3] bg-white">
              <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[#EFE7DC] bg-[#FBF6EE] px-4 py-2.5">
                <span className="flex items-center gap-1.5 text-xs font-semibold text-[#2D1B14]">
                  <Droplets className="h-3.5 w-3.5 text-[#D94826]" />
                  <span>Auditoria Específica do WC (Banheiro)</span>
                </span>
                <span
                  className={`font-mono text-xs font-bold ${
                    etapa2.wc.riscoEstouro
                      ? 'text-[#991B1B]'
                      : etapa2.wc.economiaPotencial
                        ? 'text-[#8A500B]'
                        : 'text-[#1F5A37]'
                  }`}
                >
                  WC Contemplado: {etapa2.wc.vereditoLabel}
                </span>
              </div>

              <div className="space-y-3 p-4">
                <p
                  className={`text-xs leading-relaxed ${
                    etapa2.wc.riscoEstouro
                      ? 'font-semibold text-[#991B1B]'
                      : etapa2.wc.economiaPotencial
                        ? 'font-semibold text-[#8A500B]'
                        : 'text-[#4A3B33]'
                  }`}
                >
                  {etapa2.wc.justificativa}
                </p>

                {etapa2.wc.trechoLiteral && (
                  <p className="rounded-lg border border-[#EFE7DC] bg-[#FCF9F4] px-3 py-2 text-[11px] text-[#5E4B42]">
                    <strong className="text-[#2D1B14]">Trecho encontrado:</strong> “{etapa2.wc.trechoLiteral}”
                  </p>
                )}

                <div className="grid grid-cols-2 gap-2.5 sm:grid-cols-4 tabular-nums">
                  {etapa2.wc.componentes.map((comp) => (
                    <div
                      key={comp.id}
                      className={`rounded-lg border px-3 py-2 ${
                        comp.presente
                          ? 'border-[#C8E3D2] bg-[#F3FAF6]'
                          : 'border-[#EFE7DC] bg-[#FCF9F4]'
                      }`}
                    >
                      <p className="text-[11px] font-semibold text-[#2D1B14]">{comp.label}</p>
                      <p
                        className={`mt-0.5 text-[11px] font-semibold ${
                          comp.presente ? 'text-[#1F5A37]' : 'text-[#857065]'
                        }`}
                      >
                        {comp.presente ? `Presente (${comp.itensCount})` : 'Ausente'}
                      </p>
                      <p className="mt-0.5 font-mono text-[11px] text-[#5E4B42]">
                        {comp.valorTotal > 0 ? formatCurrencyBRL(comp.valorTotal) : '—'}
                      </p>
                    </div>
                  ))}
                </div>
              </div>
            </div>

            {/* 3. Auditoria de Instalações Elétricas (Fiação e Pontos) */}
            <div className="overflow-hidden rounded-xl border border-[#E8DFD3] bg-white">
              <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[#EFE7DC] bg-[#FBF6EE] px-4 py-2.5">
                <span className="flex items-center gap-1.5 text-xs font-semibold text-[#2D1B14]">
                  <Zap className="h-3.5 w-3.5 text-[#D94826]" />
                  <span>Auditoria de Instalações Elétricas (Fiação e Pontos)</span>
                </span>
                <span
                  className={`font-mono text-xs font-bold ${
                    etapa2.eletrica.veredito === 'COMPATIVEL' ||
                    etapa2.eletrica.veredito === 'RECUSADO_PELO_MORADOR'
                      ? 'text-[#1F5A37]'
                      : etapa2.eletrica.veredito === 'ECONOMIA_POTENCIAL'
                        ? 'text-[#8A500B]'
                        : 'text-[#991B1B]'
                  }`}
                >
                  {etapa2.eletrica.vereditoLabel}
                </span>
              </div>

              <div className="space-y-3 p-4">
                <p className="text-xs leading-relaxed text-[#4A3B33]">
                  {etapa2.eletrica.resumo}
                </p>

                {etapa2.eletrica.trechoLiteral && (
                  <p className="rounded-lg border border-[#EFE7DC] bg-[#FCF9F4] px-3 py-2 text-[11px] text-[#5E4B42]">
                    <strong className="text-[#2D1B14]">Trecho encontrado:</strong> “{etapa2.eletrica.trechoLiteral}”
                  </p>
                )}

                <div className="table-scroll">
                  <table className="w-full min-w-[540px] text-xs tabular-nums">
                    <thead className="border-b border-[#EFE7DC] text-left font-semibold text-[#5E4B42]">
                      <tr>
                        <th className="py-1.5 pr-3">Item Elétrico</th>
                        <th className="px-2 py-1.5 whitespace-nowrap">Cód. Ref.</th>
                        <th className="px-2 py-1.5 text-right whitespace-nowrap">PDF</th>
                        <th className="px-2 py-1.5 text-right whitespace-nowrap">Excel</th>
                        <th className="px-2 py-1.5 text-right whitespace-nowrap">Valor</th>
                        <th className="py-1.5 pl-3 text-right whitespace-nowrap">Status</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-[#EFE7DC]">
                      {etapa2.eletrica.itens.map((el) => (
                        <tr key={el.id}>
                          <td className="py-1.5 pr-3 font-medium text-[#2D1B14]">{el.label}</td>
                          <td className="px-2 py-1.5 font-mono text-[#7D6859]">{el.codigoRef}</td>
                          <td className="px-2 py-1.5 text-right font-mono text-[#2D1B14]">
                            {el.qtdPdf > 0 ? `${el.qtdPdf.toFixed(el.unidade === 'm' ? 2 : 0).replace('.', ',')} ${el.unidade}` : '—'}
                          </td>
                          <td className="px-2 py-1.5 text-right font-mono text-[#2D1B14]">
                            {el.qtdExcel > 0 ? `${el.qtdExcel.toFixed(el.unidade === 'm' ? 2 : 0).replace('.', ',')} ${el.unidade}` : '—'}
                          </td>
                          <td className="px-2 py-1.5 text-right font-mono text-[#5E4B42]">
                            {el.valorTotal > 0 ? formatCurrencyBRL(el.valorTotal) : '—'}
                          </td>
                          <td
                            className={`py-1.5 pl-3 text-right font-semibold whitespace-nowrap ${
                              el.presente ? 'text-[#1F5A37]' : 'text-[#857065]'
                            }`}
                          >
                            {el.presente ? 'OK' : 'Ausente'}
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </div>
            </div>

            {/* 4. Planejado (Excel) × Auditado (PDF + Croqui) × Pago Pós-Obra */}
            <div className="space-y-3 rounded-xl border border-[#E8DFD3] bg-white p-4">
              <div className="flex items-center gap-2 text-xs font-semibold text-[#2D1B14]">
                <Wallet className="h-3.5 w-3.5 text-[#D94826]" />
                <span>Planejado (Excel) × Auditado (PDF + Croqui) × Pago Real Pós-Obra</span>
              </div>

              <div className="grid gap-3 sm:grid-cols-3 tabular-nums">
                <div className="rounded-lg border border-[#EFE7DC] bg-[#FCF9F4] px-3 py-2.5">
                  <p className="text-[11px] font-medium text-[#7D6859]">Planejado (Excel)</p>
                  <p className="mt-0.5 font-mono text-base font-bold text-[#2D1B14]">
                    {row.valorExcel !== null ? formatCurrencyBRL(row.valorExcel) : '—'}
                  </p>
                </div>
                <div className="rounded-lg border border-[#EFE7DC] bg-[#FCF9F4] px-3 py-2.5">
                  <p className="text-[11px] font-medium text-[#7D6859]">Auditado (PDF + Croqui)</p>
                  <p className="mt-0.5 font-mono text-base font-bold text-[#2D1B14]">
                    {row.valorPdf !== null ? formatCurrencyBRL(row.valorPdf) : '—'}
                  </p>
                </div>
                <div className="rounded-lg border border-[#EFE7DC] bg-[#FCF9F4] px-3 py-2.5">
                  <p className="text-[11px] font-medium text-[#7D6859]">Pago Real Pós-Obra</p>
                  <p className="mt-0.5 font-mono text-base font-bold text-[#1F5A37]">
                    {typeof row.valorPagoFase2 === 'number' && row.valorPagoFase2 > 0
                      ? formatCurrencyBRL(row.valorPagoFase2)
                      : 'Não lançado'}
                  </p>
                  {typeof row.valorPagoFase2 === 'number' &&
                    row.valorPagoFase2 > 0 &&
                    row.valorExcel !== null && (
                      <p
                        className={`mt-0.5 font-mono text-[11px] font-semibold ${
                          row.valorPagoFase2 - row.valorExcel > PRE_EXEC_TOLERANCIA
                            ? 'text-[#991B1B]'
                            : 'text-[#1F5A37]'
                        }`}
                      >
                        {row.valorPagoFase2 - row.valorExcel > 0 ? '+' : ''}
                        {formatCurrencyBRL(row.valorPagoFase2 - row.valorExcel)} vs Excel
                      </p>
                    )}
                </div>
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
                    className="h-9 w-full max-w-xs rounded-lg border border-[#D8CBB9] bg-[#FCF9F4] px-3 font-mono text-xs text-[#2D1B14] focus:border-[#D94826] focus:bg-white focus:outline-none disabled:opacity-50"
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

import React, { useMemo } from 'react';
import {
  ArrowRight,
  Download,
  Upload,
} from 'lucide-react';
import type { AppDatabase } from '../types';
import { formatCurrencyBRL } from '../lib/db';
import { gerarCruzamentoCompleto } from '../lib/reconciliationEngine';
import {
  buildAuditedDataset,
  exportarResumoAuditoriaLgpd,
  type AuditStatus,
} from '../lib/auditRules';

interface PainelFinanceiroViewProps {
  db: AppDatabase;
  onOpenAuditoria: (statusFilter?: AuditStatus | 'TODOS') => void;
  onOpenImportar: () => void;
  onToast: (msg: string, tone?: 'ok' | 'err' | 'info') => void;
}

const STATUS_BADGE: Record<AuditStatus, string> = {
  CONFORME: 'border-[#BCE2C8] bg-[#EDF7F0] text-[#1F5A37]',
  DIVERGENTE: 'border-[#F3C6C2] bg-[#FDECEA] text-[#B42318]',
  AUSENTE_NO_EXCEL: 'border-[#F0D5A8] bg-[#FEF6E7] text-[#9A5B0C]',
  AUSENTE_NO_PDF: 'border-[#E0D3C3] bg-[#F7F1E8] text-[#5E4B42]',
};

const WC_BADGE: Record<string, string> = {
  SIM: 'border-[#BCE2C8] bg-[#EDF7F0] text-[#1F5A37]',
  NÃO: 'border-[#E0D3C3] bg-[#F7F1E8] text-[#5E4B42]',
  PARCIAL: 'border-[#F0D5A8] bg-[#FEF6E7] text-[#9A5B0C]',
  INDETERMINADO: 'border-[#D8CBB9] bg-white text-[#5E4B42]',
};

export const PainelFinanceiroView: React.FC<PainelFinanceiroViewProps> = ({
  db,
  onOpenAuditoria,
  onOpenImportar,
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

  const handleExport = () => {
    if (audited.length === 0) {
      onToast('Importe arquivos PDF ou Excel antes de exportar o resumo.', 'info');
      return;
    }
    exportarResumoAuditoriaLgpd(audited, summary);
    onToast('Resumo financeiro exportado com CPFs mascarados (LGPD).', 'ok');
  };

  const diffTone =
    summary.diferencaPdfExcel === 0 ? 'text-[#1F5A37]' : 'text-[#B42318]';

  return (
    <section className="space-y-6">
      {/* Cabeçalho limpo */}
      <div className="flex flex-col gap-3 sm:flex-row sm:items-end sm:justify-between">
        <div>
          <p className="text-xs font-medium text-[#857065]">
            Auditoria Financeira PDF × Excel · {summary.totalCpfs} CPF(s) único(s)
          </p>
          <h1 className="mt-0.5 text-2xl font-extrabold tracking-tight text-[#2D1B14]">
            Painel Financeiro
          </h1>
        </div>
        <div className="flex flex-wrap gap-2">
          <button
            type="button"
            onClick={onOpenImportar}
            className="inline-flex min-h-[38px] items-center gap-1.5 rounded-xl bg-[#D94826] px-4 text-xs font-bold text-white hover:bg-[#BE3C1E] whitespace-nowrap"
          >
            <Upload className="h-3.5 w-3.5" />
            <span>Importar Arquivos</span>
          </button>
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
            onClick={() => onOpenAuditoria('TODOS')}
            className="inline-flex min-h-[38px] items-center gap-1.5 rounded-xl border border-[#D8CBB9] bg-white px-3.5 text-xs font-bold text-[#2D1B14] hover:bg-[#F5ECE2] whitespace-nowrap"
          >
            <span>Abrir Auditoria</span>
            <ArrowRight className="h-3.5 w-3.5" />
          </button>
        </div>
      </div>

      {/* 6 Cards financeiros grandes (sem duplicação) */}
      <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
        <div
          title="Soma dos itens extraídos diretamente das tabelas dos laudos PDF"
          className="rounded-2xl border border-[#E8DFD3] bg-white p-5"
        >
          <p className="text-xs font-semibold text-[#857065]">
            Total PDF (extraído)
          </p>
          <p className="mt-2 font-mono text-2xl font-extrabold text-[#2D1B14] tabular-nums">
            {formatCurrencyBRL(summary.totalPdfItens)}
          </p>
          <p className="mt-1.5 text-[11px] text-[#857065]">
            Soma de todos os itens lidos nos PDFs
          </p>
        </div>

        <div
          title="Soma dos valores financeiros das planilhas Excel"
          className="rounded-2xl border border-[#E8DFD3] bg-white p-5"
        >
          <p className="text-xs font-semibold text-[#857065]">Total Excel</p>
          <p className="mt-2 font-mono text-2xl font-extrabold text-[#2D1B14] tabular-nums">
            {formatCurrencyBRL(summary.totalExcel)}
          </p>
          <p className="mt-1.5 text-[11px] text-[#857065]">
            Soma oficial das planilhas importadas
          </p>
        </div>

        <div
          title="Soma dos totais declarados no rodapé/cabeçalho dos PDFs"
          className="rounded-2xl border border-[#E8DFD3] bg-white p-5"
        >
          <p className="text-xs font-semibold text-[#857065]">
            Total Declarado (PDF)
          </p>
          <p className="mt-2 font-mono text-2xl font-extrabold text-[#2D1B14] tabular-nums">
            {formatCurrencyBRL(summary.totalDeclaradoPdf)}
          </p>
          <p className="mt-1.5 font-mono text-[11px] text-[#857065] tabular-nums">
            Extraído − Decl.: {summary.diferencaPdfExtraidoDeclarado > 0 ? '+' : ''}
            {formatCurrencyBRL(summary.diferencaPdfExtraidoDeclarado)}
          </p>
        </div>

        <div
          title="Diferença exata entre o Total PDF extraído e o Total Excel nos CPFs pareados"
          className="rounded-2xl border border-[#E8DFD3] bg-white p-5"
        >
          <p className="text-xs font-semibold text-[#857065]">
            Diferença PDF − Excel
          </p>
          <p className={`mt-2 font-mono text-2xl font-extrabold tabular-nums ${diffTone}`}>
            {summary.diferencaPdfExcel > 0 ? '+' : ''}
            {formatCurrencyBRL(summary.diferencaPdfExcel)}
          </p>
          <p className="mt-1.5 text-[11px] text-[#857065]">
            Considerando CPFs com PDF e Excel
          </p>
        </div>

        <div
          title="Soma dos desvios positivos, negativos e saldo líquido das divergências"
          className="rounded-2xl border border-[#E8DFD3] bg-white p-5"
        >
          <p className="text-xs font-semibold text-[#857065]">
            Impacto divergências (líquido)
          </p>
          <p
            className={`mt-2 font-mono text-2xl font-extrabold tabular-nums ${
              summary.impactoDivLiquido === 0 ? 'text-[#1F5A37]' : 'text-[#B42318]'
            }`}
          >
            {summary.impactoDivLiquido > 0 ? '+' : ''}
            {formatCurrencyBRL(summary.impactoDivLiquido)}
          </p>
          <p className="mt-1.5 font-mono text-[11px] text-[#5E4B42] tabular-nums">
            <span className="text-[#B42318]">
              +{formatCurrencyBRL(summary.impactoDivPositivo)}
            </span>{' '}
            ·{' '}
            <span className="text-[#1F5A37]">
              {formatCurrencyBRL(summary.impactoDivNegativo)}
            </span>
          </p>
        </div>

        <div
          title="Percentual de CPFs com PDF e Excel idênticos ao centavo"
          className="rounded-2xl border border-[#E8DFD3] bg-white p-5"
        >
          <p className="text-xs font-semibold text-[#857065]">% CONFORME</p>
          <p
            className={`mt-2 font-mono text-2xl font-extrabold tabular-nums ${
              summary.pctConforme >= 95
                ? 'text-[#1F5A37]'
                : summary.pctConforme >= 70
                  ? 'text-[#9A5B0C]'
                  : 'text-[#2D1B14]'
            }`}
          >
            {summary.pctConforme.toFixed(1)}%
          </p>
          <p className="mt-1.5 text-[11px] text-[#857065]">
            {summary.orfaosExcel + summary.orfaosPdf} órfão(s) aguardando par
          </p>
        </div>
      </div>

      {/* Tabela principal por Status */}
      <section className="overflow-hidden rounded-2xl border border-[#E8DFD3] bg-white">
        <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[#EFE7DC] px-5 py-3.5">
          <h2 className="text-sm font-bold text-[#2D1B14]">
            Resumo por Status (clique para abrir na Auditoria)
          </h2>
          <span className="text-xs text-[#857065]">
            Valores em R$ · chave única: CPF
          </span>
        </div>
        <div className="overflow-x-auto">
          <table className="w-full min-w-[680px] text-sm tabular-nums">
            <thead className="bg-[#F5ECE2] text-left text-xs font-bold text-[#231611]">
              <tr>
                <th className="px-5 py-3">Status</th>
                <th className="px-4 py-3 text-right">Qtd CPFs</th>
                <th className="px-4 py-3 text-right">Total PDF (R$)</th>
                <th className="px-4 py-3 text-right">Total Excel (R$)</th>
                <th className="px-5 py-3 text-right">Diferença PDF − Excel (R$)</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[#EFE7DC]">
              {summary.porStatus.map((s) => (
                <tr
                  key={s.status}
                  onClick={() => onOpenAuditoria(s.status)}
                  className="cursor-pointer transition-colors hover:bg-[#FCF9F4]"
                >
                  <td className="px-5 py-3.5">
                    <span
                      className={`inline-flex items-center rounded-md border px-2.5 py-0.5 font-mono text-[11px] font-bold ${STATUS_BADGE[s.status]}`}
                    >
                      {s.label}
                    </span>
                  </td>
                  <td className="px-4 py-3.5 text-right font-mono font-bold text-[#2D1B14]">
                    {s.qtd}
                  </td>
                  <td className="px-4 py-3.5 text-right font-mono text-[#5E4B42]">
                    {formatCurrencyBRL(s.totalPdf)}
                  </td>
                  <td className="px-4 py-3.5 text-right font-mono text-[#5E4B42]">
                    {formatCurrencyBRL(s.totalExcel)}
                  </td>
                  <td
                    className={`px-5 py-3.5 text-right font-mono font-bold ${
                      s.status === 'DIVERGENTE' && s.diferenca !== 0
                        ? 'text-[#B42318]'
                        : 'text-[#2D1B14]'
                    }`}
                  >
                    {s.diferenca > 0 ? '+' : ''}
                    {formatCurrencyBRL(s.diferenca)}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </section>

      {/* Resumo de Divergências por Tipo + Decisão WC */}
      <div className="grid gap-4 lg:grid-cols-2">
        <section className="overflow-hidden rounded-2xl border border-[#E8DFD3] bg-white">
          <div className="border-b border-[#EFE7DC] px-5 py-3.5">
            <h2 className="text-sm font-bold text-[#2D1B14]">
              Divergências por tipo (impacto R$)
            </h2>
          </div>
          <div className="overflow-x-auto">
            <table className="w-full min-w-[460px] text-xs tabular-nums">
              <thead className="bg-[#F5ECE2] text-left font-bold text-[#231611]">
                <tr>
                  <th className="px-4 py-2.5">Tipo</th>
                  <th className="px-3 py-2.5 text-right">Qtd</th>
                  <th className="px-3 py-2.5 text-right">Impacto +</th>
                  <th className="px-3 py-2.5 text-right">Impacto −</th>
                  <th className="px-4 py-2.5 text-right">Líquido</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#EFE7DC]">
                {summary.divergenciasPorTipo.map((d) => (
                  <tr key={d.tipo}>
                    <td className="px-4 py-2.5 font-medium text-[#2D1B14]">
                      {d.label}
                    </td>
                    <td className="px-3 py-2.5 text-right font-mono font-bold">
                      {d.qtd}
                    </td>
                    <td className="px-3 py-2.5 text-right font-mono text-[#B42318]">
                      +{formatCurrencyBRL(d.impactoPositivo)}
                    </td>
                    <td className="px-3 py-2.5 text-right font-mono text-[#1F5A37]">
                      {formatCurrencyBRL(d.impactoNegativo)}
                    </td>
                    <td className="px-4 py-2.5 text-right font-mono font-bold text-[#2D1B14]">
                      {d.impactoLiquido > 0 ? '+' : ''}
                      {formatCurrencyBRL(d.impactoLiquido)}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </section>

        <section className="overflow-hidden rounded-2xl border border-[#E8DFD3] bg-white">
          <div className="border-b border-[#EFE7DC] px-5 py-3.5">
            <h2 className="text-sm font-bold text-[#2D1B14]">
              Decisão WC (contagem e impacto R$)
            </h2>
          </div>
          <div className="overflow-x-auto">
            <table className="w-full min-w-[400px] text-xs tabular-nums">
              <thead className="bg-[#F5ECE2] text-left font-bold text-[#231611]">
                <tr>
                  <th className="px-4 py-2.5">Decisão</th>
                  <th className="px-3 py-2.5 text-right">Qtd CPFs</th>
                  <th className="px-3 py-2.5 text-right">Conflitos</th>
                  <th className="px-4 py-2.5 text-right">Impacto (R$)</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#EFE7DC]">
                {summary.wcResumo.map((w) => (
                  <tr key={w.decisao}>
                    <td className="px-4 py-2.5">
                      <span
                        className={`inline-flex items-center rounded-md border px-2 py-0.5 font-mono text-[11px] font-bold ${WC_BADGE[w.decisao] || ''}`}
                      >
                        {w.decisao}
                      </span>
                    </td>
                    <td className="px-3 py-2.5 text-right font-mono font-bold">
                      {w.qtd}
                    </td>
                    <td
                      className={`px-3 py-2.5 text-right font-mono ${
                        w.conflitos > 0 ? 'font-bold text-[#B42318]' : 'text-[#857065]'
                      }`}
                    >
                      {w.conflitos}
                    </td>
                    <td className="px-4 py-2.5 text-right font-mono font-bold text-[#2D1B14]">
                      {formatCurrencyBRL(w.impactoReais)}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </section>
      </div>
    </section>
  );
};

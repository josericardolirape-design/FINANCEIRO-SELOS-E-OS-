import React, { useMemo } from 'react';
import { Download } from 'lucide-react';
import type { AppDatabase, OsServiceCategory } from '../types';
import { formatCurrencyBRL } from '../lib/db';
import { exportarSelosExcel } from '../lib/selosEngine';
import { exportarResumoGeralMorarBem } from '../lib/morarBemEngine';
import { gerarCruzamentoCompleto } from '../lib/reconciliationEngine';
import { buildAuditedDataset, exportarResumoAuditoriaLgpd } from '../lib/auditRules';
import { OS_SERVICE_META } from '../lib/osAuditEngine';
import {
  analisarCalibracaoHistorica,
  exportarRelatorioFiosExcel,
  exportarRelatorioFiosPdf,
} from '../lib/wireEngine';
import { ScrollableTable } from './ScrollableTable';
import { formatarSeloUhCodigo } from '../lib/morarBemEngine';

interface ReportsViewProps {
  db: AppDatabase;
  onToast: (msg: string, tone?: 'ok' | 'err' | 'info') => void;
}

const ORDERED_CATEGORIES = (
  Object.keys(OS_SERVICE_META) as OsServiceCategory[]
).sort((a, b) => OS_SERVICE_META[a].order - OS_SERVICE_META[b].order);

export const ReportsView: React.FC<ReportsViewProps> = ({ db, onToast }) => {
  const byMunicipio = useMemo(() => {
    const map = new Map<
      string,
      {
        municipio: string;
        registros: number;
        orcado: number;
        medido: number;
        saldo: number;
        concluidas: number;
        andamento: number;
        aIniciar: number;
      }
    >();
    db.selosRecords.forEach((r) => {
      const key = r.municipio.toUpperCase() || 'RECIFE';
      const cur = map.get(key) || {
        municipio: key,
        registros: 0,
        orcado: 0,
        medido: 0,
        saldo: 0,
        concluidas: 0,
        andamento: 0,
        aIniciar: 0,
      };
      cur.registros += 1;
      cur.orcado += r.valorOrcado;
      cur.medido += r.valorMedido;
      cur.saldo = cur.orcado - cur.medido;
      if (r.statusCategory === 'concluida') cur.concluidas += 1;
      else if (r.statusCategory === 'em_andamento') cur.andamento += 1;
      else if (r.statusCategory === 'a_iniciar') cur.aIniciar += 1;
      map.set(key, cur);
    });
    return Array.from(map.values()).sort((a, b) => b.orcado - a.orcado);
  }, [db.selosRecords]);

  const municipioTotais = useMemo(
    () =>
      byMunicipio.reduce(
        (acc, m) => ({
          registros: acc.registros + m.registros,
          orcado: acc.orcado + m.orcado,
          medido: acc.medido + m.medido,
          saldo: acc.saldo + m.saldo,
          concluidas: acc.concluidas + m.concluidas,
          andamento: acc.andamento + m.andamento,
          aIniciar: acc.aIniciar + m.aIniciar,
        }),
        {
          registros: 0,
          orcado: 0,
          medido: 0,
          saldo: 0,
          concluidas: 0,
          andamento: 0,
          aIniciar: 0,
        }
      ),
    [byMunicipio]
  );

  const { rows: auditRows } = useMemo(
    () => gerarCruzamentoCompleto(db, db.tetoPrograma || 16200),
    [db]
  );

  const compiledRows = useMemo(
    () => auditRows.filter((r) => r.audit.categorias.length > 0),
    [auditRows]
  );

  const activityTotals = useMemo(() => {
    const totals = new Map<OsServiceCategory, number>();
    ORDERED_CATEGORIES.forEach((k) => totals.set(k, 0));
    let grand = 0;
    compiledRows.forEach((r) => {
      r.audit.categorias.forEach((c) => {
        totals.set(c.category, (totals.get(c.category) || 0) + c.totalValor);
        grand += c.totalValor;
      });
    });
    return { totals, grand };
  }, [compiledRows]);

  const pendenciasPorSelo = useMemo(() => {
    const map = new Map<string, {
      selo: string; cpfs: number; conforme: number; divergente: number; soPdf: number; soExcel: number;
      valorPdf: number; valorExcel: number; diferenca: number; valorPago: number; saldo: number; acimaTeto: number; pendencias: number;
    }>();
    for (const r of auditRows) {
      const selo = (r.selo || 'SEM_SELO').toString().trim().toUpperCase() || 'SEM_SELO';
      const cur = map.get(selo) || { selo, cpfs: 0, conforme: 0, divergente: 0, soPdf: 0, soExcel: 0, valorPdf: 0, valorExcel: 0, diferenca: 0, valorPago: 0, saldo: 0, acimaTeto: 0, pendencias: 0 };
      cur.cpfs += 1;
      if (r.status === 'bateu') cur.conforme += 1;
      else if (r.status === 'divergencia') cur.divergente += 1;
      else if (r.status === 'so_pdf') cur.soPdf += 1;
      else if (r.status === 'so_excel') cur.soExcel += 1;
      cur.valorPdf += Number(r.valorPdfOriginal || 0);
      cur.valorExcel += Number(r.valorExcelOrcado || 0);
      cur.diferenca += Number(r.diferencaPdfExcel || 0);
      cur.valorPago += Number(r.valorPago || 0);
      cur.saldo += Number(r.saldoAPagar || 0);
      if (r.acimaDoTeto) cur.acimaTeto += 1;
      if (r.status !== 'bateu') cur.pendencias += 1;
      if (r.acimaDoTeto) cur.pendencias += 1;
      map.set(selo, cur);
    }
    return Array.from(map.values()).sort((a, b) => b.pendencias - a.pendencias || Math.abs(b.diferenca) - Math.abs(a.diferenca) || a.selo.localeCompare(b.selo));
  }, [auditRows]);

  const pendenciasTotais = useMemo(() => pendenciasPorSelo.reduce((acc, r) => ({
    cpfs: acc.cpfs + r.cpfs, conforme: acc.conforme + r.conforme, divergente: acc.divergente + r.divergente,
    soPdf: acc.soPdf + r.soPdf, soExcel: acc.soExcel + r.soExcel, valorPdf: acc.valorPdf + r.valorPdf,
    valorExcel: acc.valorExcel + r.valorExcel, diferenca: acc.diferenca + r.diferenca, valorPago: acc.valorPago + r.valorPago,
    saldo: acc.saldo + r.saldo, acimaTeto: acc.acimaTeto + r.acimaTeto, pendencias: acc.pendencias + r.pendencias,
  }), { cpfs: 0, conforme: 0, divergente: 0, soPdf: 0, soExcel: 0, valorPdf: 0, valorExcel: 0, diferenca: 0, valorPago: 0, saldo: 0, acimaTeto: 0, pendencias: 0 }), [pendenciasPorSelo]);

  const exportarPendenciasPorSeloCsv = () => {
    const header = ['selo','cpfs','conforme','divergente','so_pdf_ausente_excel','so_excel_ausente_pdf','acima_teto','valor_pdf_original_r$','valor_excel_orcado_r$','diferenca_pdf_excel_r$','valor_pago_r$','saldo_a_pagar_r$','pendencias_score'];
    const lines = [header.join(';')];
    for (const r of pendenciasPorSelo) {
      lines.push([r.selo,r.cpfs,r.conforme,r.divergente,r.soPdf,r.soExcel,r.acimaTeto,r.valorPdf.toFixed(2),r.valorExcel.toFixed(2),r.diferenca.toFixed(2),r.valorPago.toFixed(2),r.saldo.toFixed(2),r.pendencias].join(';'));
    }
    const blob = new Blob(['\uFEFF' + lines.join('\n')], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url; a.download = `pendencias_por_selo_${new Date().toISOString().slice(0,10)}.csv`;
    document.body.appendChild(a); a.click(); a.remove(); URL.revokeObjectURL(url);
  };

  const wireRows = useMemo(() => {
    return db.wireMeasurements.map((m) => {
      const orc = m.orcado15 + m.orcado25 + m.orcado40;
      const teo = m.teorico15 + m.teorico25 + m.teorico40;
      const exec = m.executado15 + m.executado25 + m.executado40;
      const cal =
        Math.max(0, m.teorico15 * db.wireFormula.k15 + db.wireFormula.b15) +
        Math.max(0, m.teorico25 * db.wireFormula.k25 + db.wireFormula.b25) +
        Math.max(0, m.teorico40 * db.wireFormula.k40 + db.wireFormula.b40);
      const desvioOrc = orc > 0 ? ((exec - orc) / orc) * 100 : 0;
      const desvioCal = cal > 0 ? ((exec - cal) / cal) * 100 : 0;
      return { m, orc, teo, cal, exec, desvioOrc, desvioCal };
    });
  }, [db.wireMeasurements, db.wireFormula]);

  const wireStats = useMemo(
    () => analisarCalibracaoHistorica(db.wireMeasurements),
    [db.wireMeasurements]
  );

  const wcRows = useMemo(() => {
    const total = db.wcSurveys.length;
    const defs = [
      { label: 'Ausente', count: 0 },
      { label: 'Existente sem reforma', count: 0 },
      { label: 'Existente com reforma', count: 0 },
      { label: 'Atendido via complemento', count: 0 },
      { label: 'Concluído', count: 0 },
    ];
    db.wcSurveys.forEach((w) => {
      if (w.status === 'ausente') defs[0].count += 1;
      else if (w.status === 'existente_sem_reforma') defs[1].count += 1;
      else if (w.status === 'existente_com_reforma') defs[2].count += 1;
      else if (w.status === 'atendido_complemento') defs[3].count += 1;
      else defs[4].count += 1;
    });
    return defs.map((d) => ({
      ...d,
      pct: total > 0 ? (d.count / total) * 100 : 0,
    }));
  }, [db.wcSurveys]);

  return (
    <div className="space-y-6">
      <div className="flex flex-col gap-3 lg:flex-row lg:items-end lg:justify-between">
        <div>
          <p className="text-xs font-medium text-[#857065]">
            Relatórios em formato de planilha para decisão direta — sem gráficos
          </p>
          <h1 className="mt-1 text-2xl font-extrabold tracking-tight text-[#2D1B14]">
            Relatórios Comparativos
          </h1>
        </div>
        <div className="flex flex-wrap gap-2">
          <button
            type="button"
            onClick={() => {
              if (!db.selosRecords.length) {
                onToast('Sem dados Selos para exportar.', 'info');
                return;
              }
              exportarSelosExcel(db.selosRecords);
              onToast('Selos consolidado exportado.', 'ok');
            }}
            className="inline-flex min-h-[38px] items-center gap-1.5 rounded-xl border border-[#E0D3C3] bg-white px-3 text-xs font-semibold text-[#2D1B14] hover:bg-[#F7F1E8]"
          >
            <Download className="h-3.5 w-3.5" />
            <span>Selos XLSX</span>
          </button>
          <button
            type="button"
            onClick={() => {
              if (!db.morarBemUnits.length) {
                onToast('Sem UHs Morar Bem para exportar.', 'info');
                return;
              }
              exportarResumoGeralMorarBem(db.morarBemUnits, db.sinapiBanco);
              onToast('Resumo Geral Morar Bem exportado.', 'ok');
            }}
            className="inline-flex min-h-[38px] items-center gap-1.5 rounded-xl border border-[#E0D3C3] bg-white px-3 text-xs font-semibold text-[#2D1B14] hover:bg-[#F7F1E8]"
          >
            <Download className="h-3.5 w-3.5" />
            <span>Morar Bem XLSX</span>
          </button>
          <button
            type="button"
            onClick={() => {
              try {
                const cruz = gerarCruzamentoCompleto(db, db.tetoPrograma || 16200) as any;
                const rows = Array.isArray(cruz) ? cruz : cruz?.rows || [];
                if (!rows.length) { onToast('Sem dados para auditoria PDF×Excel.', 'info'); return; }
                const { audited, summary } = buildAuditedDataset(rows);
                exportarResumoAuditoriaLgpd(audited, summary);
                onToast('Resumo Financeiro PDF×Excel (LGPD) exportado.', 'ok');
              } catch (e: any) {
                onToast(e?.message || 'Falha ao exportar auditoria.', 'err');
              }
            }}
            className="inline-flex min-h-[38px] items-center gap-1.5 rounded-xl border border-[#C89B3C] bg-[#FFF9ED] px-3 text-xs font-semibold text-[#6B4F1D] hover:bg-[#FFF2D6]"
          >
            <Download className="h-3.5 w-3.5" />
            <span>Auditoria PDF×Excel (R$)</span>
          </button>
          <button
            type="button"
            onClick={() => {
              exportarRelatorioFiosExcel(db.wireMeasurements, db.wireFormula);
              onToast('Relatório de fios XLSX exportado.', 'ok');
            }}
            className="inline-flex min-h-[38px] items-center gap-1.5 rounded-xl border border-[#BCE2C8] bg-[#EDF7F0] px-3 text-xs font-bold text-[#1F5A37] hover:bg-[#DDF0E3]"
          >
            <Download className="h-3.5 w-3.5" />
            <span>Fios XLSX</span>
          </button>
          <button
            type="button"
            onClick={() => {
              exportarRelatorioFiosPdf(db.wireMeasurements, db.wireFormula);
              onToast('Relatório de fios PDF exportado.', 'ok');
            }}
            className="inline-flex min-h-[38px] items-center gap-1.5 rounded-xl bg-[#2D1B14] px-3 text-xs font-bold text-white hover:bg-[#3F261C]"
          >
            <Download className="h-3.5 w-3.5" />
            <span>Fios PDF</span>
          </button>
        </div>
      </div>

      {(db.morarBemUnits.length === 0 || db.selosRecords.length === 0) && (
        <div className="rounded-xl border border-amber-300 bg-amber-50 px-4 py-3 text-sm text-amber-900">
          <strong>Conciliação automática pendente:</strong> para gerar CONFORME/DIVERGENTE é preciso ter os dois lados carregados (PDF + Excel). 
          PDFs: {db.morarBemUnits.length} | Excel/Selos: {db.selosRecords.length}. Importe o lado que estiver faltando e a conciliação será recalculada automaticamente.
        </div>
      )}

      {/* 0. Resumo Financeiro Geral */}
      <section className="border border-[#E8DFD3] bg-white shadow-[0_10px_30px_rgba(61,43,31,0.08)]">
        <div className="border-b border-[#E8DFD3] px-4 py-3">
          <h2 className="text-sm font-bold text-[#2D1B14]">Resumo Financeiro Geral</h2>
          <p className="mt-1 text-[11px] text-[#857065]">Consolidado financeiro (orçado x medido x saldo) — foco em valores, não só contagem.</p>
        </div>
        <div className="grid grid-cols-2 gap-3 p-4 md:grid-cols-5">
          <div className="border border-[#E8DFD3] bg-[#FBF7F1] p-3"><div className="text-[10px] uppercase tracking-wide text-[#857065]">Orçado total</div><div className="mt-1 font-mono text-lg font-bold text-[#2D1B14]">{formatCurrencyBRL(municipioTotais.orcado)}</div></div>
          <div className="border border-[#E8DFD3] bg-[#FBF7F1] p-3"><div className="text-[10px] uppercase tracking-wide text-[#857065]">Medido total</div><div className="mt-1 font-mono text-lg font-bold text-[#2B7A4B]">{formatCurrencyBRL(municipioTotais.medido)}</div></div>
          <div className="border border-[#E8DFD3] bg-[#FBF7F1] p-3"><div className="text-[10px] uppercase tracking-wide text-[#857065]">Saldo (Orçado−Medido)</div><div className="mt-1 font-mono text-lg font-bold text-[#B85C3C]">{formatCurrencyBRL(municipioTotais.saldo)}</div></div>
          <div className="border border-[#E8DFD3] bg-[#FBF7F1] p-3"><div className="text-[10px] uppercase tracking-wide text-[#857065]">% Medido</div><div className="mt-1 font-mono text-lg font-bold text-[#2D1B14]">{municipioTotais.orcado > 0 ? `${((municipioTotais.medido / municipioTotais.orcado) * 100).toFixed(1)}%` : '0,0%'}</div></div>
          <div className="border border-[#E8DFD3] bg-[#FBF7F1] p-3"><div className="text-[10px] uppercase tracking-wide text-[#857065]">Registros</div><div className="mt-1 font-mono text-lg font-bold text-[#2D1B14]">{municipioTotais.registros}</div></div>
        </div>
      </section>

      {/* 0b. Pendências por Selo (todos os selos enviados) */}
      <section className="border border-[#E8DFD3] bg-white shadow-[0_10px_30px_rgba(61,43,31,0.08)]">
        <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[#E8DFD3] px-4 py-3">
          <div>
            <h2 className="text-sm font-bold text-[#2D1B14]">Pendências por Selo (todos os selos enviados)</h2>
            <p className="mt-1 text-[11px] text-[#857065]">Conciliação por CPF: CONFORME só quando PDF e Excel batem. Pendências = ausentes, divergências ou acima do teto. Base para conferência financeira.</p>
          </div>
          <button type="button" onClick={() => { exportarPendenciasPorSeloCsv(); onToast('Pendências por selo exportadas (CSV).', 'ok'); }} className="inline-flex min-h-[34px] items-center gap-1.5 rounded-lg border border-[#E8DFD3] bg-[#FBF7F1] px-3 text-xs font-semibold text-[#5E4B42] hover:bg-[#F3ECE2]">
            <Download className="h-3.5 w-3.5" /><span>Exportar pendências por selo (CSV)</span>
          </button>
        </div>
        <div className="grid grid-cols-2 gap-3 p-4 md:grid-cols-6">
          <div className="border border-[#E8DFD3] bg-[#FBF7F1] p-3"><div className="text-[10px] uppercase tracking-wide text-[#857065]">Selos</div><div className="mt-1 font-mono text-lg font-bold text-[#2D1B14]">{pendenciasPorSelo.length}</div></div>
          <div className="border border-[#E8DFD3] bg-[#FBF7F1] p-3"><div className="text-[10px] uppercase tracking-wide text-[#857065]">CPFs</div><div className="mt-1 font-mono text-lg font-bold text-[#2D1B14]">{pendenciasTotais.cpfs}</div></div>
          <div className="border border-[#E8DFD3] bg-[#FBF7F1] p-3"><div className="text-[10px] uppercase tracking-wide text-[#857065]">Conforme</div><div className="mt-1 font-mono text-lg font-bold text-[#2B7A4B]">{pendenciasTotais.conforme}</div></div>
          <div className="border border-[#E8DFD3] bg-[#FBF7F1] p-3"><div className="text-[10px] uppercase tracking-wide text-[#857065]">Divergente</div><div className="mt-1 font-mono text-lg font-bold text-[#B85C3C]">{pendenciasTotais.divergente}</div></div>
          <div className="border border-[#E8DFD3] bg-[#FBF7F1] p-3"><div className="text-[10px] uppercase tracking-wide text-[#857065]">Só PDF / Só Excel</div><div className="mt-1 font-mono text-lg font-bold text-[#7A5B1A]">{pendenciasTotais.soPdf} / {pendenciasTotais.soExcel}</div></div>
          <div className="border border-[#E8DFD3] bg-[#FBF7F1] p-3"><div className="text-[10px] uppercase tracking-wide text-[#857065]">Dif. PDF−Excel (R$)</div><div className="mt-1 font-mono text-base font-bold text-[#B85C3C]">{formatCurrencyBRL(pendenciasTotais.diferenca)}</div></div>
        </div>
        {pendenciasPorSelo.length === 0 ? (
          <p className="px-4 py-8 text-center text-xs text-[#857065]">Nenhum dado carregado. Importe PDF + Excel para gerar o relatório por selo.</p>
        ) : (
          <ScrollableTable>
            <table className="w-full min-w-[1100px] border-collapse text-xs">
              <thead>
                <tr className="bg-[#2D1B14] text-left font-semibold text-[#F7F1E8]">
                  <th className="px-3.5 py-2.5">Selo</th>
                  <th className="px-3 py-2.5 text-right">CPFs</th>
                  <th className="px-3 py-2.5 text-right">Conforme</th>
                  <th className="px-3 py-2.5 text-right">Divergente</th>
                  <th className="px-3 py-2.5 text-right">Só PDF</th>
                  <th className="px-3 py-2.5 text-right">Só Excel</th>
                  <th className="px-3 py-2.5 text-right">Acima teto</th>
                  <th className="px-3 py-2.5 text-right">PDF (R$)</th>
                  <th className="px-3 py-2.5 text-right">Excel (R$)</th>
                  <th className="px-3 py-2.5 text-right">Dif. PDF−Excel (R$)</th>
                  <th className="px-3 py-2.5 text-right">Saldo a pagar (R$)</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#EFE7DC]">
                {pendenciasPorSelo.map((r, idx) => (
                  <tr key={r.selo} className={idx % 2 === 1 ? 'bg-[#FCF9F4]' : 'bg-white'}>
                    <td className="px-3.5 py-2 font-bold text-[#2D1B14]">{r.selo}</td>
                    <td className="px-3 py-2 text-right font-mono tabular-nums text-[#5E4B42]">{r.cpfs}</td>
                    <td className="px-3 py-2 text-right font-mono tabular-nums text-[#2B7A4B]">{r.conforme}</td>
                    <td className={`px-3 py-2 text-right font-mono tabular-nums ${r.divergente ? 'text-[#B85C3C] font-bold' : 'text-[#5E4B42]'}`}>{r.divergente}</td>
                    <td className={`px-3 py-2 text-right font-mono tabular-nums ${r.soPdf ? 'text-[#B85C3C] font-bold' : 'text-[#5E4B42]'}`}>{r.soPdf}</td>
                    <td className={`px-3 py-2 text-right font-mono tabular-nums ${r.soExcel ? 'text-[#B85C3C] font-bold' : 'text-[#5E4B42]'}`}>{r.soExcel}</td>
                    <td className={`px-3 py-2 text-right font-mono tabular-nums ${r.acimaTeto ? 'text-[#B91C1C] font-bold' : 'text-[#5E4B42]'}`}>{r.acimaTeto}</td>
                    <td className="px-3 py-2 text-right font-mono tabular-nums text-[#231611]">{formatCurrencyBRL(r.valorPdf)}</td>
                    <td className="px-3 py-2 text-right font-mono tabular-nums text-[#231611]">{formatCurrencyBRL(r.valorExcel)}</td>
                    <td className={`px-3 py-2 text-right font-mono tabular-nums ${Math.abs(r.diferenca) > 0.05 ? 'text-[#B85C3C] font-bold' : 'text-[#5E4B42]'}`}>{formatCurrencyBRL(r.diferenca)}</td>
                    <td className="px-3 py-2 text-right font-mono tabular-nums text-[#5E4B42]">{formatCurrencyBRL(r.saldo)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </ScrollableTable>
        )}
      </section>

      {/* 1. Resumo Financeiro por Município */}
      <section className="rounded-2xl border border-[#E8DFD3] bg-white">
        <div className="border-b border-[#E8DFD3] px-4 py-3">
          <h2 className="text-sm font-bold text-[#2D1B14]">
            1. Resumo Financeiro por Município ({byMunicipio.length})
          </h2>
        </div>
        {byMunicipio.length === 0 ? (
          <p className="px-4 py-8 text-center text-xs text-[#857065]">
            Importe uma planilha consolidada Selos na <strong>Biblioteca</strong> para exibir o resumo por município.
          </p>
        ) : (
          <ScrollableTable>
            <table className="w-full min-w-[760px] border-collapse text-xs">
              <thead>
                <tr className="bg-[#2D1B14] text-left font-semibold text-[#F7F1E8]">
                  <th className="px-3.5 py-2.5">Município</th>
                  <th className="px-3 py-2.5 text-right">Registros</th>
                  <th className="px-3 py-2.5 text-right">Orçado</th>
                  <th className="px-3 py-2.5 text-right">Medido</th>
                  <th className="px-3 py-2.5 text-right">Saldo</th>
                  <th className="px-3 py-2.5 text-right">% Medido</th>
                  <th className="px-3 py-2.5 text-right">Concl.</th>
                  <th className="px-3 py-2.5 text-right">Andam.</th>
                  <th className="px-3 py-2.5 text-right">A Iniciar</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#EFE7DC]">
                {byMunicipio.map((m, idx) => {
                  const pct = m.orcado > 0 ? (m.medido / m.orcado) * 100 : 0;
                  return (
                    <tr
                      key={m.municipio}
                      className={idx % 2 === 1 ? 'bg-[#FCF9F4]' : 'bg-white'}
                    >
                      <td className="px-3.5 py-2 font-bold text-[#2D1B14]">
                        {m.municipio}
                      </td>
                      <td className="px-3 py-2 text-right font-mono tabular-nums text-[#5E4B42]">
                        {m.registros}
                      </td>
                      <td className="px-3 py-2 text-right font-mono tabular-nums text-[#231611]">
                        {formatCurrencyBRL(m.orcado)}
                      </td>
                      <td className="px-3 py-2 text-right font-mono tabular-nums text-[#2B7A4B]">
                        {formatCurrencyBRL(m.medido)}
                      </td>
                      <td
                        className={`px-3 py-2 text-right font-mono tabular-nums ${
                          m.saldo < 0 ? 'text-[#B91C1C] font-bold' : 'text-[#5E4B42]'
                        }`}
                      >
                        {formatCurrencyBRL(m.saldo)}
                      </td>
                      <td className="px-3 py-2 text-right font-mono font-semibold tabular-nums text-[#2D1B14]">
                        {pct.toFixed(1)}%
                      </td>
                      <td className="px-3 py-2 text-right font-mono tabular-nums text-[#2B7A4B]">
                        {m.concluidas}
                      </td>
                      <td className="px-3 py-2 text-right font-mono tabular-nums text-[#C97A16]">
                        {m.andamento}
                      </td>
                      <td className="px-3 py-2 text-right font-mono tabular-nums text-[#857065]">
                        {m.aIniciar}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
              <tfoot>
                <tr className="border-t-2 border-[#2D1B14] bg-[#F5ECE2] font-mono font-bold text-[#2D1B14]">
                  <td className="px-3.5 py-2.5 font-sans">TOTAL GERAL</td>
                  <td className="px-3 py-2.5 text-right tabular-nums">
                    {municipioTotais.registros}
                  </td>
                  <td className="px-3 py-2.5 text-right tabular-nums">
                    {formatCurrencyBRL(municipioTotais.orcado)}
                  </td>
                  <td className="px-3 py-2.5 text-right tabular-nums text-[#2B7A4B]">
                    {formatCurrencyBRL(municipioTotais.medido)}
                  </td>
                  <td className="px-3 py-2.5 text-right tabular-nums">
                    {formatCurrencyBRL(municipioTotais.saldo)}
                  </td>
                  <td className="px-3 py-2.5 text-right tabular-nums">
                    {municipioTotais.orcado > 0
                      ? `${((municipioTotais.medido / municipioTotais.orcado) * 100).toFixed(1)}%`
                      : '0,0%'}
                  </td>
                  <td className="px-3 py-2.5 text-right tabular-nums">
                    {municipioTotais.concluidas}
                  </td>
                  <td className="px-3 py-2.5 text-right tabular-nums">
                    {municipioTotais.andamento}
                  </td>
                  <td className="px-3 py-2.5 text-right tabular-nums">
                    {municipioTotais.aIniciar}
                  </td>
                </tr>
              </tfoot>
            </table>
          </ScrollableTable>
        )}
      </section>

      {/* 2. Matriz Resumida Selos × Atividades */}
      <section className="rounded-2xl border border-[#E8DFD3] bg-white">
        <div className="border-b border-[#E8DFD3] px-4 py-3">
          <h2 className="text-sm font-bold text-[#2D1B14]">
            2. Selos × Atividades ({compiledRows.length} selos)
          </h2>
        </div>
        {compiledRows.length === 0 ? (
          <p className="px-4 py-8 text-center text-xs text-[#857065]">
            Envie PDFs ou planilhas OS na <strong>Biblioteca</strong> para gerar o comparativo por atividade.
          </p>
        ) : (
          <ScrollableTable>
            <table className="w-full min-w-[1140px] border-collapse text-xs">
              <thead>
                <tr className="bg-[#2D1B14] text-left font-semibold text-[#F7F1E8]">
                  <th className="sticky left-0 z-10 bg-[#2D1B14] border-r border-white/10 px-3.5 py-2.5">
                    Selo
                  </th>
                  {ORDERED_CATEGORIES.map((k) => (
                    <th
                      key={k}
                      className="border-r border-white/10 px-2.5 py-2.5 text-right whitespace-nowrap"
                    >
                      {OS_SERVICE_META[k].shortLabel}
                    </th>
                  ))}
                  <th className="bg-[#3F261C] px-3 py-2.5 text-right whitespace-nowrap">
                    Total
                  </th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#EFE7DC]">
                {compiledRows.slice(0, 60).map((r, idx) => {
                  const catMap = new Map(
                    r.audit.categorias.map((c) => [c.category, c.totalValor])
                  );
                  const tot = r.audit.categorias.reduce(
                    (a, c) => a + c.totalValor,
                    0
                  );
                  const bg = idx % 2 === 1 ? 'bg-[#FCF9F4]' : 'bg-white';
                  return (
                    <tr key={r.id} className={bg}>
                      <td
                        className={`sticky left-0 z-10 border-r border-[#EFE7DC] px-3.5 py-2 font-mono font-bold text-[#2D1B14] whitespace-nowrap ${bg}`}
                      >
                        {formatarSeloUhCodigo(r.selo, r.uh)}
                      </td>
                      {ORDERED_CATEGORIES.map((k) => {
                        const v = catMap.get(k) || 0;
                        return (
                          <td
                            key={k}
                            className={`border-r border-[#EFE7DC] px-2.5 py-2 text-right font-mono tabular-nums whitespace-nowrap ${
                              v > 0 ? 'text-[#231611]' : 'text-[#C8B9AA]'
                            }`}
                          >
                            {v > 0 ? formatCurrencyBRL(v) : '—'}
                          </td>
                        );
                      })}
                      <td className="bg-[#FAF2E8] px-3 py-2 text-right font-mono font-bold text-[#2D1B14] tabular-nums whitespace-nowrap">
                        {formatCurrencyBRL(tot)}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
              <tfoot>
                <tr className="border-t-2 border-[#2D1B14] bg-[#F5ECE2] font-mono font-bold text-[#2D1B14]">
                  <td className="sticky left-0 z-10 border-r border-[#E8DFD3] bg-[#F5ECE2] px-3.5 py-2.5 font-sans">
                    TOTAL GERAL
                  </td>
                  {ORDERED_CATEGORIES.map((k) => (
                    <td
                      key={k}
                      className="border-r border-[#E8DFD3] px-2.5 py-2.5 text-right tabular-nums whitespace-nowrap"
                    >
                      {formatCurrencyBRL(activityTotals.totals.get(k) || 0)}
                    </td>
                  ))}
                  <td className="bg-[#EADCCB] px-3 py-2.5 text-right tabular-nums whitespace-nowrap">
                    {formatCurrencyBRL(activityTotals.grand)}
                  </td>
                </tr>
              </tfoot>
            </table>
          </ScrollableTable>
        )}
      </section>

      {/* 3. Comparativo de Fios Elétricos & Calibração */}
      <section className="overflow-hidden rounded-2xl border border-[#E8DFD3] bg-white">
        <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[#E8DFD3] px-4 py-3">
          <h2 className="text-sm font-bold text-[#2D1B14]">
            3. Comparativo de Fios Elétricos & Calibração ({wireStats.amostrasValidas} medições)
          </h2>
          {wireStats.amostrasValidas > 0 && (
            <span className="font-mono text-xs font-semibold text-[#2B7A4B]">
              Erro médio: Orçado {wireStats.erroMedioOrcadoGeralPct.toFixed(1)}% · Teórico{' '}
              {wireStats.erroMedioTeoricoGeralPct.toFixed(1)}% · Calibrado{' '}
              {wireStats.erroMedioCalibradoGeralPct.toFixed(1)}%
            </span>
          )}
        </div>
        {wireRows.length === 0 ? (
          <p className="px-4 py-8 text-center text-xs text-[#857065]">
            Registre medições em <strong>Quantitativos → Fios Elétricos</strong> para gerar este comparativo.
          </p>
        ) : (
          <div className="space-y-4 p-4">
            <div className="table-scroll rounded-xl border border-[#E8DFD3]">
              <table className="w-full min-w-[660px] border-collapse text-xs">
                <thead>
                  <tr className="bg-[#2D1B14] text-left font-semibold text-[#F7F1E8]">
                    <th className="px-3 py-2">Bitola</th>
                    <th className="px-2.5 py-2">Método</th>
                    <th className="px-2.5 py-2 text-right">K Ativo</th>
                    <th className="px-2.5 py-2 text-right">K Sugerido</th>
                    <th className="px-2.5 py-2 text-right">b (m)</th>
                    <th className="px-2.5 py-2 text-right">Erro Orç.</th>
                    <th className="px-2.5 py-2 text-right">Erro Teo.</th>
                    <th className="px-2.5 py-2 text-right">Erro Cal.</th>
                    <th className="px-2.5 py-2 text-right">R²</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[#EFE7DC]">
                  {wireStats.gauges.map((g, idx) => {
                    const kAtivo =
                      g.gauge === '1.5'
                        ? db.wireFormula.k15
                        : g.gauge === '2.5'
                          ? db.wireFormula.k25
                          : db.wireFormula.k40;
                    return (
                      <tr
                        key={g.gauge}
                        className={idx % 2 === 1 ? 'bg-[#FCF9F4]' : 'bg-white'}
                      >
                        <td className="px-3 py-2 font-bold text-[#2D1B14]">{g.label}</td>
                        <td className="px-2.5 py-2 text-[#5E4B42]">
                          {g.metodo === 'regressao'
                            ? 'Regressão'
                            : g.metodo === 'razao'
                              ? 'Razão'
                              : '—'}
                        </td>
                        <td className="px-2.5 py-2 text-right font-mono tabular-nums text-[#5E4B42]">
                          {kAtivo.toFixed(3)}
                        </td>
                        <td className="px-2.5 py-2 text-right font-mono font-bold tabular-nums text-[#2D1B14]">
                          {g.suggestedK.toFixed(3)}
                        </td>
                        <td className="px-2.5 py-2 text-right font-mono tabular-nums">
                          {g.suggestedB >= 0 ? `+${g.suggestedB.toFixed(1)}` : g.suggestedB.toFixed(1)}
                        </td>
                        <td className="px-2.5 py-2 text-right font-mono tabular-nums text-[#B91C1C]">
                          {g.mapeOrcadoPct.toFixed(1)}%
                        </td>
                        <td className="px-2.5 py-2 text-right font-mono tabular-nums text-[#C97A16]">
                          {g.mapeTeoricoPct.toFixed(1)}%
                        </td>
                        <td className="px-2.5 py-2 text-right font-mono font-bold tabular-nums text-[#2B7A4B]">
                          {g.mapeCalibradoPct.toFixed(1)}%
                        </td>
                        <td className="px-2.5 py-2 text-right font-mono tabular-nums text-[#5E4B42]">
                          {g.r2.toFixed(3)}
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>

            <div className="table-scroll rounded-xl border border-[#E8DFD3]">
              <table className="w-full min-w-[700px] border-collapse text-xs">
                <thead>
                  <tr className="bg-[#3F261C] text-left font-semibold text-[#F7F1E8]">
                    <th className="px-3 py-2">Selo / UH</th>
                    <th className="px-2.5 py-2 text-right">Área (m²)</th>
                    <th className="px-2.5 py-2 text-right">Orçado (m)</th>
                    <th className="px-2.5 py-2 text-right">Teórico (m)</th>
                    <th className="px-2.5 py-2 text-right">Calibrado (m)</th>
                    <th className="px-2.5 py-2 text-right">Executado (m)</th>
                    <th className="px-2.5 py-2 text-right">Desv. Orç.</th>
                    <th className="px-2.5 py-2 text-right">Desv. Cal.</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[#EFE7DC]">
                  {wireRows.map((row, idx) => (
                    <tr
                      key={row.m.id}
                      className={idx % 2 === 1 ? 'bg-[#FCF9F4]' : 'bg-white'}
                    >
                      <td className="px-3 py-2 font-mono font-bold text-[#2D1B14]">
                        {row.m.seloUh}
                      </td>
                      <td className="px-2.5 py-2 text-right font-mono tabular-nums text-[#5E4B42]">
                        {row.m.areaTotalM2.toFixed(1)}
                      </td>
                      <td className="px-2.5 py-2 text-right font-mono tabular-nums">
                        {row.orc.toFixed(1)}
                      </td>
                      <td className="px-2.5 py-2 text-right font-mono tabular-nums text-[#5E4B42]">
                        {row.teo.toFixed(1)}
                      </td>
                      <td className="px-2.5 py-2 text-right font-mono font-bold tabular-nums text-[#2D1B14]">
                        {row.cal.toFixed(1)}
                      </td>
                      <td className="px-2.5 py-2 text-right font-mono font-bold tabular-nums text-[#2B7A4B]">
                        {row.exec.toFixed(1)}
                      </td>
                      <td className="px-2.5 py-2 text-right font-mono tabular-nums text-[#B91C1C]">
                        {row.desvioOrc >= 0 ? `+${row.desvioOrc.toFixed(1)}%` : `${row.desvioOrc.toFixed(1)}%`}
                      </td>
                      <td className="px-2.5 py-2 text-right font-mono font-bold tabular-nums text-[#2B7A4B]">
                        {row.desvioCal >= 0 ? `+${row.desvioCal.toFixed(1)}%` : `${row.desvioCal.toFixed(1)}%`}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
        )}
      </section>

      {/* 4. Panorama da Pesquisa WC */}
      <section className="overflow-hidden rounded-2xl border border-[#E8DFD3] bg-white">
        <div className="border-b border-[#E8DFD3] px-4 py-3">
          <h2 className="text-sm font-bold text-[#2D1B14]">
            4. Panorama de WC ({db.wcSurveys.length} vistorias)
          </h2>
        </div>
        {db.wcSurveys.length === 0 ? (
          <p className="px-4 py-8 text-center text-xs text-[#857065]">
            Registre vistorias em <strong>Quantitativos → WC & Cerâmica</strong> para preencher esta tabela.
          </p>
        ) : (
          <div className="table-scroll">
            <table className="w-full min-w-[420px] border-collapse text-xs">
              <thead>
                <tr className="bg-[#2D1B14] text-left font-semibold text-[#F7F1E8]">
                  <th className="px-3.5 py-2.5">Situação do WC</th>
                  <th className="px-3 py-2.5 text-right">Quantidade</th>
                  <th className="px-3.5 py-2.5 text-right">Participação (%)</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#EFE7DC]">
                {wcRows.map((row, idx) => (
                  <tr
                    key={row.label}
                    className={idx % 2 === 1 ? 'bg-[#FCF9F4]' : 'bg-white'}
                  >
                    <td className="px-3.5 py-2 font-semibold text-[#2D1B14]">
                      {row.label}
                    </td>
                    <td className="px-3 py-2 text-right font-mono tabular-nums text-[#231611]">
                      {row.count}
                    </td>
                    <td className="px-3.5 py-2 text-right font-mono tabular-nums text-[#5E4B42]">
                      {row.pct.toFixed(1)}%
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </section>
    </div>
  );
};

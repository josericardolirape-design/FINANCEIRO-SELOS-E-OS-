import React, { useMemo } from 'react';
import { Download } from 'lucide-react';
import {
  BarChart,
  Bar,
  XAxis,
  YAxis,
  CartesianGrid,
  Tooltip,
  Legend,
  ResponsiveContainer,
  LineChart,
  Line,
  PieChart,
  Pie,
  Cell,
} from 'recharts';
import type { AppDatabase } from '../types';
import { formatCurrencyBRL } from '../lib/db';
import { exportarSelosExcel } from '../lib/selosEngine';
import { exportarResumoGeralMorarBem } from '../lib/morarBemEngine';
import {
  analisarCalibracaoHistorica,
  exportarRelatorioFiosExcel,
  exportarRelatorioFiosPdf,
} from '../lib/wireEngine';

interface ReportsViewProps {
  db: AppDatabase;
  onToast: (msg: string, tone?: 'ok' | 'err' | 'info') => void;
}

const STATUS_COLORS = ['#16a34a', '#eab308', '#dc2626', '#94a3b8'];

export const ReportsView: React.FC<ReportsViewProps> = ({ db, onToast }) => {
  const byMunicipio = useMemo(() => {
    const map = new Map<
      string,
      { municipio: string; orcado: number; medido: number; saldo: number }
    >();
    db.selosRecords.forEach((r) => {
      const key = r.municipio.toUpperCase() || 'RECIFE';
      const cur = map.get(key) || {
        municipio: key,
        orcado: 0,
        medido: 0,
        saldo: 0,
      };
      cur.orcado += r.valorOrcado;
      cur.medido += r.valorMedido;
      cur.saldo = cur.orcado - cur.medido;
      map.set(key, cur);
    });
    return Array.from(map.values()).slice(0, 10);
  }, [db.selosRecords]);

  const statusPie = useMemo(() => {
    const concl = db.selosRecords.filter((r) => r.statusCategory === 'concluida').length;
    const andam = db.selosRecords.filter((r) => r.statusCategory === 'em_andamento').length;
    const inic = db.selosRecords.filter((r) => r.statusCategory === 'a_iniciar').length;
    const vazio = db.selosRecords.filter((r) => r.statusCategory === 'vazio').length;
    return [
      { name: 'Concluída', value: concl },
      { name: 'Em Andamento', value: andam },
      { name: 'A Iniciar', value: inic },
      { name: 'Em branco', value: vazio },
    ].filter((x) => x.value > 0);
  }, [db.selosRecords]);

  const wireTrend = useMemo(() => {
    return db.wireMeasurements
      .slice()
      .reverse()
      .map((m) => {
        const orc = m.orcado15 + m.orcado25 + m.orcado40;
        const exec = m.executado15 + m.executado25 + m.executado40;
        const cal =
          Math.max(0, m.teorico15 * db.wireFormula.k15 + db.wireFormula.b15) +
          Math.max(0, m.teorico25 * db.wireFormula.k25 + db.wireFormula.b25) +
          Math.max(0, m.teorico40 * db.wireFormula.k40 + db.wireFormula.b40);
        const desvioOrc =
          orc > 0 ? Number((((exec - orc) / orc) * 100).toFixed(1)) : 0;
        const desvioCal =
          cal > 0 ? Number((((exec - cal) / cal) * 100).toFixed(1)) : 0;
        return {
          name: m.seloUh.slice(0, 12),
          desvioOrc,
          desvioCal,
        };
      });
  }, [db.wireMeasurements, db.wireFormula]);

  const wcBars = useMemo(() => {
    const counts: Record<string, number> = {
      Ausente: 0,
      'Sem reforma': 0,
      'Com reforma': 0,
      'Via compl.': 0,
      Concluído: 0,
    };
    db.wcSurveys.forEach((w) => {
      if (w.status === 'ausente') counts['Ausente']++;
      else if (w.status === 'existente_sem_reforma') counts['Sem reforma']++;
      else if (w.status === 'existente_com_reforma') counts['Com reforma']++;
      else if (w.status === 'atendido_complemento') counts['Via compl.']++;
      else counts['Concluído']++;
    });
    return Object.entries(counts).map(([name, total]) => ({ name, total }));
  }, [db.wcSurveys]);

  const wireStats = useMemo(
    () => analisarCalibracaoHistorica(db.wireMeasurements),
    [db.wireMeasurements]
  );

  return (
    <div className="space-y-6">
      <div className="flex flex-col gap-4 lg:flex-row lg:items-end lg:justify-between">
        <div>
          <p className="text-xs font-medium text-slate-500">
            Atualização automática conforme os dados mudam no navegador
          </p>
          <h1 className="mt-1 text-2xl font-bold tracking-tight text-slate-950">
            Relatórios Comparativos em Tempo Real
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
            className="inline-flex min-h-[38px] items-center gap-1.5 rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-xs font-semibold text-slate-700 hover:bg-slate-50"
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
            className="inline-flex min-h-[38px] items-center gap-1.5 rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-xs font-semibold text-slate-700 hover:bg-slate-50"
          >
            <Download className="h-3.5 w-3.5" />
            <span>Morar Bem XLSX</span>
          </button>
          <button
            type="button"
            onClick={() => {
              exportarRelatorioFiosExcel(db.wireMeasurements, db.wireFormula);
              onToast('Relatório de fios XLSX exportado.', 'ok');
            }}
            className="inline-flex min-h-[38px] items-center gap-1.5 rounded-lg border border-emerald-300 bg-emerald-50 px-3 py-1.5 text-xs font-semibold text-emerald-900 hover:bg-emerald-100"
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
            className="inline-flex min-h-[38px] items-center gap-1.5 rounded-lg bg-blue-900 px-3 py-1.5 text-xs font-semibold text-white hover:bg-blue-800"
          >
            <Download className="h-3.5 w-3.5" />
            <span>Fios PDF</span>
          </button>
        </div>
      </div>

      <div className="grid gap-6 lg:grid-cols-2">
        {/* Chart 1: Orçado x Medido por Município */}
        <div className="rounded-xl border border-slate-200 bg-white p-5">
          <h2 className="text-sm font-semibold text-slate-900">
            Financeiro Selos por Município (R$)
          </h2>
          {byMunicipio.length === 0 ? (
            <p className="py-16 text-center text-sm text-slate-500">
              Importe uma planilha Selos para visualizar este gráfico.
            </p>
          ) : (
            <div className="mt-4 h-72 w-full">
              <ResponsiveContainer width="100%" height="100%">
                <BarChart data={byMunicipio}>
                  <CartesianGrid strokeDasharray="3 3" stroke="#e2e8f0" />
                  <XAxis dataKey="municipio" tick={{ fontSize: 11 }} />
                  <YAxis tick={{ fontSize: 11 }} />
                  <Tooltip formatter={(val: unknown) => formatCurrencyBRL(Number(val))} />
                  <Legend wrapperStyle={{ fontSize: 12 }} />
                  <Bar dataKey="orcado" name="Orçado" fill="#334155" radius={[4, 4, 0, 0]} />
                  <Bar dataKey="medido" name="Medido" fill="#2563eb" radius={[4, 4, 0, 0]} />
                </BarChart>
              </ResponsiveContainer>
            </div>
          )}
        </div>

        {/* Chart 2: Distribuição de Status */}
        <div className="rounded-xl border border-slate-200 bg-white p-5">
          <h2 className="text-sm font-semibold text-slate-900">
            Distribuição de Status (Coluna I · Análise)
          </h2>
          {statusPie.length === 0 ? (
            <p className="py-16 text-center text-sm text-slate-500">
              Sem registros de status disponíveis ainda.
            </p>
          ) : (
            <div className="mt-4 h-72 w-full">
              <ResponsiveContainer width="100%" height="100%">
                <PieChart>
                  <Pie
                    data={statusPie}
                    dataKey="value"
                    nameKey="name"
                    cx="50%"
                    cy="50%"
                    outerRadius={90}
                    label
                  >
                    {statusPie.map((_, idx) => (
                      <Cell
                        key={`cell-${idx}`}
                        fill={STATUS_COLORS[idx % STATUS_COLORS.length]}
                      />
                    ))}
                  </Pie>
                  <Tooltip />
                  <Legend wrapperStyle={{ fontSize: 12 }} />
                </PieChart>
              </ResponsiveContainer>
            </div>
          )}
        </div>

        {/* Chart 3: Desvio % de Fios Elétricos */}
        <div className="rounded-xl border border-slate-200 bg-white p-5">
          <div className="flex items-center justify-between">
            <h2 className="text-sm font-semibold text-slate-900">
              Desvio % de Fios (Orçado vs. Fórmula Calibrada)
            </h2>
            {wireStats.amostrasValidas > 0 && (
              <span className="font-mono text-xs font-semibold text-emerald-800">
                −{wireStats.reducaoErroPct} p.p. erro
              </span>
            )}
          </div>
          {wireTrend.length === 0 ? (
            <p className="py-16 text-center text-sm text-slate-500">
              Adicione medições na aba Fios Elétricos para acompanhar os desvios.
            </p>
          ) : (
            <div className="mt-4 h-72 w-full">
              <ResponsiveContainer width="100%" height="100%">
                <LineChart data={wireTrend}>
                  <CartesianGrid strokeDasharray="3 3" stroke="#e2e8f0" />
                  <XAxis dataKey="name" tick={{ fontSize: 11 }} />
                  <YAxis tick={{ fontSize: 11 }} unit="%" />
                  <Tooltip formatter={(val: unknown) => `${Number(val).toFixed(1)}%`} />
                  <Legend wrapperStyle={{ fontSize: 12 }} />
                  <Line
                    type="monotone"
                    dataKey="desvioOrc"
                    name="Desvio Orçado %"
                    stroke="#dc2626"
                    strokeWidth={2}
                  />
                  <Line
                    type="monotone"
                    dataKey="desvioCal"
                    name="Desvio Calibrado %"
                    stroke="#059669"
                    strokeWidth={2}
                  />
                </LineChart>
              </ResponsiveContainer>
            </div>
          )}
        </div>

        {/* Chart 4: Pesquisa WC */}
        <div className="rounded-xl border border-slate-200 bg-white p-5">
          <h2 className="text-sm font-semibold text-slate-900">
            Panorama da Pesquisa de WC ({db.wcSurveys.length} vistorias)
          </h2>
          {db.wcSurveys.length === 0 ? (
            <p className="py-16 text-center text-sm text-slate-500">
              Registre vistorias na aba Pesquisa do WC para visualizar o gráfico.
            </p>
          ) : (
            <div className="mt-4 h-72 w-full">
              <ResponsiveContainer width="100%" height="100%">
                <BarChart data={wcBars}>
                  <CartesianGrid strokeDasharray="3 3" stroke="#e2e8f0" />
                  <XAxis dataKey="name" tick={{ fontSize: 11 }} />
                  <YAxis allowDecimals={false} tick={{ fontSize: 11 }} />
                  <Tooltip />
                  <Bar
                    dataKey="total"
                    name="Unidades"
                    fill="#1e3a8a"
                    radius={[4, 4, 0, 0]}
                  />
                </BarChart>
              </ResponsiveContainer>
            </div>
          )}
        </div>
      </div>
    </div>
  );
};

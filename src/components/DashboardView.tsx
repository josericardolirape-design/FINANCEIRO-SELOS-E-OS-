import React, { useMemo } from 'react';
import {
  FileSpreadsheet,
  FileUp,
  Ruler,
  Bath,
  BarChart3,
  Cloud,
  ArrowUpRight,
} from 'lucide-react';
import type { AppDatabase, AppRoute } from '../types';
import { formatCurrencyBRL } from '../lib/db';
import { analisarCalibracaoHistorica } from '../lib/wireEngine';

interface DashboardViewProps {
  db: AppDatabase;
  onNavigate: (route: AppRoute) => void;
  isDriveConnected: boolean;
}

export const DashboardView: React.FC<DashboardViewProps> = ({
  db,
  onNavigate,
  isDriveConnected,
}) => {
  const stats = useMemo(() => {
    const totalOrcado = db.selosRecords.reduce((a, r) => a + r.valorOrcado, 0);
    const totalMedido = db.selosRecords.reduce((a, r) => a + r.valorMedido, 0);
    const saldo = totalOrcado - totalMedido;
    const pctMedido = totalOrcado > 0 ? (totalMedido / totalOrcado) * 100 : 0;
    const concluidas = db.selosRecords.filter(
      (r) => r.statusCategory === 'concluida'
    ).length;
    const andamento = db.selosRecords.filter(
      (r) => r.statusCategory === 'em_andamento'
    ).length;
    const aIniciar = db.selosRecords.filter(
      (r) => r.statusCategory === 'a_iniciar'
    ).length;

    const totalMbOriginal = db.morarBemUnits.reduce(
      (a, u) => a + u.valorOriginal,
      0
    );
    const totalMbComp = db.morarBemUnits.reduce(
      (a, u) =>
        a +
        u.complementos
          .filter((c) => c.incluir)
          .reduce((s, c) => s + c.valorTotal, 0),
      0
    );

    const wireReport = analisarCalibracaoHistorica(db.wireMeasurements);

    const wcPendentes = db.wcSurveys.filter(
      (w) => w.status === 'ausente' || w.status === 'existente_sem_reforma'
    ).length;

    return {
      totalOrcado,
      totalMedido,
      saldo,
      pctMedido,
      concluidas,
      andamento,
      aIniciar,
      totalMbOriginal,
      totalMbComp,
      wireReport,
      wcPendentes,
    };
  }, [db]);

  const isEmpty =
    db.selosRecords.length === 0 &&
    db.morarBemUnits.length === 0 &&
    db.wireMeasurements.length === 0 &&
    db.wcSurveys.length === 0;

  return (
    <div className="space-y-8">
      <div className="flex flex-col gap-3 sm:flex-row sm:items-end sm:justify-between">
        <div>
          <p className="text-xs font-medium text-slate-500">
            Visão geral integrada · Atualizado em{' '}
            {new Date(db.lastModified).toLocaleString('pt-BR')}
          </p>
          <h1 className="mt-1 text-2xl font-bold tracking-tight text-slate-950 sm:text-3xl">
            Painel Financeiro e de Engenharia
          </h1>
        </div>
        <button
          type="button"
          onClick={() => onNavigate('sync')}
          className="inline-flex min-h-[40px] items-center gap-2 self-start rounded-lg border border-slate-300 bg-white px-4 py-2 text-sm font-medium text-slate-700 transition-colors hover:bg-slate-50 whitespace-nowrap shrink-0 sm:self-auto"
        >
          <Cloud className="h-4 w-4 text-blue-900" />
          <span>{isDriveConnected ? 'Sincronizar Drive' : 'Conectar Drive'}</span>
        </button>
      </div>

      {/* KPI Strip (Single-elevation hairline bordered, tabular numerals) */}
      <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
        <div className="rounded-xl border border-slate-200 bg-white p-5">
          <p className="text-xs font-medium text-slate-500">
            Valor Orçado (Selos)
          </p>
          <p className="mt-2 font-mono text-2xl font-semibold text-slate-950 tabular-nums">
            {formatCurrencyBRL(stats.totalOrcado)}
          </p>
          <p className="mt-1.5 text-xs text-slate-500">
            {db.selosRecords.length} registro(s) · {stats.concluidas} concluída(s)
          </p>
        </div>

        <div className="rounded-xl border border-slate-200 bg-white p-5">
          <p className="text-xs font-medium text-slate-500">
            Valor Medido · Execução
          </p>
          <p className="mt-2 font-mono text-2xl font-semibold text-blue-900 tabular-nums">
            {formatCurrencyBRL(stats.totalMedido)}
          </p>
          <p className="mt-1.5 font-mono text-xs text-slate-600 tabular-nums">
            {stats.pctMedido.toFixed(1)}% medido · {stats.andamento} em andamento
          </p>
        </div>

        <div className="rounded-xl border border-slate-200 bg-white p-5">
          <p className="text-xs font-medium text-slate-500">
            Saldo (Orçado − Medido)
          </p>
          <p
            className={`mt-2 font-mono text-2xl font-semibold tabular-nums ${
              stats.saldo < 0 ? 'text-red-700' : 'text-emerald-800'
            }`}
          >
            {formatCurrencyBRL(stats.saldo)}
          </p>
          <p className="mt-1.5 text-xs text-slate-600">
            {stats.saldo < 0
              ? 'Saldo negativo (atenção)'
              : 'Saldo disponível positivo'}
          </p>
        </div>

        <div className="rounded-xl border border-slate-200 bg-white p-5">
          <p className="text-xs font-medium text-slate-500">
            Desvio de Fios Elétricos
          </p>
          <p className="mt-2 font-mono text-2xl font-semibold text-slate-950 tabular-nums">
            {stats.wireReport.amostrasValidas > 0
              ? `${stats.wireReport.erroMedioOrcadoGeralPct}% → ${stats.wireReport.erroMedioCalibradoGeralPct}%`
              : '—'}
          </p>
          <p className="mt-1.5 text-xs text-slate-500">
            {stats.wireReport.amostrasValidas > 0
              ? `${stats.wireReport.amostrasValidas} medição(ões) calibrada(s)`
              : 'Adicione medições para calibrar'}
          </p>
        </div>
      </div>

      {isEmpty && (
        <div className="rounded-xl border border-slate-200 bg-white p-6 sm:p-8">
          <h2 className="text-lg font-semibold text-slate-900">
            Comece importando seus arquivos ou cadastrando uma obra
          </h2>
          <p className="mt-1.5 max-w-2xl text-sm text-slate-600">
            Todos os dados ficam salvos localmente no seu navegador (funciona offline
            no celular) e podem ser sincronizados com o Google Drive da equipe a
            qualquer momento.
          </p>
          <div className="mt-5 flex flex-wrap gap-3">
            <button
              type="button"
              onClick={() => onNavigate('selos')}
              className="inline-flex min-h-[42px] items-center gap-2 rounded-lg bg-blue-900 px-4 py-2 text-sm font-semibold text-white transition-colors hover:bg-blue-800"
            >
              <FileSpreadsheet className="h-4 w-4" />
              <span>Importar Planilha Selos</span>
            </button>
            <button
              type="button"
              onClick={() => onNavigate('morar-bem')}
              className="inline-flex min-h-[42px] items-center gap-2 rounded-lg border border-slate-300 bg-white px-4 py-2 text-sm font-medium text-slate-800 transition-colors hover:bg-slate-50"
            >
              <FileUp className="h-4 w-4" />
              <span>Processar Laudo PDF</span>
            </button>
            <button
              type="button"
              onClick={() => onNavigate('fios')}
              className="inline-flex min-h-[42px] items-center gap-2 rounded-lg border border-slate-300 bg-white px-4 py-2 text-sm font-medium text-slate-800 transition-colors hover:bg-slate-50"
            >
              <Ruler className="h-4 w-4" />
              <span>Calcular Fios por Croqui</span>
            </button>
          </div>
        </div>
      )}

      {/* Module Directory Grid */}
      <div className="grid gap-4 md:grid-cols-2 lg:grid-cols-3">
        <button
          type="button"
          onClick={() => onNavigate('selos')}
          className="group flex flex-col justify-between rounded-xl border border-slate-200 bg-white p-5 text-left transition-colors hover:border-blue-300"
        >
          <div>
            <div className="flex items-center justify-between">
              <FileSpreadsheet className="h-5 w-5 text-blue-900" />
              <ArrowUpRight className="h-4 w-4 text-slate-400 transition-transform group-hover:translate-x-0.5 group-hover:-translate-y-0.5 group-hover:text-blue-900" />
            </div>
            <h3 className="mt-4 text-base font-semibold text-slate-900">
              Projeto Valores Selos
            </h3>
            <p className="mt-1 text-sm text-slate-600">
              Resumo de Valores, abas por município, Valores Detalhados (19
              colunas), Coluna G Saldo e exportação Excel/PDF por núcleo.
            </p>
          </div>
          <p className="mt-4 border-t border-slate-100 pt-3 font-mono text-xs text-slate-500 tabular-nums">
            {db.selosRecords.length} registros · {stats.aIniciar} a iniciar
          </p>
        </button>

        <button
          type="button"
          onClick={() => onNavigate('morar-bem')}
          className="group flex flex-col justify-between rounded-xl border border-slate-200 bg-white p-5 text-left transition-colors hover:border-blue-300"
        >
          <div>
            <div className="flex items-center justify-between">
              <FileUp className="h-5 w-5 text-blue-900" />
              <ArrowUpRight className="h-4 w-4 text-slate-400 transition-transform group-hover:translate-x-0.5 group-hover:-translate-y-0.5 group-hover:text-blue-900" />
            </div>
            <h3 className="mt-4 text-base font-semibold text-slate-900">
              Otimizador Morar Bem PE
            </h3>
            <p className="mt-1 text-sm text-slate-600">
              Extração de laudos PDF, trava de teto R$ 16.000,00, complementos
              SINAPI, memória de cálculo e croqui SVG editável.
            </p>
          </div>
          <p className="mt-4 border-t border-slate-100 pt-3 font-mono text-xs text-slate-500 tabular-nums">
            {db.morarBemUnits.length} UHs ·{' '}
            {formatCurrencyBRL(stats.totalMbOriginal + stats.totalMbComp)}
          </p>
        </button>

        <button
          type="button"
          onClick={() => onNavigate('fios')}
          className="group flex flex-col justify-between rounded-xl border border-slate-200 bg-white p-5 text-left transition-colors hover:border-blue-300"
        >
          <div>
            <div className="flex items-center justify-between">
              <Ruler className="h-5 w-5 text-blue-900" />
              <ArrowUpRight className="h-4 w-4 text-slate-400 transition-transform group-hover:translate-x-0.5 group-hover:-translate-y-0.5 group-hover:text-blue-900" />
            </div>
            <h3 className="mt-4 text-base font-semibold text-slate-900">
              Fios Elétricos & Calibração
            </h3>
            <p className="mt-1 text-sm text-slate-600">
              Fórmula geométrica a partir das áreas do croqui e histórico de
              medições reais para eliminar a diferença orçado × executado.
            </p>
          </div>
          <p className="mt-4 border-t border-slate-100 pt-3 font-mono text-xs text-slate-500 tabular-nums">
            K1.5={db.wireFormula.k15.toFixed(2)} · K2.5={db.wireFormula.k25.toFixed(2)} · K4.0={db.wireFormula.k40.toFixed(2)}
          </p>
        </button>

        <button
          type="button"
          onClick={() => onNavigate('wc')}
          className="group flex flex-col justify-between rounded-xl border border-slate-200 bg-white p-5 text-left transition-colors hover:border-blue-300"
        >
          <div>
            <div className="flex items-center justify-between">
              <Bath className="h-5 w-5 text-blue-900" />
              <ArrowUpRight className="h-4 w-4 text-slate-400 transition-transform group-hover:translate-x-0.5 group-hover:-translate-y-0.5 group-hover:text-blue-900" />
            </div>
            <h3 className="mt-4 text-base font-semibold text-slate-900">
              Pesquisa do WC
            </h3>
            <p className="mt-1 text-sm text-slate-600">
              Diagnóstico de banheiros por UH, checklist SINAPI PE, medidas e
              verificação hidráulica e elétrica de chuveiro.
            </p>
          </div>
          <p className="mt-4 border-t border-slate-100 pt-3 font-mono text-xs text-slate-500 tabular-nums">
            {db.wcSurveys.length} vistorias · {stats.wcPendentes} pendente(s)
          </p>
        </button>

        <button
          type="button"
          onClick={() => onNavigate('relatorios')}
          className="group flex flex-col justify-between rounded-xl border border-slate-200 bg-white p-5 text-left transition-colors hover:border-blue-300"
        >
          <div>
            <div className="flex items-center justify-between">
              <BarChart3 className="h-5 w-5 text-blue-900" />
              <ArrowUpRight className="h-4 w-4 text-slate-400 transition-transform group-hover:translate-x-0.5 group-hover:-translate-y-0.5 group-hover:text-blue-900" />
            </div>
            <h3 className="mt-4 text-base font-semibold text-slate-900">
              Relatórios Comparativos
            </h3>
            <p className="mt-1 text-sm text-slate-600">
              Gráficos em tempo real comparando financeiro, municípios, desvio de
              fiação e situação sanitária (WC).
            </p>
          </div>
          <p className="mt-4 border-t border-slate-100 pt-3 text-xs text-slate-500">
            Exportação consolidada em Excel, PDF e SVG
          </p>
        </button>

        <button
          type="button"
          onClick={() => onNavigate('sync')}
          className="group flex flex-col justify-between rounded-xl border border-slate-200 bg-white p-5 text-left transition-colors hover:border-blue-300"
        >
          <div>
            <div className="flex items-center justify-between">
              <Cloud className="h-5 w-5 text-blue-900" />
              <ArrowUpRight className="h-4 w-4 text-slate-400 transition-transform group-hover:translate-x-0.5 group-hover:-translate-y-0.5 group-hover:text-blue-900" />
            </div>
            <h3 className="mt-4 text-base font-semibold text-slate-900">
              Offline, Drive & Publicação
            </h3>
            <p className="mt-1 text-sm text-slate-600">
              Backup automático no navegador, sincronização de arquivos no Google
              Drive e guia rápido Git + Vercel para celular.
            </p>
          </div>
          <p className="mt-4 border-t border-slate-100 pt-3 text-xs text-slate-500">
            {isDriveConnected
              ? 'Google Drive conectado nesta sessão'
              : 'Armazenamento local ativo'}
          </p>
        </button>
      </div>
    </div>
  );
};

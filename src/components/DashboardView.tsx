import React, { useMemo } from 'react';
import {
  FileSpreadsheet,
  FileUp,
  Ruler,
  Bath,
  BarChart3,
  Cloud,
  ArrowUpRight,
  FolderUp,
  Upload,
  GitCompareArrows,
} from 'lucide-react';
import type {
  AppDatabase,
  AppRoute,
  MorarBemUnit,
  SelosRecord,
  SinapiPriceEntry,
} from '../types';
import { formatCurrencyBRL } from '../lib/db';
import { analisarCalibracaoHistorica } from '../lib/wireEngine';
import {
  FOLDER_INPUT_ATTRS,
  coletarArquivosDoDrop,
  separarArquivosPorTipo,
} from '../lib/fileCollector';
import { importarPlanilhaSelos } from '../lib/selosEngine';
import { processarLaudoPdf } from '../lib/morarBemEngine';
import { mesclarPrecosNoBancoPorSelo } from '../lib/sinapiDictionary';

interface DashboardViewProps {
  db: AppDatabase;
  onNavigate: (route: AppRoute) => void;
  isCloudConnected: boolean;
  onChangeTetoPrograma: (novoTeto: number) => void;
  onBatchImport: (payload: {
    selosRecords: SelosRecord[];
    morarBemUnits: MorarBemUnit[];
    sinapiBanco: Record<string, SinapiPriceEntry>;
    sinapiPorSelo: Record<string, Record<string, SinapiPriceEntry>>;
  }) => void;
  onToast: (msg: string, tone?: 'ok' | 'err' | 'info') => void;
}

export const DashboardView: React.FC<DashboardViewProps> = ({
  db,
  onNavigate,
  isCloudConnected,
  onChangeTetoPrograma,
  onToast,
  onBatchImport,
}) => {
  const [tetoInput, setTetoInput] = React.useState<string>(
    String(db.tetoPrograma || 16200)
  );
  React.useEffect(() => {
    setTetoInput(String(db.tetoPrograma || 16200));
  }, [db.tetoPrograma]);
  const mixedFileRef = React.useRef<HTMLInputElement>(null);
  const mixedFolderRef = React.useRef<HTMLInputElement>(null);
  const [batchBusy, setBatchBusy] = React.useState(false);
  const [batchProgress, setBatchProgress] = React.useState('');
  const [isDragging, setIsDragging] = React.useState(false);

  const handleMixedBatch = async (rawFiles: File[]) => {
    const { excelFiles, pdfFiles, ignoredCount } = separarArquivosPorTipo(rawFiles);
    if (excelFiles.length === 0 && pdfFiles.length === 0) {
      onToast(
        'Nenhum arquivo Excel (.xlsx, .xls, .csv) ou PDF encontrado.',
        'info'
      );
      return;
    }

    setBatchBusy(true);
    const newSelos: SelosRecord[] = [];
    const newUnits: MorarBemUnit[] = [];
    const nextBanco: Record<string, SinapiPriceEntry> = { ...db.sinapiBanco };
    let nextPorSelo: Record<string, Record<string, SinapiPriceEntry>> = {
      ...(db.sinapiPorSelo || {}),
    };
    let okExcel = 0;
    let okPdf = 0;
    let failCount = 0;
    const total = excelFiles.length + pdfFiles.length;
    let done = 0;

    try {
      for (const f of excelFiles) {
        done += 1;
        setBatchProgress(`Excel ${done}/${total}: ${f.name}`);
        try {
          const res = await importarPlanilhaSelos(f);
          if (res.records.length > 0) {
            newSelos.push(...res.records);
            okExcel += 1;
          }
        } catch {
          failCount += 1;
        }
      }

      for (const f of pdfFiles) {
        done += 1;
        setBatchProgress(`PDF ${done}/${total}: ${f.name}`);
        try {
          const { unit, seloChave, novosPrecos } = await processarLaudoPdf(
            f,
            nextBanco,
            nextPorSelo
          );
          newUnits.push(unit);
          nextPorSelo = mesclarPrecosNoBancoPorSelo(
            nextPorSelo,
            seloChave,
            novosPrecos
          );
          novosPrecos.forEach((p) => {
            if (!nextBanco[p.codigo]) {
              nextBanco[p.codigo] = { ...p, selo: undefined };
            }
          });
          okPdf += 1;
        } catch {
          failCount += 1;
        }
      }

      if (newSelos.length > 0 || newUnits.length > 0) {
        onBatchImport({
          selosRecords: newSelos,
          morarBemUnits: newUnits,
          sinapiBanco: nextBanco,
          sinapiPorSelo: nextPorSelo,
        });
        const parts: string[] = [];
        if (okExcel > 0) parts.push(`${okExcel} planilha(s) (${newSelos.length} reg.)`);
        if (okPdf > 0) parts.push(`${okPdf} PDF(s)`);
        if (failCount > 0) parts.push(`${failCount} erro(s)`);
        if (ignoredCount > 0) parts.push(`${ignoredCount} ignorado(s)`);
        onToast(`Importação em lote concluída: ${parts.join(' · ')}.`, 'ok');
      } else {
        onToast('Não foi possível extrair dados válidos dos arquivos.', 'err');
      }
    } finally {
      setBatchBusy(false);
      setBatchProgress('');
    }
  };

  const handleMixedInputChange = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const files = Array.from(e.target.files || []);
    e.target.value = '';
    if (files.length === 0) return;
    await handleMixedBatch(files);
  };

  const handleMixedDrop = async (e: React.DragEvent<HTMLDivElement>) => {
    e.preventDefault();
    setIsDragging(false);
    const files = await coletarArquivosDoDrop(e.dataTransfer);
    await handleMixedBatch(files);
  };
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
          <span>{isCloudConnected ? 'Nuvem Firestore' : 'Conectar Firestore'}</span>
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

      {/* Central de Importação em Lote (Pastas + Múltiplos Excel & PDF) */}
      <section
        className={`rounded-xl border border-dashed p-5 transition-colors ${
          isDragging
            ? 'border-blue-600 bg-blue-50'
            : 'border-slate-300 bg-white hover:border-blue-300'
        }`}
        onDragOver={(e) => {
          e.preventDefault();
          if (!isDragging) setIsDragging(true);
        }}
        onDragLeave={(e) => {
          if (e.currentTarget === e.target) setIsDragging(false);
        }}
        onDrop={handleMixedDrop}
      >
        <input
          ref={mixedFileRef}
          type="file"
          accept=".xlsx,.xls,.csv,.pdf,application/pdf"
          multiple
          onChange={handleMixedInputChange}
          className="hidden"
        />
        <input
          ref={mixedFolderRef}
          type="file"
          multiple
          onChange={handleMixedInputChange}
          className="hidden"
          {...(FOLDER_INPUT_ATTRS as React.InputHTMLAttributes<HTMLInputElement>)}
        />
        <div className="flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between">
          <div>
            <h2 className="text-sm font-semibold text-slate-900">
              Importar Vários Arquivos ou Pastas Inteiras (Excel + PDF)
            </h2>
            <p className="mt-1 text-xs text-slate-600">
              {batchBusy
                ? batchProgress || 'Processando lote...'
                : 'Arraste pastas ou arquivos aqui. Planilhas (.xlsx, .xls, .csv) vão para Selos e laudos (.pdf) vão para Morar Bem automaticamente.'}
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-2 shrink-0">
            <button
              type="button"
              disabled={batchBusy}
              onClick={() => mixedFileRef.current?.click()}
              className="inline-flex min-h-[40px] items-center gap-2 rounded-lg bg-blue-900 px-4 py-2 text-xs font-semibold text-white transition-colors hover:bg-blue-800 whitespace-nowrap"
            >
              <Upload className="h-4 w-4" />
              <span>{batchBusy ? 'Importando...' : 'Selecionar Arquivos'}</span>
            </button>
            <button
              type="button"
              disabled={batchBusy}
              onClick={() => mixedFolderRef.current?.click()}
              className="inline-flex min-h-[40px] items-center gap-2 rounded-lg border border-blue-200 bg-blue-50 px-4 py-2 text-xs font-semibold text-blue-900 transition-colors hover:bg-blue-100 whitespace-nowrap"
            >
              <FolderUp className="h-4 w-4" />
              <span>Selecionar Pasta</span>
            </button>
          </div>
        </div>

        {/* Caixa rápida do Teto do Programa + Cruzamento */}
        <div className="mt-4 flex flex-col gap-3 border-t border-slate-200 pt-4 sm:flex-row sm:items-center sm:justify-between">
          <div className="flex flex-wrap items-center gap-2">
            <label
              htmlFor="dash-teto-input"
              className="text-xs font-semibold text-slate-800 whitespace-nowrap"
            >
              Teto do Programa:
            </label>
            <div className="relative">
              <span className="pointer-events-none absolute left-2.5 top-1/2 -translate-y-1/2 font-mono text-xs font-semibold text-slate-500">
                R$
              </span>
              <input
                id="dash-teto-input"
                type="text"
                inputMode="decimal"
                value={tetoInput}
                onChange={(e) => setTetoInput(e.target.value)}
                onBlur={() => {
                  const s = tetoInput.trim().replace(/[^\d.,]/g, '');
                  const n =
                    s.includes(',') && s.includes('.')
                      ? Number(s.replace(/\./g, '').replace(',', '.'))
                      : s.includes(',')
                        ? Number(s.replace(',', '.'))
                        : /^\d+\.\d{1,2}$/.test(s)
                          ? Number(s)
                          : Number(s.replace(/\./g, ''));
                  if (Number.isFinite(n) && n > 0 && n !== db.tetoPrograma) {
                    onChangeTetoPrograma(Number(n.toFixed(2)));
                    onToast(`Teto do programa atualizado para ${formatCurrencyBRL(n)}.`, 'ok');
                  }
                }}
                onKeyDown={(e) => {
                  if (e.key === 'Enter') {
                    const s = tetoInput.trim().replace(/[^\d.,]/g, '');
                    const n =
                      s.includes(',') && s.includes('.')
                        ? Number(s.replace(/\./g, '').replace(',', '.'))
                        : s.includes(',')
                          ? Number(s.replace(',', '.'))
                          : /^\d+\.\d{1,2}$/.test(s)
                            ? Number(s)
                            : Number(s.replace(/\./g, ''));
                    if (Number.isFinite(n) && n > 0) {
                      onChangeTetoPrograma(Number(n.toFixed(2)));
                      onToast(`Teto do programa atualizado para ${formatCurrencyBRL(n)}.`, 'ok');
                    }
                  }
                }}
                className="min-h-[36px] w-32 rounded-lg border border-slate-300 bg-white pl-8 pr-2.5 font-mono text-xs font-bold text-slate-950 tabular-nums focus:border-blue-700 focus:outline-none"
              />
            </div>
          </div>

          <button
            type="button"
            onClick={() => onNavigate('cruzamento')}
            className="inline-flex min-h-[36px] items-center gap-2 self-start rounded-lg border border-emerald-300 bg-emerald-50 px-3.5 py-1.5 text-xs font-semibold text-emerald-900 hover:bg-emerald-100 whitespace-nowrap sm:self-auto"
          >
            <GitCompareArrows className="h-4 w-4" />
            <span>Cruzar PDF × Excel e Analisar Teto</span>
          </button>
        </div>
      </section>

      {isEmpty && (
        <div className="rounded-2xl border border-slate-200/90 bg-white p-6 shadow-xs sm:p-8">
          <h2 className="text-lg font-bold text-slate-950">
            Comece importando seus arquivos ou cadastrando uma obra
          </h2>
          <p className="mt-1.5 max-w-2xl text-sm text-slate-600">
            Todos os dados ficam salvos localmente no seu navegador (funciona offline
            no celular) e podem ser sincronizados com o Firebase Firestore da equipe a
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
              Extração de laudos PDF, trava de teto R$ 16.200,00, complementos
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
              Offline, Firestore & Backup
            </h3>
            <p className="mt-1 text-sm text-slate-600">
              Cache offline no navegador, sincronização incremental por documento no
              Firebase Firestore (sem Drive) e backup manual JSON.
            </p>
          </div>
          <p className="mt-4 border-t border-slate-100 pt-3 text-xs text-slate-500">
            {isCloudConnected
              ? 'Firebase Firestore conectado nesta sessão'
              : 'Armazenamento local ativo'}
          </p>
        </button>
      </div>
    </div>
  );
};

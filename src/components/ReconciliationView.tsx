import React, { useMemo, useState } from 'react';
import {
  Download,
  Search,
  CheckCircle2,
  AlertTriangle,
  Ruler,
  Bath,
  FileUp,
  ChevronDown,
  ChevronUp,
  FolderUp,
  ShieldAlert,
  Calculator,
  Wallet,
  Zap,
  TrendingUp,
  SlidersHorizontal,
  FileWarning,
  Check,
} from 'lucide-react';
import type {
  AppDatabase,
  MorarBemUnit,
  SelosRecord,
  SinapiPriceEntry,
} from '../types';
import { formatCurrencyBRL } from '../lib/db';
import {
  exportarCruzamentoExcel,
  gerarCruzamentoCompleto,
  type ReconciliationRow,
} from '../lib/reconciliationEngine';
import { formatarSeloUhCodigo } from '../lib/morarBemEngine';
import { FOLDER_INPUT_ATTRS, isExcelOrCsvFile } from '../lib/fileCollector';
import {
  importarOsExcelIndividual,
  OS_SERVICE_META,
} from '../lib/osAuditEngine';
import { mesclarPrecosNoBancoPorSelo } from '../lib/sinapiDictionary';

interface ReconciliationViewProps {
  db: AppDatabase;
  onChangeTetoPrograma: (novoTeto: number, aplicarNasUhs: boolean) => void;
  onOpenMorarBem: (unit: MorarBemUnit) => void;
  onOpenFios: (unit: MorarBemUnit) => void;
  onOpenWc: () => void;
  onUpdateUnits?: (next: MorarBemUnit[]) => void;
  onUpdateSelosRecords?: (next: SelosRecord[]) => void;
  onUpdateSinapiPorSelo?: (
    next: Record<string, Record<string, SinapiPriceEntry>>
  ) => void;
  onToast: (msg: string, tone?: 'ok' | 'err' | 'info') => void;
}

type FilterMode =
  | 'todos'
  | 'erro_calculo'
  | 'erro_eletrica'
  | 'omissao_wc'
  | 'divergencia'
  | 'pagos'
  | 'acima_teto'
  | 'com_ceramica'
  | 'sem_ceramica'
  | 'bateu'
  | 'so_pdf'
  | 'so_excel';

const InlinePaidInput: React.FC<{
  value: number;
  onCommit: (nextVal: number) => void;
}> = ({ value, onCommit }) => {
  const [draft, setDraft] = useState<string>(value > 0 ? String(value) : '');
  React.useEffect(() => {
    setDraft(value > 0 ? String(value) : '');
  }, [value]);

  const commit = () => {
    const clean = draft.trim().replace(/[^\d.,]/g, '');
    if (!clean) {
      if (value !== 0) onCommit(0);
      return;
    }
    let parsed: number;
    if (clean.includes(',') && clean.includes('.')) {
      parsed = Number(clean.replace(/\./g, '').replace(',', '.'));
    } else if (clean.includes(',')) {
      parsed = Number(clean.replace(',', '.'));
    } else {
      parsed = Number(clean);
    }
    if (!Number.isFinite(parsed) || parsed < 0) return;
    const fixed = Number(parsed.toFixed(2));
    if (Math.abs(fixed - value) > 0.001) {
      onCommit(fixed);
    }
  };

  return (
    <input
      type="text"
      inputMode="decimal"
      value={draft}
      onClick={(e) => e.stopPropagation()}
      onChange={(e) => setDraft(e.target.value)}
      onBlur={commit}
      onKeyDown={(e) => {
        if (e.key === 'Enter') {
          e.currentTarget.blur();
        }
      }}
      placeholder="0,00"
      aria-label="Valor pago em reais"
      className="w-24 rounded border border-slate-300 bg-white px-2 py-1 text-right font-mono text-[11px] font-semibold text-emerald-900 tabular-nums focus:border-blue-700 focus:outline-none focus:ring-1 focus:ring-blue-300"
    />
  );
};

export const ReconciliationView: React.FC<ReconciliationViewProps> = ({
  db,
  onChangeTetoPrograma,
  onOpenMorarBem,
  onOpenFios,
  onOpenWc,
  onUpdateUnits,
  onUpdateSelosRecords,
  onUpdateSinapiPorSelo,
  onToast,
}) => {
  const osFolderRef = React.useRef<HTMLInputElement | null>(null);
  const [importingOsXls, setImportingOsXls] = useState(false);
  const [importOsMsg, setImportOsMsg] = useState('');
  const [tetoInput, setTetoInput] = useState<string>(
    String(db.tetoPrograma || 16200)
  );
  React.useEffect(() => {
    setTetoInput(String(db.tetoPrograma || 16200));
  }, [db.tetoPrograma]);

  const [filter, setFilter] = useState<FilterMode>('todos');
  const [search, setSearch] = useState('');
  const [expandedId, setExpandedId] = useState<string | null>(null);

  const { rows, summary } = useMemo(
    () => gerarCruzamentoCompleto(db, db.tetoPrograma),
    [db]
  );

  const filteredRows = useMemo(() => {
    const q = search.trim().toLowerCase();
    const qDigits = q.replace(/\D/g, '');
    return rows.filter((r) => {
      if (filter === 'erro_calculo' && !r.audit.temAlgumErroCalculo) return false;
      if (filter === 'erro_eletrica' && !r.audit.eletrica.temProblema) return false;
      if (filter === 'omissao_wc' && !r.audit.omissaoCeramicaWc) return false;
      if (filter === 'divergencia' && r.status !== 'divergencia') return false;
      if (filter === 'pagos' && r.valorPago <= 0) return false;
      if (filter === 'acima_teto' && !r.acimaDoTeto) return false;
      if (
        filter === 'com_ceramica' &&
        !(r.ceramicaWc.ceramicaWcFinal || r.audit.ceramicaWcInferida)
      ) {
        return false;
      }
      if (
        filter === 'sem_ceramica' &&
        (r.ceramicaWc.ceramicaWcFinal || r.audit.ceramicaWcInferida)
      ) {
        return false;
      }
      if (filter === 'bateu' && r.status !== 'bateu') return false;
      if (filter === 'so_pdf' && r.status !== 'so_pdf') return false;
      if (filter === 'so_excel' && r.status !== 'so_excel') return false;
      if (!q) return true;
      if (qDigits.length >= 4 && r.cpfLimpo.includes(qDigits)) return true;
      return [
        r.selo,
        r.uh,
        r.proprietario,
        r.cpf,
        r.municipio,
        r.nucleo,
        r.wcStatusLabel,
        r.ceramicaWc.situacaoResumo,
        ...r.ceramicaWc.outrosServicosTags,
      ]
        .join(' ')
        .toLowerCase()
        .includes(q);
    });
  }, [rows, filter, search]);

  const handleImportOsExcelFolder = async (
    e: React.ChangeEvent<HTMLInputElement>
  ) => {
    const files = Array.from(e.target.files || []).filter(isExcelOrCsvFile);
    e.target.value = '';
    if (files.length === 0) {
      onToast('Nenhuma planilha Excel/CSV encontrada na pasta.', 'info');
      return;
    }
    setImportingOsXls(true);
    const nextUnits = db.morarBemUnits.map((u) => ({ ...u }));
    let nextSinapiSelo = { ...(db.sinapiPorSelo || {}) };
    let matched = 0;
    let errosCalc = 0;
    let comCeramica = 0;
    let changed = false;

    try {
      for (let i = 0; i < files.length; i++) {
        setImportOsMsg(`Auditando ${i + 1}/${files.length}`);
        try {
          const { snapshot, wcAnalysis, sinapiEntries } =
            await importarOsExcelIndividual(files[i]);
          if (Math.abs(snapshot.erroSoma) > 0.5) errosCalc += 1;
          if (wcAnalysis.temCeramicaWc) comCeramica += 1;

          // Associação prioritária por CPF
          const idx = nextUnits.findIndex((u) => {
            if (
              snapshot.cpfLimpo &&
              u.cabecalho.cpfLimpo &&
              u.cabecalho.cpfLimpo === snapshot.cpfLimpo
            ) {
              return true;
            }
            if (snapshot.seloUh) {
              const uSelo = formatarSeloUhCodigo(
                u.cabecalho.selo || u.cabecalho.quadra,
                u.cabecalho.unidadeHabitacional,
                u.nomeArquivoPdf
              );
              if (uSelo.toUpperCase() === snapshot.seloUh.toUpperCase()) {
                return true;
              }
            }
            return false;
          });

          if (idx >= 0) {
            const target = nextUnits[idx];
            nextUnits[idx] = {
              ...target,
              wcAnaliseExcel: wcAnalysis,
              osExcelSnapshot: snapshot,
              updatedAt: new Date().toISOString(),
            };
            const seloKey = target.cabecalho.selo || snapshot.seloUh || 'GERAL';
            if (sinapiEntries.length > 0) {
              nextSinapiSelo = mesclarPrecosNoBancoPorSelo(
                nextSinapiSelo,
                seloKey,
                sinapiEntries
              );
            }
            matched += 1;
            changed = true;
          }
        } catch {
          // ignora planilha ilegível isolada
        }
      }

      if (changed) {
        if (onUpdateUnits) onUpdateUnits(nextUnits);
        if (onUpdateSinapiPorSelo) onUpdateSinapiPorSelo(nextSinapiSelo);
      }

      onToast(
        `${files.length} OS Excel lida(s): ${matched} vinculada(s) por CPF/Selo · ${comCeramica} com cerâmica WC · ${errosCalc} com erro de soma.`,
        matched > 0 ? 'ok' : 'info'
      );
    } finally {
      setImportingOsXls(false);
      setImportOsMsg('');
    }
  };

  const handleValorPagoChange = (row: ReconciliationRow, nextVal: number) => {
    if (row.morarBemUnit && onUpdateUnits) {
      const nextUnits = db.morarBemUnits.map((u) =>
        u.id === row.morarBemUnit!.id
          ? {
              ...u,
              valorPago: nextVal,
              dataPagamento: nextVal > 0 ? new Date().toISOString().slice(0, 10) : '',
              updatedAt: new Date().toISOString(),
            }
          : u
      );
      onUpdateUnits(nextUnits);
    }
    if (row.selosRecord && onUpdateSelosRecords) {
      const nextSelos = db.selosRecords.map((s) =>
        s.id === row.selosRecord!.id
          ? {
              ...s,
              valorPago: nextVal,
              cpfLimpo: s.cpfLimpo || row.cpfLimpo || undefined,
              updatedAt: new Date().toISOString(),
            }
          : s
      );
      onUpdateSelosRecords(nextSelos);
    }
    onToast(
      `Valor pago de ${row.selo} · UH ${row.uh} atualizado para ${formatCurrencyBRL(nextVal)}.`,
      'ok'
    );
  };

  const parseTeto = (raw: string): number => {
    const s = raw.trim().replace(/[^\d.,]/g, '');
    if (!s) return NaN;
    if (s.includes(',') && s.includes('.')) {
      return Number(s.replace(/\./g, '').replace(',', '.'));
    }
    if (s.includes(',')) return Number(s.replace(',', '.'));
    if (/^\d+\.\d{1,2}$/.test(s)) return Number(s);
    return Number(s.replace(/\./g, ''));
  };

  const handleApplyTeto = (aplicarNasUhs: boolean, overrideVal?: number) => {
    const parsed = overrideVal ?? parseTeto(tetoInput);
    if (!Number.isFinite(parsed) || parsed <= 0) {
      onToast(
        'Informe um valor válido maior que zero para o teto do programa.',
        'err'
      );
      return;
    }
    setTetoInput(String(parsed));
    onChangeTetoPrograma(Number(parsed.toFixed(2)), aplicarNasUhs);
    onToast(
      aplicarNasUhs
        ? `Teto atualizado para ${formatCurrencyBRL(parsed)} e aplicado em todas as UHs.`
        : `Teto atualizado para ${formatCurrencyBRL(parsed)}.`,
      'ok'
    );
  };

  const handleExport = () => {
    if (rows.length === 0) {
      onToast(
        'Importe planilhas Excel ou laudos PDF antes de exportar a auditoria.',
        'info'
      );
      return;
    }
    exportarCruzamentoExcel(rows, summary, db.tetoPrograma);
    onToast(
      'Planilha Analise_Servicos_OS_Adequacao exportada (com Valor Pago e Serviços Principais).',
      'ok'
    );
  };

  const statusLabel = (r: ReconciliationRow) => {
    if (r.status === 'bateu') {
      return { text: 'Bateu', cls: 'bg-emerald-600 text-white' };
    }
    if (r.status === 'divergencia') {
      return { text: 'Divergência', cls: 'bg-amber-300 text-slate-950' };
    }
    if (r.status === 'so_pdf') {
      return { text: 'Só PDF', cls: 'bg-slate-200 text-slate-800' };
    }
    return { text: 'Só Excel', cls: 'bg-blue-100 text-blue-900' };
  };

  const riskBadge = (risk: ReconciliationRow['riscoEstouro']) => {
    if (risk === 'estourado') {
      return { text: 'Estourado', cls: 'bg-red-100 text-red-900 border-red-200' };
    }
    if (risk === 'alto') {
      return { text: 'Alto risco', cls: 'bg-amber-100 text-amber-900 border-amber-200' };
    }
    if (risk === 'medio') {
      return { text: 'Atenção', cls: 'bg-yellow-50 text-yellow-900 border-yellow-200' };
    }
    return { text: 'Seguro', cls: 'bg-emerald-50 text-emerald-900 border-emerald-200' };
  };

  return (
    <div className="space-y-6">
      <div className="flex flex-col gap-4 lg:flex-row lg:items-end lg:justify-between">
        <div>
          <p className="text-xs font-medium text-slate-500">
            Auditoria PDF × Excel por CPF · Erros Qtd × Unitário · Valor Pago · Teto R$ 16.200,00
          </p>
          <h1 className="mt-1 text-2xl font-bold tracking-tight text-slate-950">
            Análise Serviços OS e Adequação Financeira
          </h1>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <input
            ref={osFolderRef}
            type="file"
            accept=".xlsx,.xls,.csv"
            multiple
            className="hidden"
            onChange={handleImportOsExcelFolder}
            {...(FOLDER_INPUT_ATTRS as React.InputHTMLAttributes<HTMLInputElement>)}
          />
          <button
            type="button"
            disabled={importingOsXls}
            onClick={() => osFolderRef.current?.click()}
            className="inline-flex min-h-[40px] items-center gap-2 rounded-lg bg-blue-900 px-3.5 py-2 text-sm font-semibold text-white hover:bg-blue-800 disabled:opacity-60 whitespace-nowrap"
            title="Importa pasta de planilhas Excel individuais de OS para auditoria item a item, SINAPI por Selo e cerâmica WC"
          >
            <FolderUp className="h-4 w-4" />
            <span>
              {importingOsXls
                ? importOsMsg || 'Auditando...'
                : 'Importar OS Excel (Auditoria + WC)'}
            </span>
          </button>
          <button
            type="button"
            onClick={handleExport}
            className="inline-flex min-h-[40px] items-center gap-2 rounded-lg border border-emerald-300 bg-emerald-50 px-4 py-2 text-sm font-semibold text-emerald-900 hover:bg-emerald-100 whitespace-nowrap"
          >
            <Download className="h-4 w-4" />
            <span>Exportar Auditoria XLSX</span>
          </button>
        </div>
      </div>

      {/* Teto Financeiro por Selo / UH — Layout Executivo */}
      <section className="overflow-hidden rounded-2xl border border-slate-200/90 bg-white shadow-xs">
        <div className="flex flex-col gap-5 p-5 sm:flex-row sm:items-center sm:justify-between sm:p-6">
          <div className="flex items-start gap-3.5 min-w-0">
            <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-[#0f1c3f] text-white shadow-xs">
              <SlidersHorizontal className="h-4 w-4" />
            </div>
            <div className="min-w-0">
              <div className="flex flex-wrap items-center gap-x-2.5 gap-y-0.5">
                <h2 className="text-sm font-bold text-slate-950">
                  Teto Financeiro por Selo / UH
                </h2>
                <span className="text-slate-300 hidden sm:inline">·</span>
                <span className="font-mono text-sm font-bold text-blue-900 tabular-nums">
                  {formatCurrencyBRL(db.tetoPrograma || 16200)}
                </span>
              </div>
              <p className="mt-1 text-xs leading-relaxed text-slate-600">
                Referência para adequação financeira, omissão de cerâmica no WC, erros elétricos e risco de estouro.
              </p>
            </div>
          </div>

          <div className="flex flex-col gap-2 sm:flex-row sm:items-center shrink-0">
            <div className="flex items-stretch overflow-hidden rounded-xl border border-slate-300 bg-white shadow-xs focus-within:border-blue-700 focus-within:ring-2 focus-within:ring-blue-100">
              <span className="flex items-center border-r border-slate-200 bg-slate-50 px-3 text-xs font-bold text-slate-500 select-none">
                R$
              </span>
              <input
                id="teto-programa-input"
                type="text"
                inputMode="decimal"
                value={tetoInput}
                onChange={(e) => setTetoInput(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === 'Enter') handleApplyTeto(false);
                }}
                className="min-h-[42px] w-full sm:w-32 bg-white px-3 font-mono text-sm font-bold text-slate-950 tabular-nums focus:outline-none"
                placeholder="16.200,00"
                aria-label="Valor do teto financeiro em reais"
              />
              <button
                type="button"
                onClick={() => handleApplyTeto(false)}
                className="min-h-[42px] bg-[#0f1c3f] px-4 text-xs font-semibold text-white transition-colors hover:bg-blue-900 whitespace-nowrap"
              >
                Aplicar
              </button>
            </div>

            {Math.abs((db.tetoPrograma || 16200) - 16200) > 0.01 ? (
              <button
                type="button"
                onClick={() => handleApplyTeto(true, 16200)}
                className="inline-flex min-h-[42px] items-center justify-center gap-1.5 rounded-xl border border-blue-200 bg-blue-50 px-3.5 text-xs font-semibold text-blue-900 transition-colors hover:bg-blue-100 whitespace-nowrap"
              >
                Usar R$ 16.200,00
              </button>
            ) : (
              <button
                type="button"
                onClick={() => handleApplyTeto(true, 16200)}
                className="inline-flex min-h-[42px] items-center justify-center gap-1.5 rounded-xl border border-emerald-200 bg-emerald-50 px-3.5 text-xs font-semibold text-emerald-800 transition-colors hover:bg-emerald-100 whitespace-nowrap"
                title="Reaplicar R$ 16.200,00 em todas as UHs carregadas"
              >
                <Check className="h-3.5 w-3.5" />
                Padrão R$ 16.200,00
              </button>
            )}
          </div>
        </div>
      </section>

      {/* KPIs Financeiros e de Auditoria */}
      <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
        <div className="rounded-2xl border border-slate-200/90 border-t-4 border-t-emerald-600 bg-white p-5 shadow-xs">
          <div className="flex items-center justify-between gap-2">
            <p className="text-xs font-semibold text-slate-600">
              Total Pago (Executados)
            </p>
            <Wallet className="h-4 w-4 text-emerald-600" />
          </div>
          <p className="mt-2.5 font-mono text-xl font-bold text-emerald-800 tabular-nums">
            {formatCurrencyBRL(summary.somaValorPago)}
          </p>
          <p className="mt-1.5 font-mono text-xs text-slate-500 tabular-nums">
            Saldo: {formatCurrencyBRL(summary.somaSaldoAPagar)} · {summary.pagosCount} pago(s)
          </p>
        </div>

        <div className="rounded-2xl border border-slate-200/90 border-t-4 border-t-rose-500 bg-white p-5 shadow-xs">
          <div className="flex items-center justify-between gap-2">
            <p className="text-xs font-semibold text-slate-600">
              Auditoria PDF × Excel
            </p>
            <FileWarning className="h-4 w-4 text-rose-500" />
          </div>
          <p className="mt-2.5 font-mono text-xl font-bold text-slate-950 tabular-nums">
            {summary.divergenciaCount} div. · {summary.comErroCalculoCount} erro(s)
          </p>
          <p className="mt-1.5 font-mono text-xs text-slate-500 tabular-nums">
            PDF {formatCurrencyBRL(summary.somaPdfOriginal)} · XLS{' '}
            {formatCurrencyBRL(summary.somaExcelOrcado)}
          </p>
        </div>

        <div className="rounded-2xl border border-slate-200/90 border-t-4 border-t-amber-500 bg-white p-5 shadow-xs">
          <div className="flex items-center justify-between gap-2">
            <p className="text-xs font-semibold text-slate-600">
              Elétrica & Cerâmica WC
            </p>
            <Zap className="h-4 w-4 text-amber-500" />
          </div>
          <p className="mt-2.5 font-mono text-xl font-bold text-amber-800 tabular-nums">
            {summary.comErroEletricaCount} elétr. · {summary.omissaoCeramicaWcCount} WC
          </p>
          <p className="mt-1.5 font-mono text-xs text-slate-500 tabular-nums">
            WC +{formatCurrencyBRL(summary.somaAcrescimoWc)} · Fios +
            {formatCurrencyBRL(summary.somaAjusteFios)}
          </p>
        </div>

        <div className="rounded-2xl border border-slate-200/90 border-t-4 border-t-[#0f1c3f] bg-white p-5 shadow-xs">
          <div className="flex items-center justify-between gap-2">
            <p className="text-xs font-semibold text-slate-600">
              Projeção ({formatCurrencyBRL(db.tetoPrograma)})
            </p>
            <TrendingUp className="h-4 w-4 text-[#0f1c3f]" />
          </div>
          <p
            className={`mt-2.5 font-mono text-xl font-bold tabular-nums ${
              summary.saldoGlobalTeto < 0 ? 'text-red-700' : 'text-blue-950'
            }`}
          >
            {formatCurrencyBRL(summary.somaEstimadoPosAnalise)}
          </p>
          <p className="mt-1.5 text-xs text-slate-500">
            {summary.acimaTetoCount > 0 ? (
              <span className="font-semibold text-red-700">
                {summary.acimaTetoCount} estourado(s)
              </span>
            ) : (
              'Dentro do teto'
            )}{' '}
            · {summary.altoRiscoCount} em alto risco
          </p>
        </div>
      </div>

      {/* Filtros e Buscador por CPF */}
      <div className="flex flex-col gap-3 rounded-2xl border border-slate-200/90 bg-white p-4 shadow-xs">
        <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
          <div className="relative w-full sm:max-w-sm">
            <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" />
            <input
              type="text"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Buscar por CPF (ex: 36821756449), selo, UH ou nome..."
              className="min-h-[40px] w-full rounded-xl border border-slate-300 bg-slate-50/50 pl-9 pr-3 text-xs text-slate-900 focus:border-blue-700 focus:bg-white focus:outline-none focus:ring-2 focus:ring-blue-100"
            />
          </div>
          <p className="text-[11px] text-slate-500">
            Edite a coluna <strong>Valor Pago</strong> diretamente na tabela para atualizar o saldo.
          </p>
        </div>

        <div className="flex flex-wrap gap-1.5">
          {(
            [
              ['todos', `Todos (${rows.length})`],
              ['erro_eletrica', `Erro Elétrica (${summary.comErroEletricaCount})`],
              ['erro_calculo', `Erro Cálculo (${summary.comErroCalculoCount})`],
              ['omissao_wc', `Omissão Cerâm. WC (${summary.omissaoCeramicaWcCount})`],
              ['divergencia', `Divergência (${summary.divergenciaCount})`],
              ['pagos', `Já Pagos (${summary.pagosCount})`],
              ['acima_teto', `Acima Teto (${summary.acimaTetoCount})`],
              ['com_ceramica', `Com Cerâm. WC (${summary.comCeramicaWcCount})`],
              ['sem_ceramica', `Sem Cerâm. WC (${summary.semCeramicaWcCount})`],
              ['bateu', `Bateu (${summary.bateuCount})`],
              ['so_pdf', `Só PDF (${summary.soPdfCount})`],
              ['so_excel', `Só Excel (${summary.soExcelCount})`],
            ] as Array<[FilterMode, string]>
          ).map(([key, label]) => (
            <button
              key={key}
              type="button"
              onClick={() => setFilter(key)}
              className={`min-h-[32px] rounded-lg px-2.5 py-1 text-xs font-semibold transition-colors whitespace-nowrap ${
                filter === key
                  ? 'bg-[#0f1c3f] text-white shadow-xs'
                  : 'border border-slate-200 bg-slate-50 text-slate-700 hover:bg-slate-100'
              }`}
            >
              {label}
            </button>
          ))}
        </div>
      </div>

      {/* Tabela Principal */}
      {rows.length === 0 ? (
        <div className="rounded-2xl border border-slate-200/90 bg-white p-10 text-center shadow-xs">
          <p className="text-base font-semibold text-slate-900">
            Nenhum dado para auditar ainda
          </p>
          <p className="mx-auto mt-1.5 max-w-lg text-sm text-slate-600">
            Importe os laudos PDF na aba <strong>Morar Bem PE</strong> e as planilhas Excel em <strong>Valores Selos</strong> ou use <strong>Importar OS Excel (Auditoria + WC)</strong> acima.
          </p>
        </div>
      ) : (
        <div className="overflow-hidden rounded-2xl border border-slate-200/90 bg-white shadow-xs">
          <div className="overflow-x-auto">
            <table className="w-full min-w-[1120px] border-collapse text-xs">
              <thead>
                <tr className="bg-[#0f1c3f] text-left font-semibold text-white">
                  <th className="px-3.5 py-3.5">Selo / CPF</th>
                  <th className="px-3 py-3.5">Beneficiário</th>
                  <th className="px-3 py-3.5 whitespace-nowrap">Cerâmica WC</th>
                  <th className="px-3 py-3 text-right">PDF</th>
                  <th className="px-3 py-3 text-right">Excel</th>
                  <th className="px-3 py-3 text-right">Dif. PDF×XLS</th>
                  <th className="px-3 py-3 text-right">Total Pós-Anál.</th>
                  <th className="px-3 py-3 text-right whitespace-nowrap">Valor Pago</th>
                  <th className="px-3 py-3 text-right">Saldo Pagar</th>
                  <th className="px-3 py-3 text-center">Risco Teto</th>
                  <th className="px-3 py-3 text-center">Status</th>
                  <th className="px-2 py-3 w-8" />
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {filteredRows.map((r) => {
                  const badge = statusLabel(r);
                  const risk = riskBadge(r.riscoEstouro);
                  const isOpen = expandedId === r.id;
                  const temCer =
                    r.ceramicaWc.ceramicaWcFinal || r.audit.ceramicaWcInferida;
                  return (
                    <React.Fragment key={r.id}>
                      <tr
                        onClick={() => setExpandedId(isOpen ? null : r.id)}
                        className={`cursor-pointer transition-colors hover:bg-slate-50 ${
                          r.acimaDoTeto ? 'bg-red-50/40' : ''
                        }`}
                      >
                        <td className="px-3 py-2.5 whitespace-nowrap">
                          <div className="font-mono font-bold text-slate-900">
                            {r.selo} · UH {r.uh}
                          </div>
                          <div className="font-mono text-[10px] text-slate-500">
                            {r.cpf}
                          </div>
                        </td>
                        <td className="px-3 py-2.5 text-slate-800 max-w-[190px]">
                          <div className="truncate font-medium">{r.proprietario}</div>
                          {r.audit.temAlgumErroCalculo && (
                            <span className="mt-0.5 inline-flex items-center gap-1 rounded border border-red-200 bg-red-50 px-1.5 py-0.5 text-[10px] font-semibold text-red-800">
                              <Calculator className="h-3 w-3" />
                              Erro cálculo
                            </span>
                          )}
                        </td>
                        <td className="px-3 py-2.5 whitespace-nowrap">
                          <span
                            className={`inline-flex items-center gap-1 rounded border px-2 py-0.5 text-[11px] font-semibold ${
                              temCer
                                ? 'border-emerald-200 bg-emerald-100 text-emerald-900'
                                : r.audit.omissaoCeramicaWc
                                  ? 'border-amber-300 bg-amber-100 text-amber-950'
                                  : 'border-red-200 bg-red-100 text-red-900'
                            }`}
                          >
                            {temCer
                              ? `Sim${r.audit.ceramicaWcConfiancaPct > 0 ? ` (${r.audit.ceramicaWcConfiancaPct}%)` : ''}`
                              : r.audit.omissaoCeramicaWc
                                ? 'Omitida!'
                                : 'Não'}
                          </span>
                        </td>
                        <td className="px-3 py-2.5 text-right font-mono tabular-nums text-slate-900 whitespace-nowrap">
                          {r.hasPdf ? formatCurrencyBRL(r.valorPdfOriginal) : '—'}
                        </td>
                        <td className="px-3 py-2.5 text-right font-mono tabular-nums text-slate-900 whitespace-nowrap">
                          {r.hasExcel ? formatCurrencyBRL(r.valorExcelOrcado) : '—'}
                        </td>
                        <td
                          className={`px-3 py-2.5 text-right font-mono font-semibold tabular-nums whitespace-nowrap ${
                            !r.hasPdf || !r.hasExcel
                              ? 'text-slate-400'
                              : Math.abs(r.diferencaPdfExcel) <= 0.5
                                ? 'text-emerald-700'
                                : 'text-amber-700'
                          }`}
                        >
                          {r.hasPdf && r.hasExcel
                            ? formatCurrencyBRL(r.diferencaPdfExcel)
                            : '—'}
                        </td>
                        <td className="px-3 py-2.5 text-right font-mono font-bold tabular-nums text-slate-950 whitespace-nowrap">
                          {formatCurrencyBRL(r.valorEstimadoPosAnalise)}
                        </td>
                        <td className="px-3 py-2.5 text-right whitespace-nowrap">
                          <InlinePaidInput
                            value={r.valorPago}
                            onCommit={(nextVal) => handleValorPagoChange(r, nextVal)}
                          />
                        </td>
                        <td className="px-3 py-2.5 text-right font-mono font-semibold tabular-nums text-slate-700 whitespace-nowrap">
                          {formatCurrencyBRL(r.saldoAPagar)}
                        </td>
                        <td className="px-3 py-2.5 text-center whitespace-nowrap">
                          <span
                            className={`inline-block rounded border px-2 py-0.5 text-[10px] font-bold ${risk.cls}`}
                          >
                            {risk.text}
                          </span>
                        </td>
                        <td className="px-3 py-2.5 text-center whitespace-nowrap">
                          <span
                            className={`inline-block rounded px-2 py-0.5 text-[10px] font-bold ${badge.cls}`}
                          >
                            {badge.text}
                          </span>
                        </td>
                        <td className="px-2 py-2.5 text-slate-400">
                          {isOpen ? (
                            <ChevronUp className="h-4 w-4" />
                          ) : (
                            <ChevronDown className="h-4 w-4" />
                          )}
                        </td>
                      </tr>

                      {isOpen && (
                        <tr className="bg-slate-50/90">
                          <td colSpan={12} className="px-4 py-4">
                            <div className="grid gap-4 lg:grid-cols-3">
                              {/* Card 1: Dossiê CPF & Financeiro */}
                              <div className="rounded-lg border border-slate-200 bg-white p-3.5 space-y-1.5">
                                <p className="text-[11px] font-semibold uppercase tracking-wide text-slate-500">
                                  Dossiê CPF & Situação Financeira ({r.matchMethod})
                                </p>
                                <p className="text-xs text-slate-700">
                                  CPF: <strong className="font-mono">{r.cpf}</strong>
                                </p>
                                <p className="text-xs text-slate-700">
                                  Local: {r.municipio} · {r.nucleo}
                                </p>
                                <p className="text-xs text-slate-700">
                                  PDF Original:{' '}
                                  <strong className="font-mono">
                                    {formatCurrencyBRL(r.valorPdfOriginal)}
                                  </strong>{' '}
                                  · Excel:{' '}
                                  <strong className="font-mono">
                                    {formatCurrencyBRL(r.valorExcelOrcado)}
                                  </strong>
                                </p>
                                <p className="text-xs text-slate-700">
                                  Valor Pago:{' '}
                                  <strong className="font-mono text-emerald-800">
                                    {formatCurrencyBRL(r.valorPago)}
                                  </strong>{' '}
                                  · Saldo a Pagar:{' '}
                                  <strong className="font-mono">
                                    {formatCurrencyBRL(r.saldoAPagar)}
                                  </strong>
                                </p>
                                <p className="text-xs text-slate-700">
                                  Acrésc. WC:{' '}
                                  <strong className="font-mono text-blue-900">
                                    +{formatCurrencyBRL(r.acrescimoWcEstimado)}
                                  </strong>{' '}
                                  · Fios:{' '}
                                  <strong className="font-mono text-blue-900">
                                    +{formatCurrencyBRL(r.ajusteFiosLiquido)}
                                  </strong>
                                </p>
                                <div className="pt-1 flex items-center gap-1.5 text-xs font-semibold">
                                  {r.acimaDoTeto ? (
                                    <>
                                      <AlertTriangle className="h-4 w-4 text-red-700" />
                                      <span className="text-red-700">
                                        Acima do teto em {formatCurrencyBRL(Math.abs(r.saldoTeto))}
                                      </span>
                                    </>
                                  ) : (
                                    <>
                                      <CheckCircle2 className="h-4 w-4 text-emerald-700" />
                                      <span className="text-emerald-800">
                                        Folga no teto: {formatCurrencyBRL(r.saldoTeto)}
                                      </span>
                                    </>
                                  )}
                                </div>
                              </div>

                              {/* Card 2: Auditoria de Cálculos e Divergências Item-a-Item */}
                              <div className="rounded-lg border border-slate-200 bg-white p-3.5 space-y-2">
                                <p className="text-[11px] font-semibold uppercase tracking-wide text-slate-500">
                                  Auditoria de Cálculos (Qtd × Unit) & Itens
                                </p>
                                {r.audit.calculoPdf?.temErro ||
                                r.audit.calculoExcel?.temErro ? (
                                  <div className="rounded border border-red-200 bg-red-50 p-2 text-[11px] text-red-900 space-y-1">
                                    {r.audit.calculoPdf?.temErro && (
                                      <p className="flex items-start gap-1">
                                        <ShieldAlert className="mt-0.5 h-3.5 w-3.5 shrink-0" />
                                        <span>
                                          <strong>PDF:</strong>{' '}
                                          {r.audit.calculoPdf.errosLinha.length} linha(s) com Qtd×Unit ≠ Total · soma real{' '}
                                          <span className="font-mono">
                                            {formatCurrencyBRL(r.audit.calculoPdf.somaRealItens)}
                                          </span>{' '}
                                          (dif. cabeçalho:{' '}
                                          <span className="font-mono">
                                            {formatCurrencyBRL(r.audit.calculoPdf.erroSomaHeader)}
                                          </span>)
                                        </span>
                                      </p>
                                    )}
                                    {r.audit.calculoExcel?.temErro && (
                                      <p className="flex items-start gap-1">
                                        <ShieldAlert className="mt-0.5 h-3.5 w-3.5 shrink-0" />
                                        <span>
                                          <strong>Excel OS:</strong>{' '}
                                          {r.audit.calculoExcel.errosLinha.length} linha(s) com erro · soma real{' '}
                                          <span className="font-mono">
                                            {formatCurrencyBRL(r.audit.calculoExcel.somaRealItens)}
                                          </span>
                                        </span>
                                      </p>
                                    )}
                                  </div>
                                ) : (
                                  <p className="text-xs text-emerald-800 font-medium">
                                    Nenhum erro de multiplicação detectado nas linhas importadas.
                                  </p>
                                )}

                                {r.audit.divergenciasItens.length > 0 ? (
                                  <div className="max-h-28 overflow-auto space-y-1 text-[11px]">
                                    <p className="font-semibold text-slate-600">
                                      Maiores divergências PDF × Excel ({r.audit.divergenciasItens.length}):
                                    </p>
                                    {r.audit.divergenciasItens.slice(0, 6).map((d, i) => (
                                      <div
                                        key={i}
                                        className="flex items-center justify-between gap-2 border-b border-slate-100 pb-0.5"
                                      >
                                        <span className="truncate text-slate-700">
                                          <span className="font-mono text-[10px] text-slate-500">
                                            {d.codigoSinapi}
                                          </span>{' '}
                                          {d.descricao}
                                        </span>
                                        <span className="font-mono font-semibold text-amber-800 whitespace-nowrap">
                                          {d.tipo === 'so_pdf'
                                            ? 'Só PDF'
                                            : d.tipo === 'so_excel'
                                              ? 'Só XLS'
                                              : formatCurrencyBRL(d.diferencaTotal)}
                                        </span>
                                      </div>
                                    ))}
                                  </div>
                                ) : (
                                  <p className="text-[11px] text-slate-500">
                                    Importe a pasta de planilhas Excel OS individuais para comparar item a item com o PDF.
                                  </p>
                                )}
                              </div>

                              {/* Card 3: Serviços Principais & Inferência de Cerâmica */}
                              <div className="rounded-lg border border-slate-200 bg-white p-3.5 space-y-2">
                                <p className="text-[11px] font-semibold uppercase tracking-wide text-slate-500">
                                  Serviços Principais & Local da Cerâmica
                                </p>
                                {r.audit.categorias.length > 0 ? (
                                  <div className="flex flex-wrap gap-1.5">
                                    {r.audit.categorias.map((c) => {
                                      const meta = OS_SERVICE_META[c.category];
                                      return (
                                        <span
                                          key={c.category}
                                          className={`inline-flex items-center gap-1 rounded border px-2 py-0.5 text-[10px] font-semibold ${meta.colorClass}`}
                                          title={c.justificativaTop || `${c.count} item(ns)`}
                                        >
                                          <span>{meta.shortLabel}:</span>
                                          <span className="font-mono">
                                            {formatCurrencyBRL(c.totalValor)}
                                          </span>
                                          {c.confiancaMedia ? (
                                            <span className="opacity-75">
                                              ({c.confiancaMedia}%)
                                            </span>
                                          ) : null}
                                        </span>
                                      );
                                    })}
                                  </div>
                                ) : (
                                  <p className="text-xs text-slate-500">
                                    Sem itens discriminados para classificar.
                                  </p>
                                )}
                                {r.audit.ceramicaWcJustificativa && (
                                  <p className="text-[11px] text-emerald-800 bg-emerald-50 border border-emerald-200 rounded px-2 py-1">
                                    <strong>Cerâm. WC ({r.audit.ceramicaWcConfiancaPct}%):</strong>{' '}
                                    {r.audit.ceramicaWcJustificativa}
                                  </p>
                                )}
                                {r.audit.omissaoCeramicaWc && (
                                  <p className="text-[11px] text-amber-900 bg-amber-50 border border-amber-200 rounded px-2 py-1">
                                    <strong>Omissão crítica:</strong> Cerâmica WC não encontrada — acréscimo estimado de{' '}
                                    <span className="font-mono font-bold">
                                      {formatCurrencyBRL(r.audit.custoCeramicaWcEstimado)}
                                    </span>.
                                  </p>
                                )}
                              </div>
                            </div>

                            {/* Auditoria da Parte Elétrica */}
                            {(r.audit.eletrica.totalItens > 0 || r.audit.eletrica.temProblema) && (
                              <div className="mt-3 rounded-lg border border-slate-200 bg-white p-3.5">
                                <div className="flex flex-wrap items-center justify-between gap-2">
                                  <div className="flex items-center gap-2">
                                    <Zap className="h-4 w-4 text-amber-500" />
                                    <p className="text-[11px] font-semibold uppercase tracking-wide text-slate-700">
                                      Auditoria da Parte Elétrica
                                    </p>
                                  </div>
                                  <p className="font-mono text-[11px] text-slate-600 tabular-nums">
                                    1,5mm²: <strong>{r.audit.eletrica.metrosCabo15} m</strong> · 2,5mm²:{' '}
                                    <strong>{r.audit.eletrica.metrosCabo25} m</strong> · 4,0/6,0mm²:{' '}
                                    <strong>{r.audit.eletrica.metrosCabo40Plus} m</strong> · Total:{' '}
                                    <strong>{formatCurrencyBRL(r.audit.eletrica.valorTotal)}</strong>
                                  </p>
                                </div>
                                {r.audit.eletrica.alertas.length > 0 ? (
                                  <div className="mt-2.5 grid gap-2 sm:grid-cols-2">
                                    {r.audit.eletrica.alertas.map((al, i) => (
                                      <div
                                        key={i}
                                        className={`rounded-lg border px-2.5 py-2 text-[11px] ${
                                          al.severidade === 'critico'
                                            ? 'border-rose-200 bg-rose-50 text-rose-900'
                                            : 'border-amber-200 bg-amber-50 text-amber-900'
                                        }`}
                                      >
                                        <p className="font-semibold">{al.titulo}</p>
                                        <p className="mt-0.5 opacity-90">{al.detalhe}</p>
                                      </div>
                                    ))}
                                  </div>
                                ) : (
                                  <p className="mt-2 text-[11px] text-emerald-700">
                                    Nenhum erro ou inconsistência elétrica detectada nos itens desta OS.
                                  </p>
                                )}
                              </div>
                            )}

                            <div className="mt-3 flex flex-wrap gap-2">
                              {r.morarBemUnit && (
                                <>
                                  <button
                                    type="button"
                                    onClick={() => onOpenMorarBem(r.morarBemUnit!)}
                                    className="inline-flex items-center gap-1.5 rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-xs font-semibold text-slate-800 hover:bg-slate-100"
                                  >
                                    <FileUp className="h-3.5 w-3.5" />
                                    <span>Abrir Laudo / Croqui</span>
                                  </button>
                                  <button
                                    type="button"
                                    onClick={() => onOpenFios(r.morarBemUnit!)}
                                    className="inline-flex items-center gap-1.5 rounded-lg border border-blue-200 bg-blue-50 px-3 py-1.5 text-xs font-semibold text-blue-900 hover:bg-blue-100"
                                  >
                                    <Ruler className="h-3.5 w-3.5" />
                                    <span>Ajustar Fiações</span>
                                  </button>
                                </>
                              )}
                              <button
                                type="button"
                                onClick={onOpenWc}
                                className="inline-flex items-center gap-1.5 rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-xs font-semibold text-slate-800 hover:bg-slate-100"
                              >
                                <Bath className="h-3.5 w-3.5" />
                                <span>Ir para Pesquisa WC</span>
                              </button>
                            </div>
                          </td>
                        </tr>
                      )}
                    </React.Fragment>
                  );
                })}
              </tbody>
            </table>
          </div>
        </div>
      )}
    </div>
  );
};

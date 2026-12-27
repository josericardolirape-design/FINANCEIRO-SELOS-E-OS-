import React, { useMemo, useRef, useState } from 'react';
import {
  FileSpreadsheet,
  FileUp,
  FolderUp,
  Search,
  CheckCircle2,
  AlertTriangle,
  Upload,
  FileText,
  Layers,
  ArrowRight,
} from 'lucide-react';
import type {
  AppDatabase,
  MorarBemUnit,
  SelosRecord,
  SinapiPriceEntry,
} from '../types';
import { formatCurrencyBRL } from '../lib/db';
import {
  FOLDER_INPUT_ATTRS,
  isExcelOrCsvFile,
  isPdfFile,
  separarArquivosPorTipo,
} from '../lib/fileCollector';
import { importarPlanilhaSelos } from '../lib/selosEngine';
import {
  formatarSeloUhCodigo,
  processarLaudoPdf,
} from '../lib/morarBemEngine';
import { mesclarPrecosNoBancoPorSelo } from '../lib/sinapiDictionary';
import { importarOsExcelIndividual } from '../lib/osAuditEngine';
import { MorarBemView } from './MorarBemView';
import { SelosView } from './SelosView';

export type BibliotecaTab = 'uploads' | 'laudos' | 'selos';

interface BibliotecaViewProps {
  db: AppDatabase;
  initialTab?: BibliotecaTab;
  onUpdateUnits: (next: MorarBemUnit[]) => void;
  onUpdateSelosRecords: (next: SelosRecord[]) => void;
  onUpdateSinapi: (next: Record<string, SinapiPriceEntry>) => void;
  onUpdateSinapiPorSelo: (
    next: Record<string, Record<string, SinapiPriceEntry>>
  ) => void;
  onBatchImport: (payload: {
    selosRecords: SelosRecord[];
    morarBemUnits: MorarBemUnit[];
    sinapiBanco: Record<string, SinapiPriceEntry>;
    sinapiPorSelo: Record<string, Record<string, SinapiPriceEntry>>;
  }) => void;
  onSendToWireCalc: (unit: MorarBemUnit) => void;
  onLinkToSelos: (unit: MorarBemUnit) => void;
  onGoToAudit: () => void;
  onToast: (msg: string, tone?: 'ok' | 'err' | 'info') => void;
}

export const BibliotecaView: React.FC<BibliotecaViewProps> = ({
  db,
  initialTab = 'uploads',
  onUpdateUnits,
  onUpdateSelosRecords,
  onUpdateSinapi,
  onUpdateSinapiPorSelo,
  onBatchImport,
  onSendToWireCalc,
  onLinkToSelos,
  onGoToAudit,
  onToast,
}) => {
  const [tab, setTab] = useState<BibliotecaTab>(initialTab);
  React.useEffect(() => {
    setTab(initialTab);
  }, [initialTab]);

  const pdfRef = useRef<HTMLInputElement>(null);
  const osExcelFolderRef = useRef<HTMLInputElement>(null);
  const selosExcelRef = useRef<HTMLInputElement>(null);
  const mixedFolderRef = useRef<HTMLInputElement>(null);

  const [busyLabel, setBusyLabel] = useState<string | null>(null);
  const [isDragging, setIsDragging] = useState(false);
  const [search, setSearch] = useState('');

  const handleImportPdfs = async (files: File[]) => {
    const pdfs = files.filter(isPdfFile);
    if (pdfs.length === 0) {
      onToast('Nenhum arquivo PDF válido encontrado.', 'info');
      return;
    }
    setBusyLabel(`Lendo PDF 1/${pdfs.length}...`);
    const nextUnits: MorarBemUnit[] = [];
    const nextBanco: Record<string, SinapiPriceEntry> = { ...db.sinapiBanco };
    let nextPorSelo: Record<string, Record<string, SinapiPriceEntry>> = {
      ...(db.sinapiPorSelo || {}),
    };
    let ok = 0;
    let fail = 0;

    try {
      for (let i = 0; i < pdfs.length; i++) {
        const f = pdfs[i];
        setBusyLabel(`PDF ${i + 1}/${pdfs.length}: ${f.name}`);
        try {
          const { unit, seloChave, novosPrecos } = await processarLaudoPdf(
            f,
            nextBanco,
            nextPorSelo
          );
          nextUnits.push(unit);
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
          ok += 1;
        } catch {
          fail += 1;
        }
      }

      if (nextUnits.length > 0) {
        onBatchImport({
          selosRecords: [],
          morarBemUnits: nextUnits,
          sinapiBanco: nextBanco,
          sinapiPorSelo: nextPorSelo,
        });
        onToast(
          `${ok} laudo(s) PDF importado(s)${fail > 0 ? ` · ${fail} erro(s)` : ''}.`,
          'ok'
        );
      } else {
        onToast('Não foi possível extrair dados dos PDFs selecionados.', 'err');
      }
    } finally {
      setBusyLabel(null);
    }
  };

  const handleImportOsExcelFolder = async (files: File[]) => {
    const xlsFiles = files.filter(isExcelOrCsvFile);
    if (xlsFiles.length === 0) {
      onToast('Nenhuma planilha Excel/CSV encontrada.', 'info');
      return;
    }

    setBusyLabel(`Auditando OS 1/${xlsFiles.length}...`);
    const nextUnits = db.morarBemUnits.map((u) => ({ ...u }));
    let nextPorSelo = { ...(db.sinapiPorSelo || {}) };
    let matched = 0;
    let errosCalc = 0;
    let comCeramica = 0;
    let changed = false;

    try {
      for (let i = 0; i < xlsFiles.length; i++) {
        const f = xlsFiles[i];
        setBusyLabel(`OS Excel ${i + 1}/${xlsFiles.length}: ${f.name}`);
        try {
          const { snapshot, wcAnalysis, sinapiEntries } =
            await importarOsExcelIndividual(f);
          if (Math.abs(snapshot.erroSoma) > 0.5) errosCalc += 1;
          if (wcAnalysis.temCeramicaWc) comCeramica += 1;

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
            nextUnits[idx] = {
              ...nextUnits[idx],
              osExcelSnapshot: snapshot,
              wcAnaliseExcel: wcAnalysis,
              updatedAt: new Date().toISOString(),
            };
            const seloKey =
              nextUnits[idx].cabecalho.selo ||
              nextUnits[idx].cabecalho.quadra ||
              snapshot.seloUh ||
              'GERAL';
            if (sinapiEntries.length > 0) {
              nextPorSelo = mesclarPrecosNoBancoPorSelo(
                nextPorSelo,
                seloKey,
                sinapiEntries
              );
            }
            matched += 1;
            changed = true;
          } else if (sinapiEntries.length > 0 && snapshot.seloUh) {
            nextPorSelo = mesclarPrecosNoBancoPorSelo(
              nextPorSelo,
              snapshot.seloUh,
              sinapiEntries
            );
            changed = true;
          }
        } catch {
          // Ignora arquivo inválido na pasta
        }
      }

      if (changed) {
        onUpdateUnits(nextUnits);
        onUpdateSinapiPorSelo(nextPorSelo);
      }
      onToast(
        `${xlsFiles.length} OS Excel auditada(s): ${matched} vinculada(s) por CPF/Selo · ${errosCalc} erro(s) de soma · ${comCeramica} com cerâmica WC.`,
        matched > 0 ? 'ok' : 'info'
      );
    } finally {
      setBusyLabel(null);
    }
  };

  const handleImportSelosExcel = async (files: File[]) => {
    const xlsFiles = files.filter(isExcelOrCsvFile);
    if (xlsFiles.length === 0) {
      onToast('Nenhuma planilha Excel/CSV selecionada.', 'info');
      return;
    }

    setBusyLabel(`Lendo planilha 1/${xlsFiles.length}...`);
    const newSelos: SelosRecord[] = [];
    let ok = 0;
    let fail = 0;

    try {
      for (let i = 0; i < xlsFiles.length; i++) {
        const f = xlsFiles[i];
        setBusyLabel(`Planilha ${i + 1}/${xlsFiles.length}: ${f.name}`);
        try {
          const res = await importarPlanilhaSelos(f);
          if (res.records.length > 0) {
            newSelos.push(...res.records);
            ok += 1;
          }
        } catch {
          fail += 1;
        }
      }

      if (newSelos.length > 0) {
        onBatchImport({
          selosRecords: newSelos,
          morarBemUnits: [],
          sinapiBanco: db.sinapiBanco,
          sinapiPorSelo: db.sinapiPorSelo || {},
        });
        onToast(
          `${ok} planilha(s) Selos importada(s) (${newSelos.length} registro(s))${fail > 0 ? ` · ${fail} erro(s)` : ''}.`,
          'ok'
        );
      } else {
        onToast('Nenhum registro válido encontrado nas planilhas.', 'err');
      }
    } finally {
      setBusyLabel(null);
    }
  };

  const handleMixedDropOrPick = async (rawFiles: File[]) => {
    const { excelFiles, pdfFiles, ignoredCount } = separarArquivosPorTipo(rawFiles);
    if (excelFiles.length === 0 && pdfFiles.length === 0) {
      onToast('Nenhum arquivo Excel (.xlsx, .xls, .csv) ou PDF encontrado.', 'info');
      return;
    }
    if (pdfFiles.length > 0) {
      await handleImportPdfs(pdfFiles);
    }
    if (excelFiles.length > 0) {
      // Arquivos individuais de OS costumam ter nomes mais longos ou prefixo QAC/QB/OS;
      // se o usuário soltou em lote, processamos como OS Excel quando houver muitos arquivos.
      if (excelFiles.length >= 3) {
        await handleImportOsExcelFolder(excelFiles);
      } else {
        await handleImportSelosExcel(excelFiles);
      }
    }
    if (ignoredCount > 0) {
      onToast(`${ignoredCount} arquivo(s) não suportado(s) ignorado(s).`, 'info');
    }
  };

  const stats = useMemo(() => {
    const totalPdfs = db.morarBemUnits.length;
    const comOsExcel = db.morarBemUnits.filter((u) => Boolean(u.osExcelSnapshot)).length;
    const comErroSoma = db.morarBemUnits.filter(
      (u) => u.osExcelSnapshot && Math.abs(u.osExcelSnapshot.erroSoma) > 0.5
    ).length;
    const totalSelos = db.selosRecords.length;
    const selosComPreco = Object.keys(db.sinapiPorSelo || {}).length;
    return { totalPdfs, comOsExcel, comErroSoma, totalSelos, selosComPreco };
  }, [db.morarBemUnits, db.selosRecords, db.sinapiPorSelo]);

  const filteredUnits = useMemo(() => {
    const q = search.trim().toLowerCase();
    const qDigits = q.replace(/\D/g, '');
    return db.morarBemUnits.filter((u) => {
      if (!q) return true;
      if (qDigits.length >= 4 && (u.cabecalho.cpfLimpo || '').includes(qDigits)) {
        return true;
      }
      return [
        u.cabecalho.selo,
        u.cabecalho.unidadeHabitacional,
        u.cabecalho.proprietario,
        u.cabecalho.cpf,
        u.nomeArquivoPdf,
        u.osExcelSnapshot?.arquivo || '',
      ]
        .join(' ')
        .toLowerCase()
        .includes(q);
    });
  }, [db.morarBemUnits, search]);

  return (
    <div className="space-y-6">
      <div className="flex flex-col gap-4 lg:flex-row lg:items-end lg:justify-between">
        <div>
          <p className="text-xs font-medium text-slate-500">
            Central única de entrada · PDFs de OS · Planilhas Excel individuais · Planilha consolidada Selos
          </p>
          <h1 className="mt-1 text-2xl font-bold tracking-tight text-slate-950">
            Biblioteca de Arquivos & Laudos
          </h1>
        </div>

        {/* Sub-abas da Biblioteca */}
        <div className="flex items-center gap-1 rounded-xl border border-slate-200 bg-white p-1 shadow-xs self-start lg:self-auto">
          {(
            [
              ['uploads', 'Uploads & Arquivos', Upload],
              ['laudos', `Laudos & Croquis (${db.morarBemUnits.length})`, FileText],
              ['selos', `Planilha Selos (${db.selosRecords.length})`, FileSpreadsheet],
            ] as Array<[BibliotecaTab, string, React.FC<{ className?: string }>]>
          ).map(([id, label, Icon]) => (
            <button
              key={id}
              type="button"
              onClick={() => setTab(id)}
              className={`inline-flex min-h-[36px] items-center gap-1.5 rounded-lg px-3 text-xs font-semibold transition-colors whitespace-nowrap ${
                tab === id
                  ? 'bg-[#0f1c3f] text-white shadow-xs'
                  : 'text-slate-600 hover:bg-slate-100 hover:text-slate-950'
              }`}
            >
              <Icon className="h-3.5 w-3.5 shrink-0" />
              <span>{label}</span>
            </button>
          ))}
        </div>
      </div>

      {tab === 'uploads' && (
        <div className="space-y-6">
          {/* Hidden inputs */}
          <input
            ref={pdfRef}
            type="file"
            accept=".pdf,application/pdf"
            multiple
            className="hidden"
            onChange={(e) => {
              const files = Array.from(e.target.files || []);
              e.target.value = '';
              if (files.length > 0) void handleImportPdfs(files);
            }}
          />
          <input
            ref={osExcelFolderRef}
            type="file"
            accept=".xlsx,.xls,.csv"
            multiple
            className="hidden"
            onChange={(e) => {
              const files = Array.from(e.target.files || []);
              e.target.value = '';
              if (files.length > 0) void handleImportOsExcelFolder(files);
            }}
            {...(FOLDER_INPUT_ATTRS as React.InputHTMLAttributes<HTMLInputElement>)}
          />
          <input
            ref={selosExcelRef}
            type="file"
            accept=".xlsx,.xls,.csv"
            multiple
            className="hidden"
            onChange={(e) => {
              const files = Array.from(e.target.files || []);
              e.target.value = '';
              if (files.length > 0) void handleImportSelosExcel(files);
            }}
          />
          <input
            ref={mixedFolderRef}
            type="file"
            accept=".pdf,.xlsx,.xls,.csv"
            multiple
            className="hidden"
            onChange={(e) => {
              const files = Array.from(e.target.files || []);
              e.target.value = '';
              if (files.length > 0) void handleMixedDropOrPick(files);
            }}
            {...(FOLDER_INPUT_ATTRS as React.InputHTMLAttributes<HTMLInputElement>)}
          />

          {/* 3 Cartões claros de Upload */}
          <div className="grid gap-4 md:grid-cols-3">
            <div className="flex flex-col justify-between rounded-2xl border border-slate-200/90 border-t-4 border-t-[#0f1c3f] bg-white p-5 shadow-xs">
              <div>
                <div className="flex h-10 w-10 items-center justify-center rounded-xl bg-blue-50 text-blue-900">
                  <FileUp className="h-5 w-5" />
                </div>
                <h2 className="mt-4 text-sm font-bold text-slate-950">
                  1. Laudos OS em PDF
                </h2>
                <p className="mt-1 text-xs leading-relaxed text-slate-600">
                  Extrai CPF, selo, todos os serviços discriminados, croqui com dimensões e preços unitários SINAPI do selo.
                </p>
              </div>
              <button
                type="button"
                disabled={Boolean(busyLabel)}
                onClick={() => pdfRef.current?.click()}
                className="mt-5 inline-flex min-h-[40px] w-full items-center justify-center gap-2 rounded-xl bg-[#0f1c3f] px-4 text-xs font-semibold text-white transition-colors hover:bg-blue-900 disabled:opacity-60"
              >
                <FileUp className="h-4 w-4" />
                <span>Enviar PDFs de OS</span>
              </button>
            </div>

            <div className="flex flex-col justify-between rounded-2xl border border-slate-200/90 border-t-4 border-t-emerald-600 bg-white p-5 shadow-xs">
              <div>
                <div className="flex h-10 w-10 items-center justify-center rounded-xl bg-emerald-50 text-emerald-700">
                  <FolderUp className="h-5 w-5" />
                </div>
                <h2 className="mt-4 text-sm font-bold text-slate-950">
                  2. Planilhas OS em Excel (Pasta)
                </h2>
                <p className="mt-1 text-xs leading-relaxed text-slate-600">
                  Lê centenas de planilhas individuais de OS para cruzar item a item com o PDF, achar erros de cálculo, elétrica e cerâmica do WC.
                </p>
              </div>
              <button
                type="button"
                disabled={Boolean(busyLabel)}
                onClick={() => osExcelFolderRef.current?.click()}
                className="mt-5 inline-flex min-h-[40px] w-full items-center justify-center gap-2 rounded-xl bg-emerald-700 px-4 text-xs font-semibold text-white transition-colors hover:bg-emerald-800 disabled:opacity-60"
              >
                <FolderUp className="h-4 w-4" />
                <span>Importar Pasta OS Excel</span>
              </button>
            </div>

            <div className="flex flex-col justify-between rounded-2xl border border-slate-200/90 border-t-4 border-t-amber-500 bg-white p-5 shadow-xs">
              <div>
                <div className="flex h-10 w-10 items-center justify-center rounded-xl bg-amber-50 text-amber-700">
                  <FileSpreadsheet className="h-5 w-5" />
                </div>
                <h2 className="mt-4 text-sm font-bold text-slate-950">
                  3. Planilha Consolidada Selos
                </h2>
                <p className="mt-1 text-xs leading-relaxed text-slate-600">
                  Importa o resumo financeiro geral (Excel ou CSV) com municípios, núcleos, valores orçados, medidos e pagos.
                </p>
              </div>
              <button
                type="button"
                disabled={Boolean(busyLabel)}
                onClick={() => selosExcelRef.current?.click()}
                className="mt-5 inline-flex min-h-[40px] w-full items-center justify-center gap-2 rounded-xl border border-amber-300 bg-amber-50 px-4 text-xs font-semibold text-amber-900 transition-colors hover:bg-amber-100 disabled:opacity-60"
              >
                <FileSpreadsheet className="h-4 w-4" />
                <span>Importar Excel Selos</span>
              </button>
            </div>
          </div>

          {/* Área Drag & Drop mista */}
          <div
            onDragOver={(e) => {
              e.preventDefault();
              setIsDragging(true);
            }}
            onDragLeave={() => setIsDragging(false)}
            onDrop={(e) => {
              e.preventDefault();
              setIsDragging(false);
              const files = Array.from(e.dataTransfer.files || []);
              if (files.length > 0) void handleMixedDropOrPick(files);
            }}
            className={`flex flex-col items-center justify-center gap-2 rounded-2xl border-2 border-dashed p-6 text-center transition-colors ${
              isDragging
                ? 'border-blue-600 bg-blue-50/70'
                : 'border-slate-300 bg-white/80 hover:border-blue-400'
            }`}
          >
            <Layers className="h-6 w-6 text-blue-900" />
            <p className="text-sm font-semibold text-slate-900">
              {busyLabel ? busyLabel : 'Arraste uma pasta ou vários arquivos PDF/Excel aqui'}
            </p>
            <p className="text-xs text-slate-500">
              Os arquivos são identificados automaticamente por extensão e vinculados pelo CPF / Selo.
            </p>
            {!busyLabel && (
              <button
                type="button"
                onClick={() => mixedFolderRef.current?.click()}
                className="mt-1 text-xs font-semibold text-blue-900 underline-offset-4 hover:underline"
              >
                Ou selecione uma pasta mista no computador
              </button>
            )}
          </div>

          {/* KPIs do Acervo */}
          <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
            <div className="rounded-2xl border border-slate-200/90 bg-white p-4 shadow-xs">
              <p className="text-xs font-medium text-slate-500">Laudos OS (PDF)</p>
              <p className="mt-1 font-mono text-xl font-bold text-slate-950 tabular-nums">
                {stats.totalPdfs}
              </p>
              <p className="mt-0.5 text-[11px] text-slate-500">
                {stats.selosComPreco} selo(s) com banco unitário
              </p>
            </div>
            <div className="rounded-2xl border border-slate-200/90 bg-white p-4 shadow-xs">
              <p className="text-xs font-medium text-slate-500">OS Excel Vinculadas</p>
              <p className="mt-1 font-mono text-xl font-bold text-emerald-800 tabular-nums">
                {stats.comOsExcel} / {stats.totalPdfs}
              </p>
              <p className="mt-0.5 text-[11px] text-slate-500">
                {stats.comErroSoma} com erro de soma detectado
              </p>
            </div>
            <div className="rounded-2xl border border-slate-200/90 bg-white p-4 shadow-xs">
              <p className="text-xs font-medium text-slate-500">Registros Consolidados</p>
              <p className="mt-1 font-mono text-xl font-bold text-slate-950 tabular-nums">
                {stats.totalSelos}
              </p>
              <p className="mt-0.5 text-[11px] text-slate-500">
                Planilha Valores Selos
              </p>
            </div>
            <button
              type="button"
              onClick={onGoToAudit}
              className="group flex flex-col justify-between rounded-2xl border border-blue-200 bg-[#0f1c3f] p-4 text-left text-white shadow-xs transition-colors hover:bg-blue-950"
            >
              <p className="text-xs font-medium text-blue-200">Próximo passo</p>
              <div className="mt-2 flex items-center justify-between gap-2">
                <span className="text-sm font-bold">Ir para Auditoria OS</span>
                <ArrowRight className="h-4 w-4 transition-transform group-hover:translate-x-0.5" />
              </div>
            </button>
          </div>

          {/* Acervo indexado por CPF */}
          {db.morarBemUnits.length > 0 && (
            <div className="overflow-hidden rounded-2xl border border-slate-200/90 bg-white shadow-xs">
              <div className="flex flex-col gap-3 border-b border-slate-200 p-4 sm:flex-row sm:items-center sm:justify-between">
                <h3 className="text-sm font-bold text-slate-950">
                  Documentos indexados por CPF ({filteredUnits.length})
                </h3>
                <div className="relative w-full sm:max-w-xs">
                  <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" />
                  <input
                    type="text"
                    value={search}
                    onChange={(e) => setSearch(e.target.value)}
                    placeholder="Buscar CPF, selo ou arquivo..."
                    className="min-h-[36px] w-full rounded-lg border border-slate-300 bg-slate-50 pl-9 pr-3 text-xs text-slate-900 focus:border-blue-700 focus:bg-white focus:outline-none"
                  />
                </div>
              </div>
              <div className="overflow-x-auto">
                <table className="w-full min-w-[780px] border-collapse text-xs">
                  <thead>
                    <tr className="bg-[#0f1c3f] text-left font-semibold text-white">
                      <th className="px-3.5 py-3">Selo / CPF</th>
                      <th className="px-3 py-3">Beneficiário</th>
                      <th className="px-3 py-3">PDF</th>
                      <th className="px-3 py-3">OS Excel</th>
                      <th className="px-3 py-3 text-right">Valor PDF</th>
                      <th className="px-3 py-3 text-right">Valor Excel</th>
                      <th className="px-3 py-3 text-right">Ação</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100">
                    {filteredUnits.slice(0, 120).map((u) => {
                      const hasXls = Boolean(u.osExcelSnapshot);
                      const erroSoma =
                        u.osExcelSnapshot && Math.abs(u.osExcelSnapshot.erroSoma) > 0.5;
                      return (
                        <tr key={u.id} className="hover:bg-blue-50/40">
                          <td className="px-3.5 py-2.5">
                            <p className="font-mono font-bold text-slate-900">
                              {u.cabecalho.selo || '—'} · UH {u.cabecalho.unidadeHabitacional || '—'}
                            </p>
                            <p className="font-mono text-[10px] text-slate-500">
                              {u.cabecalho.cpf || 'CPF não lido'}
                            </p>
                          </td>
                          <td className="px-3 py-2.5 font-medium text-slate-800">
                            {u.cabecalho.proprietario || '—'}
                          </td>
                          <td className="px-3 py-2.5 text-slate-600">
                            <span className="inline-flex items-center gap-1 text-emerald-700 font-semibold">
                              <CheckCircle2 className="h-3.5 w-3.5" />
                              {u.itens.length} itens
                            </span>
                          </td>
                          <td className="px-3 py-2.5">
                            {hasXls ? (
                              erroSoma ? (
                                <span className="inline-flex items-center gap-1 font-semibold text-amber-800">
                                  <AlertTriangle className="h-3.5 w-3.5" />
                                  Erro soma
                                </span>
                              ) : (
                                <span className="inline-flex items-center gap-1 font-semibold text-emerald-700">
                                  <CheckCircle2 className="h-3.5 w-3.5" />
                                  Vinculada
                                </span>
                              )
                            ) : (
                              <span className="text-slate-400">Pendente</span>
                            )}
                          </td>
                          <td className="px-3 py-2.5 text-right font-mono tabular-nums text-slate-900">
                            {formatCurrencyBRL(u.valorOriginal)}
                          </td>
                          <td className="px-3 py-2.5 text-right font-mono tabular-nums text-slate-700">
                            {u.osExcelSnapshot
                              ? formatCurrencyBRL(u.osExcelSnapshot.totalCalculado)
                              : '—'}
                          </td>
                          <td className="px-3 py-2.5 text-right">
                            <button
                              type="button"
                              onClick={() => setTab('laudos')}
                              className="rounded-lg border border-slate-300 bg-white px-2.5 py-1 text-[11px] font-semibold text-slate-700 hover:bg-slate-100"
                            >
                              Ver Laudo
                            </button>
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
              {filteredUnits.length > 120 && (
                <p className="border-t border-slate-100 px-4 py-2 text-[11px] text-slate-500">
                  Mostrando 120 de {filteredUnits.length} unidades. Use a busca por CPF para filtrar rapidamente.
                </p>
              )}
            </div>
          )}
        </div>
      )}

      {tab === 'laudos' && (
        <MorarBemView
          units={db.morarBemUnits}
          sinapiBanco={db.sinapiBanco}
          sinapiPorSelo={db.sinapiPorSelo}
          onChangeUnits={onUpdateUnits}
          onUpdateSinapi={onUpdateSinapi}
          onUpdateSinapiPorSelo={onUpdateSinapiPorSelo}
          onSendToWireCalc={onSendToWireCalc}
          onLinkToSelos={onLinkToSelos}
          onToast={onToast}
        />
      )}

      {tab === 'selos' && (
        <SelosView
          records={db.selosRecords}
          onChange={onUpdateSelosRecords}
          onToast={onToast}
        />
      )}
    </div>
  );
};

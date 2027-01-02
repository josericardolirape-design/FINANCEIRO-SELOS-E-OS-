import React, { useMemo, useRef, useState } from 'react';
import * as XLSX from 'xlsx';
import {
  Upload,
  Search,
  Download,
  CheckCircle2,
  AlertTriangle,
  Clock,
  FileSearch,
  X,
  FolderOpen,
  FileSpreadsheet,
  Link2,
} from 'lucide-react';
import type {
  AppDatabase,
  MorarBemUnit,
  OsExcelSnapshot,
  SinapiPriceEntry,
  WcExcelAnalysis,
} from '../types';
import { formatCurrencyBRL, uid } from '../lib/db';
import {
  buildPreExecAudit,
  normalizarCpf11,
  PLANILHA_DESATUALIZADA_MSG,
  PLANILHA_DESATUALIZADA_TAG,
  PRE_EXEC_TOLERANCIA,
  type PreExecAuditRow,
  type PreExecStatus,
} from '../lib/preExecAudit';
import {
  coletarArquivosDoDrop,
  filtrarArquivosDuplicados,
  FOLDER_INPUT_ATTRS,
  normalizarNomeBaseArquivo,
  separarArquivosPorTipo,
} from '../lib/fileCollector';
import {
  formatarCpf,
  formatarSeloUhCodigo,
  limparNomeTitular,
  processarLaudoPdf,
} from '../lib/morarBemEngine';
import {
  extrairOsExcelPorCpf,
  importarOsExcelIndividual,
} from '../lib/osAuditEngine';
import {
  criarAmbientesPadraoUh,
  mesclarPrecosNoBancoPorSelo,
} from '../lib/sinapiDictionary';
import { AuditoriaAvancadaDrawer } from './AuditoriaAvancadaDrawer';

interface PainelFinanceiroViewProps {
  db: AppDatabase;
  onUpdateTeto: (nextTeto: number) => void;
  onBatchImport: (payload: {
    morarBemUnits: MorarBemUnit[];
    sinapiBanco: Record<string, SinapiPriceEntry>;
    sinapiPorSelo: Record<string, Record<string, SinapiPriceEntry>>;
  }) => void;
  onUpdateUnitValorPago: (unitId: string, valorPago: number | undefined) => void;
  onToast: (msg: string, tone?: 'ok' | 'err' | 'info') => void;
}

type FilterKey = 'TODOS' | PreExecStatus;

function buildUnitFromOsExcel(
  snapshot: OsExcelSnapshot,
  wcAnalysis: WcExcelAnalysis,
  teto: number
): MorarBemUnit {
  const baseVal =
    snapshot.totalCalculado > 0 ? snapshot.totalCalculado : snapshot.totalReportado;
  const rawSelo = (snapshot.seloUh || '').trim().toUpperCase();
  const seloCodigo = rawSelo ? formatarSeloUhCodigo(rawSelo) : '';
  const seloMatch = seloCodigo.match(/^([A-Z]+)(\d+)$/);
  const quadra = snapshot.quadra || (seloMatch ? seloMatch[1] : seloCodigo || '—');
  const uh = snapshot.unidade || (seloMatch ? String(Number.parseInt(seloMatch[2], 10)) : '—');
  const now = new Date().toISOString();

  return {
    id: uid('uh-xls'),
    nomeArquivoPdf: '',
    cabecalho: {
      selo: seloCodigo || snapshot.arquivo.replace(/(?:\.(?:xlsx|xls|xlsm|csv|pdf))+(?:\s*\(\d+\))?$/i, ''),
      poligonal: snapshot.poligonal || '—',
      setor: snapshot.setor || '—',
      quadra,
      unidadeHabitacional: uh,
      proprietario: limparNomeTitular(snapshot.proprietario) || 'Beneficiário (Excel)',
      cpf: snapshot.cpfLimpo ? formatarCpf(snapshot.cpfLimpo) : 'Não informado',
      cpfLimpo: snapshot.cpfLimpo || '',
      rg: '',
      telefone: '',
      bairro: '',
      cidade: snapshot.municipio || '—',
      estado: 'PE',
      endereco: '',
      cep: '',
      diagnosticoInicial: '',
      diagnosticoWc: wcAnalysis.temCeramicaWc ? 'existente_com_reforma' : 'ausente',
      valorTotalLaudo: Number(baseVal.toFixed(2)),
      auditoriaReconciliacao: `Importado via Excel OS (${snapshot.itens.length} itens).`,
    },
    limiteOrcamento: teto,
    valorOriginal: Number(baseVal.toFixed(2)),
    saldoInicial: Number(Math.max(0, teto - baseVal).toFixed(2)),
    itens: [],
    complementos: [],
    ambientes: criarAmbientesPadraoUh(),
    osExcelSnapshot: snapshot,
    wcAnaliseExcel: wcAnalysis,
    createdAt: now,
    updatedAt: now,
  };
}

function exportarLoteExecutivoLgpd(rows: PreExecAuditRow[], tetoPadrao: number) {
  const wb = XLSX.utils.book_new();
  const header = [
    'SELO',
    'LAUDO',
    'CPF (MASCARADO)',
    'TITULAR',
    'VALOR EXCEL (R$)',
    'VALOR PDF (R$)',
    'DIFERENÇA (R$)',
    'STATUS',
    'MOTIVO DO ALERTA / RESUMO OBSERVAÇÃO',
    'DIVERGÊNCIAS UNITÁRIO (MESMO SELO)',
    'SERVIÇOS FALTANTES S/ JUSTIFICATIVA',
  ];
  const body = rows.map((r) => [
    r.selo,
    r.laudo,
    r.cpfMascarado,
    r.titular,
    r.valorExcel ?? '',
    r.valorPdf ?? '',
    r.diferenca,
    r.statusLabel,
    r.motivoAlerta,
    r.divergenciasUnitarioCount,
    r.servicosFaltantesSemJustificativa.join(', '),
  ]);
  const ws = XLSX.utils.aoa_to_sheet([
    [`AUDITORIA PRÉ-EXECUÇÃO MORAR BEM PE — TETO PADRÃO ${formatCurrencyBRL(tetoPadrao)} · TOLERÂNCIA R$ 0,05`],
    [],
    header,
    ...body,
  ]);
  XLSX.utils.book_append_sheet(wb, ws, 'Semaforo_Estouro');
  const out = XLSX.write(wb, { bookType: 'xlsx', type: 'array' });
  const blob = new Blob([out], {
    type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
  });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = `Auditoria_Pre_Execucao_LGPD_${new Date().toISOString().slice(0, 10)}.xlsx`;
  document.body.appendChild(a);
  a.click();
  a.remove();
  URL.revokeObjectURL(url);
}

export const PainelFinanceiroView: React.FC<PainelFinanceiroViewProps> = ({
  db,
  onUpdateTeto,
  onBatchImport,
  onUpdateUnitValorPago,
  onToast,
}) => {
  const [tetoDraft, setTetoDraft] = useState(String(db.tetoPrograma || 16200));
  const [filter, setFilter] = useState<FilterKey>('TODOS');
  const [search, setSearch] = useState('');
  const [visibleLimit, setVisibleLimit] = useState(60);
  const [selectedRowId, setSelectedRowId] = useState<string | null>(null);
  const [isDragging, setIsDragging] = useState(false);
  const [uploadState, setUploadState] = useState<{
    active: boolean;
    phase: 'excel' | 'pdf' | 'pareando';
    done: number;
    total: number;
    currentFile: string;
    imported: number;
    duplicates: number;
    errors: number;
    paresAtuais: number;
    semParAtuais: number;
  } | null>(null);
  const [pairingReport, setPairingReport] = useState<{
    origem: string;
    arquivosExcelLidos: number;
    arquivosPdfLidos: number;
    paresCompletos: number;
    soPdf: number;
    soExcel: number;
    duplicados: number;
    erros: number;
  } | null>(null);
  const [folderStats, setFolderStats] = useState<{
    excelName?: string;
    excelCount?: number;
    pdfName?: string;
    pdfCount?: number;
  }>({});

  const excelFolderInputRef = useRef<HTMLInputElement>(null);
  const pdfFolderInputRef = useRef<HTMLInputElement>(null);
  const fileInputRef = useRef<HTMLInputElement>(null);

  // Sincroniza input se o teto mudar externamente (ex.: carga do Firestore)
  React.useEffect(() => {
    setTetoDraft(String(db.tetoPrograma || 16200));
  }, [db.tetoPrograma]);

  const parsedTeto = useMemo(() => {
    const clean = tetoDraft.replace(/\./g, '').replace(',', '.').trim();
    const n = Number.parseFloat(clean);
    return Number.isFinite(n) && n > 0 ? n : db.tetoPrograma || 16200;
  }, [tetoDraft, db.tetoPrograma]);

  const { rows, summary } = useMemo(
    () => buildPreExecAudit(db, parsedTeto),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [db.morarBemUnits, db.selosRecords, db.tetoPrograma, parsedTeto]
  );

  const filteredRows = useMemo(() => {
    const q = search.trim().toLowerCase();
    const qDigits = q.replace(/\D/g, '');
    return rows.filter((r) => {
      if (filter !== 'TODOS' && r.status !== filter) return false;
      if (!q) return true;
      if (qDigits.length >= 3 && r.cpfLimpo.includes(qDigits)) return true;
      return `${r.selo} ${r.laudo} ${r.cpfMascarado} ${r.titular} ${r.motivoAlerta} ${r.poligonal}`
        .toLowerCase()
        .includes(q);
    });
  }, [rows, filter, search]);

  const selectedRow = useMemo(
    () => (selectedRowId ? rows.find((r) => r.id === selectedRowId) || null : null),
    [rows, selectedRowId]
  );

  const handleApplyTeto = () => {
    if (parsedTeto > 0 && Math.abs(parsedTeto - db.tetoPrograma) > 0.01) {
      onUpdateTeto(Number(parsedTeto.toFixed(2)));
      onToast(`Teto Orçamentário Padrão atualizado para ${formatCurrencyBRL(parsedTeto)}.`, 'ok');
    }
  };

  const getFolderDisplayName = (files: File[]): string | undefined => {
    const rel = (files[0] as File & { webkitRelativePath?: string })?.webkitRelativePath;
    if (!rel) return undefined;
    const top = rel.split(/[\\/]/)[0]?.trim();
    return top || undefined;
  };

  const handleBatchFiles = async (
    rawFiles: File[],
    mode: 'excel' | 'pdf' | 'both' = 'both',
    sourceLabel?: string
  ) => {
    const separated = separarArquivosPorTipo(rawFiles);
    const pdfFiles = mode === 'excel' ? [] : separated.pdfFiles;
    const excelFiles = mode === 'pdf' ? [] : separated.excelFiles;
    const ignoredCount =
      mode === 'excel'
        ? rawFiles.length - excelFiles.length
        : mode === 'pdf'
          ? rawFiles.length - pdfFiles.length
          : separated.ignoredCount;

    if (pdfFiles.length === 0 && excelFiles.length === 0) {
      if (mode === 'excel') {
        onToast('Nenhuma planilha (.xlsx, .xls ou .csv) encontrada na pasta selecionada.', 'info');
      } else if (mode === 'pdf') {
        onToast('Nenhum laudo PDF (.pdf) encontrado na pasta selecionada.', 'info');
      } else {
        onToast('Selecione arquivos PDF (.pdf) ou Excel (.xlsx, .xls, .csv).', 'info');
      }
      return;
    }

    const existingPdfKeys = new Set<string>();
    const existingXlsKeys = new Set<string>();
    // Mapa O(1) em memória por CPF interno (11 dígitos) para pareamento rápido de milhares de arquivos
    const pairMap = new Map<string, { hasPdf: boolean; hasExcel: boolean }>();
    const getUnitPairKey = (u: { cpfLimpo?: string; nomeArquivoPdf?: string; xlsFile?: string }) => {
      const cpf = normalizarCpf11(u.cpfLimpo || '');
      if (cpf.length === 11) return `cpf:${cpf}`;
      if (u.nomeArquivoPdf) return `pdf:${normalizarNomeBaseArquivo(u.nomeArquivoPdf)}`;
      if (u.xlsFile) return `xls:${normalizarNomeBaseArquivo(u.xlsFile)}`;
      return '';
    };

    for (const u of db.morarBemUnits) {
      if (u.nomeArquivoPdf) existingPdfKeys.add(normalizarNomeBaseArquivo(u.nomeArquivoPdf));
      if (u.osExcelSnapshot?.arquivo) {
        existingXlsKeys.add(normalizarNomeBaseArquivo(u.osExcelSnapshot.arquivo));
      }
      const pk = getUnitPairKey({
        cpfLimpo: u.cabecalho.cpfLimpo,
        nomeArquivoPdf: u.nomeArquivoPdf,
        xlsFile: u.osExcelSnapshot?.arquivo,
      });
      if (pk) {
        const cur = pairMap.get(pk) || { hasPdf: false, hasExcel: false };
        if (u.nomeArquivoPdf) cur.hasPdf = true;
        if (u.osExcelSnapshot) cur.hasExcel = true;
        pairMap.set(pk, cur);
      }
    }

    const countPairing = () => {
      let pares = 0;
      let soPdf = 0;
      let soExcel = 0;
      for (const entry of pairMap.values()) {
        if (entry.hasPdf && entry.hasExcel) pares += 1;
        else if (entry.hasPdf) soPdf += 1;
        else if (entry.hasExcel) soExcel += 1;
      }
      return { pares, soPdf, soExcel };
    };

    const registerPair = (key: string, side: 'pdf' | 'excel') => {
      if (!key) return;
      const cur = pairMap.get(key) || { hasPdf: false, hasExcel: false };
      if (side === 'pdf') cur.hasPdf = true;
      else cur.hasExcel = true;
      pairMap.set(key, cur);
    };

    const pdfDedup = filtrarArquivosDuplicados(pdfFiles, existingPdfKeys);
    const xlsDedup = filtrarArquivosDuplicados(excelFiles, existingXlsKeys);
    const totalToProcess = pdfDedup.uniqueFiles.length + xlsDedup.uniqueFiles.length;
    const totalDups =
      pdfDedup.skippedInBatch.length +
      pdfDedup.skippedExisting.length +
      xlsDedup.skippedInBatch.length +
      xlsDedup.skippedExisting.length;

    if (mode === 'excel' || (mode === 'both' && excelFiles.length > 0)) {
      const folderName = getFolderDisplayName(excelFiles);
      setFolderStats((prev) => ({
        ...prev,
        excelName: folderName || prev.excelName || 'Avulsos',
        excelCount: excelFiles.length,
      }));
    }
    if (mode === 'pdf' || (mode === 'both' && pdfFiles.length > 0)) {
      const folderName = getFolderDisplayName(pdfFiles);
      setFolderStats((prev) => ({
        ...prev,
        pdfName: folderName || prev.pdfName || 'Avulsos',
        pdfCount: pdfFiles.length,
      }));
    }

    if (totalToProcess === 0) {
      const stats = countPairing();
      setPairingReport({
        origem:
          sourceLabel ||
          (mode === 'excel'
            ? 'Pasta de Planilhas (.xlsx)'
            : mode === 'pdf'
              ? 'Pasta de Laudos (.pdf)'
              : 'Lote enviado'),
        arquivosExcelLidos: 0,
        arquivosPdfLidos: 0,
        paresCompletos: stats.pares,
        soPdf: stats.soPdf,
        soExcel: stats.soExcel,
        duplicados: totalDups,
        erros: 0,
      });
      onToast(
        `Todos os ${totalDups} arquivo(s) já estavam importados ou eram versões duplicadas.`,
        'info'
      );
      return;
    }

    const initialPair = countPairing();
    setUploadState({
      active: true,
      phase: xlsDedup.uniqueFiles.length > 0 ? 'excel' : 'pdf',
      done: 0,
      total: totalToProcess,
      currentFile: xlsDedup.uniqueFiles[0]?.name || pdfDedup.uniqueFiles[0]?.name || '',
      imported: 0,
      duplicates: totalDups,
      errors: 0,
      paresAtuais: initialPair.pares,
      semParAtuais: initialPair.soPdf + initialPair.soExcel,
    });

    const nextBanco: Record<string, SinapiPriceEntry> = { ...db.sinapiBanco };
    let nextPorSelo: Record<string, Record<string, SinapiPriceEntry>> = {
      ...(db.sinapiPorSelo || {}),
    };
    const changedUnits: MorarBemUnit[] = [];
    let importedExcel = 0;
    let importedPdf = 0;
    let errors = 0;
    let done = 0;
    let lastUiTick = Date.now();

    const maybeUpdateProgress = async (
      phase: 'excel' | 'pdf' | 'pareando',
      currentFile: string,
      force = false
    ) => {
      const now = Date.now();
      if (!force && now - lastUiTick < 90 && done % 5 !== 0) return;
      lastUiTick = now;
      const stats = countPairing();
      setUploadState({
        active: true,
        phase,
        done,
        total: totalToProcess,
        currentFile,
        imported: importedExcel + importedPdf,
        duplicates: totalDups,
        errors,
        paresAtuais: stats.pares,
        semParAtuais: stats.soPdf + stats.soExcel,
      });
      await new Promise<void>((r) => window.setTimeout(r, 0));
    };

    // 1) Lê todas as planilhas Excel (CPF interno na coluna CPF, cabeçalho linha 3)
    for (const f of xlsDedup.uniqueFiles) {
      await maybeUpdateProgress('excel', f.name);
      try {
        const multiRecords = await extrairOsExcelPorCpf(f);
        const parsedList =
          multiRecords.length > 0 ? multiRecords : [await importarOsExcelIndividual(f)];

        for (const rec of parsedList) {
          if (rec.snapshot.itens.length === 0 && rec.snapshot.totalReportado <= 0) continue;
          const unitExcel = buildUnitFromOsExcel(rec.snapshot, rec.wcAnalysis, parsedTeto);
          changedUnits.push(unitExcel);
          registerPair(
            getUnitPairKey({
              cpfLimpo: unitExcel.cabecalho.cpfLimpo,
              xlsFile: unitExcel.osExcelSnapshot?.arquivo,
            }),
            'excel'
          );
          if (rec.sinapiEntries.length > 0) {
            const seloKey = unitExcel.cabecalho.selo || rec.snapshot.seloUh || 'GERAL';
            nextPorSelo = mesclarPrecosNoBancoPorSelo(nextPorSelo, seloKey, rec.sinapiEntries);
          }
        }
        importedExcel += 1;
      } catch {
        errors += 1;
      }
      done += 1;
    }

    // 2) Lê todos os PDFs (CPF interno priorizado na tabela da Página 1)
    for (const f of pdfDedup.uniqueFiles) {
      await maybeUpdateProgress('pdf', f.name);
      try {
        const { unit, seloChave, novosPrecos } = await processarLaudoPdf(
          f,
          nextBanco,
          nextPorSelo
        );
        changedUnits.push(unit);
        registerPair(
          getUnitPairKey({
            cpfLimpo: unit.cabecalho.cpfLimpo,
            nomeArquivoPdf: unit.nomeArquivoPdf,
          }),
          'pdf'
        );
        if (novosPrecos.length > 0) {
          nextPorSelo = mesclarPrecosNoBancoPorSelo(nextPorSelo, seloChave, novosPrecos);
        }
        importedPdf += 1;
      } catch {
        errors += 1;
      }
      done += 1;
    }

    if (changedUnits.length > 0) {
      await maybeUpdateProgress('pareando', 'Consolidando pareamento por CPF interno...', true);
      onBatchImport({
        morarBemUnits: changedUnits,
        sinapiBanco: nextBanco,
        sinapiPorSelo: nextPorSelo,
      });
    }

    const finalStats = countPairing();
    setUploadState(null);
    setPairingReport({
      origem:
        sourceLabel ||
        (mode === 'excel'
          ? 'Pasta de Planilhas (.xlsx)'
          : mode === 'pdf'
            ? 'Pasta de Laudos (.pdf)'
            : 'Arquivos / Pastas enviados'),
      arquivosExcelLidos: importedExcel,
      arquivosPdfLidos: importedPdf,
      paresCompletos: finalStats.pares,
      soPdf: finalStats.soPdf,
      soExcel: finalStats.soExcel,
      duplicados: totalDups,
      erros: errors,
    });

    const parts: string[] = [];
    if (importedExcel > 0) parts.push(`${importedExcel} Excel(s)`);
    if (importedPdf > 0) parts.push(`${importedPdf} PDF(s)`);
    parts.push(`${finalStats.pares} par(es) Excel × PDF`);
    if (finalStats.soPdf + finalStats.soExcel > 0) {
      parts.push(`${finalStats.soPdf + finalStats.soExcel} sem par`);
    }
    if (totalDups > 0) parts.push(`${totalDups} duplicado(s) ignorado(s)`);
    if (errors > 0) parts.push(`${errors} erro(s)`);
    if (ignoredCount > 0 && mode === 'both') {
      parts.push(`${ignoredCount} outro(s) formato(s) ignorado(s)`);
    }
    onToast(
      parts.join(' · '),
      errors > 0 && importedExcel + importedPdf === 0 ? 'err' : 'ok'
    );
  };

  const handleDrop = (e: React.DragEvent) => {
    e.preventDefault();
    setIsDragging(false);
    const dt = e.dataTransfer;
    void (async () => {
      const dropped = await coletarArquivosDoDrop(dt);
      if (dropped.length > 0) {
        await handleBatchFiles(dropped, 'both', 'Arquivos / Pastas arrastados');
      }
    })();
  };

  return (
    <div
      className={`space-y-6 transition-colors ${isDragging ? 'rounded-2xl ring-2 ring-[#D94826] ring-offset-4 ring-offset-[#FCF9F4]' : ''}`}
      onDragOver={(e) => {
        e.preventDefault();
        setIsDragging(true);
      }}
      onDragLeave={() => setIsDragging(false)}
      onDrop={handleDrop}
    >
      {/* Hidden folder & loose-file inputs */}
      <input
        ref={excelFolderInputRef}
        type="file"
        multiple
        className="hidden"
        {...(FOLDER_INPUT_ATTRS as React.InputHTMLAttributes<HTMLInputElement>)}
        onChange={(e) => {
          const files = Array.from(e.target.files || []);
          e.target.value = '';
          if (files.length > 0) {
            void handleBatchFiles(files, 'excel', 'Pasta de Planilhas (.xlsx)');
          }
        }}
      />
      <input
        ref={pdfFolderInputRef}
        type="file"
        multiple
        className="hidden"
        {...(FOLDER_INPUT_ATTRS as React.InputHTMLAttributes<HTMLInputElement>)}
        onChange={(e) => {
          const files = Array.from(e.target.files || []);
          e.target.value = '';
          if (files.length > 0) {
            void handleBatchFiles(files, 'pdf', 'Pasta de Laudos (.pdf)');
          }
        }}
      />
      <input
        ref={fileInputRef}
        type="file"
        accept=".pdf,.xlsx,.xls,.csv"
        multiple
        className="hidden"
        onChange={(e) => {
          const files = Array.from(e.target.files || []);
          e.target.value = '';
          if (files.length > 0) void handleBatchFiles(files, 'both', 'Arquivos avulsos');
        }}
      />

      {/* 1. Barra Superior: Título + Teto + Pastas separadas (.xlsx e .pdf) com pareamento por CPF */}
      <section className="space-y-4 border-b border-[#E8DFD3] pb-5">
        <div className="flex flex-col gap-3 lg:flex-row lg:items-end lg:justify-between">
          <div>
            <h1 className="font-display text-2xl font-extrabold tracking-tight text-[#2D1B14]">
              Semáforo de Estouro — Auditoria Pré-Execução
            </h1>
            <p className="mt-1 text-xs text-[#6E5A50]">
              Pareamento automático pelo CPF interno (Planilhas × Laudos) · agrupamento por Código SINAPI dentro de cada Selo · tolerância {formatCurrencyBRL(PRE_EXEC_TOLERANCIA)}
            </p>
          </div>

          <div className="flex flex-wrap items-end gap-2.5">
            <div>
              <label
                htmlFor="teto-padrao-input"
                className="block text-[11px] font-semibold text-[#5E4B42]"
              >
                Teto Orçamentário Padrão (R$)
              </label>
              <input
                id="teto-padrao-input"
                type="text"
                inputMode="decimal"
                value={tetoDraft}
                onChange={(e) => setTetoDraft(e.target.value)}
                onBlur={handleApplyTeto}
                onKeyDown={(e) => {
                  if (e.key === 'Enter') handleApplyTeto();
                }}
                className="mt-1 h-10 w-36 rounded-lg border border-[#D8CBB9] bg-white px-3 font-mono text-sm font-semibold text-[#2D1B14] tabular-nums focus:border-[#D94826] focus:outline-none"
              />
            </div>

            {rows.length > 0 && (
              <button
                type="button"
                onClick={() => exportarLoteExecutivoLgpd(filteredRows, summary.tetoPadrao)}
                className="inline-flex h-10 items-center gap-1.5 rounded-lg border border-[#D8CBB9] bg-white px-3.5 text-xs font-semibold text-[#2D1B14] transition-colors hover:bg-[#F5ECE2] whitespace-nowrap shrink-0"
              >
                <Download className="h-4 w-4 shrink-0 text-[#5E4B42]" />
                <span>Exportar XLSX</span>
              </button>
            )}
          </div>
        </div>

        {/* Barra dedicada de carregamento por pastas separadas */}
        <div className="flex flex-col gap-3 rounded-xl border border-[#E8DFD3] bg-[#FBF6EE] p-3.5 lg:flex-row lg:items-center lg:justify-between">
          <div className="flex flex-wrap items-center gap-2.5">
            <button
              type="button"
              disabled={Boolean(uploadState?.active)}
              onClick={() => excelFolderInputRef.current?.click()}
              className="inline-flex h-10 items-center gap-2 rounded-lg border border-[#2B7A4B] bg-[#EDF7F0] px-4 text-xs font-semibold text-[#1F5A37] transition-colors hover:bg-[#DDF0E3] disabled:opacity-60 whitespace-nowrap shrink-0"
            >
              <FileSpreadsheet className="h-4 w-4 shrink-0" />
              <span>1. Selecionar Pasta de Planilhas (.xlsx)</span>
            </button>

            <button
              type="button"
              disabled={Boolean(uploadState?.active)}
              onClick={() => pdfFolderInputRef.current?.click()}
              className="inline-flex h-10 items-center gap-2 rounded-lg bg-[#D94826] px-4 text-xs font-semibold text-white transition-colors hover:bg-[#BE3C1E] disabled:opacity-60 whitespace-nowrap shrink-0"
            >
              <FolderOpen className="h-4 w-4 shrink-0" />
              <span>2. Selecionar Pasta de Laudos (.pdf)</span>
            </button>

            <button
              type="button"
              disabled={Boolean(uploadState?.active)}
              onClick={() => fileInputRef.current?.click()}
              className="inline-flex h-10 items-center gap-1.5 rounded-lg border border-[#D8CBB9] bg-white px-3.5 text-xs font-semibold text-[#5E4B42] transition-colors hover:bg-[#F5ECE2] hover:text-[#2D1B14] disabled:opacity-60 whitespace-nowrap shrink-0"
            >
              <Upload className="h-3.5 w-3.5 shrink-0" />
              <span>Arquivos avulsos</span>
            </button>
          </div>

          <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-[11px] text-[#6E5A50]">
            {folderStats.excelCount !== undefined && (
              <span className="font-mono text-[#1F5A37]">
                XLSX: {folderStats.excelCount} arq.
                {folderStats.excelName ? ` (${folderStats.excelName})` : ''}
              </span>
            )}
            {folderStats.pdfCount !== undefined && (
              <span className="font-mono text-[#991B1B]">
                PDF: {folderStats.pdfCount} arq.
                {folderStats.pdfName ? ` (${folderStats.pdfName})` : ''}
              </span>
            )}
            {folderStats.excelCount === undefined && folderStats.pdfCount === undefined && (
              <span className="inline-flex items-center gap-1.5">
                <Link2 className="h-3.5 w-3.5 shrink-0 text-[#857065]" />
                <span>Ou arraste arquivos/pastas em qualquer ordem — o sistema cruza pelo CPF interno</span>
              </span>
            )}
          </div>
        </div>
      </section>

      {/* Progresso do upload / pareamento em memória */}
      {uploadState?.active && (
        <div className="rounded-xl border border-[#E8DFD3] bg-white px-4 py-3">
          <div className="flex flex-wrap items-center justify-between gap-3 text-xs">
            <span className="truncate font-medium text-[#2D1B14]">
              {uploadState.phase === 'excel'
                ? 'Lendo CPF e itens Excel'
                : uploadState.phase === 'pdf'
                  ? 'Lendo CPF (pág. 1) e laudo PDF'
                  : 'Pareando por CPF interno'}{' '}
              ({Math.min(uploadState.done + 1, uploadState.total)}/{uploadState.total}):{' '}
              {uploadState.currentFile}
            </span>
            <span className="font-mono text-xs font-bold text-[#D94826] tabular-nums shrink-0">
              {Math.round((uploadState.done / Math.max(1, uploadState.total)) * 100)}%
            </span>
          </div>
          <div className="mt-2 h-2 w-full overflow-hidden rounded-full bg-[#F2E9DD]">
            <div
              className="h-full bg-[#D94826] transition-all duration-150"
              style={{
                width: `${Math.max(4, Math.round((uploadState.done / Math.max(1, uploadState.total)) * 100))}%`,
              }}
            />
          </div>
          <div className="mt-2 flex flex-wrap items-center gap-4 text-[11px] text-[#6E5A50] tabular-nums">
            <span>
              Pareados (Excel × PDF): <strong className="text-[#1F5A37]">{uploadState.paresAtuais}</strong>
            </span>
            <span>
              Sem par até agora: <strong className="text-[#8A500B]">{uploadState.semParAtuais}</strong>
            </span>
            {uploadState.duplicates > 0 && <span>Duplicados ignorados: {uploadState.duplicates}</span>}
            {uploadState.errors > 0 && <span className="text-[#991B1B]">Erros: {uploadState.errors}</span>}
          </div>
        </div>
      )}

      {/* Resumo imediato do pareamento concluído */}
      {!uploadState?.active && pairingReport && (
        <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-[#E8DFD3] bg-white px-4 py-2.5 text-xs">
          <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-[#4A3B33] tabular-nums">
            <span className="inline-flex items-center gap-1.5 font-semibold text-[#2D1B14]">
              <Link2 className="h-3.5 w-3.5 text-[#D94826]" />
              <span>{pairingReport.origem}</span>
            </span>
            <span>
              <strong className="text-[#1F5A37]">{pairingReport.paresCompletos}</strong> par(es) completo(s) Excel × PDF
            </span>
            <span>
              <strong className="text-[#8A500B]">{pairingReport.soPdf + pairingReport.soExcel}</strong> sem par ({pairingReport.soPdf} só PDF · {pairingReport.soExcel} só Excel)
            </span>
            {pairingReport.duplicados > 0 && (
              <span className="text-[#7D6859]">{pairingReport.duplicados} duplicado(s) ignorado(s)</span>
            )}
            {pairingReport.erros > 0 && (
              <span className="font-semibold text-[#991B1B]">{pairingReport.erros} erro(s)</span>
            )}
          </div>
          <button
            type="button"
            onClick={() => setPairingReport(null)}
            className="text-[#857065] hover:text-[#2D1B14]"
            aria-label="Fechar resumo de pareamento"
          >
            <X className="h-4 w-4" />
          </button>
        </div>
      )}

      {/* 2. Faixa de Veredito: Previsão do Lote vs Teto */}
      {summary.totalSelos > 0 && (() => {
        const emEstouro = summary.saldoOuEstouro > PRE_EXEC_TOLERANCIA;
        const barWidth = Math.min(100, Math.max(0, summary.percentualTeto));
        return (
          <section
            className={`rounded-xl border px-4 py-3.5 ${
              emEstouro
                ? 'border-[#E5B5B2] bg-[#FDF3F2]'
                : 'border-[#BFE0CB] bg-[#F3FAF6]'
            }`}
          >
            <div className="flex flex-col gap-3 lg:flex-row lg:items-center lg:justify-between">
              <div className="flex items-start gap-2.5">
                {emEstouro ? (
                  <AlertTriangle className="mt-0.5 h-5 w-5 shrink-0 text-[#B91C1C]" />
                ) : (
                  <CheckCircle2 className="mt-0.5 h-5 w-5 shrink-0 text-[#1F5A37]" />
                )}
                <div>
                  <p className="text-[10px] font-bold uppercase tracking-wider text-[#6E5A50]">
                    Previsão do Lote vs Teto ({summary.totalSelos} selos × {formatCurrencyBRL(summary.tetoPadrao)})
                  </p>
                  <p
                    className={`font-display text-lg font-extrabold leading-tight ${
                      emEstouro ? 'text-[#991B1B]' : 'text-[#1F5A37]'
                    }`}
                  >
                    {emEstouro ? 'Estouro previsto' : 'Dentro do orçamento'}
                  </p>
                </div>
              </div>

              <div className="grid grid-cols-3 gap-4 sm:gap-6 tabular-nums">
                <div>
                  <p className="text-[11px] font-medium text-[#6E5A50]">Teto Total</p>
                  <p className="font-mono text-sm font-bold text-[#2D1B14] whitespace-nowrap">
                    {formatCurrencyBRL(summary.orcamentoTotalTeto)}
                  </p>
                </div>
                <div>
                  <p className="text-[11px] font-medium text-[#6E5A50]">Total do Lote</p>
                  <p className="font-mono text-sm font-bold text-[#2D1B14] whitespace-nowrap">
                    {formatCurrencyBRL(summary.valorTotalProjetado)}
                  </p>
                </div>
                <div>
                  <p className="text-[11px] font-medium text-[#6E5A50]">
                    {emEstouro ? 'Estouro' : 'Saldo'}
                  </p>
                  <p
                    className={`font-mono text-sm font-bold whitespace-nowrap ${
                      emEstouro ? 'text-[#991B1B]' : 'text-[#1F5A37]'
                    }`}
                  >
                    {emEstouro ? '+' : ''}
                    {formatCurrencyBRL(Math.abs(summary.saldoOuEstouro))}
                  </p>
                </div>
              </div>
            </div>

            <div className="mt-3 h-2 w-full overflow-hidden rounded-full bg-white/80">
              <div
                className={`h-full transition-all duration-300 ${
                  emEstouro ? 'bg-[#D94826]' : 'bg-[#2B7A4B]'
                }`}
                style={{ width: `${barWidth}%` }}
              />
            </div>

            <div className="mt-2 flex flex-wrap items-center justify-between gap-x-4 gap-y-1 text-[11px] text-[#5E4B42] tabular-nums">
              <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
                <span>
                  <strong className={emEstouro ? 'text-[#991B1B]' : 'text-[#1F5A37]'}>
                    {summary.percentualTeto.toFixed(1).replace('.', ',')}%
                  </strong>{' '}
                  do teto utilizado
                </span>
                {summary.acimaTetoQtd > 0 && (
                  <span className="text-[#991B1B]">
                    · {summary.acimaTetoQtd} selo(s) acima do teto (+{formatCurrencyBRL(summary.acimaTetoExcessoValor)} de excesso)
                  </span>
                )}
              </div>
              {summary.semParQtd > 0 && (
                <span className="text-[#8A500B]">
                  Inclui {summary.semParQtd} item(ns) sem par como provisório até o envio do arquivo faltante
                </span>
              )}
            </div>
          </section>
        );
      })()}

      {/* 3. 4 Cards de Resumo do Lote (Valor Financeiro em destaque) */}
      <section className="grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
        <button
          type="button"
          onClick={() => {
            setFilter('TODOS');
            setVisibleLimit(60);
          }}
          className={`rounded-xl border p-4 text-left transition-colors ${
            filter === 'TODOS'
              ? 'border-[#2D1B14] bg-white'
              : 'border-[#E8DFD3] bg-white hover:border-[#C8B9AA]'
          }`}
        >
          <p className="text-xs font-medium text-[#6E5A50]">Total Analisado</p>
          <p className="mt-2 font-mono text-xl font-bold text-[#2D1B14] tabular-nums xl:text-2xl">
            {formatCurrencyBRL(summary.valorTotalProjetado)}
          </p>
          <p className="mt-1 text-xs text-[#7D6859] tabular-nums">
            {summary.totalSelos} OS
            {summary.divergenciasUnitarioTotal > 0
              ? ` · ${summary.divergenciasUnitarioTotal} div. preço unit.`
              : ''}
            {` · Teto ${formatCurrencyBRL(summary.tetoPadrao)}`}
          </p>
        </button>

        <button
          type="button"
          onClick={() => {
            setFilter('VERDE');
            setVisibleLimit(60);
          }}
          className={`rounded-xl border p-4 text-left transition-colors ${
            filter === 'VERDE'
              ? 'border-[#2B7A4B] bg-[#F3FAF6]'
              : 'border-[#E8DFD3] bg-white hover:border-[#A8D5BA]'
          }`}
        >
          <p className="flex items-center gap-1.5 text-xs font-semibold text-[#1F5A37]">
            <CheckCircle2 className="h-3.5 w-3.5 shrink-0" />
            <span>Dentro do Orçamento</span>
          </p>
          <p className="mt-2 font-mono text-xl font-bold text-[#1F5A37] tabular-nums xl:text-2xl">
            {formatCurrencyBRL(summary.dentroOrcamentoValor)}
          </p>
          <p className="mt-1 text-xs text-[#3C7453] tabular-nums">
            {summary.dentroOrcamentoQtd} {summary.dentroOrcamentoQtd === 1 ? 'selo' : 'selos'}
          </p>
        </button>

        <button
          type="button"
          onClick={() => {
            setFilter('VERMELHO');
            setVisibleLimit(60);
          }}
          className={`rounded-xl border p-4 text-left transition-colors ${
            filter === 'VERMELHO'
              ? 'border-[#B91C1C] bg-[#FDF3F2]'
              : 'border-[#E8DFD3] bg-white hover:border-[#E5B5B2]'
          }`}
        >
          <p className="flex items-center gap-1.5 text-xs font-semibold text-[#991B1B]">
            <AlertTriangle className="h-3.5 w-3.5 shrink-0" />
            <span>Fora / Risco de Estouro</span>
          </p>
          <p className="mt-2 font-mono text-xl font-bold text-[#991B1B] tabular-nums xl:text-2xl">
            {formatCurrencyBRL(summary.foraOuRiscoValor)}
          </p>
          <p className="mt-1 text-xs text-[#A33630] tabular-nums">
            {summary.foraOuRiscoQtd} {summary.foraOuRiscoQtd === 1 ? 'selo' : 'selos'}
          </p>
        </button>

        <button
          type="button"
          onClick={() => {
            setFilter('AMARELO');
            setVisibleLimit(60);
          }}
          className={`rounded-xl border p-4 text-left transition-colors ${
            filter === 'AMARELO'
              ? 'border-[#C97A16] bg-[#FEF8EC]'
              : 'border-[#E8DFD3] bg-white hover:border-[#E7CBA0]'
          }`}
        >
          <p className="flex items-center gap-1.5 text-xs font-semibold text-[#8A500B]">
            <Clock className="h-3.5 w-3.5 shrink-0" />
            <span>Sem Par (Só PDF / Só Excel)</span>
          </p>
          <p className="mt-2 font-mono text-xl font-bold text-[#8A500B] tabular-nums xl:text-2xl">
            {formatCurrencyBRL(summary.semParValor)}
          </p>
          <p className="mt-1 text-xs text-[#9A631B] tabular-nums">
            {summary.semParQtd} {summary.semParQtd === 1 ? 'selo' : 'selos'} · {summary.soPdfQtd} PDF / {summary.soExcelQtd} XLS
          </p>
        </button>
      </section>

      {/* 3. Barra de filtros de 1 clique + busca */}
      <section className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <div className="flex flex-wrap items-center gap-1 rounded-lg bg-[#F2E9DD] p-1">
          {(
            [
              ['TODOS', `Todos (${summary.totalSelos})`],
              ['VERMELHO', `Estouro / Divergência (${summary.foraOuRiscoQtd})`],
              ['AMARELO', `Sem Par (${summary.semParQtd})`],
              ['VERDE', `Conformes (${summary.dentroOrcamentoQtd})`],
            ] as Array<[FilterKey, string]>
          ).map(([key, label]) => (
            <button
              key={key}
              type="button"
              onClick={() => {
                setFilter(key);
                setVisibleLimit(60);
              }}
              className={`rounded-md px-3 py-1.5 text-xs font-semibold transition-colors whitespace-nowrap shrink-0 ${
                filter === key
                  ? key === 'VERMELHO'
                    ? 'bg-white text-[#991B1B] shadow-sm'
                    : key === 'AMARELO'
                      ? 'bg-white text-[#8A500B] shadow-sm'
                      : key === 'VERDE'
                        ? 'bg-white text-[#1F5A37] shadow-sm'
                        : 'bg-white text-[#2D1B14] shadow-sm'
                  : 'text-[#5E4B42] hover:text-[#2D1B14]'
              }`}
            >
              {label}
            </button>
          ))}
        </div>

        <div className="relative w-full sm:w-72">
          <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-[#857065]" />
          <input
            type="text"
            value={search}
            onChange={(e) => {
              setSearch(e.target.value);
              setVisibleLimit(60);
            }}
            placeholder="Buscar selo, laudo, CPF ou titular..."
            className="h-9 w-full rounded-lg border border-[#D8CBB9] bg-white pl-9 pr-8 text-xs text-[#2D1B14] placeholder:text-[#9A887B] focus:border-[#D94826] focus:outline-none"
          />
          {search && (
            <button
              type="button"
              onClick={() => setSearch('')}
              className="absolute right-2.5 top-1/2 -translate-y-1/2 text-[#857065] hover:text-[#2D1B14]"
              aria-label="Limpar busca"
            >
              <X className="h-3.5 w-3.5" />
            </button>
          )}
        </div>
      </section>

      {/* 4. Tabela Principal Limpa (1 linha por Selo/CPF) */}
      <section className="overflow-hidden rounded-xl border border-[#E8DFD3] bg-white">
        {rows.length === 0 ? (
          <div className="px-6 py-16 text-center">
            <FileSearch className="mx-auto h-10 w-10 text-[#C8B9AA]" />
            <h2 className="mt-3 font-display text-base font-bold text-[#2D1B14]">
              Nenhum lote carregado ainda
            </h2>
            <p className="mx-auto mt-1 max-w-lg text-xs leading-relaxed text-[#6E5A50]">
              Selecione a pasta de planilhas Excel e a pasta de laudos PDF (mesmo em locais e com nomes diferentes). O sistema cruza tudo automaticamente pelo CPF interno — quem tiver só um arquivo fica listado como <strong>Sem Par</strong> até a outra pasta ser carregada.
            </p>
            <div className="mt-5 flex flex-wrap items-center justify-center gap-2.5">
              <button
                type="button"
                onClick={() => excelFolderInputRef.current?.click()}
                className="inline-flex h-10 items-center gap-2 rounded-lg border border-[#2B7A4B] bg-[#EDF7F0] px-4 text-xs font-semibold text-[#1F5A37] transition-colors hover:bg-[#DDF0E3]"
              >
                <FileSpreadsheet className="h-4 w-4" />
                <span>1. Pasta de Planilhas (.xlsx)</span>
              </button>
              <button
                type="button"
                onClick={() => pdfFolderInputRef.current?.click()}
                className="inline-flex h-10 items-center gap-2 rounded-lg bg-[#D94826] px-4 text-xs font-semibold text-white transition-colors hover:bg-[#BE3C1E]"
              >
                <FolderOpen className="h-4 w-4" />
                <span>2. Pasta de Laudos (.pdf)</span>
              </button>
            </div>
            <button
              type="button"
              onClick={() => fileInputRef.current?.click()}
              className="mt-3 text-[11px] font-semibold text-[#6E5A50] underline-offset-2 hover:text-[#2D1B14] hover:underline"
            >
              Ou selecione / arraste arquivos avulsos
            </button>
          </div>
        ) : filteredRows.length === 0 ? (
          <div className="px-6 py-12 text-center text-xs text-[#6E5A50]">
            Nenhum Selo/CPF encontrado para o filtro atual.
          </div>
        ) : (
          <>
            <div className="table-scroll">
              <table className="w-full min-w-[1060px] text-xs tabular-nums">
                <thead className="border-b border-[#E8DFD3] bg-[#FBF6EE] text-left font-semibold text-[#5E4B42]">
                  <tr>
                    <th className="px-4 py-3 whitespace-nowrap">Selo</th>
                    <th className="px-3 py-3 whitespace-nowrap">Laudo</th>
                    <th className="px-3 py-3 whitespace-nowrap">CPF</th>
                    <th className="px-3 py-3">Titular</th>
                    <th className="px-3 py-3 text-right whitespace-nowrap">Valor Excel</th>
                    <th className="px-3 py-3 text-right whitespace-nowrap">Valor PDF</th>
                    <th className="px-3 py-3 text-right whitespace-nowrap">Diferença (R$)</th>
                    <th className="px-3 py-3 whitespace-nowrap">Status</th>
                    <th className="px-3 py-3">Motivo do Alerta / Resumo Observação</th>
                    <th className="px-4 py-3 text-right whitespace-nowrap">Ação</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[#EFE7DC]">
                  {filteredRows.slice(0, visibleLimit).map((r) => (
                    <tr
                      key={r.id}
                      className="transition-colors hover:bg-[#FCF9F4]"
                    >
                      <td className="px-4 py-2.5 font-mono font-bold text-[#2D1B14] whitespace-nowrap">
                        {r.selo}
                      </td>
                      <td className="px-3 py-2.5 font-mono text-[#5E4B42] whitespace-nowrap">
                        {r.laudo}
                      </td>
                      <td className="px-3 py-2.5 font-mono text-[#5E4B42] whitespace-nowrap">
                        {r.cpfMascarado}
                      </td>
                      <td className="max-w-[190px] truncate px-3 py-2.5 font-medium text-[#231611]" title={r.titular}>
                        {r.titular}
                      </td>
                      <td className="px-3 py-2.5 text-right font-mono text-[#2D1B14] whitespace-nowrap">
                        {r.valorExcel !== null ? formatCurrencyBRL(r.valorExcel) : '—'}
                      </td>
                      <td className="px-3 py-2.5 text-right font-mono text-[#2D1B14] whitespace-nowrap">
                        {r.valorPdf !== null ? formatCurrencyBRL(r.valorPdf) : '—'}
                      </td>
                      <td
                        className={`px-3 py-2.5 text-right font-mono font-semibold whitespace-nowrap ${
                          r.status === 'VERMELHO'
                            ? 'text-[#991B1B]'
                            : r.status === 'AMARELO'
                              ? 'text-[#8A500B]'
                              : 'text-[#1F5A37]'
                        }`}
                      >
                        {r.diferenca > 0 ? '+' : ''}
                        {formatCurrencyBRL(r.diferenca)}
                      </td>
                      <td className="px-3 py-2.5 whitespace-nowrap">
                        {r.status === 'VERDE' && (
                          <span className="inline-flex items-center gap-1 font-semibold text-[#1F5A37]">
                            <CheckCircle2 className="h-3.5 w-3.5 shrink-0" />
                            <span>Conforme</span>
                          </span>
                        )}
                        {r.status === 'VERMELHO' && (
                          <span className="inline-flex items-center gap-1 font-semibold text-[#991B1B]">
                            <AlertTriangle className="h-3.5 w-3.5 shrink-0" />
                            <span>{r.statusLabel === 'RISCO DE ESTOURO' ? 'Risco de Estouro' : 'Divergência'}</span>
                          </span>
                        )}
                        {r.status === 'AMARELO' && (
                          <span className="inline-flex items-center gap-1 font-semibold text-[#8A500B]">
                            <Clock className="h-3.5 w-3.5 shrink-0" />
                            <span>{r.parTipo === 'SO_PDF' ? 'Só PDF' : 'Só Excel'}</span>
                          </span>
                        )}
                      </td>
                      <td
                        className="max-w-[290px] px-3 py-2.5 text-[#5E4B42]"
                        title={
                          r.planilhaDesatualizada
                            ? `${r.motivoAlerta} — ${PLANILHA_DESATUALIZADA_MSG}`
                            : r.motivoAlerta
                        }
                      >
                        {r.planilhaDesatualizada ? (
                          <div className="min-w-0 space-y-0.5">
                            <span className="inline-block rounded border border-[#EAB6AE] bg-[#FDF1EF] px-1.5 py-0.5 text-[10px] font-bold leading-tight text-[#991B1B] whitespace-nowrap">
                              {PLANILHA_DESATUALIZADA_TAG}
                            </span>
                            <p className="truncate text-[11px] text-[#6E5A50]">
                              {r.motivoAlerta
                                .replace(`${PLANILHA_DESATUALIZADA_TAG} · `, '')
                                .replace(PLANILHA_DESATUALIZADA_TAG, '')}
                            </p>
                          </div>
                        ) : (
                          <span className="block truncate">{r.motivoAlerta}</span>
                        )}
                      </td>
                      <td className="px-4 py-2.5 text-right whitespace-nowrap">
                        <button
                          type="button"
                          onClick={() => setSelectedRowId(r.id)}
                          className="h-8 rounded-lg border border-[#D8CBB9] bg-white px-2.5 text-[11px] font-semibold text-[#2D1B14] transition-colors hover:border-[#2D1B14] hover:bg-[#F5ECE2] whitespace-nowrap"
                        >
                          Auditoria Avançada
                        </button>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>

            {filteredRows.length > visibleLimit && (
              <div className="border-t border-[#EFE7DC] bg-[#FBF6EE] px-4 py-2.5 text-center">
                <button
                  type="button"
                  onClick={() => setVisibleLimit((l) => l + 60)}
                  className="text-xs font-semibold text-[#D94826] hover:underline"
                >
                  Mostrar mais 60 registros ({filteredRows.length - visibleLimit} restante(s))
                </button>
              </div>
            )}
          </>
        )}
      </section>

      <AuditoriaAvancadaDrawer
        row={selectedRow}
        onClose={() => setSelectedRowId(null)}
        onSaveValorPago={(unitId, valorPago) => {
          onUpdateUnitValorPago(unitId, valorPago);
          onToast('Valor pago (Fase 2) atualizado.', 'ok');
        }}
      />
    </div>
  );
};

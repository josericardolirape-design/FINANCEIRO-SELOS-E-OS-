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
  ShieldCheck,
  X,
  ChevronDown,
  ChevronUp,
} from 'lucide-react';
import type {
  AppDatabase,
  MorarBemUnit,
  OsExcelSnapshot,
  SelosRecord,
  SinapiPriceEntry,
  WcExcelAnalysis,
} from '../types';
import { formatCurrencyBRL, uid } from '../lib/db';
import {
  coletarArquivosDoDrop,
  filtrarArquivosDuplicados,
  FOLDER_INPUT_ATTRS,
  isExcelOrCsvFile,
  isPdfFile,
  normalizarNomeBaseArquivo,
  separarArquivosPorTipo,
} from '../lib/fileCollector';
import { importarPlanilhaSelos } from '../lib/selosEngine';
import {
  formatarCpf,
  formatarSeloUhCodigo,
  mesclarUnidadesMorarBem,
  processarLaudoPdf,
} from '../lib/morarBemEngine';
import {
  criarAmbientesPadraoUh,
  mesclarPrecosNoBancoPorSelo,
} from '../lib/sinapiDictionary';
import {
  extrairOsExcelPorCpf,
  importarOsExcelIndividual,
} from '../lib/osAuditEngine';
import { MorarBemView } from './MorarBemView';
import { SelosView } from './SelosView';

export type BibliotecaTab = 'uploads' | 'laudos' | 'selos';

interface UploadProgressState {
  active: boolean;
  label: string;
  currentFile: string;
  total: number;
  done: number;
  imported: number;
  duplicates: number;
  errors: number;
  skippedNames: string[];
  errorMessages: string[];
  finishedAt: string | null;
}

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

function selosRecordKey(r: SelosRecord): string {
  const cpf = (r.cpfLimpo || '').replace(/\D/g, '');
  if (cpf.length === 11) {
    return `cpf:${cpf}`;
  }
  const doc = r.quadraUh || r.beneficiario || '';
  return `${doc.toLowerCase().trim()}|${(r.municipio || '').toLowerCase().trim()}|${Number(r.valorOrcado || 0).toFixed(2)}`;
}

function criarUnidadeDeOsExcel(
  snapshot: OsExcelSnapshot,
  wcAnalysis: WcExcelAnalysis,
  tetoPrograma: number
): MorarBemUnit {
  const baseVal =
    snapshot.totalCalculado > 0
      ? snapshot.totalCalculado
      : snapshot.totalReportado;
  const seloCodigo = (snapshot.seloUh || '').trim().toUpperCase();
  const seloMatch = seloCodigo.match(/^([A-Z]{1,3})(\d+)$/);
  const quadra = seloMatch ? seloMatch[1] : seloCodigo || '—';
  const uh = seloMatch ? String(Number.parseInt(seloMatch[2], 10)) : '—';
  const now = new Date().toISOString();
  const propLimpo = (snapshot.proprietario || '')
    .replace(/\.(?:xlsx|xls|xlsm|csv|pdf)$/i, '')
    .trim();

  return {
    id: uid('uh-xls'),
    nomeArquivoPdf: '',
    cabecalho: {
      selo: seloCodigo || snapshot.arquivo.replace(/\.(xlsx|xls|xlsm|csv|pdf)$/i, ''),
      poligonal: '—',
      setor: '—',
      quadra,
      unidadeHabitacional: uh,
      proprietario: propLimpo || 'Beneficiário (OS Excel)',
      cpf: snapshot.cpfLimpo ? formatarCpf(snapshot.cpfLimpo) : 'Não informado',
      cpfLimpo: snapshot.cpfLimpo || '',
      rg: '',
      telefone: '',
      bairro: '',
      cidade: '—',
      estado: 'PE',
      endereco: '',
      cep: '',
      diagnosticoInicial:
        Math.abs(snapshot.erroSoma) > 0.5
          ? 'Divergência de soma detectada na planilha OS Excel.'
          : 'Carregado via planilha OS Excel.',
      diagnosticoWc: wcAnalysis.temCeramicaWc
        ? 'existente_com_reforma'
        : 'ausente',
      valorTotalLaudo: Number(baseVal.toFixed(2)),
      auditoriaReconciliacao:
        Math.abs(snapshot.erroSoma) > 0.5
          ? `Divergência de soma na planilha OS Excel (dif. R$ ${snapshot.erroSoma.toFixed(2)}).`
          : `Carregado pela planilha OS Excel (${snapshot.itens.length} itens). Envie o PDF para cruzar item a item.`,
    },
    limiteOrcamento: tetoPrograma || 16200,
    valorOriginal: Number(baseVal.toFixed(2)),
    saldoInicial: Number(Math.max(0, (tetoPrograma || 16200) - baseVal).toFixed(2)),
    itens: [],
    complementos: [],
    ambientes: criarAmbientesPadraoUh(),
    osExcelSnapshot: snapshot,
    wcAnaliseExcel: wcAnalysis,
    createdAt: now,
    updatedAt: now,
  };
}

const IMPORTED_SELOS_FILES_KEY = 'analise_os_imported_selos_files_v1';

function loadImportedSelosFileKeys(): Set<string> {
  try {
    const raw = localStorage.getItem(IMPORTED_SELOS_FILES_KEY);
    if (!raw) return new Set();
    const arr = JSON.parse(raw);
    return new Set(Array.isArray(arr) ? arr.map(String) : []);
  } catch {
    return new Set();
  }
}

function saveImportedSelosFileKeys(keys: Set<string>) {
  try {
    localStorage.setItem(
      IMPORTED_SELOS_FILES_KEY,
      JSON.stringify(Array.from(keys).slice(-500))
    );
  } catch {
    // ignore storage quota errors
  }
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

  // Refs for BOTH files AND folders on every upload card
  const pdfFilesRef = useRef<HTMLInputElement>(null);
  const pdfFolderRef = useRef<HTMLInputElement>(null);
  const osExcelFilesRef = useRef<HTMLInputElement>(null);
  const osExcelFolderRef = useRef<HTMLInputElement>(null);
  const selosExcelFilesRef = useRef<HTMLInputElement>(null);
  const selosExcelFolderRef = useRef<HTMLInputElement>(null);
  const mixedFolderRef = useRef<HTMLInputElement>(null);

  const [blockDuplicates, setBlockDuplicates] = useState(true);
  const [progress, setProgress] = useState<UploadProgressState | null>(null);
  const [showSkippedList, setShowSkippedList] = useState(false);
  const [showErrorList, setShowErrorList] = useState(false);
  const [isDragging, setIsDragging] = useState(false);
  const [search, setSearch] = useState('');

  const isBusy = Boolean(progress?.active);

  const getExistingPdfKeys = (units: MorarBemUnit[]) => {
    const keys = new Set<string>();
    for (const u of units) {
      if (u.nomeArquivoPdf) {
        keys.add(normalizarNomeBaseArquivo(u.nomeArquivoPdf));
      }
    }
    return keys;
  };

  const getExistingOsExcelKeys = (units: MorarBemUnit[]) => {
    const keys = new Set<string>();
    for (const u of units) {
      if (u.osExcelSnapshot?.arquivo) {
        keys.add(normalizarNomeBaseArquivo(u.osExcelSnapshot.arquivo));
      }
    }
    return keys;
  };

  const prepareFilesWithDedup = (rawFiles: File[], existingKeys: Set<string>) => {
    if (!blockDuplicates) {
      return {
        toProcess: rawFiles,
        dupCount: 0,
        skippedNames: [] as string[],
      };
    }
    const { uniqueFiles, skippedInBatch, skippedExisting } =
      filtrarArquivosDuplicados(rawFiles, existingKeys);
    const skippedNames = [
      ...skippedInBatch.map((s) =>
        s.reason === 'SEM_ARQUIVO_CANONICO'
          ? `${s.name} [SEM_ARQUIVO_CANONICO]`
          : s.reason === 'DUPLICADO_CANONICO_SUPERADO'
            ? `${s.name} [CANÔNICO_SUPERADO por ${s.keptName}]`
            : `${s.name} [DUPLICADO_POR_VERSAO · mantido ${s.keptName}]`
      ),
      ...skippedExisting.map((s) => `${s.name} [JA_IMPORTADO]`),
    ];
    return {
      toProcess: uniqueFiles,
      dupCount: skippedNames.length,
      skippedNames,
    };
  };

  const handleImportPdfs = async (
    files: File[],
    seedUnits?: MorarBemUnit[],
    seedBanco?: Record<string, SinapiPriceEntry>,
    seedPorSelo?: Record<string, Record<string, SinapiPriceEntry>>,
    skipCommit?: boolean
  ): Promise<{
    units: MorarBemUnit[];
    sinapiBanco: Record<string, SinapiPriceEntry>;
    sinapiPorSelo: Record<string, Record<string, SinapiPriceEntry>>;
    importedCount: number;
  }> => {
    const baseUnits = seedUnits ?? db.morarBemUnits;
    const nextBanco: Record<string, SinapiPriceEntry> = {
      ...(seedBanco ?? db.sinapiBanco),
    };
    let nextPorSelo: Record<string, Record<string, SinapiPriceEntry>> = {
      ...(seedPorSelo ?? db.sinapiPorSelo ?? {}),
    };

    const pdfs = files.filter(isPdfFile);
    if (pdfs.length === 0) {
      onToast('Nenhum arquivo PDF válido encontrado.', 'info');
      return {
        units: baseUnits,
        sinapiBanco: nextBanco,
        sinapiPorSelo: nextPorSelo,
        importedCount: 0,
      };
    }

    const { toProcess, dupCount, skippedNames } = prepareFilesWithDedup(
      pdfs,
      getExistingPdfKeys(baseUnits)
    );

    if (toProcess.length === 0) {
      setProgress({
        active: false,
        label: 'Laudos OS em PDF',
        currentFile: '',
        total: pdfs.length,
        done: pdfs.length,
        imported: 0,
        duplicates: dupCount,
        errors: 0,
        skippedNames,
        errorMessages: [],
        finishedAt: new Date().toLocaleTimeString('pt-BR'),
      });
      onToast(
        `Todos os ${dupCount} PDF(s) selecionados já estavam importados ou eram versões duplicadas.`,
        'info'
      );
      return {
        units: baseUnits,
        sinapiBanco: nextBanco,
        sinapiPorSelo: nextPorSelo,
        importedCount: 0,
      };
    }

    setShowSkippedList(false);
    setShowErrorList(false);
    setProgress({
      active: true,
      label: 'Importando Laudos OS em PDF',
      currentFile: toProcess[0].name,
      total: toProcess.length,
      done: 0,
      imported: 0,
      duplicates: dupCount,
      errors: 0,
      skippedNames,
      errorMessages: [],
      finishedAt: null,
    });

    const newPdfUnits: MorarBemUnit[] = [];
    const errorMessages: string[] = [];
    let ok = 0;
    let fail = 0;

    try {
      for (let i = 0; i < toProcess.length; i++) {
        const f = toProcess[i];
        setProgress((prev) =>
          prev
            ? {
                ...prev,
                currentFile: f.name,
                done: i,
                imported: ok,
                errors: fail,
              }
            : prev
        );
        try {
          const { unit, seloChave, novosPrecos } = await processarLaudoPdf(
            f,
            nextBanco,
            nextPorSelo
          );
          newPdfUnits.push(unit);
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
        } catch (err) {
          fail += 1;
          const msg =
            err instanceof Error ? err.message : 'Erro desconhecido ao ler PDF';
          console.error('[Biblioteca PDF]', f.name, err);
          if (errorMessages.length < 30) {
            errorMessages.push(`${f.name}: ${msg}`);
          }
        }
      }

      const mergedUnits =
        newPdfUnits.length > 0
          ? mesclarUnidadesMorarBem(baseUnits, newPdfUnits)
          : baseUnits;

      if (!skipCommit && newPdfUnits.length > 0) {
        onBatchImport({
          selosRecords: [],
          morarBemUnits: newPdfUnits,
          sinapiBanco: nextBanco,
          sinapiPorSelo: nextPorSelo,
        });
      }

      setProgress({
        active: false,
        label: 'Laudos OS em PDF',
        currentFile: '',
        total: toProcess.length,
        done: toProcess.length,
        imported: ok,
        duplicates: dupCount,
        errors: fail,
        skippedNames,
        errorMessages,
        finishedAt: new Date().toLocaleTimeString('pt-BR'),
      });

      const parts = [`${ok} importado(s)`];
      if (dupCount > 0) parts.push(`${dupCount} duplicado(s) ignorado(s)`);
      if (fail > 0) parts.push(`${fail} erro(s)`);
      onToast(`PDFs: ${parts.join(' · ')}.`, ok > 0 ? 'ok' : 'err');

      return {
        units: mergedUnits,
        sinapiBanco: nextBanco,
        sinapiPorSelo: nextPorSelo,
        importedCount: ok,
      };
    } catch (err) {
      console.error('[Biblioteca PDF Batch]', err);
      setProgress((prev) => (prev ? { ...prev, active: false } : prev));
      return {
        units: baseUnits,
        sinapiBanco: nextBanco,
        sinapiPorSelo: nextPorSelo,
        importedCount: ok,
      };
    }
  };

  const handleImportOsExcel = async (
    files: File[],
    seedUnits?: MorarBemUnit[],
    seedPorSelo?: Record<string, Record<string, SinapiPriceEntry>>,
    seedBanco?: Record<string, SinapiPriceEntry>
  ) => {
    const xlsFiles = files.filter(isExcelOrCsvFile);
    if (xlsFiles.length === 0) {
      onToast('Nenhuma planilha Excel/CSV encontrada.', 'info');
      return;
    }

    const baseUnits = seedUnits ?? db.morarBemUnits;
    const { toProcess, dupCount, skippedNames } = prepareFilesWithDedup(
      xlsFiles,
      getExistingOsExcelKeys(baseUnits)
    );

    if (toProcess.length === 0) {
      setProgress({
        active: false,
        label: 'Planilhas OS em Excel',
        currentFile: '',
        total: xlsFiles.length,
        done: xlsFiles.length,
        imported: 0,
        duplicates: dupCount,
        errors: 0,
        skippedNames,
        errorMessages: [],
        finishedAt: new Date().toLocaleTimeString('pt-BR'),
      });
      onToast(
        `Todas as ${dupCount} planilha(s) OS já estavam importadas ou eram versões duplicadas.`,
        'info'
      );
      return;
    }

    setShowSkippedList(false);
    setShowErrorList(false);
    setProgress({
      active: true,
      label: 'Auditando Planilhas OS em Excel',
      currentFile: toProcess[0].name,
      total: toProcess.length,
      done: 0,
      imported: 0,
      duplicates: dupCount,
      errors: 0,
      skippedNames,
      errorMessages: [],
      finishedAt: null,
    });

    const nextUnits = baseUnits.map((u) => ({ ...u }));
    const unitIdxByCpf = new Map<string, number>();
    const unitIdxByFileNoCpf = new Map<string, number>();
    for (let i = 0; i < nextUnits.length; i++) {
      const u = nextUnits[i];
      const uCpf = u.cabecalho.cpfLimpo;
      if (uCpf && uCpf.length === 11) {
        if (!unitIdxByCpf.has(uCpf)) unitIdxByCpf.set(uCpf, i);
      } else if (u.osExcelSnapshot?.arquivo) {
        unitIdxByFileNoCpf.set(
          normalizarNomeBaseArquivo(u.osExcelSnapshot.arquivo),
          i
        );
      }
    }

    const changedUnitsMap = new Map<string, MorarBemUnit>();
    let nextPorSelo = { ...(seedPorSelo ?? db.sinapiPorSelo ?? {}) };
    const nextBanco = { ...(seedBanco ?? db.sinapiBanco) };
    const errorMessages: string[] = [];
    const allSkippedNames = [...skippedNames];
    let totalDupCount = dupCount;
    let matched = 0;
    let createdFromExcel = 0;
    let errosCalc = 0;
    let comCeramica = 0;
    let fail = 0;
    const teto = db.tetoPrograma || 16200;

    let lastUiUpdate = 0;

    try {
      for (let i = 0; i < toProcess.length; i++) {
        const f = toProcess[i];
        const now = performance.now();
        if (i === 0 || i === toProcess.length - 1 || now - lastUiUpdate > 120) {
          lastUiUpdate = now;
          setProgress((prev) =>
            prev
              ? {
                  ...prev,
                  currentFile: f.name,
                  done: i,
                  imported: matched + createdFromExcel,
                  duplicates: totalDupCount,
                  errors: fail,
                }
              : prev
          );
        }
        if (i > 0 && i % 8 === 0) {
          await new Promise<void>((r) => window.setTimeout(r, 0));
        }
        try {
          const multiRecords = await extrairOsExcelPorCpf(f);
          const recordsToApply =
            multiRecords.length > 0
              ? multiRecords
              : [await importarOsExcelIndividual(f)];

          let anyValid = false;
          for (const { snapshot, wcAnalysis, sinapiEntries } of recordsToApply) {
            if (snapshot.itens.length === 0 && snapshot.totalReportado <= 0) {
              continue;
            }
            anyValid = true;
            if (Math.abs(snapshot.erroSoma) > 0.5) errosCalc += 1;
            if (wcAnalysis.temCeramicaWc) comCeramica += 1;

            // Regra estrita: vincula SOMENTE pelo CPF (11 dígitos).
            // Nunca vincula apenas pelo Selo/UH para não sobrescrever famílias diferentes!
            const cpfKey =
              snapshot.cpfLimpo && snapshot.cpfLimpo.length === 11
                ? snapshot.cpfLimpo
                : '';
            const fileBaseKey = normalizarNomeBaseArquivo(f.name);
            let idx = cpfKey ? unitIdxByCpf.get(cpfKey) : undefined;
            if (idx === undefined && !cpfKey && fileBaseKey) {
              idx = unitIdxByFileNoCpf.get(fileBaseKey);
            }

            if (idx !== undefined && idx >= 0) {
              const existing = nextUnits[idx];
              const prevSnap = existing.osExcelSnapshot;
              const isIdenticalContent =
                Boolean(prevSnap) &&
                Math.abs(
                  (prevSnap?.totalCalculado || 0) - (snapshot.totalCalculado || 0)
                ) < 0.01 &&
                Math.abs(
                  (prevSnap?.totalReportado || 0) - (snapshot.totalReportado || 0)
                ) < 0.01 &&
                (prevSnap?.itens.length || 0) === snapshot.itens.length;

              if (blockDuplicates && isIdenticalContent) {
                totalDupCount += 1;
                if (allSkippedNames.length < 250) {
                  allSkippedNames.push(
                    `${f.name} (CPF ${cpfKey ? formatarCpf(cpfKey) : 'sem CPF'} já salvo com os mesmos valores)`
                  );
                }
                continue;
              }

              const updatedUnit: MorarBemUnit = {
                ...existing,
                osExcelSnapshot: snapshot,
                wcAnaliseExcel: wcAnalysis,
                updatedAt: new Date().toISOString(),
              };
              nextUnits[idx] = updatedUnit;
              changedUnitsMap.set(updatedUnit.id, updatedUnit);
              const seloKey =
                existing.cabecalho.selo ||
                existing.cabecalho.quadra ||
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
            } else {
              // Cria nova unidade independente para cada CPF distinto (mesmo sem PDF)
              const novaUnit = criarUnidadeDeOsExcel(snapshot, wcAnalysis, teto);
              const newIdx = nextUnits.length;
              nextUnits.push(novaUnit);
              changedUnitsMap.set(novaUnit.id, novaUnit);
              if (cpfKey) {
                unitIdxByCpf.set(cpfKey, newIdx);
              } else if (fileBaseKey) {
                unitIdxByFileNoCpf.set(fileBaseKey, newIdx);
              }
              const seloKey = novaUnit.cabecalho.selo || snapshot.seloUh || 'GERAL';
              if (sinapiEntries.length > 0) {
                nextPorSelo = mesclarPrecosNoBancoPorSelo(
                  nextPorSelo,
                  seloKey,
                  sinapiEntries
                );
              }
              createdFromExcel += 1;
            }
          }

          if (!anyValid) {
            fail += 1;
            if (errorMessages.length < 30) {
              errorMessages.push(
                `${f.name}: nenhuma tabela de serviços/valores encontrada neste arquivo (verifique se contém colunas de Descrição e Quantidade/Total).`
              );
            }
          }
        } catch (err) {
          fail += 1;
          const msg =
            err instanceof Error ? err.message : 'Erro desconhecido ao ler Excel';
          console.error('[Biblioteca OS Excel]', f.name, err);
          if (errorMessages.length < 30) {
            errorMessages.push(`${f.name}: ${msg}`);
          }
        }
      }

      const changedUnits = Array.from(changedUnitsMap.values());
      if (changedUnits.length > 0) {
        onBatchImport({
          selosRecords: [],
          morarBemUnits: changedUnits,
          sinapiBanco: nextBanco,
          sinapiPorSelo: nextPorSelo,
        });
      }

      const totalOk = matched + createdFromExcel;
      setProgress({
        active: false,
        label: 'Planilhas OS em Excel',
        currentFile: '',
        total: toProcess.length,
        done: toProcess.length,
        imported: totalOk,
        duplicates: totalDupCount,
        errors: fail,
        skippedNames: allSkippedNames,
        errorMessages,
        finishedAt: new Date().toLocaleTimeString('pt-BR'),
      });

      const parts = [];
      if (createdFromExcel > 0)
        parts.push(`${createdFromExcel} novo(s) CPF(s)`);
      if (matched > 0) parts.push(`${matched} atualizado(s) por CPF`);
      if (errosCalc > 0) parts.push(`${errosCalc} erro(s) soma`);
      if (comCeramica > 0) parts.push(`${comCeramica} c/ cerâm. WC`);
      if (totalDupCount > 0)
        parts.push(`${totalDupCount} duplicado(s) ignorado(s)`);
      if (fail > 0) parts.push(`${fail} erro(s)`);
      onToast(
        `OS Excel: ${parts.join(' · ') || 'nenhuma alteração (tudo já estava salvo)'}.`,
        totalOk > 0 ? 'ok' : totalDupCount > 0 ? 'info' : 'err'
      );
    } catch (err) {
      console.error('[Biblioteca OS Excel Batch]', err);
      setProgress((prev) => (prev ? { ...prev, active: false } : prev));
    }
  };

  const handleImportSelosExcel = async (files: File[]) => {
    const xlsFiles = files.filter(isExcelOrCsvFile);
    if (xlsFiles.length === 0) {
      onToast('Nenhuma planilha Excel/CSV selecionada.', 'info');
      return;
    }

    const importedKeys = loadImportedSelosFileKeys();
    const { toProcess, dupCount, skippedNames } = prepareFilesWithDedup(
      xlsFiles,
      importedKeys
    );

    if (toProcess.length === 0) {
      setProgress({
        active: false,
        label: 'Planilha Consolidada Selos',
        currentFile: '',
        total: xlsFiles.length,
        done: xlsFiles.length,
        imported: 0,
        duplicates: dupCount,
        errors: 0,
        skippedNames,
        errorMessages: [],
        finishedAt: new Date().toLocaleTimeString('pt-BR'),
      });
      onToast(
        `Todas as ${dupCount} planilha(s) Selos já foram importadas ou eram versões duplicadas.`,
        'info'
      );
      return;
    }

    setShowSkippedList(false);
    setShowErrorList(false);
    setProgress({
      active: true,
      label: 'Importando Planilha Consolidada Selos',
      currentFile: toProcess[0].name,
      total: toProcess.length,
      done: 0,
      imported: 0,
      duplicates: dupCount,
      errors: 0,
      skippedNames,
      errorMessages: [],
      finishedAt: null,
    });

    const existingRowKeys = new Set(db.selosRecords.map(selosRecordKey));
    const newSelos: SelosRecord[] = [];
    const errorMessages: string[] = [];
    let dupRows = 0;
    let fail = 0;
    let okFiles = 0;

    try {
      for (let i = 0; i < toProcess.length; i++) {
        const f = toProcess[i];
        setProgress((prev) =>
          prev
            ? {
                ...prev,
                currentFile: f.name,
                done: i,
                imported: newSelos.length,
                errors: fail,
              }
            : prev
        );
        try {
          const res = await importarPlanilhaSelos(f);
          if (res.records.length > 0) {
            for (const rec of res.records) {
              const rk = selosRecordKey(rec);
              if (blockDuplicates && existingRowKeys.has(rk)) {
                dupRows += 1;
                continue;
              }
              existingRowKeys.add(rk);
              newSelos.push(rec);
            }
            importedKeys.add(normalizarNomeBaseArquivo(f.name));
            okFiles += 1;
          } else {
            fail += 1;
            if (errorMessages.length < 30) {
              errorMessages.push(
                `${f.name}: nenhuma linha financeira consolidada reconhecida. Se for OS individual, use o cartão "2. Planilhas OS em Excel".`
              );
            }
          }
        } catch (err) {
          fail += 1;
          const msg =
            err instanceof Error ? err.message : 'Erro desconhecido ao ler planilha';
          console.error('[Biblioteca Selos Excel]', f.name, err);
          if (errorMessages.length < 30) {
            errorMessages.push(`${f.name}: ${msg}`);
          }
        }
      }

      if (okFiles > 0) {
        saveImportedSelosFileKeys(importedKeys);
      }

      if (newSelos.length > 0) {
        onBatchImport({
          selosRecords: newSelos,
          morarBemUnits: [],
          sinapiBanco: db.sinapiBanco,
          sinapiPorSelo: db.sinapiPorSelo || {},
        });
      }

      setProgress({
        active: false,
        label: 'Planilha Consolidada Selos',
        currentFile: '',
        total: toProcess.length,
        done: toProcess.length,
        imported: newSelos.length,
        duplicates: dupCount + (dupRows > 0 ? 1 : 0),
        errors: fail,
        skippedNames:
          dupRows > 0
            ? [...skippedNames, `${dupRows} linha(s) duplicada(s) ignorada(s)`]
            : skippedNames,
        errorMessages,
        finishedAt: new Date().toLocaleTimeString('pt-BR'),
      });

      const parts = [`${newSelos.length} registro(s) novo(s)`];
      if (dupCount > 0) parts.push(`${dupCount} arq. duplicado(s)`);
      if (dupRows > 0) parts.push(`${dupRows} linha(s) já existente(s)`);
      if (fail > 0) parts.push(`${fail} erro(s)`);
      onToast(
        `Selos Excel: ${parts.join(' · ')}.`,
        newSelos.length > 0 ? 'ok' : 'err'
      );
    } catch (err) {
      console.error('[Biblioteca Selos Batch]', err);
      setProgress((prev) => (prev ? { ...prev, active: false } : prev));
    }
  };

  const handleMixedDropOrPick = async (rawFiles: File[]) => {
    const { excelFiles, pdfFiles, ignoredCount } = separarArquivosPorTipo(rawFiles);
    if (excelFiles.length === 0 && pdfFiles.length === 0) {
      onToast('Nenhum arquivo Excel (.xlsx, .xls, .csv) ou PDF encontrado.', 'info');
      return;
    }

    let currentUnits = db.morarBemUnits;
    let currentBanco = db.sinapiBanco;
    let currentPorSelo = db.sinapiPorSelo || {};

    // Passa o resultado fresco de PDFs diretamente para o processamento de OS Excel
    // evitando estado React obsoleto no mesmo lote!
    if (pdfFiles.length > 0) {
      const pdfRes = await handleImportPdfs(
        pdfFiles,
        currentUnits,
        currentBanco,
        currentPorSelo,
        excelFiles.length > 0 // só grava no final junto com Excel se houver Excel
      );
      currentUnits = pdfRes.units;
      currentBanco = pdfRes.sinapiBanco;
      currentPorSelo = pdfRes.sinapiPorSelo;
    }

    if (excelFiles.length > 0) {
      await handleImportOsExcel(
        excelFiles,
        currentUnits,
        currentPorSelo,
        currentBanco
      );
    }

    if (ignoredCount > 0) {
      onToast(`${ignoredCount} arquivo(s) não suportado(s) ignorado(s).`, 'info');
    }
  };

  const stats = useMemo(() => {
    const totalPdfs = db.morarBemUnits.filter((u) => Boolean(u.nomeArquivoPdf)).length;
    const totalUnits = db.morarBemUnits.length;
    const comOsExcel = db.morarBemUnits.filter((u) => Boolean(u.osExcelSnapshot)).length;
    const comErroSoma = db.morarBemUnits.filter(
      (u) => u.osExcelSnapshot && Math.abs(u.osExcelSnapshot.erroSoma) > 0.5
    ).length;
    const totalSelos = db.selosRecords.length;
    const selosComPreco = Object.keys(db.sinapiPorSelo || {}).length;

    const selosCpfs = new Set(
      db.selosRecords
        .map((r) => (r.cpfLimpo || '').replace(/\D/g, ''))
        .filter((c) => c.length === 11)
    );
    const pdfCpfs = new Set(
      db.morarBemUnits
        .filter((u) => Boolean(u.nomeArquivoPdf))
        .map((u) => (u.cabecalho.cpfLimpo || '').replace(/\D/g, ''))
        .filter((c) => c.length === 11)
    );
    let ausenteNoExcel = 0;
    for (const u of db.morarBemUnits) {
      if (!u.nomeArquivoPdf) continue;
      const cpf = (u.cabecalho.cpfLimpo || '').replace(/\D/g, '');
      const hasExcel = Boolean(u.osExcelSnapshot) || (cpf.length === 11 && selosCpfs.has(cpf));
      if (!hasExcel) ausenteNoExcel += 1;
    }
    let ausenteNoPdf = 0;
    for (const u of db.morarBemUnits) {
      if (!u.nomeArquivoPdf && u.osExcelSnapshot) ausenteNoPdf += 1;
    }
    for (const r of db.selosRecords) {
      const cpf = (r.cpfLimpo || '').replace(/\D/g, '');
      if (cpf.length === 11 && !pdfCpfs.has(cpf)) ausenteNoPdf += 1;
    }

    return {
      totalPdfs,
      totalUnits,
      comOsExcel,
      comErroSoma,
      totalSelos,
      selosComPreco,
      ausenteNoExcel,
      ausenteNoPdf,
      orfaosTotal: ausenteNoExcel + ausenteNoPdf,
    };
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

  const pct =
    progress && progress.total > 0
      ? Math.min(100, Math.round((progress.done / progress.total) * 100))
      : 0;

  return (
    <div className="space-y-6">
      <div className="flex flex-col gap-4 lg:flex-row lg:items-end lg:justify-between">
        <div>
          <p className="text-xs font-medium text-[#857065]">
            Área única de upload (Excel + PDF) · chave única CPF · bloqueio automático de versões
          </p>
          <h1 className="mt-1 text-2xl font-extrabold tracking-tight text-[#2D1B14]">
            Importar Arquivos
          </h1>
        </div>

        <div className="flex flex-wrap items-center gap-1 rounded-xl border border-[#E8DFD3] bg-white p-1 self-start lg:self-auto">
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
                  ? 'bg-[#2D1B14] text-white'
                  : 'text-[#5E4B42] hover:bg-[#F7F1E8] hover:text-[#2D1B14]'
              }`}
            >
              <Icon className="h-3.5 w-3.5 shrink-0" />
              <span>{label}</span>
            </button>
          ))}
        </div>
      </div>

      {tab === 'uploads' && (
        <div className="space-y-5">
          {/* Hidden inputs — arquivos e pastas para TODOS os tipos */}
          <input
            ref={pdfFilesRef}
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
            ref={pdfFolderRef}
            type="file"
            accept=".pdf,application/pdf"
            multiple
            className="hidden"
            onChange={(e) => {
              const files = Array.from(e.target.files || []);
              e.target.value = '';
              if (files.length > 0) void handleImportPdfs(files);
            }}
            {...(FOLDER_INPUT_ATTRS as React.InputHTMLAttributes<HTMLInputElement>)}
          />
          <input
            ref={osExcelFilesRef}
            type="file"
            accept=".xlsx,.xls,.csv"
            multiple
            className="hidden"
            onChange={(e) => {
              const files = Array.from(e.target.files || []);
              e.target.value = '';
              if (files.length > 0) void handleImportOsExcel(files);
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
              if (files.length > 0) void handleImportOsExcel(files);
            }}
            {...(FOLDER_INPUT_ATTRS as React.InputHTMLAttributes<HTMLInputElement>)}
          />
          <input
            ref={selosExcelFilesRef}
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
            ref={selosExcelFolderRef}
            type="file"
            accept=".xlsx,.xls,.csv"
            multiple
            className="hidden"
            onChange={(e) => {
              const files = Array.from(e.target.files || []);
              e.target.value = '';
              if (files.length > 0) void handleImportSelosExcel(files);
            }}
            {...(FOLDER_INPUT_ATTRS as React.InputHTMLAttributes<HTMLInputElement>)}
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

          {/* Contadores obrigatórios: Lidos · Bloqueados (duplicados) · Órfãos */}
          <div className="grid gap-3 sm:grid-cols-3">
            <div className="rounded-2xl border border-[#E8DFD3] bg-white p-4">
              <p className="text-xs font-semibold text-[#857065]">Lidos</p>
              <p className="mt-1.5 font-mono text-2xl font-extrabold text-[#1F5A37] tabular-nums">
                {stats.totalPdfs + stats.comOsExcel + stats.totalSelos}
              </p>
              <p className="mt-1 text-[11px] text-[#857065]">
                {stats.totalPdfs} PDF · {stats.comOsExcel} OS Excel · {stats.totalSelos} Selos
              </p>
            </div>
            <div className="rounded-2xl border border-[#E8DFD3] bg-white p-4">
              <p className="text-xs font-semibold text-[#857065]">
                Bloqueados (duplicados)
              </p>
              <p className="mt-1.5 font-mono text-2xl font-extrabold text-[#9A5B0C] tabular-nums">
                {progress?.duplicates ?? 0}
              </p>
              <p className="mt-1 text-[11px] text-[#857065]">
                No último lote (cópias, versões e sem canônico)
              </p>
            </div>
            <div className="rounded-2xl border border-[#E8DFD3] bg-white p-4">
              <p className="text-xs font-semibold text-[#857065]">Órfãos</p>
              <p className="mt-1.5 font-mono text-2xl font-extrabold text-[#2D1B14] tabular-nums">
                {stats.orfaosTotal}
              </p>
              <p className="mt-1 text-[11px] text-[#857065]">
                {stats.ausenteNoExcel} AUSENTE_NO_EXCEL · {stats.ausenteNoPdf} AUSENTE_NO_PDF
              </p>
            </div>
          </div>

          {/* Proteção anti-duplicados / versões (1), (2) */}
          <div className="flex flex-col gap-3 rounded-2xl border border-[#E8DFD3] bg-white px-5 py-3.5 sm:flex-row sm:items-center sm:justify-between">
            <div className="flex items-center gap-2.5 text-xs text-[#5E4B42]">
              <ShieldCheck className="h-4 w-4 shrink-0 text-[#2B7A4B]" />
              <span>
                <strong className="text-[#2D1B14]">Trava anti-duplicidade ativa (CPF + arquivo):</strong> nunca mistura pessoas diferentes com o mesmo selo e bloqueia repetidos e cópias como{' '}
                <code className="rounded bg-[#F5ECE2] px-1 py-0.5 font-mono text-[11px] text-[#2D1B14]">(1)</code>,{' '}
                <code className="rounded bg-[#F5ECE2] px-1 py-0.5 font-mono text-[11px] text-[#2D1B14]">(2)</code>,{' '}
                <code className="rounded bg-[#F5ECE2] px-1 py-0.5 font-mono text-[11px] text-[#2D1B14]">- cópia</code>.
              </span>
            </div>
            <label className="inline-flex cursor-pointer items-center gap-2 text-xs font-semibold text-[#2D1B14] whitespace-nowrap select-none">
              <input
                type="checkbox"
                checked={blockDuplicates}
                onChange={(e) => setBlockDuplicates(e.target.checked)}
                className="h-4 w-4 rounded border-[#D0C0AE] accent-[#D94826]"
              />
              Ignorar duplicados e versões
            </label>
          </div>

          {/* Barra de Progressão em Tempo Real / Resumo */}
          {progress && (
            <section className="overflow-hidden rounded-2xl border border-[#E8DFD3] bg-white p-5">
              <div className="flex items-start justify-between gap-3">
                <div className="min-w-0">
                  <div className="flex items-center gap-2.5">
                    {progress.active && (
                      <span className="h-3.5 w-3.5 shrink-0 animate-spin rounded-full border-2 border-[#D94826] border-t-transparent" />
                    )}
                    <h2 className="text-sm font-bold text-[#2D1B14]">
                      {progress.active
                        ? `${progress.label}...`
                        : `Concluído: ${progress.label}`}
                    </h2>
                    <span className="font-mono text-xs font-bold text-[#D94826] tabular-nums">
                      {pct}%
                    </span>
                  </div>
                  <p className="mt-1 truncate text-xs text-[#5E4B42]">
                    {progress.active
                      ? `Lendo (${Math.min(progress.done + 1, progress.total)}/${progress.total}): ${progress.currentFile}`
                      : `Finalizado às ${progress.finishedAt || ''}`}
                  </p>
                </div>

                {!progress.active && (
                  <button
                    type="button"
                    onClick={() => setProgress(null)}
                    className="rounded-lg p-1.5 text-[#857065] hover:bg-[#F5ECE2] hover:text-[#2D1B14]"
                    aria-label="Fechar resumo"
                  >
                    <X className="h-4 w-4" />
                  </button>
                )}
              </div>

              <div className="mt-3.5 h-3 w-full overflow-hidden rounded-full bg-[#F2E9DD]">
                <div
                  className={`h-full rounded-full transition-all duration-200 ${
                    progress.active ? 'bg-[#D94826]' : progress.errors > 0 && progress.imported === 0 ? 'bg-[#B91C1C]' : 'bg-[#2B7A4B]'
                  }`}
                  style={{ width: `${Math.max(progress.active ? 3 : 0, pct)}%` }}
                />
              </div>

              <div className="mt-3 flex flex-wrap items-center gap-x-5 gap-y-1.5 font-mono text-xs tabular-nums">
                <span className="text-[#5E4B42]">
                  Processados: <strong className="text-[#2D1B14]">{progress.done}/{progress.total}</strong>
                </span>
                <span className="text-[#2B7A4B]">
                  Importados: <strong>{progress.imported}</strong>
                </span>
                <span className="text-[#C97A16]">
                  Duplicados/versões ignorados: <strong>{progress.duplicates}</strong>
                </span>
                {progress.errors > 0 && (
                  <span className="text-[#B91C1C]">
                    Erros: <strong>{progress.errors}</strong>
                  </span>
                )}
              </div>

              {progress.errorMessages.length > 0 && (
                <div className="mt-3 border-t border-slate-100 pt-2.5">
                  <button
                    type="button"
                    onClick={() => setShowErrorList((v) => !v)}
                    className="inline-flex items-center gap-1.5 text-xs font-semibold text-rose-800 hover:text-rose-950"
                  >
                    <span>
                      {showErrorList ? 'Ocultar' : 'Ver'} detalhes dos erros ({progress.errorMessages.length})
                    </span>
                    {showErrorList ? (
                      <ChevronUp className="h-3.5 w-3.5" />
                    ) : (
                      <ChevronDown className="h-3.5 w-3.5" />
                    )}
                  </button>
                  {showErrorList && (
                    <ul className="mt-2 max-h-40 overflow-y-auto rounded-lg border border-rose-200 bg-rose-50/70 p-2.5 space-y-1 text-[11px] text-rose-950 font-mono">
                      {progress.errorMessages.map((m, i) => (
                        <li key={i}>• {m}</li>
                      ))}
                    </ul>
                  )}
                </div>
              )}

              {progress.skippedNames.length > 0 && (
                <div className="mt-3 border-t border-slate-100 pt-2.5">
                  <button
                    type="button"
                    onClick={() => setShowSkippedList((v) => !v)}
                    className="inline-flex items-center gap-1.5 text-xs font-semibold text-amber-800 hover:text-amber-950"
                  >
                    <span>
                      {showSkippedList ? 'Ocultar' : 'Ver'} arquivos duplicados/versões bloqueados ({progress.skippedNames.length})
                    </span>
                    {showSkippedList ? (
                      <ChevronUp className="h-3.5 w-3.5" />
                    ) : (
                      <ChevronDown className="h-3.5 w-3.5" />
                    )}
                  </button>
                  {showSkippedList && (
                    <ul className="mt-2 max-h-40 overflow-y-auto rounded-lg border border-amber-200 bg-amber-50/70 p-2.5 space-y-1 text-[11px] text-amber-950 font-mono">
                      {progress.skippedNames.slice(0, 100).map((n, i) => (
                        <li key={i} className="truncate">
                          • {n}
                        </li>
                      ))}
                      {progress.skippedNames.length > 100 && (
                        <li className="text-amber-800">
                          ... e mais {progress.skippedNames.length - 100} item(ns).
                        </li>
                      )}
                    </ul>
                  )}
                </div>
              )}
            </section>
          )}

          {/* 3 Cartões de Upload (TODOS com opção Arquivos + Pasta) */}
          <div className="grid gap-4 md:grid-cols-3">
            <div className="flex flex-col justify-between rounded-2xl border border-[#E8DFD3] bg-white p-5">
              <div>
                <div className="flex h-10 w-10 items-center justify-center rounded-xl bg-[#FDF0EC] text-[#D94826]">
                  <FileUp className="h-5 w-5" />
                </div>
                <h2 className="mt-4 text-sm font-bold text-[#2D1B14]">
                  1. Laudos OS em PDF
                </h2>
                <p className="mt-1 text-xs leading-relaxed text-[#5E4B42]">
                  Extrai CPF, selo, serviços discriminados, croqui com dimensões e preços SINAPI.
                </p>
              </div>
              <div className="mt-5 grid grid-cols-2 gap-2">
                <button
                  type="button"
                  disabled={isBusy}
                  onClick={() => pdfFilesRef.current?.click()}
                  className="inline-flex min-h-[40px] items-center justify-center gap-1.5 rounded-xl bg-[#D94826] px-3 text-xs font-semibold text-white transition-colors hover:bg-[#BE3C1E] disabled:opacity-50"
                >
                  <FileUp className="h-3.5 w-3.5 shrink-0" />
                  <span>Arquivos</span>
                </button>
                <button
                  type="button"
                  disabled={isBusy}
                  onClick={() => pdfFolderRef.current?.click()}
                  className="inline-flex min-h-[40px] items-center justify-center gap-1.5 rounded-xl border border-[#F2C3B5] bg-[#FDF0EC] px-3 text-xs font-semibold text-[#9C2F16] transition-colors hover:bg-[#FBE2DA] disabled:opacity-50"
                >
                  <FolderUp className="h-3.5 w-3.5 shrink-0" />
                  <span>Pasta PDF</span>
                </button>
              </div>
            </div>

            <div className="flex flex-col justify-between rounded-2xl border border-[#E8DFD3] bg-white p-5">
              <div>
                <div className="flex h-10 w-10 items-center justify-center rounded-xl bg-[#EDF7F0] text-[#2B7A4B]">
                  <FolderUp className="h-5 w-5" />
                </div>
                <h2 className="mt-4 text-sm font-bold text-[#2D1B14]">
                  2. Planilhas OS em Excel
                </h2>
                <p className="mt-1 text-xs leading-relaxed text-[#5E4B42]">
                  Lê planilhas individuais de OS (mesmo sem PDF), acha erros de cálculo e cruza elétrica/WC.
                </p>
              </div>
              <div className="mt-5 grid grid-cols-2 gap-2">
                <button
                  type="button"
                  disabled={isBusy}
                  onClick={() => osExcelFilesRef.current?.click()}
                  className="inline-flex min-h-[40px] items-center justify-center gap-1.5 rounded-xl bg-[#2B7A4B] px-3 text-xs font-semibold text-white transition-colors hover:bg-[#21613B] disabled:opacity-50"
                >
                  <FileSpreadsheet className="h-3.5 w-3.5 shrink-0" />
                  <span>Arquivos</span>
                </button>
                <button
                  type="button"
                  disabled={isBusy}
                  onClick={() => osExcelFolderRef.current?.click()}
                  className="inline-flex min-h-[40px] items-center justify-center gap-1.5 rounded-xl border border-[#BCE2C8] bg-[#EDF7F0] px-3 text-xs font-semibold text-[#1F5A37] transition-colors hover:bg-[#DDF0E3] disabled:opacity-50"
                >
                  <FolderUp className="h-3.5 w-3.5 shrink-0" />
                  <span>Pasta Excel</span>
                </button>
              </div>
            </div>

            <div className="flex flex-col justify-between rounded-2xl border border-[#E8DFD3] bg-white p-5">
              <div>
                <div className="flex h-10 w-10 items-center justify-center rounded-xl bg-[#FEF6E6] text-[#C97A16]">
                  <FileSpreadsheet className="h-5 w-5" />
                </div>
                <h2 className="mt-4 text-sm font-bold text-[#2D1B14]">
                  3. Planilha Consolidada Selos
                </h2>
                <p className="mt-1 text-xs leading-relaxed text-[#5E4B42]">
                  Importa o resumo financeiro geral (Excel/CSV) com municípios, orçados, medidos e pagos.
                </p>
              </div>
              <div className="mt-5 grid grid-cols-2 gap-2">
                <button
                  type="button"
                  disabled={isBusy}
                  onClick={() => selosExcelFilesRef.current?.click()}
                  className="inline-flex min-h-[40px] items-center justify-center gap-1.5 rounded-xl bg-[#C97A16] px-3 text-xs font-semibold text-white transition-colors hover:bg-[#AD660E] disabled:opacity-50"
                >
                  <FileSpreadsheet className="h-3.5 w-3.5 shrink-0" />
                  <span>Arquivos</span>
                </button>
                <button
                  type="button"
                  disabled={isBusy}
                  onClick={() => selosExcelFolderRef.current?.click()}
                  className="inline-flex min-h-[40px] items-center justify-center gap-1.5 rounded-xl border border-[#F6DBA2] bg-[#FEF6E6] px-3 text-xs font-semibold text-[#8A500B] transition-colors hover:bg-[#FCEACA] disabled:opacity-50"
                >
                  <FolderUp className="h-3.5 w-3.5 shrink-0" />
                  <span>Pasta Selos</span>
                </button>
              </div>
            </div>
          </div>

          {/* Área Drag & Drop mista (com leitura recursiva de pastas) */}
          <div
            onDragOver={(e) => {
              e.preventDefault();
              setIsDragging(true);
            }}
            onDragLeave={() => setIsDragging(false)}
            onDrop={async (e) => {
              e.preventDefault();
              setIsDragging(false);
              if (isBusy) return;
              const files = await coletarArquivosDoDrop(e.dataTransfer);
              if (files.length > 0) void handleMixedDropOrPick(files);
            }}
            className={`flex flex-col items-center justify-center gap-2 rounded-2xl border-2 border-dashed p-6 text-center transition-colors ${
              isDragging
                ? 'border-[#D94826] bg-[#FDF0EC]'
                : 'border-[#D8CBB9] bg-[#FFFDF9] hover:border-[#D94826]/60'
            }`}
          >
            <Layers className="h-6 w-6 text-[#D94826]" />
            <p className="text-sm font-bold text-[#2D1B14]">
              {isBusy
                ? 'Upload em andamento — acompanhe a barra de progresso acima.'
                : 'Arraste uma pasta completa ou vários arquivos PDF/Excel aqui'}
            </p>
            <p className="text-xs text-[#857065]">
              Subpastas são lidas automaticamente, duplicados/versões (1), (2) são bloqueados e tudo é vinculado pelo CPF.
            </p>
            {!isBusy && (
              <button
                type="button"
                onClick={() => mixedFolderRef.current?.click()}
                className="mt-1 text-xs font-semibold text-[#D94826] underline-offset-4 hover:underline"
              >
                Ou selecione uma pasta mista no computador
              </button>
            )}
          </div>

          {/* KPIs do Acervo */}
          <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
            <div className="rounded-2xl border border-[#E8DFD3] bg-white p-4">
              <p className="text-xs font-medium text-[#857065]">Laudos OS (PDF)</p>
              <p className="mt-1 font-mono text-xl font-bold text-[#2D1B14] tabular-nums">
                {stats.totalPdfs}
              </p>
              <p className="mt-0.5 text-[11px] text-[#857065]">
                {stats.selosComPreco} selo(s) com banco unitário
              </p>
            </div>
            <div className="rounded-2xl border border-[#E8DFD3] bg-white p-4">
              <p className="text-xs font-medium text-[#857065]">OS Excel Carregadas</p>
              <p className="mt-1 font-mono text-xl font-bold text-[#2B7A4B] tabular-nums">
                {stats.comOsExcel} / {stats.totalUnits}
              </p>
              <p className="mt-0.5 text-[11px] text-[#857065]">
                {stats.comErroSoma} com erro de soma detectado
              </p>
            </div>
            <div className="rounded-2xl border border-[#E8DFD3] bg-white p-4">
              <p className="text-xs font-medium text-[#857065]">Registros Consolidados</p>
              <p className="mt-1 font-mono text-xl font-bold text-[#2D1B14] tabular-nums">
                {stats.totalSelos}
              </p>
              <p className="mt-0.5 text-[11px] text-[#857065]">
                Planilha Valores Selos
              </p>
            </div>
            <button
              type="button"
              onClick={onGoToAudit}
              className="group flex flex-col justify-between rounded-2xl bg-[#2D1B14] p-4 text-left text-white transition-colors hover:bg-[#3F261C]"
            >
              <p className="text-xs font-medium text-[#DECFC3]">Próximo passo</p>
              <div className="mt-2 flex items-center justify-between gap-2">
                <span className="text-sm font-bold">Ir para Auditoria OS</span>
                <ArrowRight className="h-4 w-4 text-[#D94826] transition-transform group-hover:translate-x-0.5" />
              </div>
            </button>
          </div>

          {/* Acervo indexado por CPF */}
          {db.morarBemUnits.length > 0 && (
            <div className="overflow-hidden rounded-2xl border border-[#E8DFD3] bg-white">
              <div className="flex flex-col gap-3 border-b border-[#E8DFD3] p-4 sm:flex-row sm:items-center sm:justify-between">
                <h3 className="text-sm font-bold text-[#2D1B14]">
                  Documentos indexados por CPF ({filteredUnits.length})
                </h3>
                <div className="relative w-full sm:max-w-xs">
                  <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-[#857065]" />
                  <input
                    type="text"
                    value={search}
                    onChange={(e) => setSearch(e.target.value)}
                    placeholder="Buscar CPF, selo ou arquivo..."
                    className="min-h-[36px] w-full rounded-lg border border-[#E0D3C3] bg-[#FCF9F4] pl-9 pr-3 text-xs text-[#231611] focus:border-[#D94826] focus:bg-white focus:outline-none"
                  />
                </div>
              </div>
              <div className="table-scroll">
                <table className="w-full min-w-[780px] border-collapse text-xs">
                  <thead>
                    <tr className="bg-[#2D1B14] text-left font-semibold text-[#F7F1E8]">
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
                      const hasPdf = Boolean(u.nomeArquivoPdf);
                      const hasXls = Boolean(u.osExcelSnapshot);
                      const erroSoma =
                        u.osExcelSnapshot && Math.abs(u.osExcelSnapshot.erroSoma) > 0.5;
                      return (
                        <tr key={u.id} className="hover:bg-blue-50/40">
                          <td className="px-3.5 py-2.5">
                            <p className="font-mono font-bold text-[#2D1B14]">
                              {formatarSeloUhCodigo(
                                u.cabecalho.selo,
                                u.cabecalho.unidadeHabitacional,
                                u.nomeArquivoPdf
                              )}
                            </p>
                            <p className="font-mono text-[10px] text-slate-500">
                              {u.cabecalho.cpf || 'CPF não lido'}
                            </p>
                          </td>
                          <td className="px-3 py-2.5 font-medium text-slate-800">
                            {u.cabecalho.proprietario || '—'}
                          </td>
                          <td className="px-3 py-2.5 text-slate-600">
                            {hasPdf ? (
                              <span className="inline-flex items-center gap-1 text-emerald-700 font-semibold">
                                <CheckCircle2 className="h-3.5 w-3.5" />
                                {u.itens.length} itens
                              </span>
                            ) : (
                              <span className="text-slate-400">Só Excel</span>
                            )}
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
                            {hasPdf ? formatCurrencyBRL(u.valorOriginal) : '—'}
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
          embedded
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

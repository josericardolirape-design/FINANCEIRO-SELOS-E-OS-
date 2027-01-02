import {
  collection,
  deleteDoc,
  doc,
  getDoc,
  getDocs,
  limit,
  query,
  serverTimestamp,
  setDoc,
  updateDoc,
  where,
  writeBatch,
  type WriteBatch,
} from 'firebase/firestore';
import type {
  AppDatabase,
  MorarBemUnit,
  SelosRecord,
  SinapiPriceEntry,
  WcSurveyRecord,
  WireMeasurement,
} from '../types';
import {
  OperationType,
  db,
  handleFirestoreError,
} from './firebase';
import {
  buildPreExecAudit,
  formatarSeloSemZeros,
  normalizarCpf11,
  type PreExecAuditRow,
} from './preExecAudit';
import { mesclarUnidadesMorarBem } from './morarBemEngine';

const SELOS_BATCH_SIZE = 500;
const SINAPI_BANCO_BATCH_SIZE = 200;
const SINAPI_SELO_MAX_ENTRIES = 500;
const WRITE_BATCH_OP_LIMIT = 40;
const MAX_ID_LENGTH = 128;

export interface RemoteSyncManifest {
  rootHash: string | null;
  morarBemUnits: Map<string, string>;
  auditoriaOs: Map<string, string>;
  wcSurveys: Map<string, string>;
  wireMeasurements: Map<string, string>;
  sinapiPorSelo: Map<string, string>;
  sinapiBancoBatches: Map<string, string>;
  selosBatches: Map<string, string>;
  lastSyncAt: string | null;
}

export function createEmptyManifest(): RemoteSyncManifest {
  return {
    rootHash: null,
    morarBemUnits: new Map(),
    auditoriaOs: new Map(),
    wcSurveys: new Map(),
    wireMeasurements: new Map(),
    sinapiPorSelo: new Map(),
    sinapiBancoBatches: new Map(),
    selosBatches: new Map(),
    lastSyncAt: null,
  };
}

function fnv1aHash(str: string): string {
  let h1 = 0x811c9dc5;
  let h2 = 0x01000193;
  for (let i = 0; i < str.length; i++) {
    const ch = str.charCodeAt(i);
    h1 ^= ch;
    h1 = Math.imul(h1, 0x01000193);
    h2 ^= ch + (i & 0xff);
    h2 = Math.imul(h2, 0x85ebca6b);
  }
  return `${(h1 >>> 0).toString(16).padStart(8, '0')}${(h2 >>> 0)
    .toString(16)
    .padStart(8, '0')}`;
}

export function sanitizeDocId(raw: string, prefix: string): string {
  const cleaned = raw
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/[^a-zA-Z0-9_\-]/g, '_')
    .replace(/_+/g, '_')
    .replace(/^_|_$/g, '');
  const hash = fnv1aHash(raw).slice(0, 8);
  const candidate = cleaned ? `${cleaned}_${hash}` : `${prefix}_${hash}`;
  if (candidate.length <= MAX_ID_LENGTH) return candidate;
  return `${candidate.slice(0, MAX_ID_LENGTH - 9)}_${hash}`;
}

/** Chave determinística para upsert sem duplicar ao reprocessar lotes em qualquer máquina. */
export function getUnitCloudDocId(unit: MorarBemUnit): string {
  const cpf = normalizarCpf11(unit.cabecalho?.cpfLimpo || '');
  if (cpf.length === 11) return `cpf_${cpf}`;
  return sanitizeDocId(unit.id, 'uh');
}

function stripFileExtCloud(raw?: string | null): string {
  return String(raw || '')
    .trim()
    .replace(/(?:\.(?:xlsx|xls|xlsm|csv|pdf))+(?:\s*\(\d+\))?$/i, '')
    .replace(/\s+/g, ' ')
    .trim();
}

export function normalizeUnitForCloud(unit: MorarBemUnit): {
  unit: MorarBemUnit;
  changed: boolean;
} {
  const oldSelo = unit.cabecalho?.selo ?? '';
  const newSelo = oldSelo ? formatarSeloSemZeros(oldSelo) : oldSelo;
  const oldUh = String(unit.cabecalho?.unidadeHabitacional ?? '');
  const newUh = /^\d+$/.test(oldUh.trim())
    ? oldUh.trim().replace(/^0+/, '') || '0'
    : oldUh;
  const oldProp = unit.cabecalho?.proprietario ?? '';
  const newProp = oldProp ? stripFileExtCloud(oldProp) : oldProp;
  const cabChanged = newSelo !== oldSelo || newUh !== oldUh || newProp !== oldProp;

  let nextSnap = unit.osExcelSnapshot;
  let snapChanged = false;
  if (unit.osExcelSnapshot) {
    const oldSnapSelo = unit.osExcelSnapshot.seloUh ?? '';
    const newSnapSelo = oldSnapSelo ? formatarSeloSemZeros(oldSnapSelo) : oldSnapSelo;
    const oldSnapProp = unit.osExcelSnapshot.proprietario ?? '';
    const newSnapProp = oldSnapProp ? stripFileExtCloud(oldSnapProp) : oldSnapProp;
    if (newSnapSelo !== oldSnapSelo || newSnapProp !== oldSnapProp) {
      snapChanged = true;
      nextSnap = {
        ...unit.osExcelSnapshot,
        seloUh: newSnapSelo,
        proprietario: newSnapProp,
      };
    }
  }

  if (!cabChanged && !snapChanged) {
    return { unit, changed: false };
  }

  return {
    unit: {
      ...unit,
      cabecalho: cabChanged
        ? {
            ...unit.cabecalho,
            selo: newSelo,
            unidadeHabitacional: newUh,
            proprietario: newProp,
          }
        : unit.cabecalho,
      osExcelSnapshot: nextSnap,
    },
    changed: true,
  };
}

function stripUnsafeForFirestore<T>(value: T): T {
  if (value === null || value === undefined) return value;
  if (typeof value === 'string') {
    if (value.startsWith('data:image/') || value.startsWith('data:application/pdf')) {
      return '' as unknown as T;
    }
    return value;
  }
  if (typeof value === 'number') {
    return (Number.isFinite(value) ? value : 0) as unknown as T;
  }
  if (typeof value !== 'object') return value;
  if (Array.isArray(value)) {
    return value.map((item) => stripUnsafeForFirestore(item)) as unknown as T;
  }
  const out: Record<string, unknown> = {};
  for (const [k, v] of Object.entries(value as Record<string, unknown>)) {
    if (v === undefined) continue;
    if (k === 'previewDataUrl' || k === 'pdfBase64' || k === 'rawPdfBytes') continue;
    out[k] = stripUnsafeForFirestore(v);
  }
  return out as T;
}

function estimateBytes(obj: unknown): number {
  try {
    return new Blob([JSON.stringify(obj)]).size;
  } catch {
    return JSON.stringify(obj).length;
  }
}

export interface FirestoreSyncSummary {
  morarBemCount: number;
  auditoriaOsCount: number;
  auditoriaOsMb: number;
  wcSurveysCount: number;
  wireMeasurementsCount: number;
  sinapiSelosCount: number;
  sinapiBancoBatchesCount: number;
  selosRecordsCount: number;
  selosBatchesCount: number;
  totalDocs: number;
  estimatedMb: number;
  morarBemMb: number;
  selosMb: number;
}

export function getFirestoreSyncSummary(database: AppDatabase): FirestoreSyncSummary {
  const morarBemBytes = estimateBytes(database.morarBemUnits);
  const auditoriaRows = buildPreExecAudit(database, database.tetoPrograma || 16200).rows.filter(
    (r) => normalizarCpf11(r.cpfLimpo).length === 11
  );
  const auditoriaBytes = estimateBytes(
    auditoriaRows.map((r) => ({
      cpf: r.cpfLimpo,
      selo: r.selo,
      laudo: r.laudo,
      titular: r.titular,
      valorExcel: r.valorExcel ?? 0,
      valorPdf: r.valorPdf ?? 0,
      diferenca: r.diferenca,
      status: r.status,
      motivoAlerta: r.motivoAlerta,
      observacoesPdf: (r.observacoesLiteral || '').slice(0, 4000),
    }))
  );
  const wcBytes = estimateBytes(database.wcSurveys);
  const wireBytes = estimateBytes(database.wireMeasurements);
  const sinapiSelosCount = Object.keys(database.sinapiPorSelo || {}).length;
  const sinapiSelosBytes = estimateBytes(database.sinapiPorSelo || {});
  const sinapiBancoKeys = Object.keys(database.sinapiBanco || {}).length;
  const sinapiBancoBatchesCount = Math.ceil(sinapiBancoKeys / SINAPI_BANCO_BATCH_SIZE);
  const sinapiBancoBytes = estimateBytes(database.sinapiBanco || {});
  const selosRecordsCount = database.selosRecords.length;
  const selosBatchesCount = Math.ceil(selosRecordsCount / SELOS_BATCH_SIZE);
  const selosBytes = estimateBytes(database.selosRecords);

  const totalBytes =
    morarBemBytes +
    auditoriaBytes +
    wcBytes +
    wireBytes +
    sinapiSelosBytes +
    sinapiBancoBytes +
    selosBytes;

  return {
    morarBemCount: database.morarBemUnits.length,
    auditoriaOsCount: auditoriaRows.length,
    auditoriaOsMb: Number((auditoriaBytes / (1024 * 1024)).toFixed(3)),
    wcSurveysCount: database.wcSurveys.length,
    wireMeasurementsCount: database.wireMeasurements.length,
    sinapiSelosCount,
    sinapiBancoBatchesCount,
    selosRecordsCount,
    selosBatchesCount,
    totalDocs:
      1 +
      database.morarBemUnits.length +
      auditoriaRows.length +
      database.wcSurveys.length +
      database.wireMeasurements.length +
      sinapiSelosCount +
      sinapiBancoBatchesCount +
      selosBatchesCount,
    estimatedMb: Number((totalBytes / (1024 * 1024)).toFixed(2)),
    morarBemMb: Number((morarBemBytes / (1024 * 1024)).toFixed(2)),
    selosMb: Number((selosBytes / (1024 * 1024)).toFixed(2)),
  };
}

interface QueuedOp {
  kind: 'set' | 'update' | 'delete';
  ref: ReturnType<typeof doc>;
  setData?: Record<string, unknown>;
  updateData?: Record<string, unknown>;
  onCommitted?: () => void;
}

class BatchQueue {
  private batches: Array<{ batch: WriteBatch; ops: QueuedOp[] }> = [];
  private currentOps: QueuedOp[] = [];
  private currentBatch = writeBatch(db);

  private ensureCapacity() {
    if (this.currentOps.length >= WRITE_BATCH_OP_LIMIT) {
      this.batches.push({ batch: this.currentBatch, ops: this.currentOps });
      this.currentBatch = writeBatch(db);
      this.currentOps = [];
    }
  }

  set(
    ref: ReturnType<typeof doc>,
    data: Record<string, unknown>,
    updateFallback?: Record<string, unknown>,
    onCommitted?: () => void
  ) {
    this.ensureCapacity();
    this.currentBatch.set(ref, data);
    this.currentOps.push({
      kind: 'set',
      ref,
      setData: data,
      updateData: updateFallback,
      onCommitted,
    });
  }

  update(
    ref: ReturnType<typeof doc>,
    data: Record<string, unknown>,
    onCommitted?: () => void
  ) {
    this.ensureCapacity();
    this.currentBatch.update(ref, data);
    this.currentOps.push({
      kind: 'update',
      ref,
      updateData: data,
      onCommitted,
    });
  }

  delete(ref: ReturnType<typeof doc>, onCommitted?: () => void) {
    this.ensureCapacity();
    this.currentBatch.delete(ref);
    this.currentOps.push({ kind: 'delete', ref, onCommitted });
  }

  async commitAll(
    pathHint: string,
    onBatchCommitted?: () => void
  ): Promise<void> {
    if (this.currentOps.length > 0) {
      this.batches.push({ batch: this.currentBatch, ops: this.currentOps });
      this.currentOps = [];
    }
    for (const item of this.batches) {
      try {
        await item.batch.commit();
        for (const op of item.ops) {
          op.onCommitted?.();
        }
        onBatchCommitted?.();
        await new Promise<void>((resolve) => window.setTimeout(resolve, 16));
      } catch (error) {
        const rawMsg = error instanceof Error ? error.message : String(error);
        const isPermOrNotFound =
          rawMsg.toLowerCase().includes('permission') ||
          rawMsg.includes('Missing or insufficient') ||
          rawMsg.toLowerCase().includes('no document to update') ||
          rawMsg.toLowerCase().includes('not-found');

        if (!isPermOrNotFound) {
          handleFirestoreError(error, OperationType.WRITE, pathHint);
        }

        // Fallback seguro item a item: preserva createdAt se o doc já existir no servidor
        for (const op of item.ops) {
          const opPath = op.ref.path || pathHint;
          try {
            if (op.kind === 'delete') {
              await deleteDoc(op.ref);
            } else {
              const snap = await getDoc(op.ref);
              if (snap.exists() && op.updateData) {
                await updateDoc(op.ref, op.updateData);
              } else if (!snap.exists() && op.setData) {
                await setDoc(op.ref, op.setData);
              } else if (op.kind === 'update' && op.updateData) {
                await updateDoc(op.ref, op.updateData);
              } else if (op.setData) {
                await setDoc(op.ref, op.setData);
              }
            }
            op.onCommitted?.();
          } catch (singleErr) {
            onBatchCommitted?.();
            handleFirestoreError(singleErr, OperationType.WRITE, opPath);
          }
          await new Promise<void>((resolve) => window.setTimeout(resolve, 0));
        }
        onBatchCommitted?.();
      }
    }
  }
}

function buildRootPayload(uid: string, database: AppDatabase) {
  const formula = stripUnsafeForFirestore(database.wireFormula);
  const teto = Number.isFinite(database.tetoPrograma)
    ? Math.max(0, Math.min(10_000_000, database.tetoPrograma))
    : 16000;
  const sinapiBancoCount = Object.keys(database.sinapiBanco || {}).length;
  const payload = {
    ownerId: uid,
    tetoPrograma: teto,
    wireFormula: formula,
    sinapiBancoCount,
    lastModified: (database.lastModified || new Date().toISOString()).slice(0, 64),
  };
  const hash = fnv1aHash(JSON.stringify(payload));
  return { payload, hash };
}

const unitHashCache = new WeakMap<MorarBemUnit, string>();
const wcHashCache = new WeakMap<WcSurveyRecord, string>();
const wireHashCache = new WeakMap<WireMeasurement, string>();

function buildUnitDocData(uid: string, unit: MorarBemUnit) {
  const sanitized = stripUnsafeForFirestore(unit);
  const selo = (sanitized.cabecalho?.selo || '').slice(0, 120);
  const cpfLimpo = (sanitized.cabecalho?.cpfLimpo || '').slice(0, 20);
  const valorOriginal = Math.max(
    0,
    Math.min(10_000_000, Number(sanitized.valorOriginal || 0))
  );
  const contentHash = fnv1aHash(JSON.stringify({ selo, cpfLimpo, valorOriginal, unit: sanitized }));
  unitHashCache.set(unit, contentHash);
  return {
    ownerId: uid,
    selo,
    cpfLimpo,
    valorOriginal,
    unit: sanitized,
    contentHash,
  };
}

function buildWcSurveyDocData(uid: string, survey: WcSurveyRecord) {
  const sanitized = stripUnsafeForFirestore(survey);
  const seloUh = (sanitized.seloUh || '').slice(0, 120);
  const contentHash = fnv1aHash(JSON.stringify({ seloUh, survey: sanitized }));
  wcHashCache.set(survey, contentHash);
  return {
    ownerId: uid,
    seloUh,
    survey: sanitized,
    contentHash,
  };
}

function buildWireMeasurementDocData(uid: string, measurement: WireMeasurement) {
  const sanitized = stripUnsafeForFirestore(measurement);
  const seloUh = (sanitized.seloUh || '').slice(0, 120);
  const contentHash = fnv1aHash(JSON.stringify({ seloUh, measurement: sanitized }));
  wireHashCache.set(measurement, contentHash);
  return {
    ownerId: uid,
    seloUh,
    measurement: sanitized,
    contentHash,
  };
}

function clampMoney(val: unknown, min = 0, max = 10_000_000): number {
  const n = Number(val ?? 0);
  if (!Number.isFinite(n)) return 0;
  return Number(Math.max(min, Math.min(max, n)).toFixed(2));
}

function buildAuditoriaOsDocData(
  uid: string,
  row: PreExecAuditRow,
  tetoPadrao: number
) {
  const cpf = normalizarCpf11(row.cpfLimpo);
  const parTipo =
    row.parTipo === 'PAR_COMPLETO' || row.parTipo === 'SO_EXCEL'
      ? row.parTipo
      : 'SO_PDF';
  const status =
    row.status === 'VERDE' || row.status === 'VERMELHO' ? row.status : 'AMARELO';
  const core = {
    ownerId: uid,
    cpf,
    selo: String(row.selo || '').slice(0, 64),
    laudo: String(row.laudo || '').slice(0, 80),
    titular: String(row.titular || '').slice(0, 200),
    poligonal: String(row.poligonal || '').slice(0, 160),
    municipio: String(row.municipio || '').slice(0, 120),
    parTipo,
    valorExcel: clampMoney(row.valorExcel),
    valorPdf: clampMoney(row.valorPdf),
    hasExcel: Boolean(row.hasExcel),
    hasPdf: Boolean(row.hasPdf),
    diferenca: clampMoney(row.diferenca, -10_000_000, 10_000_000),
    valorPago: clampMoney(row.valorPagoFase2),
    tetoPadrao: clampMoney(tetoPadrao),
    status,
    statusLabel: String(row.statusLabel || '').slice(0, 80),
    motivoAlerta: String(row.motivoAlerta || '').slice(0, 500),
    observacoesPdf: String(row.observacoesLiteral || '').slice(0, 4000),
    divergenciasUnitarioCount: Math.max(
      0,
      Math.min(10_000, Math.round(Number(row.divergenciasUnitarioCount || 0)))
    ),
    servicosFaltantes: (row.servicosFaltantesSemJustificativa || [])
      .slice(0, 15)
      .map((s) => String(s || '').slice(0, 80)),
  };
  const contentHash = fnv1aHash(JSON.stringify(core));
  return { ...core, contentHash };
}

function capEntriesMap(
  raw: Record<string, SinapiPriceEntry>,
  maxEntries: number
): Record<string, SinapiPriceEntry> {
  const entries = Object.entries(raw || {});
  const sliced = entries.length > maxEntries ? entries.slice(0, maxEntries) : entries;
  const out: Record<string, SinapiPriceEntry> = {};
  for (const [k, v] of sliced) {
    out[k] = stripUnsafeForFirestore(v);
  }
  return out;
}

export interface SyncDiffOptions {
  includeSelos?: boolean;
  includeSinapiGlobal?: boolean;
  onProgress?: (msg: string) => void;
  onManifestProgress?: (manifest: RemoteSyncManifest) => void;
}

export interface SyncDiffResult {
  manifest: RemoteSyncManifest;
  writtenDocs: number;
  deletedDocs: number;
  skippedDocs: number;
}

export async function syncDatabaseDiffToFirestore(
  uid: string,
  database: AppDatabase,
  prevManifest: RemoteSyncManifest,
  options: SyncDiffOptions = {}
): Promise<SyncDiffResult> {
  const {
    includeSelos = false,
    includeSinapiGlobal = true,
    onProgress,
    onManifestProgress,
  } = options;
  const nextManifest: RemoteSyncManifest = {
    rootHash: prevManifest.rootHash,
    morarBemUnits: new Map(prevManifest.morarBemUnits),
    auditoriaOs: new Map(prevManifest.auditoriaOs),
    wcSurveys: new Map(prevManifest.wcSurveys),
    wireMeasurements: new Map(prevManifest.wireMeasurements),
    sinapiPorSelo: new Map(prevManifest.sinapiPorSelo),
    sinapiBancoBatches: new Map(prevManifest.sinapiBancoBatches),
    selosBatches: new Map(prevManifest.selosBatches),
    lastSyncAt: new Date().toISOString(),
  };

  let writtenDocs = 0;
  let deletedDocs = 0;
  let skippedDocs = 0;

  // 1. Ensure parent /users/{uid} exists FIRST (required by Master Gate rule)
  const userPath = `users/${uid}`;
  const { payload: rootPayload, hash: rootHash } = buildRootPayload(uid, database);
  const rootRef = doc(db, 'users', uid);

  if (prevManifest.rootHash === null) {
    try {
      const snap = await getDoc(rootRef);
      if (snap.exists()) {
        await writeBatch(db)
          .update(rootRef, { ...rootPayload, updatedAt: serverTimestamp() })
          .commit();
      } else {
        await writeBatch(db)
          .set(rootRef, {
            ...rootPayload,
            createdAt: serverTimestamp(),
            updatedAt: serverTimestamp(),
          })
          .commit();
      }
      nextManifest.rootHash = rootHash;
      writtenDocs++;
    } catch (error) {
      handleFirestoreError(error, OperationType.WRITE, userPath);
    }
  } else if (prevManifest.rootHash !== rootHash) {
    try {
      await writeBatch(db)
        .update(rootRef, { ...rootPayload, updatedAt: serverTimestamp() })
        .commit();
      nextManifest.rootHash = rootHash;
      writtenDocs++;
    } catch (error) {
      handleFirestoreError(error, OperationType.UPDATE, userPath);
    }
  } else {
    skippedDocs++;
  }

  const queue = new BatchQueue();

  const yieldToMain = () =>
    new Promise<void>((resolve) => {
      window.setTimeout(resolve, 0);
    });
  let sliceStart = typeof performance !== 'undefined' ? performance.now() : Date.now();
  const maybeYield = async () => {
    const now = typeof performance !== 'undefined' ? performance.now() : Date.now();
    if (now - sliceStart >= 12) {
      await yieldToMain();
      sliceStart = typeof performance !== 'undefined' ? performance.now() : Date.now();
    }
  };

  // 2. morarBemUnits (upsert determinístico por CPF: cpf_<11 dígitos>)
  onProgress?.('Sincronizando UHs / laudos PDF...');
  const currentUnitIds = new Set<string>();
  for (const unit of database.morarBemUnits) {
    const docId = getUnitCloudDocId(unit);
    if (currentUnitIds.has(docId)) continue;
    currentUnitIds.add(docId);
    const prevHash = prevManifest.morarBemUnits.get(docId);
    const cachedHash = unitHashCache.get(unit);
    if (prevHash && cachedHash && prevHash === cachedHash) {
      skippedDocs++;
      continue;
    }
    await maybeYield();
    const data = buildUnitDocData(uid, unit);
    if (prevHash === data.contentHash) {
      skippedDocs++;
      continue;
    }
    const ref = doc(db, 'users', uid, 'morarBemUnits', docId);
    const updatePayload = {
      selo: data.selo,
      cpfLimpo: data.cpfLimpo,
      valorOriginal: data.valorOriginal,
      unit: data.unit,
      contentHash: data.contentHash,
      updatedAt: serverTimestamp(),
    };
    const commitManifest = () => {
      nextManifest.morarBemUnits.set(docId, data.contentHash);
    };
    if (prevHash) {
      queue.update(ref, updatePayload, commitManifest);
    } else {
      queue.set(
        ref,
        {
          ...data,
          createdAt: serverTimestamp(),
          updatedAt: serverTimestamp(),
        },
        updatePayload,
        commitManifest
      );
    }
    writtenDocs++;
  }
  for (const oldId of prevManifest.morarBemUnits.keys()) {
    if (!currentUnitIds.has(oldId)) {
      queue.delete(doc(db, 'users', uid, 'morarBemUnits', oldId), () => {
        nextManifest.morarBemUnits.delete(oldId);
      });
      deletedDocs++;
    }
  }

  // 2b. auditoria_os (resumo estruturado ultra-leve, chave única cpf_<11 dígitos>)
  onProgress?.('Sincronizando resumo leve auditoria_os...');
  await yieldToMain();
  const tetoPadrao = Number.isFinite(database.tetoPrograma) && database.tetoPrograma > 0
    ? database.tetoPrograma
    : 16200;
  const auditoriaRows = buildPreExecAudit(database, tetoPadrao).rows;
  const currentAudIds = new Set<string>();
  for (const row of auditoriaRows) {
    const cpf = normalizarCpf11(row.cpfLimpo);
    if (cpf.length !== 11) continue;
    const docId = `cpf_${cpf}`;
    if (currentAudIds.has(docId)) continue;
    currentAudIds.add(docId);
    await maybeYield();
    const data = buildAuditoriaOsDocData(uid, row, tetoPadrao);
    const prevHash = prevManifest.auditoriaOs.get(docId);
    if (prevHash === data.contentHash) {
      skippedDocs++;
      continue;
    }
    const ref = doc(db, 'users', uid, 'auditoria_os', docId);
    const updatePayload = {
      selo: data.selo,
      laudo: data.laudo,
      titular: data.titular,
      poligonal: data.poligonal,
      municipio: data.municipio,
      parTipo: data.parTipo,
      valorExcel: data.valorExcel,
      valorPdf: data.valorPdf,
      hasExcel: data.hasExcel,
      hasPdf: data.hasPdf,
      diferenca: data.diferenca,
      valorPago: data.valorPago,
      tetoPadrao: data.tetoPadrao,
      status: data.status,
      statusLabel: data.statusLabel,
      motivoAlerta: data.motivoAlerta,
      observacoesPdf: data.observacoesPdf,
      divergenciasUnitarioCount: data.divergenciasUnitarioCount,
      servicosFaltantes: data.servicosFaltantes,
      contentHash: data.contentHash,
      updatedAt: serverTimestamp(),
    };
    const commitManifest = () => {
      nextManifest.auditoriaOs.set(docId, data.contentHash);
    };
    if (prevHash) {
      queue.update(ref, updatePayload, commitManifest);
    } else {
      queue.set(
        ref,
        {
          ...data,
          createdAt: serverTimestamp(),
          updatedAt: serverTimestamp(),
        },
        updatePayload,
        commitManifest
      );
    }
    writtenDocs++;
  }
  for (const oldId of prevManifest.auditoriaOs.keys()) {
    if (!currentAudIds.has(oldId)) {
      queue.delete(doc(db, 'users', uid, 'auditoria_os', oldId), () => {
        nextManifest.auditoriaOs.delete(oldId);
      });
      deletedDocs++;
    }
  }

  // 3. wcSurveys (1 doc per survey)
  const currentWcIds = new Set<string>();
  let wcIdx = 0;
  for (const survey of database.wcSurveys) {
    const docId = sanitizeDocId(survey.id, 'wc');
    if (currentWcIds.has(docId)) continue;
    currentWcIds.add(docId);
    const prevHash = prevManifest.wcSurveys.get(docId);
    const cachedHash = wcHashCache.get(survey);
    if (prevHash && cachedHash && prevHash === cachedHash) {
      skippedDocs++;
      continue;
    }
    if (wcIdx > 0 && wcIdx % 15 === 0) {
      await yieldToMain();
    }
    wcIdx++;
    const data = buildWcSurveyDocData(uid, survey);
    if (prevHash === data.contentHash) {
      skippedDocs++;
      continue;
    }
    const ref = doc(db, 'users', uid, 'wcSurveys', docId);
    const updatePayload = {
      seloUh: data.seloUh,
      survey: data.survey,
      contentHash: data.contentHash,
      updatedAt: serverTimestamp(),
    };
    const commitManifest = () => {
      nextManifest.wcSurveys.set(docId, data.contentHash);
    };
    if (prevHash) {
      queue.update(ref, updatePayload, commitManifest);
    } else {
      queue.set(
        ref,
        {
          ...data,
          createdAt: serverTimestamp(),
          updatedAt: serverTimestamp(),
        },
        updatePayload,
        commitManifest
      );
    }
    writtenDocs++;
  }
  for (const oldId of prevManifest.wcSurveys.keys()) {
    if (!currentWcIds.has(oldId)) {
      queue.delete(doc(db, 'users', uid, 'wcSurveys', oldId), () => {
        nextManifest.wcSurveys.delete(oldId);
      });
      deletedDocs++;
    }
  }

  // 4. wireMeasurements (1 doc per measurement)
  const currentWireIds = new Set<string>();
  let wireIdx = 0;
  for (const measurement of database.wireMeasurements) {
    const docId = sanitizeDocId(measurement.id, 'fio');
    if (currentWireIds.has(docId)) continue;
    currentWireIds.add(docId);
    const prevHash = prevManifest.wireMeasurements.get(docId);
    const cachedHash = wireHashCache.get(measurement);
    if (prevHash && cachedHash && prevHash === cachedHash) {
      skippedDocs++;
      continue;
    }
    if (wireIdx > 0 && wireIdx % 15 === 0) {
      await yieldToMain();
    }
    wireIdx++;
    const data = buildWireMeasurementDocData(uid, measurement);
    if (prevHash === data.contentHash) {
      skippedDocs++;
      continue;
    }
    const ref = doc(db, 'users', uid, 'wireMeasurements', docId);
    const updatePayload = {
      seloUh: data.seloUh,
      measurement: data.measurement,
      contentHash: data.contentHash,
      updatedAt: serverTimestamp(),
    };
    const commitManifest = () => {
      nextManifest.wireMeasurements.set(docId, data.contentHash);
    };
    if (prevHash) {
      queue.update(ref, updatePayload, commitManifest);
    } else {
      queue.set(
        ref,
        {
          ...data,
          createdAt: serverTimestamp(),
          updatedAt: serverTimestamp(),
        },
        updatePayload,
        commitManifest
      );
    }
    writtenDocs++;
  }
  for (const oldId of prevManifest.wireMeasurements.keys()) {
    if (!currentWireIds.has(oldId)) {
      queue.delete(doc(db, 'users', uid, 'wireMeasurements', oldId), () => {
        nextManifest.wireMeasurements.delete(oldId);
      });
      deletedDocs++;
    }
  }

  // 5. sinapiPorSelo (1 doc per Selo)
  if (includeSinapiGlobal) {
    const currentSeloKeys = new Set<string>();
    for (const [seloKey, entriesMap] of Object.entries(database.sinapiPorSelo || {})) {
      await yieldToMain();
      const safeKey = seloKey.slice(0, 128);
      const docId = sanitizeDocId(safeKey, 'selo');
      if (currentSeloKeys.has(docId)) continue;
      currentSeloKeys.add(docId);
      const entries = capEntriesMap(entriesMap, SINAPI_SELO_MAX_ENTRIES);
      const contentHash = fnv1aHash(JSON.stringify({ seloKey: safeKey, entries }));
      const prevHash = prevManifest.sinapiPorSelo.get(docId);
      if (prevHash === contentHash) {
        skippedDocs++;
        continue;
      }
      const ref = doc(db, 'users', uid, 'sinapiPorSelo', docId);
      const updatePayload = {
        seloKey: safeKey,
        entries,
        contentHash,
        updatedAt: serverTimestamp(),
      };
      const commitManifest = () => {
        nextManifest.sinapiPorSelo.set(docId, contentHash);
      };
      if (prevHash) {
        queue.update(ref, updatePayload, commitManifest);
      } else {
        queue.set(
          ref,
          {
            ownerId: uid,
            seloKey: safeKey,
            entries,
            contentHash,
            createdAt: serverTimestamp(),
            updatedAt: serverTimestamp(),
          },
          updatePayload,
          commitManifest
        );
      }
      writtenDocs++;
    }
    for (const oldId of prevManifest.sinapiPorSelo.keys()) {
      if (!currentSeloKeys.has(oldId)) {
        queue.delete(doc(db, 'users', uid, 'sinapiPorSelo', oldId), () => {
          nextManifest.sinapiPorSelo.delete(oldId);
        });
        deletedDocs++;
      }
    }

    // 6. sinapiBancoBatches (chunked 200 entries/doc)
    const sinapiEntries = Object.entries(database.sinapiBanco || {});
    const totalSinapiBatches = Math.ceil(sinapiEntries.length / SINAPI_BANCO_BATCH_SIZE);
    const currentSinapiBatchIds = new Set<string>();
    for (let i = 0; i < totalSinapiBatches; i++) {
      await yieldToMain();
      const batchId = `batch_${String(i).padStart(4, '0')}`;
      currentSinapiBatchIds.add(batchId);
      const slice = sinapiEntries.slice(
        i * SINAPI_BANCO_BATCH_SIZE,
        (i + 1) * SINAPI_BANCO_BATCH_SIZE
      );
      const entries: Record<string, SinapiPriceEntry> = {};
      for (const [k, v] of slice) {
        entries[k] = stripUnsafeForFirestore(v);
      }
      const contentHash = fnv1aHash(JSON.stringify({ i, entries }));
      const prevHash = prevManifest.sinapiBancoBatches.get(batchId);
      if (prevHash === contentHash) {
        skippedDocs++;
        continue;
      }
      const ref = doc(db, 'users', uid, 'sinapiBancoBatches', batchId);
      const updatePayload = {
        batchIndex: i,
        entries,
        contentHash,
        updatedAt: serverTimestamp(),
      };
      const commitManifest = () => {
        nextManifest.sinapiBancoBatches.set(batchId, contentHash);
      };
      if (prevHash) {
        queue.update(ref, updatePayload, commitManifest);
      } else {
        queue.set(
          ref,
          {
            ownerId: uid,
            batchIndex: i,
            entries,
            contentHash,
            createdAt: serverTimestamp(),
            updatedAt: serverTimestamp(),
          },
          updatePayload,
          commitManifest
        );
      }
      writtenDocs++;
    }
    for (const oldId of prevManifest.sinapiBancoBatches.keys()) {
      if (!currentSinapiBatchIds.has(oldId)) {
        queue.delete(doc(db, 'users', uid, 'sinapiBancoBatches', oldId), () => {
          nextManifest.sinapiBancoBatches.delete(oldId);
        });
        deletedDocs++;
      }
    }
  }

  // 7. selosBatches (chunked 500 records/doc — only written when includeSelos=true)
  if (includeSelos) {
    onProgress?.('Sincronizando lotes de Valores Selos...');
    const totalBatches = Math.ceil(database.selosRecords.length / SELOS_BATCH_SIZE);
    const currentBatchIds = new Set<string>();
    for (let i = 0; i < totalBatches; i++) {
      const batchId = `batch_${String(i).padStart(4, '0')}`;
      currentBatchIds.add(batchId);
      const records = database.selosRecords
        .slice(i * SELOS_BATCH_SIZE, (i + 1) * SELOS_BATCH_SIZE)
        .map((r) => stripUnsafeForFirestore(r));
      const contentHash = fnv1aHash(JSON.stringify({ i, records }));
      const prevHash = prevManifest.selosBatches.get(batchId);
      if (prevHash === contentHash) {
        skippedDocs++;
        continue;
      }
      const ref = doc(db, 'users', uid, 'selosBatches', batchId);
      const updatePayload = {
        batchIndex: i,
        recordCount: records.length,
        records,
        contentHash,
        updatedAt: serverTimestamp(),
      };
      const commitManifest = () => {
        nextManifest.selosBatches.set(batchId, contentHash);
      };
      if (prevHash) {
        queue.update(ref, updatePayload, commitManifest);
      } else {
        queue.set(
          ref,
          {
            ownerId: uid,
            batchIndex: i,
            recordCount: records.length,
            records,
            contentHash,
            createdAt: serverTimestamp(),
            updatedAt: serverTimestamp(),
          },
          updatePayload,
          commitManifest
        );
      }
      writtenDocs++;
    }
    for (const oldId of prevManifest.selosBatches.keys()) {
      if (!currentBatchIds.has(oldId)) {
        queue.delete(doc(db, 'users', uid, 'selosBatches', oldId), () => {
          nextManifest.selosBatches.delete(oldId);
        });
        deletedDocs++;
      }
    }
  }

  if (writtenDocs > 0 || deletedDocs > 0) {
    onProgress?.(`Gravando ${writtenDocs} documento(s) no Firestore...`);
    await queue.commitAll(userPath, () => {
      onManifestProgress?.(nextManifest);
    });
  }

  return {
    manifest: nextManifest,
    writtenDocs,
    deletedDocs,
    skippedDocs,
  };
}

export interface LoadFirestoreResult {
  db: AppDatabase;
  manifest: RemoteSyncManifest;
  hasRemoteData: boolean;
  needsCloudNormalization: boolean;
}

export async function loadDatabaseFromFirestore(
  uid: string,
  fallbackDb: AppDatabase,
  options: {
    includeSelos?: boolean;
    mergeLocalUnsynced?: boolean;
    onProgress?: (msg: string) => void;
  } = {}
): Promise<LoadFirestoreResult> {
  const { includeSelos = true, mergeLocalUnsynced = true, onProgress } = options;
  const manifest = createEmptyManifest();
  const rootPath = `users/${uid}`;

  let rootData: Record<string, unknown> | null = null;
  try {
    const snap = await getDoc(doc(db, 'users', uid));
    if (snap.exists()) {
      rootData = snap.data() as Record<string, unknown>;
      const payloadForHash = {
        ownerId: uid,
        tetoPrograma: rootData.tetoPrograma,
        wireFormula: rootData.wireFormula,
        sinapiBancoCount: rootData.sinapiBancoCount,
        lastModified: rootData.lastModified,
      };
      manifest.rootHash = fnv1aHash(JSON.stringify(payloadForHash));
    }
  } catch (error) {
    handleFirestoreError(error, OperationType.GET, rootPath);
  }

  if (!rootData) {
    return {
      db: fallbackDb,
      manifest,
      hasRemoteData: false,
      needsCloudNormalization: false,
    };
  }

  let needsCloudNormalization = false;

  // morarBemUnits
  onProgress?.('Baixando UHs / laudos do Firestore...');
  const morarBemUnits: MorarBemUnit[] = [];
  const unitsPath = `users/${uid}/morarBemUnits`;
  try {
    const q = query(
      collection(db, unitsPath),
      where('ownerId', '==', uid),
      limit(2500)
    );
    const snap = await getDocs(q);
    snap.forEach((docSnap) => {
      const d = docSnap.data() as {
        unit?: MorarBemUnit;
        selo?: string;
        contentHash?: string;
      };
      if (d.unit) {
        const norm = normalizeUnitForCloud(d.unit);
        const topSeloOutdated =
          typeof d.selo === 'string' && d.selo !== formatarSeloSemZeros(d.selo);
        if (norm.changed || topSeloOutdated) {
          needsCloudNormalization = true;
        }
        morarBemUnits.push(norm.unit);
        // Só reaproveita hash se o registro já estiver normalizado (permite atualizar docs antigos no Firestore)
        if (!norm.changed && !topSeloOutdated && d.contentHash) {
          unitHashCache.set(norm.unit, d.contentHash);
        }
        manifest.morarBemUnits.set(
          docSnap.id,
          norm.changed || topSeloOutdated ? '__normalize__' : d.contentHash || ''
        );
      }
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.LIST, unitsPath);
  }

  // auditoria_os (carrega hashes existentes para upsert incremental sem regravar tudo)
  const auditoriaPath = `users/${uid}/auditoria_os`;
  try {
    const q = query(
      collection(db, auditoriaPath),
      where('ownerId', '==', uid),
      limit(2500)
    );
    const snap = await getDocs(q);
    snap.forEach((docSnap) => {
      const d = docSnap.data() as {
        selo?: string;
        titular?: string;
        contentHash?: string;
      };
      const seloOutdated =
        typeof d.selo === 'string' && d.selo !== formatarSeloSemZeros(d.selo);
      const titularOutdated =
        typeof d.titular === 'string' && d.titular !== stripFileExtCloud(d.titular);
      if (seloOutdated || titularOutdated) {
        needsCloudNormalization = true;
      }
      manifest.auditoriaOs.set(
        docSnap.id,
        seloOutdated || titularOutdated ? '__normalize__' : d.contentHash || ''
      );
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.LIST, auditoriaPath);
  }

  // wcSurveys
  const wcSurveys: WcSurveyRecord[] = [];
  const wcPath = `users/${uid}/wcSurveys`;
  try {
    const q = query(
      collection(db, wcPath),
      where('ownerId', '==', uid),
      limit(2500)
    );
    const snap = await getDocs(q);
    snap.forEach((docSnap) => {
      const d = docSnap.data() as { survey?: WcSurveyRecord; contentHash?: string };
      if (d.survey) {
        const oldSelo = d.survey.seloUh ?? '';
        const newSelo = oldSelo ? formatarSeloSemZeros(oldSelo) : oldSelo;
        const surveyChanged = newSelo !== oldSelo;
        const normSurvey = surveyChanged ? { ...d.survey, seloUh: newSelo } : d.survey;
        if (surveyChanged) needsCloudNormalization = true;
        wcSurveys.push(normSurvey);
        if (!surveyChanged && d.contentHash) wcHashCache.set(normSurvey, d.contentHash);
        manifest.wcSurveys.set(
          docSnap.id,
          surveyChanged ? '__normalize__' : d.contentHash || ''
        );
      }
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.LIST, wcPath);
  }

  // wireMeasurements
  const wireMeasurements: WireMeasurement[] = [];
  const wirePath = `users/${uid}/wireMeasurements`;
  try {
    const q = query(
      collection(db, wirePath),
      where('ownerId', '==', uid),
      limit(2500)
    );
    const snap = await getDocs(q);
    snap.forEach((docSnap) => {
      const d = docSnap.data() as {
        measurement?: WireMeasurement;
        contentHash?: string;
      };
      if (d.measurement) {
        const oldSelo = d.measurement.seloUh ?? '';
        const newSelo = oldSelo ? formatarSeloSemZeros(oldSelo) : oldSelo;
        const measChanged = newSelo !== oldSelo;
        const normMeas = measChanged ? { ...d.measurement, seloUh: newSelo } : d.measurement;
        if (measChanged) needsCloudNormalization = true;
        wireMeasurements.push(normMeas);
        if (!measChanged && d.contentHash) wireHashCache.set(normMeas, d.contentHash);
        manifest.wireMeasurements.set(
          docSnap.id,
          measChanged ? '__normalize__' : d.contentHash || ''
        );
      }
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.LIST, wirePath);
  }

  // sinapiPorSelo
  const sinapiPorSelo: Record<string, Record<string, SinapiPriceEntry>> = {};
  const sinapiSeloPath = `users/${uid}/sinapiPorSelo`;
  try {
    const q = query(
      collection(db, sinapiSeloPath),
      where('ownerId', '==', uid),
      limit(1000)
    );
    const snap = await getDocs(q);
    snap.forEach((docSnap) => {
      const d = docSnap.data() as {
        seloKey?: string;
        entries?: Record<string, SinapiPriceEntry>;
        contentHash?: string;
      };
      if (d.seloKey && d.entries) {
        sinapiPorSelo[d.seloKey] = d.entries;
        manifest.sinapiPorSelo.set(docSnap.id, d.contentHash || '');
      }
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.LIST, sinapiSeloPath);
  }

  // sinapiBancoBatches
  const sinapiBanco: Record<string, SinapiPriceEntry> = {};
  const sinapiBancoPath = `users/${uid}/sinapiBancoBatches`;
  try {
    const q = query(
      collection(db, sinapiBancoPath),
      where('ownerId', '==', uid),
      limit(200)
    );
    const snap = await getDocs(q);
    snap.forEach((docSnap) => {
      const d = docSnap.data() as {
        entries?: Record<string, SinapiPriceEntry>;
        contentHash?: string;
      };
      if (d.entries) {
        Object.assign(sinapiBanco, d.entries);
        manifest.sinapiBancoBatches.set(docSnap.id, d.contentHash || '');
      }
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.LIST, sinapiBancoPath);
  }

  // selosBatches
  let selosRecords: SelosRecord[] = fallbackDb.selosRecords;
  if (includeSelos) {
    onProgress?.('Baixando lotes de Valores Selos...');
    const selosPath = `users/${uid}/selosBatches`;
    try {
      const q = query(
        collection(db, selosPath),
        where('ownerId', '==', uid),
        limit(500)
      );
      const snap = await getDocs(q);
      if (!snap.empty) {
        const batches: Array<{ idx: number; records: SelosRecord[] }> = [];
        snap.forEach((docSnap) => {
          const d = docSnap.data() as {
            batchIndex?: number;
            records?: SelosRecord[];
            contentHash?: string;
          };
          batches.push({
            idx: typeof d.batchIndex === 'number' ? d.batchIndex : 0,
            records: Array.isArray(d.records) ? d.records : [],
          });
          manifest.selosBatches.set(docSnap.id, d.contentHash || '');
        });
        batches.sort((a, b) => a.idx - b.idx);
        selosRecords = batches.flatMap((b) => b.records);
      }
    } catch (error) {
      handleFirestoreError(error, OperationType.LIST, selosPath);
    }
  }

  manifest.lastSyncAt = new Date().toISOString();

  const mergedDb: AppDatabase = {
    schemaVersion: fallbackDb.schemaVersion,
    lastModified:
      typeof rootData.lastModified === 'string'
        ? rootData.lastModified
        : fallbackDb.lastModified,
    tetoPrograma:
      typeof rootData.tetoPrograma === 'number'
        ? rootData.tetoPrograma
        : fallbackDb.tetoPrograma,
    wireFormula:
      rootData.wireFormula && typeof rootData.wireFormula === 'object'
        ? (rootData.wireFormula as AppDatabase['wireFormula'])
        : fallbackDb.wireFormula,
    morarBemUnits: (() => {
      const dedupCloud =
        morarBemUnits.length > 0 ? mesclarUnidadesMorarBem([], morarBemUnits) : [];
      if (dedupCloud.length === 0) return fallbackDb.morarBemUnits;
      if (mergeLocalUnsynced && fallbackDb.morarBemUnits.length > 0) {
        const cloudCpfs = new Set(
          dedupCloud
            .map((u) => normalizarCpf11(u.cabecalho?.cpfLimpo || ''))
            .filter((c) => c.length === 11)
        );
        const cloudDocIds = new Set(dedupCloud.map((u) => getUnitCloudDocId(u)));
        const localOnly = fallbackDb.morarBemUnits.filter((u) => {
          const cpf = normalizarCpf11(u.cabecalho?.cpfLimpo || '');
          if (cpf.length === 11 && cloudCpfs.has(cpf)) return false;
          return !cloudDocIds.has(getUnitCloudDocId(u));
        });
        return localOnly.length > 0
          ? mesclarUnidadesMorarBem(dedupCloud, localOnly)
          : dedupCloud;
      }
      return dedupCloud;
    })(),
    wcSurveys:
      wcSurveys.length > 0 || !fallbackDb.wcSurveys.length
        ? wcSurveys
        : fallbackDb.wcSurveys,
    wireMeasurements:
      wireMeasurements.length > 0 || !fallbackDb.wireMeasurements.length
        ? wireMeasurements
        : fallbackDb.wireMeasurements,
    sinapiPorSelo:
      Object.keys(sinapiPorSelo).length > 0
        ? sinapiPorSelo
        : fallbackDb.sinapiPorSelo,
    sinapiBanco:
      Object.keys(sinapiBanco).length > 0
        ? sinapiBanco
        : fallbackDb.sinapiBanco,
    selosRecords,
    poligonais: fallbackDb.poligonais || [],
  };

  return {
    db: mergedDb,
    manifest,
    hasRemoteData: true,
    needsCloudNormalization,
  };
}

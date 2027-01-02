import type { AppDatabase, MorarBemUnit, WireFormulaParams } from '../types';
import { criarSinapiBancoInicial } from './sinapiDictionary';
import { deduplicarPoligonais } from './poligonalHelper';

const DB_NAME = 'selos-integrado-offline-db';
const DB_VERSION = 1;
const STORE_NAME = 'snapshots';
const MAIN_KEY = 'app_database_v1';
const FALLBACK_LS_KEY = 'selos_integrado_db_fallback_v1';

export const DEFAULT_WIRE_FORMULA: WireFormulaParams = {
  fatorRotaHorizontal: 1.28,
  fatorPerimetroComodo: 0.45,
  alturaInterruptor: 1.1,
  alturaTomadaBaixa: 0.3,
  alturaTomadaMedia: 1.2,
  alturaChuveiro: 2.1,
  folgaPontoM: 0.35,
  reservaQdcM: 1.5,
  fatorPerdaPct: 8,
  condutoresIluminacao: 2.5,
  condutoresTomada: 3.0,
  condutoresChuveiro: 3.0,
  k15: 1.0,
  b15: 0,
  k25: 1.0,
  b25: 0,
  k40: 1.0,
  b40: 0,
  precoMetro15: 3.6,
  precoMetro25: 5.2,
  precoMetro40: 8.1,
};

export function createEmptyDatabase(): AppDatabase {
  return {
    schemaVersion: 1,
    lastModified: new Date().toISOString(),
    tetoPrograma: 16200,
    selosRecords: [],
    morarBemUnits: [],
    sinapiBanco: criarSinapiBancoInicial(),
    sinapiPorSelo: {},
    wireFormula: { ...DEFAULT_WIRE_FORMULA },
    wireMeasurements: [],
    wcSurveys: [],
    poligonais: [],
  };
}

let cachedDbPromise: Promise<IDBDatabase> | null = null;

function openIDB(): Promise<IDBDatabase> {
  if (cachedDbPromise) return cachedDbPromise;
  cachedDbPromise = new Promise((resolve, reject) => {
    if (typeof indexedDB === 'undefined') {
      cachedDbPromise = null;
      reject(new Error('IndexedDB indisponível'));
      return;
    }
    const req = indexedDB.open(DB_NAME, DB_VERSION);
    req.onupgradeneeded = () => {
      const db = req.result;
      if (!db.objectStoreNames.contains(STORE_NAME)) {
        db.createObjectStore(STORE_NAME);
      }
    };
    req.onsuccess = () => {
      const db = req.result;
      db.onclose = () => {
        cachedDbPromise = null;
      };
      resolve(db);
    };
    req.onerror = () => {
      cachedDbPromise = null;
      reject(req.error || new Error('Erro ao abrir IndexedDB'));
    };
  });
  return cachedDbPromise;
}

function stripFileExtLocal(raw?: string | null): string {
  return String(raw || '')
    .trim()
    .replace(/(?:\.(?:xlsx|xls|xlsm|csv|pdf))+(?:\s*\(\d+\))?$/i, '')
    .replace(/\s+/g, ' ')
    .trim();
}

function stripSeloZerosLocal(raw?: string | null): string {
  const s = String(raw || '').trim().toUpperCase();
  if (!s || s === '—' || s === '-') return s || '—';
  const m = s.match(/^([A-Z]+)[-\s_·]*(\d+)$/);
  if (m) {
    return `${m[1]}${m[2].replace(/^0+/, '') || '0'}`;
  }
  return s;
}

function normalizarUnidadesESurveys(raw: Partial<AppDatabase>) {
  const units = Array.isArray(raw.morarBemUnits) ? raw.morarBemUnits : [];
  const surveys = Array.isArray(raw.wcSurveys) ? raw.wcSurveys : [];
  const measurements = Array.isArray(raw.wireMeasurements) ? raw.wireMeasurements : [];

  const formatCpf = (d: string) =>
    d.length === 11
      ? `${d.slice(0, 3)}.${d.slice(3, 6)}.${d.slice(6, 9)}-${d.slice(9)}`
      : '';

  const parseFn = (fn?: string) => {
    const base = stripFileExtLocal(fn);
    const parts = base.split(/[_-]+/).filter(Boolean);
    if (parts.length < 5) return null;
    const cpf = parts[3].replace(/\D/g, '');
    if (cpf.length !== 11) return null;
    const p0 = parts[0].toUpperCase();
    const selo = p0.replace(/^Q(?=[A-Z0-9])/i, '').trim() || p0.charAt(0);
    const uhDigits = parts[1].replace(/\D/g, '');
    const uh = uhDigits ? uhDigits.replace(/^0+/, '') || '0' : parts[1].toUpperCase();
    const seloUh = uhDigits ? `${selo}${uh}` : `${selo}${uh}`;
    const nome = stripFileExtLocal(parts.slice(4).join(' '));
    return { selo, uh, seloUh, cpf, cpfFmt: formatCpf(cpf), nome };
  };

  const normNome = (s: string) =>
    String(s || '')
      .normalize('NFKD')
      .replace(/[\u0300-\u036f]/g, '')
      .toUpperCase()
      .replace(/[_-]+/g, ' ')
      .replace(/\s+/g, ' ')
      .trim();

  const normalizedUnits = (() => {
    const out: MorarBemUnit[] = [];
    const byCpf = new Map<string, number>();
    for (const u of units) {
      const parsed = parseFn(u.nomeArquivoPdf);
      const cleanProp = stripFileExtLocal(u.cabecalho?.proprietario || '');
      const cleanSelo = stripSeloZerosLocal(u.cabecalho?.selo || '');
      const rawUh = String(u.cabecalho?.unidadeHabitacional || '').trim();
      const cleanUh = /^\d+$/.test(rawUh) ? rawUh.replace(/^0+/, '') || '0' : rawUh;
      const nextSnap = u.osExcelSnapshot
        ? {
            ...u.osExcelSnapshot,
            seloUh: u.osExcelSnapshot.seloUh
              ? stripSeloZerosLocal(u.osExcelSnapshot.seloUh)
              : u.osExcelSnapshot.seloUh,
            proprietario: u.osExcelSnapshot.proprietario
              ? stripFileExtLocal(u.osExcelSnapshot.proprietario)
              : u.osExcelSnapshot.proprietario,
          }
        : u.osExcelSnapshot;

      const normUnit: MorarBemUnit = !parsed
        ? {
            ...u,
            cabecalho: {
              ...u.cabecalho,
              selo: u.cabecalho?.selo ? cleanSelo : u.cabecalho?.selo,
              unidadeHabitacional: cleanUh,
              proprietario: cleanProp || u.cabecalho?.proprietario,
            },
            osExcelSnapshot: nextSnap,
          }
        : {
            ...u,
            cabecalho: {
              ...u.cabecalho,
              selo: parsed.selo,
              quadra: parsed.selo,
              unidadeHabitacional: parsed.uh,
              cpfLimpo: parsed.cpf,
              cpf: parsed.cpfFmt,
              proprietario: cleanProp || parsed.nome,
            },
            osExcelSnapshot: nextSnap,
          };

      const cpfKey = String(
        normUnit.cabecalho?.cpfLimpo || normUnit.cabecalho?.cpf || normUnit.osExcelSnapshot?.cpfLimpo || ''
      ).replace(/\D/g, '');
      if (cpfKey.length === 11) {
        const exIdx = byCpf.get(cpfKey);
        if (exIdx !== undefined) {
          const ex = out[exIdx];
          const exHasPdf = Boolean(ex.nomeArquivoPdf && ex.nomeArquivoPdf.trim().length > 0);
          const curHasPdf = Boolean(normUnit.nomeArquivoPdf && normUnit.nomeArquivoPdf.trim().length > 0);
          const exHasExcel = Boolean(ex.osExcelSnapshot && ex.osExcelSnapshot.itens.length > 0);
          const curHasExcel = Boolean(normUnit.osExcelSnapshot && normUnit.osExcelSnapshot.itens.length > 0);
          const base = curHasPdf && !exHasPdf ? normUnit : ex;
          const bestSnap = curHasExcel && !exHasExcel ? normUnit.osExcelSnapshot : ex.osExcelSnapshot;
          const bestLaudo =
            String(bestSnap?.laudo || '').trim() ||
            String(normUnit.osExcelSnapshot?.laudo || '').trim() ||
            String(ex.osExcelSnapshot?.laudo || '').trim();
          out[exIdx] = {
            ...base,
            osExcelSnapshot: bestSnap ? { ...bestSnap, laudo: bestLaudo || bestSnap.laudo } : bestSnap,
            wcAnaliseExcel: base.wcAnaliseExcel || normUnit.wcAnaliseExcel || ex.wcAnaliseExcel,
            valorPago: base.valorPago ?? normUnit.valorPago ?? ex.valorPago,
            dataPagamento: base.dataPagamento || normUnit.dataPagamento || ex.dataPagamento,
          };
          continue;
        }
        byCpf.set(cpfKey, out.length);
      }
      out.push(normUnit);
    }
    return out;
  })();

  const unitById = new Map<string, MorarBemUnit>();
  const unitByNome = new Map<string, MorarBemUnit>();
  for (const u of normalizedUnits) {
    if (u.id && !unitById.has(u.id)) unitById.set(u.id, u);
    const nn = normNome(u.cabecalho.proprietario);
    if (nn.length >= 4 && !unitByNome.has(nn)) unitByNome.set(nn, u);
  }

  const normalizedSurveys = surveys.map((s) => {
    const nn = normNome(s.beneficiario);
    const linked =
      (s.morarBemId ? unitById.get(s.morarBemId) : undefined) ||
      (nn.length >= 4 ? unitByNome.get(nn) : undefined);
    if (!linked) {
      return {
        ...s,
        seloUh: s.seloUh ? stripSeloZerosLocal(s.seloUh) : s.seloUh,
      };
    }
    const parsed = parseFn(linked.nomeArquivoPdf);
    const seloBase =
      parsed?.selo ||
      String(linked.cabecalho.selo || linked.cabecalho.quadra || '')
        .toUpperCase()
        .replace(/^Q(?=[A-Z0-9])/i, '');
    const uhDigits = (
      parsed?.uh || String(linked.cabecalho.unidadeHabitacional || '')
    ).replace(/\D/g, '');
    const seloUh =
      parsed?.seloUh ||
      (seloBase && uhDigits
        ? `${seloBase}${uhDigits.replace(/^0+/, '') || '0'}`
        : stripSeloZerosLocal(s.seloUh));
    const cpfDigits = String(
      s.cpf || parsed?.cpf || linked.cabecalho.cpfLimpo || ''
    ).replace(/\D/g, '');
    return {
      ...s,
      seloUh: seloUh || stripSeloZerosLocal(s.seloUh),
      cpf: cpfDigits.length === 11 ? formatCpf(cpfDigits) : s.cpf || '',
      morarBemId: s.morarBemId || linked.id,
    };
  });

  const normalizedMeasurements = measurements.map((m) => ({
    ...m,
    seloUh: m.seloUh ? stripSeloZerosLocal(m.seloUh) : m.seloUh,
  }));

  return {
    morarBemUnits: normalizedUnits,
    wcSurveys: normalizedSurveys,
    wireMeasurements: normalizedMeasurements,
  };
}

function mergeWithDefaults(raw: Partial<AppDatabase> | null | undefined): AppDatabase {
  const base = createEmptyDatabase();
  if (!raw || typeof raw !== 'object') return base;
  const rawTeto = Number(raw.tetoPrograma);
  const { morarBemUnits, wcSurveys, wireMeasurements } = normalizarUnidadesESurveys(raw);
  return {
    schemaVersion: 1,
    lastModified: raw.lastModified || base.lastModified,
    tetoPrograma: Number.isFinite(rawTeto) && rawTeto > 0 ? rawTeto : 16200,
    selosRecords: Array.isArray(raw.selosRecords) ? raw.selosRecords : [],
    morarBemUnits,
    sinapiBanco: {
      ...base.sinapiBanco,
      ...(raw.sinapiBanco && typeof raw.sinapiBanco === 'object' ? raw.sinapiBanco : {}),
    },
    sinapiPorSelo:
      raw.sinapiPorSelo && typeof raw.sinapiPorSelo === 'object'
        ? raw.sinapiPorSelo
        : {},
    wireFormula: {
      ...DEFAULT_WIRE_FORMULA,
      ...(raw.wireFormula && typeof raw.wireFormula === 'object' ? raw.wireFormula : {}),
    },
    wireMeasurements,
    wcSurveys,
    poligonais: Array.isArray(raw.poligonais) ? deduplicarPoligonais(raw.poligonais) : [],
  };
}

export async function loadDatabase(): Promise<AppDatabase> {
  try {
    const db = await openIDB();
    return await new Promise<AppDatabase>((resolve) => {
      const tx = db.transaction(STORE_NAME, 'readonly');
      const store = tx.objectStore(STORE_NAME);
      const req = store.get(MAIN_KEY);
      req.onsuccess = () => {
        if (req.result) {
          resolve(mergeWithDefaults(req.result as Partial<AppDatabase>));
        } else {
          try {
            const lsRaw = localStorage.getItem(FALLBACK_LS_KEY);
            resolve(lsRaw ? mergeWithDefaults(JSON.parse(lsRaw)) : createEmptyDatabase());
          } catch {
            resolve(createEmptyDatabase());
          }
        }
      };
      req.onerror = () => resolve(createEmptyDatabase());
    });
  } catch {
    try {
      const lsRaw = localStorage.getItem(FALLBACK_LS_KEY);
      return lsRaw ? mergeWithDefaults(JSON.parse(lsRaw)) : createEmptyDatabase();
    } catch {
      return createEmptyDatabase();
    }
  }
}

export async function saveDatabase(data: AppDatabase): Promise<void> {
  const payload: AppDatabase = {
    ...data,
    lastModified: new Date().toISOString(),
  };
  try {
    const db = await openIDB();
    await new Promise<void>((resolve, reject) => {
      const tx = db.transaction(STORE_NAME, 'readwrite');
      const store = tx.objectStore(STORE_NAME);
      const req = store.put(payload, MAIN_KEY);
      req.onsuccess = () => resolve();
      req.onerror = () => reject(req.error);
    });
    return;
  } catch {
    // Only fall back to localStorage when IndexedDB is unavailable/fails
  }
  try {
    localStorage.setItem(FALLBACK_LS_KEY, JSON.stringify(payload));
  } catch {
    // Quota exceeded in localStorage
  }
}

export async function clearDatabase(): Promise<AppDatabase> {
  const empty = createEmptyDatabase();
  await saveDatabase(empty);
  return empty;
}

export function exportDatabaseJson(data: AppDatabase): void {
  const json = JSON.stringify(data, null, 2);
  const blob = new Blob([json], { type: 'application/json;charset=utf-8' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  const dt = new Date().toISOString().slice(0, 10);
  a.href = url;
  a.download = `selos_integrado_backup_${dt}.json`;
  document.body.appendChild(a);
  a.click();
  a.remove();
  URL.revokeObjectURL(url);
}

export async function parseDatabaseJsonFile(file: File): Promise<AppDatabase> {
  const text = await file.text();
  const parsed = JSON.parse(text) as Partial<AppDatabase>;
  return mergeWithDefaults(parsed);
}

const BRL_FORMATTER = new Intl.NumberFormat('pt-BR', {
  style: 'currency',
  currency: 'BRL',
});

const NUMBER_FORMATTERS = new Map<number, Intl.NumberFormat>();

export function formatCurrencyBRL(value: number): string {
  const num = Number.isFinite(value) ? value : 0;
  return BRL_FORMATTER.format(num);
}

export function formatNumberBR(value: number, decimals = 2): string {
  const num = Number.isFinite(value) ? value : 0;
  let fmt = NUMBER_FORMATTERS.get(decimals);
  if (!fmt) {
    fmt = new Intl.NumberFormat('pt-BR', {
      minimumFractionDigits: decimals,
      maximumFractionDigits: decimals,
    });
    NUMBER_FORMATTERS.set(decimals, fmt);
  }
  return fmt.format(num);
}

export function uid(prefix = 'id'): string {
  return `${prefix}-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 7)}`;
}

import type { AppDatabase, WireFormulaParams } from '../types';
import { criarSinapiBancoInicial } from './sinapiDictionary';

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
    tetoPrograma: 16000,
    selosRecords: [],
    morarBemUnits: [],
    sinapiBanco: criarSinapiBancoInicial(),
    wireFormula: { ...DEFAULT_WIRE_FORMULA },
    wireMeasurements: [],
    wcSurveys: [],
  };
}

function openIDB(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    if (typeof indexedDB === 'undefined') {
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
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error || new Error('Erro ao abrir IndexedDB'));
  });
}

function mergeWithDefaults(raw: Partial<AppDatabase> | null | undefined): AppDatabase {
  const base = createEmptyDatabase();
  if (!raw || typeof raw !== 'object') return base;
  const rawTeto = Number(raw.tetoPrograma);
  return {
    schemaVersion: 1,
    lastModified: raw.lastModified || base.lastModified,
    tetoPrograma: Number.isFinite(rawTeto) && rawTeto > 0 ? rawTeto : 16000,
    selosRecords: Array.isArray(raw.selosRecords) ? raw.selosRecords : [],
    morarBemUnits: Array.isArray(raw.morarBemUnits) ? raw.morarBemUnits : [],
    sinapiBanco: {
      ...base.sinapiBanco,
      ...(raw.sinapiBanco && typeof raw.sinapiBanco === 'object' ? raw.sinapiBanco : {}),
    },
    wireFormula: {
      ...DEFAULT_WIRE_FORMULA,
      ...(raw.wireFormula && typeof raw.wireFormula === 'object' ? raw.wireFormula : {}),
    },
    wireMeasurements: Array.isArray(raw.wireMeasurements) ? raw.wireMeasurements : [],
    wcSurveys: Array.isArray(raw.wcSurveys) ? raw.wcSurveys : [],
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
  } catch {
    // Fallback to localStorage below
  }
  try {
    localStorage.setItem(FALLBACK_LS_KEY, JSON.stringify(payload));
  } catch {
    // Quota exceeded in localStorage; IndexedDB remains primary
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

export function formatCurrencyBRL(value: number): string {
  const num = Number.isFinite(value) ? value : 0;
  return new Intl.NumberFormat('pt-BR', {
    style: 'currency',
    currency: 'BRL',
  }).format(num);
}

export function formatNumberBR(value: number, decimals = 2): string {
  const num = Number.isFinite(value) ? value : 0;
  return new Intl.NumberFormat('pt-BR', {
    minimumFractionDigits: decimals,
    maximumFractionDigits: decimals,
  }).format(num);
}

export function uid(prefix = 'id'): string {
  return `${prefix}-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 7)}`;
}

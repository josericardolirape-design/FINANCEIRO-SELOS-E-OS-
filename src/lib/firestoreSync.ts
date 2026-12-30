import { supabase } from '@/integrations/supabase/client';
import type { Json } from '@/integrations/supabase/types';
import type { AppDatabase } from '../types';
export interface RemoteSyncManifest {
  rootHash: string | null;
  morarBemUnits: Map<string,string>; wcSurveys: Map<string,string>; wireMeasurements: Map<string,string>;
  sinapiPorSelo: Map<string,string>; sinapiBancoBatches: Map<string,string>; selosBatches: Map<string,string>;
  lastSyncAt: string | null;
}
export function createEmptyManifest(): RemoteSyncManifest {
  return { rootHash: null, morarBemUnits: new Map(), wcSurveys: new Map(), wireMeasurements: new Map(), sinapiPorSelo: new Map(), sinapiBancoBatches: new Map(), selosBatches: new Map(), lastSyncAt: null };
}
export function getFirestoreSyncSummary(database: AppDatabase) {
  const mb = (x: unknown) => Number((new Blob([JSON.stringify(x)]).size / 1048576).toFixed(2));
  return { morarBemCount: database.morarBemUnits.length, wcSurveysCount: database.wcSurveys.length, wireMeasurementsCount: database.wireMeasurements.length, sinapiSelosCount: Object.keys(database.sinapiPorSelo).length, sinapiBancoBatchesCount: Math.ceil(Object.keys(database.sinapiBanco).length/200), selosRecordsCount: database.selosRecords.length, selosBatchesCount: Math.ceil(database.selosRecords.length/500), totalDocs: 1+database.morarBemUnits.length+database.wcSurveys.length+database.wireMeasurements.length+database.selosRecords.length+(database.poligonais?.length ?? 0), estimatedMb: mb(database), morarBemMb: mb(database.morarBemUnits), selosMb: mb(database.selosRecords) };
}
async function performCloudSave(uid: string, database: AppDatabase, prev: RemoteSyncManifest, options: { includeSelos?: boolean; includeSinapiGlobal?: boolean; onProgress?: (msg: string)=>void; onManifestProgress?: (manifest: RemoteSyncManifest)=>void } = {}) {
  const { data: auth, error: authError } = await supabase.auth.getUser();
  if (authError || auth.user?.id !== uid || !auth.user.email_confirmed_at) throw new Error('Entre com uma conta e verifique seu e-mail para salvar.');
  options.onProgress?.('Salvando seus dados em Lovable Cloud...');
  let payload = database;
  if (options.includeSelos === false) {
    const { data, error } = await supabase.rpc('load_finance_database');
    if (error) throw error;
    if (data) payload = { ...database, selosRecords: (data as unknown as AppDatabase).selosRecords };
  }
  const { error } = await supabase.rpc('save_finance_database', { payload: JSON.parse(JSON.stringify(payload)) as Json });
  if (error) throw error;
  const manifest = { ...prev, rootHash: database.lastModified, lastSyncAt: new Date().toISOString() };
  options.onManifestProgress?.(manifest);
  return { manifest, writtenDocs: getFirestoreSyncSummary(payload).totalDocs, deletedDocs: 0, skippedDocs: 0 };
}
export async function loadDatabaseFromFirestore(uid: string, fallback: AppDatabase, options: {includeSelos?: boolean; onProgress?: (msg:string)=>void} = {}) {
  const { data: auth, error: authError } = await supabase.auth.getUser();
  if (authError || auth.user?.id !== uid || !auth.user.email_confirmed_at) throw new Error('Verifique seu e-mail para acessar seus dados.');
  const { error: claimError } = await supabase.rpc('claim_legacy_finance_account');
  if (claimError) throw claimError;
  options.onProgress?.('Carregando seus registros de Lovable Cloud...');
  const { data, error } = await supabase.rpc('load_finance_database');
  if (error) throw error;
  const manifest = createEmptyManifest();
  manifest.rootHash = data ? 'loaded' : null;
  manifest.lastSyncAt = new Date().toISOString();
  const database = data ? { ...fallback, ...(data as unknown as AppDatabase) } : fallback;
  if (options.includeSelos === false) database.selosRecords = fallback.selosRecords;
  return { db: database, manifest, hasRemoteData: Boolean(data) };
}

let saveQueue: Promise<unknown> = Promise.resolve();
export function syncDatabaseDiffToFirestore(...args: Parameters<typeof performCloudSave>): ReturnType<typeof performCloudSave> {
 const queued=saveQueue.catch(()=>undefined).then(()=>performCloudSave(...args));
 saveQueue=queued;
 return queued;
}

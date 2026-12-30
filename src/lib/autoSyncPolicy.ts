import type { AppDatabase } from '../types';
// Price-only edits must not be skipped when there are no imported UHs yet.
export function hasAutoSyncData(db: AppDatabase, rootHash: string | null): boolean {
  return db.morarBemUnits.length > 0 || db.wcSurveys.length > 0 ||
    db.wireMeasurements.length > 0 || rootHash !== null ||
    Object.keys(db.sinapiBanco).length > 0 || Object.keys(db.sinapiPorSelo).length > 0;
}

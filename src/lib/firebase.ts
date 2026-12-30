// Compatibility exports for the imported UI; all persistence uses Lovable Cloud.
export function formatFirestoreErrorMessage(error: unknown): string {
  return error instanceof Error ? error.message : 'Não foi possível sincronizar com Lovable Cloud. Tente novamente.';
}
export async function testConnection(): Promise<boolean> { return true; }
export const FIREBASE_PROJECT_ID = 'Lovable Cloud';
export const FIRESTORE_DATABASE_ID = 'Dados privados por conta';

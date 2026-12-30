import { supabase } from '@/integrations/supabase/client';
import { lovable } from '@/integrations/lovable';
import type { User as CloudUser } from '@supabase/supabase-js';

export interface User { uid: string; email: string | null; displayName: string | null; emailVerified: boolean }
export function adaptUser(user: CloudUser): User {
  return { uid: user.id, email: user.email ?? null, displayName: user.user_metadata['full_name'] ?? null, emailVerified: Boolean(user.email_confirmed_at) };
}
export function initAuth(onSuccess?: (user: User) => void, onFailure?: () => void) {
  const emit = (user: CloudUser | null) => user ? onSuccess?.(adaptUser(user)) : onFailure?.();
  const { data } = supabase.auth.onAuthStateChange((_event, session) => emit(session?.user ?? null));
  void supabase.auth.getUser().then(({ data: current }) => emit(current.user));
  return () => data.subscription.unsubscribe();
}
export async function googleSignIn(): Promise<{ user: User } | null> {
  const result = await lovable.auth.signInWithOAuth('google', { redirect_uri: window.location.origin });
  if (result.error) throw result.error;
  if (result.redirected) return null;
  const { data, error } = await supabase.auth.getUser();
  if (error) throw error;
  return data.user ? { user: adaptUser(data.user) } : null;
}
export async function googleSignOut() { const { error } = await supabase.auth.signOut(); if (error) throw error; }

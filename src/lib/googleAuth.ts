import supabase from './supabase';

// TEMPORARY MySQL mode: Google OAuth ran through Supabase, so it is disabled
// until Supabase is restored (original implementation in git commit a46dfc5).
// Email/password (and demo accounts) still work.
export function signInWithGoogle(_appName = 'FieldProof') {
  console.warn('[google-auth] Google sign-in disabled in MySQL mode; use email sign-in.');
}

export async function handleGoogleRedirect() {
  const fragment = new URLSearchParams(window.location.hash.slice(1));
  if (!fragment.has('google_auth_popup')) return;
  const { data, error } = await supabase.auth.getSession();
  if (error || !data.session) {
    console.error('[google-auth] redirect sign-in failed:', error?.message);
    return;
  }
  window.close();
}

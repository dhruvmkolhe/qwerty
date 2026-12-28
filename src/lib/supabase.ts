// TEMPORARY MySQL-mode frontend client (local exploration).
// Mirrors the slice of the Supabase JS API this app uses — auth session in
// localStorage, email/password via /api/auth (MySQL app_users), and a no-op
// realtime channel so DataContext falls back to its existing 20s polling.
// To go back to Supabase: restore this file from git (commit a46dfc5) and
// set VITE_SUPABASE_URL / VITE_SUPABASE_ANON_KEY. Nothing else changes.

type Listener = (event: string, session: any) => void;

interface ShimChannel {
  on: (...args: any[]) => ShimChannel;
  subscribe: (cb?: (status: string) => void) => ShimChannel;
  unsubscribe: () => ShimChannel;
}

const KEY = 'fp.session';
const listeners = new Set<Listener>();

function readSession(): any {
  try {
    const raw = localStorage.getItem(KEY);
    return raw ? JSON.parse(raw) : null;
  } catch {
    return null;
  }
}

function emit(event: string, session: any) {
  listeners.forEach((cb) => {
    try { cb(event, session); } catch { /* listener errors must not break auth */ }
  });
}

async function authCall(op: 'signin' | 'signup', email: string, password: string, name?: string): Promise<any> {
  try {
    const res = await fetch('/api/auth', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ op, email, password, name }),
    });
    const json: any = await res.json().catch(() => ({}));
    if (!res.ok) return { data: { user: null, session: null }, error: { message: json?.error || `Auth failed (${res.status})` } };
    const session = { access_token: json.access_token, user: json.user };
    localStorage.setItem(KEY, JSON.stringify(session));
    emit('SIGNED_IN', session);
    return { data: { user: json.user, session }, error: null };
  } catch (e: any) {
    return { data: { user: null, session: null }, error: { message: e?.message || 'Network error' } };
  }
}

function makeChannel(): ShimChannel {
  const ch: ShimChannel = {
    on: () => ch,
    subscribe: (cb) => {
      try { cb?.('CLOSED'); } catch { /* noop */ }
      return ch;
    },
    unsubscribe: () => ch,
  };
  return ch;
}

const supabase = {
  auth: {
    getSession: async (): Promise<{ data: { session: any }; error: any }> => ({ data: { session: readSession() }, error: null }),
    onAuthStateChange: (cb: Listener) => {
      listeners.add(cb);
      queueMicrotask(() => emit('INITIAL_SESSION', readSession()));
      return { data: { subscription: { unsubscribe: () => { listeners.delete(cb); } } } };
    },
    signInWithPassword: async ({ email, password }: { email: string; password: string }): Promise<any> => authCall('signin', email, password),
    signUp: async ({ email, password, options }: { email: string; password: string; options?: { data?: { full_name?: string } } }): Promise<any> =>
      authCall('signup', email, password, options?.data?.full_name),
    signOut: async (): Promise<{ error: any }> => {
      localStorage.removeItem(KEY);
      emit('SIGNED_OUT', null);
      return { error: null };
    },
    // Google sign-in is disabled in MySQL mode (see googleAuth.ts); kept as a harmless stub.
    setSession: async (): Promise<any> => ({ data: { session: readSession() }, error: null }),
    getUser: async (): Promise<any> => ({ data: { user: readSession()?.user ?? null }, error: null }),
  },
  // Realtime stub: subscribers are told CLOSED so the app uses polling fallback.
  channel: (_name?: string): ShimChannel => makeChannel(),
  removeChannel: async (_ch?: any): Promise<any> => {},
};

export default supabase;

import { useState } from 'react';
import { Navigate } from 'react-router-dom';
import { motion } from 'framer-motion';
import { ArrowDown, Loader2 } from 'lucide-react';
import supabase from '../lib/supabase';
import { signInWithGoogle } from '../lib/googleAuth';
import { useAuth } from '../contexts/AuthContext';

const STEPS = [
  ['Evidence', 'Photos, place, time and observer, preserved exactly as submitted.'],
  ['Validation', 'Configurable checks raise explainable flags. Nothing is auto-rejected.'],
  ['Review', 'Humans decide, in a queue ordered by uncertainty and importance.'],
  ['Trustworthy dataset', 'Verified, rejected, unresolved and disputed stay distinguishable.'],
];
const DEMOS = [
  { label: 'Admin', email: 'admin@fieldproof.demo', note: 'edit rules, roles' },
  { label: 'Reviewer', email: 'reviewer@fieldproof.demo', note: 'record decisions' },
  { label: 'Contributor', email: 'observer@fieldproof.demo', note: 'submit, inspect' },
];
const DEMO_PASSWORD = 'FieldProof-demo-2026';

export default function Login() {
  const { user, loading } = useAuth();
  const [mode, setMode] = useState<'in' | 'up'>('in');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  const [info, setInfo] = useState<string | null>(null);

  if (!loading && user) return <Navigate to="/" replace />;

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    setErr(null);
    setInfo(null);
    if (!/^\S+@\S+\.\S+$/.test(email)) return setErr('Enter a valid email address.');
    if (password.length < 6) return setErr('Password must be at least 6 characters.');
    setBusy(true);
    try {
      if (mode === 'in') {
        const { error } = await supabase.auth.signInWithPassword({ email, password });
        if (error) throw error;
      } else {
        const { data, error } = await supabase.auth.signUp({ email, password });
        if (error) throw error;
        if (!data.session) setInfo('Account created. Check your email to confirm, then sign in.');
      }
    } catch (e) {
      setErr(e instanceof Error ? e.message : 'Authentication failed');
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="min-h-screen grid lg:grid-cols-[1.1fr_1fr]">
      <div className="relative hidden lg:flex flex-col justify-between p-14 overflow-hidden border-r hairline">
        <div className="absolute inset-0 opacity-[0.35]" style={{ backgroundImage: 'linear-gradient(rgba(255,255,255,.035) 1px, transparent 1px), linear-gradient(90deg, rgba(255,255,255,.035) 1px, transparent 1px)', backgroundSize: '44px 44px', maskImage: 'radial-gradient(circle at 30% 40%, black, transparent 75%)' }} />
        <div className="relative flex items-center gap-3">
          <svg viewBox="0 0 64 64" className="size-10"><rect width="64" height="64" rx="14" fill="#12161a" stroke="#36404a" strokeWidth="2" /><circle cx="32" cy="32" r="19" fill="none" stroke="#bff23d" strokeWidth="3.5" /><path d="M32 8v9M32 47v9M8 32h9M47 32h9" stroke="#bff23d" strokeWidth="3.5" strokeLinecap="round" /><path d="M23 32.5l6.5 6.5L42 26" fill="none" stroke="#f1ede2" strokeWidth="4" strokeLinecap="round" strokeLinejoin="round" /></svg>
          <span className="text-2xl font-bold tracking-tight">FieldProof</span>
        </div>
        <div className="relative max-w-xl">
          <h1 className="text-[46px] leading-[1.04] font-bold tracking-tight">Know what a record shows, and what it doesn't.</h1>
          <p className="text-muted mt-5 text-[16px] leading-relaxed">A validation and review workflow built for students, school eco-clubs and community science groups. When a class or club surveys its campus, park or neighbourhood, FieldProof helps students check their own evidence before anyone trusts the data — every flag is explained, every decision is human, and nothing is reduced to a single trust score.</p>
          <div className="mt-10 space-y-1">
            {STEPS.map(([t, d], i) => (
              <motion.div key={t} initial={{ opacity: 0, x: -16 }} animate={{ opacity: 1, x: 0 }} transition={{ delay: 0.25 + i * 0.15 }}>
                <div className="flex items-start gap-4">
                  <div className="mono text-[11px] text-lime border border-lime/40 rounded-full size-7 grid place-items-center shrink-0 mt-0.5">{i + 1}</div>
                  <div><div className="font-semibold">{t}</div><div className="text-muted text-[13.5px]">{d}</div></div>
                </div>
                {i < STEPS.length - 1 && <ArrowDown className="size-3.5 text-faint ml-[9px] my-1.5" />}
              </motion.div>
            ))}
          </div>
        </div>
        <div className="relative text-[12px] text-faint max-w-md">FieldProof does not identify species and makes no claim about biodiversity validation standards. It makes the evidence behind each record visible.</div>
      </div>

      <div className="flex items-center justify-center p-6 sm:p-12">
        <motion.div initial={{ opacity: 0, y: 14 }} animate={{ opacity: 1, y: 0 }} className="w-full max-w-[400px]">
          <div className="lg:hidden flex items-center gap-2.5 mb-8"><span className="text-xl font-bold">FieldProof</span></div>
          <h2 className="text-2xl font-bold tracking-tight">{mode === 'in' ? 'Sign in' : 'Create an account'}</h2>
          <p className="text-muted text-sm mt-1.5 mb-6">{mode === 'in' ? 'Use a demo account below or your own.' : 'New accounts start as contributors.'}</p>

          <form onSubmit={submit} className="space-y-3.5" noValidate>
            <div>
              <label className="eyebrow block mb-1.5" htmlFor="email">Email</label>
              <input id="email" className="field" type="email" autoComplete="email" value={email} onChange={(e) => setEmail(e.target.value)} placeholder="you@school.edu" />
            </div>
            <div>
              <label className="eyebrow block mb-1.5" htmlFor="pw">Password</label>
              <input id="pw" className="field" type="password" autoComplete={mode === 'in' ? 'current-password' : 'new-password'} value={password} onChange={(e) => setPassword(e.target.value)} placeholder="At least 6 characters" />
            </div>
            {err && <div className="text-coral text-[13px] border border-coral/40 bg-coral/8 rounded-lg px-3 py-2">{err}</div>}
            {info && <div className="text-lime text-[13px] border border-lime/30 bg-lime/8 rounded-lg px-3 py-2">{info}</div>}
            <button disabled={busy} className="w-full rounded-lg bg-lime text-ink font-semibold py-2.5 flex items-center justify-center gap-2 hover:brightness-110 transition disabled:opacity-60 cursor-pointer">
              {busy && <Loader2 className="size-4 animate-spin" />}{mode === 'in' ? 'Sign in' : 'Create account'}
            </button>
          </form>

          <div className="flex items-center gap-3 my-5 text-faint text-xs"><span className="h-px flex-1 bg-line" />or<span className="h-px flex-1 bg-line" /></div>
          <button onClick={() => signInWithGoogle('FieldProof')} className="w-full rounded-lg border border-line-strong py-2.5 text-sm hover:bg-raised transition flex items-center justify-center gap-2.5 cursor-pointer">
            <svg viewBox="0 0 48 48" className="size-4"><path fill="#EA4335" d="M24 9.5c3.5 0 6.6 1.2 9.1 3.6l6.8-6.8C35.9 2.4 30.4 0 24 0 14.6 0 6.5 5.4 2.6 13.3l7.9 6.1C12.4 13.6 17.7 9.5 24 9.5z" /><path fill="#4285F4" d="M46.5 24.5c0-1.6-.1-3.1-.4-4.5H24v9h12.7c-.6 3-2.3 5.5-4.8 7.2l7.6 5.9c4.4-4.1 7-10.1 7-17.6z" /><path fill="#FBBC05" d="M10.5 28.6c-.5-1.5-.8-3-.8-4.6s.3-3.1.8-4.6l-7.9-6.1C.9 16.5 0 20.1 0 24s.9 7.5 2.6 10.7l7.9-6.1z" /><path fill="#34A853" d="M24 48c6.5 0 11.9-2.1 15.9-5.8l-7.6-5.9c-2.1 1.4-4.9 2.3-8.3 2.3-6.3 0-11.6-4.1-13.5-9.9l-7.9 6.1C6.5 42.6 14.6 48 24 48z" /></svg>
            Continue with Google
          </button>
          <button onClick={() => { setMode(mode === 'in' ? 'up' : 'in'); setErr(null); setInfo(null); }} className="text-[13px] text-muted hover:text-fg mt-5 block mx-auto cursor-pointer">
            {mode === 'in' ? 'No account? Create one' : 'Have an account? Sign in'}
          </button>

          <div className="mt-8 panel p-4">
            <div className="eyebrow mb-2.5">Demo accounts</div>
            <div className="grid grid-cols-3 gap-2">
              {DEMOS.map((d) => (
                <button key={d.email} type="button" onClick={() => { setMode('in'); setEmail(d.email); setPassword(DEMO_PASSWORD); setErr(null); }} className="text-left rounded-lg border border-line-strong hover:border-lime/50 hover:bg-raised transition p-2.5 cursor-pointer">
                  <div className="text-[13px] font-semibold">{d.label}</div>
                  <div className="text-[10.5px] text-muted leading-tight mt-0.5">{d.note}</div>
                </button>
              ))}
            </div>
            <div className="mono text-[10.5px] text-faint mt-2.5">Click one to fill credentials, then Sign in.</div>
          </div>
        </motion.div>
      </div>
    </div>
  );
}

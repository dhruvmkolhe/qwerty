import { Suspense, useState } from 'react';
import { NavLink, Outlet, useLocation } from 'react-router-dom';
import { AnimatePresence, motion } from 'framer-motion';
import { ClipboardCheck, FileBarChart, History, LayoutDashboard, LogOut, Map as MapIcon, Menu, PlusCircle, ScanSearch, SlidersHorizontal, X } from 'lucide-react';
import { useAuth } from '../contexts/AuthContext';
import { useData, useLive } from '../contexts/DataContext';
import { cx, Spinner } from './ui';
import { initials } from '../lib/format';

const PRIMARY = [
  { to: '/', label: 'Command Center', icon: LayoutDashboard, end: true },
  { to: '/explorer', label: 'Observation Explorer', icon: MapIcon },
  { to: '/inspect', label: 'Evidence Inspector', icon: ScanSearch },
  { to: '/review', label: 'Review Studio', icon: ClipboardCheck },
  { to: '/report', label: 'Dataset Quality Report', icon: FileBarChart },
];
const SECONDARY = [
  { to: '/submit', label: 'Submit observation', icon: PlusCircle },
  { to: '/settings', label: 'Rules & system', icon: SlidersHorizontal },
  { to: '/audit', label: 'Audit history', icon: History },
];

function Logo() {
  return (
    <div className="flex items-center gap-2.5">
      <svg viewBox="0 0 64 64" className="size-8"><rect width="64" height="64" rx="14" fill="#12161a" stroke="#36404a" strokeWidth="2" /><circle cx="32" cy="32" r="19" fill="none" stroke="#bff23d" strokeWidth="3.5" /><path d="M32 8v9M32 47v9M8 32h9M47 32h9" stroke="#bff23d" strokeWidth="3.5" strokeLinecap="round" /><path d="M23 32.5l6.5 6.5L42 26" fill="none" stroke="#f1ede2" strokeWidth="4" strokeLinecap="round" strokeLinejoin="round" /></svg>
      <div className="leading-none">
        <div className="font-bold text-[17px] tracking-tight">FieldProof</div>
        <div className="mono text-[9.5px] text-muted tracking-[0.12em] mt-1">EVIDENCE · REVIEW</div>
      </div>
    </div>
  );
}

function NavItem({ to, label, icon: Icon, end, onClick }: { to: string; label: string; icon: typeof Menu; end?: boolean; onClick?: () => void }) {
  return (
    <NavLink to={to} end={end} onClick={onClick} className={({ isActive }) => cx('group relative flex items-center gap-3 rounded-lg px-3 py-2.5 text-[13.5px] transition', isActive ? 'bg-raised text-fg' : 'text-muted hover:text-fg hover:bg-raised/60')}>
      {({ isActive }) => (
        <>
          {isActive && <motion.span layoutId="nav-active" className="absolute left-0 top-2 bottom-2 w-[3px] rounded-full bg-lime" />}
          <Icon className={cx('size-[17px]', isActive ? 'text-lime' : 'text-faint group-hover:text-muted')} />
          {label}
        </>
      )}
    </NavLink>
  );
}

function SidebarBody({ onNavigate }: { onNavigate?: () => void }) {
  const { profile, signOut } = useAuth();
  const { projects, projectId, setProjectId } = useData();
  const { live } = useLive();
  return (
    <div className="flex flex-col h-full">
      <div className="px-5 pt-6 pb-5"><Logo /></div>
      <div className="px-4 mb-5">
        <label className="eyebrow block mb-1.5 px-1">Project</label>
        <select className="field text-[13px]" value={projectId} onChange={(e) => setProjectId(e.target.value)}>
          <option value="all">All projects</option>
          {projects.map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}
        </select>
      </div>
      <nav className="px-3 flex flex-col gap-0.5">
        <div className="eyebrow px-3 pb-1.5">Workflow</div>
        {PRIMARY.map((n) => <NavItem key={n.to} {...n} onClick={onNavigate} />)}
        <div className="eyebrow px-3 pt-5 pb-1.5">Operate</div>
        {SECONDARY.map((n) => <NavItem key={n.to} {...n} onClick={onNavigate} />)}
      </nav>
      <div className="mt-auto p-4 space-y-3">
        <div className="flex items-center gap-2 text-[11.5px] text-muted px-1" title={live ? 'Supabase Realtime connected' : 'Realtime not connected; polling every 20 seconds'}>
          <span className={cx('size-2 rounded-full', live ? 'bg-lime live-dot' : 'bg-amber')} />
          <span className="mono">{live ? 'LIVE · realtime' : 'POLLING · 20s'}</span>
        </div>
        <div className="panel p-3 flex items-center gap-3">
          <div className="size-9 rounded-full bg-raised border border-line-strong grid place-items-center text-[12px] font-semibold">{initials(profile?.display_name || '?')}</div>
          <div className="min-w-0 flex-1">
            <div className="text-[13px] font-medium truncate">{profile?.display_name || 'Signed in'}</div>
            <div className="mono text-[10.5px] uppercase tracking-wider text-lime">{profile?.role || '…'}</div>
          </div>
          <button onClick={signOut} title="Sign out" className="text-muted hover:text-coral p-1.5 cursor-pointer"><LogOut className="size-4" /></button>
        </div>
      </div>
    </div>
  );
}

export default function Shell() {
  const [open, setOpen] = useState(false);
  const loc = useLocation();
  const { loading, error, refresh } = useData();
  return (
    <div className="min-h-full flex">
      <aside className="hidden lg:block w-[262px] shrink-0 border-r hairline bg-canvas/70 backdrop-blur fixed inset-y-0 left-0 z-30"><SidebarBody /></aside>
      <div className="lg:hidden fixed top-0 inset-x-0 z-40 h-14 bg-canvas/90 backdrop-blur border-b hairline flex items-center justify-between px-4">
        <Logo />
        <button onClick={() => setOpen(true)} className="p-2 text-muted cursor-pointer" aria-label="Open menu"><Menu className="size-5" /></button>
      </div>
      <AnimatePresence>
        {open && (
          <>
            <motion.div initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }} className="fixed inset-0 bg-black/60 z-40 lg:hidden" onClick={() => setOpen(false)} />
            <motion.aside initial={{ x: -300 }} animate={{ x: 0 }} exit={{ x: -300 }} transition={{ type: 'spring', damping: 30, stiffness: 320 }} className="fixed inset-y-0 left-0 w-[280px] z-50 bg-canvas border-r hairline lg:hidden">
              <button onClick={() => setOpen(false)} className="absolute right-3 top-4 p-1.5 text-muted cursor-pointer"><X className="size-5" /></button>
              <SidebarBody onNavigate={() => setOpen(false)} />
            </motion.aside>
          </>
        )}
      </AnimatePresence>
      <main className="flex-1 lg:pl-[262px] pt-14 lg:pt-0 min-w-0">
        <div className="px-4 sm:px-8 py-7 sm:py-9 max-w-[1500px] mx-auto">
          {loading ? <Spinner label="Loading FieldProof data" /> : error && !loading ? (
            <div className="panel p-6 max-w-lg mx-auto mt-10 text-center">
              <div className="font-semibold mb-1">Could not reach the FieldProof API</div>
              <div className="text-muted text-sm mb-4">{error}</div>
              <button onClick={() => refresh()} className="text-lime text-sm underline cursor-pointer">Try again</button>
            </div>
          ) : (
            <AnimatePresence mode="wait">
              <motion.div key={loc.pathname.split('/')[1] || 'home'} initial={{ opacity: 0, y: 10 }} animate={{ opacity: 1, y: 0 }} transition={{ duration: 0.28 }}>
                <Suspense fallback={<Spinner />}><Outlet /></Suspense>
              </motion.div>
            </AnimatePresence>
          )}
        </div>
      </main>
    </div>
  );
}

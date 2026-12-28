import { createContext, useContext, useEffect, useState, useCallback, useMemo, useRef, type ReactNode } from 'react';
import supabase from '../lib/supabase';
import { api } from '../lib/api';
import { useAuth } from './AuthContext';
import type { Integration, Obs, Project, Region, Taxon } from '../lib/types';

export interface FeedItem { id: string; at: string; kind: 'new' | 'status' | 'review' | 'validation' | 'system'; text: string; obsId?: string }

interface DataState {
  loading: boolean;
  error: string | null;
  projects: Project[];
  defaultRules: any;
  taxa: Taxon[];
  taxaById: Record<number, Taxon>;
  regions: Region[];
  integrations: Integration[];
  observations: Obs[];
  scoped: Obs[];
  projectId: string;
  setProjectId: (id: string) => void;
  project: Project | null;
  projectsById: Record<string, Project>;
  /** Re-fetch observations (cheap). Pass `true` to also reload projects, taxa and regions (after a rules change). */
  refresh: (full?: boolean) => Promise<void>;
  /** Increments only when the observation data actually changed, so pages do not refetch or re-render needlessly. */
  version: number;
  announce: (item: Omit<FeedItem, 'id' | 'at'>) => void;
}

interface LiveState { feed: FeedItem[]; live: boolean }

const Ctx = createContext<DataState | null>(null);
// Feed and connection status change often; keeping them in their own context stops every page re-rendering on each event.
const LiveCtx = createContext<LiveState>({ feed: [], live: false });

const signature = (rows: Obs[]) => {
  let h = 5381;
  const mix = (v: unknown) => { const str = String(v ?? ''); for (let i = 0; i < str.length; i++) h = ((h << 5) + h + str.charCodeAt(i)) | 0; };
  for (const o of rows) { mix(o.id); mix(o.status); mix(o.latest_run_id); mix(o.flag_count); mix(o.priority_score); mix(o.last_reviewed_at); mix(o.group_key); }
  return `${rows.length}:${h}`;
};

export function DataProvider({ children }: { children: ReactNode }) {
  const { user } = useAuth();
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [projects, setProjects] = useState<Project[]>([]);
  const [defaultRules, setDefaultRules] = useState<any>(null);
  const [taxa, setTaxa] = useState<Taxon[]>([]);
  const [regions, setRegions] = useState<Region[]>([]);
  const [integrations, setIntegrations] = useState<Integration[]>([]);
  const [observations, setObservations] = useState<Obs[]>([]);
  const [projectId, setProjectIdState] = useState<string>(() => localStorage.getItem('fp.project') || 'all');
  const [version, setVersion] = useState(0);
  const [feed, setFeed] = useState<FeedItem[]>([]);
  const [live, setLive] = useState(false);
  const obsRef = useRef<Obs[]>([]);
  obsRef.current = observations;

  const sigRef = useRef('');
  const staticLoaded = useRef(false);
  const inflight = useRef<Promise<void> | null>(null);

  const refresh = useCallback((full = false) => {
    const run = (async () => {
      try {
        const needStatic = full || !staticLoaded.current;
        const [stat, obs] = await Promise.all([
          needStatic ? Promise.all([api<{ projects: Project[]; default_rules: any }>('/api/projects'), api<{ taxa: Taxon[]; regions: Region[]; integrations: Integration[] }>('/api/reference')]) : Promise.resolve(null),
          api<Obs[]>('/api/observations'),
        ]);
        if (stat) {
          setProjects(stat[0].projects); setDefaultRules(stat[0].default_rules);
          setTaxa(stat[1].taxa); setRegions(stat[1].regions); setIntegrations(stat[1].integrations);
          staticLoaded.current = true;
        }
        const sig = signature(obs);
        if (sig !== sigRef.current || stat) { sigRef.current = sig; setObservations(obs); setVersion((v) => v + 1); }
        setError(null);
      } catch (e) {
        setError(e instanceof Error ? e.message : 'Failed to load data');
      } finally {
        setLoading(false);
        inflight.current = null;
      }
    })();
    inflight.current = run;
    return run;
  }, []);

  // Background triggers (poll, realtime, tab focus) share one in-flight request; explicit refreshes after a mutation always fetch fresh data.
  const quiet = useCallback(() => inflight.current ?? refresh(), [refresh]);

  const announce = useCallback((item: Omit<FeedItem, 'id' | 'at'>) => {
    setFeed((f) => {
      const key = `${item.kind}:${item.obsId}:${item.text}`;
      if (f.some((x) => `${x.kind}:${x.obsId}:${x.text}` === key && Date.now() - Date.parse(x.at) < 8000)) return f;
      return [{ ...item, id: Math.random().toString(36).slice(2), at: new Date().toISOString() }, ...f].slice(0, 30);
    });
  }, []);

  useEffect(() => {
    if (!user) { setLoading(false); return; }
    setLoading(true);
    refresh();
  }, [user?.id, refresh]);

  // Live updates: Supabase Realtime (Socket.IO equivalent) with a polling fallback.
  useEffect(() => {
    if (!user) return;
    let timer: ReturnType<typeof setTimeout> | null = null;
    const schedule = () => { if (timer) clearTimeout(timer); timer = setTimeout(() => quiet(), 700); };
    const channel = supabase.channel('fieldproof-live')
      .on('postgres_changes', { event: 'INSERT', schema: 'public', table: 'observations' }, (p: any) => {
        announce({ kind: 'new', text: `New observation ${p.new.id} from ${p.new.observer_name}`, obsId: p.new.id });
        schedule();
      })
      .on('postgres_changes', { event: 'UPDATE', schema: 'public', table: 'observations' }, (p: any) => {
        const prev = obsRef.current.find((o) => o.id === p.new.id);
        if (prev && prev.status !== p.new.status) announce({ kind: 'status', text: `${p.new.id} is now ${p.new.status}`, obsId: p.new.id });
        schedule();
      })
      .on('postgres_changes', { event: 'INSERT', schema: 'public', table: 'review_events' }, (p: any) => {
        announce({ kind: 'review', text: `${p.new.reviewer_name}: ${String(p.new.decision).replace('_', ' ')} on ${p.new.observation_id}`, obsId: p.new.observation_id });
        schedule();
      })
      .on('postgres_changes', { event: 'INSERT', schema: 'public', table: 'validation_runs' }, () => schedule());
    // Realtime does the work when connected; polling is only a slow safety net (20s when offline, 90s when live).
    let poll: ReturnType<typeof setInterval> | null = null;
    const arm = (ms: number) => { if (poll) clearInterval(poll); poll = setInterval(() => { if (document.visibilityState === 'visible') quiet(); }, ms); };
    arm(20000);
    channel.subscribe((s) => { const on = s === 'SUBSCRIBED'; setLive(on); arm(on ? 90000 : 20000); });
    const onVisible = () => { if (document.visibilityState === 'visible') quiet(); };
    document.addEventListener('visibilitychange', onVisible);
    return () => { if (timer) clearTimeout(timer); if (poll) clearInterval(poll); document.removeEventListener('visibilitychange', onVisible); supabase.removeChannel(channel); };
  }, [user?.id, quiet, announce]);

  const setProjectId = useCallback((id: string) => { localStorage.setItem('fp.project', id); setProjectIdState(id); }, []);
  const projectsById = useMemo(() => Object.fromEntries(projects.map((p) => [p.id, p])), [projects]);
  const taxaById = useMemo(() => Object.fromEntries(taxa.map((t) => [t.id, t])), [taxa]);
  const effectiveId = projectId === 'all' || projectsById[projectId] ? projectId : 'all';
  const scoped = useMemo(() => (effectiveId === 'all' ? observations : observations.filter((o) => o.project_id === effectiveId)), [observations, effectiveId]);
  const project = effectiveId === 'all' ? null : projectsById[effectiveId] || null;

  const value = useMemo<DataState>(() => ({ loading, error, projects, defaultRules, taxa, taxaById, regions, integrations, observations, scoped, projectId: effectiveId, setProjectId, project, projectsById, refresh, version, announce }), [loading, error, projects, defaultRules, taxa, taxaById, regions, integrations, observations, scoped, effectiveId, setProjectId, project, projectsById, refresh, version, announce]);
  const liveValue = useMemo(() => ({ feed, live }), [feed, live]);

  return (
    <Ctx.Provider value={value}>
      <LiveCtx.Provider value={liveValue}>{children}</LiveCtx.Provider>
    </Ctx.Provider>
  );
}

export function useData() {
  const c = useContext(Ctx);
  if (!c) throw new Error('useData outside DataProvider');
  return c;
}

export const useLive = () => useContext(LiveCtx);

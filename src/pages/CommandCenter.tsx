import { memo, useMemo } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { motion } from 'framer-motion';
import { ArrowUpRight, Radio, Sparkles } from 'lucide-react';
import { useData, useLive } from '../contexts/DataContext';
import { AnimatedNumber, DimState, Empty, Eyebrow, PageHeader, Panel, StatusBadge, Thumb, cx } from '../components/ui';
import GroupFlow from '../components/GroupFlow';
import { DIMS, GROUPS, SEVERITY, STATUS, TONE_COLOR } from '../lib/meta';
import { speciesName } from '../lib/names';
import { rel } from '../lib/format';
import type { Obs, Severity, Status } from '../lib/types';

const KPIS: { key: Status | 'all'; label: string; color: string }[] = [
  { key: 'all', label: 'Records', color: '#e8e5dc' },
  { key: 'pending', label: 'Awaiting review', color: STATUS.pending.color },
  { key: 'unresolved', label: 'Unresolved', color: STATUS.unresolved.color },
  { key: 'disputed', label: 'Disputed', color: STATUS.disputed.color },
  { key: 'verified', label: 'Verified', color: STATUS.verified.color },
  { key: 'rejected', label: 'Rejected', color: STATUS.rejected.color },
];

const DimBars = memo(function DimBars({ obs }: { obs: Obs[] }) {
  const total = Math.max(1, obs.length);
  return (
    <div className="space-y-5">
      {['evidence_completeness', 'location_consistency', 'independent_corroboration'].map((dim) => {
        const meta = DIMS[dim];
        const counts: Record<string, number> = {};
        for (const o of obs) { const s = (o.dimensions as any)?.[dim]?.state || 'unknown'; counts[s] = (counts[s] || 0) + 1; }
        const order = Object.keys(meta.states).filter((s) => counts[s]);
        return (
          <div key={dim}>
            <div className="flex items-baseline justify-between mb-1.5">
              <div className="text-[13.5px] font-medium">{meta.label}</div>
              <div className="text-[11.5px] text-muted hidden sm:block">{meta.blurb}</div>
            </div>
            <div className="flex h-6 rounded-md overflow-hidden gap-[2px] bg-raised">
              {order.map((s, i) => {
                const c = TONE_COLOR[meta.states[s].tone];
                return (
                  <motion.div key={s} initial={{ width: 0 }} animate={{ width: `${(counts[s] / total) * 100}%` }} transition={{ delay: 0.1 + i * 0.08, duration: 0.7 }} className="grid place-items-center overflow-hidden" style={{ background: `${c}2e`, borderTop: `2px solid ${c}` }} title={`${meta.states[s].label}: ${counts[s]}`}>
                    <span className="mono text-[11px] font-semibold" style={{ color: c }}>{counts[s]}</span>
                  </motion.div>
                );
              })}
            </div>
            <div className="flex flex-wrap gap-x-4 gap-y-1 mt-2">
              {order.map((s) => <span key={s} className="flex items-center gap-1.5 text-[11.5px] text-muted"><span className="size-2 rounded-sm" style={{ background: TONE_COLOR[meta.states[s].tone] }} />{meta.states[s].label}</span>)}
            </div>
          </div>
        );
      })}
      <p className="text-[12px] text-faint border-t hairline pt-3">Three evidence dimensions are shown separately. They are never combined into one trust percentage, and none of them is a biological identification confidence.</p>
    </div>
  );
});

export default function CommandCenter() {
  const { scoped, project, taxaById, projects } = useData();
  const { feed, live } = useLive();
  const nav = useNavigate();

  const counts = useMemo(() => {
    const c: Record<string, number> = { all: scoped.length, pending: 0, unresolved: 0, disputed: 0, verified: 0, rejected: 0 };
    for (const o of scoped) c[o.status] = (c[o.status] || 0) + 1;
    return c;
  }, [scoped]);
  const groupCounts = useMemo(() => {
    const c: Record<string, number> = {};
    for (const o of scoped) if (['pending', 'unresolved', 'disputed'].includes(o.status)) c[o.group_key || 'standard'] = (c[o.group_key || 'standard'] || 0) + 1;
    return c;
  }, [scoped]);
  const openTotal = Object.values(groupCounts).reduce((a, b) => a + b, 0);
  const recent = useMemo(() => [...scoped].sort((a, b) => Date.parse(b.uploaded_at) - Date.parse(a.uploaded_at)).slice(0, 6), [scoped]);
  const open = useMemo(() => scoped.filter((o) => ['pending', 'unresolved', 'disputed'].includes(o.status)).sort((a, b) => (b.priority_score || 0) - (a.priority_score || 0)).slice(0, 8), [scoped]);
  const demo = scoped.filter((o) => o.is_demo).length;
  const last7 = scoped.filter((o) => Date.now() - Date.parse(o.uploaded_at) < 7 * 86400000).length;

  return (
    <div>
      <PageHeader eyebrow={project ? `Command center · ${project.slug}` : 'Command center · all projects'} title={project ? project.name : 'Every project at a glance'} sub={project ? project.description : `${projects.length} projects, ${scoped.length} observations from student and community science teams. Choose a project in the sidebar to focus.`}>
        <Link to="/submit" className="inline-flex items-center gap-2 rounded-lg bg-lime text-ink font-semibold px-4 py-2.5 text-[13.5px] hover:brightness-110">New observation<ArrowUpRight className="size-4" /></Link>
      </PageHeader>

      {demo > 0 && (
        <div className="mb-6 rounded-xl border border-amber/30 bg-amber/[0.07] px-4 py-3 text-[13px] text-amber/90 flex gap-3 items-start">
          <Sparkles className="size-4 mt-0.5 shrink-0" />
          <span><b>{demo} of {scoped.length} records are demo data.</b> Photos are cropped stock images, region polygons are simplified, and reference ranges are illustrative. Nothing here is a real biodiversity finding.</span>
        </div>
      )}

      <div className="grid grid-cols-2 md:grid-cols-3 xl:grid-cols-6 gap-3 mb-8">
        {KPIS.map((k, i) => (
          <motion.button key={k.key} initial={{ opacity: 0, y: 12 }} animate={{ opacity: 1, y: 0 }} transition={{ delay: i * 0.05 }} onClick={() => nav(k.key === 'all' ? '/explorer' : k.key === 'pending' || k.key === 'unresolved' || k.key === 'disputed' ? `/explorer?status=${k.key}` : `/explorer?status=${k.key}`)} className="panel p-4 text-left hover:bg-raised/70 transition cursor-pointer group relative overflow-hidden">
            <div className="absolute inset-x-0 top-0 h-[2px]" style={{ background: k.color, opacity: 0.8 }} />
            <Eyebrow>{k.label}</Eyebrow>
            <div className="mono text-[34px] font-semibold leading-none mt-3" style={{ color: k.color }}><AnimatedNumber value={counts[k.key] || 0} /></div>
            <div className="text-[11.5px] text-faint mt-2.5">{k.key === 'all' ? `${last7} new in 7 days` : `${scoped.length ? Math.round(((counts[k.key] || 0) / scoped.length) * 100) : 0}% of records`}</div>
          </motion.button>
        ))}
      </div>

      <div className="grid xl:grid-cols-[1fr_380px] gap-6">
        <div className="space-y-6 min-w-0">
          <Panel className="p-5 sm:p-6">
            <div className="flex items-start justify-between gap-4 mb-5">
              <div>
                <Eyebrow>Review organisation</Eyebrow>
                <h2 className="text-xl font-semibold mt-1">Open records, grouped by what a reviewer must do</h2>
              </div>
              <Link to="/review" className="text-[13px] text-lime hover:underline whitespace-nowrap">Open Review Studio →</Link>
            </div>
            {openTotal ? <GroupFlow counts={groupCounts} total={openTotal} compact onSelect={(g) => nav(g ? `/review?group=${g}` : '/review')} /> : <Empty title="Nothing awaiting review">All records have a human decision.</Empty>}
          </Panel>

          <Panel className="p-5 sm:p-6">
            <Eyebrow>Quality distribution</Eyebrow>
            <h2 className="text-xl font-semibold mt-1 mb-5">Separate evidence dimensions across {scoped.length} records</h2>
            <DimBars obs={scoped} />
          </Panel>

          <Panel className="overflow-hidden">
            <div className="p-5 sm:p-6 pb-3 flex items-end justify-between">
              <div><Eyebrow>Unresolved cases</Eyebrow><h2 className="text-xl font-semibold mt-1">Highest queue priority</h2></div>
              <span className="text-[11.5px] text-faint max-w-[220px] text-right hidden sm:block">Priority orders the queue. It is not a trust or confidence score.</span>
            </div>
            {open.length === 0 ? <Empty title="No open cases" /> : (
              <div className="divide-y hairline">
                {open.map((o) => (
                  <Link key={o.id} to={`/inspect/${o.id}`} className="flex items-center gap-3 sm:gap-4 px-5 sm:px-6 py-3 hover:bg-raised/60 transition group">
                    <Thumb src={o.cover_url} className="size-11 rounded-lg shrink-0" />
                    <div className="min-w-0 flex-1">
                      <div className="flex items-center gap-2 flex-wrap"><span className="mono text-[12px] text-muted">{o.id}</span><span className="font-medium text-[14px] truncate">{speciesName(o, taxaById)}</span></div>
                      <div className="flex items-center gap-2 mt-1 flex-wrap">
                        {o.group_key && <span className="text-[11px] px-1.5 py-0.5 rounded" style={{ color: GROUPS[o.group_key]?.color, background: `${GROUPS[o.group_key]?.color}16` }}>{GROUPS[o.group_key]?.short}</span>}
                        {o.flag_count > 0 && <span className="mono text-[11px]" style={{ color: SEVERITY[(o.max_severity || 'low') as Severity].color }}>{o.flag_count} flag{o.flag_count > 1 ? 's' : ''}</span>}
                        <StatusBadge status={o.status} size="sm" />
                      </div>
                    </div>
                    <div className="w-24 hidden sm:block">
                      <div className="mono text-[11px] text-muted text-right mb-1">{(o.priority_score || 0).toFixed(0)}</div>
                      <div className="h-1.5 rounded-full bg-raised overflow-hidden"><motion.div initial={{ width: 0 }} animate={{ width: `${Math.min(100, o.priority_score || 0)}%` }} transition={{ duration: 0.8 }} className="h-full rounded-full bg-lime/80" /></div>
                    </div>
                    <div className="mono text-[11px] text-faint w-16 text-right hidden md:block">{rel(o.uploaded_at)}</div>
                  </Link>
                ))}
              </div>
            )}
          </Panel>
        </div>

        <div className="space-y-6 min-w-0">
          <Panel className="p-5">
            <div className="flex items-center justify-between mb-4">
              <div><Eyebrow>Live activity</Eyebrow><h2 className="text-lg font-semibold mt-1">Review updates</h2></div>
              <span className={cx('flex items-center gap-1.5 mono text-[10.5px]', live ? 'text-lime' : 'text-amber')}><Radio className="size-3.5" />{live ? 'LIVE' : 'POLL'}</span>
            </div>
            {feed.length === 0 ? (
              <div className="text-[13px] text-muted leading-relaxed border border-dashed border-line-strong rounded-lg p-4">Waiting for activity. Submit an observation or record a review decision and it appears here for everyone on the project.</div>
            ) : (
              <ul className="space-y-2.5">
                {feed.slice(0, 7).map((f) => (
                  <motion.li key={f.id} initial={{ opacity: 0, x: 16, height: 0 }} animate={{ opacity: 1, x: 0, height: 'auto' }} className="text-[13px] flex gap-2.5">
                    <span className="size-1.5 rounded-full bg-lime mt-[7px] shrink-0" />
                    <div className="min-w-0">{f.obsId ? <Link to={`/inspect/${f.obsId}`} className="hover:text-lime">{f.text}</Link> : f.text}<div className="mono text-[10.5px] text-faint">{rel(f.at)}</div></div>
                  </motion.li>
                ))}
              </ul>
            )}
          </Panel>

          <Panel className="p-5">
            <Eyebrow>New observations</Eyebrow>
            <h2 className="text-lg font-semibold mt-1 mb-4">Latest uploads</h2>
            <div className="space-y-3">
              {recent.map((o, i) => (
                <motion.div key={o.id} initial={{ opacity: 0, y: 8 }} animate={{ opacity: 1, y: 0 }} transition={{ delay: i * 0.05 }}>
                  <Link to={`/inspect/${o.id}`} className="flex gap-3 group">
                    <Thumb src={o.cover_url} className="size-14 rounded-lg shrink-0" />
                    <div className="min-w-0 flex-1">
                      <div className="text-[13.5px] font-medium truncate group-hover:text-lime">{speciesName(o, taxaById)}</div>
                      <div className="mono text-[11px] text-muted">{o.id} · {rel(o.uploaded_at)}</div>
                      <div className="flex gap-1.5 mt-1.5 flex-wrap"><DimState dim="independent_corroboration" state={(o.dimensions as any)?.independent_corroboration?.state} size="sm" /></div>
                    </div>
                  </Link>
                </motion.div>
              ))}
              {recent.length === 0 && <Empty title="No observations yet" />}
            </div>
          </Panel>
        </div>
      </div>
    </div>
  );
}

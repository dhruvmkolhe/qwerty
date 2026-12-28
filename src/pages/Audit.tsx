import { useCallback, useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { motion } from 'framer-motion';
import { api } from '../lib/api';
import { useData } from '../contexts/DataContext';
import { Empty, ErrorBox, PageHeader, Panel, Spinner, cx } from '../components/ui';
import { fmtUTC, rel } from '../lib/format';
import type { AuditRow } from '../lib/types';

const FILTERS = [
  { key: '', label: 'Everything' }, { key: 'review', label: 'Review decisions' }, { key: 'validation', label: 'Validation runs' },
  { key: 'rules', label: 'Rule changes' }, { key: 'observation', label: 'Submissions' }, { key: 'user', label: 'Roles' }, { key: 'dataset', label: 'Exports' },
];
const COLOR: Record<string, string> = { review: '#bff23d', validation: '#6db8ea', rules: '#f2b84b', observation: '#52b788', user: '#c4a1ff', dataset: '#8aa0ad' };

export default function Audit() {
  const { projectId, version } = useData();
  const [rows, setRows] = useState<AuditRow[] | null>(null);
  const [err, setErr] = useState<string | null>(null);
  const [filter, setFilter] = useState('');
  const load = useCallback(async () => {
    try {
      const p = new URLSearchParams();
      if (projectId !== 'all') p.set('project_id', projectId);
      if (filter) p.set('action', filter);
      p.set('limit', '300');
      setRows(await api<AuditRow[]>(`/api/audit?${p}`)); setErr(null);
    } catch (e) { setErr(e instanceof Error ? e.message : 'Failed to load audit log'); }
  }, [projectId, filter]);
  useEffect(() => { load(); }, [load, version]);

  return (
    <div>
      <PageHeader eyebrow="Audit history" title="Who did what, and when" sub="An append-only trail of submissions, validation runs, rule changes, review decisions, role changes and exports." />
      <div className="flex gap-2 flex-wrap mb-5">
        {FILTERS.map((f) => <button key={f.key} onClick={() => setFilter(f.key)} className={cx('text-[12.5px] px-3 py-1.5 rounded-full border cursor-pointer transition', filter === f.key ? 'bg-raised border-lime/50 text-fg' : 'border-line-strong text-muted hover:text-fg')}>{f.label}</button>)}
      </div>
      {err && <ErrorBox message={err} onRetry={load} />}
      {!rows && !err && <Spinner />}
      {rows && (
        <Panel className="overflow-hidden">
          {rows.length === 0 && <Empty title="No audit entries match" />}
          <div className="divide-y hairline">
            {rows.map((a, i) => {
              const cat = a.action.split('.')[0];
              const d = a.details || {};
              return (
                <motion.div key={a.id} initial={{ opacity: 0 }} animate={{ opacity: 1 }} transition={{ delay: Math.min(i, 12) * 0.02 }} className="px-4 sm:px-5 py-3.5 grid sm:grid-cols-[170px_1fr_110px] gap-x-4 gap-y-1.5 items-start">
                  <div><span className="mono text-[11.5px] px-2 py-0.5 rounded" style={{ color: COLOR[cat] || '#8aa0ad', background: `${COLOR[cat] || '#8aa0ad'}16` }}>{a.action}</span></div>
                  <div className="min-w-0 text-[13px]">
                    <div><span className="font-medium">{a.actor_name}</span> <span className="eyebrow ml-1">{a.actor_role}</span>{a.entity_type === 'observation' && <> on <Link to={`/inspect/${a.entity_id}`} className="mono text-lime hover:underline">{a.entity_id}</Link></>}</div>
                    {d.explanation && <div className="text-muted mt-1 leading-snug">“{d.explanation}”</div>}
                    {a.action === 'rules.updated' && <div className="mono text-[11px] text-muted mt-1.5 space-y-0.5"><div>v{d.from_version} → v{d.to_version}</div>{(d.changes || []).map((c: any) => <div key={c.path}>{c.path}: {JSON.stringify(c.from)} → {JSON.stringify(c.to)}</div>)}{d.reason && <div className="font-sans text-[12px] mt-1">{d.reason}</div>}</div>}
                    {a.action === 'validation.run' && <div className="mono text-[11px] text-muted mt-1">{d.trigger} · rules v{d.rules_version} · {d.observations} records · {d.flags} flags</div>}
                    {a.action === 'user.role_changed' && <div className="mono text-[11px] text-muted mt-1">{d.name}: {d.from} → {d.to}</div>}
                    {a.action === 'dataset.exported' && <div className="mono text-[11px] text-muted mt-1">{d.format} · {d.scope} · {d.records} records</div>}
                    {d.demo && <span className="text-[10.5px] text-amber">demo seed</span>}
                  </div>
                  <div className="mono text-[11px] text-faint sm:text-right" title={fmtUTC(a.created_at)}>{rel(a.created_at)}</div>
                </motion.div>
              );
            })}
          </div>
        </Panel>
      )}
    </div>
  );
}

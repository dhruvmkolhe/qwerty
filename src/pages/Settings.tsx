import { useEffect, useMemo, useState } from 'react';
import { motion } from 'framer-motion';
import { ArrowRight, Eye, Lock, Save, Server } from 'lucide-react';
import { api } from '../lib/api';
import { useData } from '../contexts/DataContext';
import { useAuth } from '../contexts/AuthContext';
import { Btn, ErrorBox, Eyebrow, PageHeader, Panel, Segmented, Spinner, cx, useToast } from '../components/ui';
import { GROUPS } from '../lib/meta';
import { fmtDay, initials } from '../lib/format';
import type { Profile } from '../lib/types';

type Field = { path: string; label: string; help: string; type: 'number' | 'bool'; unit?: string; min?: number; max?: number; also?: string };
const SECTIONS: { title: string; blurb: string; fields: Field[] }[] = [
  { title: 'Duplicates', blurb: 'When do two records look like the same sighting?', fields: [
    { path: 'duplicate.phash_max_distance', label: 'Image hash distance', help: 'Bits of 64 that may differ and still count as a near-duplicate image.', type: 'number', min: 0, max: 32, unit: 'bits' },
    { path: 'duplicate.distance_m', label: 'Repeat-entry distance', help: 'Same observer, species, time and within this distance counts as a possible repeat entry.', type: 'number', min: 0, unit: 'm' },
    { path: 'duplicate.time_window_hours', label: 'Repeat-entry time window', help: 'Hours between two entries that makes them a possible repeat.', type: 'number', min: 0, unit: 'h' } ] },
  { title: 'Location', blurb: 'What counts as consistent placement?', fields: [
    { path: 'location.check_boundary', label: 'Check project boundary', help: 'Flag points outside the project polygon.', type: 'bool' },
    { path: 'location.check_region', label: 'Check administrative region', help: 'Match points to region polygons and flag out-of-scope regions.', type: 'bool' },
    { path: 'location.max_uncertainty_m', label: 'Maximum location uncertainty', help: 'Larger stated uncertainty is flagged for review.', type: 'number', min: 1, unit: 'm' },
    { path: 'location.require_uncertainty', label: 'Require an uncertainty value', help: 'Flag records that do not state one.', type: 'bool', also: 'evidence.require_uncertainty' } ] },
  { title: 'Timing', blurb: 'Sampling window and upload behaviour.', fields: [
    { path: 'timing.check_sampling_period', label: 'Check sampling period', help: 'Flag observations outside the project dates.', type: 'bool' },
    { path: 'timing.max_upload_delay_days', label: 'Maximum upload delay', help: 'Longer gaps between sighting and upload are flagged.', type: 'number', min: 0, unit: 'days' },
    { path: 'timing.future_tolerance_minutes', label: 'Clock tolerance', help: 'Allowed clock skew before a time counts as in the future.', type: 'number', min: 0, unit: 'min' } ] },
  { title: 'Species and season', blurb: 'Reference-data checks raise review signals, never rejections.', fields: [
    { path: 'species.check_region_reference', label: 'Check species-region reference', help: 'Flag taxa not listed for the matched region.', type: 'bool' },
    { path: 'species.check_season', label: 'Check seasonal expectation', help: 'Flag sightings outside the taxon\'s usual months.', type: 'bool' },
    { path: 'species.season_month_tolerance', label: 'Season tolerance', help: 'Months either side of the expected window that are still fine.', type: 'number', min: 0, max: 3, unit: 'months' } ] },
  { title: 'Evidence', blurb: 'What a complete record must contain.', fields: [
    { path: 'evidence.require_photo', label: 'Require a photograph', help: 'Missing photos become a medium flag instead of info.', type: 'bool' },
    { path: 'evidence.min_image_px', label: 'Minimum image size', help: 'Long side in pixels.', type: 'number', min: 100, unit: 'px' },
    { path: 'evidence.require_notes', label: 'Require observer notes', help: 'Flag records without a short note.', type: 'bool' } ] },
  { title: 'Corroboration', blurb: 'When another observer counts as independent evidence.', fields: [
    { path: 'corroboration.radius_m', label: 'Search radius', help: 'Distance within which another observer\'s record counts.', type: 'number', min: 10, unit: 'm' },
    { path: 'corroboration.window_days', label: 'Time window', help: 'Days either side of the observation.', type: 'number', min: 0, unit: 'days' },
    { path: 'corroboration.min_independent', label: 'Independent records needed', help: 'How many different observers are required.', type: 'number', min: 1 } ] },
  { title: 'Queue priority', blurb: 'Weights that order the review queue. They never produce a trust score.', fields: [
    { path: 'priority.weights.uncertainty', label: 'Uncertainty', help: 'Open dimensions (evidence, location, corroboration).', type: 'number', min: 0 },
    { path: 'priority.weights.severity', label: 'Severity', help: 'Highest flag severity.', type: 'number', min: 0 },
    { path: 'priority.weights.conflicts', label: 'Number of conflicts', help: 'Medium/high flags.', type: 'number', min: 0 },
    { path: 'priority.weights.importance', label: 'Project importance', help: 'Set in project details.', type: 'number', min: 0 },
    { path: 'priority.weights.unusual', label: 'Unusual finding', help: 'Rare, out-of-season or out-of-range.', type: 'number', min: 0 },
    { path: 'priority.weights.age', label: 'Unresolved age', help: 'Days waiting, up to the cap.', type: 'number', min: 0 },
    { path: 'priority.age_cap_days', label: 'Age cap', help: 'Days at which age stops adding priority.', type: 'number', min: 1, unit: 'days' } ] },
];

const get = (o: any, path: string) => path.split('.').reduce((a, k) => a?.[k], o);
const setPath = (o: any, path: string, v: any) => { const c = structuredClone(o); const ks = path.split('.'); let t = c; for (const k of ks.slice(0, -1)) t = t[k]; t[ks[ks.length - 1]] = v; return c; };

function RulesTab() {
  const { projects, project, regions, refresh } = useData();
  const { isAdmin } = useAuth();
  const toast = useToast();
  const [pid, setPid] = useState(project?.id || projects[0]?.id || '');
  const p = projects.find((x) => x.id === pid) || projects[0];
  const [rules, setRules] = useState<any>(p?.rules);
  const [meta, setMeta] = useState({ importance: p?.importance || 3, sampling_start: fmtDay(p?.sampling_start), sampling_end: fmtDay(p?.sampling_end), region_codes: p?.region_codes || [] as string[], description: p?.description || '' });
  const [busy, setBusy] = useState<string | null>(null);
  const [preview, setPreview] = useState<any>(null);
  const [err, setErr] = useState<string | null>(null);
  useEffect(() => { if (project?.id) setPid(project.id); }, [project?.id]);
  useEffect(() => { if (p) { setRules(structuredClone(p.rules)); setMeta({ importance: p.importance, sampling_start: fmtDay(p.sampling_start), sampling_end: fmtDay(p.sampling_end), region_codes: p.region_codes, description: p.description }); setPreview(null); } }, [p?.id, p?.rules_version]);
  const dirty = useMemo(() => p && (JSON.stringify(rules) !== JSON.stringify(p.rules) || meta.importance !== p.importance || meta.sampling_start !== fmtDay(p.sampling_start) || meta.sampling_end !== fmtDay(p.sampling_end) || JSON.stringify(meta.region_codes) !== JSON.stringify(p.region_codes) || meta.description !== p.description), [rules, meta, p]);
  if (!p || !rules) return <Spinner />;

  const body = (extra: object) => ({ id: p.id, rules, importance: meta.importance, description: meta.description, sampling_start: `${meta.sampling_start}T00:00:00Z`, sampling_end: `${meta.sampling_end}T23:59:59Z`, region_codes: meta.region_codes, ...extra });
  const doPreview = async () => { setBusy('preview'); setErr(null); try { setPreview(await api('/api/projects', { method: 'POST', body: body({ preview: true }) })); } catch (e) { setErr(e instanceof Error ? e.message : 'Preview failed'); } finally { setBusy(null); } };
  const save = async (rerun: boolean) => {
    setBusy(rerun ? 'rerun' : 'save'); setErr(null);
    try { const r = await api<any>('/api/projects', { method: 'PUT', body: body({ rerun }) }); toast(r.unchanged ? 'No changes to save.' : rerun ? `Rules v${r.project.rules_version} saved. ${r.rerun?.observations} records re-validated as new runs.` : `Rules v${r.project.rules_version} saved. Existing runs are untouched until you re-run.`); await refresh(true); setPreview(null); } catch (e) { setErr(e instanceof Error ? e.message : 'Save failed'); } finally { setBusy(null); }
  };
  const setField = (f: Field, v: any) => setRules((r: any) => { let n = setPath(r, f.path, v); if (f.also) n = setPath(n, f.also, v); return n; });
  const codes = preview ? [...new Set([...Object.keys(preview.current.codes), ...Object.keys(preview.proposed.codes)])].filter((c) => (preview.current.codes[c] || 0) !== (preview.proposed.codes[c] || 0)) : [];
  const groupKeys = preview ? [...new Set([...Object.keys(preview.current.groups), ...Object.keys(preview.proposed.groups)])] : [];

  return (
    <div className="grid xl:grid-cols-[minmax(0,1fr)_380px] gap-6 items-start">
      <div className="space-y-5 min-w-0">
        <div className="flex items-center gap-3 flex-wrap">
          <select className="field max-w-sm" value={p.id} onChange={(e) => setPid(e.target.value)}>{projects.map((x) => <option key={x.id} value={x.id}>{x.name}</option>)}</select>
          <span className="mono text-[12px] text-lime border border-lime/40 rounded px-2 py-1">rules v{p.rules_version}</span>
          {!isAdmin && <span className="flex items-center gap-1.5 text-[12.5px] text-amber"><Lock className="size-3.5" />Read-only. Only admins can change rules.</span>}
        </div>

        <Panel className="p-5">
          <Eyebrow>Project</Eyebrow>
          <div className="grid sm:grid-cols-3 gap-4 mt-3">
            <div><label className="eyebrow block mb-1.5">Importance (1–5)</label><input type="range" min={1} max={5} value={meta.importance} disabled={!isAdmin} onChange={(e) => setMeta({ ...meta, importance: +e.target.value })} className="w-full" /><div className="mono text-lime text-sm">{meta.importance}</div></div>
            <div><label className="eyebrow block mb-1.5">Sampling start</label><input type="date" className="field" disabled={!isAdmin} value={meta.sampling_start} onChange={(e) => setMeta({ ...meta, sampling_start: e.target.value })} /></div>
            <div><label className="eyebrow block mb-1.5">Sampling end</label><input type="date" className="field" disabled={!isAdmin} value={meta.sampling_end} onChange={(e) => setMeta({ ...meta, sampling_end: e.target.value })} /></div>
          </div>
          <div className="mt-4"><label className="eyebrow block mb-2">Regions in scope</label><div className="flex gap-2 flex-wrap">{regions.map((r) => { const on = meta.region_codes.includes(r.code); return <button key={r.code} type="button" disabled={!isAdmin} onClick={() => setMeta({ ...meta, region_codes: on ? meta.region_codes.filter((c) => c !== r.code) : [...meta.region_codes, r.code] })} className={cx('text-[12.5px] px-3 py-1.5 rounded-full border transition', on ? 'border-lime/60 bg-lime/10 text-lime' : 'border-line-strong text-muted', isAdmin && 'cursor-pointer')}>{r.name}</button>; })}</div></div>
        </Panel>

        {SECTIONS.map((s) => (
          <Panel key={s.title} className="p-5">
            <div className="flex items-baseline justify-between gap-3 flex-wrap"><h3 className="font-semibold">{s.title}</h3><span className="text-[12px] text-muted">{s.blurb}</span></div>
            <div className="mt-4 divide-y hairline">
              {s.fields.map((f) => {
                const v = get(rules, f.path);
                return (
                  <div key={f.path} className="py-3 grid sm:grid-cols-[1fr_180px] gap-3 items-center">
                    <div><div className="text-[13.5px]">{f.label}</div><div className="text-[12px] text-muted leading-snug">{f.help}</div></div>
                    {f.type === 'bool' ? (
                      <button type="button" disabled={!isAdmin} onClick={() => setField(f, !v)} className={cx('relative h-7 w-12 rounded-full transition sm:justify-self-end', v ? 'bg-lime' : 'bg-line-strong', isAdmin && 'cursor-pointer')} aria-pressed={!!v}><span className={cx('absolute top-1 size-5 rounded-full bg-canvas transition-all', v ? 'left-6' : 'left-1')} /></button>
                    ) : (
                      <div className="flex items-center gap-2 sm:justify-self-end"><input type="number" className="field mono w-28 text-right" disabled={!isAdmin} min={f.min} max={f.max} value={v ?? ''} onChange={(e) => setField(f, e.target.value === '' ? 0 : +e.target.value)} />{f.unit && <span className="mono text-[11px] text-faint w-10">{f.unit}</span>}</div>
                    )}
                  </div>
                );
              })}
            </div>
          </Panel>
        ))}
      </div>

      <div className="xl:sticky xl:top-6 space-y-4">
        <Panel className="p-5">
          <Eyebrow>Change control</Eyebrow>
          <h3 className="font-semibold mt-1">Rules are versioned, never overwritten</h3>
          <p className="text-[12.5px] text-muted mt-2 leading-relaxed">Saving creates a new rules version. Re-running creates <b className="text-fg">new</b> validation runs; earlier runs and their flags stay readable beside them.</p>
          {err && <div className="text-coral text-[13px] mt-3 border border-coral/40 rounded-lg px-3 py-2">{err}</div>}
          <div className="flex flex-col gap-2 mt-4">
            <Btn onClick={doPreview} disabled={!isAdmin || !!busy}><Eye className="size-4" />{busy === 'preview' ? 'Simulating…' : 'Preview impact (no changes)'}</Btn>
            <Btn variant="primary" onClick={() => save(true)} disabled={!isAdmin || !dirty || !!busy}><Save className="size-4" />{busy === 'rerun' ? 'Saving and re-running…' : 'Save and re-run validation'}</Btn>
            <Btn variant="quiet" onClick={() => save(false)} disabled={!isAdmin || !dirty || !!busy}>Save without re-running</Btn>
          </div>
          {!dirty && isAdmin && <div className="text-[11.5px] text-faint mt-3">No unsaved changes.</div>}
        </Panel>

        {preview && (
          <motion.div initial={{ opacity: 0, y: 10 }} animate={{ opacity: 1, y: 0 }}>
            <Panel className="p-5">
              <Eyebrow>Impact preview</Eyebrow>
              <div className="mt-2 text-[14px]"><span className="mono text-lime text-xl">{preview.changed_ids.length}</span> of {preview.total} records would get different flags.</div>
              {groupKeys.length > 0 && <div className="mt-4"><div className="eyebrow mb-2">Review groups</div><div className="space-y-1.5">{groupKeys.map((g) => { const a = preview.current.groups[g] || 0, b = preview.proposed.groups[g] || 0; return <div key={g} className="flex items-center gap-2 text-[12.5px]"><span className="size-2 rounded-sm" style={{ background: GROUPS[g]?.color }} /><span className="flex-1">{GROUPS[g]?.short || g}</span><span className="mono text-muted">{a}</span><ArrowRight className="size-3 text-faint" /><span className={cx('mono', a !== b && 'text-lime')}>{b}</span></div>; })}</div></div>}
              {codes.length > 0 && <div className="mt-4"><div className="eyebrow mb-2">Flags that change</div><div className="space-y-1.5">{codes.map((c) => <div key={c} className="flex items-center gap-2 text-[12px]"><span className="mono flex-1 truncate">{c}</span><span className="mono text-muted">{preview.current.codes[c] || 0}</span><ArrowRight className="size-3 text-faint" /><span className="mono text-lime">{preview.proposed.codes[c] || 0}</span></div>)}</div></div>}
              {codes.length === 0 && preview.changed_ids.length === 0 && <div className="text-[12.5px] text-muted mt-3">These settings would not change any flags.</div>}
            </Panel>
          </motion.div>
        )}
      </div>
    </div>
  );
}

function UsersTab() {
  const { isAdmin, profile } = useAuth();
  const toast = useToast();
  const [users, setUsers] = useState<Profile[] | null>(null);
  const [err, setErr] = useState<string | null>(null);
  const load = () => api<Profile[]>('/api/users').then(setUsers).catch((e) => setErr(e.message));
  useEffect(() => { load(); }, []);
  const change = async (id: string, role: string) => { try { await api('/api/users', { method: 'PUT', body: { id, role } }); toast('Role updated and written to the audit log.'); load(); } catch (e) { toast(e instanceof Error ? e.message : 'Failed', 'err'); } };
  if (err) return <ErrorBox message={err} />;
  if (!users) return <Spinner />;
  return (
    <div className="grid lg:grid-cols-[1fr_340px] gap-6 items-start">
      <Panel className="divide-y hairline overflow-hidden">
        {users.map((u) => (
          <div key={u.id} className="flex items-center gap-3 px-4 py-3">
            <div className="size-9 rounded-full bg-raised border border-line-strong grid place-items-center text-[12px] font-semibold shrink-0">{initials(u.display_name)}</div>
            <div className="min-w-0 flex-1"><div className="text-[13.5px] font-medium truncate">{u.display_name}{u.id === profile?.id && <span className="mono text-[10px] text-lime ml-2">YOU</span>}</div><div className="mono text-[11px] text-muted truncate">{u.email || (u.is_demo ? 'demo contributor, no login' : '')}</div></div>
            {isAdmin ? <select className="field w-36 text-[13px]" value={u.role} onChange={(e) => change(u.id, e.target.value)}><option value="contributor">contributor</option><option value="reviewer">reviewer</option><option value="admin">admin</option></select> : <span className="mono text-[11px] uppercase tracking-wider text-muted">{u.role}</span>}
          </div>
        ))}
      </Panel>
      <Panel className="p-5">
        <Eyebrow>Roles</Eyebrow>
        <dl className="mt-3 space-y-3 text-[13px]">
          <div><dt className="font-semibold">Contributor</dt><dd className="text-muted">Submit observations, inspect any record, explore the map and report.</dd></div>
          <div><dt className="font-semibold">Reviewer</dt><dd className="text-muted">Everything above, plus record decisions, request evidence and re-run validation. Cannot decide on their own observations.</dd></div>
          <div><dt className="font-semibold">Admin</dt><dd className="text-muted">Everything above, plus edit project rules, manage roles and adjudicate disputes.</dd></div>
        </dl>
        <p className="text-[12px] text-faint mt-4 leading-relaxed">Roles are enforced on the server for every request using the verified Supabase session, not just hidden in the interface.</p>
      </Panel>
    </div>
  );
}

function SystemTab() {
  const { integrations, observations } = useData();
  const colors = { active: '#bff23d', substituted: '#6db8ea', unavailable: '#f2b84b' } as const;
  const demo = observations.filter((o) => o.is_demo).length;
  return (
    <div className="grid lg:grid-cols-[1fr_360px] gap-6 items-start">
      <Panel className="divide-y hairline overflow-hidden">
        {integrations.map((i) => (
          <div key={i.key} className="p-4 sm:p-5 flex gap-4">
            <span className="mono text-[10.5px] uppercase tracking-wider px-2 py-1 rounded h-fit w-[96px] text-center shrink-0" style={{ color: colors[i.status], background: `${colors[i.status]}15` }}>{i.status}</span>
            <div><div className="text-[14px] font-medium">{i.label}</div><div className="text-[12.5px] text-muted mt-1 leading-relaxed">{i.detail}</div></div>
          </div>
        ))}
      </Panel>
      <div className="space-y-4">
        <Panel className="p-5">
          <div className="flex items-center gap-2"><Server className="size-4 text-lime" /><Eyebrow>Demo data</Eyebrow></div>
          <p className="text-[13px] text-muted mt-3 leading-relaxed">{demo} records are seeded demo data. Photos are cropped Pexels stock images, region polygons are simplified rectangles, and species reference ranges are illustrative. Validation results on them are real engine output, but nothing here is a real biodiversity finding or an authoritative distribution.</p>
        </Panel>
        <Panel className="p-5">
          <Eyebrow>Not built, by design</Eyebrow>
          <ul className="mt-3 space-y-2 text-[13px] text-muted list-disc pl-4"><li>Automatic species identification</li><li>Global distribution prediction</li><li>Machine-learning scoring</li><li>Social features such as likes (never used as trust)</li></ul>
        </Panel>
      </div>
    </div>
  );
}

export default function Settings() {
  const [tab, setTab] = useState<'rules' | 'users' | 'system'>('rules');
  return (
    <div>
      <PageHeader eyebrow="Configuration" title="Rules, roles and system" sub="Each project owns its validation rules. Change them, preview the effect on existing records, then re-run without losing history.">
        <Segmented value={tab} onChange={setTab} options={[{ key: 'rules', label: 'Project rules' }, { key: 'users', label: 'Users & roles' }, { key: 'system', label: 'System & integrations' }]} />
      </PageHeader>
      {tab === 'rules' && <RulesTab />}
      {tab === 'users' && <UsersTab />}
      {tab === 'system' && <SystemTab />}
    </div>
  );
}

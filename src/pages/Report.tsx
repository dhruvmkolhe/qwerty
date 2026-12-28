import { useCallback, useEffect, useState } from 'react';
import { motion } from 'framer-motion';
import { Bar, BarChart, CartesianGrid, Cell, Legend, Pie, PieChart, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts';
import { Download, FileJson, FileSpreadsheet, Globe2, ShieldCheck } from 'lucide-react';
import { api, downloadFile } from '../lib/api';
import { useData } from '../contexts/DataContext';
import { AnimatedNumber, Btn, ErrorBox, Eyebrow, PageHeader, Panel, Spinner, cx, useToast } from '../components/ui';
import { DIMS, SEVERITY, STATUS, STATUS_ORDER, TONE_COLOR } from '../lib/meta';
import { pct } from '../lib/format';
import type { Severity, Status } from '../lib/types';

interface ReportData {
  total: number; status: Record<string, number>; dims: Record<string, Record<string, number>>; check_pass: { label: string; ok: number; total: number }[];
  uncertainty: { bucket: string; count: number }[]; uncertainty_unknown: number; duplicates: { records_flagged: number; rate: number };
  flag_counts: { code: string; title: string; category: string; severity: Severity; count: number }[]; groups: Record<string, number>;
  taxa: { name: string; count: number }[]; by_month: { month: string; count: number }[]; resolved_fraction: number; median_unresolved_age_days: number;
  export_counts: { verified: number; reviewed: number; all: number }; demo_records: number;
}

const tip = { contentStyle: { background: '#12161a', border: '1px solid #36404a', borderRadius: 10, fontSize: 12, color: '#e8e5dc' }, cursor: { fill: 'rgba(255,255,255,0.04)' }, itemStyle: { color: '#e8e5dc' }, labelStyle: { color: '#8d979e' } } as const;
const axis = { stroke: '#5d676e', fontSize: 11, tickLine: false, axisLine: false } as const;

function Tile({ label, value, suffix, color, note, i }: { label: string; value: number; suffix?: string; color: string; note: string; i: number }) {
  return (
    <motion.div initial={{ opacity: 0, y: 12 }} animate={{ opacity: 1, y: 0 }} transition={{ delay: i * 0.05 }} className="panel p-4 relative overflow-hidden">
      <div className="absolute inset-x-0 top-0 h-[2px]" style={{ background: color }} />
      <Eyebrow>{label}</Eyebrow>
      <div className="mono text-[32px] font-semibold leading-none mt-3" style={{ color }}><AnimatedNumber value={value} />{suffix}</div>
      <div className="text-[11.5px] text-faint mt-2.5 leading-snug">{note}</div>
    </motion.div>
  );
}

export default function Report() {
  const { projectId, project, version } = useData();
  const toast = useToast();
  const [r, setR] = useState<ReportData | null>(null);
  const [err, setErr] = useState<string | null>(null);
  const [scope, setScope] = useState<'verified' | 'reviewed' | 'all'>('verified');
  const [busy, setBusy] = useState<string | null>(null);
  const qs = projectId === 'all' ? '' : `project_id=${projectId}`;

  const load = useCallback(async () => { try { setR(await api<ReportData>(`/api/report${qs ? `?${qs}` : ''}`)); setErr(null); } catch (e) { setErr(e instanceof Error ? e.message : 'Failed to load report'); } }, [qs]);
  useEffect(() => { load(); }, [load, version]);

  const doExport = async (format: 'csv' | 'geojson' | 'json') => {
    setBusy(format);
    try {
      await downloadFile(`/api/report?export=${format}&scope=${scope}${qs ? `&${qs}` : ''}`, `fieldproof-${project?.slug || 'all-projects'}-${scope}.${format === 'json' ? 'json' : format === 'geojson' ? 'geojson' : 'csv'}`);
      toast(`Exported ${r?.export_counts[scope] ?? ''} records as ${format.toUpperCase()}.`);
    } catch (e) { toast(e instanceof Error ? e.message : 'Export failed', 'err'); } finally { setBusy(null); }
  };

  if (err) return <ErrorBox message={err} onRetry={load} />;
  if (!r) return <Spinner label="Computing dataset quality" />;

  const statusData = STATUS_ORDER.map((s) => ({ name: STATUS[s].label, value: r.status[s] || 0, color: STATUS[s].color })).filter((x) => x.value > 0);
  const dimRows = (['evidence_completeness', 'location_consistency', 'independent_corroboration'] as const).map((k) => {
    const row: Record<string, string | number> = { dim: DIMS[k].label };
    for (const [s, n] of Object.entries(r.dims[k] || {})) row[DIMS[k].states[s]?.label || s] = n;
    return row;
  });
  const stateColors: Record<string, string> = {};
  for (const k of Object.keys(DIMS)) for (const v of Object.values(DIMS[k].states)) stateColors[v.label] = TONE_COLOR[v.tone];
  const stateKeys = [...new Set(dimRows.flatMap((x) => Object.keys(x).filter((k) => k !== 'dim')))];
  const flagData = r.flag_counts.slice(0, 10).map((f) => ({ ...f, label: f.title.length > 38 ? `${f.title.slice(0, 36)}…` : f.title }));
  const exportOpts: { key: 'verified' | 'reviewed' | 'all'; label: string; help: string }[] = [
    { key: 'verified', label: 'Verified only', help: 'The trustworthy dataset: records a human verified.' },
    { key: 'reviewed', label: 'Reviewed (incl. unresolved, disputed)', help: 'Adds records a human looked at but did not resolve. Status column keeps them distinguishable.' },
    { key: 'all', label: 'Everything', help: 'Every record with its status, including awaiting review and rejected.' },
  ];

  return (
    <div>
      <PageHeader eyebrow={`Dataset quality report${project ? ` \u00b7 ${project.slug}` : ' \u00b7 all projects'}`} title="What this dataset can and cannot support" sub="Completeness, duplicate pressure and positional uncertainty, reported as separate measures. There is no overall trust percentage." />

      <div className="grid grid-cols-2 lg:grid-cols-3 xl:grid-cols-6 gap-3 mb-7">
        <Tile i={0} label="Records" value={r.total} color="#e8e5dc" note={r.demo_records ? `${r.demo_records} are demo records` : 'all real submissions'} />
        <Tile i={1} label="Human-decided" value={Math.round(r.resolved_fraction * 100)} suffix="%" color="#bff23d" note="verified or rejected by a reviewer" />
        <Tile i={2} label="Verified" value={r.status.verified || 0} color="#bff23d" note="in the exportable trustworthy dataset" />
        <Tile i={3} label="Duplicate rate" value={Math.round(r.duplicates.rate * 1000) / 10} suffix="%" color="#c4a1ff" note={`${r.duplicates.records_flagged} records carry a duplicate signal`} />
        <Tile i={4} label="Unresolved age" value={Math.round(r.median_unresolved_age_days)} suffix=" d" color="#f2b84b" note="median days open records have waited" />
        <Tile i={5} label="Disputed" value={r.status.disputed || 0} color="#c4a1ff" note="reviewers disagree; admin needed" />
      </div>

      <div className="grid xl:grid-cols-2 gap-6">
        <Panel className="p-5 sm:p-6">
          <Eyebrow>Review outcome</Eyebrow><h2 className="text-lg font-semibold mt-1 mb-2">Status of every record</h2>
          <div className="h-[260px]">
            <ResponsiveContainer><PieChart><Pie data={statusData} dataKey="value" nameKey="name" innerRadius={62} outerRadius={96} paddingAngle={2} stroke="#0b0e10" strokeWidth={2} isAnimationActive>{statusData.map((s) => <Cell key={s.name} fill={s.color} />)}</Pie><Tooltip {...tip} /><Legend verticalAlign="bottom" iconType="circle" wrapperStyle={{ fontSize: 12, color: '#8d979e' }} /></PieChart></ResponsiveContainer>
          </div>
          <p className="text-[12px] text-faint">Verified, rejected, unresolved, disputed and awaiting records are kept distinct everywhere, including exports.</p>
        </Panel>

        <Panel className="p-5 sm:p-6">
          <Eyebrow>Evidence dimensions</Eyebrow><h2 className="text-lg font-semibold mt-1 mb-2">Completeness, location and corroboration</h2>
          <div className="h-[260px]">
            <ResponsiveContainer><BarChart data={dimRows} layout="vertical" margin={{ left: 10, right: 10 }}><CartesianGrid horizontal={false} stroke="#1e252b" /><XAxis type="number" {...axis} /><YAxis type="category" dataKey="dim" width={140} {...axis} tick={{ fill: '#8d979e', fontSize: 11.5 }} /><Tooltip {...tip} />{stateKeys.map((k) => <Bar key={k} dataKey={k} stackId="a" fill={stateColors[k] || '#8aa0ad'} fillOpacity={0.85} />)}</BarChart></ResponsiveContainer>
          </div>
          <div className="flex flex-wrap gap-x-4 gap-y-1 mt-1">{stateKeys.map((k) => <span key={k} className="flex items-center gap-1.5 text-[11.5px] text-muted"><span className="size-2 rounded-sm" style={{ background: stateColors[k] }} />{k}</span>)}</div>
        </Panel>

        <Panel className="p-5 sm:p-6">
          <Eyebrow>Positional uncertainty</Eyebrow><h2 className="text-lg font-semibold mt-1 mb-2">How precisely records are placed</h2>
          <div className="h-[250px]">
            <ResponsiveContainer><BarChart data={r.uncertainty} margin={{ left: -15, right: 4 }}><CartesianGrid vertical={false} stroke="#1e252b" /><XAxis dataKey="bucket" {...axis} interval={0} tick={{ fill: '#8d979e', fontSize: 10.5 }} /><YAxis {...axis} allowDecimals={false} /><Tooltip {...tip} /><Bar dataKey="count" radius={[5, 5, 0, 0]}>{r.uncertainty.map((b, i) => <Cell key={b.bucket} fill={i >= 5 ? '#f2b84b' : '#52b788'} fillOpacity={0.85} />)}</Bar></BarChart></ResponsiveContainer>
          </div>
          <p className="text-[12px] text-faint">{r.uncertainty_unknown} record{r.uncertainty_unknown === 1 ? '' : 's'} did not state an uncertainty at all. Amber bars exceed 500 m.</p>
        </Panel>

        <Panel className="p-5 sm:p-6">
          <Eyebrow>Validation flags</Eyebrow><h2 className="text-lg font-semibold mt-1 mb-2">Most common review signals</h2>
          <div className="h-[250px]">
            <ResponsiveContainer><BarChart data={flagData} layout="vertical" margin={{ left: 0, right: 14 }}><CartesianGrid horizontal={false} stroke="#1e252b" /><XAxis type="number" {...axis} allowDecimals={false} /><YAxis type="category" dataKey="label" width={185} {...axis} tick={{ fill: '#8d979e', fontSize: 10.5 }} /><Tooltip {...tip} /><Bar dataKey="count" radius={[0, 5, 5, 0]}>{flagData.map((f) => <Cell key={f.code} fill={SEVERITY[f.severity].color} fillOpacity={0.85} />)}</Bar></BarChart></ResponsiveContainer>
          </div>
        </Panel>

        <Panel className="p-5 sm:p-6">
          <Eyebrow>Evidence checks</Eyebrow><h2 className="text-lg font-semibold mt-1 mb-4">How often each requirement is met</h2>
          <div className="space-y-3">
            {r.check_pass.map((c) => { const p = c.total ? c.ok / c.total : 0; return (
              <div key={c.label}><div className="flex justify-between text-[12.5px] mb-1"><span>{c.label}</span><span className="mono text-muted">{c.ok}/{c.total} · {pct(p)}</span></div><div className="h-2 rounded bg-raised overflow-hidden"><motion.div initial={{ width: 0 }} animate={{ width: `${p * 100}%` }} transition={{ duration: 0.8 }} className="h-full rounded" style={{ background: p > 0.9 ? '#52b788' : p > 0.7 ? '#f2b84b' : '#f2735f' }} /></div></div>
            ); })}
          </div>
        </Panel>

        <Panel className="p-5 sm:p-6">
          <Eyebrow>Coverage over time</Eyebrow><h2 className="text-lg font-semibold mt-1 mb-2">Observations by month</h2>
          <div className="h-[250px]">
            <ResponsiveContainer><BarChart data={r.by_month} margin={{ left: -15, right: 4 }}><CartesianGrid vertical={false} stroke="#1e252b" /><XAxis dataKey="month" {...axis} /><YAxis {...axis} allowDecimals={false} /><Tooltip {...tip} /><Bar dataKey="count" fill="#bff23d" fillOpacity={0.8} radius={[5, 5, 0, 0]} /></BarChart></ResponsiveContainer>
          </div>
        </Panel>
      </div>

      <Panel className="p-5 sm:p-6 mt-6">
        <div className="grid lg:grid-cols-[1fr_1.1fr] gap-8">
          <div>
            <div className="flex items-center gap-2"><Download className="size-4 text-lime" /><Eyebrow>Export</Eyebrow></div>
            <h2 className="text-xl font-semibold mt-1 mb-4">Take the dataset with its caveats</h2>
            <div className="space-y-2">
              {exportOpts.map((o) => (
                <label key={o.key} className={cx('flex gap-3 p-3 rounded-lg border cursor-pointer transition', scope === o.key ? 'border-lime/60 bg-lime/[0.05]' : 'border-line hover:bg-raised/50')}>
                  <input type="radio" name="scope" checked={scope === o.key} onChange={() => setScope(o.key)} className="mt-1" />
                  <div className="flex-1"><div className="text-[13.5px] font-medium flex justify-between"><span>{o.label}</span><span className="mono text-lime">{r.export_counts[o.key]}</span></div><div className="text-[12px] text-muted mt-0.5 leading-snug">{o.help}</div></div>
                </label>
              ))}
            </div>
            <div className="flex gap-2 mt-4 flex-wrap">
              <Btn variant="primary" onClick={() => doExport('csv')} disabled={!!busy}><FileSpreadsheet className="size-4" />{busy === 'csv' ? 'Preparing…' : 'CSV'}</Btn>
              <Btn onClick={() => doExport('geojson')} disabled={!!busy}><Globe2 className="size-4" />{busy === 'geojson' ? 'Preparing…' : 'GeoJSON'}</Btn>
              <Btn onClick={() => doExport('json')} disabled={!!busy}><FileJson className="size-4" />{busy === 'json' ? 'Preparing…' : 'JSON + statement'}</Btn>
            </div>
          </div>
          <div className="rounded-xl border border-line-strong bg-raised/40 p-5">
            <div className="flex items-center gap-2 mb-3"><ShieldCheck className="size-4 text-emerald" /><div className="text-[14px] font-semibold">Data statement</div></div>
            <ul className="space-y-2.5 text-[13px] text-fg/85 leading-relaxed">
              <li><b>Verified</b> means a named human reviewer accepted the record and wrote down why. It does not mean the species identification is certain.</li>
              <li>Exports include three separate dimension columns, active flag codes, the review group, the last reviewer's explanation and the validation run id, so every row can be traced.</li>
              <li>There is no combined trust score and no automatic species identification anywhere in this system.</li>
              <li>Rejected and unresolved records are never deleted. They stay available with their evidence and the reason.</li>
              {r.demo_records > 0 && <li className="text-amber">This workspace includes demo records (stock photos, simplified polygons, illustrative reference ranges). They are marked <span className="mono">is_demo_data</span> in exports and must not be used as biodiversity evidence.</li>}
            </ul>
          </div>
        </div>
      </Panel>
    </div>
  );
}

export type { Status };

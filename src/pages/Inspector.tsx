import { useCallback, useEffect, useMemo, useState } from 'react';
import { Link, useNavigate, useParams } from 'react-router-dom';
import { AnimatePresence, motion } from 'framer-motion';
import { ArrowLeft, Check, ChevronRight, CircleHelp, ClipboardCheck, Fingerprint, History, Info, Lightbulb, RefreshCw, ScanSearch, Search, ShieldQuestion, X } from 'lucide-react';
import { api } from '../lib/api';
import { useData } from '../contexts/DataContext';
import { useAuth } from '../contexts/AuthContext';
import { Btn, DimState, Empty, ErrorBox, Eyebrow, HashGrid, Panel, SeverityTag, Spinner, StatusBadge, Thumb, cx, useToast } from '../components/ui';
import { MiniMap } from '../components/MapKit';
import { DECISIONS, DIMS, GROUPS, MONTHS, SEVERITY, TRIGGER_LABEL } from '../lib/meta';
import { coord, fmtM, fmtUTC, kb, rel } from '../lib/format';
import { sciName, speciesName } from '../lib/names';
import { validCoord } from '../lib/format';
import type { Detail, Dim, Flag, RunRow, Severity } from '../lib/types';

// ---------- small helpers ----------
function diffObj(a: any, b: any, prefix = ''): string[] {
  const out: string[] = [];
  const keys = new Set([...Object.keys(a || {}), ...Object.keys(b || {})]);
  for (const k of keys) {
    const x = a?.[k], y = b?.[k];
    const p = prefix ? `${prefix}.${k}` : k;
    if (x && y && typeof x === 'object' && typeof y === 'object' && !Array.isArray(x)) out.push(...diffObj(x, y, p));
    else if (JSON.stringify(x) !== JSON.stringify(y)) out.push(`${p}: ${JSON.stringify(x)} \u2192 ${JSON.stringify(y)}`);
  }
  return out;
}

function Mono({ children, className }: { children: React.ReactNode; className?: string }) { return <span className={cx('mono', className)}>{children}</span>; }

function Row({ k, children }: { k: string; children: React.ReactNode }) {
  return <div className="grid grid-cols-[104px_1fr] gap-3 py-2 border-b border-paper-line/70 last:border-0 text-[13px]"><div className="eyebrow pt-0.5">{k}</div><div className="min-w-0 break-words">{children}</div></div>;
}

// ---------- picker (no id) ----------
function Picker() {
  const { scoped, taxaById } = useData();
  const [q, setQ] = useState('');
  const list = useMemo(() => {
    const s = q.toLowerCase();
    return [...scoped].filter((o) => !s || `${o.id} ${speciesName(o, taxaById)} ${o.observer_name}`.toLowerCase().includes(s)).sort((a, b) => (b.priority_score || 0) - (a.priority_score || 0)).slice(0, 40);
  }, [scoped, q, taxaById]);
  return (
    <div>
      <div className="mb-6"><Eyebrow>Evidence inspector</Eyebrow><h1 className="text-[28px] sm:text-[34px] font-bold tracking-tight mt-1.5">Choose a record to inspect</h1><p className="text-muted mt-2 max-w-xl text-[14.5px]">Inspect the image, metadata, validation flags, supporting records and plain-language explanations for one observation.</p></div>
      <div className="relative max-w-md mb-5"><Search className="size-4 text-faint absolute left-3 top-1/2 -translate-y-1/2" /><input className="field pl-9" placeholder="Search by ID, species or observer" value={q} onChange={(e) => setQ(e.target.value)} /></div>
      <div className="grid sm:grid-cols-2 xl:grid-cols-3 gap-3">
        {list.map((o) => (
          <Link key={o.id} to={`/inspect/${o.id}`} className="panel p-3 flex gap-3 hover:bg-raised/70 transition">
            <Thumb src={o.cover_url} className="size-16 rounded-lg shrink-0" />
            <div className="min-w-0 flex-1">
              <div className="font-medium truncate">{speciesName(o, taxaById)}</div>
              <Mono className="text-[11px] text-muted">{o.id} · priority {(o.priority_score || 0).toFixed(0)}</Mono>
              <div className="mt-1.5 flex gap-1.5 items-center flex-wrap"><StatusBadge status={o.status} size="sm" />{o.flag_count > 0 && <Mono className="text-[11px]" ><span style={{ color: SEVERITY[(o.max_severity || 'low') as Severity].color }}>{o.flag_count} flags</span></Mono>}</div>
            </div>
          </Link>
        ))}
      </div>
    </div>
  );
}

// ---------- dimension card ----------
function DimCard({ dimKey, dim, detail }: { dimKey: string; dim?: Dim; detail: Detail }) {
  const [open, setOpen] = useState(false);
  const meta = DIMS[dimKey];
  const lastEvent = [...detail.reviews].reverse().find((e) => e.decision !== 'comment');
  return (
    <motion.div layout className="panel p-4">
      <button onClick={() => setOpen((o) => !o)} className="w-full text-left cursor-pointer">
        <div className="flex items-start justify-between gap-2">
          <div><div className="text-[13.5px] font-semibold">{meta.label}</div><div className="text-[11.5px] text-muted mt-0.5 leading-snug">{meta.blurb}</div></div>
          <ChevronRight className={cx('size-4 text-faint transition shrink-0 mt-0.5', open && 'rotate-90')} />
        </div>
        <div className="mt-3 flex items-center gap-2"><DimState dim={dimKey} state={dim?.state} /></div>
        <div className="text-[12.5px] text-fg/80 mt-2.5 leading-snug">{dim?.summary || 'Not assessed.'}</div>
      </button>
      <AnimatePresence initial={false}>
        {open && (
          <motion.div initial={{ height: 0, opacity: 0 }} animate={{ height: 'auto', opacity: 1 }} exit={{ height: 0, opacity: 0 }} className="overflow-hidden">
            <div className="pt-3 mt-3 border-t hairline space-y-1.5">
              {dimKey === 'evidence_completeness' && (dim?.checks || []).map((c: any) => (
                <div key={c.key} className="flex items-center gap-2 text-[12.5px]">
                  {c.ok ? <Check className="size-3.5 text-emerald" /> : <X className={cx('size-3.5', c.required ? 'text-coral' : 'text-faint')} />}
                  <span className={c.ok ? 'text-fg/90' : c.required ? 'text-coral' : 'text-muted'}>{c.label}</span>
                  {!c.required && <span className="eyebrow ml-auto">optional</span>}
                </div>
              ))}
              {dimKey === 'location_consistency' && (dim?.items || []).map((c: any) => (
                <div key={c.key} className="flex items-start gap-2 text-[12.5px]">
                  {c.ok === true ? <Check className="size-3.5 text-emerald mt-0.5" /> : c.ok === false ? <X className="size-3.5 text-coral mt-0.5" /> : <CircleHelp className="size-3.5 text-slate mt-0.5" />}
                  <div><span>{c.label}</span><div className="mono text-[11px] text-muted">{c.detail}</div></div>
                </div>
              ))}
              {dimKey === 'independent_corroboration' && ((dim?.sources || []).length ? (dim!.sources as string[]).map((id) => <Link key={id} to={`/inspect/${id}`} className="block mono text-[12px] text-emerald hover:underline">{id}</Link>) : <div className="text-[12.5px] text-muted">No independent records within the project's radius and window.</div>)}
              {dimKey === 'reviewer_verification' && (lastEvent ? <div className="text-[12.5px]"><div className="text-muted">{lastEvent.reviewer_name} · {rel(lastEvent.created_at)}</div><div className="mt-1 text-fg/90 leading-snug">"{lastEvent.explanation}"</div></div> : <div className="text-[12.5px] text-muted">No human decision recorded yet.</div>)}
            </div>
          </motion.div>
        )}
      </AnimatePresence>
    </motion.div>
  );
}

// ---------- flag card ----------
function FlagCard({ f, i }: { f: Flag; i: number }) {
  const c = SEVERITY[f.severity].color;
  return (
    <motion.div initial={{ opacity: 0, y: 12 }} animate={{ opacity: 1, y: 0 }} transition={{ delay: i * 0.05 }} className="panel overflow-hidden flex">
      <div className="w-1 shrink-0" style={{ background: c }} />
      <div className="p-4 flex-1 min-w-0">
        <div className="flex items-center gap-2 flex-wrap"><SeverityTag severity={f.severity} /><Mono className="text-[10.5px] text-faint">{f.code}</Mono>{f.unusual && <span className="text-[10.5px] text-amber border border-amber/40 rounded px-1.5 py-0.5">unusual finding</span>}</div>
        <div className="font-semibold mt-2 leading-snug">{f.title}</div>
        <p className="text-[13.5px] text-fg/85 mt-1.5 leading-relaxed">{f.explanation}</p>
        <div className="mt-3 rounded-lg border border-lime/25 bg-lime/[0.05] p-3 flex gap-2.5">
          <Lightbulb className="size-4 text-lime shrink-0 mt-0.5" />
          <div><div className="eyebrow text-lime/90">What evidence could resolve this</div><div className="text-[13px] mt-1 leading-snug">{f.evidence_needed}</div></div>
        </div>
        {f.related_ids?.length > 0 && <div className="mt-3 flex gap-2 flex-wrap items-center"><span className="eyebrow">Related</span>{f.related_ids.map((id) => <Link key={id} to={`/inspect/${id}`} className="mono text-[11.5px] border border-line-strong rounded px-2 py-0.5 hover:border-lime hover:text-lime">{id}</Link>)}</div>}
      </div>
    </motion.div>
  );
}

// ---------- season strip ----------
function SeasonStrip({ months, observed, tol }: { months: number[]; observed: number | null; tol: number }) {
  const near = (m: number) => { for (let d = -tol; d <= tol; d++) if (months.includes(((m - 1 + d + 12) % 12) + 1)) return true; return false; };
  return (
    <div>
      <div className="grid grid-cols-12 gap-1">
        {MONTHS.map((n, i) => {
          const m = i + 1; const active = months.includes(m); const tolerated = !active && near(m); const isObs = observed === m;
          return (
            <div key={n} className="text-center">
              <div className={cx('h-9 rounded-md border grid place-items-center relative', active ? 'bg-emerald/25 border-emerald/60' : tolerated ? 'bg-emerald/8 border-emerald/25 border-dashed' : 'bg-raised border-line')}>
                {isObs && <span className={cx('size-2.5 rounded-full ring-2 ring-canvas', active || tolerated ? 'bg-lime' : 'bg-coral')} />}
              </div>
              <div className="mono text-[9.5px] text-muted mt-1">{n}</div>
            </div>
          );
        })}
      </div>
      <div className="flex gap-4 mt-3 text-[11.5px] text-muted flex-wrap"><span className="flex items-center gap-1.5"><span className="size-2.5 rounded-sm bg-emerald/40 border border-emerald/60" />expected</span><span className="flex items-center gap-1.5"><span className="size-2.5 rounded-sm border border-dashed border-emerald/40" />tolerance (±{tol})</span><span className="flex items-center gap-1.5"><span className="size-2.5 rounded-full bg-lime" />observed month</span></div>
    </div>
  );
}

// ---------- main ----------
export default function Inspector() {
  const { id } = useParams();
  if (!id) return <Picker />;
  return <InspectorBody key={id} id={id} />;
}

function InspectorBody({ id }: { id: string }) {
  const nav = useNavigate();
  const { taxaById, version, refresh, announce } = useData();
  const { isReviewer } = useAuth();
  const toast = useToast();
  const [d, setD] = useState<Detail | null>(null);
  const [err, setErr] = useState<string | null>(null);
  const [tab, setTab] = useState('why');
  const [imgIdx, setImgIdx] = useState(0);
  const [zoom, setZoom] = useState(false);
  const [rerunning, setRerunning] = useState(false);

  const load = useCallback(async () => {
    try { setD(await api<Detail>(`/api/observations?id=${encodeURIComponent(id)}`)); setErr(null); } catch (e) { setErr(e instanceof Error ? e.message : 'Failed to load'); }
  }, [id]);
  useEffect(() => { load(); }, [load, version]);

  const rerun = async () => {
    setRerunning(true);
    try {
      await api('/api/validate', { method: 'POST', body: { observation_id: id } });
      toast('Validation re-run. A new run was added; earlier runs are preserved.');
      announce({ kind: 'validation', text: `Validation re-run for ${id}`, obsId: id });
      await Promise.all([load(), refresh()]);
      setTab('runs');
    } catch (e) { toast(e instanceof Error ? e.message : 'Re-run failed', 'err'); } finally { setRerunning(false); }
  };

  if (err) return <div className="space-y-4"><Link to="/inspect" className="text-sm text-muted hover:text-fg inline-flex items-center gap-1.5"><ArrowLeft className="size-4" />All records</Link><ErrorBox message={err} onRetry={load} /></div>;
  if (!d) return <Spinner label="Loading evidence" />;

  const o = d.observation;
  const run = d.latest_run;
  const sum = run?.summary || {};
  const dims = run?.dimensions || o.dimensions || {};
  const reviewerDim: Dim = { state: o.status === 'pending' ? 'awaiting' : o.status, summary: o.status === 'pending' ? 'No human reviewer has decided on this record.' : `Latest human decision: ${o.status}.` };
  const photo = d.evidence[imgIdx] || d.evidence[0];
  const flags = [...(run?.flags || [])].sort((a, b) => SEVERITY[b.severity].rank - SEVERITY[a.severity].rank);
  const taxon = d.taxon;
  const tol = d.project.rules?.species?.season_month_tolerance ?? 1;
  const month = Number.isFinite(Date.parse(o.observed_at)) ? new Date(o.observed_at).getUTCMonth() + 1 : null;
  const relatedById = Object.fromEntries(d.related.map((r) => [r.id, r]));
  const evOf = (obsId: string) => d.related_evidence.find((e) => e.observation_id === obsId);
  const dupHits: any[] = sum.supporting?.duplicates || [];
  const repeatHits: any[] = sum.supporting?.repeat_entries || [];
  const corr: any[] = sum.supporting?.corroborating || [];
  const mapRelated = [...dupHits, ...repeatHits].map((h) => ({ id: h.id, color: '#c4a1ff' })).concat(corr.map((h) => ({ id: h.id, color: '#52b788' }))).map((x) => ({ ...x, lat: relatedById[x.id]?.lat, lng: relatedById[x.id]?.lng })).filter((x) => validCoord(x.lat, x.lng));
  const tabs = [
    { key: 'why', label: 'Why flagged', n: flags.filter((f) => f.severity !== 'info').length },
    { key: 'support', label: 'Supporting records', n: dupHits.length + repeatHits.length + corr.length },
    { key: 'place', label: 'Place & season' },
    { key: 'runs', label: 'Validation runs', n: d.runs.length },
    { key: 'decisions', label: 'Decisions & audit', n: d.reviews.length },
  ];

  return (
    <div>
      <div className="flex flex-wrap items-center gap-3 mb-5 text-sm">
        <button onClick={() => nav(-1)} className="text-muted hover:text-fg inline-flex items-center gap-1.5 cursor-pointer"><ArrowLeft className="size-4" />Back</button>
        <span className="text-faint">/</span><Link to="/inspect" className="text-muted hover:text-fg">Evidence Inspector</Link>
      </div>

      <div className="flex flex-wrap items-start justify-between gap-5 mb-7">
        <div className="min-w-0">
          <Mono className="text-[13px] text-lime">{o.id}</Mono>
          <h1 className="text-[30px] sm:text-[38px] leading-[1.05] font-bold tracking-tight mt-1">{speciesName(o, taxaById)}</h1>
          <div className="italic text-muted mt-1">{sciName(o, taxaById) || 'Species not in taxonomy'}</div>
          <div className="flex items-center gap-2 mt-3 flex-wrap">
            <StatusBadge status={o.status} />
            {o.group_key && <span className="text-[12px] px-2.5 py-1 rounded-full border" style={{ color: GROUPS[o.group_key]?.color, borderColor: `${GROUPS[o.group_key]?.color}50` }}>{GROUPS[o.group_key]?.label}</span>}
            <span className="text-[12.5px] text-muted">{d.project.name}</span>
            {o.is_demo && <span className="text-[11px] text-amber border border-amber/40 rounded-full px-2 py-0.5">demo record</span>}
          </div>
        </div>
        <div className="flex gap-2 flex-wrap">
          <Link to={`/review?focus=${o.id}`}><Btn variant="primary"><ClipboardCheck className="size-4" />Review this record</Btn></Link>
          {isReviewer && <Btn onClick={rerun} disabled={rerunning}><RefreshCw className={cx('size-4', rerunning && 'animate-spin')} />Re-run validation</Btn>}
        </div>
      </div>

      <div className="grid lg:grid-cols-[minmax(0,5fr)_minmax(0,7fr)] gap-6 items-start">
        {/* ---------------- evidence (warm paper) ---------------- */}
        <div className="space-y-5 lg:sticky lg:top-6">
          <Panel paper className="p-4 sm:p-5">
            <div className="flex items-center justify-between mb-3"><Eyebrow>Evidence · raw as submitted</Eyebrow><Mono className="text-[10.5px] text-ink-muted">{d.evidence.length} photo{d.evidence.length === 1 ? '' : 's'}</Mono></div>
            {photo ? (
              <>
                <button onClick={() => setZoom(true)} className="block w-full rounded-lg overflow-hidden border border-paper-line bg-paper-2 cursor-zoom-in relative group">
                  <motion.img key={photo.id} initial={{ opacity: 0 }} animate={{ opacity: 1 }} src={photo.url} alt="Observation evidence" className="w-full max-h-[420px] object-cover" />
                  <span className="absolute bottom-2 right-2 mono text-[10px] bg-ink/70 text-paper px-2 py-1 rounded opacity-0 group-hover:opacity-100 transition">click to enlarge</span>
                </button>
                {d.evidence.length > 1 && <div className="flex gap-2 mt-2">{d.evidence.map((e, i) => <button key={e.id} onClick={() => setImgIdx(i)} className={cx('size-14 rounded-md overflow-hidden border-2 cursor-pointer', i === imgIdx ? 'border-ink' : 'border-transparent opacity-70')}><img src={e.url} alt="" className="size-full object-cover" /></button>)}</div>}
                {photo.caption && <div className="text-[11.5px] text-ink-muted mt-2.5 leading-snug">{photo.caption}</div>}
              </>
            ) : <div className="rounded-lg border border-dashed border-paper-line py-14 text-center text-ink-muted text-sm"><ScanSearch className="size-6 mx-auto mb-2 opacity-60" />No photographic evidence was attached.</div>}

            {photo && (
              <div className="mt-4 rounded-lg bg-paper-2/70 border border-paper-line p-3.5">
                <div className="flex items-center gap-2 eyebrow mb-2.5"><Fingerprint className="size-3.5" />Image fingerprint</div>
                <div className="flex gap-4 items-start">
                  <div><HashGrid hash={photo.phash} size={9} /><div className="eyebrow mt-1.5">pHash</div></div>
                  <div className="min-w-0 flex-1 space-y-1.5 text-[11.5px]">
                    <div><span className="eyebrow">pHash </span><Mono className="break-all">{photo.phash || 'n/a'}</Mono></div>
                    <div><span className="eyebrow">dHash </span><Mono className="break-all">{photo.dhash || 'n/a'}</Mono></div>
                    <div><span className="eyebrow">SHA-256 </span><Mono className="break-all">{photo.sha256 ? `${photo.sha256.slice(0, 24)}…` : 'n/a'}</Mono></div>
                    <div><Mono>{photo.width}×{photo.height}px · {kb(photo.bytes)} · {photo.mime}</Mono></div>
                  </div>
                </div>
                <p className="text-[11.5px] text-ink-muted mt-2.5 leading-snug">Similar images produce similar bit patterns. A Hamming distance of {d.project.rules?.duplicate?.phash_max_distance ?? 10} or less of 64 bits raises a duplicate flag for a human to judge.{photo.client_resized ? ' This file was downscaled in the browser before upload; the original size is recorded.' : ''}</p>
              </div>
            )}
          </Panel>

          <Panel paper className="p-4 sm:p-5">
            <Eyebrow className="mb-1">Metadata</Eyebrow>
            <Row k="Coordinates"><Mono>{coord(o.lat, o.lng)}</Mono>{!validCoord(o.lat, o.lng) && <span className="ml-2 text-[11px] text-[#b2402f]">invalid</span>}</Row>
            <Row k="Uncertainty"><Mono>±{fmtM(o.uncertainty_m)}</Mono></Row>
            <Row k="Observed"><Mono>{fmtUTC(o.observed_at)}</Mono></Row>
            <Row k="Uploaded"><Mono>{fmtUTC(o.uploaded_at)}</Mono> <span className="text-ink-muted text-[12px]">({rel(o.uploaded_at)})</span></Row>
            <Row k="Observer">{o.observer_name}</Row>
            <Row k="Region">{sum.region?.name || o.region_code || <span className="text-ink-muted">not matched</span>}</Row>
            <Row k="Taxon">{taxon ? <><span className="italic">{taxon.scientific_name}</span><div className="text-[11.5px] text-ink-muted">{taxon.taxon_group} · {taxon.rarity.replace('_', ' ')} in project reference data</div></> : <span className="text-[#b2402f]">"{o.species_text}" is not in the project taxonomy</span>}</Row>
            <Row k="Notes">{o.notes ? <span className="italic">“{o.notes}”</span> : <span className="text-ink-muted">none</span>}</Row>
            <details className="mt-3 group">
              <summary className="eyebrow cursor-pointer hover:text-ink">Raw submission (preserved, never edited)</summary>
              <pre className="mono text-[10.5px] mt-2 p-3 rounded-lg bg-paper-2 border border-paper-line overflow-x-auto leading-relaxed">{JSON.stringify(o.raw_submission, null, 2)}</pre>
            </details>
          </Panel>
        </div>

        {/* ---------------- analysis (dark) ---------------- */}
        <div className="space-y-5 min-w-0">
          <div>
            <div className="flex items-end justify-between mb-3"><Eyebrow>Four separate dimensions · no combined score</Eyebrow>{run && <Mono className="text-[10.5px] text-faint">run {run.id} · rules v{run.rules_version}</Mono>}</div>
            <div className="grid sm:grid-cols-2 gap-3">
              <DimCard dimKey="evidence_completeness" dim={dims.evidence_completeness} detail={d} />
              <DimCard dimKey="location_consistency" dim={dims.location_consistency} detail={d} />
              <DimCard dimKey="independent_corroboration" dim={dims.independent_corroboration} detail={d} />
              <DimCard dimKey="reviewer_verification" dim={reviewerDim} detail={d} />
            </div>
          </div>

          <div className="flex gap-1 overflow-x-auto border-b hairline">
            {tabs.map((t) => (
              <button key={t.key} onClick={() => setTab(t.key)} className={cx('relative px-3.5 py-2.5 text-[13px] whitespace-nowrap cursor-pointer transition', tab === t.key ? 'text-fg' : 'text-muted hover:text-fg')}>
                {t.label}{t.n !== undefined && <span className="mono text-[10.5px] text-faint ml-1.5">{t.n}</span>}
                {tab === t.key && <motion.span layoutId="insp-tab" className="absolute inset-x-2 -bottom-px h-[2px] bg-lime" />}
              </button>
            ))}
          </div>

          <AnimatePresence mode="wait">
            <motion.div key={tab} initial={{ opacity: 0, y: 8 }} animate={{ opacity: 1, y: 0 }} exit={{ opacity: 0 }} transition={{ duration: 0.18 }}>
              {tab === 'why' && (
                <div className="space-y-5">
                  <div className="grid md:grid-cols-2 gap-3">
                    <Panel className="p-4"><div className="flex items-center gap-2 eyebrow text-emerald mb-3"><Check className="size-3.5" />What is known</div><ul className="space-y-2">{(sum.known || []).map((k: string, i: number) => <li key={i} className="text-[13px] leading-snug flex gap-2"><span className="size-1.5 rounded-full bg-emerald mt-[7px] shrink-0" />{k}</li>)}</ul></Panel>
                    <Panel className="p-4"><div className="flex items-center gap-2 eyebrow text-amber mb-3"><ShieldQuestion className="size-3.5" />What is uncertain</div><ul className="space-y-2">{(sum.uncertain || []).length ? (sum.uncertain as string[]).map((k, i) => <li key={i} className="text-[13px] leading-snug flex gap-2"><span className="size-1.5 rounded-full bg-amber mt-[7px] shrink-0" />{k}</li>) : <li className="text-[13px] text-muted">Nothing flagged as uncertain by the current rules.</li>}</ul></Panel>
                  </div>
                  {flags.length === 0 ? <Panel className="p-5 text-[13.5px] text-muted flex gap-3"><Info className="size-4 mt-0.5 shrink-0" />No flags were raised under rules v{run?.rules_version}. That means these checks found nothing, not that the identification is confirmed.</Panel> : <div className="space-y-3">{flags.map((f, i) => <FlagCard key={f.id} f={f} i={i} />)}</div>}
                  <p className="text-[12px] text-faint">Flags are review signals produced by project rules. None of them rejects a record automatically; a human decides.</p>
                </div>
              )}

              {tab === 'support' && (
                <div className="space-y-5">
                  <div>
                    <div className="eyebrow mb-3">Duplicate signals ({dupHits.length + repeatHits.length})</div>
                    {dupHits.length + repeatHits.length === 0 && <Panel className="p-4 text-[13px] text-muted">No near-duplicate image or repeat-entry signals under the current thresholds (hash distance ≤ {d.project.rules?.duplicate?.phash_max_distance}, {d.project.rules?.duplicate?.distance_m} m, {d.project.rules?.duplicate?.time_window_hours} h).</Panel>}
                    <div className="space-y-3">
                      {[...dupHits, ...repeatHits].map((h) => {
                        const other = evOf(h.id); const mine = d.evidence[0]; const rel2 = relatedById[h.id];
                        return (
                          <Panel key={h.id} className="p-4">
                            <div className="flex items-center justify-between gap-3 flex-wrap mb-3"><Link to={`/inspect/${h.id}`} className="mono text-[13px] text-lime hover:underline">{h.id}</Link><div className="flex gap-2 items-center"><span className="text-[11px] px-2 py-0.5 rounded-full border border-violet/40 text-violet">{h.relation.replace(/_/g, ' ')}</span>{rel2 && <StatusBadge status={rel2.status} size="sm" />}</div></div>
                            <div className="grid grid-cols-2 gap-3">
                              {[{ label: 'This record', ev: mine, cmp: other?.phash }, { label: h.id, ev: other, cmp: mine?.phash }].map((s, i) => (
                                <div key={i}>
                                  <div className="rounded-lg overflow-hidden border border-line-strong aspect-[4/3] bg-raised">{s.ev ? <img src={s.ev.url} alt="" className="size-full object-cover" /> : <div className="size-full grid place-items-center text-faint text-xs">no image</div>}</div>
                                  <div className="mt-2 flex items-center gap-2"><HashGrid hash={s.ev?.phash} compare={i === 1 ? s.cmp : undefined} size={6} /><span className="mono text-[10px] text-muted truncate">{s.label}</span></div>
                                </div>
                              ))}
                            </div>
                            <div className="grid grid-cols-2 sm:grid-cols-4 gap-2 mt-4">
                              {[['Hash distance', h.phash_distance === null || h.phash_distance === undefined ? 'n/a' : `${h.phash_distance} / 64`], ['Identical file', h.exact ? 'yes' : 'no'], ['Time apart', h.dt_h === null ? 'n/a' : h.dt_h < 48 ? `${h.dt_h} h` : `${(h.dt_h / 24).toFixed(1)} d`], ['Distance', h.dist_m === null ? 'n/a' : fmtM(h.dist_m)], ['Same observer', h.same_observer ? 'yes' : 'no'], ['Same species', h.same_taxon ? 'yes' : 'no']].map(([k, v]) => <div key={k} className="rounded-lg bg-raised px-3 py-2"><div className="eyebrow">{k}</div><div className="mono text-[13px] mt-0.5">{v}</div></div>)}
                            </div>
                            <div className="text-[11.5px] text-faint mt-3">Red cells in the right-hand hash mark bits that differ from this record.</div>
                          </Panel>
                        );
                      })}
                    </div>
                  </div>
                  <div>
                    <div className="eyebrow mb-3">Independent corroboration ({corr.length})</div>
                    {corr.length === 0 ? <Panel className="p-4 text-[13px] text-muted">{dims.independent_corroboration?.summary}</Panel> : (
                      <div className="grid sm:grid-cols-2 gap-3">
                        {corr.map((c) => { const r = relatedById[c.id]; return (
                          <Link key={c.id} to={`/inspect/${c.id}`} className="panel p-3 flex gap-3 hover:bg-raised/70">
                            <Thumb src={r?.cover_url} className="size-16 rounded-lg shrink-0" />
                            <div className="min-w-0"><Mono className="text-[12px] text-emerald">{c.id}</Mono><div className="text-[12.5px] mt-0.5">{c.observer_name}</div><div className="mono text-[11px] text-muted mt-1">{fmtM(c.dist_m)} · {c.dt_h < 48 ? `${c.dt_h} h` : `${(c.dt_h / 24).toFixed(1)} d`} apart</div>{r && <div className="mt-1.5"><StatusBadge status={r.status} size="sm" /></div>}</div>
                          </Link>); })}
                      </div>
                    )}
                    <p className="text-[12px] text-faint mt-3">Corroboration requires a different observer, the same taxon, nearby in space and time, with a different photograph. Likes, views and uploads never count as corroboration.</p>
                  </div>
                </div>
              )}

              {tab === 'place' && (
                <div className="space-y-5">
                  <div>
                    <MiniMap point={validCoord(o.lat, o.lng) ? { lat: o.lat, lng: o.lng } : null} uncertainty_m={o.uncertainty_m} boundary={d.project.boundary} related={mapRelated} height={300} />
                    <div className="flex gap-4 mt-2.5 text-[11.5px] text-muted flex-wrap"><span className="flex items-center gap-1.5"><span className="size-2.5 rounded-full bg-lime" />this record</span><span className="flex items-center gap-1.5"><span className="size-2.5 rounded-full bg-violet" />duplicate signals</span><span className="flex items-center gap-1.5"><span className="size-2.5 rounded-full bg-emerald" />corroborating</span><span className="flex items-center gap-1.5"><span className="size-2.5 border border-dashed border-amber" />uncertainty radius</span><span className="flex items-center gap-1.5"><span className="w-4 border-t border-dashed border-emerald" />project boundary</span></div>
                    {!validCoord(o.lat, o.lng) && <div className="text-coral text-[13px] mt-3">These coordinates are invalid, so the record cannot be drawn.</div>}
                  </div>
                  {taxon && <Panel className="p-4"><div className="eyebrow mb-3">Seasonal expectation for {taxon.common_name}</div><SeasonStrip months={taxon.active_months} observed={month} tol={tol} /><p className="text-[12px] text-faint mt-3">{taxon.reference_source}. {taxon.notes}</p></Panel>}
                  {o.priority_breakdown?.contributions && (
                    <Panel className="p-4">
                      <div className="flex items-baseline justify-between"><div className="eyebrow">Queue priority breakdown</div><Mono className="text-lg font-semibold">{(o.priority_score || 0).toFixed(0)}<span className="text-faint text-xs"> pts</span></Mono></div>
                      <div className="space-y-2.5 mt-3">
                        {Object.entries(o.priority_breakdown.contributions as Record<string, number>).map(([k, v]) => (
                          <div key={k} className="grid grid-cols-[110px_1fr_44px] items-center gap-3 text-[12.5px]"><span className="capitalize text-muted">{k}</span><div className="h-2 rounded bg-raised overflow-hidden"><motion.div initial={{ width: 0 }} animate={{ width: `${Math.min(100, (v / Math.max(1, o.priority_breakdown.weights[k] * 100 / Object.values(o.priority_breakdown.weights as Record<string, number>).reduce((a, b) => a + b, 0))) * 100)}%` }} className="h-full bg-lime/80 rounded" /></div><Mono className="text-right text-[11.5px]">{v.toFixed(1)}</Mono></div>
                        ))}
                      </div>
                      <p className="text-[11.5px] text-faint mt-3">{o.priority_breakdown.note}</p>
                    </Panel>
                  )}
                </div>
              )}

              {tab === 'runs' && (
                <div>
                  <p className="text-[13px] text-muted mb-4 max-w-xl">Every validation is stored as its own run with a snapshot of the rules it used. Re-running with new rules adds a run; it never rewrites history.</p>
                  <div className="relative pl-6 space-y-4 before:absolute before:left-[7px] before:top-2 before:bottom-2 before:w-px before:bg-line-strong">
                    {d.runs.map((r: RunRow, i: number) => {
                      const prev = d.runs[i + 1];
                      const codes = new Set(r.flags.filter((f) => f.severity !== 'info').map((f) => f.code));
                      const pcodes = new Set((prev?.flags || []).filter((f) => f.severity !== 'info').map((f) => f.code));
                      const added = [...codes].filter((c) => !pcodes.has(c));
                      const removed = [...pcodes].filter((c) => !codes.has(c));
                      const ruleDiff = prev ? diffObj(prev.rules_snapshot, r.rules_snapshot) : [];
                      return (
                        <motion.div key={r.id} initial={{ opacity: 0, x: -10 }} animate={{ opacity: 1, x: 0 }} transition={{ delay: i * 0.08 }} className="relative">
                          <span className={cx('absolute -left-[22px] top-4 size-3.5 rounded-full border-2 border-canvas', i === 0 ? 'bg-lime' : 'bg-line-strong')} />
                          <Panel className="p-4">
                            <div className="flex items-center gap-2 flex-wrap"><span className="font-semibold text-[14px]">{TRIGGER_LABEL[r.trigger] || r.trigger}</span>{i === 0 && <span className="mono text-[10px] text-lime border border-lime/40 rounded px-1.5 py-0.5">CURRENT</span>}<Mono className="text-[11px] text-muted ml-auto">{fmtUTC(r.created_at)}</Mono></div>
                            <div className="mono text-[11.5px] text-muted mt-1.5">{r.id} · rules v{r.rules_version} · by {r.triggered_by} · {r.flag_count} flag{r.flag_count === 1 ? '' : 's'}</div>
                            {prev ? (
                              <div className="mt-3 space-y-1.5 text-[12.5px]">
                                {added.length === 0 && removed.length === 0 && <div className="text-muted">Same flags as the previous run.</div>}
                                {added.map((c) => <div key={c} className="text-amber">+ new flag <Mono>{c}</Mono></div>)}
                                {removed.map((c) => <div key={c} className="text-emerald">− cleared <Mono>{c}</Mono></div>)}
                                {ruleDiff.length > 0 && <div className="pt-1.5 mt-1.5 border-t hairline"><div className="eyebrow mb-1">Rule changes since previous run</div>{ruleDiff.map((x) => <div key={x} className="mono text-[11px] text-muted">{x}</div>)}</div>}
                              </div>
                            ) : <div className="mt-3 text-[12.5px] text-muted">First validation of this record.</div>}
                          </Panel>
                        </motion.div>
                      );
                    })}
                  </div>
                </div>
              )}

              {tab === 'decisions' && (
                <div className="space-y-6">
                  <div>
                    <div className="eyebrow mb-3">Human decisions</div>
                    {d.reviews.length === 0 ? <Panel className="p-4 text-[13px] text-muted">No reviewer has decided on this record yet.</Panel> : (
                      <div className="space-y-3">
                        {[...d.reviews].reverse().map((e) => {
                          const dm = DECISIONS.find((x) => x.key === e.decision);
                          return (
                            <Panel key={e.id} className="p-4">
                              <div className="flex items-center gap-2 flex-wrap"><span className="text-[12px] font-semibold px-2 py-0.5 rounded" style={{ color: dm?.color, background: `${dm?.color}18` }}>{dm?.label || e.decision}</span><span className="text-[13px]">{e.reviewer_name}</span><span className="eyebrow">{e.reviewer_role}</span><Mono className="text-[11px] text-muted ml-auto">{fmtUTC(e.created_at)}</Mono></div>
                              <p className="text-[13.5px] mt-2.5 leading-relaxed">{e.explanation}</p>
                              {e.flag_codes?.length > 0 && <div className="flex gap-1.5 flex-wrap mt-3"><span className="eyebrow mr-1">Flags at the time</span>{e.flag_codes.map((c) => <Mono key={c} className="text-[10.5px] border border-line-strong rounded px-1.5 py-0.5 text-muted">{c}</Mono>)}</div>}
                            </Panel>
                          );
                        })}
                      </div>
                    )}
                  </div>
                  <div>
                    <div className="flex items-center gap-2 eyebrow mb-3"><History className="size-3.5" />Audit history</div>
                    <Panel className="divide-y hairline">
                      {d.audit.length === 0 && <div className="p-4 text-[13px] text-muted">No audit entries.</div>}
                      {d.audit.map((a) => <div key={a.id} className="px-4 py-2.5 flex items-center gap-3 text-[12.5px]"><Mono className="text-lime text-[11.5px]">{a.action}</Mono><span className="text-muted">{a.actor_name}</span><Mono className="ml-auto text-[10.5px] text-faint">{fmtUTC(a.created_at)}</Mono></div>)}
                    </Panel>
                  </div>
                </div>
              )}
            </motion.div>
          </AnimatePresence>
        </div>
      </div>

      <AnimatePresence>
        {zoom && photo && (
          <motion.div initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }} className="fixed inset-0 z-[90] bg-black/90 grid place-items-center p-6 cursor-zoom-out" onClick={() => setZoom(false)}>
            <motion.img initial={{ scale: 0.92 }} animate={{ scale: 1 }} src={photo.url} alt="Evidence enlarged" className="max-h-full max-w-full rounded-lg" />
            <button className="absolute top-5 right-5 text-white/80 cursor-pointer"><X className="size-6" /></button>
          </motion.div>
        )}
      </AnimatePresence>
    </div>
  );
}

import { useCallback, useEffect, useMemo, useState } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import { AnimatePresence, motion } from 'framer-motion';
import { ArrowRight, CheckCheck, ChevronDown, ExternalLink, Gavel, Lightbulb, Lock, Send } from 'lucide-react';
import { api } from '../lib/api';
import { useData } from '../contexts/DataContext';
import { useAuth } from '../contexts/AuthContext';
import { Btn, DimState, Empty, ErrorBox, Eyebrow, Panel, SeverityTag, Spinner, StatusBadge, Thumb, cx, useToast } from '../components/ui';
import GroupFlow from '../components/GroupFlow';
import { DECISIONS, GROUPS, SEVERITY } from '../lib/meta';
import { coord, fmtM, fmtUTC, rel } from '../lib/format';
import { sciName, speciesName } from '../lib/names';
import type { Detail, QueueItem, ReviewEvent, Severity } from '../lib/types';

const TEMPLATES: Record<string, string[]> = {
  verified: ['Photo shows the diagnostic features expected for the selected species, and location and date are consistent with the site.', 'Flags were examined and are acceptable: the evidence supports the record despite them.'],
  rejected: ['Photo does not show the claimed species or does not match the stated location.', 'Duplicate of an earlier record; keeping the first submission as canonical.', 'Cannot be placed: coordinates are unusable and the observer has not supplied a correction.'],
  request_evidence: ['Asked the observer for the original photo file (with EXIF) and a map pin at the exact spot.', 'Needs a second observer or a close-up of the diagnostic feature before this can be accepted.'],
  unresolved: ['I looked at the evidence but cannot decide yet; it needs an expert on this group.'],
  disputed: ['I disagree with the earlier decision for the reasons below and want an admin to adjudicate.'],
  comment: ['Note for the next reviewer:'],
};

export default function ReviewStudio() {
  const { projectId, taxaById, version, refresh, announce } = useData();
  const { profile, isReviewer } = useAuth();
  const toast = useToast();
  const [params, setParams] = useSearchParams();
  const [queue, setQueue] = useState<QueueItem[] | null>(null);
  const [err, setErr] = useState<string | null>(null);
  const [history, setHistory] = useState<ReviewEvent[] | null>(null);
  const [view, setView] = useState<'queue' | 'history'>('queue');
  const [group, setGroup] = useState<string | null>(params.get('group'));
  const [selected, setSelected] = useState<string | null>(params.get('focus'));
  const [detail, setDetail] = useState<Detail | null>(null);
  const [decision, setDecision] = useState('verified');
  const [text, setText] = useState('');
  const [busy, setBusy] = useState(false);
  const [formErr, setFormErr] = useState<string | null>(null);
  const [bulk, setBulk] = useState<Set<string>>(new Set());
  const [bulkText, setBulkText] = useState('');
  const [openFlag, setOpenFlag] = useState<string | null>(null);
  const [limit, setLimit] = useState(60);

  const q = projectId === 'all' ? '' : `project_id=${projectId}`;
  const loadQueue = useCallback(async () => {
    try {
      const [r, h] = await Promise.all([api<{ queue: QueueItem[] }>(`/api/review${q ? `?${q}` : ''}`), api<ReviewEvent[]>(`/api/review?history=1&limit=80${q ? `&${q}` : ''}`)]);
      setQueue(r.queue); setHistory(h); setErr(null);
    } catch (e) { setErr(e instanceof Error ? e.message : 'Failed to load queue'); }
  }, [q]);
  useEffect(() => { loadQueue(); }, [loadQueue, version]);

  const counts = useMemo(() => { const c: Record<string, number> = {}; for (const i of queue || []) c[i.group_key || 'standard'] = (c[i.group_key || 'standard'] || 0) + 1; return c; }, [queue]);
  const list = useMemo(() => (queue || []).filter((i) => !group || i.group_key === group), [queue, group]);

  useEffect(() => { if (!selected && list.length) setSelected(list[0].id); }, [list, selected]);
  const loadDetail = useCallback(async (id: string) => { try { setDetail(await api<Detail>(`/api/observations?id=${id}`)); } catch (e) { toast(e instanceof Error ? e.message : 'Could not load record', 'err'); } }, [toast]);
  useEffect(() => { setDetail(null); if (selected) loadDetail(selected); }, [selected, loadDetail, version]);

  const selectGroup = (g: string | null) => { setLimit(60); setGroup(g); setBulk(new Set()); const p = new URLSearchParams(params); if (g) p.set('group', g); else p.delete('group'); setParams(p, { replace: true }); };
  const own = detail?.observation.observer_id && detail.observation.observer_id === profile?.id;
  const run = detail?.latest_run;
  const flags = [...(run?.flags || [])].sort((a, b) => SEVERITY[b.severity].rank - SEVERITY[a.severity].rank);

  const submit = async () => {
    if (!selected) return;
    setFormErr(null);
    if (text.trim().length < 12) return setFormErr('Write at least a sentence explaining the decision (12+ characters). Explanations are part of the dataset history.');
    setBusy(true);
    try {
      const r = await api<{ results: { id: string; status: string; auto_disputed: boolean }[] }>('/api/review', { method: 'POST', body: { observation_id: selected, decision, explanation: text.trim() } });
      const res = r.results[0];
      toast(res.auto_disputed ? `Recorded. Your decision conflicts with another reviewer's, so ${selected} is now disputed.` : `Decision recorded: ${selected} is ${res.status}.`);
      announce({ kind: 'review', text: `${profile?.display_name}: ${decision.replace('_', ' ')} on ${selected}`, obsId: selected });
      setText('');
      const idx = list.findIndex((i) => i.id === selected);
      const next = list.slice(idx + 1).find((i) => i.id !== selected) || list.find((i) => i.id !== selected);
      await Promise.all([refresh(), loadQueue()]);
      if (next && ['verified', 'rejected'].includes(res.status)) setSelected(next.id); else await loadDetail(selected);
    } catch (e) { setFormErr(e instanceof Error ? e.message : 'Could not record decision'); } finally { setBusy(false); }
  };

  const submitBulk = async () => {
    setFormErr(null);
    if (bulk.size === 0) return;
    if (bulkText.trim().length < 12) return setFormErr('Add a shared explanation (12+ characters) for the batch.');
    setBusy(true);
    try {
      await api('/api/review', { method: 'POST', body: { observation_ids: [...bulk], decision: 'verified', explanation: bulkText.trim() } });
      toast(`${bulk.size} records verified. Each has its own decision record.`);
      announce({ kind: 'review', text: `${profile?.display_name} batch-verified ${bulk.size} fast-track records` });
      setBulk(new Set()); setBulkText('');
      await Promise.all([refresh(), loadQueue()]);
    } catch (e) { setFormErr(e instanceof Error ? e.message : 'Batch failed'); } finally { setBusy(false); }
  };

  return (
    <div>
      <div className="mb-6"><Eyebrow>Review studio</Eyebrow><h1 className="text-[28px] sm:text-[34px] font-bold tracking-tight mt-1.5">Decide with the evidence in view</h1><p className="text-muted mt-2 max-w-2xl text-[14.5px]">The queue is ordered by uncertainty, severity, conflicts, project importance, unusual findings and age. Every decision needs a written explanation and stays in the record history.</p></div>

      <div className="flex gap-2 mb-5">
        {(['queue', 'history'] as const).map((v) => <button key={v} onClick={() => setView(v)} className={cx('px-4 py-2 rounded-lg text-[13px] border cursor-pointer transition', view === v ? 'bg-raised border-line-strong' : 'border-transparent text-muted hover:text-fg')}>{v === 'queue' ? `Queue · ${queue?.length ?? '…'}` : `Decision history · ${history?.length ?? '…'}`}</button>)}
      </div>

      {err && <ErrorBox message={err} onRetry={loadQueue} />}
      {!queue && !err && <Spinner label="Building the review queue" />}

      {queue && view === 'history' && (
        <Panel className="divide-y hairline">
          {(history || []).length === 0 && <Empty title="No decisions yet" />}
          {(history || []).map((e) => { const dm = DECISIONS.find((x) => x.key === e.decision); return (
            <div key={e.id} className="p-4 sm:p-5 flex gap-4">
              <div className="w-24 shrink-0"><span className="text-[11.5px] font-semibold px-2 py-0.5 rounded" style={{ color: dm?.color, background: `${dm?.color}18` }}>{dm?.label || e.decision}</span></div>
              <div className="min-w-0 flex-1"><div className="text-[13px]"><Link className="mono text-lime hover:underline" to={`/inspect/${e.observation_id}`}>{e.observation_id}</Link><span className="text-muted"> · {e.reviewer_name} <span className="eyebrow ml-1">{e.reviewer_role}</span></span></div><p className="text-[13.5px] mt-1.5 leading-relaxed text-fg/90">{e.explanation}</p></div>
              <div className="mono text-[11px] text-faint whitespace-nowrap hidden sm:block">{rel(e.created_at)}</div>
            </div>); })}
        </Panel>
      )}

      {queue && view === 'queue' && (
        <>
          {queue.length === 0 ? <Panel className="p-6"><Empty title="The queue is clear">Every record in this scope has a human decision.</Empty></Panel> : (
            <Panel className="p-5 sm:p-6 mb-6"><GroupFlow counts={counts} total={queue.length} selected={group} onSelect={selectGroup} compact /></Panel>
          )}

          {queue.length > 0 && (
            <div className="grid xl:grid-cols-[380px_minmax(0,1fr)] gap-6 items-start">
              {/* queue list */}
              <Panel className="overflow-hidden">
                <div className="px-4 py-3 border-b hairline flex items-center justify-between gap-2">
                  <div className="text-[13px] font-medium">{group ? GROUPS[group].label : 'All open records'} <span className="mono text-muted">· {list.length}</span></div>
                  {group === 'fast_track' && isReviewer && <button onClick={() => setBulk(bulk.size === list.length ? new Set() : new Set(list.map((i) => i.id)))} className="text-[12px] text-lime cursor-pointer">{bulk.size === list.length ? 'Clear' : 'Select all'}</button>}
                </div>
                <div className="max-h-[640px] overflow-y-auto divide-y hairline">
                  {list.slice(0, limit).map((i) => (
                    <div key={i.id} onClick={() => setSelected(i.id)} className={cx('flex gap-3 p-3 cursor-pointer transition relative', selected === i.id ? 'bg-raised' : 'hover:bg-raised/50')}>
                      {selected === i.id && <motion.span layoutId="q-sel" className="absolute left-0 inset-y-0 w-[3px] bg-lime" />}
                      {group === 'fast_track' && isReviewer && <input type="checkbox" checked={bulk.has(i.id)} onClick={(e) => e.stopPropagation()} onChange={() => setBulk((b) => { const n = new Set(b); if (n.has(i.id)) n.delete(i.id); else n.add(i.id); return n; })} className="mt-1" />}
                      <Thumb src={i.cover_url} className="size-12 rounded-lg shrink-0" />
                      <div className="min-w-0 flex-1">
                        <div className="flex justify-between gap-2"><span className="text-[13.5px] font-medium truncate">{speciesName(i, taxaById)}</span><span className="mono text-[12px] text-lime">{(i.priority_score || 0).toFixed(0)}</span></div>
                        <div className="mono text-[10.5px] text-muted">{i.id} · {rel(i.uploaded_at)}</div>
                        <div className="flex gap-1.5 mt-1.5 flex-wrap items-center">
                          {i.status !== 'pending' && <StatusBadge status={i.status} size="sm" />}
                          {i.flags.filter((f) => f.severity !== 'info').slice(0, 2).map((f) => <span key={f.id} className="text-[10.5px] px-1.5 py-0.5 rounded truncate max-w-[150px]" style={{ color: SEVERITY[f.severity].color, background: `${SEVERITY[f.severity].color}14` }}>{f.title}</span>)}
                          {i.flags.filter((f) => f.severity !== 'info').length > 2 && <span className="mono text-[10.5px] text-faint">+{i.flags.filter((f) => f.severity !== 'info').length - 2}</span>}
                          {i.flags.filter((f) => f.severity !== 'info').length === 0 && <span className="text-[10.5px] text-emerald">no flags</span>}
                        </div>
                      </div>
                    </div>
                  ))}
                  {list.length > limit && <button onClick={() => setLimit((l) => l + 60)} className="w-full py-3 text-[12.5px] text-lime hover:bg-raised/50 cursor-pointer">Show {Math.min(60, list.length - limit)} more ({list.length - limit} remaining)</button>}
                  {list.length === 0 && <Empty title="No records in this group" />}
                </div>
                <AnimatePresence>
                  {group === 'fast_track' && bulk.size > 0 && isReviewer && (
                    <motion.div initial={{ height: 0, opacity: 0 }} animate={{ height: 'auto', opacity: 1 }} exit={{ height: 0, opacity: 0 }} className="border-t border-lime/30 bg-lime/[0.05] overflow-hidden">
                      <div className="p-4 space-y-3">
                        <div className="flex items-center gap-2 text-[13px] font-medium"><CheckCheck className="size-4 text-lime" />Batch-verify {bulk.size} fast-track records</div>
                        <textarea className="field text-[13px]" rows={3} placeholder="Shared explanation, e.g. spot-checked photos; all show the selected species and are independently recorded nearby." value={bulkText} onChange={(e) => setBulkText(e.target.value)} />
                        {formErr && view === 'queue' && !selected && <div className="text-coral text-[12.5px]">{formErr}</div>}
                        <Btn variant="primary" size="sm" disabled={busy} onClick={submitBulk} className="w-full">Verify selected</Btn>
                        <div className="text-[11.5px] text-faint">Each record receives its own decision event with this explanation. Records with medium or high flags are refused by the server.</div>
                      </div>
                    </motion.div>
                  )}
                </AnimatePresence>
              </Panel>

              {/* case + decision */}
              <div className="space-y-5 min-w-0">
                {!detail ? <Spinner label="Loading case" /> : (
                  <>
                    <Panel className="p-5">
                      <div className="flex gap-4 flex-col sm:flex-row">
                        <div className="w-full sm:w-52 shrink-0"><Thumb src={detail.evidence[0]?.url} className="w-full aspect-[4/3] rounded-xl" /></div>
                        <div className="min-w-0 flex-1">
                          <div className="flex items-start justify-between gap-3 flex-wrap">
                            <div><div className="mono text-[12px] text-lime">{detail.observation.id}</div><h2 className="text-2xl font-bold tracking-tight leading-tight">{speciesName(detail.observation, taxaById)}</h2><div className="italic text-muted text-[13px]">{sciName(detail.observation, taxaById)}</div></div>
                            <StatusBadge status={detail.observation.status} />
                          </div>
                          <div className="mono text-[11.5px] text-muted mt-3 leading-relaxed">{coord(detail.observation.lat, detail.observation.lng)} · ±{fmtM(detail.observation.uncertainty_m)}<br />observed {fmtUTC(detail.observation.observed_at)} · by {detail.observation.observer_name}</div>
                          <div className="flex flex-wrap gap-1.5 mt-3">
                            {(['evidence_completeness', 'location_consistency', 'independent_corroboration'] as const).map((k) => <DimState key={k} dim={k} state={run?.dimensions?.[k]?.state} size="sm" />)}
                          </div>
                          <Link to={`/inspect/${detail.observation.id}`} className="inline-flex items-center gap-1.5 text-[13px] text-lime mt-3 hover:underline">Open full Evidence Inspector<ExternalLink className="size-3.5" /></Link>
                        </div>
                      </div>
                      {detail.observation.notes && <div className="mt-4 text-[13px] italic text-muted border-l-2 border-line-strong pl-3">“{detail.observation.notes}”</div>}
                    </Panel>

                    <Panel className="p-5">
                      <div className="flex items-center justify-between mb-3"><Eyebrow>Why this needs a human</Eyebrow>{run && <span className="mono text-[10.5px] text-faint">rules v{run.rules_version}</span>}</div>
                      {flags.length === 0 ? <div className="text-[13.5px] text-muted leading-relaxed">No flags under the current rules. Your decision still matters: check the photo shows the species the observer selected. {(run?.summary?.uncertain || []).slice(0, 2).map((u: string) => <div key={u} className="mt-1.5 text-amber/90">· {u}</div>)}</div> : (
                        <div className="space-y-2">
                          {flags.map((f) => (
                            <div key={f.id} className="rounded-lg border border-line bg-raised/40">
                              <button onClick={() => setOpenFlag(openFlag === f.id ? null : f.id)} className="w-full flex items-center gap-3 p-3 text-left cursor-pointer"><SeverityTag severity={f.severity as Severity} /><span className="text-[13.5px] font-medium flex-1">{f.title}</span><ChevronDown className={cx('size-4 text-faint transition', openFlag === f.id && 'rotate-180')} /></button>
                              <AnimatePresence initial={false}>{openFlag === f.id && (
                                <motion.div initial={{ height: 0 }} animate={{ height: 'auto' }} exit={{ height: 0 }} className="overflow-hidden">
                                  <div className="px-3 pb-3 space-y-2.5"><p className="text-[13px] leading-relaxed text-fg/85">{f.explanation}</p><div className="flex gap-2 text-[12.5px] rounded-lg bg-lime/[0.06] border border-lime/20 p-2.5"><Lightbulb className="size-4 text-lime shrink-0 mt-0.5" /><span><b className="text-lime">Could be resolved by:</b> {f.evidence_needed}</span></div>{f.related_ids?.length > 0 && <div className="flex gap-1.5 flex-wrap">{f.related_ids.map((rid) => <Link key={rid} to={`/inspect/${rid}`} className="mono text-[11px] border border-line-strong rounded px-1.5 py-0.5 hover:text-lime hover:border-lime">{rid}</Link>)}</div>}</div>
                                </motion.div>)}</AnimatePresence>
                            </div>
                          ))}
                        </div>
                      )}
                      {detail.reviews.length > 0 && (
                        <div className="mt-5 pt-4 border-t hairline"><div className="eyebrow mb-2.5">Earlier decisions on this record</div>
                          <div className="space-y-2.5">{[...detail.reviews].reverse().slice(0, 4).map((e) => { const dm = DECISIONS.find((x) => x.key === e.decision); return <div key={e.id} className="text-[12.5px] leading-snug"><span className="font-semibold" style={{ color: dm?.color }}>{dm?.label}</span> <span className="text-muted">· {e.reviewer_name} · {rel(e.created_at)}</span><div className="text-fg/85 mt-0.5">{e.explanation}</div></div>; })}</div></div>
                      )}
                    </Panel>

                    <Panel className="p-5">
                      <div className="flex items-center gap-2 mb-4"><Gavel className="size-4 text-lime" /><Eyebrow>Your decision</Eyebrow></div>
                      {!isReviewer ? (
                        <div className="flex gap-3 text-[13.5px] text-muted"><Lock className="size-4 mt-0.5 shrink-0" />You are signed in as a contributor. Contributors can inspect any record but only reviewers and admins can record decisions. Sign in with the reviewer demo account to try the workflow.</div>
                      ) : own ? (
                        <div className="flex gap-3 text-[13.5px] text-amber"><Lock className="size-4 mt-0.5 shrink-0" />This is your own observation. Reviewers cannot decide on their own records; ask another reviewer.</div>
                      ) : (
                        <div className="space-y-4">
                          <div className="grid sm:grid-cols-3 gap-2">
                            {DECISIONS.map((dm) => (
                              <button key={dm.key} onClick={() => setDecision(dm.key)} className={cx('text-left rounded-lg border p-2.5 transition cursor-pointer', decision === dm.key ? 'bg-raised' : 'hover:bg-raised/50')} style={{ borderColor: decision === dm.key ? dm.color : 'var(--color-line)' }}>
                                <div className="text-[13px] font-semibold flex items-center gap-2"><span className="size-2 rounded-full" style={{ background: dm.color }} />{dm.label}</div>
                                <div className="text-[11.5px] text-muted mt-1 leading-snug">{dm.help}</div>
                              </button>
                            ))}
                          </div>
                          <div>
                            <label className="eyebrow block mb-1.5" htmlFor="why">Explanation (required, kept in the audit trail)</label>
                            <textarea id="why" className="field text-[13.5px]" rows={4} value={text} onChange={(e) => setText(e.target.value)} placeholder="What did you check, and what led to this decision?" />
                            <div className="flex flex-wrap gap-1.5 mt-2">{(TEMPLATES[decision] || []).map((t) => <button key={t} onClick={() => setText((x) => (x ? `${x} ${t}` : t))} className="text-[11.5px] text-muted border border-line-strong rounded-full px-2.5 py-1 hover:text-lime hover:border-lime/50 text-left cursor-pointer">+ {t.length > 62 ? `${t.slice(0, 62)}…` : t}</button>)}</div>
                          </div>
                          {formErr && <div className="text-coral text-[13px] border border-coral/40 bg-coral/8 rounded-lg px-3 py-2">{formErr}</div>}
                          <div className="flex items-center gap-3 flex-wrap">
                            <Btn variant="primary" onClick={submit} disabled={busy}><Send className="size-4" />{busy ? 'Recording…' : 'Record decision'}</Btn>
                            <span className="text-[12px] text-faint">Records {flags.filter((f) => f.severity !== 'info').length} current flag(s) alongside your decision.</span>
                          </div>
                          {detail.reviews.some((e) => e.reviewer_id !== profile?.id && ['verified', 'rejected'].includes(e.decision)) && (decision === 'verified' || decision === 'rejected') && <div className="text-[12.5px] text-violet flex gap-2"><ArrowRight className="size-4 shrink-0 mt-0.5" />Another reviewer already decided on this record. If you disagree with them, it becomes disputed until an admin adjudicates.</div>}
                        </div>
                      )}
                    </Panel>
                  </>
                )}
              </div>
            </div>
          )}
        </>
      )}
    </div>
  );
}

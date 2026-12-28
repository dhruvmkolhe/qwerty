import { useCallback, useEffect, useMemo, useState } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import { AnimatePresence, motion } from 'framer-motion';
import { Filter, Layers, List, Search, X } from 'lucide-react';
import { useData } from '../contexts/DataContext';
import { ExplorerMap, type MapBoundary, type MapPoint } from '../components/MapKit';
import { Btn, DimState, Panel, Segmented, StatusBadge, Thumb, cx } from '../components/ui';
import { DIMS, GROUPS, GROUP_ORDER, STATUS, STATUS_ORDER, TONE_COLOR } from '../lib/meta';
import { coverageGrid, ringOf } from '../lib/geo';
import { coord, fmtM, fmtUTC, validCoord } from '../lib/format';
import { sciName, speciesName } from '../lib/names';
import type { Obs, Status } from '../lib/types';

type ColorBy = 'status' | 'group' | 'location';

export default function Explorer() {
  const { scoped, projects, project, taxa, taxaById } = useData();
  const [params] = useSearchParams();
  const initial = params.get('status');
  const [statuses, setStatuses] = useState<Set<Status>>(new Set(initial && STATUS[initial as Status] ? [initial as Status] : STATUS_ORDER));
  const [taxon, setTaxon] = useState('');
  const [group, setGroup] = useState('');
  const [loc, setLoc] = useState('');
  const [corr, setCorr] = useState('');
  const [flagged, setFlagged] = useState(false);
  const [from, setFrom] = useState('');
  const [to, setTo] = useState('');
  const [maxUnc, setMaxUnc] = useState(5000);
  const [q, setQ] = useState('');
  const [colorBy, setColorBy] = useState<ColorBy>('status');
  const [cluster, setCluster] = useState(true);
  const [coverage, setCoverage] = useState(true);
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [tab, setTab] = useState<'filters' | 'results'>('filters');
  const [panelOpen, setPanelOpen] = useState(true);

  const filtered = useMemo(() => scoped.filter((o) => {
    if (!statuses.has(o.status)) return false;
    if (taxon && String(o.taxon_id) !== taxon) return false;
    if (group && o.group_key !== group) return false;
    if (loc && (o.dimensions as any)?.location_consistency?.state !== loc) return false;
    if (corr && (o.dimensions as any)?.independent_corroboration?.state !== corr) return false;
    if (flagged && !o.flag_count) return false;
    if (from && o.observed_at.slice(0, 10) < from) return false;
    if (to && o.observed_at.slice(0, 10) > to) return false;
    if (maxUnc < 5000 && (o.uncertainty_m == null || o.uncertainty_m > maxUnc)) return false;
    if (q) { const s = q.toLowerCase(); if (!`${o.id} ${o.observer_name} ${speciesName(o, taxaById)} ${sciName(o, taxaById)}`.toLowerCase().includes(s)) return false; }
    return true;
  }), [scoped, statuses, taxon, group, loc, corr, flagged, from, to, maxUnc, q, taxaById]);

  const mappable = useMemo(() => filtered.filter((o) => validCoord(o.lat, o.lng)), [filtered]);
  const unmappable = filtered.length - mappable.length;

  const colorOf = useCallback((o: Obs) => {
    if (colorBy === 'status') return STATUS[o.status].color;
    if (colorBy === 'group') return GROUPS[o.group_key || 'standard']?.color || '#8aa0ad';
    const s = (o.dimensions as any)?.location_consistency?.state;
    const t = DIMS.location_consistency.states[s]?.tone;
    return t ? TONE_COLOR[t] : TONE_COLOR.neutral;
  }, [colorBy]);
  const points: MapPoint[] = useMemo(() => mappable.map((o) => ({ id: o.id, lat: o.lat, lng: o.lng, color: colorOf(o) })), [mappable, colorOf]);

  const visibleProjects = useMemo(() => (project ? [project] : projects), [project, projects]);
  const boundaries: MapBoundary[] = useMemo(() => visibleProjects.map((p) => ({ id: p.id, name: p.name, geometry: p.boundary })), [visibleProjects]);
  const cov = useMemo(() => {
    if (!coverage) return { fc: null as any, rows: [] as { name: string; cells: number; sampled: number }[] };
    const feats: any[] = [];
    const rows: { name: string; cells: number; sampled: number }[] = [];
    for (const p of visibleProjects) {
      const ring = ringOf(p.boundary);
      if (!ring) continue;
      const g = coverageGrid(ring, mappable.filter((o) => o.project_id === p.id));
      feats.push(...g.fc.features);
      rows.push({ name: p.name, cells: g.cells, sampled: g.sampled });
    }
    return { fc: { type: 'FeatureCollection', features: feats }, rows };
  }, [coverage, visibleProjects, mappable]);

  const selected = filtered.find((o) => o.id === selectedId) || scoped.find((o) => o.id === selectedId) || null;
  const selectedPoint = useMemo(() => (selected && validCoord(selected.lat, selected.lng) ? { id: selected.id, lat: selected.lat, lng: selected.lng, uncertainty_m: selected.uncertainty_m } : null), [selected?.id, selected?.lat, selected?.lng, selected?.uncertainty_m]);
  useEffect(() => { if (selectedId && !scoped.some((o) => o.id === selectedId)) setSelectedId(null); }, [scoped, selectedId]);

  const toggleStatus = (s: Status) => setStatuses((cur) => { const n = new Set(cur); if (n.has(s)) n.delete(s); else n.add(s); return n; });
  const reset = () => { setStatuses(new Set(STATUS_ORDER)); setTaxon(''); setGroup(''); setLoc(''); setCorr(''); setFlagged(false); setFrom(''); setTo(''); setMaxUnc(5000); setQ(''); };

  const legend = colorBy === 'status' ? STATUS_ORDER.map((s) => [STATUS[s].label, STATUS[s].color]) : colorBy === 'group' ? GROUP_ORDER.map((g) => [GROUPS[g].short, GROUPS[g].color]) : Object.entries(DIMS.location_consistency.states).map(([, v]) => [v.label, TONE_COLOR[v.tone]]);
  const usedTaxa = taxa.filter((t) => scoped.some((o) => o.taxon_id === t.id));

  return (
    <div>
      <div className="mb-5">
        <div className="eyebrow">Observation explorer</div>
        <h1 className="text-[28px] sm:text-[34px] font-bold tracking-tight mt-1.5">Where the evidence is, and where it isn't</h1>
      </div>
      <div className="relative h-[calc(100vh-210px)] min-h-[600px] rounded-2xl overflow-hidden border border-line-strong bg-[#0a0d0f]">
        <ExplorerMap points={points} boundaries={boundaries} coverage={cov.fc} cluster={cluster} selected={selectedPoint} onSelect={setSelectedId} fitKey={project?.id || 'all'} />

        <button onClick={() => setPanelOpen((o) => !o)} className="absolute top-3 left-3 z-20 flex items-center gap-2 rounded-lg bg-panel/95 border border-line-strong px-3 py-2 text-[13px] cursor-pointer hover:bg-raised">
          <Filter className="size-4 text-lime" />{panelOpen ? 'Hide' : 'Filters'}<span className="mono text-[11px] text-muted">{filtered.length}/{scoped.length}</span>
        </button>

        <AnimatePresence>
          {panelOpen && (
            <motion.div initial={{ opacity: 0, x: -20 }} animate={{ opacity: 1, x: 0 }} exit={{ opacity: 0, x: -20 }} className="absolute z-10 top-14 left-3 bottom-3 w-[min(310px,calc(100%-24px))] panel bg-panel/95 backdrop-blur flex flex-col overflow-hidden">
              <div className="p-3 border-b hairline flex items-center gap-2">
                <Segmented value={tab} onChange={setTab} options={[{ key: 'filters', label: 'Filters' }, { key: 'results', label: `Results ${filtered.length}` }]} />
                <button onClick={reset} className="ml-auto text-[12px] text-muted hover:text-lime cursor-pointer">Reset</button>
              </div>
              <div className="flex-1 overflow-y-auto p-3.5">
                {tab === 'filters' ? (
                  <div className="space-y-4">
                    <div className="relative"><Search className="size-4 text-faint absolute left-3 top-1/2 -translate-y-1/2" /><input className="field pl-9 text-[13px]" placeholder="ID, observer or species" value={q} onChange={(e) => setQ(e.target.value)} /></div>
                    <div>
                      <div className="eyebrow mb-2">Review status</div>
                      <div className="flex flex-wrap gap-1.5">
                        {STATUS_ORDER.map((s) => (
                          <button key={s} onClick={() => toggleStatus(s)} className={cx('text-[12px] px-2.5 py-1 rounded-full border transition cursor-pointer', statuses.has(s) ? '' : 'opacity-35')} style={{ color: STATUS[s].color, borderColor: `${STATUS[s].color}60`, background: statuses.has(s) ? `${STATUS[s].color}14` : 'transparent' }}>{STATUS[s].label}</button>
                        ))}
                      </div>
                    </div>
                    <div><div className="eyebrow mb-1.5">Species</div><select className="field text-[13px]" value={taxon} onChange={(e) => setTaxon(e.target.value)}><option value="">All species</option>{usedTaxa.map((t) => <option key={t.id} value={t.id}>{t.common_name}</option>)}</select></div>
                    <div><div className="eyebrow mb-1.5">Review group</div><select className="field text-[13px]" value={group} onChange={(e) => setGroup(e.target.value)}><option value="">Any group</option>{GROUP_ORDER.map((g) => <option key={g} value={g}>{GROUPS[g].label}</option>)}</select></div>
                    <div className="grid grid-cols-2 gap-2">
                      <div><div className="eyebrow mb-1.5">Location</div><select className="field text-[13px]" value={loc} onChange={(e) => setLoc(e.target.value)}><option value="">Any</option>{Object.entries(DIMS.location_consistency.states).map(([k, v]) => <option key={k} value={k}>{v.label}</option>)}</select></div>
                      <div><div className="eyebrow mb-1.5">Corroboration</div><select className="field text-[13px]" value={corr} onChange={(e) => setCorr(e.target.value)}><option value="">Any</option>{Object.entries(DIMS.independent_corroboration.states).map(([k, v]) => <option key={k} value={k}>{v.label}</option>)}</select></div>
                    </div>
                    <div className="grid grid-cols-2 gap-2">
                      <div><div className="eyebrow mb-1.5">Observed from</div><input type="date" className="field text-[13px]" value={from} onChange={(e) => setFrom(e.target.value)} /></div>
                      <div><div className="eyebrow mb-1.5">to</div><input type="date" className="field text-[13px]" value={to} onChange={(e) => setTo(e.target.value)} /></div>
                    </div>
                    <div>
                      <div className="flex justify-between eyebrow mb-1.5"><span>Max uncertainty</span><span className="text-fg mono">{maxUnc >= 5000 ? 'any' : fmtM(maxUnc)}</span></div>
                      <input type="range" min={10} max={5000} step={10} value={maxUnc} onChange={(e) => setMaxUnc(+e.target.value)} className="w-full" />
                    </div>
                    <label className="flex items-center gap-2 text-[13px] cursor-pointer"><input type="checkbox" checked={flagged} onChange={(e) => setFlagged(e.target.checked)} />Only records with validation flags</label>
                    <div className="border-t hairline pt-4 space-y-3">
                      <div><div className="eyebrow mb-2">Colour markers by</div><Segmented value={colorBy} onChange={setColorBy} options={[{ key: 'status', label: 'Status' }, { key: 'group', label: 'Group' }, { key: 'location', label: 'Location' }]} /></div>
                      <label className="flex items-center gap-2 text-[13px] cursor-pointer"><input type="checkbox" checked={cluster} onChange={(e) => setCluster(e.target.checked)} />Cluster nearby markers</label>
                      <label className="flex items-center gap-2 text-[13px] cursor-pointer"><input type="checkbox" checked={coverage} onChange={(e) => setCoverage(e.target.checked)} /><Layers className="size-3.5 text-lime" />Geographic coverage grid</label>
                    </div>
                  </div>
                ) : (
                  <div className="space-y-1 -mx-1">
                    {filtered.length === 0 && <div className="text-muted text-sm p-3">No records match these filters.</div>}
                    {filtered.slice(0, 80).map((o) => (
                      <button key={o.id} onClick={() => setSelectedId(o.id)} className={cx('w-full flex items-center gap-2.5 p-1.5 rounded-lg text-left cursor-pointer hover:bg-raised', selectedId === o.id && 'bg-raised')}>
                        <Thumb src={o.cover_url} className="size-9 rounded-md shrink-0" />
                        <div className="min-w-0 flex-1"><div className="text-[12.5px] truncate">{speciesName(o, taxaById)}</div><div className="mono text-[10.5px] text-muted">{o.id}{!validCoord(o.lat, o.lng) && ' · unmappable'}</div></div>
                        <span className="size-2 rounded-full shrink-0" style={{ background: STATUS[o.status].color }} />
                      </button>
                    ))}
                  </div>
                )}
              </div>
            </motion.div>
          )}
        </AnimatePresence>

        <div className="absolute left-3 bottom-3 z-10 hidden md:block" style={{ marginLeft: panelOpen ? 322 : 0 }}>
          <Panel className="bg-panel/90 backdrop-blur p-3 min-w-[230px]">
            <div className="eyebrow mb-2">Legend · {colorBy}</div>
            <div className="grid grid-cols-2 gap-x-4 gap-y-1">{legend.map(([l, c]) => <span key={l} className="flex items-center gap-1.5 text-[11.5px] text-muted"><span className="size-2 rounded-full" style={{ background: c }} />{l}</span>)}</div>
            {coverage && cov.rows.length > 0 && (
              <div className="border-t hairline mt-3 pt-3 space-y-2">
                <div className="eyebrow">Geographic coverage (~2 km cells)</div>
                {cov.rows.map((r) => (
                  <div key={r.name}>
                    <div className="flex justify-between text-[11.5px]"><span className="truncate max-w-[150px]">{r.name}</span><span className="mono text-lime">{r.sampled}/{r.cells}</span></div>
                    <div className="h-1 rounded bg-raised mt-1 overflow-hidden"><motion.div initial={{ width: 0 }} animate={{ width: `${r.cells ? (r.sampled / r.cells) * 100 : 0}%` }} className="h-full bg-lime" /></div>
                  </div>
                ))}
              </div>
            )}
            {unmappable > 0 && <div className="mt-3 text-[11.5px] text-coral">{unmappable} record{unmappable > 1 ? 's' : ''} with invalid coordinates cannot be mapped. See Results.</div>}
          </Panel>
        </div>

        <AnimatePresence>
          {selected && (
            <motion.div key={selected.id} initial={{ opacity: 0, y: 20 }} animate={{ opacity: 1, y: 0 }} exit={{ opacity: 0, y: 20 }} className="absolute z-20 bottom-3 right-3 w-[min(360px,calc(100%-24px))] panel bg-panel/95 backdrop-blur overflow-hidden">
              <div className="flex gap-3 p-3">
                <Thumb src={selected.cover_url} className="size-20 rounded-lg shrink-0" />
                <div className="min-w-0 flex-1">
                  <div className="flex items-start justify-between gap-2"><div className="font-semibold leading-tight">{speciesName(selected, taxaById)}</div><button onClick={() => setSelectedId(null)} className="text-muted hover:text-fg cursor-pointer"><X className="size-4" /></button></div>
                  <div className="text-[11.5px] italic text-muted">{sciName(selected, taxaById)}</div>
                  <div className="mono text-[11px] text-muted mt-1">{selected.id}</div>
                  <div className="mt-2"><StatusBadge status={selected.status} size="sm" /></div>
                </div>
              </div>
              <div className="px-3 pb-3 space-y-2">
                <div className="mono text-[11px] text-muted leading-relaxed">{coord(selected.lat, selected.lng)} · ±{fmtM(selected.uncertainty_m)}<br />{fmtUTC(selected.observed_at)}</div>
                <div className="flex flex-wrap gap-1.5">
                  <DimState dim="evidence_completeness" state={(selected.dimensions as any)?.evidence_completeness?.state} size="sm" />
                  <DimState dim="location_consistency" state={(selected.dimensions as any)?.location_consistency?.state} size="sm" />
                  <DimState dim="independent_corroboration" state={(selected.dimensions as any)?.independent_corroboration?.state} size="sm" />
                </div>
                <Link to={`/inspect/${selected.id}`}><Btn variant="primary" size="sm" className="w-full"><List className="size-3.5" />Open Evidence Inspector</Btn></Link>
              </div>
            </motion.div>
          )}
        </AnimatePresence>
      </div>
    </div>
  );
}

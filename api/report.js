import supabase from './db-client.js';
import { cors, guard, audit, actorFields, sendJson } from './_lib/auth.js';

const BUCKETS = [
  { key: '≤10 m', max: 10 }, { key: '10–50 m', max: 50 }, { key: '50–100 m', max: 100 }, { key: '100–250 m', max: 250 },
  { key: '250–500 m', max: 500 }, { key: '500 m–1 km', max: 1000 }, { key: '>1 km', max: Infinity },
];
const COLS = 'id,project_id,taxon_id,species_text,lat,lng,uncertainty_m,observed_at,uploaded_at,observer_name,status,dimensions,group_key,latest_run_id,is_demo';
// Fetch `in()` lists in concurrent chunks (URL length limits force chunking; there is no reason to serialise them).
async function inChunks(build, ids, size = 100) {
  const parts = [];
  for (let i = 0; i < ids.length; i += size) parts.push(ids.slice(i, i + size));
  const res = await Promise.all(parts.map((c) => build(c)));
  return res.flatMap((r) => r.data || []);
}
const csvCell = (v) => { const s = v === null || v === undefined ? '' : String(v); return /[",\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s; };

export default async function handler(req, res) {
  if (cors(req, res)) return;
  try {
    const actor = await guard(req, res);
    if (!actor) return;
    const projectId = req.query.project_id ? String(req.query.project_id) : null;
    let q = supabase.from('observations').select(COLS).limit(5000);
    if (projectId) q = q.eq('project_id', projectId);
    const [{ data: obs, error }, { data: taxa }, { data: projects }] = await Promise.all([q, supabase.from('taxa').select('id,scientific_name,common_name,taxon_group'), supabase.from('projects').select('id,name,rules_version,importance')]);
    if (error) throw error;
    const taxaById = Object.fromEntries((taxa || []).map((t) => [t.id, t]));
    const projById = Object.fromEntries((projects || []).map((p) => [p.id, p]));

    if (req.query.export) {
      const scope = String(req.query.scope || 'verified');
      const pick = obs.filter((o) => (scope === 'verified' ? o.status === 'verified' : scope === 'reviewed' ? ['verified', 'unresolved', 'disputed'].includes(o.status) : true));
      const runIds = pick.map((o) => o.latest_run_id).filter(Boolean);
      const flags = await inChunks((c) => supabase.from('flags').select('observation_id,code,severity').in('run_id', c), runIds);
      const fBy = {};
      for (const f of flags) if (f.severity !== 'info') (fBy[f.observation_id] ||= []).push(f.code);
      const ids = pick.map((o) => o.id);
      const events = (await inChunks((c) => supabase.from('review_events').select('observation_id,reviewer_name,decision,explanation,created_at').in('observation_id', c).order('created_at', { ascending: true }), ids)).sort((a, b) => Date.parse(a.created_at) - Date.parse(b.created_at));
      const lastEv = {};
      for (const e of events) if (e.decision !== 'comment') lastEv[e.observation_id] = e;
      const rows = pick.map((o) => {
        const t = taxaById[o.taxon_id];
        const d = o.dimensions || {};
        const ev = lastEv[o.id];
        return {
          observation_id: o.id, project: projById[o.project_id]?.name || o.project_id, rules_version: projById[o.project_id]?.rules_version,
          scientific_name: t?.scientific_name || '', common_name: t?.common_name || o.species_text || '', taxon_in_taxonomy: !!t,
          latitude: o.lat, longitude: o.lng, uncertainty_m: o.uncertainty_m, observed_at: o.observed_at, uploaded_at: o.uploaded_at, observer: o.observer_name,
          review_status: o.status, evidence_completeness: d.evidence_completeness?.state || '', location_consistency: d.location_consistency?.state || '',
          independent_corroboration: d.independent_corroboration?.state || '', flags: (fBy[o.id] || []).join(';'), review_group: o.group_key,
          last_reviewer: ev?.reviewer_name || '', last_review_explanation: ev?.explanation || '', last_review_at: ev?.created_at || '', validation_run_id: o.latest_run_id, is_demo_data: !!o.is_demo,
        };
      });
      const statement = {
        generated_at: new Date().toISOString(), scope, record_count: rows.length,
        statement: 'Status values are human review outcomes. Validation dimensions are separate evidence signals; there is no combined trust score and no species-identification confidence. Records marked is_demo_data are seeded demo records, not real observations.',
      };
      await audit({ project_id: projectId, ...actorFields(actor), action: 'dataset.exported', entity_type: 'project', entity_id: projectId || 'all', details: { format: req.query.export, scope, records: rows.length } });
      if (req.query.export === 'csv') {
        const cols = Object.keys(rows[0] || { observation_id: '' });
        const csv = [cols.join(','), ...rows.map((r) => cols.map((c) => csvCell(r[c])).join(','))].join('\n');
        res.setHeader('Content-Type', 'text/csv; charset=utf-8');
        return res.status(200).send(csv);
      }
      if (req.query.export === 'geojson') {
        return res.status(200).json({ type: 'FeatureCollection', metadata: statement, features: rows.filter((r) => Math.abs(r.latitude) <= 90 && Math.abs(r.longitude) <= 180).map((r) => ({ type: 'Feature', geometry: { type: 'Point', coordinates: [r.longitude, r.latitude] }, properties: r })) });
      }
      return res.status(200).json({ metadata: statement, records: rows });
    }

    // ----- Aggregates -----
    const total = obs.length;
    const count = (fn) => obs.filter(fn).length;
    const status = { pending: 0, verified: 0, rejected: 0, unresolved: 0, disputed: 0 };
    for (const o of obs) status[o.status] = (status[o.status] || 0) + 1;
    const dims = { evidence_completeness: {}, location_consistency: {}, independent_corroboration: {} };
    const checkPass = {};
    for (const o of obs) {
      for (const k of Object.keys(dims)) { const s = o.dimensions?.[k]?.state || 'unknown'; dims[k][s] = (dims[k][s] || 0) + 1; }
      for (const c of o.dimensions?.evidence_completeness?.checks || []) { checkPass[c.key] ||= { label: c.label, ok: 0, total: 0 }; checkPass[c.key].total++; if (c.ok) checkPass[c.key].ok++; }
    }
    const uncertainty = BUCKETS.map((b) => ({ bucket: b.key, count: 0 }));
    let unknownUnc = 0;
    for (const o of obs) {
      if (o.uncertainty_m === null || o.uncertainty_m === undefined) { unknownUnc++; continue; }
      const i = BUCKETS.findIndex((b) => o.uncertainty_m <= b.max);
      uncertainty[i < 0 ? BUCKETS.length - 1 : i].count++;
    }
    const runIds = obs.map((o) => o.latest_run_id).filter(Boolean);
    const flags = await inChunks((c) => supabase.from('flags').select('observation_id,code,category,severity,title').in('run_id', c), runIds);
    const flagCounts = {};
    const dupIds = new Set();
    for (const f of flags) {
      if (f.severity === 'info') continue;
      flagCounts[f.code] ||= { code: f.code, title: f.title, category: f.category, severity: f.severity, count: 0 };
      flagCounts[f.code].count++;
      if (f.category === 'duplicate') dupIds.add(f.observation_id);
    }
    const groups = {};
    for (const o of obs) groups[o.group_key || 'standard'] = (groups[o.group_key || 'standard'] || 0) + 1;
    const taxonCounts = {};
    for (const o of obs) { const t = taxaById[o.taxon_id]; const k = t ? t.common_name : 'Not in taxonomy'; taxonCounts[k] = (taxonCounts[k] || 0) + 1; }
    const monthly = {};
    for (const o of obs) { const d = new Date(o.observed_at); if (Number.isNaN(d.getTime())) continue; const k = `${d.getUTCFullYear()}-${String(d.getUTCMonth() + 1).padStart(2, '0')}`; monthly[k] = (monthly[k] || 0) + 1; }
    const ages = obs.filter((o) => ['pending', 'unresolved', 'disputed'].includes(o.status)).map((o) => (Date.now() - Date.parse(o.uploaded_at)) / 86400000).sort((a, b) => a - b);
    const medianAge = ages.length ? ages[Math.floor(ages.length / 2)] : 0;
    const reviewedCount = count((o) => ['verified', 'rejected'].includes(o.status));
    return sendJson(req, res, {
      total, status, dims, check_pass: Object.values(checkPass), uncertainty, uncertainty_unknown: unknownUnc,
      duplicates: { records_flagged: dupIds.size, rate: total ? dupIds.size / total : 0 },
      flag_counts: Object.values(flagCounts).sort((a, b) => b.count - a.count), groups,
      taxa: Object.entries(taxonCounts).map(([name, n]) => ({ name, count: n })).sort((a, b) => b.count - a.count),
      by_month: Object.entries(monthly).sort().map(([month, n]) => ({ month, count: n })),
      resolved_fraction: total ? reviewedCount / total : 0, median_unresolved_age_days: Math.round(medianAge * 10) / 10,
      export_counts: { verified: status.verified || 0, reviewed: (status.verified || 0) + (status.unresolved || 0) + (status.disputed || 0), all: total },
      demo_records: count((o) => o.is_demo),
    });
  } catch (err) {
    console.error('report error', err);
    res.status(500).json({ error: err.message });
  }
}

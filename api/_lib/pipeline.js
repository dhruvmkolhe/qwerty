// Validation pipeline: loads project context, evaluates observations with the engine, and persists each
// evaluation as a NEW validation run (never overwriting history) plus its flags.
import supabase from '../db-client.js';
import { evaluate, deriveStatus } from './engine.js';
import { DEFAULT_RULES, mergeRules } from './rules.js';
import { audit, uid, actorFields } from './auth.js';

const OBS_COLS = 'id,project_id,observer_id,observer_handle,observer_name,taxon_id,species_text,lat,lng,uncertainty_m,observed_at,uploaded_at,notes,status,region_code';
const chunk = (a, n) => { const out = []; for (let i = 0; i < a.length; i += n) out.push(a.slice(i, i + n)); return out; };

async function insertChunks(table, rows, n = 150) {
  for (const c of chunk(rows, n)) {
    const { error } = await supabase.from(table).insert(c);
    if (error) throw new Error(`${table}: ${error.message}`);
  }
}

export async function loadContext(projectId) {
  const [p, r, t, o, e, rv] = await Promise.all([
    supabase.from('projects').select('*').eq('id', projectId).single(),
    supabase.from('regions').select('*'),
    supabase.from('taxa').select('*'),
    supabase.from('observations').select(OBS_COLS).eq('project_id', projectId).limit(5000),
    supabase.from('evidence').select('*').eq('project_id', projectId).limit(10000),
    supabase.from('review_events').select('*').eq('project_id', projectId).order('created_at', { ascending: true }).limit(10000),
  ]);
  for (const x of [p, r, t, o, e, rv]) if (x.error) throw new Error(x.error.message);
  const evidenceByObs = {};
  for (const ev of e.data) (evidenceByObs[ev.observation_id] ||= []).push(ev);
  const reviewsByObs = {};
  for (const ev of rv.data) (reviewsByObs[ev.observation_id] ||= []).push(ev);
  const taxaById = Object.fromEntries(t.data.map((x) => [x.id, x]));
  for (const row of o.data) row._t = Date.parse(row.observed_at); // parsed once, reused by every pair comparison
  return { project: p.data, regions: r.data, taxaById, observations: o.data, evidenceByObs, reviewsByObs };
}

export function evaluateObs(ctx, obs, rules, now = Date.now()) {
  const status = deriveStatus(ctx.reviewsByObs[obs.id] || []);
  return evaluate({
    obs: { ...obs, status },
    evidence: ctx.evidenceByObs[obs.id] || [],
    taxon: obs.taxon_id != null ? ctx.taxaById[obs.taxon_id] || null : null,
    project: ctx.project,
    regions: ctx.regions,
    others: ctx.observations,
    evidenceByObs: ctx.evidenceByObs,
    reviews: ctx.reviewsByObs[obs.id] || [],
    rules,
    now,
  });
}

export const rulesOf = (project, override) => mergeRules(DEFAULT_RULES, override || project.rules || {});

export async function runValidation({ projectId, observationIds, trigger = 'manual', actor = null, at, ctx: given, silent = false }) {
  const ctx = given || (await loadContext(projectId));
  const rules = rulesOf(ctx.project);
  const targets = observationIds ? ctx.observations.filter((o) => observationIds.includes(o.id)) : ctx.observations;
  const now = Date.now();
  const stampFor = (o) => (typeof at === 'function' ? at(o) : at || new Date(now).toISOString());
  const stamp = typeof at === 'function' ? new Date(now).toISOString() : stampFor();
  const batchId = uid('BATCH');
  const runs = [];
  const flagRows = [];
  const updates = [];
  const results = {};
  for (const obs of targets) {
    const res = evaluateObs(ctx, obs, rules, now);
    const runId = uid('RUN');
    results[obs.id] = res;
    runs.push({
      id: runId, batch_id: batchId, project_id: ctx.project.id, observation_id: obs.id, rules_version: ctx.project.rules_version,
      rules_snapshot: rules, trigger, triggered_by: actor?.display_name || 'system', dimensions: res.dimensions, flag_count: res.flag_count,
      summary: { known: res.known, uncertain: res.uncertain, supporting: res.supporting, priority: res.priority, group_key: res.group_key, groups: res.groups, max_severity: res.max_severity, region: res.region },
      created_at: stampFor(obs),
    });
    for (const f of res.flags) flagRows.push({ id: uid('FLG'), run_id: runId, observation_id: obs.id, project_id: ctx.project.id, ...f, created_at: stampFor(obs) });
    updates.push({
      id: obs.id,
      patch: { latest_run_id: runId, dimensions: res.dimensions, flag_count: res.flag_count, max_severity: res.max_severity, group_key: res.group_key, priority_score: res.priority.score, priority_breakdown: res.priority, region_code: res.region?.code || null, status: deriveStatus(ctx.reviewsByObs[obs.id] || []) },
    });
  }
  await insertChunks('validation_runs', runs);
  await insertChunks('flags', flagRows);
  for (const c of chunk(updates, 20)) {
    await Promise.all(c.map(async (u) => {
      const { error } = await supabase.from('observations').update(u.patch).eq('id', u.id);
      if (error) throw new Error(`observations: ${error.message}`);
    }));
  }
  if (!silent) {
    await audit({
      project_id: ctx.project.id, ...actorFields(actor), action: 'validation.run', entity_type: 'project', entity_id: ctx.project.id,
      details: { batch_id: batchId, trigger, rules_version: ctx.project.rules_version, observations: targets.length, flags: flagRows.length },
      created_at: stamp,
    });
  }
  return { batch_id: batchId, count: targets.length, flags: flagRows.length, results, runs };
}

// Dry-run proposed rules against the stored observations WITHOUT persisting anything.
export async function previewRules(projectId, proposed, projectPatch = {}) {
  const ctx = await loadContext(projectId);
  const current = rulesOf(ctx.project);
  const next = mergeRules(current, proposed || {});
  const nextCtx = { ...ctx, project: { ...ctx.project, ...projectPatch } };
  const now = Date.now();
  const summarize = (c, rules) => {
    const codes = {};
    const groups = {};
    const per = {};
    for (const o of c.observations) {
      const r = evaluateObs(c, o, rules, now);
      per[o.id] = r.flags.filter((f) => f.severity !== 'info').map((f) => f.code).sort().join(',');
      groups[r.group_key] = (groups[r.group_key] || 0) + 1;
      for (const f of r.flags) if (f.severity !== 'info') codes[f.code] = (codes[f.code] || 0) + 1;
    }
    return { codes, groups, per };
  };
  const a = summarize(ctx, current);
  const b = summarize(nextCtx, next);
  const changed = Object.keys(b.per).filter((id) => a.per[id] !== b.per[id]);
  return { total: ctx.observations.length, current: { codes: a.codes, groups: a.groups }, proposed: { codes: b.codes, groups: b.groups }, changed_ids: changed };
}

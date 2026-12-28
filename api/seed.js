// One-time bootstrap of DEMO data (labelled is_demo). Runs in steps so each call stays short:
//   ?step=base -> users, reference data, projects, observations, evidence (only when the database is empty)
//   ?step=ingest -> validation round 1 under the initial rules
//   ?step=reviews -> demo human review events
//   ?step=rules -> admin tightens a rule and re-validates (creates new runs; round 1 is preserved)
//   ?status=1 -> counts only
import supabase from './db-client.js';
import seed from './_lib/seed-data.js';
import { DEFAULT_RULES, mergeRules, diffRules } from './_lib/rules.js';
import { runValidation } from './_lib/pipeline.js';
import { deriveStatus } from './_lib/engine.js';
import { audit, uid } from './_lib/auth.js';

const HOUR = 3600e3;
const PASSWORD = 'FieldProof-demo-2026';
const chunk = (a, n) => { const out = []; for (let i = 0; i < a.length; i += n) out.push(a.slice(i, i + n)); return out; };
const count = async (table) => { const { count: c, error } = await supabase.from(table).select('*', { count: 'exact', head: true }); if (error) throw new Error(`${table}: ${error.message}`); return c || 0; };
async function insertAll(table, rows, n = 50) { for (const c of chunk(rows, n)) { const { error } = await supabase.from(table).insert(c); if (error) throw new Error(`${table}: ${error.message}`); } }

async function peopleMap() {
  const { data } = await supabase.from('profiles').select('id,display_name,role,email');
  const byName = Object.fromEntries((data || []).map((p) => [p.display_name, p]));
  const map = {};
  for (const p of seed.people) map[p.key] = byName[p.name];
  return map;
}

export default async function handler(req, res) {
  res.setHeader('Access-Control-Allow-Origin', '*');
  try {
    if (req.query.status) {
      const tables = ['profiles', 'projects', 'taxa', 'regions', 'observations', 'evidence', 'validation_runs', 'flags', 'review_events', 'audit_log'];
      const out = {};
      for (const t of tables) out[t] = await count(t);
      const { data: byGroup } = await supabase.from('observations').select('group_key,status');
      const groups = {}, status = {};
      for (const o of byGroup || []) { groups[o.group_key] = (groups[o.group_key] || 0) + 1; status[o.status] = (status[o.status] || 0) + 1; }
      const { data: pr } = await supabase.from('projects').select('id,rules_version');
      return res.status(200).json({ counts: out, groups, status, projects: pr });
    }
    const step = String(req.query.step || '');
    const now = Date.now();
    const iso = (h) => new Date(now - h * HOUR).toISOString();

    if (step === 'base') {
      if ((await count('observations')) > 0) return res.status(409).json({ error: 'Database already contains observations; seed refused.' });
      // users + profiles
      const created = {};
      for (const p of seed.people) {
        if (!p.login) continue;
        const { data, error } = await supabase.auth.admin.createUser({ email: p.login.email, password: PASSWORD, email_confirm: true, user_metadata: { full_name: p.name } });
        if (error) {
          const { data: list } = await supabase.auth.admin.listUsers({ page: 1, perPage: 200 });
          const found = list?.users?.find((u) => u.email === p.login.email);
          if (!found) throw new Error(`auth user ${p.login.email}: ${error.message}`);
          created[p.key] = found.id;
        } else created[p.key] = data.user.id;
      }
      const idOf = (key) => created[key] || key;
      await supabase.from('profiles').delete().neq('id', '__none__');
      await insertAll('profiles', seed.people.map((p) => ({ id: idOf(p.key), email: p.login?.email || null, display_name: p.name, role: p.role, is_demo: true, created_at: iso(24 * 120) })));
      await insertAll('regions', seed.regions);
      await insertAll('taxa', seed.taxa);
      await insertAll('projects', seed.projects.map((p) => ({
        id: p.id, name: p.name, slug: p.slug, description: p.description, steward: p.steward, importance: p.importance, region_codes: p.region_codes, boundary: p.boundary,
        sampling_start: p.sampling_start, sampling_end: p.sampling_end, rules: mergeRules(DEFAULT_RULES, p.rules_v1), rules_version: 1, created_at: iso(24 * 200),
      })));
      const evBy = {};
      for (const e of seed.evidence) (evBy[e.observation_id] ||= []).push(e);
      const obsRows = seed.observations.map((o) => {
        const up = iso(o.uploaded_ago_h);
        const ev = evBy[o.id] || [];
        return {
          id: o.id, project_id: o.project_id, observer_id: idOf(o.observer_key), observer_handle: idOf(o.observer_key), observer_name: o.observer_name,
          taxon_id: o.taxon_id, species_text: o.species_text, lat: o.lat, lng: o.lng, uncertainty_m: o.uncertainty_m, observed_at: iso(o.observed_ago_h), uploaded_at: up,
          notes: o.notes, status: 'pending', cover_url: ev[0]?.url || null, evidence_count: ev.length, source: 'seed_demo', is_demo: true,
          raw_submission: { lat: o.lat, lng: o.lng, uncertainty_m: o.uncertainty_m, observed_at: iso(o.observed_ago_h), taxon_id: o.taxon_id, species_text: o.species_text, notes: o.notes, note: 'Demo record generated by FieldProof seed; raw values exactly as submitted.' },
          created_at: up,
        };
      });
      await insertAll('observations', obsRows);
      await insertAll('evidence', seed.evidence.map(({ uploaded_ago_h, ...e }) => ({ ...e, created_at: iso(uploaded_ago_h) })));
      await audit(seed.observations.map((o) => ({ project_id: o.project_id, actor_id: idOf(o.observer_key), actor_name: o.observer_name, actor_role: 'contributor', action: 'observation.submitted', entity_type: 'observation', entity_id: o.id, details: { demo: true, images: (evBy[o.id] || []).length }, created_at: iso(o.uploaded_ago_h) })));
      return res.status(200).json({ ok: true, step, observations: obsRows.length, users: Object.keys(created).length, demo_password: PASSWORD });
    }

    if (step === 'ingest') {
      if ((await count('validation_runs')) > 0) return res.status(409).json({ error: 'Validation runs already exist.' });
      const out = [];
      for (const p of seed.projects) {
        const r = await runValidation({ projectId: p.id, trigger: 'ingest', actor: { display_name: 'FieldProof ingest', role: 'system' }, at: (o) => new Date(Date.parse(o.uploaded_at) + 20000).toISOString() });
        out.push({ project: p.id, observations: r.count, flags: r.flags });
      }
      return res.status(200).json({ ok: true, step, out });
    }

    if (step === 'reviews') {
      if ((await count('review_events')) > 0) return res.status(409).json({ error: 'Review events already exist.' });
      const pm = await peopleMap();
      const { data: obs } = await supabase.from('observations').select('id,project_id,latest_run_id');
      const obsBy = Object.fromEntries(obs.map((o) => [o.id, o]));
      const { data: flags } = await supabase.from('flags').select('observation_id,run_id,code,severity').limit(5000);
      const codes = {};
      for (const f of flags) if (f.severity !== 'info' && f.run_id === obsBy[f.observation_id]?.latest_run_id) (codes[f.observation_id] ||= []).push(f.code);
      const events = seed.reviews.map((r) => {
        const person = pm[r.reviewer_key];
        return { id: uid('REV'), observation_id: r.observation_id, project_id: obsBy[r.observation_id].project_id, reviewer_id: person.id, reviewer_name: person.display_name, reviewer_role: person.role, decision: r.decision, explanation: r.explanation, flag_codes: codes[r.observation_id] || [], run_id: obsBy[r.observation_id].latest_run_id, created_at: iso(r.ago_h) };
      });
      await insertAll('review_events', events);
      const by = {};
      for (const e of events) (by[e.observation_id] ||= []).push(e);
      const updates = Object.entries(by).map(([id, evs]) => ({ id, status: deriveStatus(evs), at: evs[evs.length - 1].created_at }));
      for (const c of chunk(updates, 20)) await Promise.all(c.map((u) => supabase.from('observations').update({ status: u.status, last_reviewed_at: u.at }).eq('id', u.id)));
      await audit(events.map((e) => ({ project_id: e.project_id, actor_id: e.reviewer_id, actor_name: e.reviewer_name, actor_role: e.reviewer_role, action: `review.${e.decision}`, entity_type: 'observation', entity_id: e.observation_id, details: { explanation: e.explanation, demo: true }, created_at: e.created_at })));
      return res.status(200).json({ ok: true, step, events: events.length });
    }

    if (step === 'rules') {
      const pm = await peopleMap();
      const admin = pm.adm_priya;
      const out = [];
      for (const p of seed.projects) {
        const { data: proj } = await supabase.from('projects').select('*').eq('id', p.id).single();
        if (proj.rules_version > 1) return res.status(409).json({ error: 'Rules already updated.' });
        const before = mergeRules(DEFAULT_RULES, proj.rules);
        const after = mergeRules(before, p.rules_v2);
        const changes = diffRules(before, after);
        const at = iso(3);
        if (!changes.length) continue;
        {
          await supabase.from('projects').update({ rules: after, rules_version: 2 }).eq('id', p.id);
          await audit({ project_id: p.id, actor_id: admin.id, actor_name: admin.display_name, actor_role: 'admin', action: 'rules.updated', entity_type: 'project', entity_id: p.id, details: { from_version: 1, to_version: 2, changes, reason: 'Tighten positional accuracy limit after first review cycle (demo).' }, created_at: at });
        }
        const r = await runValidation({ projectId: p.id, trigger: 'rules_update', actor: admin, at: iso(2.9) });
        out.push({ project: p.id, changes: changes.length, observations: r.count, flags: r.flags });
      }
      return res.status(200).json({ ok: true, step, out });
    }
    return res.status(400).json({ error: 'Use ?status=1 or ?step=base|ingest|reviews|rules' });
  } catch (err) {
    console.error('seed error', err);
    return res.status(500).json({ error: err.message });
  }
}

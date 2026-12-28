import supabase from './db-client.js';
import { cors, guard, audit, actorFields, uid, sendJson } from './_lib/auth.js';
import { deriveStatus, SEV_RANK } from './_lib/engine.js';

const DECISIONS = ['verified', 'rejected', 'disputed', 'unresolved', 'request_evidence', 'comment'];

export default async function handler(req, res) {
  if (cors(req, res)) return;
  try {
    const actor = await guard(req, res);
    if (!actor) return;

    if (req.method === 'GET') {
      const projectId = req.query.project_id ? String(req.query.project_id) : null;
      if (req.query.history) {
        let q = supabase.from('review_events').select('*').order('created_at', { ascending: false }).limit(Math.min(500, Number(req.query.limit) || 100));
        if (projectId) q = q.eq('project_id', projectId);
        if (req.query.observation_id) q = q.eq('observation_id', String(req.query.observation_id));
        const { data, error } = await q;
        if (error) throw error;
        return sendJson(req, res, data);
      }
      // Queue: everything not yet resolved by a human, with latest flags attached
      let q = supabase.from('observations')
        .select('id,project_id,observer_name,observer_handle,taxon_id,species_text,lat,lng,uncertainty_m,observed_at,uploaded_at,status,cover_url,dimensions,flag_count,max_severity,group_key,priority_score,latest_run_id,last_reviewed_at')
        .in('status', ['pending', 'unresolved', 'disputed'])
        .order('priority_score', { ascending: false }).limit(1000);
      if (projectId) q = q.eq('project_id', projectId);
      const { data: queue, error } = await q;
      if (error) throw error;
      const runIds = queue.map((o) => o.latest_run_id).filter(Boolean);
      // Chunks are independent, so fetch them concurrently instead of one after another.
      const chunks = [];
      for (let i = 0; i < runIds.length; i += 100) chunks.push(runIds.slice(i, i + 100));
      const parts = await Promise.all(chunks.map((c) => supabase.from('flags').select('id,run_id,observation_id,code,category,severity,title,unusual').in('run_id', c)));
      for (const p of parts) if (p.error) throw p.error;
      const flags = parts.flatMap((p) => p.data);
      const byObs = {};
      for (const f of flags) (byObs[f.observation_id] ||= []).push(f);
      return sendJson(req, res, { queue: queue.map((o) => ({ ...o, dimensions: o.dimensions ? Object.fromEntries(Object.entries(o.dimensions).map(([k, v]) => [k, { state: v?.state }])) : null, flags: (byObs[o.id] || []).sort((a, b) => SEV_RANK[b.severity] - SEV_RANK[a.severity]) })) });
    }

    if (req.method === 'POST') {
      if (!['reviewer', 'admin'].includes(actor.role)) return res.status(403).json({ error: 'Only reviewers and admins can record decisions. Contributors can submit and inspect records.' });
      const { observation_ids, observation_id, decision, explanation } = req.body || {};
      const ids = observation_ids || (observation_id ? [observation_id] : []);
      if (!ids.length) return res.status(400).json({ error: 'No observation selected.' });
      if (!DECISIONS.includes(decision)) return res.status(400).json({ error: 'Unknown decision.' });
      const text = String(explanation || '').trim();
      if (text.length < 12) return res.status(400).json({ error: 'A reviewer explanation of at least 12 characters is required for every decision.' });
      const { data: obsRows, error } = await supabase.from('observations').select('id,project_id,observer_id,status,latest_run_id,max_severity,flag_count').in('id', ids);
      if (error) throw error;
      if (obsRows.length !== ids.length) return res.status(404).json({ error: 'Some observations were not found.' });
      for (const o of obsRows) {
        if (o.observer_id && o.observer_id === actor.id && decision !== 'comment') return res.status(403).json({ error: `${o.id}: you cannot decide on your own observation. Ask another reviewer.` });
        if (ids.length > 1 && decision === 'verified' && SEV_RANK[o.max_severity || 'info'] >= 2) return res.status(400).json({ error: `${o.id} has medium/high flags; bulk verification is only allowed for records without them. Review it individually.` });
      }
      const runIds = obsRows.map((o) => o.latest_run_id).filter(Boolean);
      const { data: flagRows } = runIds.length ? await supabase.from('flags').select('observation_id,code,severity').in('run_id', runIds) : { data: [] };
      const codesBy = {};
      for (const f of flagRows || []) if (f.severity !== 'info') (codesBy[f.observation_id] ||= []).push(f.code);
      const nowIso = new Date().toISOString();
      const events = obsRows.map((o) => ({ id: uid('REV'), observation_id: o.id, project_id: o.project_id, reviewer_id: actor.id, reviewer_name: actor.display_name, reviewer_role: actor.role, decision, explanation: text, flag_codes: codesBy[o.id] || [], run_id: o.latest_run_id, created_at: nowIso }));
      const { error: ie } = await supabase.from('review_events').insert(events);
      if (ie) throw ie;
      // One query for every affected record's events and one for their dimensions (was 3 queries per record).
      const [allEvs, dimsRes] = await Promise.all([
        supabase.from('review_events').select('*').in('observation_id', ids).order('created_at', { ascending: true }),
        supabase.from('observations').select('id,dimensions').in('id', ids),
      ]);
      if (allEvs.error) throw allEvs.error;
      const evsBy = {};
      for (const e of allEvs.data) (evsBy[e.observation_id] ||= []).push(e);
      const dimsBy = Object.fromEntries((dimsRes.data || []).map((r) => [r.id, r.dimensions]));
      const results = obsRows.map((o) => ({ id: o.id, status: deriveStatus(evsBy[o.id] || []) }));
      results.forEach((r) => { r.auto_disputed = r.status === 'disputed' && decision !== 'disputed'; });
      await Promise.all(results.map(async (r) => {
        const cur = dimsBy[r.id];
        const dims = cur ? { ...cur, reviewer_verification: { state: r.status === 'pending' ? 'awaiting' : r.status, summary: r.status === 'pending' ? 'No human reviewer has decided on this record.' : `Latest human decision: ${r.status}.` } } : undefined;
        const { error: ue } = await supabase.from('observations').update({ status: r.status, last_reviewed_at: nowIso, ...(dims ? { dimensions: dims } : {}) }).eq('id', r.id);
        if (ue) throw ue;
      }));
      await audit(obsRows.map((o) => ({ project_id: o.project_id, ...actorFields(actor), action: `review.${decision}`, entity_type: 'observation', entity_id: o.id, details: { explanation: text, bulk: ids.length > 1, previous_status: o.status, resulting_status: results.find((r) => r.id === o.id)?.status } })));
      return res.status(200).json({ ok: true, results });
    }
    res.status(405).json({ error: 'Method not allowed' });
  } catch (err) {
    console.error('review error', err);
    res.status(500).json({ error: err.message });
  }
}

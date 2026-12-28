import supabase from './db-client.js';
import { cors, guard, audit, actorFields, sendJson } from './_lib/auth.js';
import { DEFAULT_RULES, mergeRules, diffRules } from './_lib/rules.js';
import { runValidation, previewRules } from './_lib/pipeline.js';

export default async function handler(req, res) {
  if (cors(req, res)) return;
  try {
    const actor = await guard(req, res);
    if (!actor) return;
    if (req.method === 'GET') {
      const { data, error } = await supabase.from('projects').select('*').order('created_at', { ascending: true });
      if (error) throw error;
      return sendJson(req, res, { projects: data.map((p) => ({ ...p, rules: mergeRules(DEFAULT_RULES, p.rules) })), default_rules: DEFAULT_RULES });
    }
    if (req.method === 'POST' || req.method === 'PUT') {
      if (actor.role !== 'admin') return res.status(403).json({ error: 'Only admins can change project rules.' });
      const { id, rules, name, description, importance, sampling_start, sampling_end, region_codes, preview, rerun } = req.body || {};
      if (!id) return res.status(400).json({ error: 'Project id required' });
      const patch = {};
      if (name !== undefined) patch.name = String(name).slice(0, 120);
      if (description !== undefined) patch.description = String(description).slice(0, 600);
      if (importance !== undefined) patch.importance = Math.max(1, Math.min(5, Number(importance) || 3));
      if (sampling_start !== undefined) patch.sampling_start = sampling_start;
      if (sampling_end !== undefined) patch.sampling_end = sampling_end;
      if (region_codes !== undefined) patch.region_codes = region_codes;
      if (preview) return res.status(200).json(await previewRules(id, rules, patch));

      const { data: project, error: pe } = await supabase.from('projects').select('*').eq('id', id).single();
      if (pe) throw pe;
      const before = mergeRules(DEFAULT_RULES, project.rules);
      const after = mergeRules(before, rules || {});
      const changes = diffRules(before, after);
      const metaChanged = Object.keys(patch).filter((k) => JSON.stringify(patch[k]) !== JSON.stringify(project[k]));
      if (!changes.length && !metaChanged.length) return res.status(200).json({ project, unchanged: true });
      const version = (project.rules_version || 1) + 1;
      const { data: updated, error } = await supabase.from('projects').update({ ...patch, rules: after, rules_version: version }).eq('id', id).select().single();
      if (error) throw error;
      await audit({ project_id: id, ...actorFields(actor), action: 'rules.updated', entity_type: 'project', entity_id: id, details: { from_version: project.rules_version, to_version: version, changes, project_fields: metaChanged } });
      let rerunSummary = null;
      if (rerun) {
        const r = await runValidation({ projectId: id, trigger: 'rules_update', actor });
        rerunSummary = { batch_id: r.batch_id, observations: r.count, flags: r.flags };
      }
      return res.status(200).json({ project: { ...updated, rules: after }, changes, rerun: rerunSummary });
    }
    res.status(405).json({ error: 'Method not allowed' });
  } catch (err) {
    console.error('projects error', err);
    res.status(500).json({ error: err.message });
  }
}

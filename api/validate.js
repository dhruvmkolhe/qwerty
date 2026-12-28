import { cors, guard } from './_lib/auth.js';
import { runValidation } from './_lib/pipeline.js';
import supabase from './db-client.js';

// Re-runs validation. Always creates NEW validation runs; historical runs and their flags are never modified.
export default async function handler(req, res) {
  if (cors(req, res)) return;
  try {
    if (req.method !== 'POST') return res.status(405).json({ error: 'Method not allowed' });
    const actor = await guard(req, res, ['reviewer', 'admin']);
    if (!actor) return;
    const { project_id, observation_id } = req.body || {};
    let projectId = project_id;
    if (!projectId && observation_id) {
      const { data } = await supabase.from('observations').select('project_id').eq('id', observation_id).single();
      projectId = data?.project_id;
    }
    if (!projectId) return res.status(400).json({ error: 'project_id or observation_id required' });
    const r = await runValidation({ projectId, observationIds: observation_id ? [observation_id] : undefined, trigger: observation_id ? 'manual_single' : 'manual_project', actor });
    return res.status(200).json({ batch_id: r.batch_id, observations: r.count, flags: r.flags });
  } catch (err) {
    console.error('validate error', err);
    res.status(500).json({ error: err.message });
  }
}

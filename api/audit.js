import supabase from './db-client.js';
import { cors, guard } from './_lib/auth.js';

export default async function handler(req, res) {
  if (cors(req, res)) return;
  try {
    const actor = await guard(req, res);
    if (!actor) return;
    if (req.method !== 'GET') return res.status(405).json({ error: 'Method not allowed' });
    let q = supabase.from('audit_log').select('*').order('created_at', { ascending: false }).limit(Math.min(1000, Number(req.query.limit) || 300));
    if (req.query.project_id) q = q.eq('project_id', String(req.query.project_id));
    if (req.query.entity_type) q = q.eq('entity_type', String(req.query.entity_type));
    if (req.query.action) q = q.like('action', `${String(req.query.action)}%`);
    const { data, error } = await q;
    if (error) throw error;
    return res.status(200).json(data);
  } catch (err) {
    console.error('audit error', err);
    res.status(500).json({ error: err.message });
  }
}

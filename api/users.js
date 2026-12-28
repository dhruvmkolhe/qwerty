import supabase from './db-client.js';
import { cors, guard, audit, actorFields, forgetActors } from './_lib/auth.js';

export default async function handler(req, res) {
  if (cors(req, res)) return;
  try {
    const actor = await guard(req, res);
    if (!actor) return;
    if (req.method === 'GET') {
      if (req.query.me) return res.status(200).json(actor);
      const { data, error } = await supabase.from('profiles').select('id,display_name,email,role,is_demo,created_at').order('created_at', { ascending: true });
      if (error) throw error;
      return res.status(200).json(data.map((u) => (actor.role === 'admin' ? u : { ...u, email: null })));
    }
    if (req.method === 'PUT') {
      if (actor.role !== 'admin') return res.status(403).json({ error: 'Only admins can change roles.' });
      const { id, role } = req.body || {};
      if (!['admin', 'reviewer', 'contributor'].includes(role)) return res.status(400).json({ error: 'Invalid role' });
      if (id === actor.id && role !== 'admin') return res.status(400).json({ error: 'You cannot remove your own admin role.' });
      const { data: before } = await supabase.from('profiles').select('role,display_name').eq('id', id).single();
      const { data, error } = await supabase.from('profiles').update({ role }).eq('id', id).select().single();
      if (error) throw error;
      forgetActors();
      await audit({ ...actorFields(actor), action: 'user.role_changed', entity_type: 'user', entity_id: id, details: { name: before?.display_name, from: before?.role, to: role } });
      return res.status(200).json(data);
    }
    res.status(405).json({ error: 'Method not allowed' });
  } catch (err) {
    console.error('users error', err);
    res.status(500).json({ error: err.message });
  }
}

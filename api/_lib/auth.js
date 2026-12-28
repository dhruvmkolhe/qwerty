import crypto from 'node:crypto';
import supabase from '../db-client.js';

export const uid = (p) => `${p}-${crypto.randomUUID().replace(/-/g, '').slice(0, 10).toUpperCase()}`;

export function cors(req, res) {
  res.setHeader('Access-Control-Allow-Origin', '*');
  res.setHeader('Access-Control-Allow-Methods', 'GET, POST, PUT, DELETE, OPTIONS');
  res.setHeader('Access-Control-Allow-Headers', 'Content-Type, Authorization');
  if (req.method === 'OPTIONS') {
    res.status(204).end();
    return true;
  }
  return false;
}

// Short-lived per-instance cache of verified tokens -> profile. Saves two network round trips on every API call.
// Trade-off: a revoked token or changed role can take up to ACTOR_TTL_MS to be seen by an already-warm instance.
const ACTOR_TTL_MS = 20_000;
const actorCache = new Map();
export const forgetActors = () => actorCache.clear();

// Resolves the signed-in user from the Supabase access token and returns their FieldProof profile (with role).
export async function getActor(req) {
  const token = req.headers.authorization?.replace('Bearer ', '');
  if (!token) return null;
  const hit = actorCache.get(token);
  if (hit && hit.exp > Date.now()) return hit.actor;
  const { data, error } = await supabase.auth.getUser(token);
  if (error || !data?.user) { actorCache.delete(token); return null; }
  const u = data.user;
  const actor = await loadProfile(u);
  if (actorCache.size > 500) actorCache.delete(actorCache.keys().next().value);
  actorCache.set(token, { actor, exp: Date.now() + ACTOR_TTL_MS });
  return actor;
}

async function loadProfile(u) {
  const { data: existing } = await supabase.from('profiles').select('*').eq('id', u.id).maybeSingle();
  if (existing) return existing;
  const display = u.user_metadata?.full_name || u.user_metadata?.name || (u.email || 'observer').split('@')[0];
  const { data: created, error: e2 } = await supabase
    .from('profiles')
    .insert({ id: u.id, email: u.email, display_name: display, role: 'contributor', is_demo: false, created_at: new Date().toISOString() })
    .select()
    .single();
  if (e2) throw e2;
  return created;
}

export async function guard(req, res, roles) {
  const actor = await getActor(req);
  if (!actor) {
    res.status(401).json({ error: 'Sign in required' });
    return null;
  }
  if (roles && roles.length && !roles.includes(actor.role)) {
    res.status(403).json({ error: `This action requires the ${roles.join(' or ')} role. You are signed in as ${actor.role}.` });
    return null;
  }
  return actor;
}

export async function audit(entries) {
  const list = (Array.isArray(entries) ? entries : [entries]).map((e) => ({ id: uid('AUD'), created_at: new Date().toISOString(), details: {}, ...e }));
  if (!list.length) return;
  const { error } = await supabase.from('audit_log').insert(list);
  if (error) console.error('audit insert failed', error.message);
}

export const actorFields = (a) => ({ actor_id: a?.id || null, actor_name: a?.display_name || 'system', actor_role: a?.role || 'system' });

// JSON responder with a strong ETag. Browsers revalidate with If-None-Match and receive an empty 304 when nothing changed.
export function sendJson(req, res, data, status = 200) {
  const body = JSON.stringify(data);
  const etag = `"${crypto.createHash('sha1').update(body).digest('base64url')}"`;
  res.setHeader('ETag', etag);
  res.setHeader('Cache-Control', 'private, no-cache');
  if (String(req.headers['if-none-match'] || '').replace(/^W\//, '') === etag) return res.status(304).end();
  res.setHeader('Content-Type', 'application/json; charset=utf-8');
  return res.status(status).send(body);
}

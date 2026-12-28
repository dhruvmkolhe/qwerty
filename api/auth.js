// TEMPORARY MySQL-mode auth endpoint (email + password against MySQL app_users).
// Issues the same HS256 access tokens that api/db-client.js verifies in auth.getUser().
// Replaced by Supabase Auth when you restore src/lib/supabase.ts + api/db-client.js.
import crypto from 'node:crypto';
import { cors } from './_lib/auth.js';
import { signToken, hashPassword, verifyPassword, findAppUser } from './db-client.js';
import supabase from './db-client.js';

export default async function handler(req, res) {
  if (cors(req, res)) return;
  if (req.method !== 'POST') return res.status(405).json({ error: 'Method not allowed' });
  try {
    const { op, email, password, name } = req.body || {};
    const cleanEmail = String(email || '').trim().toLowerCase();
    if (!/^\S+@\S+\.\S+$/.test(cleanEmail)) return res.status(400).json({ error: 'Enter a valid email address.' });
    if (!password || String(password).length < 6) return res.status(400).json({ error: 'Password must be at least 6 characters.' });

    if (op === 'signup') {
      const existing = await findAppUser('email', cleanEmail);
      if (existing) return res.status(409).json({ error: 'An account with this email already exists. Sign in instead.' });
      const id = crypto.randomUUID();
      const display = String(name || '').trim() || cleanEmail.split('@')[0];
      const { error } = await supabase.from('app_users').insert({ id, email: cleanEmail, password_hash: hashPassword(password), display_name: display, created_at: new Date().toISOString() });
      if (error) throw new Error(error.message);
      const user = { id, email: cleanEmail, user_metadata: { full_name: display } };
      return res.status(201).json({ access_token: signToken(user), user });
    }

    if (op === 'signin') {
      const u = await findAppUser('email', cleanEmail);
      if (!u || !verifyPassword(password, u.password_hash)) return res.status(401).json({ error: 'Invalid email or password.' });
      const user = { id: u.id, email: u.email, user_metadata: { full_name: u.display_name } };
      return res.status(200).json({ access_token: signToken(user), user });
    }

    return res.status(400).json({ error: 'Unknown auth op.' });
  } catch (err) {
    console.error('auth error', err);
    res.status(500).json({ error: err.message });
  }
}

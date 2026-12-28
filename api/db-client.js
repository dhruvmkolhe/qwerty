// TEMPORARY MySQL shim (local exploration mode).
// Implements the small subset of the Supabase client surface this app uses
// (from().select/eq/in/order/limit/single/insert/update/delete, auth.getUser,
// auth.admin.createUser/listUsers, storage upload/getPublicUrl/getBucket)
// on top of MySQL via mysql2, so no API call-sites had to change.
// To go back to Supabase: restore this file and src/lib/supabase.ts from git
// history (commit a46dfc5) and set the VITE_/NEXT_PUBLIC_ Supabase env vars.

import mysql from 'mysql2/promise';
import crypto from 'node:crypto';
import fs from 'node:fs/promises';
import path from 'node:path';

const cfg = {
  host: process.env.MYSQL_HOST || '127.0.0.1',
  port: Number(process.env.MYSQL_PORT || 3306),
  user: process.env.MYSQL_USER || 'root',
  password: process.env.MYSQL_PASSWORD || '',
  database: process.env.MYSQL_DATABASE || 'fieldproof',
};
const AUTH_SECRET = process.env.AUTH_SECRET || 'fieldproof-dev-secret-change-me';

const DDL = [
  `CREATE TABLE IF NOT EXISTS profiles (id VARCHAR(64) PRIMARY KEY, display_name VARCHAR(255), email VARCHAR(255), role VARCHAR(32), is_demo TINYINT(1), created_at DATETIME(3))`,
  `CREATE TABLE IF NOT EXISTS app_users (id VARCHAR(64) PRIMARY KEY, email VARCHAR(255) NOT NULL UNIQUE, password_hash TEXT, display_name VARCHAR(255), created_at DATETIME(3))`,
  `CREATE TABLE IF NOT EXISTS projects (id VARCHAR(64) PRIMARY KEY, name VARCHAR(255), slug VARCHAR(128), description TEXT, steward VARCHAR(255), importance DOUBLE, region_codes JSON, boundary JSON, sampling_start VARCHAR(32), sampling_end VARCHAR(32), rules JSON, rules_version INT, created_at DATETIME(3))`,
  `CREATE TABLE IF NOT EXISTS taxa (id INT PRIMARY KEY, scientific_name VARCHAR(255), common_name VARCHAR(255), taxon_group VARCHAR(128), regions JSON, active_months JSON, rarity VARCHAR(64), notes TEXT, reference_source TEXT)`,
  `CREATE TABLE IF NOT EXISTS regions (code VARCHAR(64) PRIMARY KEY, name VARCHAR(255), kind VARCHAR(64), polygon JSON)`,
  `CREATE TABLE IF NOT EXISTS observations (id VARCHAR(64) PRIMARY KEY, project_id VARCHAR(64), observer_id VARCHAR(64), observer_handle VARCHAR(255), observer_name VARCHAR(255), taxon_id INT, species_text VARCHAR(255), lat DOUBLE, lng DOUBLE, uncertainty_m DOUBLE, observed_at DATETIME(3), uploaded_at DATETIME(3), created_at DATETIME(3), status VARCHAR(32), region_code VARCHAR(64), cover_url TEXT, evidence_count INT, dimensions JSON, flag_count INT, max_severity VARCHAR(16), group_key VARCHAR(64), priority_score DOUBLE, priority_breakdown JSON, last_reviewed_at DATETIME(3), latest_run_id VARCHAR(64), is_demo TINYINT(1), source VARCHAR(64), notes TEXT, raw_submission JSON)`,
  `CREATE TABLE IF NOT EXISTS evidence (id VARCHAR(64) PRIMARY KEY, observation_id VARCHAR(64), project_id VARCHAR(64), kind VARCHAR(64), url TEXT, storage_path TEXT, mime VARCHAR(128), width INT, height INT, bytes BIGINT, original_bytes BIGINT, client_resized TINYINT(1), sha256 VARCHAR(128), phash VARCHAR(128), dhash VARCHAR(128), source VARCHAR(64), caption VARCHAR(255), created_at DATETIME(3))`,
  `CREATE TABLE IF NOT EXISTS validation_runs (id VARCHAR(64) PRIMARY KEY, batch_id VARCHAR(64), project_id VARCHAR(64), observation_id VARCHAR(64), rules_version INT, rules_snapshot JSON, \`trigger\` VARCHAR(64), triggered_by VARCHAR(255), dimensions JSON, summary JSON, flag_count INT, created_at DATETIME(3))`,
  `CREATE TABLE IF NOT EXISTS flags (id VARCHAR(64) PRIMARY KEY, run_id VARCHAR(64), observation_id VARCHAR(64), code VARCHAR(64), category VARCHAR(64), severity VARCHAR(16), title VARCHAR(255), explanation TEXT, evidence_needed TEXT, details JSON, related_ids JSON, unusual TINYINT(1), created_at DATETIME(3))`,
  `CREATE TABLE IF NOT EXISTS review_events (id VARCHAR(64) PRIMARY KEY, observation_id VARCHAR(64), project_id VARCHAR(64), reviewer_id VARCHAR(64), reviewer_name VARCHAR(255), reviewer_role VARCHAR(32), decision VARCHAR(64), explanation TEXT, flag_codes JSON, run_id VARCHAR(64), created_at DATETIME(3))`,
  `CREATE TABLE IF NOT EXISTS audit_log (id VARCHAR(64) PRIMARY KEY, project_id VARCHAR(64), actor_id VARCHAR(64), actor_name VARCHAR(255), actor_role VARCHAR(32), action VARCHAR(128), entity_type VARCHAR(64), entity_id VARCHAR(64), details JSON, created_at DATETIME(3))`,
];

const JSON_COLS = {
  projects: new Set(['region_codes', 'boundary', 'rules']),
  taxa: new Set(['regions', 'active_months']),
  regions: new Set(['polygon']),
  observations: new Set(['dimensions', 'priority_breakdown', 'raw_submission']),
  validation_runs: new Set(['rules_snapshot', 'dimensions', 'summary']),
  flags: new Set(['details', 'related_ids']),
  review_events: new Set(['flag_codes']),
  audit_log: new Set(['details']),
};
const DT_COLS = new Set(['created_at', 'observed_at', 'uploaded_at', 'last_reviewed_at', 'updated_at']);
const BOOL_COLS = new Set(['is_demo', 'client_resized', 'unusual']);

const toMysqlDt = (v) => {
  const d = v instanceof Date ? v : new Date(v);
  if (Number.isNaN(d.getTime())) return v;
  return `${d.toISOString().slice(0, 19).replace('T', ' ')}.${String(d.getUTCMilliseconds()).padStart(3, '0')}`;
};

function conv(table, col, v) {
  if (v === null || v === undefined) return null;
  if (JSON_COLS[table]?.has(col) || (typeof v === 'object' && !(v instanceof Date))) return JSON.stringify(v);
  if (typeof v === 'boolean' || BOOL_COLS.has(col)) return v ? 1 : 0;
  if (v instanceof Date) return toMysqlDt(v);
  if (DT_COLS.has(col) && typeof v === 'string') return toMysqlDt(v);
  return v;
}

const qid = (c) => '`' + String(c).replace(/`/g, '') + '`';
const colList = (cols) =>
  String(cols).split(',').map((c) => c.trim()).filter(Boolean).map((c) => (c === '*' ? '*' : qid(c))).join(', ') || '*';

let pool = null;
let ready = null;

async function getPool() {
  if (pool) return pool;
  if (!ready) {
    ready = (async () => {
      const admin = await mysql.createConnection({ host: cfg.host, port: cfg.port, user: cfg.user, password: cfg.password });
      await admin.query(`CREATE DATABASE IF NOT EXISTS ${qid(cfg.database)} CHARACTER SET utf8mb4`);
      await admin.end();
      pool = mysql.createPool({ ...cfg, dateStrings: true, connectionLimit: 5, multipleStatements: false });
      for (const ddl of DDL) await pool.query(ddl);
      return pool;
    })();
  }
  return ready;
}

export async function pingDb() {
  const p = await getPool();
  await p.query('SELECT 1');
  return { database: cfg.database, host: cfg.host, port: cfg.port, user: cfg.user };
}

async function run(table, sql, params) {
  const p = await getPool();
  try {
    return await p.query(sql, params);
  } catch (e) {
    // Resilience for the temp shim: auto-add a missing column once and retry.
    const m = e.code === 'ER_BAD_FIELD_ERROR' && /Unknown column '([^']+)'/.exec(e.message);
    if (m) {
      await p.query(`ALTER TABLE ${qid(table)} ADD COLUMN ${qid(m[1])} TEXT`);
      return p.query(sql, params);
    }
    throw e;
  }
}

// ---------- HMAC JWT + scrypt passwords (replaces Supabase Auth) ----------
const b64u = (buf) => Buffer.from(buf).toString('base64url');

export function signToken(user) {
  const head = b64u(JSON.stringify({ alg: 'HS256', typ: 'JWT' }));
  const body = b64u(JSON.stringify({ sub: user.id, email: user.email, exp: Math.floor(Date.now() / 1000) + 7 * 86400 }));
  const sig = crypto.createHmac('sha256', AUTH_SECRET).update(`${head}.${body}`).digest('base64url');
  return `${head}.${body}.${sig}`;
}

export function verifyToken(token) {
  try {
    const [head, body, sig] = String(token || '').split('.');
    if (!head || !body || !sig) return null;
    const expect = crypto.createHmac('sha256', AUTH_SECRET).update(`${head}.${body}`).digest('base64url');
    if (!crypto.timingSafeEqual(Buffer.from(sig), Buffer.from(expect))) return null;
    const payload = JSON.parse(Buffer.from(body, 'base64url').toString());
    if (!payload.exp || payload.exp < Math.floor(Date.now() / 1000)) return null;
    return payload;
  } catch {
    return null;
  }
}

export function hashPassword(password) {
  const salt = crypto.randomBytes(16).toString('hex');
  return `scrypt:${salt}:${crypto.scryptSync(String(password), salt, 64).toString('hex')}`;
}

export function verifyPassword(password, stored) {
  try {
    const [, salt, hash] = String(stored || '').split(':');
    if (!salt || !hash) return false;
    const got = crypto.scryptSync(String(password), salt, 64);
    return crypto.timingSafeEqual(got, Buffer.from(hash, 'hex'));
  } catch {
    return false;
  }
}

async function findAppUser(where, val) {
  const [rows] = await run('app_users', `SELECT * FROM app_users WHERE ${qid(where)} = ? LIMIT 1`, [val]);
  return rows[0] || null;
}

export { findAppUser };

// ---------- Query builder ----------
class QB {
  constructor(table) {
    this.t = table;
    this._op = 'select';
    this._cols = '*';
    this._conds = [];
    this._order = [];
    this._limit = null;
    this._count = false;
    this._head = false;
    this._rows = null;
    this._patch = null;
    this._returning = false;
  }
  select(cols = '*', opts = {}) {
    if (this._op === 'select') {
      this._cols = cols;
      if (opts.count) this._count = true;
      if (opts.head) this._head = true;
    } else this._returning = true;
    return this;
  }
  _cond(sql, params) { this._conds.push({ sql, params }); return this; }
  eq(c, v) { return this._cond(`${qid(c)} = ?`, [conv(this.t, c, v)]); }
  neq(c, v) { return this._cond(`${qid(c)} <> ?`, [conv(this.t, c, v)]); }
  gt(c, v) { return this._cond(`${qid(c)} > ?`, [conv(this.t, c, v)]); }
  gte(c, v) { return this._cond(`${qid(c)} >= ?`, [conv(this.t, c, v)]); }
  lt(c, v) { return this._cond(`${qid(c)} < ?`, [conv(this.t, c, v)]); }
  lte(c, v) { return this._cond(`${qid(c)} <= ?`, [conv(this.t, c, v)]); }
  like(c, v) { return this._cond(`${qid(c)} LIKE ?`, [String(v)]); }
  is(c, v) { return v == null ? this._cond(`${qid(c)} IS NULL`, []) : this.eq(c, v); }
  in(c, vals) {
    const arr = Array.isArray(vals) ? vals : [vals];
    if (!arr.length) return this._cond('1 = 0', []);
    return this._cond(`${qid(c)} IN (${arr.map(() => '?').join(',')})`, arr.map((v) => conv(this.t, c, v)));
  }
  order(c, { ascending = true } = {}) { this._order.push(`${qid(c)} ${ascending ? 'ASC' : 'DESC'}`); return this; }
  limit(n) { this._limit = Number(n); return this; }
  range(from, to) { this._limit = Number(to) - Number(from) + 1; return this; }
  insert(rows) { this._op = 'insert'; this._rows = rows; return this; }
  update(patch) { this._op = 'update'; this._patch = patch; return this; }
  delete() { this._op = 'delete'; return this; }
  single() { return this._exec('single'); }
  maybeSingle() { return this._exec('maybe'); }
  then(onF, onR) { return this._exec().then(onF, onR); }
  catch(onR) { return this._exec().catch(onR); }
  finally(onF) { return this._exec().finally(onF); }

  _where() {
    return {
      sql: this._conds.length ? ` WHERE ${this._conds.map((c) => c.sql).join(' AND ')}` : '',
      params: this._conds.flatMap((c) => c.params),
    };
  }
  _finish(rows, mode) {
    if (this._count && this._head) return { data: null, count: rows[0]?.c ?? 0, error: null };
    if (mode === 'single') {
      return rows.length === 1
        ? { data: rows[0], error: null }
        : { data: null, error: { message: `JSON object requested, ${rows.length} rows returned`, code: 'PGRST116' } };
    }
    if (mode === 'maybe') return { data: rows[0] || null, error: null };
    const out = { data: rows, error: null };
    if (this._count) out.count = rows.length;
    return out;
  }
  async _exec(mode) {
    try {
      const { sql, params } = this._where();
      if (this._op === 'select') {
        if (this._count && this._head) {
          const [rows] = await run(this.t, `SELECT COUNT(*) AS c FROM ${qid(this.t)}${sql}`, params);
          return this._finish(rows, mode);
        }
        let q = `SELECT ${colList(this._cols)} FROM ${qid(this.t)}${sql}`;
        if (this._order.length) q += ` ORDER BY ${this._order.join(', ')}`;
        if (this._limit != null) q += ` LIMIT ${Math.max(0, Math.floor(this._limit))}`;
        const [rows] = await run(this.t, q, params);
        return this._finish(rows, mode);
      }
      if (this._op === 'insert') {
        const rowsArr = Array.isArray(this._rows) ? this._rows : [this._rows];
        if (rowsArr.length) {
          const cols = [...new Set(rowsArr.flatMap((r) => Object.keys(r)))];
          const sqlIns = `INSERT INTO ${qid(this.t)} (${cols.map(qid).join(',')}) VALUES ${rowsArr.map(() => `(${cols.map(() => '?').join(',')})`).join(',')}`;
          const ps = rowsArr.flatMap((r) => cols.map((c) => conv(this.t, c, r[c])));
          await run(this.t, sqlIns, ps);
        }
        if (!this._returning) return { data: null, error: null };
        const ids = rowsArr.map((r) => r.id ?? r.code).filter((v) => v !== undefined);
        const pk = this.t === 'regions' ? 'code' : this.t === 'taxa' ? 'id' : 'id';
        const [fresh] = ids.length
          ? await run(this.t, `SELECT * FROM ${qid(this.t)} WHERE ${qid(pk)} IN (${ids.map(() => '?').join(',')})`, ids)
          : [[]];
        return this._finish(fresh, mode);
      }
      if (this._op === 'update') {
        const cols = Object.keys(this._patch || {});
        const setSql = cols.map((c) => `${qid(c)} = ?`).join(', ');
        const setParams = cols.map((c) => conv(this.t, c, this._patch[c]));
        await run(this.t, `UPDATE ${qid(this.t)} SET ${setSql}${sql}`, [...setParams, ...params]);
        if (!this._returning) return { data: null, error: null };
        const [fresh] = await run(this.t, `SELECT * FROM ${qid(this.t)}${sql}`, params);
        return this._finish(fresh, mode);
      }
      // delete
      await run(this.t, `DELETE FROM ${qid(this.t)}${sql}`, params);
      return { data: null, error: null };
    } catch (e) {
      return { data: null, error: { message: e.message, code: e.code || 'MYSQL_ERROR' } };
    }
  }
}

const auth = {
  async getUser(token) {
    const payload = verifyToken(token);
    if (!payload) return { data: { user: null }, error: { message: 'Invalid or expired token' } };
    try {
      const u = await findAppUser('id', payload.sub);
      if (!u) return { data: { user: null }, error: { message: 'User not found' } };
      return { data: { user: { id: u.id, email: u.email, user_metadata: { full_name: u.display_name } } }, error: null };
    } catch (e) {
      return { data: { user: null }, error: { message: e.message } };
    }
  },
  admin: {
    async createUser({ email, password, user_metadata } = {}) {
      try {
        const id = crypto.randomUUID();
        await run('app_users', `INSERT INTO app_users (id,email,password_hash,display_name,created_at) VALUES (?,?,?,?,?)`,
          [id, email, hashPassword(password), user_metadata?.full_name || String(email).split('@')[0], toMysqlDt(new Date())]);
        return { data: { user: { id, email } }, error: null };
      } catch (e) {
        return { data: null, error: { message: e.message } };
      }
    },
    async listUsers() {
      try {
        const [rows] = await run('app_users', `SELECT id,email,display_name FROM app_users`, []);
        return { data: { users: rows.map((r) => ({ id: r.id, email: r.email })) }, error: null };
      } catch (e) {
        return { data: { users: [] }, error: { message: e.message } };
      }
    },
  },
};

const storage = {
  from(bucket) {
    const safe = String(bucket).replace(/[^a-zA-Z0-9_-]/g, '');
    return {
      async upload(pth, buf) {
        try {
          const clean = String(pth).split('/').filter((s) => s && s !== '.' && s !== '..').join('/');
          const dir = path.join(process.cwd(), 'public', 'uploads', safe, path.dirname(clean));
          await fs.mkdir(dir, { recursive: true });
          await fs.writeFile(path.join(dir, path.basename(clean)), buf);
          return { data: { path: clean }, error: null };
        } catch (e) {
          return { data: null, error: { message: e.message } };
        }
      },
      getPublicUrl(pth) {
        return { data: { publicUrl: `/uploads/${safe}/${pth}` } };
      },
    };
  },
  async getBucket(name) {
    try { await getPool(); return { data: { id: name }, error: null }; }
    catch (e) { return { data: null, error: { message: e.message } }; }
  },
};

const supabase = {
  from: (table) => new QB(table),
  auth,
  storage,
};

export default supabase;

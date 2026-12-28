import supabase from './db-client.js';
import { cors, guard, sendJson } from './_lib/auth.js';
import { getSharp } from './_lib/hash.js';

// Integration status is static per deployment; probe it at most once every 5 minutes per warm instance.
let integrationsCache = null;

export default async function handler(req, res) {
  if (cors(req, res)) return;
  try {
    const actor = await guard(req, res);
    if (!actor) return;
    const fresh = integrationsCache && integrationsCache.exp > Date.now();
    const [taxa, regions, bucket] = await Promise.all([
      supabase.from('taxa').select('*').order('common_name', { ascending: true }),
      supabase.from('regions').select('*'),
      fresh ? Promise.resolve(integrationsCache.bucket) : supabase.storage.getBucket('evidence'),
    ]);
    if (taxa.error) throw taxa.error;
    const sharp = await getSharp();
    if (!fresh) integrationsCache = { bucket, exp: Date.now() + 300_000 };
    const integrations = [
      { key: 'db', label: 'Database', status: 'substituted', detail: 'Supabase Postgres replaces MongoDB in this deployment. Spatial work uses indexed lat/lng columns with Haversine and point-in-polygon checks in the engine; no PostGIS or 2dsphere index is configured.' },
      { key: 'api', label: 'API runtime', status: 'substituted', detail: 'Vercel serverless functions replace the long-running Express server.' },
      { key: 'auth', label: 'Authentication', status: 'active', detail: 'Supabase Auth (email + password, Google). Tokens are verified server-side on every API call and roles are enforced from the profiles table.' },
      { key: 'storage', label: 'Object storage', status: bucket.error ? 'unavailable' : 'active', detail: bucket.error ? 'Evidence bucket not reachable; uploads would fail.' : 'Supabase Storage bucket "evidence" fills the Cloudinary role. Raw uploads are stored unmodified.' },
      { key: 'hash', label: 'Image hashing (Sharp)', status: sharp ? 'active' : 'unavailable', detail: sharp ? 'Sharp computes SHA-256, pHash (DCT) and dHash for every upload.' : 'Sharp failed to load in this runtime; only byte-hash duplicate detection is available.' },
      { key: 'live', label: 'Live updates', status: 'substituted', detail: 'Supabase Realtime subscriptions with a 20-second polling fallback replace Socket.IO.' },
      { key: 'queue', label: 'Background jobs (BullMQ + Redis)', status: 'unavailable', detail: 'No Redis is provisioned. Validation runs synchronously inside the request, which suits hundreds of records, not large-scale ingestion.' },
      { key: 'ai', label: 'Automatic species identification', status: 'unavailable', detail: 'Deliberately not built. FieldProof checks evidence consistency; it never claims biological identification confidence.' },
    ];
    return sendJson(req, res, { taxa: taxa.data, regions: regions.data || [], integrations });
  } catch (err) {
    console.error('reference error', err);
    res.status(500).json({ error: err.message });
  }
}

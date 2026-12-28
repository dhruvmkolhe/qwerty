import supabase from './db-client.js';
import { cors, guard, audit, actorFields, uid, sendJson } from './_lib/auth.js';
import { analyzeImage } from './_lib/hash.js';
import { runValidation } from './_lib/pipeline.js';

export const config = { api: { bodyParser: { sizeLimit: '4mb' } } };

const LIST_COLS = 'id,project_id,observer_handle,observer_name,taxon_id,species_text,lat,lng,uncertainty_m,observed_at,uploaded_at,status,region_code,cover_url,evidence_count,dimensions,flag_count,max_severity,group_key,priority_score,priority_breakdown,last_reviewed_at,latest_run_id,is_demo,source';

// List rows only need dimension *states*; the full checklists and score breakdown live on the detail endpoint (about 3.5x smaller payload).
const slim = (o) => {
  const { priority_breakdown: _pb, dimensions, ...rest } = o;
  const d = {};
  for (const k of Object.keys(dimensions || {})) d[k] = { state: dimensions[k]?.state };
  return { ...rest, dimensions: dimensions ? d : null };
};

export default async function handler(req, res) {
  if (cors(req, res)) return;
  try {
    const actor = await guard(req, res);
    if (!actor) return;

    if (req.method === 'GET' && req.query.id) {
      const id = String(req.query.id);
      const { data: obs, error } = await supabase.from('observations').select('*').eq('id', id).maybeSingle();
      if (error) throw error;
      if (!obs) return res.status(404).json({ error: 'Observation not found' });
      const [project, taxon, evidence, runs, flags, reviews, auditRows] = await Promise.all([
        supabase.from('projects').select('*').eq('id', obs.project_id).single(),
        obs.taxon_id != null ? supabase.from('taxa').select('*').eq('id', obs.taxon_id).maybeSingle() : Promise.resolve({ data: null }),
        supabase.from('evidence').select('*').eq('observation_id', id).order('created_at', { ascending: true }),
        supabase.from('validation_runs').select('*').eq('observation_id', id).order('created_at', { ascending: false }),
        supabase.from('flags').select('*').eq('observation_id', id).order('created_at', { ascending: false }),
        supabase.from('review_events').select('*').eq('observation_id', id).order('created_at', { ascending: true }),
        supabase.from('audit_log').select('*').eq('entity_id', id).order('created_at', { ascending: false }).limit(50),
      ]);
      const flagsByRun = {};
      for (const f of flags.data || []) (flagsByRun[f.run_id] ||= []).push(f);
      const runList = (runs.data || []).map((r) => ({ ...r, flags: flagsByRun[r.id] || [] }));
      const latest = runList.find((r) => r.id === obs.latest_run_id) || runList[0] || null;
      const relatedIds = [...new Set([
        ...(latest?.summary?.supporting?.duplicates || []).map((x) => x.id),
        ...(latest?.summary?.supporting?.repeat_entries || []).map((x) => x.id),
        ...(latest?.summary?.supporting?.corroborating || []).map((x) => x.id),
      ])].slice(0, 30);
      let related = [];
      let relatedEvidence = [];
      if (relatedIds.length) {
        const [ro, re] = await Promise.all([
          supabase.from('observations').select(LIST_COLS).in('id', relatedIds),
          supabase.from('evidence').select('id,observation_id,url,phash,dhash,sha256,width,height').in('observation_id', relatedIds),
        ]);
        related = (ro.data || []).map(slim);
        relatedEvidence = re.data || [];
      }
      return res.status(200).json({ observation: obs, project: project.data, taxon: taxon.data, evidence: evidence.data || [], runs: runList, latest_run: latest, reviews: reviews.data || [], audit: auditRows.data || [], related, related_evidence: relatedEvidence });
    }

    if (req.method === 'GET') {
      let q = supabase.from('observations').select(LIST_COLS).order('observed_at', { ascending: false }).limit(2000);
      if (req.query.project_id) q = q.eq('project_id', String(req.query.project_id));
      const { data, error } = await q;
      if (error) throw error;
      return sendJson(req, res, data.map(slim));
    }

    if (req.method === 'POST') {
      const b = req.body || {};
      const lat = Number(b.lat), lng = Number(b.lng);
      if (!b.project_id) return res.status(400).json({ error: 'Choose a project.' });
      if (b.lat === '' || b.lng === '' || b.lat == null || b.lng == null || !Number.isFinite(lat) || !Number.isFinite(lng)) return res.status(400).json({ error: 'Latitude and longitude must be numbers.' });
      const observedAt = new Date(b.observed_at);
      if (Number.isNaN(observedAt.getTime())) return res.status(400).json({ error: 'A valid observation date and time is required.' });
      if (!b.taxon_id && !String(b.species_text || '').trim()) return res.status(400).json({ error: 'Choose a species, or type the name you believe it to be.' });
      const images = Array.isArray(b.images) ? b.images.slice(0, 3) : [];
      const unc = b.uncertainty_m === '' || b.uncertainty_m == null ? null : Number(b.uncertainty_m);
      const id = uid('OBS');
      const nowIso = new Date().toISOString();

      const evidenceRows = [];
      for (let i = 0; i < images.length; i++) {
        const img = images[i];
        const buf = Buffer.from(String(img.base64 || ''), 'base64');
        if (!buf.length) continue;
        const a = await analyzeImage(buf);
        const ext = (img.content_type || 'image/jpeg').split('/')[1]?.replace('jpeg', 'jpg') || 'jpg';
        const path = `${id}/${i + 1}-${a.sha256.slice(0, 12)}.${ext}`;
        const up = await supabase.storage.from('evidence').upload(path, buf, { contentType: img.content_type || 'image/jpeg', upsert: false });
        if (up.error) throw new Error(`Image storage failed: ${up.error.message}`);
        const { data: pub } = supabase.storage.from('evidence').getPublicUrl(path);
        evidenceRows.push({
          id: uid('EVD'), observation_id: id, project_id: b.project_id, kind: 'photo', url: pub.publicUrl, storage_path: path, mime: img.content_type || 'image/jpeg',
          width: a.width || null, height: a.height || null, bytes: buf.length, original_bytes: img.original_bytes || buf.length, client_resized: !!img.client_resized,
          sha256: a.sha256, phash: a.phash || null, dhash: a.dhash || null, source: 'upload', caption: String(img.filename || '').slice(0, 160), created_at: nowIso,
        });
      }

      const raw = { lat: b.lat, lng: b.lng, uncertainty_m: b.uncertainty_m ?? null, observed_at: b.observed_at, taxon_id: b.taxon_id ?? null, species_text: b.species_text ?? null, notes: b.notes ?? null, project_id: b.project_id, image_files: images.map((i) => ({ filename: i.filename, original_bytes: i.original_bytes, client_resized: !!i.client_resized })), submitted_by: actor.id, submitted_at: nowIso };
      const row = {
        id, project_id: b.project_id, observer_id: actor.id, observer_handle: actor.id, observer_name: actor.display_name,
        taxon_id: b.taxon_id ? Number(b.taxon_id) : null, species_text: b.taxon_id ? null : String(b.species_text).trim().slice(0, 120),
        lat, lng, uncertainty_m: Number.isFinite(unc) ? unc : null, observed_at: observedAt.toISOString(), uploaded_at: nowIso,
        notes: String(b.notes || '').slice(0, 2000), status: 'pending', cover_url: evidenceRows[0]?.url || null, evidence_count: evidenceRows.length,
        source: 'web_form', is_demo: false, raw_submission: raw, created_at: nowIso,
      };
      const { error } = await supabase.from('observations').insert(row);
      if (error) throw error;
      if (evidenceRows.length) {
        const { error: ee } = await supabase.from('evidence').insert(evidenceRows);
        if (ee) throw ee;
      }
      await audit({ project_id: b.project_id, ...actorFields(actor), action: 'observation.submitted', entity_type: 'observation', entity_id: id, details: { images: evidenceRows.length, hashes: evidenceRows.map((e) => e.phash) } });
      const run = await runValidation({ projectId: b.project_id, observationIds: [id], trigger: 'ingest', actor: { display_name: 'FieldProof ingest', role: 'system' } });
      const r = run.results[id];
      return res.status(201).json({ id, group_key: r.group_key, flags: r.flags.map((f) => ({ code: f.code, severity: f.severity, title: f.title })) });
    }
    res.status(405).json({ error: 'Method not allowed' });
  } catch (err) {
    console.error('observations error', err);
    res.status(500).json({ error: err.message });
  }
}

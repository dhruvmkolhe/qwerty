import { useEffect, useMemo, useRef, useState } from 'react';
import { Link } from 'react-router-dom';
import { AnimatePresence, motion } from 'framer-motion';
import { Check, Crosshair, ImagePlus, Loader2, X } from 'lucide-react';
import { api } from '../lib/api';
import { useData } from '../contexts/DataContext';
import { Btn, Eyebrow, PageHeader, Panel, SeverityTag, cx } from '../components/ui';
import { MiniMap } from '../components/MapKit';
import { GROUPS } from '../lib/meta';
import { validCoord } from '../lib/format';
import type { Severity } from '../lib/types';

interface Prepared { base64: string; content_type: string; filename: string; original_bytes: number; client_resized: boolean; preview: string }

const fileToBase64 = (f: Blob) => new Promise<string>((res, rej) => { const r = new FileReader(); r.onload = () => res(String(r.result).split(',')[1] || ''); r.onerror = () => rej(new Error('Could not read file')); r.readAsDataURL(f); });

async function prepare(file: File): Promise<Prepared> {
  const preview = URL.createObjectURL(file);
  if (file.size <= 900_000 && /^image\/(jpeg|png|webp)$/.test(file.type)) return { base64: await fileToBase64(file), content_type: file.type, filename: file.name, original_bytes: file.size, client_resized: false, preview };
  const bmp = await createImageBitmap(file);
  const scale = Math.min(1, 1600 / Math.max(bmp.width, bmp.height));
  const c = document.createElement('canvas');
  c.width = Math.round(bmp.width * scale); c.height = Math.round(bmp.height * scale);
  c.getContext('2d')!.drawImage(bmp, 0, 0, c.width, c.height);
  bmp.close();
  const blob: Blob = await new Promise((res, rej) => c.toBlob((b) => (b ? res(b) : rej(new Error('Could not compress image'))), 'image/jpeg', 0.82));
  return { base64: await fileToBase64(blob), content_type: 'image/jpeg', filename: file.name, original_bytes: file.size, client_resized: true, preview };
}

const STAGES = ['Storing the raw evidence', 'Fingerprinting images (SHA-256, pHash, dHash)', 'Checking coordinates, boundary and region', 'Comparing against existing records for duplicates', 'Checking timing, season and species range', 'Searching for independent corroboration', 'Assigning a review group'];

const localNow = () => { const d = new Date(); d.setMinutes(d.getMinutes() - d.getTimezoneOffset()); return d.toISOString().slice(0, 16); };

export default function Submit() {
  const { projects, project, taxa, refresh, announce } = useData();
  const [projectId, setProjectId] = useState(project?.id || projects[0]?.id || '');
  const [taxonId, setTaxonId] = useState('');
  const [speciesText, setSpeciesText] = useState('');
  const [lat, setLat] = useState('');
  const [lng, setLng] = useState('');
  const [unc, setUnc] = useState('');
  const [when, setWhen] = useState(localNow());
  const [notes, setNotes] = useState('');
  const [files, setFiles] = useState<Prepared[]>([]);
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [phase, setPhase] = useState<'form' | 'working' | 'done'>('form');
  const [stage, setStage] = useState(0);
  const [result, setResult] = useState<{ id: string; group_key: string; flags: { code: string; severity: Severity; title: string }[] } | null>(null);
  const [fail, setFail] = useState<string | null>(null);
  const [locating, setLocating] = useState(false);
  const fileInput = useRef<HTMLInputElement>(null);
  const timer = useRef<ReturnType<typeof setInterval> | null>(null);

  const filesRef = useRef<Prepared[]>([]);
  filesRef.current = files;
  useEffect(() => () => { if (timer.current) clearInterval(timer.current); filesRef.current.forEach((f) => URL.revokeObjectURL(f.preview)); }, []);
  const proj = projects.find((p) => p.id === projectId);
  const groups = useMemo(() => { const m: Record<string, typeof taxa> = {}; for (const t of taxa) (m[t.taxon_group] ||= []).push(t); return m; }, [taxa]);
  const point = validCoord(+lat, +lng) && lat !== '' && lng !== '' ? { lat: +lat, lng: +lng } : null;

  const addFiles = async (list: FileList | null) => {
    if (!list) return;
    const room = 3 - files.length;
    const picked = [...list].filter((f) => f.type.startsWith('image/')).slice(0, room);
    try { const prepped = await Promise.all(picked.map(prepare)); setFiles((f) => [...f, ...prepped]); setErrors((e) => ({ ...e, files: '' })); } catch (e) { setErrors((x) => ({ ...x, files: e instanceof Error ? e.message : 'Could not process image' })); }
  };

  const locate = () => {
    if (!navigator.geolocation) return setErrors((e) => ({ ...e, lat: 'This browser cannot share its location. Click the map or type coordinates.' }));
    setLocating(true);
    navigator.geolocation.getCurrentPosition((p) => { setLat(p.coords.latitude.toFixed(5)); setLng(p.coords.longitude.toFixed(5)); setUnc(String(Math.round(p.coords.accuracy))); setLocating(false); setErrors((e) => ({ ...e, lat: '', lng: '' })); }, () => { setLocating(false); setErrors((e) => ({ ...e, lat: 'Location permission was denied. Click the map or type coordinates.' })); }, { enableHighAccuracy: true, timeout: 12000 });
  };

  const validate = () => {
    const e: Record<string, string> = {};
    if (!projectId) e.project = 'Choose a project.';
    if (!taxonId && !speciesText.trim()) e.taxon = 'Choose a species from the list, or type the name you believe it to be.';
    if (lat === '' || Number.isNaN(+lat)) e.lat = 'Latitude is required (e.g. 47.6605).'; else if (Math.abs(+lat) > 90) e.lat = 'Latitude must be between -90 and 90. Did you swap latitude and longitude?';
    if (lng === '' || Number.isNaN(+lng)) e.lng = 'Longitude is required (e.g. -122.4170).'; else if (Math.abs(+lng) > 180) e.lng = 'Longitude must be between -180 and 180.';
    if (unc !== '' && (Number.isNaN(+unc) || +unc < 0)) e.unc = 'Uncertainty must be a positive number of metres.';
    if (!when || Number.isNaN(Date.parse(when))) e.when = 'Enter when you saw it.'; else if (Date.parse(when) > Date.now() + 15 * 60000) e.when = 'That time is in the future. Check the date and year.';
    setErrors(e);
    return Object.keys(e).length === 0;
  };

  const submit = async (ev: React.FormEvent) => {
    ev.preventDefault();
    if (!validate()) return;
    setPhase('working'); setStage(0); setFail(null);
    timer.current = setInterval(() => setStage((s) => Math.min(s + 1, STAGES.length - 1)), 650);
    try {
      const r = await api<NonNullable<typeof result>>('/api/observations', { method: 'POST', body: { project_id: projectId, taxon_id: taxonId ? Number(taxonId) : null, species_text: taxonId ? null : speciesText, lat: +lat, lng: +lng, uncertainty_m: unc === '' ? null : +unc, observed_at: new Date(when).toISOString(), notes, images: files.map(({ preview: _p, ...f }) => f) } });
      if (timer.current) clearInterval(timer.current);
      setStage(STAGES.length);
      setResult(r);
      announce({ kind: 'new', text: `New observation ${r.id} submitted and validated`, obsId: r.id });
      refresh();
      setTimeout(() => setPhase('done'), 700);
    } catch (e) {
      if (timer.current) clearInterval(timer.current);
      setFail(e instanceof Error ? e.message : 'Submission failed');
      setPhase('form');
    }
  };

  const reset = () => { files.forEach((f) => URL.revokeObjectURL(f.preview)); setFiles([]); setNotes(''); setTaxonId(''); setSpeciesText(''); setLat(''); setLng(''); setUnc(''); setWhen(localNow()); setResult(null); setPhase('form'); setErrors({}); };
  const Err = ({ k }: { k: string }) => (errors[k] ? <div className="text-coral text-[12.5px] mt-1.5">{errors[k]}</div> : null);

  if (phase !== 'form') {
    return (
      <div className="max-w-2xl mx-auto">
        <PageHeader eyebrow="Submission" title={phase === 'done' ? 'Validated and queued for review' : 'Validating your observation'} />
        <Panel className="p-6">
          <div className="space-y-3">
            {STAGES.map((s, i) => (
              <motion.div key={s} initial={{ opacity: 0, x: -10 }} animate={{ opacity: i <= stage ? 1 : 0.3, x: 0 }} transition={{ delay: i * 0.06 }} className="flex items-center gap-3 text-[13.5px]">
                <span className={cx('size-5 rounded-full grid place-items-center border', i < stage ? 'bg-lime border-lime text-ink' : i === stage ? 'border-lime' : 'border-line-strong')}>{i < stage ? <Check className="size-3" /> : i === stage ? <Loader2 className="size-3 animate-spin text-lime" /> : null}</span>{s}
              </motion.div>
            ))}
          </div>
          {phase === 'done' && result && (
            <motion.div initial={{ opacity: 0, y: 12 }} animate={{ opacity: 1, y: 0 }} className="mt-7 pt-6 border-t hairline">
              <div className="flex items-center justify-between gap-3 flex-wrap"><div><Eyebrow>Record</Eyebrow><div className="mono text-lg text-lime">{result.id}</div></div><span className="text-[12.5px] px-3 py-1 rounded-full border" style={{ color: GROUPS[result.group_key]?.color, borderColor: `${GROUPS[result.group_key]?.color}55` }}>Review group: {GROUPS[result.group_key]?.label}</span></div>
              <div className="mt-5"><Eyebrow>What the checks found</Eyebrow>
                {result.flags.filter((f) => f.severity !== 'info').length === 0 ? <p className="text-[13.5px] text-muted mt-2">No flags. It still goes to a human reviewer; clean checks are not a verification.</p> : <ul className="mt-3 space-y-2">{result.flags.filter((f) => f.severity !== 'info').map((f) => <li key={f.code} className="flex items-center gap-3 text-[13.5px]"><SeverityTag severity={f.severity} />{f.title}</li>)}</ul>}
              </div>
              <p className="text-[12.5px] text-faint mt-4">Flags are signals for the reviewer, not rejections. Open the inspector to see why each was raised and what evidence could resolve it.</p>
              <div className="flex gap-2 mt-6"><Link to={`/inspect/${result.id}`}><Btn variant="primary">Inspect the evidence</Btn></Link><Btn onClick={reset}>Submit another</Btn></div>
            </motion.div>
          )}
        </Panel>
      </div>
    );
  }

  return (
    <div>
      <PageHeader eyebrow="Evidence intake" title="Submit an observation" sub="Photographs, species, place, time and notes are stored exactly as submitted. Validation runs immediately and flags anything a reviewer should look at." />
      <form onSubmit={submit} noValidate className="grid xl:grid-cols-[minmax(0,1fr)_minmax(0,1fr)] gap-6">
        <div className="space-y-5">
          <Panel className="p-5 space-y-4">
            <div className="grid sm:grid-cols-2 gap-4">
              <div><label className="eyebrow block mb-1.5">Project</label><select className="field" value={projectId} onChange={(e) => setProjectId(e.target.value)}>{projects.map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}</select><Err k="project" /></div>
              <div><label className="eyebrow block mb-1.5">Species</label>
                <select className="field" value={taxonId} onChange={(e) => setTaxonId(e.target.value)}><option value="">Not in the list…</option>{Object.entries(groups).map(([g, ts]) => <optgroup key={g} label={g}>{ts.map((t) => <option key={t.id} value={t.id}>{t.common_name}</option>)}</optgroup>)}</select>
                {!taxonId && <input className="field mt-2" placeholder="Name you believe it is" value={speciesText} onChange={(e) => setSpeciesText(e.target.value)} />}
                <Err k="taxon" />
              </div>
            </div>
            <div className="grid sm:grid-cols-2 gap-4">
              <div><label className="eyebrow block mb-1.5">Observed (your local time)</label><input type="datetime-local" className="field mono text-[13px]" value={when} onChange={(e) => setWhen(e.target.value)} /><Err k="when" /></div>
              <div><label className="eyebrow block mb-1.5">Location uncertainty (metres)</label><input className="field mono" inputMode="decimal" placeholder="e.g. 25" value={unc} onChange={(e) => setUnc(e.target.value)} /><div className="text-[11.5px] text-faint mt-1">How far off could the point be? Projects set their own limit{proj ? ` (${proj.rules?.location?.max_uncertainty_m} m here)` : ''}.</div><Err k="unc" /></div>
            </div>
            <div><label className="eyebrow block mb-1.5">Notes</label><textarea className="field" rows={3} value={notes} onChange={(e) => setNotes(e.target.value)} placeholder="Behaviour, habitat, count, anything that helps a reviewer" /></div>
          </Panel>

          <Panel className="p-5">
            <div className="flex items-center justify-between mb-3"><Eyebrow>Photographs ({files.length}/3)</Eyebrow>{files.some((f) => f.client_resized) && <span className="text-[11px] text-muted">large files are downscaled in your browser; the original size is recorded</span>}</div>
            <div className="flex gap-3 flex-wrap">
              {files.map((f, i) => (
                <div key={i} className="relative size-24 rounded-lg overflow-hidden border border-line-strong"><img src={f.preview} alt="" className="size-full object-cover" /><button type="button" onClick={() => setFiles((x) => { URL.revokeObjectURL(x[i]?.preview); return x.filter((_, j) => j !== i); })} className="absolute top-1 right-1 size-5 rounded-full bg-black/70 grid place-items-center cursor-pointer"><X className="size-3" /></button></div>
              ))}
              {files.length < 3 && <button type="button" onClick={() => fileInput.current?.click()} className="size-24 rounded-lg border border-dashed border-line-strong text-muted hover:text-lime hover:border-lime/50 grid place-items-center cursor-pointer"><div className="text-center"><ImagePlus className="size-5 mx-auto" /><div className="text-[11px] mt-1">Add photo</div></div></button>}
            </div>
            <input ref={fileInput} type="file" accept="image/jpeg,image/png,image/webp" multiple hidden onChange={(e) => { addFiles(e.target.files); e.target.value = ''; }} />
            <Err k="files" />
            <p className="text-[12px] text-faint mt-3">A record without a photo is accepted but flagged. FieldProof never identifies the species from the image; a human does.</p>
          </Panel>
        </div>

        <div className="space-y-5">
          <Panel className="p-5">
            <div className="flex items-center justify-between mb-3"><Eyebrow>Location</Eyebrow><Btn type="button" size="sm" onClick={locate} disabled={locating}>{locating ? <Loader2 className="size-3.5 animate-spin" /> : <Crosshair className="size-3.5" />}Use my location</Btn></div>
            <div className="grid grid-cols-2 gap-3 mb-3">
              <div><label className="eyebrow block mb-1.5">Latitude</label><input className="field mono" inputMode="decimal" placeholder="47.66050" value={lat} onChange={(e) => setLat(e.target.value)} /><Err k="lat" /></div>
              <div><label className="eyebrow block mb-1.5">Longitude</label><input className="field mono" inputMode="decimal" placeholder="-122.41700" value={lng} onChange={(e) => setLng(e.target.value)} /><Err k="lng" /></div>
            </div>
            <MiniMap point={point} uncertainty_m={unc !== '' && +unc > 0 ? +unc : null} boundary={proj?.boundary} onPick={(a, b) => { setLat(String(a)); setLng(String(b)); setErrors((e) => ({ ...e, lat: '', lng: '' })); }} height={320} />
            <p className="text-[12px] text-faint mt-2.5">Click the map to drop a pin. The dashed outline is the project boundary; points outside it are flagged for review, not rejected.</p>
          </Panel>
          {fail && <div className="text-coral text-[13.5px] border border-coral/40 bg-coral/8 rounded-xl px-4 py-3">{fail}</div>}
          <AnimatePresence><Btn variant="primary" type="submit" className="w-full py-3 text-[14.5px]">Submit and validate</Btn></AnimatePresence>
        </div>
      </form>
    </div>
  );
}

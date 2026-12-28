// FieldProof validation engine.
// Pure and deterministic: (observation, evidence, reference data, neighbours, rules) -> flags + separate dimensions.
// It never produces a single trust score or a biological confidence value, and never auto-rejects anything.
import { haversine, validCoord, ringOf, pointInRing, distanceToRingM, regionFor } from './geo.js';
import { hamming } from './hash.js';

export const SEV_RANK = { info: 0, low: 1, medium: 2, high: 3 };
export const DECISIVE = ['verified', 'rejected', 'disputed', 'unresolved', 'request_evidence'];
export const GROUP_ORDER = ['duplicates', 'location', 'unusual', 'timing', 'evidence', 'fast_track', 'standard'];
const CATEGORY_GROUP = { duplicate: 'duplicates', location: 'location', species: 'unusual', timing: 'timing', evidence: 'evidence', review: 'unusual' };

const HOUR = 3600e3;
const DAY = 86400e3;
const num = (v) => (v === null || v === undefined || v === '' ? NaN : Number(v));
const fmtM = (m) => (m >= 1000 ? `${(m / 1000).toFixed(m >= 10000 ? 0 : 1)} km` : `${Math.round(m)} m`);
const fmtH = (h) => (h < 1 ? `${Math.round(h * 60)} min` : h < 48 ? `${h.toFixed(1)} h` : `${(h / 24).toFixed(1)} days`);
const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];

export function deriveStatus(events) {
  const dec = (events || []).filter((e) => DECISIVE.includes(e.decision)).sort((a, b) => Date.parse(a.created_at) - Date.parse(b.created_at));
  if (!dec.length) return 'pending';
  const last = dec[dec.length - 1];
  const map = (d) => (d === 'request_evidence' ? 'unresolved' : d);
  if (!['verified', 'rejected'].includes(last.decision) || last.reviewer_role === 'admin') return map(last.decision);
  let lastAdmin = -1;
  dec.forEach((e, i) => { if (e.reviewer_role === 'admin') lastAdmin = i; });
  const win = dec.slice(lastAdmin + 1);
  const latestBy = new Map();
  for (const e of win) latestBy.set(e.reviewer_id, e);
  const clash = [...latestBy.values()].some((e) => e.reviewer_id !== last.reviewer_id && ['verified', 'rejected'].includes(e.decision) && e.decision !== last.decision);
  return clash ? 'disputed' : map(last.decision);
}

function inSeason(month, months, tol) {
  for (let d = -tol; d <= tol; d++) if (months.includes(((month - 1 + d + 12) % 12) + 1)) return true;
  return false;
}

export function evaluate(ctx) {
  const { obs, evidence = [], taxon = null, project, regions = [], others = [], evidenceByObs = {}, reviews = [], rules: R, now = Date.now() } = ctx;
  const flags = [];
  const known = [];
  const uncertain = [];
  const add = (code, category, severity, title, explanation, evidence_needed, opts = {}) =>
    flags.push({ code, category, severity, title, explanation, evidence_needed, details: opts.details || {}, related_ids: opts.related || [], unusual: !!opts.unusual });

  const lat = num(obs.lat);
  const lng = num(obs.lng);
  const unc = num(obs.uncertainty_m);
  const t = Date.parse(obs.observed_at);
  const up = Date.parse(obs.uploaded_at);
  const nullIsland = lat === 0 && lng === 0;
  const coordOk = validCoord(lat, lng) && !nullIsland;
  const photos = evidence.filter((e) => e.kind === 'photo');

  // ---------- Evidence completeness ----------
  const maxSide = Math.max(0, ...photos.map((p) => Math.max(p.width || 0, p.height || 0)));
  const checks = [
    { key: 'photo', label: 'Photograph attached', ok: photos.length > 0, required: !!R.evidence.require_photo },
    { key: 'resolution', label: `Photo long side at least ${R.evidence.min_image_px}px`, ok: photos.length > 0 && maxSide >= R.evidence.min_image_px, required: !!R.evidence.require_photo },
    { key: 'taxon', label: 'Species chosen from project taxonomy', ok: !!taxon, required: true },
    { key: 'coords', label: 'Valid coordinates', ok: coordOk, required: true },
    { key: 'uncertainty', label: 'Location uncertainty stated', ok: Number.isFinite(unc) && unc >= 0, required: !!R.evidence.require_uncertainty },
    { key: 'timestamp', label: 'Observation timestamp', ok: Number.isFinite(t), required: true },
    { key: 'observer', label: 'Observer identified', ok: !!(obs.observer_handle || obs.observer_name), required: true },
    { key: 'notes', label: 'Observer notes (10+ characters)', ok: !!(obs.notes && obs.notes.trim().length >= 10), required: !!R.evidence.require_notes },
  ];
  if (!photos.length) {
    add('NO_PHOTO', 'evidence', R.evidence.require_photo ? 'medium' : 'info', 'No photograph attached',
      'This record has no image evidence, so a reviewer has nothing to inspect besides the observer\'s word.',
      'A photograph (even a poor one), audio recording, or a second observer who saw the organism.');
    uncertain.push('No photographic evidence is attached.');
  } else {
    known.push(`${photos.length} photo${photos.length > 1 ? 's' : ''} attached (largest ${maxSide}px on the long side).`);
    if (maxSide < R.evidence.min_image_px) {
      add('LOW_RES', 'evidence', 'low', 'Low-resolution photograph',
        `Largest photo is ${maxSide}px on its long side; this project asks for at least ${R.evidence.min_image_px}px so diagnostic features can be inspected.`,
        'A higher-resolution original or a close-up of the diagnostic feature.');
      uncertain.push('Photo resolution may be too low to see diagnostic features.');
    }
    if (photos.some((p) => !p.phash)) {
      add('PHASH_UNAVAILABLE', 'evidence', 'info', 'Perceptual hash unavailable',
        'At least one image could not be fingerprinted, so image-based duplicate detection was skipped for it.', 'Re-upload the original JPEG/PNG file.');
    }
  }
  if (R.evidence.require_notes && !(obs.notes && obs.notes.trim().length >= 10)) {
    add('NO_NOTES', 'evidence', 'low', 'Observer notes missing', 'This project requires short field notes (behaviour, habitat, count).', 'A one-sentence note describing habitat or behaviour.');
  }
  if (!obs.observer_handle && !obs.observer_name) {
    add('NO_OBSERVER', 'evidence', 'medium', 'Observer not identified', 'Without an observer identity, duplicate and corroboration logic cannot tell independent sightings apart.', 'Observer name or account.');
  }
  const reqOk = checks.filter((c) => c.required).every((c) => c.ok);
  const failed = checks.filter((c) => c.required && !c.ok).map((c) => c.label.toLowerCase());
  const completeness = {
    state: !photos.length ? 'minimal' : reqOk ? 'complete' : 'partial',
    checks,
    summary: reqOk ? 'All required evidence checks are satisfied.' : `Missing or failing: ${failed.join('; ')}.`,
  };

  // ---------- Coordinates / boundary / region / uncertainty ----------
  const locItems = [];
  let region = null;
  if (!coordOk) {
    if (nullIsland) {
      add('COORD_NULL_ISLAND', 'location', 'high', 'Coordinates are 0, 0', 'Latitude and longitude are both zero (a point in the Atlantic Ocean). This is the classic signature of a missing GPS fix being stored as zero.', 'Re-enter the real location from the phone GPS track, a map pin, or the photo EXIF location.', { details: { lat, lng } });
    } else {
      const swapped = Number.isFinite(lat) && Number.isFinite(lng) && Math.abs(lat) > 90 && Math.abs(lng) <= 90;
      add('COORD_INVALID', 'location', 'high', 'Coordinates are not valid', `Latitude ${Number.isFinite(lat) ? lat : '—'} / longitude ${Number.isFinite(lng) ? lng : '—'} fall outside the valid range (±90 / ±180).${swapped ? ' Latitude and longitude look swapped.' : ''}`, 'Corrected coordinates from the observer, or the photo EXIF GPS tag.', { details: { lat, lng, swapped } });
    }
    locItems.push({ key: 'coords', label: 'Coordinates valid', ok: false, detail: 'Invalid or missing' });
    uncertain.push('Location cannot be assessed: coordinates are invalid.');
  } else {
    locItems.push({ key: 'coords', label: 'Coordinates valid', ok: true, detail: `${lat.toFixed(5)}, ${lng.toFixed(5)}` });
    known.push(`Coordinates are valid (${lat.toFixed(5)}, ${lng.toFixed(5)}).`);
  }

  const ring = ringOf(project?.boundary);
  let inside = null;
  if (coordOk && ring && R.location.check_boundary) {
    inside = pointInRing(lng, lat, ring);
    if (inside) {
      known.push('Point lies inside the project boundary.');
      locItems.push({ key: 'boundary', label: 'Inside project boundary', ok: true, detail: project.name });
    } else {
      const d = distanceToRingM(lat, lng, ring);
      const u = Number.isFinite(unc) ? unc : 0;
      const overlaps = d <= u;
      add('OUTSIDE_BOUNDARY', 'location', overlaps ? 'medium' : 'high', overlaps ? 'Uncertainty circle overlaps the project boundary' : 'Outside the project boundary',
        `The point is ${fmtM(d)} outside the project boundary${overlaps ? `, within its stated ${fmtM(u)} uncertainty, so it may actually be inside.` : `, farther than its stated uncertainty (${Number.isFinite(unc) ? fmtM(u) : 'unstated'}).`}`,
        'Confirmation of the true location (GPS track, map pin, photo EXIF), or a project decision to accept out-of-boundary records.', { details: { distance_to_boundary_m: Math.round(d), uncertainty_m: Number.isFinite(unc) ? unc : null } });
      locItems.push({ key: 'boundary', label: 'Inside project boundary', ok: false, detail: `${fmtM(d)} outside` });
      uncertain.push(`Record sits ${fmtM(d)} outside the project boundary.`);
    }
  }

  if (coordOk && R.location.check_region) {
    region = regionFor(lng, lat, regions);
    const allowed = project?.region_codes || [];
    if (!region) {
      if (inside !== false) {
        add('REGION_UNKNOWN', 'location', 'low', 'No administrative region matched', 'The point does not fall inside any reference administrative polygon (simplified demo polygons), so region-based reference checks could not run.', 'A reviewer can confirm the administrative region manually.');
      }
      locItems.push({ key: 'region', label: 'Administrative region matched', ok: null, detail: 'No polygon matched' });
    } else if (allowed.length && !allowed.includes(region.code)) {
      add('REGION_MISMATCH', 'location', 'medium', `Region ${region.name} is not part of this project`, `The point falls in ${region.name}, but this project covers ${allowed.join(', ')}.`, 'Confirmation of the location, or move the record to a project covering that region.', { details: { region: region.code } });
      locItems.push({ key: 'region', label: 'Region within project scope', ok: false, detail: region.name });
    } else {
      locItems.push({ key: 'region', label: 'Region within project scope', ok: true, detail: region.name });
      known.push(`Administrative region resolves to ${region.name} (simplified reference polygon).`);
    }
  }

  if (!Number.isFinite(unc)) {
    if (R.location.require_uncertainty) add('UNCERTAINTY_MISSING', 'location', 'medium', 'Location uncertainty not stated', 'Without an uncertainty radius, nobody can tell whether the point is accurate to 5 m or 5 km.', 'The observer\'s estimate of positional accuracy (device GPS accuracy, or how the pin was placed).');
    locItems.push({ key: 'uncertainty', label: 'Uncertainty within project limit', ok: null, detail: 'Not stated' });
    uncertain.push('Positional accuracy is not stated.');
  } else if (unc > R.location.max_uncertainty_m) {
    add('UNCERTAINTY_LARGE', 'location', 'medium', 'Location uncertainty exceeds project limit', `Stated uncertainty is ${fmtM(unc)}; this project accepts up to ${fmtM(R.location.max_uncertainty_m)} without review.`, 'A more precise location (GPS track point or photo EXIF), or reviewer acceptance of coarse coordinates for this record.', { details: { uncertainty_m: unc, limit_m: R.location.max_uncertainty_m } });
    locItems.push({ key: 'uncertainty', label: 'Uncertainty within project limit', ok: false, detail: `${fmtM(unc)} > ${fmtM(R.location.max_uncertainty_m)}` });
    uncertain.push(`Location is only known to within ${fmtM(unc)}.`);
  } else {
    locItems.push({ key: 'uncertainty', label: 'Uncertainty within project limit', ok: true, detail: `${fmtM(unc)} ≤ ${fmtM(R.location.max_uncertainty_m)}` });
    known.push(`Stated location uncertainty is ${fmtM(unc)}.`);
  }

  // ---------- Species vs region / season / rarity ----------
  let unusualSignal = false;
  const month = Number.isFinite(t) ? new Date(t).getUTCMonth() + 1 : null;
  if (!taxon) {
    add('TAXON_UNKNOWN', 'species', 'medium', 'Species not in the project taxonomy', `The observer entered "${obs.species_text || 'no name'}", which is not in the taxonomy, so reference-range and seasonal checks could not run.`, 'A photo showing diagnostic features so a reviewer can assign a taxon, or an expert opinion.', { unusual: true });
    unusualSignal = true;
    uncertain.push('Species name is not in the taxonomy; no reference checks possible.');
  } else {
    known.push(`Species selected: ${taxon.scientific_name} (${taxon.common_name}). This is the observer's claim, not an automated identification.`);
    if (R.species.check_region_reference && region && Array.isArray(taxon.regions) && !taxon.regions.includes(region.code)) {
      add('TAXON_REGION', 'species', 'medium', 'Outside reference range for this region', `${taxon.scientific_name} is not listed for ${region.name} in the project reference data (${taxon.reference_source || 'demo reference'}). This may be a genuine range record, a misidentification, or a mis-selected species.`, 'Clear diagnostic photos, a second independent observer, and ideally expert confirmation.', { unusual: true, details: { region: region.code } });
      locItems.push({ key: 'range', label: 'Species listed for region', ok: false, detail: `${taxon.common_name} not listed for ${region.name}` });
      unusualSignal = true;
      uncertain.push(`${taxon.common_name} is not in the reference list for ${region.name}.`);
    } else if (region && Array.isArray(taxon.regions)) {
      locItems.push({ key: 'range', label: 'Species listed for region', ok: true, detail: `Listed for ${region.name}` });
    }
    if (R.species.check_season && month && Array.isArray(taxon.active_months) && taxon.active_months.length && !inSeason(month, taxon.active_months, R.species.season_month_tolerance)) {
      add('SEASON_CONFLICT', 'species', 'medium', 'Unusual for the time of year', `${taxon.common_name} is expected mainly in ${taxon.active_months.map((m) => MONTHS[m - 1]).join(', ')}; this was observed in ${MONTHS[month - 1]} (UTC month, ±${R.species.season_month_tolerance} month tolerance). That is a review signal, not a rejection. Early or late records can be scientifically interesting.`, 'Dated photos with visible phenology (e.g. plumage, flowering state), or a second observer in the same period.', { unusual: true, details: { month, expected: taxon.active_months } });
      unusualSignal = true;
      uncertain.push(`Seasonal timing is outside the usual window for ${taxon.common_name}.`);
    }
  }

  // ---------- Timing ----------
  if (!Number.isFinite(t)) {
    add('TIMESTAMP_INVALID', 'timing', 'high', 'Observation timestamp missing or invalid', 'No usable observation time was provided.', 'The date and time (even approximate) when the organism was seen.');
  } else {
    known.push(`Observed ${new Date(t).toISOString().replace('.000Z', 'Z')}.`);
    const tol = (R.timing.future_tolerance_minutes || 0) * 60000;
    if (t > now + tol) {
      add('FUTURE_TIMESTAMP', 'timing', 'high', 'Observation time is in the future', `The recorded observation time is ${fmtH((t - now) / HOUR)} after the moment of validation.`, 'The correct date. This is often a device clock, year or timezone error.');
    } else if (Number.isFinite(up) && up < t - tol) {
      add('UPLOAD_BEFORE_OBSERVATION', 'timing', 'high', 'Uploaded before it was observed', `Upload time precedes the observation time by ${fmtH((t - up) / HOUR)}.`, 'The correct observation time, or the original file with EXIF metadata.');
    } else if (Number.isFinite(up) && (up - t) / DAY > R.timing.max_upload_delay_days) {
      add('LATE_UPLOAD', 'timing', 'low', 'Uploaded long after observation', `Upload came ${((up - t) / DAY).toFixed(0)} days after the observation (project limit ${R.timing.max_upload_delay_days} days). Details may rest on memory.`, 'Original file with EXIF timestamp, or the observer\'s field notes.', { details: { delay_days: Math.round((up - t) / DAY) } });
      uncertain.push('Long delay between observation and upload.');
    }
    if (R.timing.check_sampling_period && project?.sampling_start && project?.sampling_end) {
      if (t < Date.parse(project.sampling_start) || t > Date.parse(project.sampling_end)) {
        add('OUTSIDE_SAMPLING', 'timing', 'medium', 'Outside the project sampling period', `Observed ${new Date(t).toISOString().slice(0, 10)}; sampling period is ${String(project.sampling_start).slice(0, 10)} to ${String(project.sampling_end).slice(0, 10)}. The record may still be valid opportunistic data but should not enter effort-based analyses unflagged.`, 'A project decision: include as opportunistic, or exclude from sampling-effort analyses.');
      } else {
        known.push('Observation falls inside the project sampling period.');
      }
    }
  }

  // ---------- Duplicates and corroboration ----------
  const dr = R.duplicate;
  const cr = R.corroboration;
  const dupHits = [];
  const repeatHits = [];
  const corroborators = [];
  // Pruned pair scan: cheap tests first (image match, same taxon, time window); trigonometry only for survivors.
  const maxWinH = Math.max(dr.time_window_hours, cr.window_days * 24);
  const myTaxon = obs.taxon_id;
  for (const o of others) {
    if (o.id === obs.id) continue;
    let minD = null;
    let exact = false;
    if (photos.length) {
      const oEv = evidenceByObs[o.id];
      if (oEv) {
        for (const b of oEv) {
          if (b.kind !== 'photo') continue;
          for (const a of photos) {
            if (a.sha256 && a.sha256 === b.sha256) exact = true;
            const d = hamming(a.phash, b.phash);
            if (d !== null && (minD === null || d < minD)) minD = d;
          }
        }
      }
    }
    const imgSimilar = exact || (minD !== null && minD <= dr.phash_max_distance);
    const sameTaxon = myTaxon != null ? o.taxon_id === myTaxon : !!obs.species_text && o.species_text === obs.species_text;
    if (!imgSimilar && !sameTaxon) continue;
    const oT = o._t !== undefined ? o._t : Date.parse(o.observed_at);
    const dtH = Number.isFinite(t) && Number.isFinite(oT) ? Math.abs(t - oT) / HOUR : null;
    if (!imgSimilar && (dtH === null || dtH > maxWinH)) continue;
    const oLat = num(o.lat), oLng = num(o.lng);
    const dist = coordOk && validCoord(oLat, oLng) ? haversine(lat, lng, oLat, oLng) : null;
    const sameObs = !!obs.observer_handle && o.observer_handle === obs.observer_handle;
    const base = { id: o.id, phash_distance: minD, exact, dist_m: dist === null ? null : Math.round(dist), dt_h: dtH === null ? null : Math.round(dtH * 10) / 10, same_observer: sameObs, same_taxon: sameTaxon, status: o.status, observed_at: o.observed_at, observer_name: o.observer_name };
    if (imgSimilar) dupHits.push({ ...base, relation: exact ? 'identical_file' : 'near_duplicate_image' });
    else if (sameObs && dist !== null && dist <= dr.distance_m && dtH <= dr.time_window_hours) repeatHits.push({ ...base, relation: 'same_observer_same_place_time' });
    else if (!sameObs && dist !== null && dist <= cr.radius_m && dtH <= cr.window_days * 24 && o.status !== 'rejected') corroborators.push({ ...base, relation: 'independent_same_taxon' });
  }

  const describe = (h) => `${h.id}: ${h.exact ? 'byte-identical file' : `image hash distance ${h.phash_distance}/64`}${h.dt_h !== null ? `, ${fmtH(h.dt_h)} apart` : ''}${h.dist_m !== null ? `, ${fmtM(h.dist_m)} away` : ''}, ${h.same_observer ? 'same observer' : 'different observer'}`;
  const cross = dupHits.filter((h) => !h.same_observer);
  const same = dupHits.filter((h) => h.same_observer);
  if (cross.length) {
    add('IMAGE_REUSE_CROSS_OBSERVER', 'duplicate', 'high', 'Same photo claimed by different observers',
      `The image matches ${cross.length} record${cross.length > 1 ? 's' : ''} from other observers (${cross.map(describe).join(' · ')}). This is a possible duplicate or reused image and it is NOT independent corroboration. It might also be two people photographing together and sharing a file.`,
      'Original files with EXIF from both observers, and an explanation of how the two records relate. A reviewer should choose a canonical record.', { related: cross.map((h) => h.id), details: { matches: cross } });
  }
  if (same.length) {
    const ex = same.some((h) => h.exact);
    add(ex ? 'DUP_EXACT_FILE' : 'DUP_NEAR_IMAGE', 'duplicate', 'medium', ex ? 'Identical file already submitted by this observer' : 'Near-duplicate image from the same observer',
      `The image matches ${same.map(describe).join(' · ')}. This is flagged for a human to decide; it could be a re-upload, an edited copy, or a burst of the same encounter.`,
      'Reviewer picks the canonical record and marks the other as a duplicate, or confirms they are distinct encounters.', { related: same.map((h) => h.id), details: { matches: same } });
  }
  if (repeatHits.length) {
    add('DUP_METADATA', 'duplicate', 'low', 'Possible repeat entry (same observer, species, place, time)',
      `Photos differ, but metadata is nearly identical: ${repeatHits.map(describe).join(' · ')}. Often multiple photos of one encounter.`,
      'Observer confirmation that these are separate individuals, or merge into one record.', { related: repeatHits.map((h) => h.id), details: { matches: repeatHits } });
  }

  let corroboration;
  if (cross.length) {
    corroboration = { state: 'conflicting', count: corroborators.length, summary: 'Another observer has a near-identical image, which cannot count as independent evidence.' };
  } else if (corroborators.length >= cr.min_independent) {
    corroboration = { state: 'corroborated', count: corroborators.length, summary: `${corroborators.length} independent observer record${corroborators.length > 1 ? 's' : ''} of the same taxon within ${fmtM(cr.radius_m)} and ${cr.window_days} days, with different photos.` };
    known.push(`${corroborators.length} independent record(s) of the same taxon nearby: ${corroborators.map((c) => c.id).join(', ')}.`);
  } else {
    corroboration = { state: 'none', count: corroborators.length, summary: `No other observer recorded this taxon within ${fmtM(cr.radius_m)} and ${cr.window_days} days. Absence of corroboration is not evidence of error.` };
    uncertain.push('No independent corroboration found nearby.');
  }
  corroboration.sources = corroborators.map((c) => c.id);

  if (taxon && R.species.review_rarities?.includes(taxon.rarity)) {
    add('RARE_TAXON', 'species', corroboration.state === 'corroborated' ? 'low' : 'medium', `Unusual finding: ${taxon.common_name} is rare here`, `${taxon.common_name} is marked "${taxon.rarity}" in this project's reference data. Rare species are the most commonly misidentified, so this routes to an expert eye rather than being rejected.${corroboration.state === 'corroborated' ? ' An independent record exists nearby.' : ' No independent record exists nearby.'}`,
      'Diagnostic photos from multiple angles, a second independent observer, and expert confirmation.', { unusual: true });
    unusualSignal = true;
  }

  // ---------- Location dimension ----------
  const locFlags = flags.filter((f) => f.category === 'location' || f.code === 'TAXON_REGION');
  const locMax = Math.max(-1, ...locFlags.map((f) => SEV_RANK[f.severity]));
  const locState = !coordOk ? 'unknown' : locMax >= 3 ? 'conflicting' : locMax >= 1 ? 'questionable' : 'consistent';
  const locSummary = { unknown: 'Location cannot be assessed.', conflicting: 'At least one location check conflicts with the claim.', questionable: 'Location is plausible but has caveats listed below.', consistent: 'All location checks agree.' }[locState];
  const location = { state: locState, items: locItems, summary: locSummary };

  // ---------- Reviewer verification + staleness ----------
  const derived = deriveStatus(reviews);
  const decisive = (reviews || []).filter((e) => DECISIVE.includes(e.decision));
  const lastDec = decisive[decisive.length - 1];
  if (derived === 'verified' && lastDec && Array.isArray(lastDec.flag_codes)) {
    const fresh = flags.filter((f) => SEV_RANK[f.severity] >= 2 && !lastDec.flag_codes.includes(f.code));
    if (fresh.length) {
      add('REVIEW_STALE', 'review', 'medium', 'Verified before these flags existed',
        `This record was verified under earlier rules, but the current run raises: ${fresh.map((f) => f.title).join('; ')}. The earlier verification is preserved, but it did not consider these.`,
        'A reviewer re-examines the record under the current rules and records a fresh decision.', { details: { new_codes: fresh.map((f) => f.code) } });
    }
  }
  const reviewer = { state: derived === 'pending' ? 'awaiting' : derived, summary: derived === 'pending' ? 'No human reviewer has decided on this record.' : `Latest human decision: ${derived}.` };
  if (derived === 'pending' || derived === 'unresolved') uncertain.push('Species identity has not been confirmed by a human reviewer. FieldProof does not identify species from images.');

  // ---------- Priority (queue ordering aid only) ----------
  const w = R.priority.weights;
  const wsum = Object.values(w).reduce((a, b) => a + b, 0) || 1;
  const maxSev = flags.reduce((m, f) => Math.max(m, SEV_RANK[f.severity]), 0);
  const conflicts = flags.filter((f) => SEV_RANK[f.severity] >= 2).length;
  let u = 0;
  if (completeness.state !== 'complete') u += 1;
  if (location.state !== 'consistent') u += 1;
  if (corroboration.state === 'none') u += 0.5;
  if (corroboration.state === 'conflicting') u += 1;
  if (flags.some((f) => f.unusual)) u += 0.5;
  const resolved = ['verified', 'rejected'].includes(derived);
  const ageDays = Number.isFinite(up) ? Math.max(0, (now - up) / DAY) : 0;
  const comps = {
    uncertainty: Math.min(1, u / 3),
    severity: maxSev / 3,
    conflicts: Math.min(1, conflicts / 4),
    importance: Math.min(1, (project?.importance || 3) / 5),
    unusual: unusualSignal ? 1 : 0,
    age: resolved ? 0 : Math.min(1, ageDays / (R.priority.age_cap_days || 30)),
  };
  const contributions = {};
  let score = 0;
  for (const k of Object.keys(comps)) {
    const pts = ((w[k] || 0) * comps[k] * 100) / wsum;
    contributions[k] = Math.round(pts * 10) / 10;
    score += pts;
  }
  const priority = { score: Math.round(score * 10) / 10, components: comps, weights: w, contributions, age_days: Math.round(ageDays * 10) / 10, note: 'Ordering aid for the review queue. Not a measure of trust or biological confidence.' };

  // ---------- Review group ----------
  const groupMax = {};
  for (const f of flags) {
    if (SEV_RANK[f.severity] < 1) continue;
    const g = CATEGORY_GROUP[f.category];
    if (g) groupMax[g] = Math.max(groupMax[g] ?? -1, SEV_RANK[f.severity]);
  }
  const groups = GROUP_ORDER.filter((g) => groupMax[g] !== undefined);
  let group_key;
  if (groups.length) {
    group_key = [...groups].sort((a, b) => groupMax[b] - groupMax[a] || GROUP_ORDER.indexOf(a) - GROUP_ORDER.indexOf(b))[0];
  } else {
    group_key = corroboration.state === 'corroborated' && completeness.state === 'complete' ? 'fast_track' : 'standard';
  }

  return {
    flags,
    dimensions: { evidence_completeness: completeness, location_consistency: location, independent_corroboration: corroboration, reviewer_verification: reviewer },
    known,
    uncertain,
    supporting: { duplicates: dupHits, repeat_entries: repeatHits, corroborating: corroborators },
    region: region ? { code: region.code, name: region.name } : null,
    priority,
    group_key,
    groups: groups.length ? groups : [group_key],
    max_severity: ['info', 'low', 'medium', 'high'][maxSev],
    flag_count: flags.filter((f) => SEV_RANK[f.severity] >= 1).length,
  };
}

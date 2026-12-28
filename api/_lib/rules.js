// Project rule configuration. Every project stores its own rules; each validation run snapshots the rules it used.
export const DEFAULT_RULES = {
  duplicate: { phash_max_distance: 10, distance_m: 250, time_window_hours: 48 },
  location: { check_boundary: true, check_region: true, max_uncertainty_m: 500, require_uncertainty: true },
  timing: { check_sampling_period: true, max_upload_delay_days: 30, future_tolerance_minutes: 15 },
  species: { check_region_reference: true, check_season: true, season_month_tolerance: 1, review_rarities: ['rare'] },
  evidence: { require_photo: true, min_image_px: 640, require_notes: false, require_uncertainty: true },
  corroboration: { radius_m: 1500, window_days: 14, min_independent: 1 },
  priority: {
    weights: { uncertainty: 20, severity: 25, conflicts: 15, importance: 10, unusual: 15, age: 15 },
    age_cap_days: 30,
  },
};

export function mergeRules(base, override) {
  const out = Array.isArray(base) ? [...base] : { ...base };
  if (!override || typeof override !== 'object') return out;
  for (const [k, v] of Object.entries(override)) {
    if (v && typeof v === 'object' && !Array.isArray(v) && base && typeof base[k] === 'object' && !Array.isArray(base[k])) {
      out[k] = mergeRules(base[k], v);
    } else if (v !== undefined) {
      out[k] = v;
    }
  }
  return out;
}

export function diffRules(a, b, prefix = '') {
  const changes = [];
  const keys = new Set([...Object.keys(a || {}), ...Object.keys(b || {})]);
  for (const k of keys) {
    const av = a?.[k];
    const bv = b?.[k];
    const path = prefix ? `${prefix}.${k}` : k;
    if (av && bv && typeof av === 'object' && typeof bv === 'object' && !Array.isArray(av)) changes.push(...diffRules(av, bv, path));
    else if (JSON.stringify(av) !== JSON.stringify(bv)) changes.push({ path, from: av, to: bv });
  }
  return changes;
}

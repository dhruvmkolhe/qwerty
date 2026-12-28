// Geometry helpers shared by the validation engine. Pure functions, no I/O.
const R = 6371008.8;
const rad = (d) => (d * Math.PI) / 180;

export function haversine(lat1, lng1, lat2, lng2) {
  const dLat = rad(lat2 - lat1);
  const dLng = rad(lng2 - lng1);
  const a = Math.sin(dLat / 2) ** 2 + Math.cos(rad(lat1)) * Math.cos(rad(lat2)) * Math.sin(dLng / 2) ** 2;
  return 2 * R * Math.asin(Math.min(1, Math.sqrt(a)));
}

export function validCoord(lat, lng) {
  return Number.isFinite(lat) && Number.isFinite(lng) && lat >= -90 && lat <= 90 && lng >= -180 && lng <= 180;
}

export function ringOf(geom) {
  if (!geom) return null;
  if (geom.type === 'Polygon') return geom.coordinates[0];
  if (geom.type === 'MultiPolygon') return geom.coordinates[0][0];
  return null;
}

export function pointInRing(lng, lat, ring) {
  let inside = false;
  for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
    const [xi, yi] = ring[i];
    const [xj, yj] = ring[j];
    if (yi > lat !== yj > lat && lng < ((xj - xi) * (lat - yi)) / (yj - yi) + xi) inside = !inside;
  }
  return inside;
}

// Distance (metres) from a point to the nearest edge of a ring, local equirectangular approximation.
export function distanceToRingM(lat, lng, ring) {
  const k = Math.cos(rad(lat));
  const m = 111320;
  const px = lng * k * m;
  const py = lat * m;
  let best = Infinity;
  for (let i = 0; i < ring.length - 1; i++) {
    const ax = ring[i][0] * k * m, ay = ring[i][1] * m;
    const bx = ring[i + 1][0] * k * m, by = ring[i + 1][1] * m;
    const dx = bx - ax, dy = by - ay;
    const len2 = dx * dx + dy * dy;
    let tt = len2 === 0 ? 0 : ((px - ax) * dx + (py - ay) * dy) / len2;
    tt = Math.max(0, Math.min(1, tt));
    const d = Math.hypot(px - (ax + tt * dx), py - (ay + tt * dy));
    if (d < best) best = d;
  }
  return best;
}

export function regionFor(lng, lat, regions) {
  for (const r of regions || []) {
    const ring = ringOf(r.polygon);
    if (ring && pointInRing(lng, lat, ring)) return r;
  }
  return null;
}

// Small client-side geometry helpers (map overlays and coverage grid). Validation itself runs on the server.
export function ringOf(geom: any): number[][] | null {
  if (!geom) return null;
  if (geom.type === 'Polygon') return geom.coordinates[0];
  if (geom.type === 'MultiPolygon') return geom.coordinates[0][0];
  return null;
}

export function pointInRing(lng: number, lat: number, ring: number[][]) {
  let inside = false;
  for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
    const [xi, yi] = ring[i];
    const [xj, yj] = ring[j];
    if (yi > lat !== yj > lat && lng < ((xj - xi) * (lat - yi)) / (yj - yi) + xi) inside = !inside;
  }
  return inside;
}

export function circlePolygon(lng: number, lat: number, radiusM: number, steps = 64) {
  const coords: number[][] = [];
  const dLat = radiusM / 111320;
  const dLng = radiusM / (111320 * Math.cos((lat * Math.PI) / 180));
  for (let i = 0; i <= steps; i++) {
    const a = (i / steps) * Math.PI * 2;
    coords.push([lng + dLng * Math.cos(a), lat + dLat * Math.sin(a)]);
  }
  return { type: 'Polygon' as const, coordinates: [coords] };
}

export function bboxOfRings(rings: number[][][]) {
  let minX = Infinity, minY = Infinity, maxX = -Infinity, maxY = -Infinity;
  for (const r of rings) for (const [x, y] of r) { minX = Math.min(minX, x); minY = Math.min(minY, y); maxX = Math.max(maxX, x); maxY = Math.max(maxY, y); }
  return [minX, minY, maxX, maxY] as [number, number, number, number];
}

// Coverage grid: square-ish cells over a boundary; a cell counts when its centre lies inside the boundary.
// Points are binned once into a Map keyed by cell index, so cost is O(points + cells) instead of O(points x cells).
export function coverageGrid(ring: number[][], points: { lng: number; lat: number }[], cellDeg = 0.02) {
  const [minX, minY, maxX, maxY] = bboxOfRings([ring]);
  const dx = cellDeg * 1.45;
  const dy = cellDeg;
  const cols = Math.ceil((maxX - minX) / dx);
  const rows = Math.ceil((maxY - minY) / dy);
  const counts = new Map<number, number>();
  for (const p of points) {
    const ix = Math.floor((p.lng - minX) / dx);
    const iy = Math.floor((p.lat - minY) / dy);
    if (ix < 0 || iy < 0 || ix >= cols || iy >= rows) continue;
    const k = iy * cols + ix;
    counts.set(k, (counts.get(k) || 0) + 1);
  }
  const features: any[] = [];
  let sampled = 0;
  for (let iy = 0; iy < rows; iy++) {
    const y = minY + iy * dy;
    for (let ix = 0; ix < cols; ix++) {
      const x = minX + ix * dx;
      if (!pointInRing(x + dx / 2, y + dy / 2, ring)) continue;
      const n = counts.get(iy * cols + ix) || 0;
      if (n > 0) sampled++;
      features.push({ type: 'Feature', properties: { n }, geometry: { type: 'Polygon', coordinates: [[[x, y], [x + dx, y], [x + dx, y + dy], [x, y + dy], [x, y]]] } });
    }
  }
  return { fc: { type: 'FeatureCollection', features } as any, cells: features.length, sampled };
}

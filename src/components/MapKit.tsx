import { useEffect, useRef, useState } from 'react';
import maplibregl from 'maplibre-gl';
import 'maplibre-gl/dist/maplibre-gl.css';
import { bboxOfRings, circlePolygon, ringOf } from '../lib/geo';

export const DARK_STYLE: maplibregl.StyleSpecification = {
  version: 8,
  sources: {
    base: {
      type: 'raster',
      tiles: ['https://tile.openstreetmap.org/{z}/{x}/{y}.png'],
      tileSize: 256,
      maxzoom: 19,
      attribution: '© OpenStreetMap contributors',
    },
  },
  layers: [
    { id: 'bg', type: 'background', paint: { 'background-color': '#0a0d0f' } },
    { id: 'base', type: 'raster', source: 'base', paint: { 'raster-opacity': 0.9, 'raster-saturation': -0.85, 'raster-brightness-min': 0, 'raster-brightness-max': 0.34, 'raster-contrast': -0.1 } },
  ],
};

export const EMPTY: any = { type: 'FeatureCollection', features: [] };
const fc = (features: any[]) => ({ type: 'FeatureCollection', features }) as any;

export interface MapPoint { id: string; lat: number; lng: number; color: string }
export interface MapBoundary { id: string; name: string; geometry: any }

interface ExplorerProps {
  points: MapPoint[];
  boundaries: MapBoundary[];
  coverage: any | null;
  cluster: boolean;
  selected: { id: string; lat: number; lng: number; uncertainty_m: number | null } | null;
  onSelect: (id: string | null) => void;
  fitKey: string;
}

function addOverlays(map: maplibregl.Map) {
  map.addSource('coverage', { type: 'geojson', data: EMPTY });
  map.addLayer({ id: 'coverage-fill', type: 'fill', source: 'coverage', paint: { 'fill-color': ['step', ['get', 'n'], 'rgba(0,0,0,0)', 1, 'rgba(191,242,61,0.14)', 3, 'rgba(191,242,61,0.26)', 6, 'rgba(191,242,61,0.4)'] } });
  map.addLayer({ id: 'coverage-line', type: 'line', source: 'coverage', paint: { 'line-color': ['case', ['>', ['get', 'n'], 0], 'rgba(191,242,61,0.35)', 'rgba(141,151,158,0.18)'], 'line-width': 0.8 } });
  map.addSource('boundaries', { type: 'geojson', data: EMPTY });
  map.addLayer({ id: 'boundary-fill', type: 'fill', source: 'boundaries', paint: { 'fill-color': 'rgba(82,183,136,0.05)' } });
  map.addLayer({ id: 'boundary-line', type: 'line', source: 'boundaries', paint: { 'line-color': 'rgba(82,183,136,0.75)', 'line-width': 1.6, 'line-dasharray': [3, 2] } });
  map.addSource('unc', { type: 'geojson', data: EMPTY });
  map.addLayer({ id: 'unc-fill', type: 'fill', source: 'unc', paint: { 'fill-color': 'rgba(242,184,75,0.14)' } });
  map.addLayer({ id: 'unc-line', type: 'line', source: 'unc', paint: { 'line-color': 'rgba(242,184,75,0.9)', 'line-width': 1.4, 'line-dasharray': [2, 2] } });
}

function pointLayers(map: maplibregl.Map, source: string, prefix: string, filter?: any) {
  const glow: any = { id: `${prefix}-glow`, type: 'circle', source, paint: { 'circle-radius': ['interpolate', ['linear'], ['zoom'], 8, 7, 15, 15], 'circle-color': ['get', 'color'], 'circle-opacity': 0.22, 'circle-blur': 0.9 } };
  const dot: any = { id: `${prefix}-dot`, type: 'circle', source, paint: { 'circle-radius': ['interpolate', ['linear'], ['zoom'], 8, 3.6, 15, 7.5], 'circle-color': ['get', 'color'], 'circle-stroke-width': 1.4, 'circle-stroke-color': '#0a0d0f' } };
  if (filter) { glow.filter = filter; dot.filter = filter; }
  map.addLayer(glow);
  map.addLayer(dot);
}

export function ExplorerMap({ points, boundaries, coverage, cluster, selected, onSelect, fitKey }: ExplorerProps) {
  const el = useRef<HTMLDivElement>(null);
  const mapRef = useRef<maplibregl.Map | null>(null);
  const [ready, setReady] = useState(false);
  const selectRef = useRef(onSelect);
  selectRef.current = onSelect;
  const clusterOn = useRef(cluster);
  const syncCounts = useRef<() => void>(() => {});

  useEffect(() => {
    const map = new maplibregl.Map({ container: el.current!, style: DARK_STYLE, center: [-122.35, 47.62], zoom: 9.6, attributionControl: { compact: true } });
    map.addControl(new maplibregl.NavigationControl({ showCompass: false }), 'top-right');
    map.once('style.load', () => {
      addOverlays(map);
      map.addSource('pts-c', { type: 'geojson', data: EMPTY, cluster: true, clusterRadius: 46, clusterMaxZoom: 14 });
      map.addSource('pts-f', { type: 'geojson', data: EMPTY });
      map.addLayer({ id: 'clusters', type: 'circle', source: 'pts-c', filter: ['has', 'point_count'], paint: { 'circle-color': 'rgba(191,242,61,0.16)', 'circle-stroke-color': '#bff23d', 'circle-stroke-width': 1.4, 'circle-radius': ['step', ['get', 'point_count'], 15, 6, 19, 15, 25] } });
      pointLayers(map, 'pts-c', 'pc', ['!', ['has', 'point_count']]);
      pointLayers(map, 'pts-f', 'pf');
      map.addSource('sel', { type: 'geojson', data: EMPTY });
      map.addLayer({ id: 'sel-ring', type: 'circle', source: 'sel', paint: { 'circle-radius': 13, 'circle-color': 'rgba(0,0,0,0)', 'circle-stroke-color': '#f1ede2', 'circle-stroke-width': 2 } });

      map.on('click', 'clusters', (e) => {
        const f = map.queryRenderedFeatures(e.point, { layers: ['clusters'] })[0];
        if (!f) return;
        (map.getSource('pts-c') as maplibregl.GeoJSONSource).getClusterExpansionZoom(f.properties!.cluster_id).then((z) => map.easeTo({ center: (f.geometry as any).coordinates, zoom: z + 0.4, duration: 600 })).catch(() => {});
      });
      for (const l of ['pc-dot', 'pf-dot']) {
        map.on('click', l, (e) => { const f = e.features?.[0]; if (f) selectRef.current(String(f.properties!.id)); });
        map.on('mouseenter', l, () => { map.getCanvas().style.cursor = 'pointer'; });
        map.on('mouseleave', l, () => { map.getCanvas().style.cursor = ''; });
      }
      map.on('mouseenter', 'clusters', () => { map.getCanvas().style.cursor = 'pointer'; });
      map.on('mouseleave', 'clusters', () => { map.getCanvas().style.cursor = ''; });
      // Cluster counts are HTML markers so the map never depends on a glyph/font server.
      const markers = new Map<number, maplibregl.Marker>();
      syncCounts.current = () => {
        const seen = new Set<number>();
        if (clusterOn.current && map.getSource('pts-c')) {
          for (const f of map.querySourceFeatures('pts-c', { filter: ['has', 'point_count'] })) {
            const id = Number(f.properties!.cluster_id);
            if (seen.has(id)) continue;
            seen.add(id);
            if (!markers.has(id)) {
              const d = document.createElement('div');
              d.textContent = String(f.properties!.point_count_abbreviated);
              d.style.cssText = 'pointer-events:none;color:#e8f7b8;font:600 12px "JetBrains Mono",monospace;';
              markers.set(id, new maplibregl.Marker({ element: d }).setLngLat((f.geometry as any).coordinates).addTo(map));
            }
          }
        }
        for (const [id, m] of markers) if (!seen.has(id)) { m.remove(); markers.delete(id); }
      };
      // Only when the camera/data settles, not on every animation frame (querySourceFeatures is expensive).
      map.on('idle', () => syncCounts.current());
      setReady(true);
    });
    mapRef.current = map;
    return () => { map.remove(); mapRef.current = null; setReady(false); };
  }, []);

  useEffect(() => {
    const map = mapRef.current;
    if (!map || !ready) return;
    const data = fc(points.map((p) => ({ type: 'Feature', properties: { id: p.id, color: p.color }, geometry: { type: 'Point', coordinates: [p.lng, p.lat] } })));
    (map.getSource('pts-c') as maplibregl.GeoJSONSource).setData(data);
    (map.getSource('pts-f') as maplibregl.GeoJSONSource).setData(data);
  }, [points, ready]);

  useEffect(() => {
    const map = mapRef.current;
    if (!map || !ready) return;
    const vis = (ids: string[], on: boolean) => ids.forEach((id) => map.setLayoutProperty(id, 'visibility', on ? 'visible' : 'none'));
    vis(['clusters', 'pc-glow', 'pc-dot'], cluster);
    clusterOn.current = cluster;
    syncCounts.current();
    vis(['pf-glow', 'pf-dot'], !cluster);
  }, [cluster, ready]);

  useEffect(() => {
    const map = mapRef.current;
    if (!map || !ready) return;
    (map.getSource('boundaries') as maplibregl.GeoJSONSource).setData(fc(boundaries.map((b) => ({ type: 'Feature', properties: { name: b.name }, geometry: b.geometry }))));
    (map.getSource('coverage') as maplibregl.GeoJSONSource).setData(coverage || EMPTY);
  }, [boundaries, coverage, ready]);

  useEffect(() => {
    const map = mapRef.current;
    if (!map || !ready) return;
    (map.getSource('sel') as maplibregl.GeoJSONSource).setData(selected ? fc([{ type: 'Feature', properties: {}, geometry: { type: 'Point', coordinates: [selected.lng, selected.lat] } }]) : EMPTY);
    (map.getSource('unc') as maplibregl.GeoJSONSource).setData(selected && selected.uncertainty_m ? fc([{ type: 'Feature', properties: {}, geometry: circlePolygon(selected.lng, selected.lat, selected.uncertainty_m) }]) : EMPTY);
    if (selected) map.easeTo({ center: [selected.lng, selected.lat], zoom: Math.max(map.getZoom(), 12.5), duration: 700 });
  }, [selected?.id, ready]);

  useEffect(() => {
    const map = mapRef.current;
    if (!map || !ready) return;
    const rings = boundaries.map((b) => ringOf(b.geometry)).filter(Boolean) as number[][][];
    const pts = points.map((p) => [p.lng, p.lat]);
    const all = rings.length ? rings : pts.length ? [pts] : [];
    if (!all.length) return;
    const [a, b, c, d] = bboxOfRings(all);
    map.fitBounds([[a, b], [c, d]], { padding: 60, duration: 800, maxZoom: 13 });
  }, [fitKey, ready]);

  return <div className="absolute inset-0"><div ref={el} style={{ width: '100%', height: '100%' }} /></div>;
}

// ------------------------------------------------------------------
interface MiniProps {
  point: { lat: number; lng: number } | null;
  uncertainty_m?: number | null;
  boundary?: any;
  related?: { id: string; lat: number; lng: number; color: string }[];
  onPick?: (lat: number, lng: number) => void;
  zoom?: number;
  height?: number;
}

export function MiniMap({ point, uncertainty_m, boundary, related = [], onPick, zoom = 13, height = 260 }: MiniProps) {
  const el = useRef<HTMLDivElement>(null);
  const mapRef = useRef<maplibregl.Map | null>(null);
  const [ready, setReady] = useState(false);
  const pickRef = useRef(onPick);
  pickRef.current = onPick;

  useEffect(() => {
    const map = new maplibregl.Map({ container: el.current!, style: DARK_STYLE, center: [-122.35, 47.62], zoom: 9.5, attributionControl: { compact: true } });
    map.addControl(new maplibregl.NavigationControl({ showCompass: false }), 'top-right');
    map.once('style.load', () => {
      addOverlays(map);
      map.addSource('rel', { type: 'geojson', data: EMPTY });
      pointLayers(map, 'rel', 'rl');
      map.addSource('me', { type: 'geojson', data: EMPTY });
      map.addLayer({ id: 'me-ring', type: 'circle', source: 'me', paint: { 'circle-radius': 12, 'circle-color': 'rgba(0,0,0,0)', 'circle-stroke-color': '#f1ede2', 'circle-stroke-width': 2 } });
      map.addLayer({ id: 'me-dot', type: 'circle', source: 'me', paint: { 'circle-radius': 5, 'circle-color': '#bff23d', 'circle-stroke-color': '#0a0d0f', 'circle-stroke-width': 1.5 } });
      if (pickRef.current) { map.getCanvas().style.cursor = 'crosshair'; map.on('click', (e) => pickRef.current?.(+e.lngLat.lat.toFixed(5), +e.lngLat.lng.toFixed(5))); }
      setReady(true);
    });
    mapRef.current = map;
    return () => { map.remove(); mapRef.current = null; setReady(false); };
  }, []);

  useEffect(() => {
    const map = mapRef.current;
    if (!map || !ready) return;
    (map.getSource('boundaries') as maplibregl.GeoJSONSource).setData(boundary ? fc([{ type: 'Feature', properties: {}, geometry: boundary }]) : EMPTY);
    (map.getSource('rel') as maplibregl.GeoJSONSource).setData(fc(related.map((p) => ({ type: 'Feature', properties: { id: p.id, color: p.color }, geometry: { type: 'Point', coordinates: [p.lng, p.lat] } }))));
    (map.getSource('me') as maplibregl.GeoJSONSource).setData(point ? fc([{ type: 'Feature', properties: {}, geometry: { type: 'Point', coordinates: [point.lng, point.lat] } }]) : EMPTY);
    (map.getSource('unc') as maplibregl.GeoJSONSource).setData(point && uncertainty_m ? fc([{ type: 'Feature', properties: {}, geometry: circlePolygon(point.lng, point.lat, uncertainty_m) }]) : EMPTY);
  }, [point?.lat, point?.lng, uncertainty_m, boundary, related, ready]);

  useEffect(() => {
    const map = mapRef.current;
    if (!map || !ready) return;
    if (point) {
      const ring = ringOf(boundary);
      const far = ring && !ring.some(([x, y]) => Math.abs(x - point.lng) < 0.3 && Math.abs(y - point.lat) < 0.3);
      if (far && ring) { const [a, b, c, d] = bboxOfRings([ring, [[point.lng, point.lat]]]); map.fitBounds([[a, b], [c, d]], { padding: 40, duration: 600 }); }
      else map.easeTo({ center: [point.lng, point.lat], zoom: uncertainty_m && uncertainty_m > 1500 ? 11.5 : zoom, duration: 600 });
    } else {
      const ring = ringOf(boundary);
      if (ring) { const [a, b, c, d] = bboxOfRings([ring]); map.fitBounds([[a, b], [c, d]], { padding: 30, duration: 0 }); }
    }
  }, [point?.lat, point?.lng, ready, boundary]);

  return <div className="relative rounded-xl overflow-hidden border border-line-strong" style={{ height }}><div className="absolute inset-0"><div ref={el} style={{ width: '100%', height: '100%' }} /></div></div>;
}

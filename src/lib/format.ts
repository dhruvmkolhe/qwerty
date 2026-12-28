export const fmtUTC = (iso?: string | null) => (iso && !Number.isNaN(Date.parse(iso)) ? `${new Date(iso).toISOString().replace('T', ' ').slice(0, 16)}Z` : '—');
export const fmtDay = (iso?: string | null) => (iso && !Number.isNaN(Date.parse(iso)) ? new Date(iso).toISOString().slice(0, 10) : '—');

export function rel(iso?: string | null): string {
  if (!iso) return '—';
  const diff = Date.now() - Date.parse(iso);
  const abs = Math.abs(diff);
  const m = abs / 60000;
  const label = m < 1 ? 'just now' : m < 60 ? `${Math.round(m)}m` : m < 1440 ? `${Math.round(m / 60)}h` : m < 43200 ? `${Math.round(m / 1440)}d` : `${Math.round(m / 43200)}mo`;
  if (label === 'just now') return label;
  return diff >= 0 ? `${label} ago` : `in ${label}`;
}

export const fmtM = (m?: number | null) => (m === null || m === undefined ? 'unstated' : m >= 1000 ? `${(m / 1000).toFixed(m >= 10000 ? 0 : 1)} km` : `${Math.round(m)} m`);
export const coord = (lat: number, lng: number) => (Number.isFinite(lat) && Number.isFinite(lng) ? `${lat.toFixed(5)}, ${lng.toFixed(5)}` : '—');
export const validCoord = (lat: number, lng: number) => Number.isFinite(lat) && Number.isFinite(lng) && Math.abs(lat) <= 90 && Math.abs(lng) <= 180 && !(lat === 0 && lng === 0);
export const pct = (n: number, digits = 0) => `${(n * 100).toFixed(digits)}%`;
export const kb = (b?: number | null) => (b ? (b > 1048576 ? `${(b / 1048576).toFixed(1)} MB` : `${Math.round(b / 1024)} KB`) : '—');
export const initials = (name: string) => name.split(/\s+/).filter(Boolean).slice(0, 2).map((s) => s[0]).join('').toUpperCase();

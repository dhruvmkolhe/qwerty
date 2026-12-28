import type { Taxon } from './types';

export function speciesName(o: { taxon_id: number | null; species_text: string | null }, taxaById: Record<number, Taxon>) {
  if (o.taxon_id != null && taxaById[o.taxon_id]) return taxaById[o.taxon_id].common_name;
  return o.species_text ? `${o.species_text} (not in taxonomy)` : 'Unspecified';
}
export function sciName(o: { taxon_id: number | null }, taxaById: Record<number, Taxon>) {
  return o.taxon_id != null ? taxaById[o.taxon_id]?.scientific_name || '' : '';
}

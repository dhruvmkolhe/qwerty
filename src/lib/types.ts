export type Status = 'pending' | 'verified' | 'rejected' | 'unresolved' | 'disputed';
export type Severity = 'info' | 'low' | 'medium' | 'high';

export interface Dim { state: string; summary?: string; [k: string]: any }
export interface Dims {
  evidence_completeness?: Dim;
  location_consistency?: Dim;
  independent_corroboration?: Dim;
  reviewer_verification?: Dim;
}

export interface Profile { id: string; display_name: string; email?: string | null; role: 'admin' | 'reviewer' | 'contributor'; is_demo?: boolean; created_at?: string }

export interface Project {
  id: string; name: string; slug: string; description: string; steward: string; importance: number; region_codes: string[];
  boundary: any; sampling_start: string; sampling_end: string; rules: any; rules_version: number; created_at: string;
}

export interface Taxon {
  id: number; scientific_name: string; common_name: string; taxon_group: string; regions: string[]; active_months: number[]; rarity: string; notes?: string; reference_source?: string;
}

export interface Region { code: string; name: string; kind: string; polygon: any }

export interface Integration { key: string; label: string; status: 'active' | 'substituted' | 'unavailable'; detail: string }

export interface Obs {
  id: string; project_id: string; observer_handle: string; observer_name: string; taxon_id: number | null; species_text: string | null;
  lat: number; lng: number; uncertainty_m: number | null; observed_at: string; uploaded_at: string; status: Status; region_code: string | null;
  cover_url: string | null; evidence_count: number; dimensions: Dims | null; flag_count: number; max_severity: Severity | null; group_key: string | null;
  priority_score: number | null; priority_breakdown: any; last_reviewed_at: string | null; latest_run_id: string | null; is_demo: boolean; source: string;
}

export interface Flag {
  id: string; run_id: string; observation_id: string; code: string; category: string; severity: Severity; title: string; explanation: string;
  evidence_needed: string; details: any; related_ids: string[]; unusual: boolean; created_at: string;
}

export interface RunRow {
  id: string; batch_id: string; project_id: string; observation_id: string; rules_version: number; rules_snapshot: any; trigger: string; triggered_by: string;
  dimensions: Dims; summary: any; flag_count: number; created_at: string; flags: Flag[];
}

export interface ReviewEvent {
  id: string; observation_id: string; project_id: string; reviewer_id: string; reviewer_name: string; reviewer_role: string; decision: string;
  explanation: string; flag_codes: string[]; run_id: string | null; created_at: string;
}

export interface EvidenceRow {
  id: string; observation_id: string; url: string; kind: string; mime: string; width: number | null; height: number | null; bytes: number | null;
  original_bytes: number | null; client_resized: boolean; sha256: string | null; phash: string | null; dhash: string | null; source: string; caption: string | null; created_at: string;
}

export interface AuditRow {
  id: string; project_id: string | null; actor_id: string | null; actor_name: string; actor_role: string; action: string; entity_type: string; entity_id: string; details: any; created_at: string;
}

export interface Detail {
  observation: Obs & { notes: string; raw_submission: any; observer_id?: string | null };
  project: Project; taxon: Taxon | null; evidence: EvidenceRow[]; runs: RunRow[]; latest_run: RunRow | null; reviews: ReviewEvent[]; audit: AuditRow[];
  related: Obs[]; related_evidence: EvidenceRow[];
}

export interface QueueItem extends Omit<Obs, 'region_code' | 'evidence_count' | 'is_demo' | 'source'> {
  flags: { id: string; code: string; category: string; severity: Severity; title: string; unusual: boolean }[];
}

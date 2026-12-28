import type { Severity, Status } from './types';

export const STATUS: Record<Status, { label: string; color: string; hint: string }> = {
  pending: { label: 'Awaiting review', color: '#8aa0ad', hint: 'No human reviewer has decided yet.' },
  verified: { label: 'Verified', color: '#bff23d', hint: 'A reviewer accepted this record and explained why.' },
  rejected: { label: 'Rejected', color: '#f2735f', hint: 'A reviewer rejected this record and explained why. It is kept, not deleted.' },
  unresolved: { label: 'Unresolved', color: '#f2b84b', hint: 'A reviewer looked but needs more evidence.' },
  disputed: { label: 'Disputed', color: '#c4a1ff', hint: 'Reviewers disagree. An admin adjudication is needed.' },
};
export const STATUS_ORDER: Status[] = ['pending', 'unresolved', 'disputed', 'verified', 'rejected'];

export const SEVERITY: Record<Severity, { label: string; color: string; rank: number }> = {
  info: { label: 'Info', color: '#8aa0ad', rank: 0 },
  low: { label: 'Low', color: '#6db8ea', rank: 1 },
  medium: { label: 'Medium', color: '#f2b84b', rank: 2 },
  high: { label: 'High', color: '#f2735f', rank: 3 },
};

export const GROUPS: Record<string, { label: string; short: string; blurb: string; action: string; color: string }> = {
  duplicates: { label: 'Possible duplicates', short: 'Duplicates', blurb: 'Matching photos, or same observer, species, place and time.', action: 'Pick the canonical record; mark the rest as duplicates or distinct encounters.', color: '#c4a1ff' },
  location: { label: 'Location conflicts', short: 'Location', blurb: 'Invalid coordinates, outside the boundary, wrong region or coarse accuracy.', action: 'Ask for corrected coordinates or accept coarse location with an explanation.', color: '#f2735f' },
  unusual: { label: 'Unusual findings', short: 'Unusual', blurb: 'Rare species, seasonal conflicts or outside the reference range.', action: 'Route to an expert eye; seek a second observer. Interesting, not wrong.', color: '#f2b84b' },
  timing: { label: 'Timing questions', short: 'Timing', blurb: 'Outside the sampling period, late upload or impossible timestamps.', action: 'Decide whether to keep as opportunistic data or fix the date.', color: '#6db8ea' },
  evidence: { label: 'Evidence gaps', short: 'Evidence', blurb: 'No photo, low resolution or missing fields.', action: 'Request a better file or additional evidence from the observer.', color: '#8aa0ad' },
  fast_track: { label: 'Fast-track: clean and corroborated', short: 'Fast-track', blurb: 'No flags, complete evidence, independently recorded nearby.', action: 'Spot-check, then batch-verify with a shared explanation.', color: '#bff23d' },
  standard: { label: 'Standard check: clean, uncorroborated', short: 'Standard', blurb: 'No flags but no independent record nearby.', action: 'Quick individual look. Absence of corroboration is not a defect.', color: '#52b788' },
};
export const GROUP_ORDER = ['duplicates', 'location', 'unusual', 'timing', 'evidence', 'fast_track', 'standard'];

export type Tone = 'good' | 'warn' | 'bad' | 'neutral' | 'violet';
export const TONE_COLOR: Record<Tone, string> = { good: '#52b788', warn: '#f2b84b', bad: '#f2735f', neutral: '#8aa0ad', violet: '#c4a1ff' };

export const DIMS: Record<string, { label: string; blurb: string; states: Record<string, { label: string; tone: Tone }> }> = {
  evidence_completeness: {
    label: 'Evidence completeness', blurb: 'Is the record documented well enough to be inspected?',
    states: { complete: { label: 'Complete', tone: 'good' }, partial: { label: 'Partial', tone: 'warn' }, minimal: { label: 'Minimal', tone: 'bad' } },
  },
  location_consistency: {
    label: 'Location consistency', blurb: 'Do coordinates, boundary, region, accuracy and species range agree?',
    states: { consistent: { label: 'Consistent', tone: 'good' }, questionable: { label: 'Questionable', tone: 'warn' }, conflicting: { label: 'Conflicting', tone: 'bad' }, unknown: { label: 'Unknown', tone: 'neutral' } },
  },
  independent_corroboration: {
    label: 'Independent corroboration', blurb: 'Did a different observer record the same taxon nearby, with different photos?',
    states: { corroborated: { label: 'Corroborated', tone: 'good' }, none: { label: 'None found', tone: 'neutral' }, conflicting: { label: 'Conflicting', tone: 'bad' } },
  },
  reviewer_verification: {
    label: 'Reviewer verification', blurb: 'What has a human reviewer decided, and why?',
    states: { verified: { label: 'Verified', tone: 'good' }, awaiting: { label: 'Awaiting', tone: 'neutral' }, unresolved: { label: 'Unresolved', tone: 'warn' }, disputed: { label: 'Disputed', tone: 'violet' }, rejected: { label: 'Rejected', tone: 'bad' } },
  },
};

export const DECISIONS: { key: string; label: string; help: string; color: string }[] = [
  { key: 'verified', label: 'Verify', help: 'Accept the record into the trustworthy dataset.', color: '#bff23d' },
  { key: 'rejected', label: 'Reject', help: 'Exclude from the dataset. The record and evidence are preserved.', color: '#f2735f' },
  { key: 'request_evidence', label: 'Request evidence', help: 'Keep unresolved and say exactly what would settle it.', color: '#f2b84b' },
  { key: 'unresolved', label: 'Keep unresolved', help: 'You looked but cannot decide.', color: '#f2b84b' },
  { key: 'disputed', label: 'Mark disputed', help: 'You disagree with an earlier decision; flag for adjudication.', color: '#c4a1ff' },
  { key: 'comment', label: 'Comment only', help: 'Add a note without changing the status.', color: '#8aa0ad' },
];

export const TRIGGER_LABEL: Record<string, string> = {
  ingest: 'Ingest', rules_update: 'Rules updated', manual_single: 'Manual re-run (record)', manual_project: 'Manual re-run (project)',
};
export const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];

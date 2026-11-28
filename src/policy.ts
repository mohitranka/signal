import type { Classification, Decision, Sensitivity } from './shared/types';

/**
 * Minimum model confidence required to act on a "collapse" verdict.
 * These are starting points, NOT calibrated probabilities: tune them with eval/ data
 * from the model you actually use.
 */
export const COLLAPSE_CONFIDENCE: Record<Sensitivity, number> = {
  relaxed: 0.7,
  balanced: 0.6,
  strict: 0.5,
};
// Calibrated on 102 posts of a real feed: below 0.60 highlight precision drops (certification launches, customer-event
// posts), while 0.60 keeps the technical essays. A false highlight only draws an edge; it never hides anything.
export const HIGHLIGHT_CONFIDENCE = 0.6;

/**
 * Obvious bait, whatever the model's confidence or its reasoning score: sensationalism or engagement bait this high
 * is noise by itself. Measured on both eval splits (dev and test): catches 20 of 24 noise posts with zero substantive
 * posts wrongly hidden, and catches the kind of hyped-news post a real feed is full of, which the model rates only
 * ~55% "confidently low quality" because it argues a mechanism.
 */
export const HYPE_COLLAPSE = 0.9;

/** If the model itself scores reasoning/evidence at or above this, a collapse is treated as self-contradictory. */
const SUBSTANCE_VETO: Record<Sensitivity, number> = { relaxed: 0.5, balanced: 0.6, strict: 0.75 };

export interface PolicyOptions {
  sensitivity: Sensitivity;
  highlightEnabled: boolean;
  /** Explicit override of the sensitivity's collapse threshold (0.5–0.99), from the popup's Advanced section. */
  collapseThreshold?: number | null;
}

export type Veto = 'confidence' | 'substance' | 'no-noise';

export interface PolicyResult {
  outcome: Decision;
  /** What the model said, before thresholds/vetoes; shown in review mode. */
  modelDecision: Decision;
  reason: string;
  /** Why a collapse verdict did not collapse. Absent when nothing was overruled. */
  veto?: Veto;
}

export function decide(c: Classification, opts: PolicyOptions): PolicyResult {
  const base = { modelDecision: c.decision, reason: c.reason };
  const s = c.signals;

  // Checked before the verdict: it is a property of the post, not of the model's confidence in calling it noise.
  if (Math.max(s.sensationalism, s.engagement_bait) >= HYPE_COLLAPSE) return { ...base, outcome: 'collapse' };

  if (c.decision === 'collapse') {
    const confident = c.confidence >= (opts.collapseThreshold ?? COLLAPSE_CONFIDENCE[opts.sensitivity]);
    const hasSubstance = Math.max(s.evidence, s.reasoning) >= SUBSTANCE_VETO[opts.sensitivity];
    // Require positive evidence of noise, not merely absence of substance.
    const looksLikeNoise = Math.max(s.sensationalism, s.engagement_bait) >= 0.4 || s.originality <= 0.25;
    if (confident && !hasSubstance && looksLikeNoise) return { ...base, outcome: 'collapse' };
    // Say which gate stopped it: a kept post at 67% looks wrong next to a 60% threshold unless the other two gates show.
    const veto: Veto = !confident ? 'confidence' : hasSubstance ? 'substance' : 'no-noise';
    return { ...base, outcome: 'keep', veto };
  }

  if (c.decision === 'highlight' && opts.highlightEnabled && c.confidence >= HIGHLIGHT_CONFIDENCE) {
    return { ...base, outcome: 'highlight' };
  }
  return { ...base, outcome: 'keep' };
}

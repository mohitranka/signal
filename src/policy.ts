import { collapseReason } from './classifier/systemone';
import type { Classification, CollapseCause, Decision, Sensitivity } from './shared/types';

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

/**
 * Minimum fear-appeal probability required to collapse on the fear axis, before the substance veto.
 * Starting points only: the labelled eval run in docs/designs/implementation-plan-fear-appeals.md confirms them.
 */
export const FEAR_CONFIDENCE: Record<Sensitivity, number> = {
  relaxed: 0.8,
  balanced: 0.7,
  strict: 0.6,
};
// Calibrated on 102 posts of a real feed: below 0.60 highlight precision drops (certification launches, customer-event
// posts), while 0.60 keeps the technical essays. A false highlight only draws an edge; it never hides anything.
export const HIGHLIGHT_CONFIDENCE = 0.6;

/**
 * Obvious bait, whatever the model's confidence: sensationalism or engagement bait this high is noise by itself,
 * UNLESS the model's own evidence/reasoning clear the substance veto. Measured on both eval splits: catches 20 of 24
 * noise posts with zero substantive posts wrongly hidden. Real-feed data (61 corrections) then showed the gate hiding
 * five practical or technical posts that carried evidence or reasoning, so it now honours the same veto as the quality
 * rule instead of bypassing it.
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
  /** Which rule collapsed the post. Present only when the outcome is collapse. */
  cause?: CollapseCause;
  /** The number that met the rule's threshold: the fear score, max(sensationalism, bait), or model confidence. */
  decidingScore?: number;
  /** Why a collapse verdict did not collapse. Absent when nothing was overruled. */
  veto?: Veto;
}

const round2 = (n: number) => Math.round(n * 100) / 100;

/**
 * The thresholds actually in force. An explicit override shifts BOTH axes by the same offset from their presets, so a
 * user who raises the field to stop over-hiding does not leave the fear rule firing at its preset.
 */
export function thresholdsFor(
  sensitivity: Sensitivity,
  collapseThreshold?: number | null,
): { quality: number; fear: number } {
  const quality = collapseThreshold ?? COLLAPSE_CONFIDENCE[sensitivity];
  const delta = quality - COLLAPSE_CONFIDENCE[sensitivity];
  const fear = Math.min(0.99, Math.max(0.5, FEAR_CONFIDENCE[sensitivity] + delta));
  return { quality, fear: round2(fear) };
}

export function decide(c: Classification, opts: PolicyOptions): PolicyResult {
  const base = { modelDecision: c.decision, reason: c.reason };
  const s = c.signals;
  const t = thresholdsFor(opts.sensitivity, opts.collapseThreshold);

  // Fear is checked first: it is a property of the post, and it deliberately bypasses the substance veto and the
  // positive-noise requirement. Absence means "not assessed", so this rule never fires on a missing value.
  if (c.fear !== undefined && c.fear >= t.fear) {
    return { ...base, outcome: 'collapse', cause: 'fear', decidingScore: c.fear, reason: collapseReason('fear', s) };
  }

  // Checked before the verdict: it is a property of the post, not of the model's confidence in calling it noise.
  // It does NOT bypass the substance veto: a practical incident report written in alarm is not bait.
  const bait = Math.max(s.sensationalism, s.engagement_bait);
  const hasSubstance = Math.max(s.evidence, s.reasoning) >= SUBSTANCE_VETO[opts.sensitivity];
  if (bait >= HYPE_COLLAPSE && !hasSubstance) {
    return { ...base, outcome: 'collapse', cause: 'hype', decidingScore: bait, reason: collapseReason('hype', s) };
  }

  if (c.decision === 'collapse') {
    const confident = c.confidence >= t.quality;
    // Require positive evidence of noise, not merely absence of substance.
    const looksLikeNoise = bait >= 0.4 || s.originality <= 0.25;
    if (confident && !hasSubstance && looksLikeNoise) {
      return { ...base, outcome: 'collapse', cause: 'noise', decidingScore: c.confidence, reason: collapseReason('noise', s) };
    }
    // Say which gate stopped it: a kept post at 67% looks wrong next to a 60% threshold unless the other two gates show.
    const veto: Veto = !confident ? 'confidence' : hasSubstance ? 'substance' : 'no-noise';
    return { ...base, outcome: 'keep', veto };
  }

  if (c.decision === 'highlight' && opts.highlightEnabled && c.confidence >= HIGHLIGHT_CONFIDENCE) {
    return { ...base, outcome: 'highlight' };
  }
  return { ...base, outcome: 'keep' };
}

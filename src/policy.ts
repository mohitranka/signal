import { collapseReason } from './classifier/systemone';
import type { Classification, CollapseCause, Decision } from './shared/types';

/**
 * Starting threshold, not a calibrated probability: the user (or a fit) can change it. 0.80 is the only value where
 * the live prompt-v4 eval has no wrongly hidden post on either split (dev 0.70-0.80, test 0.80-0.85) with recall
 * unchanged.
 */
export const DEFAULT_COLLAPSE = 0.8;

/** The fear threshold sits this far above the collapse threshold, clamped to 0.99. */
export const FEAR_OFFSET = 0.1;

/** The fear-appeal threshold implied by a collapse threshold. */
export const fearThreshold = (threshold: number): number => Math.round(Math.min(0.99, threshold + FEAR_OFFSET) * 100) / 100;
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
const SUBSTANCE_VETO = 0.6;

export interface PolicyOptions {
  /** Collapse when the model is at least this confident (0.50–0.99). */
  collapseThreshold: number;
  highlightEnabled: boolean;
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

export function decide(c: Classification, opts: PolicyOptions): PolicyResult {
  const base = { modelDecision: c.decision, reason: c.reason };
  const s = c.signals;
  const quality = opts.collapseThreshold;
  const fear = fearThreshold(quality);
  // Personal disinterest is not low quality: evidence, hype and fear cannot override this reader's preferences.
  if (c.interest !== undefined) {
    const disinterest = 1 - c.interest;
    if (disinterest >= quality) return { ...base, outcome: 'collapse', cause: 'noise', decidingScore: disinterest };
    const outcome = c.decision === 'highlight' && opts.highlightEnabled && c.confidence >= HIGHLIGHT_CONFIDENCE ? 'highlight' : 'keep';
    return { ...base, outcome, ...(c.decision === 'collapse' ? { veto: 'confidence' as const } : {}) };
  }

  // Fear is checked first: it is a property of the post, and it deliberately bypasses the substance veto and the
  // positive-noise requirement. Absence means "not assessed", so this rule never fires on a missing value.
  if (c.fear !== undefined && c.fear >= fear) {
    return { ...base, outcome: 'collapse', cause: 'fear', decidingScore: c.fear, reason: collapseReason('fear', s) };
  }

  // Checked before the verdict: it is a property of the post, not of the model's confidence in calling it noise.
  // It does NOT bypass the substance veto: a practical incident report written in alarm is not bait.
  const bait = Math.max(s.sensationalism, s.engagement_bait);
  const hasSubstance = Math.max(s.evidence, s.reasoning) >= SUBSTANCE_VETO;
  if (bait >= HYPE_COLLAPSE && !hasSubstance) {
    return { ...base, outcome: 'collapse', cause: 'hype', decidingScore: bait, reason: collapseReason('hype', s) };
  }

  if (c.decision === 'collapse') {
    const confident = c.confidence >= quality;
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

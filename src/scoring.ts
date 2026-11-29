import { decide } from './policy';
import type { Classification, CollapseCause, Decision, Sensitivity } from './shared/types';

/**
 * Scoring shared by the evaluator (eval/) and the popup's "Your corrections" panel.
 * Pure and browser-safe: no Node imports, so the extension bundles the same code eval/ runs.
 */

export interface Row {
  id: string;
  source: 'synthetic' | 'user-feedback' | 'manual';
  category?: string;
  label: Decision;
  /** Other outcomes that are also acceptable (e.g. "keep or highlight"). */
  also_ok?: Decision[];
  adversarial?: boolean;
  text: string;
  quoted?: string;
  linkTitle?: string;
  linkDescription?: string;
  /** Exported feedback only: the classification the user corrected, and what produced it. */
  classification?: Classification;
  model?: string;
  prompt_version?: string;
  model_decision?: Decision;
  model_confidence?: number;
  at?: string;
  /** Exported feedback only: the classification was copied from a similar post (that post's fingerprint, estimate). */
  repeat_of?: string;
  repeat_similarity?: number;
  /** eval/repeats.jsonl: rows that are the same template share a family name. */
  family?: string;
  /** Exported feedback only: which rule collapsed the post when the user corrected it. */
  cause?: CollapseCause;
  /**
   * Is this post a fear appeal about the reader's livelihood, industry or economy? Descriptive, not prescriptive:
   * `true` does not say the post should be hidden. Absent on feedback rows and unlabelled datasets.
   */
  fear?: boolean;
}

export interface Prediction {
  row: Row;
  /** null when classification failed; scored as "keep" (fail open). */
  classification: Classification | null;
  /** Exported feedback only: the rule that collapsed the post, when one did. */
  cause?: CollapseCause;
  latencyMs?: number;
  promptTokens?: number;
  completionTokens?: number;
  httpRequests?: number;
  error?: string;
  /** The classification was copied from a similar post, not produced for this one (user corrections only). */
  copied?: boolean;
}

const ratio = (n: number, d: number) => (d === 0 ? null : n / d);

export interface Metrics {
  n: number;
  failures: number;
  collapsedCount: number;
  highlightedCount: number;
  /** Of posts Signal would collapse, fraction labeled collapse. */
  collapsePrecision: number | null;
  /** Of posts labeled collapse, fraction Signal would collapse. */
  collapseRecall: number | null;
  /**
   * Of posts labeled keep/highlight that are not fear appeals, fraction wrongly collapsed. THE number to minimize on
   * the quality axis. Rows labelled `fear: true` are excluded; unlabelled rows count as quality.
   */
  falsePositiveRate: number | null;
  falsePositives: string[];
  highlightPrecisionStrict: number | null;
  highlightPrecisionLenient: number | null;
  highlightRecall: number | null;
  confusion: Record<Decision, Record<Decision, number>>; // [label][outcome]
  /** Per-rule collapse counts, over every row. */
  collapsedByCause: Record<CollapseCause, number>;
  /** Of posts the fear rule collapsed, fraction labelled as fear appeals. */
  fearPrecision: number | null;
  /** Of posts labelled as fear appeals, fraction the policy collapsed. */
  fearCoverage: number | null;
  fearRows: number;
}

export function score(preds: Prediction[], sensitivity: Sensitivity, highlightEnabled = true, collapseThreshold?: number | null): Metrics {
  const confusion = {
    collapse: { collapse: 0, keep: 0, highlight: 0 },
    keep: { collapse: 0, keep: 0, highlight: 0 },
    highlight: { collapse: 0, keep: 0, highlight: 0 },
  } as Metrics['confusion'];
  const falsePositives: string[] = [];
  const collapsedByCause: Record<CollapseCause, number> = { fear: 0, hype: 0, noise: 0 };
  let failures = 0;
  let fearRows = 0,
    fearBlocked = 0,
    fearCollapses = 0,
    fearCollapsesOnFear = 0;
  // Quality-side denominators exclude posts labelled as fear appeals. Unlabelled rows (feedback, older data) count
  // as quality: they were judged by the same rule in the product, and excluding them would silently drop the number.
  let qualitySubstantive = 0,
    qualityFalsePositives = 0;

  for (const p of preds) {
    let outcome: Decision = 'keep';
    let cause: CollapseCause | undefined;
    const r = p.classification ? decide(p.classification, { sensitivity, highlightEnabled, collapseThreshold }) : null;
    if (r) {
      outcome = r.outcome;
      cause = r.outcome === 'collapse' ? r.cause : undefined;
    } else failures++;
    confusion[p.row.label][outcome]++;
    if (cause) collapsedByCause[cause]++;
    if (cause === 'fear') {
      fearCollapses++;
      if (p.row.fear === true) fearCollapsesOnFear++;
    }
    if (p.row.fear === true) {
      fearRows++;
      if (outcome === 'collapse') fearBlocked++;
    } else if (outcome === 'collapse' && p.row.label !== 'collapse') {
      falsePositives.push(p.row.id);
      qualityFalsePositives++;
    }
    if (p.row.label !== 'collapse' && p.row.fear !== true) qualitySubstantive++;
  }

  const col = (o: Decision) => confusion.collapse[o] + confusion.keep[o] + confusion.highlight[o];
  const labeled = (l: Decision) => confusion[l].collapse + confusion[l].keep + confusion[l].highlight;

  // Lenient highlight precision also accepts rows whose also_ok lists "highlight".
  let hlLenient = 0;
  for (const p of preds) {
    if (!p.classification) continue;
    const o = decide(p.classification, { sensitivity, highlightEnabled, collapseThreshold }).outcome;
    if (o === 'highlight' && (p.row.label === 'highlight' || p.row.also_ok?.includes('highlight'))) hlLenient++;
  }

  return {
    n: preds.length,
    failures,
    collapsedCount: col('collapse'),
    highlightedCount: col('highlight'),
    collapsePrecision: ratio(confusion.collapse.collapse, col('collapse')),
    collapseRecall: ratio(confusion.collapse.collapse, labeled('collapse')),
    falsePositiveRate: ratio(qualityFalsePositives, qualitySubstantive),
    falsePositives,
    highlightPrecisionStrict: ratio(confusion.highlight.highlight, col('highlight')),
    highlightPrecisionLenient: ratio(hlLenient, col('highlight')),
    highlightRecall: ratio(confusion.highlight.highlight, labeled('highlight')),
    confusion,
    collapsedByCause,
    fearPrecision: ratio(fearCollapsesOnFear, fearCollapses),
    fearCoverage: ratio(fearBlocked, fearRows),
    fearRows,
  };
}

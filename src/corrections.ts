import { decide, fearThreshold } from './policy';
import { parseRecord } from './classifier/parse';
import { score, type Prediction, type Row } from './scoring';
import { isVerdict } from './shared/feedback';
import type { ClassificationRecord, CollapseCause, Decision, FeedbackEntry } from './shared/types';

/**
 * "Your corrections": replay the user's feedback through the feed's own policy (via score(), shared with eval/)
 * to see, per sensitivity, what would have been wrongly hidden or missed. Pure and browser-safe.
 */

/** Below this many corrections on a side, that side's count is reported as too few to mean anything. */
export const MIN_PER_SIDE = 10;


export type ExclusionReason = 'no-classification' | 'different-model' | 'different-prompt';

/** One correction: the user's label and, if stored, the classification it corrected (validated here). */
export interface CorrectionInput {
  id: string;
  label: Decision;
  record?: unknown;
}

export interface Excluded {
  id: string;
  reason: ExclusionReason;
  model?: string;
  promptVersion?: string;
}

export interface Target {
  model: string;
  promptVersion: string;
}

const toPrediction = (id: string, label: Decision, rec: ClassificationRecord): Prediction => ({
  row: { id, source: 'user-feedback', label, text: '' },
  classification: rec.classification,
  ...(rec.repeatOf ? { copied: true } : {}),
  ...(rec.cause ? { cause: rec.cause } : {}),
});

/** Keep corrections whose classification came from the target model and prompt version; say why the rest were left out. */
export function partitionCorrections(
  items: CorrectionInput[],
  target: Target,
  opts: { anyPrompt?: boolean } = {},
): { included: Prediction[]; excluded: Excluded[] } {
  const included: Prediction[] = [];
  const excluded: Excluded[] = [];
  for (const item of items) {
    const rec = parseRecord(item.record);
    if (!rec) excluded.push({ id: item.id, reason: 'no-classification' });
    else if (rec.model !== target.model) excluded.push({ id: item.id, reason: 'different-model', model: rec.model, promptVersion: rec.promptVersion });
    else if (rec.promptVersion !== target.promptVersion && (!opts.anyPrompt ||
      ((rec.promptVersion.includes('-p-') || target.promptVersion.includes('-p-')) &&
        !(rec.promptVersion.includes('-p-') && target.promptVersion.includes('-p-') &&
          rec.promptVersion.split('-p-')[0] === target.promptVersion.split('-p-')[0])))) {
      excluded.push({ id: item.id, reason: 'different-prompt', model: rec.model, promptVersion: rec.promptVersion });
    }
    // anyPrompt: the question set changed, but the quality questions did not, so earlier verdicts are still scorable
    // against the current policy. Personalized hashes under the same algorithm accumulate historical predictions:
    // these measure what happened with each then-current pool, not a replay under today's pool.
    else included.push(toPrediction(item.id, item.label, rec));
  }
  return { included, excluded };
}

export interface CorrectionGroup extends Target {
  included: Prediction[];
}

/** For the evaluator: one group per (model, prompt version), largest first. Only unusable rows are left out. */
export function groupCorrections(items: CorrectionInput[]): { groups: CorrectionGroup[]; excluded: Excluded[] } {
  const byKey = new Map<string, CorrectionGroup>();
  const excluded: Excluded[] = [];
  for (const item of items) {
    const rec = parseRecord(item.record);
    if (!rec) {
      excluded.push({ id: item.id, reason: 'no-classification' });
      continue;
    }
    const key = JSON.stringify([rec.model, rec.promptVersion]);
    let g = byKey.get(key);
    if (!g) byKey.set(key, (g = { model: rec.model, promptVersion: rec.promptVersion, included: [] }));
    g.included.push(toPrediction(item.id, item.label, rec));
  }
  const groups = [...byKey.values()].sort(
    (a, b) => b.included.length - a.included.length || a.model.localeCompare(b.model) || a.promptVersion.localeCompare(b.promptVersion),
  );
  return { groups, excluded };
}

export interface CorrectionReport {
  /** The threshold these counts were computed at. */
  threshold: number;
  /** Marked worth keeping (or highlight), but the policy would collapse it. */
  wronglyHidden: number;
  /** Marked low quality, but the policy would keep or highlight it. */
  missed: number;
  keptTotal: number;
  lowQualityTotal: number;
  hiddenMeaningful: boolean;
  missedMeaningful: boolean;
  /** Corrections on verdicts copied from a similar post (included in the totals above). */
  copiedTotal: number;
  copiedWronglyHidden?: number;
  copiedMissed?: number;
  /** Which rule wrongly hid the kept posts. */
  wronglyHiddenByCause: Record<CollapseCause | 'unknown', number>;
}

export function correctionReport(included: Prediction[], opts: { threshold: number }): CorrectionReport {
  let keptTotal = 0;
  let lowQualityTotal = 0;
  for (const p of included) {
    if (p.row.label === 'collapse') lowQualityTotal++;
    else keptTotal++;
  }
  const copied = included.filter((p) => p.copied);
  const counts = (preds: Prediction[]) => {
    const c = score(preds, opts.threshold).confusion;
    return { wronglyHidden: c.keep.collapse + c.highlight.collapse, missed: c.collapse.keep + c.collapse.highlight };
  };
  const all = counts(included);
  const byCause: Record<CollapseCause | 'unknown', number> = { fear: 0, hype: 0, noise: 0, unknown: 0 };
  for (const p of included) {
    if (p.row.label === 'collapse' || !p.classification) continue;
    const r = decide(p.classification, { collapseThreshold: opts.threshold, highlightEnabled: true });
    if (r.outcome === 'collapse') byCause[r.cause ?? 'unknown']++;
  }
  const report: CorrectionReport = {
    threshold: opts.threshold,
    ...all,
    keptTotal,
    lowQualityTotal,
    hiddenMeaningful: keptTotal >= MIN_PER_SIDE,
    missedMeaningful: lowQualityTotal >= MIN_PER_SIDE,
    copiedTotal: copied.length,
    wronglyHiddenByCause: byCause,
  };
  if (copied.length) {
    const cp = counts(copied);
    report.copiedWronglyHidden = cp.wronglyHidden;
    report.copiedMissed = cp.missed;
  }
  return report;
}

/** Stored feedback (new and older entries) as correction inputs, keyed by content fingerprint. */
export function feedbackToInputs(all: Record<string, FeedbackEntry>): CorrectionInput[] {
  // Entries with an invalid verdict are not corrections; skip them rather than let one bad entry break the report.
  return Object.entries(all)
    .filter(([, e]) => e && isVerdict(e.verdict))
    .map(([id, e]) => ({ id, label: e.verdict, ...(e.classified !== undefined ? { record: e.classified } : {}) }));
}

/** Exported / eval rows as correction inputs. */
export function rowsToInputs(rows: Row[]): CorrectionInput[] {
  return rows.map((r) =>
    r.classification !== undefined
      ? {
          id: r.id,
          label: r.label,
          record: {
            classification: r.classification,
            model: r.model,
            promptVersion: r.prompt_version,
            ...(r.repeat_of !== undefined ? { repeatOf: { fp: r.repeat_of, similarity: r.repeat_similarity } } : {}),
            ...(r.cause !== undefined ? { cause: r.cause } : {}),
          },
        }
      : { id: r.id, label: r.label },
  );
}

export interface Calibration {
  /** Quality threshold as a 0-1 fraction. */
  threshold: number;
  /** Fear threshold that the same override would produce (it shifts both axes). */
  fearThreshold: number;
  currentThreshold: number;
  wronglyHidden: { before: number; after: number };
  missed: { before: number; after: number };
  caught: { before: number; after: number };
  changed: boolean;
  /** Either side has fewer than MIN_PER_SIDE marks: the fit is allowed but should be read as provisional. */
  smallSample: boolean;
}

/**
 * Propose the collapse threshold that best fits the user's corrections, for the popup's "calibrate" action.
 *
 * This is a fit to the marks that exist, not to the feed: every entry is a post the user disagreed with, so the
 * counts are errors and the proposal is the threshold that makes the fewest of them recur. A wrongly hidden post
 * costs three times a miss, following the project rule. Any number of marks is accepted; below MIN_PER_SIDE on either
 * side the result is flagged `smallSample` so the caller can say it is provisional. Returns null only with no marks.
 */
export function suggestCalibration(
  included: Prediction[],
  current: { threshold: number },
): Calibration | null {
  if (included.length === 0) return null;
  const kept = included.filter((p) => p.row.label !== 'collapse').length;
  const low = included.length - kept;
  const smallSample = kept < MIN_PER_SIDE || low < MIN_PER_SIDE;

  const currentThreshold = current.threshold;
  const score = (threshold: number) => {
    let wronglyHidden = 0,
      missed = 0,
      caught = 0;
    for (const p of included) {
      const o = p.classification ? decide(p.classification, { collapseThreshold: threshold, highlightEnabled: true }).outcome : 'keep';
      if (p.row.label === 'collapse') o === 'collapse' ? caught++ : missed++;
      else if (o === 'collapse') wronglyHidden++;
    }
    return { wronglyHidden, missed, caught, cost: 3 * wronglyHidden + missed };
  };

  let best = Math.round(currentThreshold * 100) / 100;
  let bestScore = score(best);
  for (let i = 50; i <= 99; i++) {
    const t = i / 100;
    const s = score(t);
    // Prefer a lower cost; on a tie, the smaller move from the current setting, then the higher threshold.
    if (s.cost < bestScore.cost || (s.cost === bestScore.cost && Math.abs(t - currentThreshold) < Math.abs(best - currentThreshold))) {
      best = t;
      bestScore = s;
    }
  }
  const before = score(currentThreshold);
  const after = score(best);
  return {
    threshold: best,
    fearThreshold: fearThreshold(best),
    currentThreshold,
    wronglyHidden: { before: before.wronglyHidden, after: after.wronglyHidden },
    missed: { before: before.missed, after: after.missed },
    caught: { before: before.caught, after: after.caught },
    changed: Math.abs(best - currentThreshold) >= 0.005,
    smallSample,
  };
}

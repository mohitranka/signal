import { readFileSync } from 'node:fs';
import { coerceClassification } from '../src/classifier/parse';
import { FP_PATTERN } from '../src/shared/feedback';
import { REPEAT_THRESHOLD } from '../src/shared/similarity';
import type { PostInput } from '../src/shared/types';
import { score, type Metrics, type Prediction, type Row } from '../src/scoring';

// Scoring lives in src/scoring.ts so the extension popup runs the same code. Re-exported for eval/ callers.
export { score, type Metrics, type Prediction, type Row };

export function loadDataset(path: string, opts: { requireFear?: boolean } = {}): Row[] {
  const rows: Row[] = [];
  const seen = new Set<string>();
  readFileSync(path, 'utf8')
    .split('\n')
    .filter((l) => l.trim())
    .forEach((line, i) => {
      const r = JSON.parse(line) as Row;
      if (!r.id || seen.has(r.id)) throw new Error(`${path}:${i + 1}: missing or duplicate id`);
      if (!['collapse', 'keep', 'highlight'].includes(r.label)) throw new Error(`${path}:${i + 1}: bad label`);
      if (!r.text || typeof r.text !== 'string') throw new Error(`${path}:${i + 1}: missing text`);
      if (!['synthetic', 'user-feedback', 'manual'].includes(r.source)) throw new Error(`${path}:${i + 1}: bad source`);
      // Exported feedback carries the classification it corrected; validate it like live model output.
      if (r.classification !== undefined) {
        try {
          r.classification = coerceClassification(r.classification);
        } catch {
          throw new Error(`${path}:${i + 1}: bad classification`);
        }
      }
      if (r.cause !== undefined && !['fear', 'hype', 'noise'].includes(r.cause)) throw new Error(`${path}:${i + 1}: bad cause`);
      // Descriptive label, not an outcome: false and absent are different. Synthetic rows must carry it when scored.
      if (r.fear !== undefined && typeof r.fear !== 'boolean') throw new Error(`${path}:${i + 1}: bad fear label`);
      if (opts.requireFear && r.source === 'synthetic' && r.fear === undefined) {
        throw new Error(`${path}:${i + 1}: missing fear label on ${r.id}`);
      }
      if (r.family !== undefined && (typeof r.family !== 'string' || !r.family)) throw new Error(`${path}:${i + 1}: bad family`);
      // A correction on a copied verdict names the post it was copied from; both fields or neither.
      if (r.repeat_of !== undefined || r.repeat_similarity !== undefined) {
        if (typeof r.repeat_of !== 'string' || !FP_PATTERN.test(r.repeat_of)) throw new Error(`${path}:${i + 1}: bad repeat_of`);
        const s = r.repeat_similarity;
        if (typeof s !== 'number' || !Number.isFinite(s) || s < REPEAT_THRESHOLD || s > 1) throw new Error(`${path}:${i + 1}: bad repeat_similarity`);
      }
      seen.add(r.id);
      rows.push(r);
    });
  return rows;
}

export const toInput = (r: Row): PostInput => ({
  text: r.text,
  ...(r.quoted ? { quoted: r.quoted } : {}),
  ...(r.linkTitle ? { linkTitle: r.linkTitle } : {}),
  ...(r.linkDescription ? { linkDescription: r.linkDescription } : {}),
});

const pct = (v: number | null) => (v === null ? 'n/a' : `${(v * 100).toFixed(1)}%`);

export function formatMetrics(name: string, m: Metrics): string {
  const c = m.confusion;
  const causes = `fear=${m.collapsedByCause.fear} hype=${m.collapsedByCause.hype} quality=${m.collapsedByCause.noise}`;
  return [
    `  ${name.padEnd(9)} collapse P=${pct(m.collapsePrecision)} R=${pct(m.collapseRecall)} | FPR(substantive, non-fear)=${pct(m.falsePositiveRate)} (${m.falsePositives.length}) | highlight P=${pct(m.highlightPrecisionStrict)} (lenient ${pct(m.highlightPrecisionLenient)}) R=${pct(m.highlightRecall)}`,
    `            fear P=${pct(m.fearPrecision)} coverage=${pct(m.fearCoverage)} (${m.fearRows} labelled) | collapsed by ${causes}`,
    `            confusion label→outcome  collapse:[${c.collapse.collapse},${c.collapse.keep},${c.collapse.highlight}]  keep:[${c.keep.collapse},${c.keep.keep},${c.keep.highlight}]  highlight:[${c.highlight.collapse},${c.highlight.keep},${c.highlight.highlight}]  (cols: collapse,keep,highlight; includes fear rows)`,
  ].join('\n');
}

export interface SweepRow {
  threshold: number;
  wronglyHidden: number;
  missed: number;
  caught: number;
  /** Same cost as the popup's calibration fit: a wrongly hidden post costs three times a miss. */
  cost: number;
}

/**
 * What the labelled rows would look like at each threshold, so a single run shows the trade-off instead of one point.
 * Counts match the calibration fit: kept/highlight rows collapsed (fear rows excluded, as on the quality axis) and
 * labelled-collapse rows not collapsed.
 */
export function thresholdSweep(preds: Prediction[], opts: { from?: number; to?: number; step?: number } = {}): SweepRow[] {
  const { from = 50, to = 95, step = 5 } = opts;
  const rows: SweepRow[] = [];
  for (let i = from; i <= to; i += step) {
    const threshold = i / 100;
    const m = score(preds, threshold);
    const wronglyHidden = m.falsePositives.length;
    const missed = m.confusion.collapse.keep + m.confusion.collapse.highlight;
    rows.push({ threshold, wronglyHidden, missed, caught: m.confusion.collapse.collapse, cost: 3 * wronglyHidden + missed });
  }
  return rows;
}

export function formatSweep(rows: SweepRow[], current: number): string {
  const lines = [`  ${'threshold'.padEnd(10)}${'wrongly hidden'.padStart(15)}${'missed'.padStart(8)}${'caught'.padStart(8)}${'cost'.padStart(6)}`];
  for (const r of rows) {
    const mark = Math.abs(r.threshold - current) < 0.005 ? ' *' : '';
    lines.push(
      `  ${(r.threshold.toFixed(2) + mark).padEnd(10)}${String(r.wronglyHidden).padStart(15)}${String(r.missed).padStart(8)}${String(r.caught).padStart(8)}${String(r.cost).padStart(6)}`,
    );
  }
  return lines.join('\n');
}

export function percentile(values: number[], p: number): number | null {
  if (!values.length) return null;
  const s = [...values].sort((a, b) => a - b);
  return s[Math.min(s.length - 1, Math.ceil((p / 100) * s.length) - 1)]!;
}

export function usageSummary(preds: Prediction[], inPricePerM?: number, outPricePerM?: number): string {
  const lat = preds.map((p) => p.latencyMs).filter((v): v is number => v !== undefined);
  const inTok = preds.reduce((a, p) => a + (p.promptTokens ?? 0), 0);
  const outTok = preds.reduce((a, p) => a + (p.completionTokens ?? 0), 0);
  const reqs = preds.reduce((a, p) => a + (p.httpRequests ?? 0), 0);
  const lines = [
    `  requests=${reqs} for ${preds.length} posts | tokens in=${inTok} out=${outTok} | per post: ${(inTok / Math.max(1, preds.length)).toFixed(0)} in / ${(outTok / Math.max(1, preds.length)).toFixed(0)} out`,
    `  latency p50=${percentile(lat, 50) ?? 'n/a'}ms p95=${percentile(lat, 95) ?? 'n/a'}ms`,
  ];
  if (inPricePerM !== undefined && outPricePerM !== undefined) {
    const cost = (inTok * inPricePerM + outTok * outPricePerM) / 1e6;
    lines.push(`  estimated cost: $${cost.toFixed(4)} total, $${((cost / Math.max(1, preds.length)) * 1000).toFixed(3)} per 1,000 posts (from supplied prices)`);
  }
  return lines.join('\n');
}

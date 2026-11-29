import { describe, expect, it } from 'vitest';
import { mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { formatSweep, loadDataset, score, thresholdSweep, type Prediction, type Row } from '../eval/lib';
import { cls, gem, noise } from './helpers';

const dev = loadDataset('eval/dev.jsonl');
const test = loadDataset('eval/test.jsonl');

describe('evaluation datasets', () => {
  it('has at least 100 examples across separate dev and test splits', () => {
    expect(dev.length + test.length).toBeGreaterThanOrEqual(100);
    expect(dev.length).toBeGreaterThanOrEqual(50);
    expect(test.length).toBeGreaterThanOrEqual(50);
  });
  it('shares no ids or texts between dev and test', () => {
    const devTexts = new Set(dev.map((r) => r.text.toLowerCase()));
    expect(test.filter((r) => devTexts.has(r.text.toLowerCase()))).toEqual([]);
    expect(new Set([...dev, ...test].map((r) => r.id)).size).toBe(dev.length + test.length);
  });
  it('labels every synthetic row as synthetic and keeps all three labels well represented', () => {
    for (const set of [dev, test]) {
      expect(set.every((r) => r.source === 'synthetic')).toBe(true);
      // Every row a quality run scores carries the descriptive fear label.
      expect(set.every((r) => typeof r.fear === 'boolean')).toBe(true);
      for (const l of ['collapse', 'keep', 'highlight'] as const) expect(set.filter((r) => r.label === l).length).toBeGreaterThanOrEqual(10);
      expect(set.filter((r) => r.adversarial).length).toBeGreaterThanOrEqual(8);
    }
  });

  it('requires the fear label only on synthetic rows when asked, with the row id in the error', () => {
    const dir = mkdtempSync(join(tmpdir(), 'signal-eval-'));
    const file = join(dir, 'rows.jsonl');
    const base = { id: 'x1', source: 'synthetic', label: 'keep', text: 'A post.' };
    writeFileSync(file, JSON.stringify(base) + '\n');
    expect(() => loadDataset(file)).not.toThrow();
    expect(() => loadDataset(file, { requireFear: true })).toThrow(/x1/);
    writeFileSync(file, JSON.stringify({ ...base, fear: true }) + '\n');
    expect(loadDataset(file, { requireFear: true })[0]!.fear).toBe(true);
  });
  it('covers the required topic areas in each split', () => {
    const wanted = ['ai-hype', 'ai-doom', 'economics', 'politics', 'philosophy', 'science', 'management', 'career', 'motivational', 'engagement', 'product-announcement', 'promotional', 'short-insight', 'long-empty', 'incident|engineering', 'research'];
    for (const [name, set] of [['dev', dev], ['test', test]] as const) {
      const cats = set.map((r) => r.category ?? '').join(' ');
      for (const w of wanted) expect(new RegExp(w).test(cats), `${name} lacks ${w}`).toBe(true);
    }
  });
  it('rejects malformed rows', () => {
    expect(() => loadDataset('eval/__missing__.jsonl')).toThrow();
  });
});

describe('metrics', () => {
  const row = (id: string, label: Row['label'], also_ok?: Row['also_ok']): Row => ({ id, source: 'synthetic', label, text: id, ...(also_ok ? { also_ok } : {}) });
  const preds: Prediction[] = [
    { row: row('a', 'collapse'), classification: noise() }, // TP
    { row: row('b', 'collapse'), classification: cls() }, // FN
    { row: row('c', 'keep'), classification: noise() }, // FP
    { row: row('d', 'highlight'), classification: gem() }, // TP highlight
    { row: row('e', 'keep', ['highlight']), classification: gem() }, // lenient highlight
    { row: row('f', 'keep'), classification: null }, // failure => keep
  ];
  it('computes precision, recall, false-positive rate, and highlight precision', () => {
    const m = score(preds, 0.6);
    expect(m.collapsePrecision).toBeCloseTo(1 / 2);
    expect(m.collapseRecall).toBeCloseTo(1 / 2);
    expect(m.falsePositiveRate).toBeCloseTo(1 / 4);
    expect(m.falsePositives).toEqual(['c']);
    expect(m.highlightPrecisionStrict).toBeCloseTo(1 / 2);
    expect(m.highlightPrecisionLenient).toBeCloseTo(1);
    expect(m.failures).toBe(1);
  });
  it('sweeps the threshold with the same cost as the calibration fit', () => {
    const p: Prediction[] = [
      { row: row('a', 'collapse'), classification: noise(0.97) },
      { row: row('b', 'keep'), classification: noise(0.65) },
      { row: row('c', 'highlight'), classification: noise(0.9) },
    ];
    const rows = thresholdSweep(p, { from: 60, to: 80, step: 10 });
    expect(rows).toEqual([
      { threshold: 0.6, wronglyHidden: 2, missed: 0, caught: 1, cost: 6 },
      { threshold: 0.7, wronglyHidden: 1, missed: 0, caught: 1, cost: 3 },
      { threshold: 0.8, wronglyHidden: 1, missed: 0, caught: 1, cost: 3 },
    ]);
    expect(formatSweep(rows, 0.7)).toContain('0.70 *');
    expect(formatSweep(rows, 0.7)).not.toContain('0.60 *');
  });

  it('responds to the threshold', () => {
    const p = [{ row: row('x', 'collapse'), classification: noise(0.65) }];
    expect(score(p, 0.7).collapsedCount).toBe(0);
    expect(score(p, 0.5).collapsedCount).toBe(1);
  });
});

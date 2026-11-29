import { describe, expect, it } from 'vitest';
import { decide, fearThreshold } from '../src/policy';
import { cls, noise } from './helpers';

const opts = { collapseThreshold: 0.6, highlightEnabled: true };

/** A fear appeal strong enough to fire, with evidence/reasoning high enough that the substance veto would stop noise. */
const fearful = (fear: number) => cls({ decision: 'keep', fear, signals: { evidence: 1, reasoning: 1, sensationalism: 0.1, engagement_bait: 0.1, originality: 0.9 } });

describe('fear rule', () => {
  it('fires at and above the fear threshold, and not below', () => {
    expect(decide(fearful(fearThreshold(0.6)), opts).outcome).toBe('collapse');
    expect(decide(fearful(fearThreshold(0.6) - 0.01), opts).outcome).toBe('keep');
    expect(decide(fearful(fearThreshold(0.9)), { ...opts, collapseThreshold: 0.9 }).outcome).toBe('collapse');
  });

  it('never fires when the provider did not answer the question', () => {
    const r = decide(cls({ decision: 'collapse', signals: { evidence: 0.05, reasoning: 0.05, originality: 0.1, sensationalism: 0.5, engagement_bait: 0.5 } }), opts);
    expect(r.cause).not.toBe('fear');
  });

  it('bypasses the substance veto and names itself the cause, with the score that decided', () => {
    const r = decide(fearful(0.84), opts);
    expect(r).toMatchObject({ outcome: 'collapse', cause: 'fear', decidingScore: 0.84 });
    expect(r.reason).toMatch(/alarm/i);
  });

  it('is checked before hype, so a fear appeal gets the fear sentence', () => {
    const r = decide(cls({ decision: 'keep', fear: 0.75, signals: { sensationalism: 0.95, engagement_bait: 0.95 } }), opts);
    expect(r).toMatchObject({ outcome: 'collapse', cause: 'fear' });
  });

  it('attributes the existing quality and hype paths', () => {
    expect(decide(noise(), opts)).toMatchObject({ outcome: 'collapse', cause: 'noise', decidingScore: noise().confidence });
    expect(decide(cls({ decision: 'keep', signals: { sensationalism: 0.95 } }), opts)).toMatchObject({ outcome: 'collapse', cause: 'hype' });
    expect(decide(cls(), opts).cause).toBeUndefined();
    expect(decide(cls({ decision: 'highlight' }), opts).cause).toBeUndefined();
  });

  it('hype honours the substance veto: a practical post written in alarm is not bait', () => {
    const substantial = cls({ decision: 'keep', signals: { sensationalism: 0.98, engagement_bait: 0.2, evidence: 0.8, reasoning: 0.7 } });
    expect(decide(substantial, opts).outcome).toBe('keep');
    const thin = cls({ decision: 'keep', signals: { sensationalism: 0.95, engagement_bait: 0.2, evidence: 0.2, reasoning: 0.1 } });
    expect(decide(thin, opts)).toMatchObject({ outcome: 'collapse', cause: 'hype' });
  });
});

describe('thresholds', () => {
  it('puts the fear threshold a fixed offset above the collapse threshold, clamped to 0.99', () => {
    expect(fearThreshold(0.5)).toBe(0.6);
    expect(fearThreshold(0.6)).toBe(0.7);
    expect(fearThreshold(0.93)).toBe(0.99);
    expect(fearThreshold(0.95)).toBe(0.99);
  });

  it('the threshold controls both decisions', () => {
    const candidate = cls({ decision: 'collapse', confidence: 0.55, fear: 0.55, signals: { originality: 0.1, evidence: 0.05, reasoning: 0.05, sensationalism: 0.5, engagement_bait: 0.5 } });
    expect(decide(candidate, { ...opts, collapseThreshold: 0.5 }).outcome).toBe('collapse');
    expect(decide(candidate, { ...opts, collapseThreshold: 0.6 }).outcome).toBe('keep');
  });
});

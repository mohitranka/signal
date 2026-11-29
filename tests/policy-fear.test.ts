import { describe, expect, it } from 'vitest';
import { decide, thresholdsFor } from '../src/policy';
import { cls, noise } from './helpers';

const opts = { sensitivity: 'balanced' as const, highlightEnabled: true };

/** A fear appeal strong enough to fire, with evidence/reasoning high enough that the substance veto would stop noise. */
const fearful = (fear: number) => cls({ decision: 'keep', fear, signals: { evidence: 1, reasoning: 1, sensationalism: 0.1, engagement_bait: 0.1, originality: 0.9 } });

describe('fear rule', () => {
  it('fires at and above each sensitivity threshold, and not below', () => {
    expect(decide(fearful(0.7), opts).outcome).toBe('collapse');
    expect(decide(fearful(0.69), opts).outcome).toBe('keep');
    expect(decide(fearful(0.8), { ...opts, sensitivity: 'relaxed' }).outcome).toBe('collapse');
    expect(decide(fearful(0.79), { ...opts, sensitivity: 'relaxed' }).outcome).toBe('keep');
    expect(decide(fearful(0.6), { ...opts, sensitivity: 'strict' }).outcome).toBe('collapse');
    expect(decide(fearful(0.59), { ...opts, sensitivity: 'strict' }).outcome).toBe('keep');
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

describe('thresholdsFor', () => {
  it('returns the presets when no override is set', () => {
    expect(thresholdsFor('balanced')).toEqual({ quality: 0.6, fear: 0.7 });
    expect(thresholdsFor('relaxed', null)).toEqual({ quality: 0.7, fear: 0.8 });
    expect(thresholdsFor('strict')).toEqual({ quality: 0.5, fear: 0.6 });
  });

  it('shifts BOTH axes by the same offset, so raising the override cannot leave fear firing at its preset', () => {
    expect(thresholdsFor('balanced', 0.95)).toEqual({ quality: 0.95, fear: 0.99 });
    expect(thresholdsFor('balanced', 0.5)).toEqual({ quality: 0.5, fear: 0.6 });
  });

  it('the override applies to the fear decision too', () => {
    expect(decide(fearful(0.6), { ...opts, collapseThreshold: 0.5 }).outcome).toBe('collapse');
    expect(decide(fearful(0.6), { ...opts, collapseThreshold: 0.9 }).outcome).toBe('keep');
  });
});

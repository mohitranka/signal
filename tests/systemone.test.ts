import { describe, expect, it, vi } from 'vitest';
import { classifyPost, type ClientConfig } from '../src/classifier/client';
import { isSystemOneEndpoint, parseSystemOne, systemOneBody } from '../src/classifier/systemone';
import { ParseError } from '../src/classifier/parse';

const cfg: ClientConfig = {
  endpoint: 'https://opencode.ai/inference/go/systemone/v1',
  model: 'jev-1.14',
  apiKey: 'sk-secret',
  timeoutMs: 1000,
};

/** A System One response: a choice verdict, a reason category and one score per asked signal. */
const reply = (over: Record<string, unknown> = {}) =>
  new Response(
    JSON.stringify({
      model: 'jev-1.14',
      answers: {
        noise: { type: 'noul', noul: 0.96 },
        standout: { type: 'noul', noul: 0.02 },
        originality: { type: 'score', score: 0.2 },
        evidence: { type: 'score', score: 0 },
        reasoning: { type: 'score', score: 0.5 },
        sensationalism: { type: 'score', score: 2 },
        engagement_bait: { type: 'score', score: 1 },
        ...over,
      },
      usage: { input_tokens: 361, output_tokens: 33 },
    }),
    { status: 200 },
  );

describe('system one endpoint detection', () => {
  it('is used only for the decision API, not for chat completions', () => {
    expect(isSystemOneEndpoint('https://opencode.ai/inference/go/systemone/v1')).toBe(true);
    expect(isSystemOneEndpoint('https://opencode.ai/inference/go/systemone/v1/')).toBe(true);
    expect(isSystemOneEndpoint('https://opencode.ai/zen/go/v1')).toBe(false);
    expect(isSystemOneEndpoint('https://api.typesafe.ai/v1')).toBe(true); // TypeSafe's own host
    expect(isSystemOneEndpoint('https://api.example.com/v1')).toBe(false); // a chat endpoint
    expect(isSystemOneEndpoint('not a url')).toBe(false);
  });
});

describe('systemOneBody', () => {
  it('asks for the verdict and the signals the policy uses, in one request — and nothing whose answer could disagree', () => {
    const body = systemOneBody('jev-1.14', { text: 'Ship it', quoted: 'original' }) as any;
    expect(body.model).toBe('jev-1.14');
    expect(body.state.post).toEqual({ text: 'Ship it', quoted: 'original' });
    expect(body.questions.noise.type).toBe('noul');
    expect(body.questions.standout.type).toBe('noul');
    expect(body.questions.fear.type).toBe('noul');
    expect(body.questions.fear.instructions).toMatch(/reader's own job/);
    expect(body.questions.verdict).toBeUndefined(); // a three-way choice hedges on real posts
    for (const s of ['originality', 'evidence', 'reasoning', 'sensationalism', 'engagement_bait']) {
      expect(body.questions[s].type).toBe('score');
      expect(body.questions[s].criteria).toHaveLength(3);
    }
    // A separately answered reason category could contradict the verdict (it cannot see it), so there is none.
    expect(body.questions.reason).toBeUndefined();
    expect(body.questions.usefulness).toBeUndefined(); // no decision consults it
    expect(JSON.stringify(body.questions)).not.toContain('Ship it'); // post text never in the questions
  });

  it('omits the fear question for a provider that rejected it', () => {
    const body = systemOneBody('jev-1.14', { text: 'Ship it' }, false) as any;
    expect(body.questions.fear).toBeUndefined();
    expect(body.questions.noise.type).toBe('noul'); // the rest of the request is unchanged
  });
});

describe('parseSystemOne', () => {
  it('maps answers to a classification: scores become 0/0.5/1, the reason is derived from them', () => {
    const c = parseSystemOne(JSON.parse(JSON.stringify({
      answers: {
        noise: { type: 'noul', noul: 0.96 },
        standout: { type: 'noul', noul: 0.03 },
        originality: { score: 0 },
        evidence: { score: 1 },
        reasoning: { score: 2 },
        sensationalism: { score: 1 },
      },
    })));
    expect(c.decision).toBe('collapse');
    expect(c.confidence).toBe(0.96);
    expect(c.reason).toBe('Generic thought leadership with no specifics.');
    expect(c.signals).toMatchObject({ originality: 0, evidence: 0.5, reasoning: 1, sensationalism: 0.5, engagement_bait: 0.5, usefulness: 0.5 });
  });

  it('a collapse is never described as substantive, whatever the raw answers say (regression)', () => {
    const c = parseSystemOne({
      answers: {
        noise: { type: 'noul', noul: 0.91 },
        standout: { type: 'noul', noul: 0.02 },
        originality: { score: 0 },
        evidence: { score: 0 },
        reasoning: { score: 0 },
        sensationalism: { score: 0 },
        engagement_bait: { score: 2 },
      },
    });
    expect(c.reason).toBe('Engagement bait: asks for reactions without substance.');
    expect(c.reason).not.toMatch(/substantive|critique|insight|evidence/i);
  });

  it('a highlight is described by what carries it: evidence before reasoning', () => {
    const answers = (evidence: number, reasoning: number) => ({
      answers: {
        noise: { type: 'noul', noul: 0.05 },
        standout: { type: 'noul', noul: 0.9 },
        evidence: { score: evidence },
        reasoning: { score: reasoning },
      },
    });
    expect(parseSystemOne(answers(2, 0)).reason).toBe('Specific, checkable evidence or firsthand experience.');
    expect(parseSystemOne(answers(0, 2)).reason).toBe('A substantive argument with real reasoning.');
  });

  it('fails open on a malformed answer', () => {
    expect(() => parseSystemOne({})).toThrow(ParseError);
    expect(() => parseSystemOne({ answers: { noise: { noul: 0.9 } } })).toThrow(ParseError); // standout missing
    expect(() => parseSystemOne({ answers: { noise: { noul: 'yes' }, standout: { noul: 0.1 } } })).toThrow(ParseError);
  });

  it('keeps the fear probability when it is a usable number, and omits it otherwise', () => {
    const base = (fear: unknown) => ({ answers: { noise: { noul: 0.2 }, standout: { noul: 0.1 }, fear } });
    expect(parseSystemOne(base({ noul: 0.75 })).fear).toBe(0.75);
    expect('fear' in parseSystemOne(base(undefined))).toBe(false);
    expect('fear' in parseSystemOne(base({ noul: 1.2 }))).toBe(false); // out of range
    expect('fear' in parseSystemOne(base({ noul: 'high' }))).toBe(false); // not a number
  });
});

describe('classifyPost on the decision API', () => {
  it('posts to {endpoint}/systemone without response_format, and reads its own usage fields', async () => {
    const fetchImpl = vi.fn(async () => reply());
    const out = await classifyPost(cfg, { text: 'AI will change everything' }, { fetchImpl, sleep: async () => {} });
    expect(out.classification.decision).toBe('collapse');
    expect(out.promptTokens).toBe(361);
    expect(out.completionTokens).toBe(33);

    const [url, init] = fetchImpl.mock.calls[0] as unknown as [string, RequestInit];
    expect(url).toBe('https://opencode.ai/inference/go/systemone/v1/systemone');
    const body = JSON.parse(String(init.body));
    expect(body.response_format).toBeUndefined();
    expect(body.messages).toBeUndefined();
    expect(body.questions.noise).toBeTruthy();
    expect((init.headers as Record<string, string>).Authorization).toBe('Bearer sk-secret');
  });

  it('posts to /v1/systemone on TypeSafe itself', async () => {
    const fetchImpl = vi.fn(async () => reply());
    await classifyPost({ ...cfg, endpoint: 'https://api.typesafe.ai/v1' }, { text: 'x' }, { fetchImpl, sleep: async () => {} });
    expect(String((fetchImpl.mock.calls[0] as unknown as [string])[0])).toBe('https://api.typesafe.ai/v1/systemone');
  });

  it('a malformed answer is a parse error (retried), never a silent verdict', async () => {
    const fetchImpl = vi.fn(async () => new Response(JSON.stringify({ model: 'jev-1.14', answers: {} }), { status: 200 }));
    await expect(classifyPost(cfg, { text: 'x' }, { fetchImpl, sleep: async () => {}, maxRetries: 0 })).rejects.toMatchObject({ kind: 'parse' });
  });
});

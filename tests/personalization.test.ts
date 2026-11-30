import { describe, expect, it, vi } from 'vitest';
import { feedbackVersion, readerVersion, selectExamples } from '../src/classifier/personalization';
import { parseSystemOne, systemOneBody } from '../src/classifier/systemone';
import { coerceClassification, parseRecord } from '../src/classifier/parse';
import { ClassifyService } from '../src/background/classifyService';
import { CacheStore, FeedbackStore, SettingsStore, StatsStore } from '../src/background/store';
import { createHandler } from '../src/background/handlers';
import { RepeatIndex } from '../src/background/repeatIndex';
import { announce } from './fixtures/templates';
import { fingerprint } from '../src/shared/post';
import { DEFAULT_SETTINGS } from '../src/shared/settings';
import { decide } from '../src/policy';
import { partitionCorrections } from '../src/corrections';
import type { FeedbackEntry } from '../src/shared/types';
import { memoryKV } from './helpers';

const marks = (): Record<string, FeedbackEntry> => Object.fromEntries([
  ['Design systems', 'keep'], ['Security incident', 'keep'], ['Hiring update', 'collapse'],
  ['Vendor announcement', 'collapse'], ['Team milestone', 'collapse'], ['Another milestone', 'collapse'],
].map(([sample, verdict], i) => [String(i), { sample: sample!, verdict, at: i }])) as Record<string, FeedbackEntry>;
const payload = (interest: unknown) => ({ answers: {
  noise: { noul: 0.95 }, standout: { noul: 0.9 }, interest: { noul: interest },
  evidence: { score: 2 }, reasoning: { score: 2 }, sensationalism: { score: 2 }, fear: { noul: 1 },
} });

describe('reader examples', () => {
  it('uses five distinct balanced recent marks; excludes target and its truncated copies', () => {
    const all = marks();
    all.duplicate = { sample: ' SECURITY  incident ', verdict: 'keep', at: 100 };
    const examples = selectExamples(all);
    expect(examples).toHaveLength(5);
    expect(examples.filter((e) => e.interested)).toHaveLength(2);
    expect(examples.filter((e) => !e.interested).map((e) => e.text)).toEqual(['Another milestone', 'Team milestone', 'Vendor announcement']);
    expect(selectExamples(all, { text: 'Security incident with more expanded detail' }).some((e) => /incident/i.test(e.text))).toBe(false);
  });

  it('stays generic with too few marks or only one side', () => {
    expect(selectExamples({ x: marks()['0']! })).toEqual([]);
    expect(selectExamples(Object.fromEntries(Object.entries(marks()).filter(([, e]) => e.verdict === 'collapse')))).toEqual([]);
  });

  it('keys exact example content and labels, not timestamps', async () => {
    const a = selectExamples(marks());
    expect(await readerVersion(a)).toBe(await readerVersion([...a]));
    expect(await readerVersion(a)).not.toBe(await readerVersion(a.map((e, i) => i ? e : { ...e, interested: !e.interested })));
    expect((await readerVersion(a)).length).toBeLessThanOrEqual(32);
  });

  it('pool identity changes even when an incremental annotation falls outside the recent shortlist', async () => {
    const all = marks(), shortlist = selectExamples(all);
    const before = await feedbackVersion(all);
    all.old = { sample: 'Old Kubernetes scheduling investigation', verdict: 'collapse', at: -100 };
    expect(selectExamples(all)).toEqual(shortlist);
    expect(await feedbackVersion(all)).not.toBe(before);
    expect(selectExamples(all, { text: 'Kubernetes scheduling internals' }).some((e) => e.text === all.old!.sample)).toBe(true);
  });

  it('accumulates single corrections across example-set changes without mixing algorithms or generic judgments', () => {
    const classification = parseSystemOne(payload(0.05), true);
    const records = ['v6-p-a', 'v6-p-b', 'v6-p-c', 'v5-p-old', 'v6'].map((promptVersion, i) => ({
      id: String(i), label: 'keep' as const, record: { model: 'jev', promptVersion, classification },
    }));
    const target = { model: 'jev', promptVersion: 'v6-p-current' };
    expect(partitionCorrections(records.slice(0, 1), target, { anyPrompt: true }).included).toHaveLength(1);
    expect(partitionCorrections(records, target, { anyPrompt: true }).included).toHaveLength(3);
    expect(partitionCorrections(records, target, { anyPrompt: true }).excluded).toHaveLength(2);
  });

  it('keeps examples in state, requires interest answer, and preserves it in stored records', async () => {
    const examples = selectExamples(marks());
    const body = systemOneBody('jev', { text: 'Target post' }, true, examples) as any;
    expect(body.state.readerExamples).toEqual(examples);
    expect(JSON.stringify(body.questions)).not.toContain('Security incident');
    expect(() => parseSystemOne(payload(undefined), true)).toThrow(/interest/);
    expect(() => parseSystemOne(payload(1.1), true)).toThrow(/interest/);
    const c = parseSystemOne(payload(0.05), true);
    expect(coerceClassification(c).interest).toBe(0.05);
    expect(parseRecord({ classification: c, model: 'jev', promptVersion: await readerVersion(examples) })?.classification.interest).toBe(0.05);
    expect(decide(c, { collapseThreshold: 0.8, highlightEnabled: true })).toMatchObject({ outcome: 'collapse', reason: expect.stringContaining('not interesting') });
    const liked = parseSystemOne(payload(0.95), true);
    expect(decide(liked, { collapseThreshold: 0.8, highlightEnabled: true }).outcome).toBe('highlight');
    expect(decide(liked, { collapseThreshold: 0.8, highlightEnabled: false }).outcome).toBe('keep');
    const uncertain = parseSystemOne(payload(0.4), true);
    expect(decide(uncertain, { collapseThreshold: 0.8, highlightEnabled: true }).outcome).toBe('keep');
  });

  it('invalidates exact caches and classification metadata when examples change', async () => {
    const all = marks();
    const fetchImpl = vi.fn(async () => new Response(JSON.stringify(payload(0.05))));
    const service = new ClassifyService({
      loadSettings: async () => ({ ...DEFAULT_SETTINGS, endpoint: 'https://api.typesafe.ai/v1', model: 'jev', apiKey: 'key' }),
      loadFeedback: async () => all,
      cache: new CacheStore(memoryKV(), 100, 0), stats: new StatsStore(memoryKV()),
      http: { fetchImpl, maxRetries: 0 },
    });
    const first = await service.classify('target', { text: 'New post' });
    expect(await service.classify('target', { text: 'New post' })).toMatchObject({ cached: true });
    all['0']!.sample = 'Changed reader interest';
    const second = await service.classify('target', { text: 'New post' });
    expect(fetchImpl).toHaveBeenCalledTimes(2);
    expect(first.ok && second.ok && first.promptVersion !== second.promptVersion).toBe(true);
    if (!first.ok || !second.ok) throw new Error('Expected classifications');
    const items = [{ id: 'target', label: 'keep' as const, record: first }];
    const target = { model: 'jev', promptVersion: second.promptVersion };
    expect(partitionCorrections(items, target, { anyPrompt: true }).included).toHaveLength(1);
    expect(partitionCorrections(items, target).included).toEqual([]);
    expect(partitionCorrections([{ ...items[0]!, record: { ...first, promptVersion: 'v5-p-old' } }], target, { anyPrompt: true }).included).toEqual([]);
  });

  it('retrieves older relevant marks beyond the recent shortlist, with recency only as fallback', () => {
    const all = marks();
    all.oldSecurity = { sample: 'Database security exploit incident', verdict: 'keep', at: -10 };
    all.oldNoise = { sample: 'Security vendor exploit marketing', verdict: 'collapse', at: -9 };
    const input = { text: 'Investigating a database exploit with security tooling' };
    const selected = selectExamples(all, input);
    expect(selected[0]!.text).toBe('Database security exploit incident');
    expect(selected.find((e) => !e.interested)!.text).toBe('Security vendor exploit marketing');
    expect(selectExamples(all).some((e) => e.text === all.oldSecurity!.sample)).toBe(false);
  });

  it('a single incremental mark survives restart and remains retrievable after newer unrelated batches', async () => {
    const kv = memoryKV();
    let store = new FeedbackStore(kv);
    for (const [id, e] of Object.entries(marks())) await store.set(id.padStart(32, '0'), e.verdict, e.sample);
    const before = await feedbackVersion(await store.all());
    await store.set('a'.repeat(32), 'keep', 'Postgres database replication measurements');
    const added = await feedbackVersion(await store.all());
    expect(added).not.toBe(before);
    for (let i = 10; i < 16; i++) await store.set(String(i).padStart(32, '0'), 'keep', `Unrelated hiring news number ${i}`);
    store = new FeedbackStore(kv);
    const all = await store.all();
    expect(Object.keys(all)).toHaveLength(13);
    expect(selectExamples(all, { text: 'Measuring Postgres replication on a database cluster' })[0]!.text).toBe('Postgres database replication measurements');
  });

  it('never copies a repeated-template judgment across example sets', async () => {
    const all = marks(), kv = memoryKV();
    const fetchImpl = vi.fn(async () => new Response(JSON.stringify(payload(0.05))));
    const service = new ClassifyService({
      loadSettings: async () => ({ ...DEFAULT_SETTINGS, endpoint: 'https://api.typesafe.ai/v1', model: 'jev', apiKey: 'key' }),
      loadFeedback: async () => all, repeats: new RepeatIndex(kv, { persistDelayMs: 0 }),
      cache: new CacheStore(kv, 100, 0), stats: new StatsStore(memoryKV()), http: { fetchImpl, maxRetries: 0 },
    });
    const input = { text: announce() }, fp = await fingerprint(input);
    await service.classify(fp, input);
    all['0']!.sample = 'Changed profile';
    const result = await service.classify(fp, input);
    expect(fetchImpl).toHaveBeenCalledTimes(2);
    expect(result).toMatchObject({ ok: true, cached: false });
    expect(result).not.toHaveProperty('repeatOf');
  });

  it('feedback saves cancel old in-flight judgments and refresh tabs without exposing examples', async () => {
    const kv = memoryKV(), settings = new SettingsStore(kv), feedback = new FeedbackStore(kv);
    const cache = new CacheStore(kv, 100, 0), stats = new StatsStore(memoryKV());
    await settings.save({ endpoint: 'https://api.typesafe.ai/v1', model: 'jev', apiKey: 'key' });
    let finish!: (r: Response) => void;
    const fetchImpl = vi.fn(() => new Promise<Response>((r) => { finish = r; }));
    const service = new ClassifyService({ loadSettings: () => settings.load(), loadFeedback: () => feedback.all(), cache, stats, http: { fetchImpl, maxRetries: 0 } });
    const notifyTabs = vi.fn();
    const handle = createHandler({ service, settings, feedback, cache, stats, notifyTabs });
    const pending = service.classify('pending', { text: 'Old context' });
    await vi.waitFor(() => expect(fetchImpl).toHaveBeenCalledTimes(1));
    expect(await handle({ type: 'setFeedback', fp: 'a'.repeat(32), verdict: 'keep', sample: 'Private marked text' }, true)).toEqual({ ok: true });
    finish(new Response(JSON.stringify(payload(0.05))));
    expect(await pending).toMatchObject({ ok: false, kind: 'aborted' });
    expect(await cache.size()).toBe(0);
    expect(notifyTabs).toHaveBeenCalledTimes(1);
    expect(JSON.stringify(await handle({ type: 'getState' }, true))).not.toContain('Private marked text');
  });
});

import { createHash } from 'node:crypto';
import type { Classification, Signals } from '../src/shared/types';
import type { KV } from '../src/background/store';

export const cls = (over: Omit<Partial<Classification>, 'signals'> & { signals?: Partial<Signals> } = {}): Classification => ({
  decision: 'keep',
  confidence: 0.9,
  reason: 'ok',
  ...over,
  signals: { originality: 0.5, evidence: 0.5, reasoning: 0.5, usefulness: 0.5, sensationalism: 0.1, engagement_bait: 0.1, ...over.signals },
});

/**
 * These two fixtures carry the reason the decision path derives from their signals (and neutral usefulness, which it
 * never asks), so a classification that round-trips through the fake API equals the fixture exactly.
 */
export const noise = (confidence = 0.95) =>
  cls({ decision: 'collapse', confidence, reason: 'Engagement bait: asks for reactions without substance.', signals: { originality: 0.1, evidence: 0.05, reasoning: 0.05, usefulness: 0.5, sensationalism: 0.5, engagement_bait: 0.7 } });

export const gem = (confidence = 0.9) =>
  cls({ decision: 'highlight', confidence, reason: 'Specific, checkable evidence or firsthand experience.', signals: { originality: 0.9, evidence: 0.9, reasoning: 0.8, usefulness: 0.5, sensationalism: 0.05, engagement_bait: 0.05 } });

export const modelJson = (c: Classification) => JSON.stringify(c);

/** Chrome's storage hands objects back with their keys sorted at every level; the stand-in below does the same. */
export function sortKeysDeep<T>(v: T): T {
  if (Array.isArray(v)) return v.map(sortKeysDeep) as T;
  if (v && typeof v === 'object') {
    return Object.fromEntries(Object.keys(v).sort().map((k) => [k, sortKeysDeep((v as Record<string, unknown>)[k])])) as T;
  }
  return v;
}

/**
 * In-memory stand-in for chrome.storage.local. Like Chrome, it emits onChanged events asynchronously after writes.
 * `delayMs` makes every read and write take that long, so overlapping operations interleave as on real storage.
 */
export function memoryKV(opts: { delayMs?: number; quotaBytes?: number } = {}): KV & {
  data: Record<string, unknown>;
  reads: number;
  writes: number;
  /** Keys passed to each set() call, in order: shows how much each write touches. */
  writtenKeys: string[][];
  failNextWrite: boolean;
  failNextRemove: boolean;
  /** Fail the set() call with this 1-based number (counted from when it is assigned). */
  failWriteNumber: number;
  failNextGetAll: boolean;
  bytesInUse(): number;
} {
  const data: Record<string, unknown> = {};
  const listeners: ((changes: Record<string, { newValue?: unknown; oldValue?: unknown }>) => void)[] = [];
  const wait = () => (opts.delayMs ? new Promise((r) => setTimeout(r, opts.delayMs)) : Promise.resolve());
  const emit = (changes: Record<string, { newValue?: unknown; oldValue?: unknown }>) =>
    setTimeout(() => listeners.forEach((l) => l(sortKeysDeep(structuredClone(changes)))), 0);
  const kv = {
    data,
    reads: 0,
    writes: 0,
    writtenKeys: [] as string[][],
    failNextWrite: false,
    failNextRemove: false,
    failWriteNumber: 0,
    failNextGetAll: false,
    bytesInUse: () => Object.entries(data).reduce((n, [k, v]) => n + k.length + JSON.stringify(v).length, 0),
    get: async (k: string) => {
      kv.reads++;
      await wait();
      return k in data ? { [k]: sortKeysDeep(structuredClone(data[k])) } : {};
    },
    getAll: async () => {
      kv.reads++;
      await wait();
      if (kv.failNextGetAll) {
        kv.failNextGetAll = false;
        throw new Error('storage unavailable');
      }
      return sortKeysDeep(structuredClone(data));
    },
    set: async (items: Record<string, unknown>) => {
      kv.writes++;
      kv.writtenKeys.push(Object.keys(items));
      await wait();
      if (kv.failNextWrite) {
        kv.failNextWrite = false;
        throw new Error('QUOTA_BYTES quota exceeded');
      }
      if (kv.failWriteNumber > 0 && --kv.failWriteNumber === 0) throw new Error('write failed');
      if (opts.quotaBytes !== undefined) {
        // like chrome.storage: the write is rejected if the result would exceed the quota
        const after = { ...data, ...items };
        const size = Object.entries(after).reduce((n, [k, v]) => n + k.length + JSON.stringify(v).length, 0);
        if (size > opts.quotaBytes) throw new Error('Resource::kQuotaBytes quota exceeded');
      }
      Object.assign(data, structuredClone(items));
      emit(Object.fromEntries(Object.entries(items).map(([key, v]) => [key, { newValue: v }])));
    },
    remove: async (keys: string | string[]) => {
      await wait();
      if (kv.failNextRemove) {
        kv.failNextRemove = false;
        throw new Error('remove failed');
      }
      const changes: Record<string, { oldValue?: unknown }> = {};
      for (const k of Array.isArray(keys) ? keys : [keys]) {
        if (k in data) changes[k] = { oldValue: data[k] };
        delete data[k];
      }
      if (Object.keys(changes).length) emit(changes);
    },
    onChanged: (cb: (changes: Record<string, { newValue?: unknown; oldValue?: unknown }>) => void) => void listeners.push(cb),
  };
  return kv;
}

/**
 * A System One reply carrying the given classification (tests pass `modelJson(fixture)`). Scores are sent as
 * `signal * 2` on the 0..2 rubric, which the parser maps back exactly. Signature kept for the existing tests.
 */
export const chatResponse = (content: string, usage = { prompt_tokens: 100, completion_tokens: 40 }, init: ResponseInit = {}) => {
  let c: any = {};
  try {
    c = JSON.parse(content);
  } catch {
    /* malformed fixture: still a well-formed envelope, so the client reports a parse error */
  }
  const s = c.signals ?? {};
  const score = (v: number) => ({ type: 'score', score: v * 2 });
  return new Response(
    JSON.stringify({
      model: 'test',
      answers: {
        // Two independent questions, as the real API now asks; chosen so parseSystemOne reproduces decision+confidence.
        noise: { type: 'noul', noul: c.decision === 'collapse' ? (c.confidence ?? 0.9) : Math.min(0.4, 1 - (c.confidence ?? 0.9)) },
        standout: { type: 'noul', noul: c.decision === 'highlight' ? (c.confidence ?? 0.9) : Math.min(0.4, 1 - (c.confidence ?? 0.9)) },
        originality: score(s.originality ?? 0.5),
        evidence: score(s.evidence ?? 0.5),
        reasoning: score(s.reasoning ?? 0.5),
        sensationalism: score(s.sensationalism ?? 0.5),
        engagement_bait: score(s.engagement_bait ?? 0.5),
        // Only when the fixture carries one: absence is how a provider that ignores the question behaves.
        ...(typeof c.fear === 'number' ? { fear: { type: 'noul' as const, noul: c.fear } } : {}),
      },
      usage: { input_tokens: usage.prompt_tokens, output_tokens: usage.completion_tokens },
    }),
    { status: 200, ...init },
  );
};

/** A stored classification record, as the background keeps it on a feedback entry. */
export const record = (classification: Classification, model = 'm', promptVersion = 'v1') => ({ classification, model, promptVersion });

/** A realistic content fingerprint (32 lowercase hex chars) for a short test label. */
export const fpFor = (label: string) => createHash('md5').update(label).digest('hex');

/**
 * Wait for the code, not for a number of ticks (see tests/setup.ts: slow-machine mode). Fails loudly instead of hanging.
 */
export async function until(cond: () => boolean, what: string, timeoutMs = 3000): Promise<void> {
  const deadline = Date.now() + timeoutMs;
  while (!cond()) {
    if (Date.now() > deadline) throw new Error(`timed out waiting for: ${what}`);
    await new Promise((r) => setTimeout(r, 2));
  }
}

/**
 * memoryKV whose reads (hold) or writes (holdWrite) of chosen keys wait until released, reporting which held
 * operations are currently blocked. Parks a request or a save at an exact storage step, deterministically.
 */
export function gatedKV() {
  const kv = memoryKV();
  const reads = new Map<string, Promise<void>>();
  /** Held reads that capture the stored value when called (not when released): a read "in flight" across a write. */
  const snapshotReads = new Set<string>();
  const writes = new Map<string, Promise<void>>();
  const blocked = new Map<string, number>();
  const park = async (id: string, gate: Promise<void>) => {
    blocked.set(id, (blocked.get(id) ?? 0) + 1);
    await gate;
    blocked.set(id, blocked.get(id)! - 1);
  };
  const get = kv.get;
  kv.get = async (k: string) => {
    const gate = reads.get(k);
    if (gate && snapshotReads.has(k)) {
      const value = get(k); // read now...
      await park(`read:${k}`, gate);
      return value; // ...deliver later
    }
    if (gate) await park(`read:${k}`, gate);
    return get(k);
  };
  const set = kv.set;
  kv.set = async (items: Record<string, unknown>) => {
    const gate = Object.keys(items).map((k) => writes.get(k)).find(Boolean);
    if (gate) await park(`write:${Object.keys(items).find((k) => writes.has(k))}`, gate);
    return set(items);
  };
  const gateOn = (map: Map<string, Promise<void>>, k: string) => {
    let release!: () => void;
    map.set(k, new Promise<void>((r) => (release = r)));
    return () => {
      map.delete(k);
      release();
    };
  };
  return {
    kv,
    /**
     * Hold reads of `k` until the returned release() is called. With { snapshot: true } a held read returns the value
     * stored when it was called, as a real read already in flight would, even if `k` is written meanwhile.
     */
    hold: (k: string, opts: { snapshot?: boolean } = {}) => {
      if (opts.snapshot) snapshotReads.add(k);
      else snapshotReads.delete(k);
      return gateOn(reads, k);
    },
    /** Hold writes that include `k` until the returned release() is called. */
    holdWrite: (k: string) => gateOn(writes, k),
    isBlocked: (k: string) => (blocked.get(`read:${k}`) ?? 0) > 0,
    isWriteBlocked: (k: string) => (blocked.get(`write:${k}`) ?? 0) > 0,
  };
}

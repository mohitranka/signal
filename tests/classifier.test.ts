import { describe, expect, it, vi } from 'vitest';
import { AbortedError, TaskQueue } from '../src/classifier/queue';

describe('TaskQueue', () => {
  const deferred = () => {
    let resolve!: () => void;
    const p = new Promise<void>((r) => (resolve = r));
    return { p, resolve };
  };

  it('never exceeds the concurrency limit', async () => {
    const q = new TaskQueue(2);
    let active = 0,
      peak = 0;
    const gates = Array.from({ length: 5 }, deferred);
    const runs = gates.map((g, i) =>
      q.run(`k${i}`, async () => {
        peak = Math.max(peak, ++active);
        await g.p;
        active--;
      }),
    );
    await new Promise((r) => setTimeout(r, 5));
    expect(active).toBe(2);
    for (const g of gates) {
      g.resolve();
      await new Promise((r) => setTimeout(r, 1));
    }
    await Promise.all(runs);
    expect(peak).toBe(2);
  });

  it('deduplicates identical keys', async () => {
    const q = new TaskQueue(1);
    const task = vi.fn(async () => 42);
    const [a, b] = await Promise.all([q.run('same', task), q.run('same', task)]);
    expect([a, b]).toEqual([42, 42]);
    expect(task).toHaveBeenCalledTimes(1);
  });

  it('cancelAll rejects queued work and aborts in-flight work', async () => {
    const q = new TaskQueue(1);
    const first = q.run('a', (signal) => new Promise((_, rej) => signal.addEventListener('abort', () => rej(new AbortedError()))));
    const second = q.run('b', async () => 'never');
    q.cancelAll();
    await expect(first).rejects.toBeInstanceOf(AbortedError);
    await expect(second).rejects.toBeInstanceOf(AbortedError);
  });
});

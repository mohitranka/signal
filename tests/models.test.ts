import { describe, expect, it, vi } from 'vitest';
import { listModels } from '../src/classifier/models';

const cfg = { endpoint: 'https://api.example.com/systemone/v1/', apiKey: 'sk-secret', timeoutMs: 1000 };
const ok = (body: unknown) => new Response(JSON.stringify(body), { status: 200 });

describe('listModels', () => {
  it('reads {endpoint}/models with the same bearer key, and keeps the provider order', async () => {
    const fetchImpl = vi.fn(async () =>
      ok({
        data: [{ id: 'glm-5.3-flash' }, { id: 'deepseek-v4.1-flash' }, { id: 'glm-5.3-flash' }, { object: 'model' }, 'plain-id'],
      }),
    );
    const models = await listModels(cfg, { fetchImpl: fetchImpl as any });
    expect(models).toEqual(['glm-5.3-flash', 'deepseek-v4.1-flash', 'plain-id']);
    const [url, init] = fetchImpl.mock.calls[0] as unknown as [string, RequestInit];
    expect(url).toBe('https://api.example.com/systemone/v1/models');
    expect((init.headers as Record<string, string>).Authorization).toBe('Bearer sk-secret');
  });

  it("falls back to the Go catalogue for OpenCode's decision base, which has no list of its own", async () => {
    const fetchImpl = vi.fn(async (url: string) =>
      String(url).includes('/systemone/') ? new Response('', { status: 404 }) : ok({ data: [{ id: 'jev-1.14' }] }),
    );
    const models = await listModels({ ...cfg, endpoint: 'https://opencode.ai/inference/go/systemone/v1' }, { fetchImpl: fetchImpl as any });
    expect(models).toEqual(['jev-1.14']);
    expect(String((fetchImpl.mock.calls[1] as unknown as [string])[0])).toBe('https://opencode.ai/zen/go/v1/models');
  });

  it('keeps only decision models when the provider labels each one', async () => {
    const fetchImpl = vi.fn(async () =>
      ok({
        data: [
          { id: 'deepseek-v4.1-flash', type: 'chat' },
          { id: 'jev-1.14', type: 'decision' },
          { id: 'gemini-decision-1', type: 'decision' },
          { id: 'gpt-6-luna', type: 'chat' },
        ],
      }),
    );
    expect(await listModels(cfg, { fetchImpl: fetchImpl as any })).toEqual(['jev-1.14', 'gemini-decision-1']);
  });

  it("reads TypeSafe's {models:[{name}]} shape", async () => {
    const fetchImpl = vi.fn(async () => ok({ models: [{ name: 'jev-latest' }, { name: 'jev-1.14.0' }] }));
    expect(await listModels({ ...cfg, endpoint: 'https://api.typesafe.ai/v1' }, { fetchImpl: fetchImpl as any })).toEqual(['jev-latest', 'jev-1.14.0']);
  });

  it('reports auth and empty answers as failures the popup can show', async () => {
    await expect(listModels(cfg, { fetchImpl: vi.fn(async () => new Response('', { status: 401 })) as any })).rejects.toMatchObject({
      message: expect.stringContaining('Authentication failed'),
    });
    await expect(listModels(cfg, { fetchImpl: vi.fn(async () => ok({ data: [] })) as any })).resolves.toEqual([]);
  });
});

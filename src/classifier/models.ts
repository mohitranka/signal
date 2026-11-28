import { ClassifierError } from './client';

/**
 * The model ids a provider offers, for the popup's picker. Standard OpenAI-compatible providers answer
 * `GET {endpoint}/models`; OpenCode's decision base (`/inference/go/systemone/v1`) has no model list of its own, so
 * its list comes from the rest of the same subscription.
 */
export interface ModelsConfig {
  endpoint: string;
  apiKey: string;
  timeoutMs: number;
}

type Fetch = typeof fetch;

const ids = (payload: unknown): string[] => {
  // OpenAI-compatible providers answer {data:[{id}]}; TypeSafe answers {models:[{name}]}.
  const p = payload as { data?: unknown; models?: unknown };
  const list = Array.isArray(p?.data) ? p.data : Array.isArray(p?.models) ? p.models : [];
  if (!Array.isArray(list)) return [];
  // Providers that describe each entry (OpenCode Go: "type":"chat" | "decision") let us keep only what Signal can use.
  // A provider that gives bare ids gets no filtering: better to show a chat model the user did not ask for than to hide
  // every model behind an assumption.
  const typed = list.some((m) => m && typeof m === 'object' && 'type' in (m as Record<string, unknown>));
  const out: string[] = [];
  for (const m of list) {
    const obj = m && typeof m === 'object' ? (m as { id?: unknown; name?: unknown; type?: unknown }) : null;
    if (typed && obj?.type !== 'decision') continue;
    const id = typeof m === 'string' ? m : (obj?.id ?? obj?.name);
    if (typeof id === 'string' && id && !out.includes(id)) out.push(id);
  }
  return out;
};

async function list(cfg: ModelsConfig, url: string, fetchImpl: Fetch): Promise<string[]> {
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), cfg.timeoutMs);
  const headers: Record<string, string> = {};
  if (cfg.apiKey) headers.Authorization = `Bearer ${cfg.apiKey}`;
  try {
    let res: Response;
    try {
      res = await fetchImpl(url, { method: 'GET', headers, signal: ctrl.signal, credentials: 'omit' });
    } catch (e) {
      throw new ClassifierError('network', `Network error: ${(e as Error).message}`);
    }
    if (res.status === 401 || res.status === 403) throw new ClassifierError('auth', `Authentication failed (${res.status}).`);
    if (!res.ok) throw new ClassifierError('config', `Request rejected (${res.status}).`);
    return ids(await res.json());
  } finally {
    clearTimeout(timer);
  }
}

export async function listModels(cfg: ModelsConfig, deps: { fetchImpl?: Fetch } = {}): Promise<string[]> {
  const fetchImpl = deps.fetchImpl ?? fetch;
  const base = cfg.endpoint.replace(/\/+$/, '');
  try {
    return await list(cfg, `${base}/models`, fetchImpl);
  } catch (e) {
    // OpenCode's decision API lists nothing; the same Go subscription's catalogue (which includes the decision models)
    // is at the chat base URL.
    const fallback = 'https://opencode.ai/zen/go/v1/models';
    const url = new URL(cfg.endpoint);
    if (url.hostname === 'opencode.ai' && url.pathname.includes('/systemone/') && e instanceof ClassifierError && e.message.includes('(404)')) {
      return list(cfg, fallback, fetchImpl);
    }
    throw e;
  }
}

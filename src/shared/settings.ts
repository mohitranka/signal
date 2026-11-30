import { isSystemOneEndpoint } from '../classifier/systemone';
import { DEFAULT_COLLAPSE } from '../policy';
import type { PublicSettings, Settings } from './types';

export const DEFAULT_SETTINGS: Settings = {
  enabled: true,
  // Review mode first: classify and annotate, but never hide anything until the user opts in.
  mode: 'review',
  highlight: true,
  endpoint: 'https://opencode.ai/inference/go/systemone/v1',
  // Deliberately empty: choose one with the picker (or type it) after picking a provider.
  model: '',
  apiKey: '',
  concurrency: 3,
  timeoutMs: 30_000,
  inputPricePerM: null,
  outputPricePerM: null,
  repeats: true,
  hidePromoted: true,
  hideSuggested: true,
  hideCareerCards: true,
  collapseConfidence: DEFAULT_COLLAPSE,
  calibratedAt: null,
  fearSupported: true,
  backupEndpoint: '',
  backupModel: '',
  backupApiKey: '',
};

const clampInt = (v: unknown, min: number, max: number, fallback: number): number =>
  typeof v === 'number' && Number.isFinite(v) ? Math.min(max, Math.max(min, Math.round(v))) : fallback;

/** A collapse threshold between 0.5 and 0.99, rounded, or the fallback. */
const conf = (v: unknown, fallback: number): number =>
  typeof v === 'number' && Number.isFinite(v) && v >= 0.5 && v <= 0.99 ? Math.round(v * 100) / 100 : fallback;
/** The pre-single-threshold presets, for migrating stored settings. */
const LEGACY_SENSITIVITY: Record<string, number> = { relaxed: 0.7, balanced: 0.6, strict: 0.5 };

const price = (v: unknown): number | null =>
  typeof v === 'number' && Number.isFinite(v) && v >= 0 ? v : null;
/** A positive timestamp, or null. */
const stamp = (v: unknown): number | null =>
  typeof v === 'number' && Number.isFinite(v) && v > 0 ? v : null;

/** Coerce untrusted/stale stored data into a valid Settings object. */
export function normalizeSettings(raw: unknown): Settings {
  const r = (raw && typeof raw === 'object' ? raw : {}) as Record<string, unknown>;
  const d = DEFAULT_SETTINGS;
  const str = (k: string, fb: string) => (typeof r[k] === 'string' ? (r[k] as string).trim() : fb);
  const bool = (k: string, fb: boolean) => (typeof r[k] === 'boolean' ? (r[k] as boolean) : fb);
  const sens = r.sensitivity;
  const mode = r.mode;
  return {
    enabled: bool('enabled', d.enabled),
    mode: mode === 'active' || mode === 'review' ? mode : d.mode,
    highlight: bool('highlight', d.highlight),
    endpoint: str('endpoint', d.endpoint).replace(/\/+$/, ''),
    model: str('model', d.model),
    apiKey: str('apiKey', d.apiKey),
    concurrency: clampInt(r.concurrency, 1, 8, d.concurrency),
    timeoutMs: clampInt(r.timeoutMs, 5_000, 120_000, d.timeoutMs),
    inputPricePerM: price(r.inputPricePerM),
    outputPricePerM: price(r.outputPricePerM),
    repeats: bool('repeats', d.repeats),
    hidePromoted: bool('hidePromoted', d.hidePromoted),
    hideSuggested: bool('hideSuggested', d.hideSuggested),
    hideCareerCards: bool('hideCareerCards', d.hideCareerCards),
    collapseConfidence: conf(r.collapseConfidence, LEGACY_SENSITIVITY[String(sens)] ?? d.collapseConfidence),
    calibratedAt: stamp(r.calibratedAt),
    fearSupported: bool('fearSupported', d.fearSupported ?? true),
    backupEndpoint: str('backupEndpoint', d.backupEndpoint ?? '').replace(/\/+$/, ''),
    backupModel: str('backupModel', d.backupModel ?? ''),
    backupApiKey: str('backupApiKey', d.backupApiKey ?? ''),
  };
}

export function toPublic(s: Settings): PublicSettings {
  const { apiKey, backupApiKey, ...rest } = s;
  return { ...rest, hasApiKey: apiKey.length > 0, hasBackupKey: (backupApiKey ?? '').length > 0 };
}

/** This computer: where plain http is allowed, and where the local CLI bridge can be (security B7). */
export const LOCAL_HOSTS: ReadonlySet<string> = new Set(['localhost', '127.0.0.1', '[::1]']);

/** Returns a human-readable problem, or null if the LLM settings are usable. */
export function configProblem(s: Pick<Settings, 'endpoint' | 'model' | 'apiKey'>): string | null {
  let url: URL;
  try {
    url = new URL(s.endpoint);
  } catch {
    return 'Endpoint is not a valid URL.';
  }
  if (url.protocol !== 'https:' && !(url.protocol === 'http:' && LOCAL_HOSTS.has(url.hostname))) {
    return 'Endpoint must be https:// (plain http is allowed only for localhost).';
  }
  if (!isSystemOneEndpoint(s.endpoint)) {
    return 'Endpoint must be a System One decision API: …/systemone/v1 on OpenCode Go, or https://api.typesafe.ai/v1.';
  }
  if (!s.model) return 'No model configured.';
  if (!s.apiKey && !LOCAL_HOSTS.has(url.hostname)) return 'No API key configured.';
  return null;
}

import { PROMPT_VERSION } from '../classifier/prompt';
import { MIN_PER_SIDE, correctionReport, feedbackToInputs, groupCorrections, partitionCorrections, suggestCalibration, type Excluded, type ExclusionReason } from '../corrections';
import { thresholdsFor } from '../policy';
import type { Prediction } from '../scoring';
import { MAX_FEEDBACK_ENTRIES, isVerdict } from '../shared/feedback';
import { REPEAT_MIN_WORDS } from '../shared/similarity';
import type { FeedbackEntry, Mode, PageStats, PopupMessage, PublicSettings, Sensitivity, Settings, Stats } from '../shared/types';

const $ = <T extends HTMLElement = HTMLElement>(id: string) => document.getElementById(id) as T;
const send = <T>(msg: PopupMessage): Promise<T> => chrome.runtime.sendMessage(msg);

/** Create an element with text content only: nothing in the popup is ever parsed as HTML. */
function el<K extends keyof HTMLElementTagNameMap>(tag: K, text = '', className = ''): HTMLElementTagNameMap[K] {
  const n = document.createElement(tag);
  if (text) n.textContent = text;
  if (className) n.className = className;
  return n;
}

const SENS_LABEL: Record<Sensitivity, string> = { relaxed: 'Relaxed', balanced: 'Balanced', strict: 'Strict' };
const MODE_HELP: Record<Mode, string> = {
  review: 'Annotates posts. Nothing is hidden.',
  active: 'Collapses confident low-quality posts.',
};
/** Both thresholds in force, including an Advanced override (which shifts both by the same offset). */
function helpFor(s: PublicSettings): string {
  const t = thresholdsFor(s.sensitivity, s.collapseConfidence);
  const q = `≥${Math.round(t.quality * 100)}%`;
  const f = `fear ≥${Math.round(t.fear * 100)}%`;
  if (s.sensitivity === 'relaxed') return `Only the clearest noise · ${q} · ${f}`;
  if (s.sensitivity === 'strict') return `More aggressive, more mistakes · ${q} · ${f}`;
  return `Confident noise only · ${q} · ${f}`;
}

// ---- Providers -----------------------------------------------------------------------------------
// Two endpoints speak the same decision API: TypeSafe's own, and OpenCode Go's.
const TYPESAFE_ENDPOINT = 'https://api.typesafe.ai/v1';
const GO_SYSTEMONE_ENDPOINT = 'https://opencode.ai/inference/go/systemone/v1';
/** Both are hosted and happy with parallel requests: four posts in flight is roughly four times the pace. */
const PRESET_CONCURRENCY: Record<string, string> = { [TYPESAFE_ENDPOINT]: '4', [GO_SYSTEMONE_ENDPOINT]: '4' };

let settings: PublicSettings | null = null;
let feedback: Record<string, FeedbackEntry> = {};

function setStatus(text: string, err = false): void {
  const s = $('llmStatus');
  s.textContent = text;
  s.className = err ? 'err' : '';
}

const radios = (name: string) => Array.from(document.querySelectorAll<HTMLInputElement>(`input[name=${name}]`));

function renderHeader(s: PublicSettings): void {
  const line = $('statusLine');
  line.classList.remove('warn');
  if (!s.enabled) line.textContent = 'Paused';
  else if (!s.model) {
    line.textContent = 'Set up a model to start';
    line.classList.add('warn');
  } else line.textContent = `${s.mode === 'review' ? 'Reviewing' : 'Filtering'} · ${SENS_LABEL[s.sensitivity]}`;
}

function fill(s: PublicSettings): void {
  settings = s;
  $<HTMLInputElement>('enabled').checked = s.enabled;
  for (const r of radios('mode')) r.checked = r.value === s.mode;
  for (const r of radios('sensitivity')) r.checked = r.value === s.sensitivity;
  $('modeHelp').textContent = MODE_HELP[s.mode];
  $('sensHelp').textContent = helpFor(s);
  $<HTMLInputElement>('highlight').checked = s.highlight;
  $<HTMLInputElement>('endpoint').value = s.endpoint;
  $<HTMLInputElement>('model').value = s.model;
  const key = $<HTMLInputElement>('apiKey');
  key.value = '';
  key.placeholder = s.hasApiKey ? 'Saved · leave blank to keep' : 'sk-…';
  $<HTMLInputElement>('concurrency').value = String(s.concurrency);
  $<HTMLInputElement>('timeoutS').value = String(s.timeoutMs / 1000);
  $<HTMLInputElement>('inputPrice').value = s.inputPricePerM === null ? '' : String(s.inputPricePerM);
  $<HTMLInputElement>('outputPrice').value = s.outputPricePerM === null ? '' : String(s.outputPricePerM);
  $<HTMLInputElement>('collapseThreshold').value = s.collapseConfidence == null ? '' : String(Math.round(s.collapseConfidence * 100));
  $<HTMLInputElement>('repeats').checked = s.repeats === true;
  $<HTMLInputElement>('backupEndpoint').value = s.backupEndpoint ?? '';
  $<HTMLInputElement>('backupModel').value = s.backupModel ?? '';
  const backupKey = $<HTMLInputElement>('backupApiKey');
  backupKey.value = '';
  backupKey.placeholder = s.hasBackupKey ? 'Saved · leave blank to keep' : 'sk-…';
  $('repeatsHelp').textContent = `Posts of ${REPEAT_MIN_WORDS}+ words that match one already judged, with a name, number or emoji changed, reuse its verdict instead of calling the model.`;
  const preset = $<HTMLSelectElement>('preset');
  preset.value = [...preset.options].some((o) => o.value === s.endpoint) ? s.endpoint : '';

  const chip = $('llmChip');
  chip.textContent = !s.model ? 'Not set up' : s.model.split('/').pop() || s.model;
  chip.title = s.model || 'No model configured';
  chip.classList.toggle('warn', !s.model);
  if (!s.model) $<HTMLDetailsElement>('llm').open = true;

  renderHeader(s);
}

async function patch(p: Partial<Settings>): Promise<void> {
  fill(await send<PublicSettings>({ type: 'saveSettings', patch: p }));
  // Sensitivity marks the current row; a new model changes what can be scored.
  renderCorrections();
}

const numOrNull = (id: string): number | null => {
  const v = $<HTMLInputElement>(id).value.trim();
  return v === '' ? null : Number(v);
};

/** Ask for access to the configured LLM host. Must run directly inside the click handler (user gesture). */
async function requestHostAccess(endpoint: string): Promise<boolean> {
  let url: URL;
  try {
    url = new URL(endpoint);
  } catch {
    setStatus('Endpoint is not a valid URL.', true);
    return false;
  }
  const origin = `${url.protocol}//${url.hostname}/*`;
  const granted = await chrome.permissions.request({ origins: [origin] });
  if (!granted) setStatus(`Permission to contact ${url.hostname} was not granted.`, true);
  return granted;
}

async function saveLlm(): Promise<boolean> {
  const endpoint = $<HTMLInputElement>('endpoint').value.trim();
  if (!(await requestHostAccess(endpoint))) return false;
  const backupEndpoint = $<HTMLInputElement>('backupEndpoint').value.trim();
  if (backupEndpoint && !(await requestHostAccess(backupEndpoint))) return false;
  const prices = { inputPricePerM: numOrNull('inputPrice'), outputPricePerM: numOrNull('outputPrice') };
  await patch({
    endpoint,
    model: $<HTMLInputElement>('model').value.trim(),
    apiKey: $<HTMLInputElement>('apiKey').value.trim(),
    backupEndpoint,
    backupModel: $<HTMLInputElement>('backupModel').value.trim(),
    backupApiKey: $<HTMLInputElement>('backupApiKey').value.trim(),
    collapseConfidence: numOrNull('collapseThreshold') === null ? null : Number($<HTMLInputElement>('collapseThreshold').value) / 100,
    concurrency: Number($<HTMLInputElement>('concurrency').value),
    timeoutMs: Number($<HTMLInputElement>('timeoutS').value) * 1000,
    ...prices,
    repeats: $<HTMLInputElement>('repeats').checked,
  });
  return true;
}

// ---- Session ------------------------------------------------------------------------------------

const trimZero = (s: string) => s.replace(/\.0$/, '');
/** 999, 1.5k, 218k, 2.5M */
function compact(n: number): string {
  if (n < 1000) return String(n);
  if (n < 10_000) return `${trimZero((n / 1000).toFixed(1))}k`;
  const k = Math.round(n / 1000);
  if (k < 1000) return `${k}k`;
  return `${trimZero((n / 1e6).toFixed(1))}M`;
}
const plural = (n: number, one: string, many: string) => `${n.toLocaleString()} ${n === 1 ? one : many}`;

/**
 * A session tile. Its tooltip starts with the shown value, which a narrow tile may show with an ellipsis (finding F).
 * `spoken`: what a screen reader reads instead of the shown value (finding K: "<$0.01" → "under 1 cent"); the tiles are
 * updated in place, so it is set or cleared every time.
 */
function tile(id: string, value: string, title: string, spoken = ''): void {
  const el = $(id);
  el.textContent = value;
  el.parentElement!.title = value === '—' ? title : `${value} · ${title}`;
  const next = el.nextElementSibling;
  const sr = next?.classList.contains('sr') ? next : null;
  if (spoken) {
    el.setAttribute('aria-hidden', 'true');
    if (sr) sr.textContent = spoken;
    else el.after(Object.assign(el.ownerDocument.createElement('span'), { className: 'sr', textContent: spoken }));
  } else {
    el.removeAttribute('aria-hidden');
    sr?.remove();
  }
}

/** Finding J: every tile's detail as a line of text, for keyboard, touch and screen-reader users (the tooltips stay). */
function renderDetails(lines: [label: string, text: string][]): void {
  // Replaced inside the existing list, so the disclosure keeps its open or closed state across refreshes.
  $('statsDetailList').replaceChildren(
    ...lines.map(([label, text]) => {
      const li = el('li');
      li.append(el('b', `${label}: `), text);
      return li;
    }),
  );
}

async function refreshStats(): Promise<void> {
  const r = await send<{ stats: Stats; cacheSize: number; repeatIndexSize?: number; prices: { input: number | null; output: number | null } }>({ type: 'getStats' });
  const s = r.stats;
  const n = (x: number) => x.toLocaleString();
  const latency = s.classified > 0 ? ` · avg latency ${n(Math.round(s.totalLatencyMs / s.classified))} ms` : '';
  const requests = `${plural(s.httpRequests, 'HTTP request', 'HTTP requests')}${latency}`;
  const stored = plural(r.cacheSize, 'entry stored', 'entries stored');
  const repeats = `${n(s.repeatHits ?? 0)} copied from a similar post · no model call · ${n(r.repeatIndexSize ?? 0)} stored`;
  const tokens = `${n(s.promptTokens)} in · ${n(s.completionTokens)} out`;
  tile('stClassified', compact(s.classified), requests);
  tile('stCache', compact(s.cacheHits), stored);
  tile('stRepeats', compact(s.repeatHits ?? 0), `Copied from a similar post · no model call · ${n(r.repeatIndexSize ?? 0)} stored`);
  tile('stTokens', compact(s.promptTokens + s.completionTokens), tokens);
  let costLine: [string, string];
  if (r.prices.input !== null && r.prices.output !== null) {
    const cost = (s.promptTokens * r.prices.input + s.completionTokens * r.prices.output) / 1e6;
    // Finding K: a tile has room for "<$0.01" but not for "$0.0070"; the exact amount is in the tooltip and the details.
    const exact = cost === 0 ? '$0.00' : `$${cost < 0.01 ? cost.toFixed(4) : cost.toFixed(2)}`;
    const shown = cost === 0 ? '$0.00' : cost < 0.01 ? '<$0.01' : exact;
    tile('stCost', shown, shown === exact ? 'Estimated from your configured prices' : `${exact} estimated from your configured prices`, shown === '<$0.01' ? 'under 1 cent' : '');
    costLine = ['Estimated cost', `${exact} from your configured prices`];
  } else {
    tile('stCost', '—', 'Add $/1M token prices under Model › Advanced');
    costLine = ['Estimated cost', 'add $/1M token prices under Model › Advanced'];
  }
  renderDetails([
    ['Classified', `${n(s.classified)} posts · ${requests}`],
    ['Cache hits', `${n(s.cacheHits)} · ${stored}`],
    ['Repeats', repeats],
    ['Tokens', tokens],
    costLine,
  ]);

  const parts: (string | HTMLElement)[] = [];
  try {
    const [tab] = await chrome.tabs.query({ active: true, currentWindow: true });
    if (tab?.id !== undefined && tab.url?.startsWith('https://www.linkedin.com/')) {
      const p: PageStats | undefined = await chrome.tabs.sendMessage(tab.id, { type: 'getPageStats' });
      if (p) {
        // Attribute the collapses to the rule that made them, when a model verdict did. Promoted and user-marked
        // posts have no cause, so the parts can add up to less than the total.
        const causes: string[] = [];
        if (p.collapsedFear) causes.push(`${p.collapsedFear} fear`);
        if (p.collapsedHype) causes.push(`${p.collapsedHype} hype`);
        if (p.collapsedNoise) causes.push(`${p.collapsedNoise} quality`);
        const split = causes.length ? ` (${causes.join(', ')})` : '';
        parts.push(`This tab: ${p.collapsed} collapsed${split}, ${p.highlighted} highlighted`);
      }
    }
  } catch {
    /* no content script in the active tab */
  }
  if (s.failures > 0) {
    if (parts.length) parts.push(' · ');
    parts.push(el('span', `${s.failures.toLocaleString()} failed`, 'bad'));
  }
  if (s.fearUnanswered > 0) {
    if (parts.length) parts.push(' · ');
    parts.push(el('span', `${s.fearUnanswered.toLocaleString()} fear unanswered`, 'bad'));
  }
  $('stats').replaceChildren(...parts);
}

// ---- Feedback -----------------------------------------------------------------------------------

const oneLine = (s: unknown) => String(s ?? '').replace(/\s+/g, ' ').trim();
const newestFirst = (entries: [string, FeedbackEntry][]) => entries.sort((a, b) => (Number(b[1].at) || 0) - (Number(a[1].at) || 0));

function renderFeedbackList(): void {
  const entries = newestFirst(Object.entries(feedback));
  $('fbCount').textContent = entries.length ? String(entries.length) : '';
  const full = $('fbFull');
  full.hidden = entries.length < MAX_FEEDBACK_ENTRIES;
  full.textContent = full.hidden ? '' : `Feedback is full (${MAX_FEEDBACK_ENTRIES.toLocaleString('en-US')} corrections). Export it, then Reset, to keep adding.`;
  const list = $('fbList');
  if (!entries.length) {
    list.replaceChildren(el('li', 'No feedback yet.', 'empty'));
    return;
  }
  list.replaceChildren(
    ...entries.map(([, e]) => {
      const keep = e.verdict === 'keep';
      const li = el('li');
      li.title = String(e.sample ?? '');
      li.append(el('span', keep ? 'Keep' : 'Low', `pill ${keep ? 'keep' : 'low'}`), el('span', oneLine(e.sample), 'text'));
      return li;
    }),
  );
}

/** Feedback from the background, keeping only entries with a valid verdict (defence in depth: the store filters too). */
async function loadFeedback(): Promise<Record<string, FeedbackEntry>> {
  const all = await send<Record<string, FeedbackEntry>>({ type: 'listFeedback' });
  if (!all || typeof all !== 'object') return {};
  return Object.fromEntries(Object.entries(all).filter(([, e]) => e && typeof e === 'object' && isVerdict(e.verdict)));
}

async function refreshFeedback(): Promise<void> {
  feedback = await loadFeedback();
  renderFeedbackList();
  renderCorrections();
}

// ---- Your corrections ---------------------------------------------------------------------------

const REASON_ORDER: readonly ExclusionReason[] = ['no-classification', 'different-model', 'different-prompt'];
const REASON_LABEL: Record<ExclusionReason, string> = {
  'no-classification': 'no classification',
  'different-model': 'other model',
  'different-prompt': 'older prompt',
};

function renderLeftOut(excluded: Excluded[]): void {
  const box = $<HTMLDetailsElement>('corrLeftOut');
  box.hidden = excluded.length === 0;
  if (!excluded.length) return;
  const count = (r: ExclusionReason) => excluded.filter((x) => x.reason === r).length;
  const parts = REASON_ORDER.filter((r) => count(r) > 0).map((r) => `${count(r)} ${REASON_LABEL[r]}`);
  $('corrLeftOutSummary').textContent = `Not scored in this table: ${parts.map((p) => p.replace(/^\d+ /, '')).join(', ')}`;
  const at = (x: Excluded) => Number(feedback[x.id]?.at) || 0;
  const sorted = [...excluded].sort((a, b) => REASON_ORDER.indexOf(a.reason) - REASON_ORDER.indexOf(b.reason) || at(b) - at(a));
  $('corrLeftOutList').replaceChildren(
    ...sorted.map((x) => {
      const sample = String(feedback[x.id]?.sample ?? '');
      const li = el('li');
      li.title = x.model ? `${sample}\n\n${x.model} · prompt ${x.promptVersion}` : sample;
      li.append(el('span', REASON_LABEL[x.reason], 'pill neutral'), el('span', oneLine(sample), 'text'));
      return li;
    }),
  );
}

/** Every correction for this model, across prompt versions: the quality questions did not change, so the marks are
 *  still comparable, while the fear answer only exists on newer rows. */
function correctionsForModel(model: string): Prediction[] {
  return groupCorrections(feedbackToInputs(feedback))
    .groups.filter((g) => g.model === model)
    .flatMap((g) => g.included);
}

function renderCorrections(): void {
  if (!settings) return;
  const table = $('corrTable');
  const empty = $('corrEmpty');
  const notes = $('corrNotes');
  const target = $('corrTarget');
  const copiedLine = $('corrCopied');
  notes.replaceChildren();
  copiedLine.hidden = true;
  const calibBtn = $<HTMLButtonElement>('corrCalibrate');
  const calibText = $('corrCalibration');
  calibBtn.hidden = true;
  calibText.hidden = true;
  const showEmpty = (text: string) => {
    table.hidden = true;
    empty.hidden = false;
    empty.textContent = text;
  };

  const model = settings.model;
  if (!model) {
    $('corrCount').textContent = '';
    target.hidden = true;
    $('corrLeftOut').hidden = true;
    return showEmpty('Set up a model to compare your corrections against it.');
  }

  const { included, excluded } = partitionCorrections(feedbackToInputs(feedback), { model, promptVersion: PROMPT_VERSION });
  target.hidden = false;
  target.textContent = `Against ${model} · prompt ${PROMPT_VERSION}`;
  $('corrCount').textContent = included.length ? `${included.length} scored` : '';
  renderLeftOut(excluded);

  // Calibration uses every prompt version for this model, because the quality questions are unchanged; a change in
  // threshold is proposed first, never applied silently.
  const all = correctionsForModel(model);
  const keptAll = all.filter((p) => p.row.label !== 'collapse').length;
  const lowAll = all.length - keptAll;
  const current = thresholdsFor(settings.sensitivity, settings.collapseConfidence);
  const fitOpts = { sensitivity: settings.sensitivity, collapseThreshold: settings.collapseConfidence };
  const suggestion = suggestCalibration(all, fitOpts);
  if (suggestion) {
    calibBtn.hidden = false;
    const pct = Math.round(suggestion.threshold * 100);
    // One click applies: a preview step was too easy to mistake for a no-op, and the change is reversible. When the
    // threshold already matches, the click records the fit as applied so newer corrections can be counted.
    calibBtn.disabled = false;
    calibBtn.textContent = suggestion.changed
      ? `Apply ≥${pct}%`
      : `Already fits: ≥${pct}% · mark applied`;
    const q = Math.round(current.quality * 100);
    const f = Math.round(current.fear * 100);
    const inForce =
      settings.collapseConfidence != null
        ? `In force from the Advanced field: quality ≥${q}%, fear ≥${f}%. Clear that field to undo.`
        : `In force: quality ≥${q}%, fear ≥${f}% (the presets).`;
    const effect = suggestion.changed
      ? ` Applying would change wrongly hidden ${suggestion.wronglyHidden.before} → ${suggestion.wronglyHidden.after}, caught ${suggestion.caught.before} → ${suggestion.caught.after}, missed ${suggestion.missed.before} → ${suggestion.missed.after}; fear would move to ≥${Math.round(suggestion.fearThreshold * 100)}%.`
      : '';
    // Corrections added since the last fit are the ones that could change it; the rest are already its evidence.
    let pending = '';
    const calibratedAt = settings.calibratedAt;
    if (calibratedAt) {
      const newer = all.filter((p) => (feedback[p.row.id]?.at ?? 0) > calibratedAt).length;
      pending =
        newer === 0
          ? ' No corrections newer than the last fit.'
          : ` ${newer} correction${newer === 1 ? '' : 's'} newer than the last fit.`;
    }
    // A one-sided sample can only push the fit in one direction; say which.
    const oneSided =
      keptAll === 0
        ? 'No interested marks: this fit can only lower the threshold. '
        : lowAll === 0
          ? 'No not-interested marks: this fit can only raise the threshold. '
          : '';
    const caution = suggestion.smallSample
      ? `${oneSided}Provisional fit from ${keptAll} marked interested and ${lowAll} marked not interested. `
      : '';
    calibText.hidden = false;
    calibText.textContent = caution + inForce + effect + pending;
  } else if (all.length) {
    calibText.hidden = false;
    calibText.textContent = `The threshold fit needs at least one correction for ${model}.`;
  }

  if (!included.length) {
    return showEmpty(
      all.length
        ? `None of your corrections were scored under prompt ${PROMPT_VERSION} yet. Corrections from earlier prompts are not in this table, but the threshold fit above still uses them.`
        : Object.keys(feedback).length
          ? 'None of your corrections were classified by this model and prompt yet. New ones will be.'
          : 'No corrections yet. Mark posts in the feed to see how each sensitivity would have done.',
    );
  }

  empty.hidden = true;
  table.hidden = false;
  const r = correctionReport(included, { collapseThreshold: settings.collapseConfidence });
  $('corrHidSub').textContent = `of ${r.keptTotal} kept`;
  $('corrMisSub').textContent = `of ${r.lowQualityTotal} marked not interested`;
  const cell = (n: number, total: number, meaningful: boolean, redWhenAny: boolean) => {
    const td = el('td', total === 0 ? '—' : String(n));
    if (!meaningful) td.className = 'weak';
    else if (redWhenAny && n > 0) td.className = 'bad';
    td.setAttribute('aria-label', `${n} of ${total}`);
    return td;
  };
  $('corrRows').replaceChildren(
    ...r.rows.map((row) => {
      const tr = el('tr', '', row.sensitivity === settings!.sensitivity ? 'current' : '');
      const th = el('th', SENS_LABEL[row.sensitivity]);
      th.scope = 'row';
      tr.append(th, cell(row.wronglyHidden, r.keptTotal, r.hiddenMeaningful, true), cell(row.missed, r.lowQualityTotal, r.missedMeaningful, false));
      return tr;
    }),
  );

  // Corrections on verdicts copied from a similar post, at the current sensitivity (same report, same score()).
  if (r.copiedTotal > 0) {
    const row = r.rows.find((x) => x.sensitivity === settings!.sensitivity)!;
    copiedLine.replaceChildren(
      'On verdicts copied from a similar post: ',
      el('b', String(row.copiedWronglyHidden ?? 0)),
      ' wrongly hidden, ',
      el('b', String(row.copiedMissed ?? 0)),
      ` missed at ${SENS_LABEL[row.sensitivity]} (${r.copiedTotal} correction${r.copiedTotal === 1 ? '' : 's'}).`,
    );
    copiedLine.hidden = false;
  }

  const note = (t: string) => notes.append(el('li', t));
  const cur = r.rows.find((x) => x.sensitivity === settings!.sensitivity)!;
  const bc = cur.wronglyHiddenByCause;
  const hiddenTotal = bc.fear + bc.hype + bc.noise + bc.unknown;
  if (hiddenTotal > 0) {
    const parts = [
      bc.fear ? `${bc.fear} fear` : '',
      bc.hype ? `${bc.hype} hype` : '',
      bc.noise ? `${bc.noise} quality` : '',
      bc.unknown ? `${bc.unknown} unattributed` : '',
    ].filter(Boolean);
    note(`Of ${hiddenTotal} wrongly hidden at ${SENS_LABEL[cur.sensitivity]}: ${parts.join(', ')}.`);
  }
  if (excluded.some((x) => x.reason === 'different-prompt')) {
    note(`The prompts changed in ${PROMPT_VERSION}. Earlier corrections are kept but not scored here; export them and re-classify to score them.`);
  }
  if (!r.hiddenMeaningful && !r.missedMeaningful) {
    note(`Table counts need ${MIN_PER_SIDE}+ of each side to be meaningful (you have ${r.keptTotal} marked interested, ${r.lowQualityTotal} marked not interested). This does not block the threshold fit above.`);
  } else if (!r.hiddenMeaningful) {
    note(`Table counts need ${MIN_PER_SIDE} “interested” to judge “wrongly hidden” (you have ${r.keptTotal}). This does not block the threshold fit.`);
  } else if (!r.missedMeaningful) {
    note(`Table counts need ${MIN_PER_SIDE} “not interested” to judge “missed” (you have ${r.lowQualityTotal}). This does not block the threshold fit.`);
  }
}

async function exportFeedback(): Promise<void> {
  const all = await loadFeedback();
  const lines = Object.entries(all).map(([id, e]) =>
    JSON.stringify({
      id: `user-${id}`,
      source: 'user-feedback',
      label: e.verdict === 'collapse' ? 'collapse' : 'keep',
      text: e.sample,
      model_decision: e.modelDecision,
      model_confidence: e.modelConfidence,
      // The classification this entry corrected, so `npm run eval -- --mode stored` can score it with no API calls.
      ...(e.classified ? { classification: e.classified.classification, model: e.classified.model, prompt_version: e.classified.promptVersion } : {}),
      // Which rule collapsed the post, so corrections can be attributed to an axis.
      ...(e.classified?.cause ? { cause: e.classified.cause } : {}),
      // The classification was copied from a similar post: which one, and how similar (eval counts these separately).
      ...(e.classified?.repeatOf ? { repeat_of: e.classified.repeatOf.fp, repeat_similarity: e.classified.repeatOf.similarity } : {}),
      // A corrupted timestamp must not break the whole export: leave it out.
      ...(Number.isFinite(new Date(e.at).getTime()) ? { at: new Date(e.at).toISOString() } : {}),
    }),
  );
  const url = URL.createObjectURL(new Blob([lines.join('\n') + '\n'], { type: 'application/x-ndjson' }));
  const a = document.createElement('a');
  a.href = url;
  a.download = 'signal-feedback.jsonl';
  a.click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

// ---- Wiring -------------------------------------------------------------------------------------

async function init(): Promise<void> {
  const version = chrome.runtime.getManifest?.()?.version;
  if (version) $('version').textContent = `v${version}`;
  fill(await send<PublicSettings>({ type: 'getSettings' }));

  $('enabled').addEventListener('change', (e) => void patch({ enabled: (e.target as HTMLInputElement).checked }));
  // Developer builds only (an unpacked extension has no update_url): reloading the extension leaves every existing
  // tab's content script orphaned, so reload the LinkedIn tabs too. They fetch the fresh content.js at document_idle,
  // long after the extension has restarted.
  const reload = $<HTMLButtonElement>('reloadExt');
  const manifest = chrome.runtime.getManifest?.();
  reload.hidden = !manifest || 'update_url' in manifest;
  reload.addEventListener('click', async () => {
    const tabs = await chrome.tabs.query({ url: 'https://www.linkedin.com/*' }).catch(() => []);
    for (const tab of tabs) if (tab.id !== undefined) void chrome.tabs.reload(tab.id);
    setTimeout(() => chrome.runtime.reload(), 500);
  });
  for (const r of radios('mode')) r.addEventListener('change', () => r.checked && void patch({ mode: r.value as Mode }));
  for (const r of radios('sensitivity')) r.addEventListener('change', () => r.checked && void patch({ sensitivity: r.value as Sensitivity }));
  $('highlight').addEventListener('change', (e) => void patch({ highlight: (e.target as HTMLInputElement).checked }));
  $('preset').addEventListener('change', (e) => {
    const v = (e.target as HTMLSelectElement).value;
    if (v) $<HTMLInputElement>('endpoint').value = v;
    const presetConcurrency = PRESET_CONCURRENCY[v];
    if (presetConcurrency) $<HTMLInputElement>('concurrency').value = presetConcurrency;
  });

  $('listModels').addEventListener('click', async () => {
    if ($<HTMLInputElement>('endpoint').value.trim() !== settings?.endpoint) {
      // The key and permission belong to the saved endpoint; listing an unsaved one would need both.
      setStatus('Save first: models are listed for the saved endpoint.', true);
      return;
    }
    setStatus('Loading models…');
    const r = await send<{ ok: true; models: string[] } | { ok: false; message: string }>({ type: 'listModels' });
    if (!r.ok) return setStatus(r.message, true);
    const list = $('modelOptions');
    list.replaceChildren(
      ...r.models.map((id) => {
        const o = document.createElement('option');
        o.value = id;
        return o;
      }),
    );
    setStatus(`${r.models.length} models · pick one from the list, or keep typing a name`);
  });

  $('save').addEventListener('click', async () => {
    setStatus('');
    if (await saveLlm()) setStatus('Saved.');
  });
  $('test').addEventListener('click', async () => {
    setStatus('Testing…');
    if (!(await saveLlm())) return;
    const r = await send<
      { ok: true; latencyMs: number; decision: string; fearSupported?: boolean; warning?: string } | { ok: false; kind: string; message: string }
    >({ type: 'testConnection' });
    if (r.ok && r.warning) setStatus(r.warning, true);
    else if (r.ok) setStatus(`Connected · replied in ${r.latencyMs.toLocaleString('en-US')} ms (test post rated: ${r.decision})`);
    else setStatus(`${r.kind}: ${r.message}${r.kind === 'network' ? ' (If this persists, check the endpoint URL and that host access was granted when saving.)' : ''}`, true);
    void refreshStats();
  });

  $('fbExport').addEventListener('click', () => void exportFeedback());
  $('fbReset').addEventListener('click', async () => {
    if (confirm('Delete all saved feedback?')) {
      await send({ type: 'clearFeedback' });
      await refreshFeedback();
    }
  });
  $('cacheReset').addEventListener('click', async () => {
    await send({ type: 'clearCache' });
    void refreshStats();
  });

  $('corrCalibrate').addEventListener('click', () => {
    if (!settings?.model) return;
    const all = correctionsForModel(settings.model);
    const fit = suggestCalibration(all, {
      sensitivity: settings.sensitivity,
      collapseThreshold: settings.collapseConfidence,
    });
    if (!fit) return;
    const stamp = { calibratedAt: Date.now() };
    void patch(fit.changed ? { collapseConfidence: fit.threshold, ...stamp } : stamp);
  });

  await Promise.all([refreshStats(), refreshFeedback()]);
}

void init();

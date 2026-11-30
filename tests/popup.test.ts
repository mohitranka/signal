import { mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { loadDataset } from '../eval/lib';
import { PROMPT_VERSION } from '../src/classifier/prompt';
import { correctionReport, partitionCorrections, rowsToInputs } from '../src/corrections';
import { cls, fpFor, gem, noise, record } from './helpers';

vi.mock('../src/scoring', async (importOriginal) => {
  const real = await importOriginal<typeof import('../src/scoring')>();
  return { ...real, score: vi.fn(real.score) };
});

const html = readFileSync('public/popup.html', 'utf8');
const body = html.slice(html.indexOf('<body>') + 6, html.indexOf('</body>')).replace(/<script[^>]*><\/script>/, '');

const settings = {
  enabled: true, mode: 'active', highlight: true, collapseConfidence: 0.5,
  endpoint: 'https://opencode.ai/inference/go/systemone/v1', model: 'm', hasApiKey: true,
  concurrency: 3, timeoutMs: 30000, inputPricePerM: 1, outputPricePerM: 2,
};
const stats = { classified: 2, httpRequests: 3, failures: 1, cacheHits: 4, promptTokens: 1000, completionTokens: 500, totalLatencyMs: 300 };
const rec = (c: ReturnType<typeof cls>, model = 'm', pv = PROMPT_VERSION) => record(c, model, pv);

/**
 * 3 "worth keeping" + 3 "low quality" scorable entries, and one of each left-out reason.
 * Expected (see tests/corrections.test.ts): wrongly hidden R1 B2 S2, missed R2 B2 S1.
 */
const FEEDBACK = {
  a: { verdict: 'keep', at: 9, sample: 'good  post', modelDecision: 'collapse', modelConfidence: 0.97, classified: rec(noise(0.97)) },
  b: { verdict: 'keep', at: 8, sample: 'b post', modelDecision: 'collapse', modelConfidence: 0.9, classified: rec(noise(0.9)) },
  c: { verdict: 'keep', at: 7, sample: 'c post', modelDecision: 'keep', modelConfidence: 0.9, classified: rec(cls()) },
  d: { verdict: 'collapse', at: 6, sample: 'd post', modelDecision: 'collapse', modelConfidence: 0.97, classified: rec(noise(0.97)) },
  e: { verdict: 'collapse', at: 5, sample: 'e post', modelDecision: 'collapse', modelConfidence: 0.8, classified: rec(noise(0.8)) },
  f: { verdict: 'collapse', at: 4, sample: 'x'.repeat(100), modelDecision: 'highlight', modelConfidence: 0.9, classified: rec(gem()) },
  g: { verdict: 'keep', at: 3, sample: 'legacy post', modelDecision: 'collapse', modelConfidence: 0.9 },
  h: { verdict: 'collapse', at: 2, sample: 'other model post', modelDecision: 'collapse', modelConfidence: 0.95, classified: rec(noise(), 'other') },
  i: { verdict: 'keep', at: 1, sample: 'old prompt post', modelDecision: 'collapse', modelConfidence: 0.95, classified: rec(noise(), 'm', 'v0') },
};

const flush = async () => { for (let i = 0; i < 20; i++) await new Promise((r) => setTimeout(r, 0)); };
const $ = (id: string) => document.getElementById(id) as any;
const text = (sel: string) => document.querySelector(sel)?.textContent ?? '';
const all = (sel: string) => Array.from(document.querySelectorAll<HTMLElement>(sel));

let sent: any[];
let handlers: Record<string, (m: any) => any>;
let chromeMock: any;

function setup(over: Record<string, (m: any) => any> = {}, tabs: any[] = [{ id: 1, url: 'https://www.linkedin.com/feed/' }]) {
  sent = [];
  let current: any = { ...settings };
  handlers = {
    getSettings: () => current,
    saveSettings: (m) => (current = { ...current, ...m.patch, hasApiKey: true }),
    getStats: () => ({ stats, cacheSize: 7, prices: { input: 1, output: 2 } }),
    listFeedback: () => structuredClone(FEEDBACK),
    testConnection: () => ({ ok: true, latencyMs: 12, decision: 'keep' }),
    listModels: () => ({ ok: true, models: ['glm-5.3-flash', 'jev-1.14'] }),
    clearFeedback: () => ({}),
    clearCache: () => ({}),
    ...over,
  };
  chromeMock = {
    runtime: {
      sendMessage: vi.fn(async (m: any) => { sent.push(m); return handlers[m.type]!(m); }),
      getManifest: () => ({ manifest_version: 3, version: '0.0.0' }), // no update_url: an unpacked build
      reload: vi.fn(),
    },
    permissions: { request: vi.fn(async () => true) },
    tabs: { query: vi.fn(async () => tabs), reload: vi.fn(async () => {}), sendMessage: vi.fn(async () => ({ classified: 1, collapsed: 2, highlighted: 3, failed: 4 })) },
  };
  vi.stubGlobal('chrome', chromeMock);
}

async function load() {
  vi.resetModules();
  document.body.innerHTML = body;
  await import('../src/popup/popup');
  await flush();
}

const pick = async (name: string, value: string) => {
  const r = document.querySelector<HTMLInputElement>(`input[name=${name}][value=${value}]`)!;
  r.checked = true;
  r.dispatchEvent(new Event('change', { bubbles: true }));
  await flush();
};

async function exportLines(): Promise<any[]> {
  let blob: Blob | undefined;
  (URL as any).createObjectURL = vi.fn((b: Blob) => { blob = b; return 'blob:x'; });
  (URL as any).revokeObjectURL = vi.fn();
  vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(() => {});
  $('fbExport').click();
  await flush();
  const t = await new Promise<string>((res) => { const r = new FileReader(); r.onload = () => res(r.result as string); r.readAsText(blob!); });
  return t.trim() ? t.trim().split('\n').map((l) => JSON.parse(l)) : [];
}

const corrCells = () => all('#corrRows tr').map((tr) => [tr.querySelector('th')!.textContent, ...Array.from(tr.querySelectorAll('td')).map((td) => td.textContent)]);

beforeEach(() => { vi.useRealTimers(); });
afterEach(() => { vi.unstubAllGlobals(); vi.restoreAllMocks(); });

// ------------------------------------------------------------------------------------------------

describe('explicit collapse threshold', () => {
  it('shows it as a percentage, saves it, and falls back to the default when emptied', async () => {
    setup({ getSettings: () => ({ ...settings, collapseConfidence: 0.62 }) });
    await load();
    expect($('collapseThreshold').value).toBe('62');
    $('collapseThreshold').value = '70';
    $('save').click();
    await flush();
    expect(sent.find((m) => m.type === 'saveSettings').patch.collapseConfidence).toBe(0.7);

    setup({ getSettings: () => ({ ...settings, collapseConfidence: 0.62 }) });
    await load();
    $('collapseThreshold').value = '';
    $('save').click();
    await flush();
    expect(sent.find((m) => m.type === 'saveSettings').patch.collapseConfidence).toBe(0.8);
  });
});

describe('second provider', () => {
  it('saves its endpoint, model and key, and asks for its host too', async () => {
    setup();
    await load();
    $('backupEndpoint').value = 'https://api.typesafe.ai/v1';
    $('backupModel').value = 'jev-latest';
    $('backupApiKey').value = 'ts-key';
    $('save').click();
    await flush();
    expect(chromeMock.permissions.request).toHaveBeenCalledWith({ origins: ['https://api.typesafe.ai/*'] });
    const save = sent.find((m) => m.type === 'saveSettings');
    expect(save.patch).toMatchObject({ backupEndpoint: 'https://api.typesafe.ai/v1', backupModel: 'jev-latest', backupApiKey: 'ts-key' });
  });
});

describe('reload (unpacked builds only)', () => {
  it('reloads the LinkedIn tabs, then the extension', async () => {
    setup(undefined, [{ id: 4, url: 'https://www.linkedin.com/feed/foryou/' }]);
    await load();
    const btn = $('reloadExt') as HTMLButtonElement;
    expect(btn.hidden).toBe(false);

    vi.useFakeTimers();
    btn.click();
    await vi.advanceTimersByTimeAsync(0);
    expect(chromeMock.tabs.query).toHaveBeenCalledWith({ url: 'https://www.linkedin.com/*' }); // Chrome filters
    expect(chromeMock.tabs.reload).toHaveBeenCalledWith(4); // only LinkedIn tabs, never the others
    expect(chromeMock.runtime.reload).not.toHaveBeenCalled(); // the extension goes last, once the tabs have started
    await vi.advanceTimersByTimeAsync(500);
    expect(chromeMock.runtime.reload).toHaveBeenCalledTimes(1);
  });

  it('stays hidden in a packed build', async () => {
    setup();
    const packed = () => ({ manifest_version: 3, version: '0.0.0', update_url: 'https://clients2.google.com/service/update2/crx' });
    chromeMock.runtime.getManifest = packed;
    await load();
    expect(($('reloadExt') as HTMLButtonElement).hidden).toBe(true);
  });
});

describe('popup layout', () => {
  it('shows the installed version', async () => {
    setup();
    await load();
    expect(text('#version')).toBe('v0.0.0'); // from the manifest the mock reports
  });

  it('loads the provider’s model ids into the picker, without touching the free-text input', async () => {
    setup();
    await load();
    $('model').value = 'typed-name';
    $('listModels').click();
    await flush();
    const options = Array.from(document.querySelectorAll<HTMLOptionElement>('#modelOptions option')).map((o) => o.value);
    expect(options).toEqual(['glm-5.3-flash', 'jev-1.14']);
    expect($('model').value).toBe('typed-name');
    expect($('model').getAttribute('list')).toBe('modelOptions');
  });

  it('asks you to save first when the endpoint field holds something unsaved', async () => {
    setup();
    await load();
    $('endpoint').value = 'https://other.example.com/v1';
    sent.length = 0;
    $('listModels').click();
    await flush();
    expect(sent.some((m) => m.type === 'listModels')).toBe(false);
  });
  it('sets parallel requests for the two hosted decision providers, and leaves it alone otherwise', async () => {
    setup();
    await load();
    for (const preset of ['https://opencode.ai/inference/go/systemone/v1', 'https://api.typesafe.ai/v1']) {
      $('preset').value = preset;
      $('preset').dispatchEvent(new Event('change'));
      expect($('concurrency').value).toBe('4');
    }
    $('concurrency').value = '6';
    $('preset').value = ''; // Custom
    $('preset').dispatchEvent(new Event('change'));
    expect($('concurrency').value).toBe('6');
  });
  it('has the redesigned structure: controls, model, session, corrections, feedback', async () => {
    setup();
    await load();
    const kids = Array.from(document.querySelector('main')!.children).map((e) => `${e.tagName.toLowerCase()}${e.id ? '#' + e.id : ''}`);
    expect(kids).toEqual(['section', 'section#hidesBox', 'details#llm', 'section#statsBox', 'details#corrBox', 'details#fbBox']);
    expect(all('input[name=mode]')).toHaveLength(2);
    expect(all('input[name=sensitivity]')).toHaveLength(0);
    expect(document.querySelector('select#mode, select#sensitivity')).toBeNull();
  });

  it('starts with the model, corrections and feedback sections closed', async () => {
    setup();
    await load();
    expect($('llm').open).toBe(false);
    expect($('corrBox').open).toBe(false);
    expect($('fbBox').open).toBe(false);
  });

  it('uses the shorter wording', async () => {
    setup();
    await load();
    expect(text('#llm > summary')).toContain('Model');
    expect(text('#llm details.advanced > summary')).toBe('Advanced');
    expect($('fbExport').textContent).toBe('Export JSONL');
    expect($('fbReset').textContent).toBe('Reset');
  });
});

describe('header and controls', () => {
  it('shows the current state in one status line', async () => {
    setup();
    await load();
    expect($('statusLine').textContent).toBe('Filtering · ≥50%');
    expect($('enabled').checked).toBe(true);
  });

  it('says Paused when disabled, and asks for a model when none is set', async () => {
    setup({ getSettings: () => ({ ...settings, enabled: false }) });
    await load();
    expect($('statusLine').textContent).toBe('Paused');

    setup({ getSettings: () => ({ ...settings, model: '' }) });
    await load();
    expect($('statusLine').textContent).toBe('Set up a model to start');
    expect($('statusLine').classList.contains('warn')).toBe(true);
    expect($('llmChip').textContent).toBe('Not set up');
    expect($('llmChip').classList.contains('warn')).toBe(true);
    expect($('llm').open).toBe(true);
  });

  it('checks the radios that match the settings, with help lines derived from the threshold', async () => {
    setup();
    await load();
    expect(document.querySelector<HTMLInputElement>('input[name=mode][value=active]')!.checked).toBe(true);
    expect(($('collapseThreshold') as HTMLInputElement).value).toBe('50');
    expect($('modeHelp').textContent).toBe('Collapses confident low-quality posts.');
    expect($('sensHelp').textContent).toContain('≥50%');
    expect($('sensHelp').textContent).toContain('fear ≥60%');
  });

  it('saves mode and the threshold, and updates status and help', async () => {
    setup();
    await load();
    await pick('mode', 'review');
    expect(sent.find((m) => m.type === 'saveSettings' && m.patch.mode === 'review')).toBeTruthy();
    expect($('modeHelp').textContent).toBe('Model verdicts only annotate. Promotions and recognised announcements still hide.');
    expect($('statusLine').textContent).toBe('Reviewing · ≥50%');

    const input = ($('collapseThreshold') as HTMLInputElement);
    input.value = '70';
    input.dispatchEvent(new Event('change', { bubbles: true }));
    await flush();
    expect(sent.find((m) => m.type === 'saveSettings' && m.patch.collapseConfidence === 0.7)).toBeTruthy();
    expect($('sensHelp').textContent).toContain('≥70%');
    expect($('statusLine').textContent).toBe('Reviewing · ≥70%');
  });

  it('saves the enabled and highlight switches', async () => {
    setup();
    await load();
    for (const id of ['enabled', 'highlight']) {
      $(id).checked = false;
      $(id).dispatchEvent(new Event('change'));
      await flush();
      expect(sent.some((m) => m.type === 'saveSettings' && m.patch[id] === false)).toBe(true);
    }
  });

  it('has one switch per deterministic hide, in their own section, reflecting and saving the setting', async () => {
    setup();
    await load();
    for (const id of ['hidePromoted', 'hideSuggested', 'hideCareerCards']) {
      expect($(id).getAttribute('role')).toBe('switch');
      expect($(id).closest('#hidesBox')).not.toBeNull();
      expect($(id).checked).toBe(true); // absent from stored settings means on
    }
    expect($('hidesBox').textContent).toContain('Promoted posts');
    expect($('hidesBox').textContent).toContain('Suggested modules');
    expect($('hidesBox').textContent).toContain('New-position cards');

    for (const id of ['hidePromoted', 'hideSuggested', 'hideCareerCards']) {
      $(id).checked = false;
      $(id).dispatchEvent(new Event('change'));
      await flush();
      expect(sent.some((m) => m.type === 'saveSettings' && m.patch[id] === false)).toBe(true);
    }

    setup({ getSettings: () => ({ ...settings, hidePromoted: false, hideSuggested: true, hideCareerCards: false }) });
    await load();
    expect([$('hidePromoted').checked, $('hideSuggested').checked, $('hideCareerCards').checked]).toEqual([false, true, false]);
  });

  it('never overwrites unsaved model fields when a filtering switch is saved', async () => {
    setup();
    await load();
    $('endpoint').value = 'https://typed.example/v1';
    $('model').value = 'typed-model';
    $('apiKey').value = 'sk-typed';
    $('backupApiKey').value = 'sk-backup-typed';
    $('highlight').checked = false;
    $('highlight').dispatchEvent(new Event('change'));
    await flush();
    expect($('endpoint').value).toBe('https://typed.example/v1');
    expect($('model').value).toBe('typed-model');
    expect($('apiKey').value).toBe('sk-typed');
    expect($('backupApiKey').value).toBe('sk-backup-typed');
  });

  it('refills the model form after an explicit model save, clearing the key fields', async () => {
    setup();
    await load();
    $('apiKey').value = 'sk-typed';
    $('save').click();
    await flush();
    expect($('apiKey').value).toBe('');
    expect(sent.find((m) => m.type === 'saveSettings' && m.patch.apiKey === 'sk-typed')).toBeTruthy();
  });

  it('shows the configured model in the Model chip (last path segment, full name on hover)', async () => {
    setup({ getSettings: () => ({ ...settings, model: 'openai/gpt-4o-mini' }) });
    await load();
    expect($('llmChip').textContent).toBe('gpt-4o-mini');
    expect($('llmChip').title).toBe('openai/gpt-4o-mini');
    expect($('llmChip').classList.contains('warn')).toBe(false);
  });
});

describe('model settings', () => {
  it('fills the form and keeps the preset in sync', async () => {
    setup();
    await load();
    expect($('preset').value).toBe('https://opencode.ai/inference/go/systemone/v1');
    expect($('timeoutS').value).toBe('30');
    expect($('apiKey').placeholder).toMatch(/saved/i);
    $('preset').value = 'https://api.typesafe.ai/v1';
    $('preset').dispatchEvent(new Event('change'));
    expect($('endpoint').value).toBe('https://api.typesafe.ai/v1');
  });

  it('handles a custom endpoint, no key and no prices', async () => {
    setup({ getSettings: () => ({ ...settings, hasApiKey: false, endpoint: 'https://custom/x', inputPricePerM: null, outputPricePerM: null }) });
    await load();
    expect($('preset').value).toBe('');
    expect($('apiKey').placeholder).toBe('sk-…');
    expect($('inputPrice').value).toBe('');
  });

  it('saves after requesting host access', async () => {
    setup();
    await load();
    $('endpoint').value = 'https://api.openai.com/v1';
    $('apiKey').value = ' k ';
    $('outputPrice').value = '5';
    $('save').click();
    await flush();
    expect(chromeMock.permissions.request).toHaveBeenCalledWith({ origins: ['https://api.openai.com/*'] });
    expect(sent.find((m) => m.type === 'saveSettings').patch).toMatchObject({ endpoint: 'https://api.openai.com/v1', apiKey: 'k', outputPricePerM: 5, timeoutMs: 30000 });
    expect($('llmStatus').textContent).toBe('Saved.');
  });

  it('reports an invalid endpoint and denied permission', async () => {
    setup();
    await load();
    $('endpoint').value = 'not a url';
    $('save').click();
    await flush();
    expect($('llmStatus').textContent).toContain('not a valid URL');
    expect($('llmStatus').className).toBe('err');
    chromeMock.permissions.request = vi.fn(async () => false);
    $('endpoint').value = 'https://example.com/v1';
    $('save').click();
    await flush();
    expect($('llmStatus').textContent).toContain('example.com was not granted');
    expect(sent.some((m) => m.type === 'saveSettings')).toBe(false);
  });

  it('tests the connection: success, failure, network hint, and aborted save', async () => {
    setup();
    await load();
    $('test').click();
    await flush();
    expect($('llmStatus').textContent).toContain('Connected');
    expect($('llmStatus').textContent).toContain('12 ms');
    handlers.testConnection = () => ({ ok: false, kind: 'auth', message: 'bad key' });
    $('test').click();
    await flush();
    expect($('llmStatus').textContent).toBe('auth: bad key');
    expect($('llmStatus').className).toBe('err');
    handlers.testConnection = () => ({ ok: false, kind: 'network', message: 'down' });
    $('test').click();
    await flush();
    expect($('llmStatus').textContent).toContain('host access was granted');
    chromeMock.permissions.request = vi.fn(async () => false);
    const n = sent.length;
    $('test').click();
    await flush();
    expect(sent.slice(n).some((m) => m.type === 'testConnection')).toBe(false);
  });
});

describe('session', () => {
  it('shows four figures, with the details in tooltips', async () => {
    setup();
    await load();
    expect($('stClassified').textContent).toBe('2');
    expect($('stCache').textContent).toBe('4');
    expect($('stTokens').textContent).toBe('1.5k');
    expect($('stCost').textContent).toBe('<$0.01'); // finding K: under a cent (the exact amount is in the tooltip and the details)
    expect($('stClassified').parentElement.title).toBe('2 · 3 HTTP requests · avg latency 150 ms'); // F: value first
    expect($('stCache').parentElement.title).toBe('4 · 7 entries stored');
    expect($('stTokens').parentElement.title).toBe('1.5k · 1,000 in · 500 out');
    expect($('stCost').parentElement.title).toBe('<$0.01 · $0.0020 estimated from your configured prices');
  });

  it('sums up this tab in one line, with session failures in red', async () => {
    setup();
    await load();
    expect($('stats').textContent).toBe('This tab: 2 collapsed, 3 highlighted · 1 failed');
    expect(text('#stats .bad')).toBe('1 failed');
  });

  it('copes with no prices, no LinkedIn tab, no failures and no classifications', async () => {
    setup({ getStats: () => ({ stats: { ...stats, classified: 0, failures: 0 }, cacheSize: 0, prices: { input: null, output: null } }) }, []);
    await load();
    expect($('stCost').textContent).toBe('—');
    expect($('stCost').parentElement.title).toMatch(/Model › Advanced/);
    expect($('stCost').parentElement.title.startsWith('—')).toBe(false); // F: no "— ·" prefix when there is no value
    expect($('stClassified').parentElement.title).toBe('0 · 3 HTTP requests');
    expect($('stats').textContent).toBe('');
  });

  it('tolerates a missing content script', async () => {
    setup();
    chromeMock.tabs.sendMessage = vi.fn(async () => { throw new Error('none'); });
    await load();
    expect($('stats').textContent).toBe('1 failed');
  });

  it('abbreviates large numbers', async () => {
    setup({ getStats: () => ({ stats: { ...stats, classified: 1234, cacheHits: 999, promptTokens: 198_400, completionTokens: 19_880 }, cacheSize: 0, prices: { input: 100, output: 100 } }) });
    await load();
    expect($('stClassified').textContent).toBe('1.2k');
    expect($('stCache').textContent).toBe('999');
    expect($('stTokens').textContent).toBe('218k');
    expect($('stCost').textContent).toBe('$21.83');
    setup({ getStats: () => ({ stats: { ...stats, promptTokens: 2_500_000, completionTokens: 0 }, cacheSize: 0, prices: { input: null, output: null } }) });
    await load();
    expect($('stTokens').textContent).toBe('2.5M');
  });

  it('clears the cache from the session card', async () => {
    setup();
    await load();
    const before = sent.filter((m) => m.type === 'getStats').length;
    $('cacheReset').click();
    await flush();
    expect(sent.some((m) => m.type === 'clearCache')).toBe(true);
    expect(sent.filter((m) => m.type === 'getStats').length).toBe(before + 1);
  });
});

describe('feedback list', () => {
  it('lists every entry, newest first, as a Keep/Low label plus one line of text; older entries included', async () => {
    setup();
    await load();
    expect($('fbCount').textContent).toBe('9');
    const items = all('#fbList li');
    expect(items).toHaveLength(9);
    expect(items[0]!.querySelector('.pill')!.textContent).toBe('Keep');
    expect(items[0]!.querySelector('.pill')!.classList.contains('keep')).toBe(true);
    expect(items[0]!.querySelector('.text')!.textContent).toBe('good post');
    expect(items[0]!.title).toBe('good  post');
    expect(items[3]!.querySelector('.pill')!.textContent).toBe('Low');
    expect(items[3]!.querySelector('.pill')!.classList.contains('low')).toBe(true);
    expect(items[6]!.querySelector('.text')!.textContent).toBe('legacy post');
  });

  it('ignores entries with an invalid verdict instead of breaking (S1)', async () => {
    setup({ listFeedback: () => ({ ...structuredClone(FEEDBACK), bad: { verdict: 'evil', at: 99, sample: 'bad', classified: rec(noise()) } }) });
    await load();
    expect($('fbCount').textContent).toBe('9');
    expect(all('#fbList li .text').map((e) => e.textContent)).not.toContain('bad');
    expect(corrCells()).toEqual([['≥50%', '3', '1']]);
  });

  it('says when feedback is full, and not before (S4)', async () => {
    const many = (n: number) => Object.fromEntries(Array.from({ length: n }, (_, i) => [`f${i}`, { verdict: 'keep', at: i, sample: `s${i}` }]));
    setup({ listFeedback: () => many(1999) });
    await load();
    expect($('fbFull').hidden).toBe(true);
    setup({ listFeedback: () => many(2000) });
    await load();
    expect($('fbFull').hidden).toBe(false);
    expect($('fbFull').textContent).toBe('Feedback is full (2,000 corrections). Export it, then Reset, to keep adding.');
  }, 20_000); // renders 2 x ~2,000 list rows in jsdom

  it('shows an empty state', async () => {
    setup({ listFeedback: () => ({}) });
    await load();
    expect($('fbCount').textContent).toBe('');
    expect(text('#fbList')).toBe('No feedback yet.');
  });

  it('resets only when confirmed, then redraws the list and the corrections panel', async () => {
    setup();
    await load();
    vi.stubGlobal('confirm', () => false);
    $('fbReset').click();
    await flush();
    expect(sent.some((m) => m.type === 'clearFeedback')).toBe(false);
    vi.stubGlobal('confirm', () => true);
    handlers.clearFeedback = () => { handlers.listFeedback = () => ({}); return {}; };
    $('fbReset').click();
    await flush();
    expect(sent.some((m) => m.type === 'clearFeedback')).toBe(true);
    expect($('fbCount').textContent).toBe('');
    expect($('corrTable').hidden).toBe(true);
    expect($('corrEmpty').textContent).toMatch(/^No corrections yet/);
  });
});

describe('your corrections', () => {
  it('shows the threshold, the kept posts it would hide and the low-quality posts it would leave up', async () => {
    setup();
    await load();
    // Earlier-prompt rows for the same model are scored too; the other model and unclassified rows are not.
    expect($('corrCount').textContent).toBe('7 scored');
    expect($('corrTarget').textContent).toBe('Against m · includes earlier prompts');
    expect($('corrTable').hidden).toBe(false);
    expect(corrCells()).toEqual([['≥50%', '3', '1']]);
  });

  it('says when there are too few corrections to mean anything, and greys those numbers', async () => {
    setup();
    await load();
    const notes = all('#corrNotes li').map((l) => l.textContent);
    const tooFew = notes.find((n) => n.includes('Table counts need'))!;
    expect(tooFew).toBeDefined();
    expect(tooFew).toContain('4 marked interested, 3 marked not interested');
    expect(all('#corrRows td').every((td) => td.classList.contains('weak'))).toBe(true);
  });

  it('with enough corrections: no warning, wrongly-hidden counts in red, missed counts plain', async () => {
    const many: Record<string, any> = {};
    for (let i = 0; i < 10; i++) many[`k${i}`] = { verdict: 'keep', at: i, sample: `k${i}`, classified: rec(i === 0 ? noise(0.97) : cls()) };
    for (let i = 0; i < 10; i++) many[`l${i}`] = { verdict: 'collapse', at: i, sample: `l${i}`, classified: rec(i === 0 ? cls() : noise(0.97)) };
    setup({ listFeedback: () => many });
    await load();
    const notes = all('#corrNotes li').map((l) => l.textContent);
    expect(notes.some((n) => n.includes('Table counts need'))).toBe(false);
    expect(notes.some((n) => n.startsWith('Wrongly hidden:'))).toBe(true);
    expect(corrCells()).toEqual([['≥50%', '1', '1']]);
    const [hidden, missed] = Array.from(all('#corrRows tr')[0]!.querySelectorAll('td'));
    expect(hidden!.classList.contains('bad')).toBe(true);
    expect(hidden!.classList.contains('weak')).toBe(false);
    expect(missed!.classList.contains('bad')).toBe(false);
  });

  it('names the weak side when only one side has too few, and shows a dash for an empty side', async () => {
    const many: Record<string, any> = {};
    for (let i = 0; i < 10; i++) many[`k${i}`] = { verdict: 'keep', at: i, sample: `k${i}`, classified: rec(cls()) };
    setup({ listFeedback: () => many });
    await load();
    const notes = all('#corrNotes li').map((l) => l.textContent);
    expect(notes).toHaveLength(1);
    expect(notes[0]).toContain('“missed”');
    expect(notes[0]).toContain('you have 0');
    expect(corrCells()[0]).toEqual(['≥50%', '0', '—']);
  });

  it('lists what it does not score here, and why', async () => {
    setup();
    await load();
    expect($('corrLeftOut').hidden).toBe(false);
    expect($('corrLeftOutSummary').textContent).toBe('Not scored in this table: no classification, other model');
    const items = all('#corrLeftOutList li');
    expect(items.map((li) => li.querySelector('.pill')!.textContent)).toEqual(['no classification', 'other model']);
    expect(items.map((li) => li.querySelector('.text')!.textContent)).toEqual(['legacy post', 'other model post']);
    expect(items[1]!.title).toContain(`other · prompt ${PROMPT_VERSION}`);
  });

  it('asks for a model when none is configured', async () => {
    setup({ getSettings: () => ({ ...settings, model: '' }) });
    await load();
    expect($('corrTable').hidden).toBe(true);
    expect($('corrLeftOut').hidden).toBe(true);
    expect($('corrEmpty').hidden).toBe(false);
    expect($('corrEmpty').textContent).toBe('Set up a model to compare your corrections against it.');
    expect($('corrCount').textContent).toBe('');
  });

  it('explains an empty panel: no feedback at all, or only unusable feedback', async () => {
    setup({ listFeedback: () => ({}) });
    await load();
    expect($('corrEmpty').textContent).toBe('No corrections yet. Mark posts in the feed to see what Signal would have done.');
    expect($('corrLeftOut').hidden).toBe(true);

    setup({ listFeedback: () => ({ g: FEEDBACK.g }) });
    await load();
    expect($('corrEmpty').textContent).toBe('No corrections classified by this model yet. New ones will be.');
    expect($('corrLeftOutSummary').textContent).toBe('Not scored in this table: no classification');
  });

  it('re-scores against a newly saved model', async () => {
    setup();
    await load();
    $('model').value = 'other';
    $('save').click();
    await flush();
    expect($('corrTarget').textContent).toBe('Against other · includes earlier prompts');
    expect($('corrCount').textContent).toBe('1 scored');
  });

  it('computes its numbers with the shared score() from src/scoring', async () => {
    setup();
    await load();
    const scoring = await import('../src/scoring');
    expect(vi.mocked(scoring.score).mock.calls.length).toBeGreaterThanOrEqual(1);
  });

  it('applies a fitted collapse threshold in one click', async () => {
    const many: Record<string, any> = {};
    for (let i = 0; i < 10; i++) many[`k${i}`] = { verdict: 'keep', at: i, sample: `k${i}`, classified: rec(noise(0.75)) };
    for (let i = 0; i < 10; i++) many[`c${i}`] = { verdict: 'collapse', at: i, sample: `c${i}`, classified: rec(noise(0.9)) };
    setup({ listFeedback: () => many });
    await load();

    const btn = $('corrCalibrate') as HTMLButtonElement;
    expect(btn.hidden).toBe(false);
    // The number is computed from the marks (this fixture fits 0.76), not a constant.
    expect(btn.textContent).toContain('76%');
    // One click applies; there is no separate preview step to miss.
    btn.click();
    await flush();
    const save = sent.find((m) => m.type === 'saveSettings');
    expect(save.patch.collapseConfidence).toBeGreaterThan(0.75);
    // The applied fit remembers when and on how many corrections it ran, so the panel can count newer ones.
    expect(save.patch.calibratedAt).toBeGreaterThan(0);
    expect($('corrCalibration').textContent).toContain('In force');
    expect($('corrCalibration').textContent).toContain('No corrections newer than the last fit');
  });

  it('offers the threshold fit when every correction comes from an earlier prompt', async () => {
    const many: Record<string, any> = {};
    for (let i = 0; i < 10; i++) many[`k${i}`] = { verdict: 'keep', at: i, sample: `k${i}`, classified: rec(noise(0.75), 'm', 'v3') };
    for (let i = 0; i < 10; i++) many[`c${i}`] = { verdict: 'collapse', at: i, sample: `c${i}`, classified: rec(noise(0.9), 'm', 'v3') };
    setup({ listFeedback: () => many });
    await load();
    // Earlier-prompt rows are scored by the table too, so they are visible and the fit has the same evidence.
    expect($('corrCount').textContent).toBe('20 scored');
    expect($('corrTarget').textContent).toBe('Against m · includes earlier prompts');
    const btn = $('corrCalibrate') as HTMLButtonElement;
    expect(btn.hidden).toBe(false);
    btn.click();
    await flush();
    expect(sent.find((m) => m.type === 'saveSettings').patch.collapseConfidence).toBeGreaterThan(0.75);
  });

  it('offers the fit with few marks, saying the fit is provisional', async () => {
    setup();
    await load();
    const btn = $('corrCalibrate') as HTMLButtonElement;
    expect(btn.hidden).toBe(false);
    expect($('corrCalibration').textContent).toContain('Provisional fit');
  });
});

describe('export', () => {
  it('carries the stored classification, model and prompt version', async () => {
    setup();
    await load();
    const lines = await exportLines();
    expect(lines).toHaveLength(9);
    expect(lines.find((l) => l.id === 'user-a')).toEqual({
      id: 'user-a', source: 'user-feedback', label: 'keep', text: 'good  post',
      model_decision: 'collapse', model_confidence: 0.97,
      classification: noise(0.97), model: 'm', prompt_version: PROMPT_VERSION,
      at: new Date(9).toISOString(),
    });
  });

  it('exports older entries exactly as before', async () => {
    setup({ listFeedback: () => ({ g: FEEDBACK.g, z: { verdict: 'collapse', at: 1, sample: 'bare' } }) });
    await load();
    const lines = await exportLines();
    expect(lines[0]).toEqual({ id: 'user-g', source: 'user-feedback', label: 'keep', text: 'legacy post', model_decision: 'collapse', model_confidence: 0.9, at: new Date(3).toISOString() });
    expect(lines[1]).toEqual({ id: 'user-z', source: 'user-feedback', label: 'collapse', text: 'bare', at: new Date(1).toISOString() });
  });

  it('exports an entry with a broken timestamp without failing, leaving "at" out (S7)', async () => {
    setup({ listFeedback: () => ({ z: { verdict: 'collapse', at: 'garbage', sample: 'bare' }, y: { verdict: 'keep', at: 4, sample: 'ok' } }) });
    await load();
    const lines = await exportLines();
    expect(lines).toEqual([
      { id: 'user-z', source: 'user-feedback', label: 'collapse', text: 'bare' },
      { id: 'user-y', source: 'user-feedback', label: 'keep', text: 'ok', at: new Date(4).toISOString() },
    ]);
  });

  it('round-trips: the evaluator scores the exported file to the same numbers the panel shows', async () => {
    setup();
    await load();
    const lines = await exportLines();
    const file = join(mkdtempSync(join(tmpdir(), 'signal-rt-')), 'signal-feedback.jsonl');
    writeFileSync(file, lines.map((l) => JSON.stringify(l)).join('\n') + '\n');
    const { included, excluded } = partitionCorrections(rowsToInputs(loadDataset(file)), { model: 'm', promptVersion: PROMPT_VERSION }, { anyPrompt: true });
    const report = correctionReport(included, { threshold: settings.collapseConfidence });
    expect(excluded).toHaveLength(2);
    expect([String(report.wronglyHidden), String(report.missed)]).toEqual([corrCells()[0]![1], corrCells()[0]![2]]);
  });
});

describe('repeated templates (T11)', () => {
  const ANCHOR = fpFor('anchor');
  const copiedEntry = (verdict: 'keep' | 'collapse', c: ReturnType<typeof cls>, at = 10) =>
    ({ verdict, at, sample: 'copied post', classified: { ...rec(c), repeatOf: { fp: ANCHOR, similarity: 0.9 } } });

  it('has a "Recognise repeated templates" switch under Model › Advanced, reflecting the setting', async () => {
    setup({ getSettings: () => ({ ...settings, repeats: true }) });
    await load();
    expect($('repeats').checked).toBe(true);
    expect($('repeats').getAttribute('role')).toBe('switch');
    expect($('repeats').closest('details.advanced')).not.toBeNull();
    expect(text('label[for=repeats], .toggle-row.setting')).toContain('Recognise repeated templates');
    expect($('repeatsHelp').textContent).toBe('Posts of 40+ words that match one already judged, with a name, number or emoji changed, reuse its verdict instead of calling the model.');

    setup({ getSettings: () => ({ ...settings, repeats: false }) });
    await load();
    expect($('repeats').checked).toBe(false);
  });

  it('applies on Save, like the other Advanced fields', async () => {
    setup({ getSettings: () => ({ ...settings, repeats: true }) });
    await load();
    $('repeats').checked = false;
    $('repeats').dispatchEvent(new Event('change', { bubbles: true }));
    await flush();
    expect(sent.some((m) => m.type === 'saveSettings')).toBe(false);
    $('save').click();
    await flush();
    expect(sent.find((m) => m.type === 'saveSettings').patch.repeats).toBe(false);
  });

  it('This session shows five figures; repeats sits between cache hits and tokens, with the index size on hover', async () => {
    setup({ getStats: () => ({ stats: { ...stats, repeatHits: 23 }, cacheSize: 7, repeatIndexSize: 97, prices: { input: 1, output: 2 } }) });
    await load();
    // (.sr: the screen-reader text of a rounded value, finding K; not a label)
    expect(all('#statsBox .tile span:not(.sr)').map((s) => s.textContent)).toEqual(['classified', 'cache hits', 'repeats', 'tokens', 'est. cost']);
    expect($('stRepeats').textContent).toBe('23');
    expect($('stRepeats').parentElement.title).toBe('23 · Copied from a similar post · no model call · 97 stored');
  });

  it('shows 0 repeats when there are none yet, and abbreviates large counts', async () => {
    setup({ getStats: () => ({ stats, cacheSize: 7, repeatIndexSize: 0, prices: { input: 1, output: 2 } }) });
    await load();
    expect($('stRepeats').textContent).toBe('0');
    expect($('stRepeats').parentElement.title).toBe('0 · Copied from a similar post · no model call · 0 stored');
    setup({ getStats: () => ({ stats: { ...stats, repeatHits: 1234 }, cacheSize: 7, repeatIndexSize: 1, prices: { input: 1, output: 2 } }) });
    await load();
    expect($('stRepeats').textContent).toBe('1.2k');
    expect($('stRepeats').parentElement.title).toBe('1.2k · Copied from a similar post · no model call · 1 stored');
  });

  it('Your corrections: one line for corrections on copied verdicts', async () => {
    setup({ listFeedback: () => ({ ...structuredClone(FEEDBACK), x: copiedEntry('keep', noise(0.97)), y: copiedEntry('collapse', cls()), z: copiedEntry('keep', cls()) }) });
    await load();
    expect($('corrCopied').hidden).toBe(false);
    expect($('corrCopied').textContent).toBe('On verdicts copied from a similar post: 1 wrongly hidden, 1 missed (3 corrections).');
  });

  it('says "1 correction" for one, and hides the line when none were copied', async () => {
    setup({ listFeedback: () => ({ ...structuredClone(FEEDBACK), x: copiedEntry('keep', cls()) }) });
    await load();
    expect($('corrCopied').textContent).toBe('On verdicts copied from a similar post: 0 wrongly hidden, 0 missed (1 correction).');
    setup();
    await load();
    expect($('corrCopied').hidden).toBe(true);
  });

  it('exports repeat_of and repeat_similarity for corrections on copied verdicts only', async () => {
    setup({ listFeedback: () => ({ x: copiedEntry('keep', noise(0.97)), a: FEEDBACK.a }) });
    await load();
    const lines = await exportLines();
    const x = lines.find((l) => l.id === 'user-x');
    expect(x).toMatchObject({ repeat_of: ANCHOR, repeat_similarity: 0.9, classification: noise(0.97), model: 'm', prompt_version: PROMPT_VERSION });
    const a = lines.find((l) => l.id === 'user-a');
    expect('repeat_of' in a).toBe(false);
    expect('repeat_similarity' in a).toBe(false);
  });

  it('round-trips: the evaluator counts the same corrections on copied verdicts', async () => {
    setup({ listFeedback: () => ({ ...structuredClone(FEEDBACK), x: copiedEntry('keep', noise(0.97)), y: copiedEntry('collapse', cls()) }) });
    await load();
    const lines = await exportLines();
    const file = join(mkdtempSync(join(tmpdir(), 'signal-rt-')), 'signal-feedback.jsonl');
    writeFileSync(file, lines.map((l) => JSON.stringify(l)).join('\n') + '\n');
    const { included } = partitionCorrections(rowsToInputs(loadDataset(file)), { model: 'm', promptVersion: PROMPT_VERSION });
    expect(correctionReport(included, { threshold: settings.collapseConfidence }).copiedTotal).toBe(2);
  });
});

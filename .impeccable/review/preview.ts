import { Presenter, type View } from '../../src/content/presenter';

const frame = document.querySelector<HTMLIFrameElement>('#popup')!;
const current = {
  enabled: true, mode: 'review', highlight: true, collapseConfidence: 0.8,
  endpoint: 'https://opencode.ai/inference/go/systemone/v1', model: 'jev-1.14', hasApiKey: true,
  concurrency: 3, timeoutMs: 30000, inputPricePerM: 0.042, outputPricePerM: 0, repeats: true,
};
async function mountPopup() {
  const win = frame.contentWindow! as Window & { chrome: unknown };
  win.document.querySelector<HTMLLinkElement>('link[rel=stylesheet]')!.href = '/public/popup.css?redesign=0.30.1';
  win.chrome = {
    runtime: {
      getManifest: () => ({ version: '0.30.1', update_url: 'preview' }),
      sendMessage: async (message: { type: string; patch?: object }) => {
        if (message.type === 'getSettings') return current;
        if (message.type === 'saveSettings') return Object.assign(current, message.patch);
        if (message.type === 'getStats') return {
          stats: { classified: 24, httpRequests: 24, failures: 0, cacheHits: 8, promptTokens: 19000, completionTokens: 0, totalLatencyMs: 9600, repeatHits: 3 },
          cacheSize: 24, prices: { input: 0.042, output: 0 },
        };
        if (message.type === 'listFeedback') return {};
        if (message.type === 'testConnection') return { ok: false, kind: 'network', message: 'Synthetic provider failure. Save settings and try again.' };
        if (message.type === 'listModels') return { ok: true, models: ['jev-1.14'] };
        return {};
      },
    },
    tabs: { query: async () => [], sendMessage: async () => ({}) },
    permissions: { request: async () => true },
  };
  const script = win.document.createElement('script');
  script.src = '/dist/popup.js';
  win.document.body.append(script);
}
if (frame.contentDocument?.readyState === 'complete' && frame.contentDocument.location.pathname === '/public/popup.html') mountPopup();
else frame.addEventListener('load', mountPopup, { once: true });

const presenter = new Presenter(document, { isTrusted: () => true });
const cases: [string, string, View][] = [
  ['Engineering note', 'We replaced a polling loop with a queue. Here are the failure cases and the measurements that changed our approach.', { outcome: 'highlight', source: 'model', reason: 'Specific evidence and practical reasoning.', confidence: 0.94, review: true, revealed: false }],
  ['Active highlight', 'In active mode a standout post carries only the insight marker; no bar is added.', { outcome: 'highlight', source: 'model', reason: 'Specific evidence and practical reasoning.', confidence: 0.94, review: false, revealed: false }],
  ['Promoted update', 'Synthetic promoted post.', { outcome: 'collapse', source: 'promoted', reason: 'Promoted post', review: true, revealed: false }],
  ['Industry reflection', 'A synthetic post kept in the feed. The annotation stays secondary to the author’s content.', { outcome: 'keep', source: 'model', reason: 'No confident reason to collapse.', confidence: 0.82, review: true, revealed: false }],
  ['Would collapse', 'Visible only because this is review mode; the verdict and its reason stay on the post.', { outcome: 'collapse', source: 'model', reason: 'Restates a widely known point.', confidence: 0.91, review: true, revealed: false }],
  ['Revealed post', 'A collapsed post the reader chose to see again.', { outcome: 'collapse', source: 'model', reason: 'Generic engagement bait.', confidence: 0.93, review: false, revealed: true }],
  ['Marked not interested', 'A post the reader removed themselves.', { outcome: 'collapse', source: 'user', reason: 'You marked this not interesting.', confidence: 0.9, review: false, revealed: false }],
  ['Repeated template', 'Synthetic repeat annotation.', { outcome: 'collapse', source: 'model', reason: 'Generic engagement bait.', confidence: 0.96, review: false, revealed: false, repeat: { similarity: 0.94, judging: false } }],
];
for (const [title, text, initial] of cases) {
  const post = document.createElement('article');
  post.className = 'post';
  const heading = document.createElement('h2');
  heading.textContent = title;
  const paragraph = document.createElement('p');
  paragraph.textContent = text;
  post.append(heading, paragraph);
  document.querySelector('#feed')!.append(post);
  let view = initial;
  const render = (patch: Partial<View>) => { view = { ...view, ...patch }; presenter.apply(post, view, actions); };
  const actions = {
    show: () => render({ revealed: true }), hide: () => render({ revealed: false }),
    keep: () => render({ source: 'user', outcome: 'keep', revealed: false }),
    lowQuality: () => render({ source: 'user', outcome: 'collapse', revealed: false }),
    undo: () => { view = initial; render({}); },
    judgeSeparately: () => render({ repeat: { similarity: 0.94, judging: true } }),
  };
  presenter.apply(post, view, actions);
}

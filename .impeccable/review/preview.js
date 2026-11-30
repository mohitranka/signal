// src/content/presenter.ts
var CSS = `
:host { all: initial; display: block; }
.bar {
  --fg: #52665c; --strong: #263d35; --surface: #ffffff; --border: #b9cbbf; --hover: #dce8e0;
  --neutral: #52665c; --focus: #256b56;
  font: 12.5px/1.45 -apple-system, BlinkMacSystemFont, "Segoe UI", system-ui, sans-serif; color: var(--fg);
  display: flex; flex-wrap: wrap; align-items: center; gap: 4px 10px; padding: 3px 8px 5px; margin: 0 0 2px;
  background: var(--surface);
}
.label { display: inline-flex; align-items: center; color: var(--strong); font-size: 12px; font-weight: 600;
  min-width: 0; overflow-wrap: anywhere; }
.reason { flex: 1 1 160px; min-width: 0; overflow: hidden; display: -webkit-box; -webkit-line-clamp: 2; -webkit-box-orient: vertical; }
button {
  all: unset; cursor: pointer; white-space: nowrap; font-weight: 600; font-size: 12px; color: var(--strong);
  padding: 5px 11px; border-radius: 999px; border: 1px solid var(--border); background: var(--surface);
  box-sizing: border-box; min-height: 28px;
}
.actions { display: flex; flex-wrap: wrap; gap: 6px; margin-left: auto; }
button:hover { background: var(--hover); }
button:focus-visible { outline: 2px solid var(--focus); outline-offset: 1px; }
/* A hidden post leaves the smallest possible trace: one compact line, no band, tick or state colour. */
.bar.collapsed { padding: 3px 8px 5px; }
.bar.collapsed .reason { -webkit-line-clamp: 1; }
.bar.quiet { justify-content: flex-end; padding: 3px 8px 4px; margin: 0 0 2px; }
.bar.quiet .why { font-size: 11.5px; color: var(--fg); margin-right: auto; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
/* Quiet through the row's label and spacing only; never through the pill, which stays the same weight, size and
   contrast as every other Signal button (finding G: text stays >= 4.5:1), and never through opacity. */
.bar.quiet button { transition: background-color .12s, border-color .12s; }
.bar.quiet button:hover, .bar.quiet button:focus-visible { border-color: var(--neutral); }
.bar.has-note { flex-wrap: wrap; row-gap: 0; }
.bar .note { flex: 1 0 100%; order: 10; font-size: 11.5px; color: var(--fg); padding-top: 8px; border-top: 1px solid var(--border); }
.bar .note::before { content: "\u2248"; font-weight: 700; margin-right: 6px; }
.bar .note .link { all: unset; cursor: pointer; font-weight: 600; color: var(--strong); text-decoration: underline; text-decoration-color: var(--border); text-underline-offset: 2px; }
.bar .note .link:hover { text-decoration-color: currentColor; }
.bar .note .link:focus-visible { outline: 2px solid var(--focus); outline-offset: 1px; border-radius: 2px; }
.bar .note .busy { font-weight: 600; }
.bar.quiet .note { order: 0; flex: 1 1 auto; padding-top: 0; border-top: 0; font-size: 11px; }
.status { position: absolute; width: 1px; height: 1px; padding: 0; overflow: hidden; clip-path: inset(50%); white-space: nowrap; }
::selection { background: var(--hover); color: var(--strong); }
@media (prefers-color-scheme: dark) {
  .bar { --fg: #aec2b4; --strong: #e8f0ea; --surface: #202f28; --border: #4a6153; --hover: #2b3c32; --neutral: #aec2b4; --focus: #a0d9bb; }
}
@media (prefers-reduced-motion: reduce) {
  button { transition: none !important; }
}
`;
function keptSummary(view) {
  const pct = view.confidence !== void 0 ? `${Math.round(view.confidence * 100)}%` : "";
  const reason = view.reason ? `: ${view.reason}` : "";
  const copied = view.repeat ? ` \xB7 ${REPEAT_NOTE} (${similarPct(view.repeat.similarity)} similar)` : "";
  if (view.modelDecision === "collapse") return `Kept, although the model rated it not worth your attention${pct ? ` (${pct})` : ""}${reason}${copied}`;
  if (view.modelDecision === "highlight") return `Kept, although the model rated it a standout${pct ? ` (${pct})` : ""}${reason}${copied}`;
  return `Kept${pct ? ` (model ${pct} confident)` : ""}${reason}${copied}`;
}
var REPEAT_NOTE = "Same template as a post judged earlier";
var pctOf = (n) => `${Math.round(n * 100)}%`;
var whyBreakdown = (s, fear) => {
  const base = s ? ` \xB7 evidence ${pctOf(s.evidence)} \xB7 reasoning ${pctOf(s.reasoning)} \xB7 originality ${pctOf(s.originality)} \xB7 hype ${pctOf(s.sensationalism)} \xB7 bait ${pctOf(s.engagement_bait)}` : "";
  return fear === void 0 ? base : `${base} \xB7 fear ${pctOf(fear)}`;
};
var causeWord = (c) => c === "noise" ? "quality" : c;
var similarPct = (s) => `${Math.round(s * 100)}%`;
var isCollapsedView = (view) => view.outcome === "collapse" && !view.revealed && (view.source !== "model" || !view.review);
var isHighlightedView = (view) => view.outcome === "highlight" && !view.review;
var ATTR_HIDDEN = "data-signal-hidden";
var roots = /* @__PURE__ */ new WeakMap();
var ATTR_STATE = "data-signal";
var Presenter = class {
  constructor(doc, opts = {}) {
    this.doc = doc;
    this.isTrusted = opts.isTrusted ?? ((e) => e.isTrusted);
  }
  hosts = /* @__PURE__ */ new Map();
  sheet = null;
  isTrusted;
  /** Render a view, or remove every trace of Signal when view is null. */
  apply(post, view, actions) {
    const focused = this.hosts.get(post)?.root.activeElement;
    if (!view) return this.clear(post);
    const collapsed = isCollapsedView(view);
    const highlighted = isHighlightedView(view);
    if (collapsed) post.setAttribute(ATTR_HIDDEN, "");
    else post.removeAttribute(ATTR_HIDDEN);
    if (highlighted) {
      post.setAttribute(ATTR_STATE, "highlight");
      post.title = `Signal: ${view.reason}`;
    } else {
      post.removeAttribute(ATTR_STATE);
      if (post.title.startsWith("Signal: ")) post.removeAttribute("title");
    }
    const needsBar = collapsed || view.revealed || view.source === "user" || view.review;
    if (!needsBar) return this.removeHost(post);
    const { root } = this.ensureHost(post, !collapsed);
    root.querySelector(".bar")?.remove();
    const bar = this.buildBar(view, collapsed, actions);
    root.appendChild(bar);
    if (focused) {
      const action = focused.dataset.action;
      const successor = action === "show" ? "hide" : action === "hide" ? "show" : action === "keep" || action === "lowQuality" ? "undo" : action;
      const buttons = Array.from(bar.querySelectorAll("button"));
      (buttons.find((b) => b.dataset.action === successor) ?? buttons[0])?.focus();
      root.querySelector("[role=status]").textContent = view.repeat?.judging ? "Judging post separately." : view.source === "user" ? view.outcome === "collapse" ? "Marked not interested." : "Marked interested." : view.revealed ? "Post revealed." : bar.querySelector(".label, .why")?.textContent ?? "Post updated.";
    }
  }
  clear(post) {
    post.removeAttribute(ATTR_HIDDEN);
    post.removeAttribute(ATTR_STATE);
    if (post.title.startsWith("Signal: ")) post.removeAttribute("title");
    this.removeHost(post);
  }
  /** Drop bars whose post LinkedIn removed from the DOM (virtualized feed). */
  prune() {
    for (const [post, { host }] of this.hosts) {
      if (!post.isConnected) {
        host.remove();
        this.hosts.delete(post);
      }
    }
  }
  removeHost(post) {
    const entry = this.hosts.get(post);
    const hadFocus = !!entry?.root.activeElement;
    entry?.host.remove();
    this.hosts.delete(post);
    if (hadFocus) {
      const tabindex = post.getAttribute("tabindex");
      post.setAttribute("tabindex", "-1");
      post.focus();
      if (tabindex === null) post.removeAttribute("tabindex");
      else post.setAttribute("tabindex", tabindex);
    }
  }
  ensureHost(post, inside) {
    const existing = this.hosts.get(post);
    if (existing && existing.host.isConnected) {
      if (inside && existing.host.parentElement !== post) post.prepend(existing.host);
      else if (!inside && existing.host.nextElementSibling !== post) post.before(existing.host);
      return existing;
    }
    const host = this.doc.createElement("div");
    host.setAttribute("data-signal-bar", "");
    const root = host.attachShadow({ mode: "closed" });
    roots.set(host, root);
    this.attachStyles(root);
    const status = this.doc.createElement("span");
    status.className = "status";
    status.setAttribute("role", "status");
    status.setAttribute("aria-atomic", "true");
    root.appendChild(status);
    if (inside) post.prepend(host);
    else post.insertAdjacentElement("beforebegin", host);
    const entry = { host, root };
    this.hosts.set(post, entry);
    return entry;
  }
  attachStyles(root) {
    try {
      if (!this.sheet) {
        this.sheet = new CSSStyleSheet();
        this.sheet.replaceSync(CSS);
      }
      root.adoptedStyleSheets = [this.sheet];
    } catch {
      const style = this.doc.createElement("style");
      style.textContent = CSS;
      root.appendChild(style);
    }
  }
  buildBar(view, collapsed, a) {
    const el = (tag, cls, text) => {
      const n = this.doc.createElement(tag);
      if (cls) n.className = cls;
      if (text !== void 0) n.textContent = text;
      return n;
    };
    const btn = (label, action) => {
      const b = el("button", void 0, label);
      b.setAttribute("type", "button");
      b.dataset.action = action;
      b.addEventListener("click", (e) => {
        e.preventDefault();
        e.stopPropagation();
        if (!this.isTrusted(e)) return;
        a[action]();
      });
      return b;
    };
    const bar = el("div", "bar");
    const actions = el("div", "actions");
    const reason = (t) => {
      const r = el("span", "reason", t);
      r.title = t + whyBreakdown(view.signals, view.fear);
      bar.appendChild(r);
    };
    const repeat = view.source === "model" ? view.repeat : void 0;
    const note = () => {
      if (!repeat) return;
      const pct2 = similarPct(repeat.similarity);
      const n = el("span", "note", `${REPEAT_NOTE} \xB7 `);
      n.title = `Verdict copied from a post that is ${pct2} similar. No model call was made for this post.`;
      if (repeat.judging) {
        n.appendChild(el("span", "busy", "Judging\u2026"));
      } else {
        const b = btn("Judge separately", "judgeSeparately");
        b.className = "link";
        b.setAttribute("aria-label", `Judge separately. Verdict copied from a post that is ${pct2} similar.`);
        n.appendChild(b);
      }
      bar.classList.add("has-note");
      bar.appendChild(n);
    };
    if (collapsed) {
      bar.classList.add("collapsed");
      const promoted = view.source === "promoted";
      const announcement = view.source === "announcement";
      if (promoted) bar.classList.add("promoted");
      else if (announcement) bar.classList.add("announcement");
      else if (view.source === "user") bar.classList.add("user");
      const reasonText = promoted ? "Promoted by an advertiser." : announcement ? view.reason : view.source === "user" ? "You marked this not interesting." : view.reason || "Low-quality post.";
      const named2 = view.cause === "fear" || view.cause === "hype";
      bar.appendChild(el("span", "label", `${promoted ? "Promoted" : announcement ? "Career announcement" : "Collapsed"}${named2 ? ` \xB7 ${causeWord(view.cause)}` : ""}`));
      if (!promoted) reason(reasonText);
      bar.title = reasonText;
      actions.appendChild(btn("Show post", "show"));
      if (view.source === "model") actions.appendChild(btn("Interested", "keep"));
      else if (view.source === "user") actions.appendChild(btn("Undo", "undo"));
      bar.appendChild(actions);
      note();
      return bar;
    }
    if (view.source === "user") {
      bar.classList.add("user");
      bar.appendChild(el("span", "label", view.outcome === "collapse" ? "Marked not interested" : "Marked interested"));
      if (view.outcome === "collapse") actions.appendChild(btn("Hide again", "hide"));
      actions.appendChild(btn("Undo", "undo"));
      bar.appendChild(actions);
      return bar;
    }
    if (view.revealed) {
      bar.classList.add("revealed");
      if (view.source === "announcement") bar.classList.add("announcement");
      const expanded = view.visibleBecause === "expanded";
      bar.appendChild(el("span", "label", view.source === "announcement" ? "Career announcement" : expanded ? "Signal would collapse this" : "Collapsed by Signal"));
      reason(view.reason);
      actions.appendChild(btn(expanded ? "Hide" : "Hide again", "hide"));
      if (view.source !== "announcement") actions.appendChild(btn("Interested", "keep"));
      bar.appendChild(actions);
      note();
      return bar;
    }
    if (view.outcome === "keep") {
      bar.classList.add("quiet");
      note();
      const summary = keptSummary(view) + whyBreakdown(view.signals, view.fear);
      const pct2 = view.confidence !== void 0 ? ` ${Math.round(view.confidence * 100)}%` : "";
      const VETO_TEXT = {
        confidence: "",
        substance: " \xB7 evidence/reasoning too strong",
        "no-noise": " \xB7 no noise signal"
      };
      const veto = view.veto ? VETO_TEXT[view.veto] : "";
      const why = el("span", "why", view.modelDecision && view.modelDecision !== "keep" ? `kept \xB7 model said ${view.modelDecision}${pct2}${veto}` : `kept${pct2}`);
      why.title = summary;
      bar.appendChild(why);
      const not = btn("Not interested", "lowQuality");
      not.title = summary;
      not.setAttribute("aria-label", `Mark not interested. ${summary}`);
      actions.appendChild(not);
      bar.appendChild(actions);
      return bar;
    }
    bar.classList.add("review", view.outcome);
    const pct = view.confidence !== void 0 ? ` ${Math.round(view.confidence * 100)}%` : "";
    const verdict = view.outcome === "collapse" ? "would collapse" : view.outcome;
    const named = view.outcome === "collapse" && (view.cause === "fear" || view.cause === "hype") && view.decidingScore !== void 0;
    const decided = named ? ` \xB7 ${causeWord(view.cause)} ${pctOf(view.decidingScore)}` : pct;
    bar.appendChild(el("span", "label", `Signal: ${verdict}${decided}`));
    reason(view.reason);
    if (view.outcome === "highlight") actions.appendChild(btn("Not interested", "lowQuality"));
    else actions.appendChild(btn("Interested", "keep"));
    bar.appendChild(actions);
    note();
    return bar;
  }
};

// .impeccable/review/preview.ts
var frame = document.querySelector("#popup");
var current = {
  enabled: true,
  mode: "review",
  highlight: true,
  collapseConfidence: 0.8,
  endpoint: "https://opencode.ai/inference/go/systemone/v1",
  model: "jev-1.14",
  hasApiKey: true,
  concurrency: 3,
  timeoutMs: 3e4,
  inputPricePerM: 0.042,
  outputPricePerM: 0,
  repeats: true
};
async function mountPopup() {
  const win = frame.contentWindow;
  win.document.querySelector("link[rel=stylesheet]").href = "/public/popup.css?redesign=0.30.1";
  win.chrome = {
    runtime: {
      getManifest: () => ({ version: "0.30.1", update_url: "preview" }),
      sendMessage: async (message) => {
        if (message.type === "getSettings") return current;
        if (message.type === "saveSettings") return Object.assign(current, message.patch);
        if (message.type === "getStats") return {
          stats: { classified: 24, httpRequests: 24, failures: 0, cacheHits: 8, promptTokens: 19e3, completionTokens: 0, totalLatencyMs: 9600, repeatHits: 3 },
          cacheSize: 24,
          prices: { input: 0.042, output: 0 }
        };
        if (message.type === "listFeedback") return {};
        if (message.type === "testConnection") return { ok: false, kind: "network", message: "Synthetic provider failure. Save settings and try again." };
        if (message.type === "listModels") return { ok: true, models: ["jev-1.14"] };
        return {};
      }
    },
    tabs: { query: async () => [], sendMessage: async () => ({}) },
    permissions: { request: async () => true }
  };
  const script = win.document.createElement("script");
  script.src = "/dist/popup.js";
  win.document.body.append(script);
}
if (frame.contentDocument?.readyState === "complete" && frame.contentDocument.location.pathname === "/public/popup.html") mountPopup();
else frame.addEventListener("load", mountPopup, { once: true });
var presenter = new Presenter(document, { isTrusted: () => true });
var cases = [
  ["Engineering note", "We replaced a polling loop with a queue. Here are the failure cases and the measurements that changed our approach.", { outcome: "highlight", source: "model", reason: "Specific evidence and practical reasoning.", confidence: 0.94, review: true, revealed: false }],
  ["Active highlight", "In active mode a standout post carries only the insight marker; no bar is added.", { outcome: "highlight", source: "model", reason: "Specific evidence and practical reasoning.", confidence: 0.94, review: false, revealed: false }],
  ["Promoted update", "Synthetic promoted post.", { outcome: "collapse", source: "promoted", reason: "Promoted post", review: true, revealed: false }],
  ["Industry reflection", "A synthetic post kept in the feed. The annotation stays secondary to the author\u2019s content.", { outcome: "keep", source: "model", reason: "No confident reason to collapse.", confidence: 0.82, review: true, revealed: false }],
  ["Would collapse", "Visible only because this is review mode; the verdict and its reason stay on the post.", { outcome: "collapse", source: "model", reason: "Restates a widely known point.", confidence: 0.91, review: true, revealed: false }],
  ["Revealed post", "A collapsed post the reader chose to see again.", { outcome: "collapse", source: "model", reason: "Generic engagement bait.", confidence: 0.93, review: false, revealed: true }],
  ["Marked not interested", "A post the reader removed themselves.", { outcome: "collapse", source: "user", reason: "You marked this not interesting.", confidence: 0.9, review: false, revealed: false }],
  ["Repeated template", "Synthetic repeat annotation.", { outcome: "collapse", source: "model", reason: "Generic engagement bait.", confidence: 0.96, review: false, revealed: false, repeat: { similarity: 0.94, judging: false } }]
];
for (const [title, text, initial] of cases) {
  const post = document.createElement("article");
  post.className = "post";
  const heading = document.createElement("h2");
  heading.textContent = title;
  const paragraph = document.createElement("p");
  paragraph.textContent = text;
  post.append(heading, paragraph);
  document.querySelector("#feed").append(post);
  let view = initial;
  const render = (patch) => {
    view = { ...view, ...patch };
    presenter.apply(post, view, actions);
  };
  const actions = {
    show: () => render({ revealed: true }),
    hide: () => render({ revealed: false }),
    keep: () => render({ source: "user", outcome: "keep", revealed: false }),
    lowQuality: () => render({ source: "user", outcome: "collapse", revealed: false }),
    undo: () => {
      view = initial;
      render({});
    },
    judgeSeparately: () => render({ repeat: { similarity: 0.94, judging: true } })
  };
  presenter.apply(post, view, actions);
}

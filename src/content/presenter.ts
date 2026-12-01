import type { Veto } from '../policy';
import type { CollapseCause, Decision, Signals } from '../shared/types';

export interface View {
  outcome: Decision;
  /** 'promoted' is the adapter's own recognition of an advert: no model call, no user mark. */
  source: 'model' | 'user' | 'promoted' | 'announcement';
  reason: string;
  /** What the model actually said, shown in review mode. */
  modelDecision?: Decision;
  confidence?: number;
  /** The model's per-signal scores, shown as the why-breakdown in tooltips. */
  signals?: Signals;
  /** Fear-appeal probability, when the provider answered the question. Shown in the why-breakdown. */
  fear?: number;
  /** Which rule collapsed the post, and the score that met its threshold. */
  cause?: CollapseCause;
  decidingScore?: number;
  /** Why a collapse verdict was overruled, shown next to the percentage on a kept post. */
  veto?: Veto;
  /** Review mode annotates but never hides model-decided posts. */
  review: boolean;
  /** User pressed "Show post" on a collapsed post, or (see visibleBecause) the post is kept visible for them. */
  revealed: boolean;
  /**
   * Why a collapse verdict is not hiding the post: the user revealed it ("Collapsed by Signal · Hide again"), or
   * expanded it to read and it was never hidden ("Signal would collapse this · Hide"). Defaults to 'revealed'.
   */
  visibleBecause?: 'revealed' | 'expanded';
  /**
   * The model verdict was copied from a similar post (docs/design-repeats.md). `judging`: the user asked for this
   * post's own verdict and it has not arrived yet.
   */
  repeat?: { similarity: number; judging: boolean };
}

export interface Actions {
  show(): void;
  hide(): void;
  keep(): void;
  lowQuality(): void;
  undo(): void;
  /** Ask the model about this post itself instead of using the verdict copied from a similar post. */
  judgeSeparately(): void;
}

const CSS = `
:host { all: initial; display: block; }
.bar {
  --fg: #52665c; --strong: #263d35; --surface: #ffffff; --border: #b9cbbf; --hover: #dce8e0;
  --neutral: #52665c; --focus: #256b56;
  font: 12.5px/1.45 -apple-system, BlinkMacSystemFont, "Segoe UI", system-ui, sans-serif; color: var(--fg);
  display: flex; flex-wrap: wrap; align-items: flex-start; gap: 4px 10px; padding: 3px 8px 5px; margin: 0 0 2px;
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
.bar.mark-only { padding: 0 8px 2px; }
.bar.quiet .why { font-size: 11.5px; color: var(--fg); margin-right: auto; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
/* Quiet through the row's label and spacing only; never through the pill, which stays the same weight, size and
   contrast as every other Signal button (finding G: text stays >= 4.5:1), and never through opacity. */
.bar.quiet button { transition: background-color .12s, border-color .12s; }
.bar.quiet button:hover, .bar.quiet button:focus-visible { border-color: var(--neutral); }
.bar.has-note { flex-wrap: wrap; row-gap: 0; }
.bar .note { flex: 1 0 100%; order: 10; font-size: 11.5px; color: var(--fg); padding-top: 8px; border-top: 1px solid var(--border); }
.bar .note::before { content: "≈"; font-weight: 700; margin-right: 6px; }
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

/**
 * Tooltip for a post Signal kept in review mode. The confidence is the model's confidence in ITS decision,
 * which can be collapse or highlight even though the post was kept (below a threshold, vetoed by the policy,
 * or highlighting turned off). Say only what is known; never imply the model was confident the post was fine.
 */
function keptSummary(view: View): string {
  const pct = view.confidence !== undefined ? `${Math.round(view.confidence * 100)}%` : '';
  const reason = view.reason ? `: ${view.reason}` : '';
  const copied = view.repeat ? ` · ${REPEAT_NOTE} (${similarPct(view.repeat.similarity)} similar)` : '';
  if (view.modelDecision === 'collapse') return `Kept, although the model rated it not worth your attention${pct ? ` (${pct})` : ''}${reason}${copied}`;
  if (view.modelDecision === 'highlight') return `Kept, although the model rated it a standout${pct ? ` (${pct})` : ''}${reason}${copied}`;
  return `Kept${pct ? ` (model ${pct} confident)` : ''}${reason}${copied}`;
}

const REPEAT_NOTE = 'Same template as a post judged earlier';

const pctOf = (n: number) => `${Math.round(n * 100)}%`;
/**
 * The model's own numbers behind a verdict. With a decision model (Jev) this is the whole rationale: no prose exists
 * beyond the sentence derived from these. Only the signals any decision consults are shown.
 */
const whyBreakdown = (s?: Signals, fear?: number): string => {
  const base = s
    ? ` · evidence ${pctOf(s.evidence)} · reasoning ${pctOf(s.reasoning)} · originality ${pctOf(s.originality)} · hype ${pctOf(s.sensationalism)} · bait ${pctOf(s.engagement_bait)}`
    : '';
  return fear === undefined ? base : `${base} · fear ${pctOf(fear)}`;
};
/** The word the bar prints for a cause: the code calls the quality rule `noise`. */
const causeWord = (c: CollapseCause): string => (c === 'noise' ? 'quality' : c);
const similarPct = (s: number) => `${Math.round(s * 100)}%`;

/** Is this view rendered as a hidden (collapsed) post? Shared with the controller's tab statistics. */
export const isCollapsedView = (view: View): boolean =>
  view.outcome === 'collapse' && !view.revealed && (view.source !== 'model' || !view.review);

/** Is this view rendered with the highlight edge? (Review mode only annotates.) */
export const isHighlightedView = (view: View): boolean => view.outcome === 'highlight' && !view.review;

export const ATTR_HIDDEN = 'data-signal-hidden';

/**
 * Shadow roots are closed so LinkedIn's page scripts cannot read Signal's verdicts or reach its buttons.
 * Signal keeps its own references here. (Content-script module scope is not reachable from the page.)
 */
const roots = new WeakMap<Element, ShadowRoot>();
export const shadowRootOf = (host: Element): ShadowRoot | undefined => roots.get(host);

export interface PresenterOptions {
  /** Accept only clicks from real user input, so page scripts cannot press Signal's buttons. Injectable for jsdom tests. */
  isTrusted?: (e: Event) => boolean;
}
export const ATTR_STATE = 'data-signal';

export class Presenter {
  private hosts = new Map<HTMLElement, { host: HTMLElement; root: ShadowRoot }>();
  private sheet: CSSStyleSheet | null = null;

  private isTrusted: (e: Event) => boolean;

  constructor(
    private doc: Document,
    opts: PresenterOptions = {},
  ) {
    this.isTrusted = opts.isTrusted ?? ((e) => e.isTrusted);
  }

  /** Render a view, or remove every trace of Signal when view is null. */
  apply(post: HTMLElement, view: View | null, actions: Actions): void {
    // Capture before moving the shadow host: reparenting it also clears browser focus.
    const focused = this.hosts.get(post)?.root.activeElement as HTMLElement | null | undefined;
    if (!view) return this.clear(post);

    const collapsed = isCollapsedView(view);
    const highlighted = isHighlightedView(view);

    if (collapsed) post.setAttribute(ATTR_HIDDEN, '');
    else post.removeAttribute(ATTR_HIDDEN);

    if (highlighted) {
      post.setAttribute(ATTR_STATE, 'highlight');
      post.title = `Signal: ${view.reason}`;
    } else {
      post.removeAttribute(ATTR_STATE);
      if (post.title.startsWith('Signal: ')) post.removeAttribute('title');
    }

    // Active mode keeps or highlights a post, but still offers the one opposing action without a status row.
    const needsBar = collapsed || view.revealed || view.source === 'user' || view.review || view.outcome !== 'collapse';
    if (!needsBar) return this.removeHost(post);

    // Inside the post whenever the post itself is still visible, so the bar reads as part of that post rather
    // than as a caption on the one above. A collapsed post is hidden by CSS, so its bar has to stay outside.
    const { root } = this.ensureHost(post, !collapsed);
    root.querySelector('.bar')?.remove();
    const bar = this.buildBar(view, collapsed, actions);
    root.appendChild(bar);
    if (focused) {
      const action = focused.dataset.action;
      const successor = action === 'show' ? 'hide' : action === 'hide' ? 'show'
        : action === 'keep' || action === 'lowQuality' ? 'undo' : action;
      const buttons = Array.from(bar.querySelectorAll<HTMLButtonElement>('button'));
      (buttons.find((b) => b.dataset.action === successor) ?? buttons[0])?.focus();
      root.querySelector('[role=status]')!.textContent = view.repeat?.judging
        ? 'Judging post separately.'
        : view.source === 'user' ? (view.outcome === 'collapse' ? 'Marked not interested.' : 'Marked interested.')
        : view.revealed ? 'Post revealed.' : bar.querySelector('.label, .why')?.textContent ?? 'Post updated.';
    }
  }

  clear(post: HTMLElement): void {
    post.removeAttribute(ATTR_HIDDEN);
    post.removeAttribute(ATTR_STATE);
    if (post.title.startsWith('Signal: ')) post.removeAttribute('title');
    this.removeHost(post);
  }

  /** Drop bars whose post LinkedIn removed from the DOM (virtualized feed). */
  prune(): void {
    for (const [post, { host }] of this.hosts) {
      if (!post.isConnected) {
        host.remove();
        this.hosts.delete(post);
      }
    }
  }

  private removeHost(post: HTMLElement): void {
    const entry = this.hosts.get(post);
    const hadFocus = !!entry?.root.activeElement;
    entry?.host.remove();
    this.hosts.delete(post);
    if (hadFocus) {
      const tabindex = post.getAttribute('tabindex');
      post.setAttribute('tabindex', '-1');
      post.focus();
      if (tabindex === null) post.removeAttribute('tabindex');
      else post.setAttribute('tabindex', tabindex);
    }
  }

  private ensureHost(post: HTMLElement, inside: boolean): { host: HTMLElement; root: ShadowRoot } {
    const existing = this.hosts.get(post);
    if (existing && existing.host.isConnected) {
      // A collapse/expand can flip where the bar belongs: keep the same host, move it.
      if (inside && existing.host.parentElement !== post) post.prepend(existing.host);
      else if (!inside && existing.host.nextElementSibling !== post) post.before(existing.host);
      return existing;
    }
    const host = this.doc.createElement('div');
    host.setAttribute('data-signal-bar', '');
    const root = host.attachShadow({ mode: 'closed' });
    roots.set(host, root);
    this.attachStyles(root);
    const status = this.doc.createElement('span');
    status.className = 'status';
    status.setAttribute('role', 'status');
    status.setAttribute('aria-atomic', 'true');
    root.appendChild(status);
    if (inside) post.prepend(host);
    else post.insertAdjacentElement('beforebegin', host);
    const entry = { host, root };
    this.hosts.set(post, entry);
    return entry;
  }

  private attachStyles(root: ShadowRoot): void {
    try {
      if (!this.sheet) {
        this.sheet = new CSSStyleSheet();
        this.sheet.replaceSync(CSS);
      }
      root.adoptedStyleSheets = [this.sheet];
    } catch {
      // Environments without constructable stylesheets.
      const style = this.doc.createElement('style');
      style.textContent = CSS;
      root.appendChild(style);
    }
  }

  private buildBar(view: View, collapsed: boolean, a: Actions): HTMLElement {
    const el = (tag: string, cls?: string, text?: string) => {
      const n = this.doc.createElement(tag);
      if (cls) n.className = cls;
      if (text !== undefined) n.textContent = text; // textContent only: reasons are model output derived from untrusted posts
      return n;
    };
    const btn = (label: string, action: keyof Actions) => {
      const b = el('button', undefined, label);
      b.setAttribute('type', 'button');
      b.dataset.action = action;
      b.addEventListener('click', (e) => {
        e.preventDefault();
        e.stopPropagation();
        if (!this.isTrusted(e)) return; // synthetic click from a page script
        a[action]();
      });
      return b;
    };

    const bar = el('div', 'bar');
    // Actions keep their own group so a narrow feed moves them together instead of orphaning one button per row.
    const actions = el('div', 'actions');
    // The reason is clamped to two lines; the full text stays available on hover (attribute text, never HTML).
    const reason = (t: string) => {
      const r = el('span', 'reason', t);
      r.title = t + whyBreakdown(view.signals, view.fear);
      bar.appendChild(r);
    };
    /**
     * A model verdict copied from a similar post: a second row (outside the 2-line-clamped reason) saying so, with
     * "Judge separately" (or "Judging…" while that is under way). Never on a post you marked: your mark decides.
     */
    const repeat = view.source === 'model' ? view.repeat : undefined;
    const note = () => {
      if (!repeat) return;
      const pct = similarPct(repeat.similarity);
      const n = el('span', 'note', `${REPEAT_NOTE} · `);
      n.title = `Verdict copied from a post that is ${pct} similar. No model call was made for this post.`;
      if (repeat.judging) {
        n.appendChild(el('span', 'busy', 'Judging…'));
      } else {
        const b = btn('Judge separately', 'judgeSeparately');
        b.className = 'link';
        b.setAttribute('aria-label', `Judge separately. Verdict copied from a post that is ${pct} similar.`);
        n.appendChild(b);
      }
      bar.classList.add('has-note');
      bar.appendChild(n);
    };

    if (collapsed) {
      bar.classList.add('collapsed');
      const promoted = view.source === 'promoted';
      const announcement = view.source === 'announcement';
      if (promoted) bar.classList.add('promoted');
      else if (announcement) bar.classList.add('announcement');
      else if (view.source === 'user') bar.classList.add('user');
      const reasonText = promoted
        ? 'Promoted by an advertiser.'
        : announcement
          ? view.reason
        : view.source === 'user'
          ? 'You marked this not interesting.'
          : view.reason || 'Low-quality post.';
      // The quality rule is the baseline and reads as before; the new axes name themselves so a reasoned post
      // hidden by fear is never mistaken for ordinary noise.
      const named = view.cause === 'fear' || view.cause === 'hype';
      bar.appendChild(el('span', 'label', `${promoted ? 'Promoted' : announcement ? 'Career announcement' : 'Collapsed'}${named ? ` · ${causeWord(view.cause!)}` : ''}`));
      // "Promoted" already says it: repeating "Promoted by an advertiser" made the quietest row the most verbose.
      if (!promoted) reason(reasonText);
      bar.title = reasonText;
      actions.appendChild(btn('Show post', 'show'));
      // One button, always the opposite of the verdict: you can only disagree with Signal.
      if (view.source === 'model') actions.appendChild(btn('Interested', 'keep'));
      else if (view.source === 'user') actions.appendChild(btn('Undo', 'undo'));
      bar.appendChild(actions);
      note();
      return bar;
    }

    if (view.source === 'user') {
      bar.classList.add('user');
      bar.appendChild(el('span', 'label', view.outcome === 'collapse' ? 'Marked not interested' : 'Marked interested'));
      if (view.outcome === 'collapse') actions.appendChild(btn('Hide again', 'hide'));
      actions.appendChild(btn('Undo', 'undo'));
      bar.appendChild(actions);
      return bar;
    }

    if (view.revealed) {
      bar.classList.add('revealed');
      if (view.source === 'announcement') bar.classList.add('announcement');
      const expanded = view.visibleBecause === 'expanded';
      bar.appendChild(el('span', 'label', view.source === 'announcement' ? 'Career announcement' : expanded ? 'Signal would collapse this' : 'Collapsed by Signal'));
      reason(view.reason);
      actions.appendChild(btn(expanded ? 'Hide' : 'Hide again', 'hide'));
      if (view.source !== 'announcement') actions.appendChild(btn('Interested', 'keep'));
      bar.appendChild(actions);
      note();
      return bar;
    }

    // Active mode, kept or highlighted: one small opposing action, no status row competing with the feed.
    if (!view.review && view.source === 'model') {
      bar.classList.add('quiet', 'mark-only');
      const summary = `${view.outcome === 'highlight' ? 'Signal highlighted this post' : 'Signal kept this post'}: ${view.reason}`;
      const not = btn('Not interested', 'lowQuality');
      not.title = summary;
      not.setAttribute('aria-label', `Mark not interested. ${summary}`);
      actions.appendChild(not);
      bar.appendChild(actions);
      return bar;
    }

    // Review mode, model kept the post: no annotation text, just the verdict on screen and a quiet way to mark it
    // as something you did not want. The full reason stays on hover and in the accessible name.
    if (view.outcome === 'keep') {
      bar.classList.add('quiet');
      note(); // on the left of the quiet row
      const summary = keptSummary(view) + whyBreakdown(view.signals, view.fear);
      const pct = view.confidence !== undefined ? ` ${Math.round(view.confidence * 100)}%` : '';
      const VETO_TEXT: Record<Veto, string> = {
        confidence: '',
        substance: ' · evidence/reasoning too strong',
        'no-noise': ' · no noise signal',
      };
      const veto = view.veto ? VETO_TEXT[view.veto] : '';
      const why = el('span', 'why', view.modelDecision && view.modelDecision !== 'keep' ? `kept · model said ${view.modelDecision}${pct}${veto}` : `kept${pct}`);
      why.title = summary;
      bar.appendChild(why);
      const not = btn('Not interested', 'lowQuality');
      not.title = summary; // attribute text, never parsed as HTML
      not.setAttribute('aria-label', `Mark not interested. ${summary}`);
      actions.appendChild(not);
      bar.appendChild(actions);
      return bar;
    }

    // Review-mode annotation for a verdict Signal would act on.
    bar.classList.add('review', view.outcome);
    const pct = view.confidence !== undefined ? ` ${Math.round(view.confidence * 100)}%` : '';
    const verdict = view.outcome === 'collapse' ? 'would collapse' : view.outcome;
    // For a fear or hype collapse, show the score that met that rule's threshold, not the model's confidence in its
    // own verdict: a fear collapse at 0.84 confidence in "noise" would otherwise read "would collapse 16%". The
    // quality rule keeps the existing form, where confidence is the deciding score.
    const named = view.outcome === 'collapse' && (view.cause === 'fear' || view.cause === 'hype') && view.decidingScore !== undefined;
    const decided = named ? ` · ${causeWord(view.cause!)} ${pctOf(view.decidingScore!)}` : pct;
    bar.appendChild(el('span', 'label', `Signal: ${verdict}${decided}`));
    reason(view.reason);
    // The opposite of the verdict again: confirm a highlight is noise, or rescue a collapse.
    if (view.outcome === 'highlight') actions.appendChild(btn('Not interested', 'lowQuality'));
    else actions.appendChild(btn('Interested', 'keep'));
    bar.appendChild(actions);
    note();
    return bar;
  }
}

import { readFileSync } from 'node:fs';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { Presenter, shadowRootOf, type Actions, type View } from '../src/content/presenter';

let post: HTMLElement;
let presenter: Presenter;
const actions = (): Actions & Record<string, ReturnType<typeof vi.fn>> =>
  ({ show: vi.fn(), hide: vi.fn(), keep: vi.fn(), lowQuality: vi.fn(), undo: vi.fn() }) as any;
const root = () => {
  const host = document.querySelector<HTMLElement>('[data-signal-bar]');
  return host ? shadowRootOf(host) ?? null : null;
};
const bar = () => root()!.querySelector<HTMLElement>('.bar')!;
const buttons = () => Array.from(bar().querySelectorAll('button')).map((b) => b.textContent);

const tailsig = ' · evidence 50% · reasoning 50% · originality 50% · hype 10% · bait 10%';
const signals = { originality: 0.5, evidence: 0.5, reasoning: 0.5, usefulness: 0.5, sensationalism: 0.1, engagement_bait: 0.1 };
const view = (over: Partial<View>): View => ({ outcome: 'keep', source: 'model', reason: 'Ordinary post', confidence: 0.72, signals, review: true, revealed: false, ...over });

beforeEach(() => {
  document.body.innerHTML = '<div id="feed"><article id="p">post</article></div>';
  post = document.getElementById('p')!;
  // jsdom can only synthesize untrusted clicks; the production default (isTrusted) is covered in tests/security.test.ts.
  presenter = new Presenter(document, { isTrusted: () => true });
});

describe('keyboard continuity', () => {
  const focusAction = (action: string) => root()!.querySelector<HTMLButtonElement>(`[data-action="${action}"]`)!.focus();
  const focusedAction = () => (root()!.activeElement as HTMLElement | null)?.dataset.action;

  it('keeps focus through reveal/hide, including host relocation, and reuses its live region', () => {
    presenter.apply(post, view({ outcome: 'collapse', review: false }), actions());
    const status = root()!.querySelector('[role=status]')!;
    expect(status.textContent).toBe('');
    focusAction('show');
    presenter.apply(post, view({ outcome: 'collapse', review: false, revealed: true }), actions());
    expect(focusedAction()).toBe('hide');
    expect(root()!.querySelector('[role=status]')).toBe(status);
    expect(status.textContent).toBe('Post revealed.');
    presenter.apply(post, view({ outcome: 'collapse', review: false }), actions());
    expect(focusedAction()).toBe('show');
    expect(status.textContent).toBe('Collapsed');
  });

  it('moves from a correction to Undo, then back to the available model action', () => {
    presenter.apply(post, view({}), actions());
    focusAction('lowQuality');
    presenter.apply(post, view({ source: 'user', outcome: 'collapse', review: false }), actions());
    expect(focusedAction()).toBe('undo');
    expect(root()!.querySelector('[role=status]')!.textContent).toBe('Marked not interested.');
    focusAction('undo');
    presenter.apply(post, view({}), actions());
    expect(focusedAction()).toBe('lowQuality');
  });

  it('returns focus to the post if its bar disappears, preserving its tabindex', () => {
    post.setAttribute('tabindex', '0');
    presenter.apply(post, view({ source: 'user' }), actions());
    focusAction('undo');
    presenter.apply(post, null, actions());
    expect(document.activeElement).toBe(post);
    expect(post.getAttribute('tabindex')).toBe('0');
  });

  it('does not steal focus or announce background classification updates', () => {
    presenter.apply(post, view({}), actions());
    post.tabIndex = 0;
    post.focus();
    presenter.apply(post, view({ outcome: 'collapse' }), actions());
    expect(document.activeElement).toBe(post);
    expect(root()!.querySelector('[role=status]')!.textContent).toBe('');
  });
});

describe('where the bar lives: with its post, not between two posts', () => {
  it('puts a visible post’s bar inside that post, and a collapsed post’s bar outside it', () => {
    presenter.apply(post, view({}), actions());
    expect(post.firstElementChild?.hasAttribute('data-signal-bar')).toBe(true);

    presenter.apply(post, view({ outcome: 'collapse', review: false }), actions());
    expect(post.querySelector(':scope > [data-signal-bar]')).toBeNull();
    expect(post.previousElementSibling?.hasAttribute('data-signal-bar')).toBe(true);
  });

  it('moves the same bar back inside when a collapsed post is shown again', () => {
    presenter.apply(post, view({ outcome: 'collapse', review: false }), actions());
    const host = post.previousElementSibling!;
    presenter.apply(post, view({ outcome: 'collapse', review: false, revealed: true }), actions());
    expect(post.firstElementChild).toBe(host);
    expect(document.querySelectorAll('[data-signal-bar]')).toHaveLength(1);
  });
});

describe('review mode: a post the model kept gets only a quiet "Low quality" button', () => {
  it('shows the verdict and percentage, and no reason text', () => {
    presenter.apply(post, view({}), actions());
    expect(bar().classList.contains('quiet')).toBe(true);
    expect(buttons()).toEqual(['Not interested']);
    expect(bar().querySelector('.label, .reason')).toBeNull();
    expect(bar().querySelector('.why')!.textContent).toBe('kept 72%');
    expect(bar().textContent).toBe('kept 72%Not interested');
  });

  it('says when the model rated it low quality but the policy kept it up, and which gate stopped it', () => {
    presenter.apply(post, view({ modelDecision: 'collapse', confidence: 0.62, reason: 'Generic' }), actions());
    expect(bar().querySelector('.why')!.textContent).toBe('kept · model said collapse 62%');
    presenter.apply(post, view({ modelDecision: 'collapse', confidence: 0.67, veto: 'substance' }), actions());
    expect(bar().querySelector('.why')!.textContent).toBe('kept · model said collapse 67% · evidence/reasoning too strong');
    presenter.apply(post, view({ modelDecision: 'collapse', confidence: 0.67, veto: 'no-noise' }), actions());
    expect(bar().querySelector('.why')!.textContent).toBe('kept · model said collapse 67% · no noise signal');
  });

  it('puts the verdict, confidence, reason and signal breakdown in the tooltip and accessible name', () => {
    presenter.apply(post, view({}), actions());
    const b = bar().querySelector('button')!;
    const tip = 'Kept (model 72% confident): Ordinary post · evidence 50% · reasoning 50% · originality 50% · hype 10% · bait 10%';
    expect(b.title).toBe(tip);
    expect(b.getAttribute('aria-label')).toBe(`Mark not interested. ${tip}`);
    expect(bar().querySelector('.why')!.getAttribute('title')).toBe(tip);
  });

  it('copes with a missing confidence or reason', () => {
    const tail = ' · evidence 50% · reasoning 50% · originality 50% · hype 10% · bait 10%';
    presenter.apply(post, view({ confidence: undefined }), actions());
    expect(bar().querySelector('button')!.title).toBe(`Kept: Ordinary post${tail}`);
    presenter.apply(post, view({ reason: '' }), actions());
    expect(bar().querySelector('button')!.title).toBe(`Kept (model 72% confident)${tail}`);
    presenter.apply(post, view({ signals: undefined, reason: '' }), actions());
    expect(bar().querySelector('button')!.title).toBe('Kept (model 72% confident)'); // no signals, no breakdown
  });

  // F1: the percentage is the model's confidence in ITS decision, which may not be "keep".
  it('says so when the model leaned low quality but Signal kept the post', () => {
    presenter.apply(post, view({ modelDecision: 'collapse', confidence: 0.8, reason: 'Generic thought leadership' }), actions());
    const b = bar().querySelector('button')!;
    expect(b.title).toBe('Kept, although the model rated it not worth your attention (80%): Generic thought leadership' + tailsig);
    expect(b.getAttribute('aria-label')).toBe('Mark not interested. Kept, although the model rated it not worth your attention (80%): Generic thought leadership' + tailsig);
  });

  it('says so when the model rated it a standout but Signal did not highlight it', () => {
    presenter.apply(post, view({ modelDecision: 'highlight', confidence: 0.9, reason: 'Benchmarks with method' }), actions());
    expect(bar().querySelector('button')!.title).toBe('Kept, although the model rated it a standout (90%): Benchmarks with method' + tailsig);
  });

  it('an explicit "keep" from the model reads like the default, and a missing confidence drops the percentage', () => {
    presenter.apply(post, view({ modelDecision: 'keep', confidence: 0.9 }), actions());
    expect(bar().querySelector('button')!.title).toBe('Kept (model 90% confident): Ordinary post' + tailsig);
    presenter.apply(post, view({ modelDecision: 'collapse', confidence: undefined, reason: 'Bait' }), actions());
    expect(bar().querySelector('button')!.title).toBe('Kept, although the model rated it not worth your attention: Bait' + tailsig);
  });

  it('clicking it marks the post low quality, without letting the click reach LinkedIn', () => {
    const a = actions();
    const outside = vi.fn();
    document.getElementById('feed')!.addEventListener('click', outside);
    presenter.apply(post, view({}), a);
    Array.from(bar().querySelectorAll('button')).find((b) => b.textContent === 'Not interested')!.click();
    expect(a.lowQuality).toHaveBeenCalledTimes(1);
    expect(outside).not.toHaveBeenCalled();
  });

  it('never renders a model reason as HTML, even in the tooltip', () => {
    const evil = '<img src=x onerror="window.__pwned=1">';
    presenter.apply(post, view({ reason: evil }), actions());
    expect(root()!.querySelector('img')).toBeNull();
    expect(bar().querySelector('button')!.title).toBe(`Kept (model 72% confident): ${evil}` + tailsig);
    expect((window as any).__pwned).toBeUndefined();
  });

  it('does not hide or mark the post', () => {
    presenter.apply(post, view({}), actions());
    expect(post.hasAttribute('data-signal-hidden')).toBe(false);
    expect(post.hasAttribute('data-signal')).toBe(false);
  });
});

describe('other bars are unchanged', () => {
  it('review "would collapse" and "highlight" keep their full annotation', () => {
    presenter.apply(post, view({ outcome: 'collapse', reason: 'Engagement bait', confidence: 0.93 }), actions());
    expect(bar().classList.contains('quiet')).toBe(false);
    expect(bar().querySelector('.label')!.textContent).toBe('Signal: would collapse 93%');
    expect(bar().querySelector('.reason')!.textContent).toBe('Engagement bait');
    expect(buttons()).toEqual(['Interested']);

    presenter.apply(post, view({ outcome: 'highlight', reason: 'Benchmarks', confidence: 0.88 }), actions());
    expect(bar().querySelector('.label')!.textContent).toBe('Signal: highlight 88%');
    expect(buttons()).toEqual(['Not interested']);
  });

  it('a post you marked yourself keeps its full bar in review mode', () => {
    presenter.apply(post, view({ source: 'user', reason: 'You marked this worth keeping.' }), actions());
    expect(bar().classList.contains('quiet')).toBe(false);
    expect(bar().querySelector('.label')!.textContent).toBe('Marked interested');
    expect(buttons()).toEqual(['Undo']);
  });

  it('active mode: a collapsed post shows the collapsed bar; a kept post gets only Not interested', () => {
    presenter.apply(post, view({ outcome: 'collapse', review: false, reason: 'Bait' }), actions());
    expect(post.hasAttribute('data-signal-hidden')).toBe(true);
    expect(bar().querySelector('.label')!.textContent).toBe('Collapsed');
    expect(buttons()).toEqual(['Show post', 'Interested']);

    presenter.apply(post, view({ review: false }), actions());
    expect(post.hasAttribute('data-signal-hidden')).toBe(false);
    expect(bar().classList.contains('mark-only')).toBe(true);
    expect(bar().querySelector('.label, .why')).toBeNull();
    expect(buttons()).toEqual(['Not interested']);
  });

  it('keeps a hidden post to one plain line: no band, uppercase state or state-coloured rule', () => {
    const src = readFileSync('src/content/presenter.ts', 'utf8');
    const css = src.slice(src.indexOf('const CSS = `'), src.indexOf('`;', src.indexOf('const CSS = `')));
    expect(css).not.toContain('text-transform: uppercase');
    expect(css).not.toContain('background: var(--band)');
    expect(css).not.toContain('border-top: 2px solid');
    expect(css).toMatch(/\.bar\.collapsed \.reason \{[^}]*-webkit-line-clamp: 1/);
  });

  it('groups its actions, so a narrow feed wraps the buttons together instead of one per row', () => {
    presenter.apply(post, view({ outcome: 'collapse', review: false, reason: 'Bait' }), actions());
    const group = bar().querySelector('.actions')!;
    expect(Array.from(group.querySelectorAll('button')).map((b) => b.textContent)).toEqual(['Show post', 'Interested']);
    expect(bar().querySelectorAll(':scope > button')).toHaveLength(0);
  });

  it('keeps the whole reason reachable when the two-line clamp cuts it off', () => {
    const long = 'Restates a widely known fact, then asks readers to agree in the comments. '.repeat(3).trim();
    presenter.apply(post, view({ outcome: 'collapse', review: false, reason: long }), actions());
    expect(bar().querySelector('.reason')!.getAttribute('title')).toBe(long + tailsig);
    expect(bar().getAttribute('title')).toBe(long);
  });
});

describe('a post kept visible because you expanded it', () => {
  it('says Signal would collapse it and offers Hide (it was never hidden, so not "Hide again")', () => {
    const a = actions();
    presenter.apply(post, view({ outcome: 'collapse', review: false, revealed: true, visibleBecause: 'expanded', reason: 'Turns into bait' }), a);
    expect(post.hasAttribute('data-signal-hidden')).toBe(false);
    expect(bar().querySelector('.label')!.textContent).toBe('Signal would collapse this');
    expect(bar().querySelector('.reason')!.textContent).toBe('Turns into bait');
    expect(buttons()).toEqual(['Hide', 'Interested']);
    bar().querySelectorAll('button')[0]!.click();
    expect(a.hide).toHaveBeenCalledTimes(1);
  });

  it('a revealed post keeps today\'s wording', () => {
    for (const visibleBecause of ['revealed', undefined] as const) {
      presenter.apply(post, view({ outcome: 'collapse', review: false, revealed: true, ...(visibleBecause ? { visibleBecause } : {}), reason: 'Bait' }), actions());
      expect(bar().querySelector('.label')!.textContent).toBe('Collapsed by Signal');
      expect(buttons()).toEqual(['Hide again', 'Interested']);
    }
  });
});

describe('content.css', () => {
  const css = readFileSync('public/content.css', 'utf8');
  it('still hides collapsed posts and marks highlighted ones via the same attributes', () => {
    expect(css).toMatch(/\[data-signal-hidden\]\s*\{[^}]*display:\s*none\s*!important/);
    expect(css).toMatch(/\[data-signal="highlight"\]\s*\{[^}]*box-shadow/);
  });
});

describe('a verdict copied from a similar post (T8)', () => {
  const NOTE = 'Same template as a post judged earlier';
  const repeat = (similarity = 0.92, judging = false) => ({ repeat: { similarity, judging } });
  const acts = () => ({ ...actions(), judgeSeparately: vi.fn() }) as any as Actions & Record<string, ReturnType<typeof vi.fn>>;
  const note = () => bar().querySelector<HTMLElement>('.note');
  const judgeButton = () => Array.from(bar().querySelectorAll('button')).find((b) => b.textContent === 'Judge separately');

  /** The five bars that show a model verdict (mockup states 1, 2, 5, 6 and 7). */
  const MODEL_BARS: [string, Partial<View>, string[]][] = [
    ['Active, collapsed', { outcome: 'collapse', review: false, reason: 'Bait' }, ['Show post', 'Interested', 'Judge separately']],
    ['Active, revealed', { outcome: 'collapse', review: false, revealed: true, reason: 'Bait' }, ['Hide again', 'Interested', 'Judge separately']],
    ['Active, expanded to read', { outcome: 'collapse', review: false, revealed: true, visibleBecause: 'expanded', reason: 'Bait' }, ['Hide', 'Interested', 'Judge separately']],
    ['Review, would collapse', { outcome: 'collapse', review: true, reason: 'Bait', confidence: 0.93 }, ['Interested', 'Judge separately']],
    ['Review, kept (quiet row)', { outcome: 'keep', review: true }, ['Judge separately', 'Not interested']],
  ];

  for (const [name, v, expectedButtons] of MODEL_BARS) {
    it(`${name}: adds the note row with "Judge separately", keeping the bar's own buttons`, () => {
      presenter.apply(post, view({ ...v, ...repeat() }), acts());
      expect(bar().classList.contains('has-note')).toBe(true);
      expect(note()!.textContent).toBe(`${NOTE} · Judge separately`);
      expect(buttons()).toEqual(expectedButtons);
    });

    it(`${name}: no note when the verdict is the post's own`, () => {
      presenter.apply(post, view(v), acts());
      expect(note()).toBeNull();
      expect(bar().classList.contains('has-note')).toBe(false);
      expect(buttons()).not.toContain('Judge separately');
    });
  }

  it('the note sits outside the 2-line-clamped reason, so it is never cut off', () => {
    presenter.apply(post, view({ outcome: 'collapse', review: false, reason: 'Bait', ...repeat() }), acts());
    expect(bar().querySelector('.reason .note')).toBeNull();
    expect(note()!.parentElement).toBe(bar());
  });

  it('gives the similarity on hover and to screen readers', () => {
    presenter.apply(post, view({ outcome: 'collapse', review: false, reason: 'Bait', ...repeat(0.876) }), acts());
    expect(note()!.title).toBe('Verdict copied from a post that is 88% similar. No model call was made for this post.');
    expect(judgeButton()!.getAttribute('aria-label')).toBe('Judge separately. Verdict copied from a post that is 88% similar.');
    expect(judgeButton()!.getAttribute('type')).toBe('button');
    expect(judgeButton()!.classList.contains('link')).toBe(true);
  });

  it('the quiet row\'s tooltip mentions the copy', () => {
    presenter.apply(post, view({ outcome: 'keep', review: true, ...repeat(0.88) }), acts());
    const low = Array.from(bar().querySelectorAll('button')).find((b) => b.textContent === 'Not interested')!;
    expect(low.title).toBe('Kept (model 72% confident): Ordinary post · Same template as a post judged earlier (88% similar)' + tailsig);
    expect(low.getAttribute('aria-label')).toBe('Mark not interested. Kept (model 72% confident): Ordinary post · Same template as a post judged earlier (88% similar)' + tailsig);
  });

  it('while judging: "Judging…" instead of the button', () => {
    presenter.apply(post, view({ outcome: 'collapse', review: false, reason: 'Bait', ...repeat(0.92, true) }), acts());
    expect(note()!.textContent).toBe(`${NOTE} · Judging…`);
    expect(judgeButton()).toBeUndefined();
    expect(buttons()).toEqual(['Show post', 'Interested']);
  });

  it('a post you marked shows no note: your mark decides, whatever the verdict behind it', () => {
    presenter.apply(post, view({ source: 'user', outcome: 'collapse', reason: 'You marked this low quality.', review: false, ...repeat() }), acts());
    expect(note()).toBeNull();
    expect(buttons()).toEqual(['Show post', 'Undo']);
    presenter.apply(post, view({ source: 'user', outcome: 'keep', reason: 'You marked this worth keeping.', ...repeat() }), acts());
    expect(note()).toBeNull();
  });

  it('clicking "Judge separately" calls the action once, and the click does not reach LinkedIn', () => {
    const a = acts();
    const outside = vi.fn();
    document.getElementById('feed')!.addEventListener('click', outside);
    presenter.apply(post, view({ outcome: 'collapse', review: false, reason: 'Bait', ...repeat() }), a);
    judgeButton()!.click();
    expect(a.judgeSeparately).toHaveBeenCalledTimes(1);
    expect(a.show).not.toHaveBeenCalled();
    expect(outside).not.toHaveBeenCalled();
  });

  it('ignores untrusted (page-script) clicks on "Judge separately"', () => {
    const strict = new Presenter(document); // production default: isTrusted
    const a = acts();
    strict.apply(post, view({ outcome: 'collapse', review: false, reason: 'Bait', ...repeat() }), a);
    judgeButton()!.click(); // jsdom clicks are untrusted
    expect(a.judgeSeparately).not.toHaveBeenCalled();
  });

  it('builds the note with text only', () => {
    presenter.apply(post, view({ outcome: 'collapse', review: false, reason: '<img src=x onerror="window.__pwned2=1">', ...repeat() }), acts());
    expect(root()!.querySelector('img')).toBeNull();
    expect((window as any).__pwned2).toBeUndefined();
  });

  it('ships the approved note styles in the bar stylesheet', () => {
    const src = readFileSync('src/content/presenter.ts', 'utf8');
    expect(src).toContain('.bar.has-note { flex-wrap: wrap;');
    expect(src).toMatch(/\.reason \{[^}]*flex: 1 1 160px/);
    expect(src).toMatch(/\.bar \.note \{[^}]*flex: 1 0 100%/);
  });
});

describe('fear and hype name themselves', () => {
  it('a fear collapse shows the fear score, not the model confidence in "noise"', () => {
    presenter.apply(post, view({ outcome: 'collapse', reason: 'Bad news or a warning framed to alarm.', confidence: 0.2, fear: 0.84, cause: 'fear', decidingScore: 0.84 }), actions());
    expect(bar().querySelector('.label')!.textContent).toBe('Signal: would collapse · fear 84%');
    expect(bar().querySelector('.reason')!.getAttribute('title')).toContain('fear 84%');
  });

  it('the collapsed bar names the axis, while the quality rule keeps its old label', () => {
    presenter.apply(post, view({ outcome: 'collapse', review: false, cause: 'fear' }), actions());
    expect(bar().querySelector('.label')!.textContent).toBe('Collapsed · fear');
    presenter.apply(post, view({ outcome: 'collapse', review: false, cause: 'noise' }), actions());
    expect(bar().querySelector('.label')!.textContent).toBe('Collapsed');
  });
});

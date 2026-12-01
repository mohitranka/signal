// @vitest-environment node
/**
 * Finding G (docs/design-finding-g-contrast.md): every text colour pair in the popup and the in-feed bars meets WCAG AA
 * (4.5:1 for normal-size text; all of Signal's text is normal size), in light and dark. Computed from the stylesheets
 * themselves (tests/css.ts), so a later token or rule change that drops a pair below 4.5:1 fails here. The real-browser
 * check, including hover and focus states as rendered, is docs/mockups/finding-g/contrast-check.py.
 */
import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { cascade, contrast, parseColor, parseCss, resolve, textContrast, tokens, type Scheme } from './css';

const POPUP = readFileSync('public/popup.css', 'utf8');
const presenterSrc = readFileSync('src/content/presenter.ts', 'utf8');
const BAR = presenterSrc.slice(presenterSrc.indexOf('const CSS = `') + 13, presenterSrc.indexOf('`;', presenterSrc.indexOf('const CSS = `')));
const SCHEMES: Scheme[] = ['light', 'dark'];
const AA = 4.5;

describe('contrast helper (guards the tests below)', () => {
  it('computes known WCAG ratios', () => {
    expect(contrast(parseColor('#000'), parseColor('#ffffff'))).toBeCloseTo(21, 5);
    expect(contrast(parseColor('#767676'), parseColor('#fff'))).toBeCloseTo(4.54, 2);
  });

  it('resolves tokens per scheme, with fallbacks, and composites opacity and own backgrounds', () => {
    const css = `:root { --a: #000000; --b: var(--a); } @media (prefers-color-scheme: dark) { :root { --a: #ffffff; } }
      body { background: #ffffff; color: var(--b); } .half { opacity: .5; } .boxed { background: var(--a); color: var(--missing, #808080); }`;
    const rules = parseCss(css);
    expect(resolve('var(--b)', tokens(rules, ':root', 'light'))).toBe('#000000');
    expect(resolve('var(--b)', tokens(rules, ':root', 'dark'))).toBe('#ffffff');
    expect(cascade(rules, ['body', '.half'], 'light')).toMatchObject({ color: 'var(--b)', opacity: '.5' });
    expect(textContrast(css, ':root', 'light', ['body'], ['body'])).toBeCloseTo(21, 5);
    // black text at 50% over white paints grey 127.5: between #808080 (3.95:1) and #7f7f7f (4.00:1)
    expect(textContrast(css, ':root', 'light', ['.half'], ['body'], ['body'])).toBeCloseTo(3.98, 2);
    // own background (black) under the text, then the whole box at full opacity over white
    expect(textContrast(css, ':root', 'light', ['.boxed'], ['body'])).toBeCloseTo(contrast(parseColor('#808080'), parseColor('#000')), 5);
  });
});

/** [where, element cascade, what it sits on, colour inherited from] */
type Pair = [string, string[], string[] | string, string[]?];
const BODY = ['body'];
const CARD = ['.card'];
const TD = ['.corr tbody td'];
const CUR = '.corr tr.current > *';

const POPUP_PAIRS: Pair[] = [
  ['body text on the page', ['body'], ['body']],
  ['list and card text', ['.items li'], CARD, BODY],
  ['inputs', ['input[type=text]'], CARD],
  ['header title', ['.app-header'], ['.app-header']],
  ['header status line', ['.status'], ['.app-header']],
  ['header status line, warning', ['.status', '.status.warn'], ['.app-header']],
  ['header version', ['.version'], ['.app-header']],
  ['header reload button', ['.dev-reload'], ['.app-header']],
  ['header reload button, hovered', ['.dev-reload', '.dev-reload:hover'], ['.app-header']],
  ['input placeholder', ['input::placeholder'], ['input[type=text]']],
  ['field labels', ['.field-label'], CARD],
  ['help text', ['.help'], CARD],
  ['input labels', ['label.input'], CARD],
  ['setting help', ['.setting-help'], CARD],
  ['Advanced summary', ['.advanced > summary'], CARD],
  ['setting row', ['.toggle-row.setting'], CARD],
  ['section counts', ['.count'], CARD],
  ['section counts, summary hovered', ['.count'], ['details.card > summary:hover']],
  ['"Clear cache" link', ['.link'], CARD],
  ['"Clear cache" link, hovered', ['.link', '.link:hover'], CARD],
  ['session meta line', ['.meta'], CARD],
  ['"n failed"', ['.meta', '.bad'], CARD],
  ['empty-list text', ['.empty'], CARD],
  ['segmented, unselected', ['.segmented span'], ['.segmented']],
  ['segmented, unselected hovered', ['.segmented span', '.segmented input:hover:not(:checked) + span'], ['.segmented']],
  ['segmented, selected', ['.segmented span', '.segmented input:checked + span'], ['.segmented']],
  ['tile values', ['.tile b'], ['.tile'], BODY],
  ['tile labels', ['.tile span'], ['.tile']],
  ['button', ['.btn'], CARD],
  ['button, hovered', ['.btn', '.btn:hover'], CARD],
  ['primary button', ['.btn', '.btn.primary'], CARD],
  ['"Reset" button', ['.btn', '.btn.danger'], CARD],
  ['"Reset" button, hovered', ['.btn', '.btn:hover', '.btn.danger', '.btn.danger:hover'], CARD],
  ['status line (ok)', ['#llmStatus'], CARD],
  ['status line (error)', ['#llmStatus', '#llmStatus.err'], CARD],
  ['model chip', ['.chip'], CARD],
  ['model chip, warning', ['.chip', '.chip.warn'], CARD],
  ['"Keep" pill', ['.pill', '.pill.keep'], CARD],
  ['"Low" pill', ['.pill', '.pill.low'], CARD],
  ['"no classification" pill', ['.pill', '.pill.neutral'], CARD],
  ['corrections column heads', ['.corr th', '.corr thead th'], CARD],
  ['corrections sub-labels ("of 4 kept")', ['.corr .sub'], CARD],
  ['corrections row heads', ['.corr tbody th'], CARD, BODY],
  ['corrections row head, current sensitivity', ['.corr tbody th', CUR], CARD, BODY],
  ['corrections numbers', TD, CARD, BODY],
  ['corrections numbers, current sensitivity', [...TD, CUR], CARD, BODY],
  ['"too few" numbers', [...TD, '.corr td.weak'], CARD],
  ['"too few" numbers, current sensitivity', [...TD, CUR, '.corr td.weak'], CARD],
  ['wrongly-hidden numbers', [...TD, '.corr td.bad'], CARD],
  ['wrongly-hidden numbers, current sensitivity', [...TD, CUR, '.corr td.bad'], CARD],
  ['copied-verdicts line', ['.corr-copied'], CARD],
  ['copied-verdicts line, figures', ['.corr-copied b'], ['.corr-copied']],
  ['"too few" notice', ['.notice'], CARD],
  ['notes', ['.notes li'], CARD],
  ['"left out" summary', ['.leftout > summary'], CARD],
  ['session details summary (finding J)', ['.tile-details > summary'], CARD],
  ['session details lines (finding J)', ['.tile-details li'], CARD],
];

function failures(source: string, root: string, scheme: Scheme, pairs: Pair[]): string[] {
  return pairs.flatMap(([where, el, under, inherit]) => {
    const r = textContrast(source, root, scheme, el, under, inherit);
    return r < AA ? [`${where}: ${r.toFixed(2)}:1`] : [];
  });
}

describe('popup text contrast (finding G)', () => {
  for (const scheme of SCHEMES) {
    it(`every text pair is at least 4.5:1 (${scheme})`, () => {
      expect(failures(POPUP, ':root', scheme, POPUP_PAIRS)).toEqual([]);
    });
  }

  it('--faint is gone: no text or decoration uses it', () => {
    expect(POPUP).not.toMatch(/--faint/);
  });

  it('disclosure chevrons use --muted and meet 3:1 against the card (non-text contrast)', () => {
    const rules = parseCss(POPUP);
    const chevron = cascade(rules, ['details.card > summary::after'], 'light');
    expect(chevron['border-right']).toContain('var(--muted)');
    expect(chevron['border-bottom']).toContain('var(--muted)');
    for (const scheme of SCHEMES) {
      const vars = tokens(rules, ':root', scheme);
      expect(contrast(parseColor(resolve('var(--muted)', vars)), parseColor(resolve('var(--surface)', vars)))).toBeGreaterThanOrEqual(3);
    }
  });
});

// The bar's host sits in LinkedIn's feed, before the post: on the page background. Also checked on the card colour.
const FEED: Record<Scheme, string[]> = { light: ['#f4f2ee', '#ffffff'], dark: ['#000000', '#1b1f23'] };
const QUIET = ['button', '.bar.quiet button'];
const BAR_PAIRS: [string, string[], string[]?][] = [
  ['reason text', ['.reason'], ['.bar']],
  ['review label', ['.label'], ['.bar']],
  ['collapsed bar text', ['.bar', '.bar.collapsed'], undefined],
  ['bar button', ['button'], undefined],
  ['bar button, hovered', ['button', 'button:hover'], undefined],
  ['quiet "Low quality" button', QUIET, undefined],
  ['quiet "Low quality" button, hovered', ['button', 'button:hover', ...QUIET.slice(1), '.bar.quiet button:hover'], undefined],
  ['quiet "Low quality" button, keyboard focus', ['button', 'button:focus-visible', ...QUIET.slice(1), '.bar.quiet button:focus-visible'], undefined],
  ['note row', ['.bar .note'], undefined],
  ['quiet note row', ['.bar .note', '.bar.quiet .note'], undefined],
  ['"Judge separately" link', ['.bar .note .link'], undefined],
];

describe('in-feed bar text contrast (finding G)', () => {
  for (const scheme of SCHEMES) {
    for (const page of [...FEED.light, ...FEED.dark]) {
      it(`every text pair is at least 4.5:1 (${scheme}, on ${page})`, () => {
        const bad = BAR_PAIRS.flatMap(([where, el, inherit]) => {
          const r = textContrast(BAR, '.bar', scheme, ['.bar', ...el], page, inherit ?? ['.bar']);
          return r < AA ? [`${where}: ${r.toFixed(2)}:1`] : [];
        });
        expect(bad).toEqual([]);
      });
    }
  }

  it('every bar paints its own opaque surface, independent of the host page theme', () => {
    const rules = parseCss(BAR);
    for (const scheme of SCHEMES) {
      const background = cascade(rules, ['.bar'], scheme)['background']!;
      expect(parseColor(resolve(background, tokens(rules, '.bar', scheme))).a).toBe(1);
    }
  });

  // The label, the (up to two-line) reason and the action pill must start on the same top edge. Centring them put the
  // label between the two wrapped lines and pushed the pill down; baseline alignment let the taller pill overhang.
  it('aligns the label, reason and action to the top edge of the row', () => {
    const rules = parseCss(BAR);
    expect(cascade(rules, ['.bar'], 'light')['align-items']).toBe('flex-start');
    expect(cascade(rules, ['.bar'], 'dark')['align-items']).toBe('flex-start');
    // No row variant re-centres, and no item opts out or nudges itself back out of alignment.
    for (const r of rules) {
      const barLevel = r.selectors.some((sel) => sel.trim().startsWith('.bar'));
      const item = r.selectors.some((sel) => ['.label', '.reason', '.actions'].includes(sel.trim()));
      if (barLevel && r.decls['align-items']) expect([r.selectors.join(','), r.decls['align-items']]).toEqual([r.selectors.join(','), 'flex-start']);
      if (item) expect([r.selectors.join(','), r.decls['align-self'], r.decls['margin-top']]).toEqual([r.selectors.join(','), undefined, undefined]);
    }
  });

  it('quiet controls are quiet through size and weight, not opacity', () => {
    const rules = parseCss(BAR);
    for (const chain of [QUIET, ['.bar .note', '.bar.quiet .note']]) expect(cascade(rules, chain, 'light')['opacity']).toBeUndefined();
    expect(rules.some((r) => r.selectors.some((s) => s.startsWith('.bar.quiet .note:')))).toBe(false);
  });

  // A quiet row is quiet through its label and spacing only. Its pill is the same pill as everywhere else: shrinking
  // or lightening it made the one control the user needs ("Not interested") the hardest thing to see and hit.
  it('quiet button: the identical pill as every other bar button; hover and focus only darken the border', () => {
    expect(cascade(parseCss(BAR), ['button'], 'light')).toMatchObject({ 'border-radius': '999px' });
    const rules = parseCss(BAR);
    const pill = cascade(rules, ['button'], 'light');
    const quiet = cascade(rules, QUIET, 'light');
    expect(pill).toMatchObject({ background: 'var(--surface)', color: 'var(--strong)', 'font-size': '12px' });
    for (const prop of ['background', 'color', 'font-size', 'font-weight', 'padding']) {
      expect([prop, quiet[prop]]).toEqual([prop, pill[prop]]);
    }
    // No rule re-sizes, recolours or re-fills the quiet pill.
    for (const r of rules) {
      if (!r.selectors.some((s) => s.startsWith('.bar.quiet button'))) continue;
      for (const prop of ['font-size', 'font-weight', 'padding', 'color', 'background', 'background-color', 'opacity']) {
        expect([r.selectors, prop, r.decls[prop]]).toEqual([r.selectors, prop, undefined]);
      }
    }
    for (const state of [':hover', ':focus-visible']) {
      expect(cascade(rules, [...QUIET, `.bar.quiet button${state}`], 'light')).toMatchObject({ 'border-color': 'var(--neutral)' });
    }
    expect(cascade(rules, ['button:focus-visible'], 'light')).toMatchObject({ outline: '2px solid var(--focus)' });
  });
});

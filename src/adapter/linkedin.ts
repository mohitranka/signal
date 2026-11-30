import type { PostInput } from '../shared/types';

/**
 * ALL LinkedIn-specific DOM knowledge lives in this file. When LinkedIn changes its markup, repair
 * the selectors here; nothing else in the extension knows what a LinkedIn post looks like.
 *
 * Strategy: prefer semantic/attribute hooks (role, data-urn, data-testid) over hashed class names.
 * Two layouts are handled: the classic Ember feed (data-urn + .feed-shared-update-v2) and the
 * server-driven-UI feed (role="list" > role="listitem" with data-testid="expandable-text-box").
 * Selectors were taken from public reference implementations and are NOT verified against a live
 * session; see docs/architecture-decision.md. The new-position celebration card was verified in signed-in Brave.
 */

const SEL = {
  urnPost: '[data-urn^="urn:li:activity:"], [data-urn^="urn:li:share:"], [data-urn^="urn:li:ugcPost:"]',
  article: '[role="article"]',
  listItem: '[role="list"] [role="listitem"]',
  // Text bodies: SDUI first, then classic.
  textBox:
    '[data-testid="expandable-text-box"], .update-components-text, .feed-shared-update-v2__description, .feed-shared-inline-show-more-text',
  linkTitle: '.update-components-article__title, .update-components-entity__title, [data-testid="article-title"]',
  linkDescription: '.update-components-article__description, .update-components-entity__description',
  nestedPost: '[role="listitem"], [role="article"], [data-urn^="urn:li:activity:"], [data-urn^="urn:li:share:"], [data-urn^="urn:li:ugcPost:"]',
} as const;

export const MIN_TEXT_LENGTH = 20;

export interface ExtractedPost {
  /** LinkedIn's own identifier when present; used only to detect DOM-node reuse. */
  id: string | null;
  input: PostInput;
}

export interface FeedAdapter {
  findPosts(root: ParentNode): HTMLElement[];
  postId(el: HTMLElement): string | null;
  extract(el: HTMLElement): ExtractedPost | null;
  /** Is this an advert? Hidden without a model call, and never sent to the model. */
  isPromoted(el: HTMLElement): boolean;
  /** LinkedIn's native new-position celebration card, not a match on the author's prose. */
  isCareerAnnouncement(el: HTMLElement): boolean;
  /** Feed modules to hide outright: no post body and no model judgment. "Recommended for you", "Jobs recommended for you". */
  findRecommended(root: ParentNode): HTMLElement[];
  /**
   * Could this page change have altered a post's extracted text (its body, reshared text or link preview)?
   * Cheap, and called for every change on the page, so that timestamps, reaction counts and comments are ignored.
   */
  isPostTextChange(record: MutationRecord): boolean;
}

/** Route check for "the main feed". Kept here because it is LinkedIn URL knowledge. */
export function isFeedRoute(loc: Pick<Location, 'pathname'>): boolean {
  // /feed, /feed/, and the feed tabs LinkedIn serves now (/feed/foryou/, /feed/following/).
  // Deliberately not /feed/update/<id>/: a single post page, not the feed.
  return /^\/feed(?:\/[^/]+)?\/?$/.test(loc.pathname);
}

/** Everything extract() reads text from. */
const TEXT_AREA = `${SEL.textBox}, ${SEL.linkTitle}, ${SEL.linkDescription}`;
const COMMENTS = '.comments-comments-list, .comments-comment-item';

/** Is this element inside a post's text area, and not inside its comments? Native selector matching only. */
function inPostTextArea(el: Element): boolean {
  const area = el.closest(TEXT_AREA);
  if (!area || area.closest(COMMENTS)) return false;
  // SDUI comments are list items nested inside the post's own list item.
  const item = area.closest('[role="listitem"]');
  return !(item && item.parentElement?.closest('[role="listitem"]'));
}

const BLOCK_TAGS = new Set(['P', 'DIV', 'LI', 'UL', 'OL', 'BLOCKQUOTE', 'H1', 'H2', 'H3', 'H4']);
const SKIP_TAGS = new Set(['SCRIPT', 'STYLE', 'BUTTON', 'SVG', 'NOSCRIPT']);

/** textContent with line breaks preserved, skipping buttons ("…more") and scripts. Read-only. */
function textOf(node: Node): string {
  if (node.nodeType === 3) return node.nodeValue ?? '';
  if (node.nodeType !== 1) return '';
  const el = node as Element;
  if (SKIP_TAGS.has(el.tagName.toUpperCase())) return '';
  if (el.tagName === 'BR') return '\n';
  let out = '';
  for (const child of Array.from(el.childNodes)) out += textOf(child);
  return BLOCK_TAGS.has(el.tagName) ? `\n${out}\n` : out;
}

const tidy = (s: string) =>
  s
    .replace(/[ \t ]+/g, ' ')
    .replace(/\s*\n\s*/g, '\n')
    .replace(/\n{3,}/g, '\n\n')
    .replace(/(?:…|\.\.\.)\s*(?:see\s+)?more\s*$/i, '')
    .trim();

/** Tags an advert label can wrap its advertiser name in ("Promoted by <a>Acme</a>"), so these are not containers. */
const INLINE_TAGS = new Set(['A', 'SPAN', 'STRONG', 'B', 'EM', 'I', 'TIME', 'BR']);

/**
 * Advert labels in a post's header chrome, in the shapes LinkedIn actually renders:
 * alone ("Promoted", "Promoted by Acme"), or as the tail of the actor line ("… with Acme • Promoted by Acme",
 * actor row captured 2026-12-01). Matched case-insensitively, and only outside the author's prose, so a post that
 * writes about being promoted is still judged by the model.
 */
const AD_LABEL = /^promoted(?:\s+by\s+.+)?$/i;
const AD_LABEL_TAIL = /[•·|]\s*promoted(?:\s+by\s+.{1,60})?$/i;
/** An advert label is a phrase, not a sentence; the actor line it can end is longer, but still one line's worth. */
const AD_LABEL_MAX = 60;
const AD_TAIL_MAX = 240;

function isPromoted(el: HTMLElement): boolean {
  for (const n of Array.from(el.querySelectorAll('span, p'))) {
    if (inPostTextArea(n) || n.closest(COMMENTS)) continue;
    // Only a label-sized element: a container would carry the post body too, and the body is the author's prose.
    if (Array.from(n.children).some((c) => !INLINE_TAGS.has(c.tagName.toUpperCase()))) continue;
    const text = (n.textContent ?? '').trim().replace(/\s+/g, ' ');
    if (!text) continue;
    if (text.length <= AD_LABEL_MAX && AD_LABEL.test(text)) return true;
    if (text.length <= AD_TAIL_MAX && AD_LABEL_TAIL.test(text)) return true;
  }
  return false;
}

/**
 * A suggestion module, not a post: exact heading, no text body and no LinkedIn post id. The heading is matched
 * exactly (never a substring) so a post that quotes one of these phrases is still judged normally.
 */
const SUGGESTION_HEADINGS = new Set(['recommended for you', 'jobs recommended for you']);

function isRecommended(el: HTMLElement): boolean {
  if (el.querySelector(SEL.urnPost) || el.querySelector(SEL.textBox)) return false;
  return Array.from(el.querySelectorAll('h2, h3, p, span')).some(
    (n) => !n.querySelector('p, span') && SUGGESTION_HEADINGS.has((n.textContent ?? '').trim().toLowerCase()),
  );
}

function isCareerAnnouncement(el: HTMLElement): boolean {
  // shortcut: verified English SDUI card only; add other layouts/locales after observing their markup.
  return Array.from(el.querySelectorAll<HTMLImageElement>('img[alt="View celebration image"]')).some((image) => {
    if (image.closest(COMMENTS) || image.closest(SEL.nestedPost) !== el) return false;
    if (!image.getAttribute('src')?.startsWith('https://media.licdn.com/media/')) return false;
    const link = image.closest('figure')?.parentElement;
    if (link?.tagName !== 'A') return false;
    return Array.from(link.parentElement?.children ?? []).some(
      (caption) => caption !== link && caption.matches('p, a') && caption.textContent?.trim() === 'Starting a new position',
    );
  });
}

/** Text bodies belonging to this post: not nested in another body, and not part of its comments. */
function ownTextBoxes(post: HTMLElement): HTMLElement[] {
  const all = Array.from(post.querySelectorAll<HTMLElement>(SEL.textBox));
  return all.filter((box) => {
    if (all.some((other) => other !== box && other.contains(box))) return false;
    const list = box.closest('[role="list"]');
    if (list && post.contains(list) && list !== post) return false; // inside a comments list
    return !box.closest('.comments-comments-list, .comments-comment-item');
  });
}

export const linkedinAdapter: FeedAdapter = {
  findPosts(root) {
    const candidates = Array.from(root.querySelectorAll<HTMLElement>(`${SEL.urnPost}, ${SEL.article}, ${SEL.listItem}`));
    const posts = candidates.filter((el) => {
      // Outermost only: reshared originals and comments are nested inside their parent post.
      if (el.parentElement?.closest(SEL.nestedPost)) return false;
      return ownTextBoxes(el).length > 0;
    });
    return posts;
  },

  postId(el) {
    return el.getAttribute('data-urn') ?? el.querySelector('[data-urn]')?.getAttribute('data-urn') ?? el.getAttribute('componentkey');
  },

  isPostTextChange(record) {
    const target = record.target.nodeType === 1 ? (record.target as Element) : record.target.parentElement;
    if (target && inPostTextArea(target)) return true;
    // LinkedIn may replace a whole text container: then the change targets the post, and the added node holds the text.
    if (record.type !== 'childList') return false;
    for (const n of Array.from(record.addedNodes)) {
      if (n.nodeType !== 1) continue;
      const el = n as Element;
      if (el.matches(TEXT_AREA) ? inPostTextArea(el) : Array.from(el.querySelectorAll(TEXT_AREA)).some(inPostTextArea)) return true;
    }
    return false;
  },

  isPromoted,
  isCareerAnnouncement,

  findRecommended(root) {
    // Outermost only: the suggested people inside the module are nested list items.
    return Array.from(root.querySelectorAll<HTMLElement>(SEL.listItem)).filter(
      (el) => !el.parentElement?.closest('[role="listitem"]') && isRecommended(el),
    );
  },

  extract(el) {
    // Adverts and native cards are recognised by isPromoted()/isCareerAnnouncement(); whether that hides them is the
    // controller's call, so their text is still here for the classification path when the rule is switched off.
    const boxes = ownTextBoxes(el).map((b) => tidy(textOf(b))).filter(Boolean);
    const [main, ...rest] = boxes;
    if (!main || main.length < MIN_TEXT_LENGTH) return null;

    const input: PostInput = { text: main };
    if (rest.length) input.quoted = rest.join('\n---\n');
    const title = el.querySelector(SEL.linkTitle);
    const desc = el.querySelector(SEL.linkDescription);
    if (title) input.linkTitle = tidy(textOf(title));
    if (desc) input.linkDescription = tidy(textOf(desc));
    return { id: this.postId(el), input };
  },
};

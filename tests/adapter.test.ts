import { beforeEach, describe, expect, it } from 'vitest';
import { isFeedRoute, linkedinAdapter } from '../src/adapter/linkedin';
import { careerAnnouncementExtra, classicPost, feed, jobsBlock, linkExtra, promotedByExtra, promotedExtra, promotedInlineExtra, promotedLinkedExtra, recommendedBlock, repostExtra, sduiPost } from './fixtures/feed';

const mount = (html: string) => {
  document.body.innerHTML = html;
  return linkedinAdapter.findPosts(document);
};

describe('linkedin adapter', () => {
  beforeEach(() => (document.body.innerHTML = ''));

  it('finds classic posts and ignores comments inside them', () => {
    const posts = mount(feed(classicPost('1', 'First post about database indexes and why they matter.'), classicPost('2', 'Second post about shipping a migration safely.')));
    expect(posts).toHaveLength(2);
    const ex = linkedinAdapter.extract(posts[0]!)!;
    expect(ex.id).toBe('urn:li:activity:1');
    expect(ex.input.text).toBe('First post about database indexes and why they matter.');
    expect(ex.input.text).not.toContain('reply');
  });

  it('finds SDUI posts, excluding the comment list items nested inside', () => {
    const posts = mount(feed(sduiPost('k1', 'An SDUI post body that is long enough to count.')));
    expect(posts).toHaveLength(1);
    const ex = linkedinAdapter.extract(posts[0]!)!;
    expect(ex.input.text).toBe('An SDUI post body that is long enough to count.');
    expect(ex.input.text).not.toContain('Comment text');
  });

  it('strips the "…more" control and keeps line breaks', () => {
    const posts = mount(feed(sduiPost('k', 'Line one of the post body<br>Line two of the post body')));
    expect(linkedinAdapter.extract(posts[0]!)!.input.text).toBe('Line one of the post body\nLine two of the post body');
  });

  it('captures reshared text separately from the sharer commentary', () => {
    const posts = mount(feed(classicPost('3', 'My commentary on this reshared item, which adds a point.', repostExtra)));
    const { input } = linkedinAdapter.extract(posts[0]!)!;
    expect(input.text).toContain('My commentary');
    expect(input.quoted).toContain('original post being reshared');
  });

  it('captures link preview title and description', () => {
    const posts = mount(feed(classicPost('4', 'Reading this today, a worthwhile argument about databases.', linkExtra)));
    const { input } = linkedinAdapter.extract(posts[0]!)!;
    expect(input.linkTitle).toBe('Why Postgres is enough');
    expect(input.linkDescription).toBe('A long read');
  });

  it('recognises promoted posts and still extracts their text, for when that rule is switched off', () => {
    const posts = mount(feed(classicPost('5', 'A sponsored post with a perfectly long body of text.', promotedExtra), classicPost('6', 'Congrats!')));
    expect(linkedinAdapter.isPromoted(posts[0]!)).toBe(true);
    expect(linkedinAdapter.extract(posts[0]!)?.input.text).toBe('A sponsored post with a perfectly long body of text.');
    expect(linkedinAdapter.extract(posts[1]!)).toBeNull(); // too little text is extraction's own limit
  });

  it('recognises the native career card, including the linked caption seen in search', () => {
    for (const extra of [careerAnnouncementExtra, careerAnnouncementExtra.replace('<p>Starting a new position</p>', '<a href="/feed/update/x/"><p>Starting a new position</p></a>')]) {
      const [post] = mount(feed(sduiPost('career', 'I am happy to share news about my new role.', extra)));
      expect(linkedinAdapter.isCareerAnnouncement(post!)).toBe(true);
      // Whether that hides the card is the controller's decision, so its text is still extractable.
      expect(linkedinAdapter.extract(post!)?.input.text).toBe('I am happy to share news about my new role.');
    }
  });

  it.each([
    '',
    careerAnnouncementExtra.replace('View celebration image', 'View image'),
    careerAnnouncementExtra.replace('https://media.licdn.com/media/', 'https://example.com/'),
    careerAnnouncementExtra.replace('Starting a new position', 'Celebrating something else'),
    `<div class="comments-comments-list">${careerAnnouncementExtra}</div>`,
    `<div role="list"><div role="listitem">${careerAnnouncementExtra}</div></div>`,
    `<div role="article">${careerAnnouncementExtra}</div>`,
  ])('does not infer a career announcement from prose, unrelated art, comments or nested posts (%#)', (extra) => {
    const [post] = mount(feed(sduiPost('ordinary', 'Starting a new position: what I learned about technical leadership.', extra)));
    expect(linkedinAdapter.isCareerAnnouncement(post!)).toBe(false);
    expect(linkedinAdapter.extract(post!)).not.toBeNull();
  });

  it('does not treat non-post list items (no text body) as posts', () => {
    expect(mount(`<div role="list"><div role="listitem"><a href="/in/x/">Suggested person</a></div></div>`)).toHaveLength(0);
  });

  it('finds the "Recommended for you" and "Jobs recommended for you" modules, but not posts quoting them', () => {
    document.body.innerHTML = feed(
      recommendedBlock(),
      jobsBlock(),
      classicPost('8', 'Recommended for you sounds helpful, but here is why it is not.'),
      classicPost('9', 'Jobs recommended for you is a phrase I keep seeing in my feed today.'),
    );
    expect(linkedinAdapter.findRecommended(document).map((el) => el.getAttribute('componentkey'))).toEqual([
      'recommended-module',
      'jobs-module',
    ]);
    expect(linkedinAdapter.findPosts(document)).toHaveLength(2);
  });

  it('does not hide a module whose heading only contains the phrase', () => {
    const loose = jobsBlock().replace('Jobs recommended for you', 'Jobs recommended for you and 12 others');
    document.body.innerHTML = feed(loose);
    expect(linkedinAdapter.findRecommended(document)).toEqual([]);
  });

  it('treats "Promoted by <advertiser>" as an advert too, but only in the post header', () => {
    document.body.innerHTML = feed(
      classicPost('10', 'A sponsored post with a perfectly long body of text.', promotedByExtra),
      classicPost('11', 'Promoted by the committee, she stepped down after ten years of service.'),
    );
    const [ad, prose] = linkedinAdapter.findPosts(document);
    expect(linkedinAdapter.isPromoted(ad!)).toBe(true);
    expect(linkedinAdapter.isPromoted(prose!)).toBe(false);
    expect(linkedinAdapter.extract(prose!)).not.toBeNull();
  });

  it('treats the actor line ending in "• Promoted by <advertiser>" as an advert', () => {
    // The shape seen live: the label trails the headline, and the advertiser name is a link.
    document.body.innerHTML = feed(
      classicPost('13', 'A sponsored post with a perfectly long body of text.', promotedInlineExtra),
      classicPost('14', 'A sponsored post with a perfectly long body of text.', promotedLinkedExtra),
    );
    const [inline, linked] = linkedinAdapter.findPosts(document);
    expect(linkedinAdapter.isPromoted(inline!)).toBe(true);
    expect(linkedinAdapter.isPromoted(linked!)).toBe(true);
  });

  it('leaves a post alone when the phrase appears in its body or its comments', () => {
    const prose = 'Our launch went wide and the numbers were good • Promoted by us, at least.';
    document.body.innerHTML = feed(
      classicPost('15', prose),
      classicPost('16', 'A perfectly ordinary body that is long enough to be classified.', `<div class="comments-comments-list"><p>nice • Promoted by me</p></div>`),
    );
    const [body, comments] = linkedinAdapter.findPosts(document);
    expect(linkedinAdapter.isPromoted(body!)).toBe(false);
    expect(linkedinAdapter.isPromoted(comments!)).toBe(false);
  });

  it('fails open on a header line that only starts like an advert label', () => {
    // Too long to be a label LinkedIn prints: let the model judge it rather than hide a real post.
    const longLine = `<span><span>Promoted by the board after a two-year review covering every regional office</span></span>`;
    document.body.innerHTML = feed(classicPost('12', 'A body long enough to be extracted properly.', longLine));
    const [post] = linkedinAdapter.findPosts(document);
    expect(linkedinAdapter.isPromoted(post!)).toBe(false);
  });

  it('never mutates the DOM it reads', () => {
    const html = feed(classicPost('7', 'Post body long enough to be extracted properly.'));
    const posts = mount(html);
    const before = document.body.innerHTML;
    linkedinAdapter.extract(posts[0]!);
    expect(document.body.innerHTML).toBe(before);
  });

  it('only runs on the main feed route', () => {
    expect(isFeedRoute({ pathname: '/feed/' })).toBe(true);
    expect(isFeedRoute({ pathname: '/feed' })).toBe(true);
    expect(isFeedRoute({ pathname: '/feed/foryou/' })).toBe(true);
    expect(isFeedRoute({ pathname: '/feed/foryou' })).toBe(true);
    expect(isFeedRoute({ pathname: '/feed/following/' })).toBe(true);
    expect(isFeedRoute({ pathname: '/feed/update/urn:li:activity:1/' })).toBe(false);
    expect(isFeedRoute({ pathname: '/in/someone/' })).toBe(false);
    expect(isFeedRoute({ pathname: '/messaging/' })).toBe(false);
  });
});

describe('isPostTextChange: which page changes can mean a post\'s text grew (X1/X2)', () => {
  /** The MutationRecords a change produces, as the controller's observer would see them. */
  const recordsOf = (mutate: () => void): MutationRecord[] => {
    const mo = new MutationObserver(() => {});
    mo.observe(document.body, { childList: true, subtree: true, characterData: true });
    mutate();
    const records = mo.takeRecords();
    mo.disconnect();
    return records;
  };
  const anyText = (mutate: () => void) => recordsOf(mutate).some((r) => linkedinAdapter.isPostTextChange(r));
  const $ = (sel: string) => document.querySelector<HTMLElement>(sel)!;

  beforeEach(() => {
    document.body.innerHTML = feed(
      classicPost('1', 'A classic post body that is long enough to count.', repostExtra + linkExtra),
      sduiPost('k', 'An SDUI post body that is long enough to count.'),
    );
  });

  it('classic post text: re-rendered, edited in place, or appended', () => {
    expect(anyText(() => ($('[data-urn] .feed-shared-update-v2__description span').textContent = 'A longer classic post body, now with the rest of the text.'))).toBe(true);
    expect(anyText(() => (($('[data-urn] .feed-shared-update-v2__description span').firstChild as Text).data += ' more'))).toBe(true);
    expect(anyText(() => $('[data-urn] .feed-shared-update-v2__description span').append(' and more'))).toBe(true);
  });

  it('reshared text and link previews count', () => {
    expect(anyText(() => $('.update-components-mini-update-v2 .update-components-text').append(' The rest of the original.'))).toBe(true);
    expect(anyText(() => $('.update-components-article__description').append(' (continued)'))).toBe(true);
  });

  it('SDUI post text counts; SDUI comment text does not', () => {
    expect(anyText(() => $('[componentkey="k"] > p[data-testid="expandable-text-box"]').append(' More SDUI text.'))).toBe(true);
    expect(anyText(() => $('[componentkey="k"] [role="list"] p[data-testid="expandable-text-box"]').append(' A longer comment.'))).toBe(false);
  });

  it('timestamps, reactions and classic comments do not count', () => {
    expect(anyText(() => (($('.update-components-actor__sub-description span').firstChild as Text).data = '3h'))).toBe(false);
    expect(anyText(() => $('[data-urn]').insertAdjacentHTML('beforeend', '<span class="social-counts">42 reactions</span>'))).toBe(false);
    expect(anyText(() => $('.comments-comments-list').insertAdjacentHTML('beforeend', '<article class="comments-comment-item"><div class="update-components-text">A new comment that is long enough.</div></article>'))).toBe(false);
    expect(anyText(() => ($('.comments-comment-item .update-components-text').textContent = 'An edited comment, now longer than before.'))).toBe(false);
  });

  it('LinkedIn replacing the whole text container counts (the change targets the post, not a text area)', () => {
    const post = $('[data-urn]');
    const fresh = document.createElement('div');
    fresh.className = 'feed-shared-update-v2__description';
    fresh.innerHTML = '<div class="update-components-text"><span dir="ltr">A classic post body that is long enough to count, and the rest.</span></div>';
    expect(anyText(() => post.replaceChild(fresh, $('[data-urn] .feed-shared-update-v2__description')))).toBe(true);
  });
});

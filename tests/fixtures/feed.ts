/** Feed wrappers approximate LinkedIn markup. Individually captured components are marked below. */

export const classicPost = (urn: string, text: string, extra = '') => `
<div class="feed-shared-update-v2" data-urn="urn:li:activity:${urn}" role="article">
  <div class="update-components-actor"><a href="/in/someone/">Someone</a>
    <span class="update-components-actor__sub-description"><span>2h</span></span></div>
  <div class="feed-shared-update-v2__description"><div class="update-components-text"><span dir="ltr">${text}</span>
    <button class="feed-shared-inline-show-more-text__see-more-less-toggle">…more</button></div></div>
  ${extra}
  <div class="comments-comments-list"><article class="comments-comment-item"><div class="update-components-text">A reply that must never be classified as the post</div></article></div>
</div>`;

export const sduiPost = (key: string, text: string, extra = '') => `
<div role="listitem" componentkey="${key}">
  <a href="/in/someone/">Someone</a>
  <p data-testid="expandable-text-box">${text}<button>…more</button></p>
  ${extra}
  <button aria-label="React Like"></button><button aria-label="Comment"></button>
  <div role="list"><div role="listitem"><p data-testid="expandable-text-box">Comment text should be ignored entirely here.</p></div></div>
</div>`;

export const repostExtra = `<div class="update-components-mini-update-v2"><div class="update-components-text">The original post being reshared says something quite different.</div></div>`;
export const linkExtra = `<a class="update-components-article__meta-link"><span class="update-components-article__title">Why Postgres is enough</span><span class="update-components-article__description">A long read</span></a>`;
export const promotedExtra = `<span class="update-components-actor__sub-description"><span>Promoted</span></span>`;
/** Actor line seen in the live feed, 2026-12-01: the advert label trails the headline after a bullet, and the
 *  advertiser is a link. The label text sits directly in the line, not in an element of its own. */
export const promotedInlineExtra = `<span class="update-components-actor__sub-description">Founder/CEO at Onehouse, building data infrastructure for the modern data stack <span aria-hidden="true">•</span> Promoted by <a href="https://www.linkedin.com/company/onehouse/">Onehouse</a></span>`;
/** Same label, wrapped in its own element with the advertiser as a link. */
export const promotedLinkedExtra = `<span class="update-components-actor__sub-description"><span>Promoted by <a href="https://www.linkedin.com/company/onehouse/">Onehouse</a></span></span>`;

/** The longer label some ad units print: the advertiser's name follows the word. */
export const promotedByExtra = `<span class="update-components-actor__sub-description"><span>Promoted by Acme Analytics</span></span>`;

/** Minimal structure captured in signed-in Brave, 2026-11-29, activity 7532661585748840448; hashed classes omitted. */
export const careerAnnouncementExtra = `<div>
  <a href="https://www.linkedin.com/feed/update/urn:li:activity:7532661585748840448/"><figure>
    <img alt="View celebration image" src="https://media.licdn.com/media/AAYABAQSAAgAAQAAAAAAAQTtkgRNEU9TSPKdtuYUdRX6eA.gif">
  </figure></a>
  <p>Starting a new position</p>
</div>`;

/** Captured structure, 2026-11-30: a suggestion module in the feed, not a post. */
export const recommendedBlock = (people = 'Suggested person') => `
<div role="listitem" componentkey="recommended-module">
  <h2>Feed post</h2>
  <p><span>Recommended for you</span></p>
  <a href="/in/suggested/" role="listitem">${people}</a>
  <p>Based on your recent activity</p>
</div>`;

/** Suggestion module of the other kind: job cards, not a post and not a person. Same shape as the one above. */
export const jobsBlock = (job = 'Senior Engineer') => `
<div role="listitem" componentkey="jobs-module">
  <h2>Jobs recommended for you</h2>
  <a href="/jobs/view/123/" role="listitem"><span>${job}</span></a>
  <p>Based on your job search</p>
</div>`;

export const feed = (...posts: string[]) => `<main><div role="list">${posts.join('\n')}</div></main>`;

# Signal

*Keep the insight. Lose the noise.*

A personal Chrome extension that classifies posts in your LinkedIn feed with an LLM **you** configure, collapses confident low-quality posts (hype, doomposting, engagement bait, generic thought leadership), and subtly highlights genuinely insightful ones. No backend, no account, no telemetry.

Design rule: **a wrongly hidden good post costs more than a missed bad one.** Anything uncertain, or any failure, leaves the post exactly as LinkedIn rendered it.

> **Read this first: LinkedIn's terms.** The LinkedIn User Agreement (§8.2, checked 2026-11-13) prohibits using "browser plugins and add-ons" to "scrape or copy the Services" and to "overlay or otherwise modify the Services or their appearance". Signal reads post text and alters the feed's appearance, so it plausibly falls under both. It is personal and unpublished, but that does not make it compliant. The practical risk is account restriction. Use it at your own discretion.

## Status (honest summary)

| | |
|---|---|
| Extension builds and loads as MV3 | Builds (`dist/`). **Not yet loaded into a real Chrome by me**: no browser was available to the build environment. |
| LinkedIn selectors | Written from public reference implementations and hand-made fixtures. **Not verified against a live feed.** Expect to touch `src/adapter/linkedin.ts` on first use. |
| Automated tests | 642 pass (`npm test`), typecheck clean. |
| Classification quality | Measured on the synthetic dev set with Jev (below): 0% wrongly hidden at the default threshold, 95.8% of noise caught. **Not measured on a real feed.** Run `npm run eval` before trusting Active mode. |
| Browser-level E2E smoke test | **Not done.** See "Known limitations". |

## Install

Requires Node 20+ and Chrome 116+.

```bash
npm install
npm run build          # outputs dist/
```

1. Open `chrome://extensions`, enable **Developer mode**.
2. **Load unpacked** → select the `dist/` folder.
3. Pin the Signal icon, open it, expand **Model**: choose a provider preset, paste the API key, **Save**, then **Test connection** (next section).
4. Open `https://www.linkedin.com/feed/`. It starts in **Review mode**: posts Signal would collapse or highlight get a thin annotation at the top of that post (`Signal: would collapse 93%` plus the reason), posts it would keep get only a faint `kept 90%` line (hover it for the verdict). Model-judged posts you have not marked offer one button, always the opposite of the verdict — **Interested** on a post Signal would hide, **Not interested** on one it would keep — so you can only disagree. Only promoted posts, suggestion modules (“Recommended for you”, “Jobs recommended for you”) and recognised native new-position cards are hidden in Review mode — each of those three rules has its own switch under **Automatic hides**; posts and career cards have a **Show post** bar, while the suggestion modules disappear outright.
5. Use review mode for a few days, correct mistakes with **Not interested / Interested**, then open **Your corrections** in the popup to see what the current threshold would have done with the posts you corrected. Switch to **Active** when the numbers (and the "would collapse" annotations) are ones you agree with.

After code changes: `npm run build`, then click reload on the extension card. `npm run dev` rebuilds on change. In an unpacked build the popup also shows a small **Reload** button that reloads the extension **and** every open LinkedIn tab (reloading the extension alone leaves the old content script orphaned in each tab, so the feed goes silent). It is hidden in a packed build.

**If `npm ci` fails with `404 Not Found`** for a package version, run `npm run check-lock`. It checks every lockfile entry against your configured registry and says which versions are missing, whether your registry looks **behind** this lockfile (a lagging mirror or snapshot; the usual cause), and whether any integrity hash differs from the registry's (a possible supply-chain problem: do not install until that is explained). If the registry is behind, point npm at an up-to-date registry, which keeps the lockfile's integrity checks: `npm ci --registry=https://registry.npmjs.org/` (or refresh your mirror). Only as a last resort, in a throwaway environment: `npm install --no-package-lock --no-save` installs the newest versions in range while skipping the lockfile's pinned versions and integrity checks, so a newly published malicious version could be installed; do not ship, publish or load into your browser a build made this way, and go back to `npm ci` once the registry has caught up. The check needs network access (each request times out after 30 s; change it with `npm run check-lock -- --timeout-ms <ms>`); registries that require authentication are not supported. Over plain `http` to another machine, or with TLS certificate checks switched off (`NODE_TLS_REJECT_UNAUTHORIZED=0`), responses can be forged in transit, so the report starts with a warning and never exits 0.

## Model setup

Signal speaks one protocol: the **System One decision API** (`POST {endpoint}/systemone`). Chat-completions providers
(OpenRouter, OpenAI, Ollama, vLLM, the local CLI bridge) are **not supported**: the project deliberately kept only the
decision models, which are faster, cheaper, calibrated, and return typed probabilities instead of generated text.

| Provider | Endpoint | Key | Notes |
|---|---|---|---|
| OpenCode Go | `https://opencode.ai/inference/go/systemone/v1` | OpenCode Console API key | Model `jev-1.14` (or `gemini-decision-1`, `gpt-6-luna-decision`). One request returns the verdict plus the signals the policy uses. Measured: ~0.4 s per post, ~790 input tokens, $0.033 per 1,000 posts at list prices. Signal sends the `x-opencode-session` header Go requires. |
| TypeSafe | `https://api.typesafe.ai/v1` | TypeSafe API key | The same protocol, direct. Models are `jev-latest` (alias) or versioned `jev-1.14.0` — `jev-1.14` is not a valid id there, unlike on OpenCode Go. Same request shape and price. |
| Custom | any `…/systemone/v1` | as required | Any deployment that speaks the System One API. |

Under *Advanced* you can set a **second provider**: it is used only when the first answers "no credit" or rejects the key (401/403/402 and other 4xx). Rate limits, timeouts and server errors never switch providers, so a busy provider is retried rather than silently billed elsewhere. Its model is reported on the verdict, and its results are cached under its own model name.

Click **Save**: Chrome asks permission to contact that host (the extension requests it on demand rather than at install). Then **Test connection**. **Load models** fills the picker with the ids the saved provider offers (still free text, so a model the provider leaves out of its list can be typed); it uses the saved key, so save an endpoint before listing.

The model is asked **three independent yes/no questions** — "is this confidently low quality?", "is this notably
valuable?" and "does this push fear about your own job, income, industry or economy?" — rather than one three-way
choice. A choice spreads probability over three options, so on real posts it answers "keep 66%, collapse 34%" and no
threshold ever fires; the questions are answered on their own scales, and a post can score low on all of them (the
ordinary case). The fear question deliberately ignores politics, personal misfortune and pessimism about a technical
capability, and it includes flat bad news and warnings that name an action.

The fear axis is **taste, not quality**: it collapses posts the rest of the pipeline rates substantive, including a
measured essay about layoffs. That overrides the rule at the top of this file for this one axis, by choice. The
evaluation reports the quality false-positive rate on posts that are not fear appeals, and the fear rule's own
precision and coverage, so the two axes are not silently mixed.

The reasons the feed shows are **derived in code** from the verdict and the sub-signals, never written by the model: a
decision model returns no prose, and a separately asked "reason" could contradict the verdict it explains. Hover a
verdict to see the numbers behind it (evidence, reasoning, originality, hype, bait, and fear when the provider answers
that question).

Costs: each uncached post sends roughly 800 input tokens and returns ~120, billed at the model's input price (Jev on Go:
$0.042/1M, output free). Results are cached per `(prompt version, model, post content)` so repeated or reshared content
is never paid for twice. Posts are classified several at a time: **Concurrency** (Advanced) is how many requests may be
in flight at once, default 3, up to 8 — measured on OpenCode Go, three posts took 5.0 s one at a time and 2.4 s in
parallel. Long posts that are the same template as one already judged (a name, number or emoji swapped) reuse that
verdict without a model call; see *Repeated templates* below.

## Using it

- **Popup**: green state header with on/off switch and installed version; daily filtering controls on a separate working surface; compact reports and disclosures below. A green **ON** badge appears on the toolbar icon in any tab where Signal is actually running (a LinkedIn feed page, with Signal on). Review / Active is a segmented control; a single **Collapse when confidence ≥ %** field and highlight switch remain directly accessible. **Automatic hides** holds the three deterministic switches (promoted posts, suggested modules, new-position cards), each saved the moment it changes. **Model** contains provider preset, endpoint, model picker, key; second provider, concurrency, timeout and prices under *Advanced*; Save and Test connection. **This session** shows classified, cache hits, repeats, tokens, estimated cost; details on hover; this tab's collapsed/highlighted counts; clear cache. **Your corrections** (below); **Feedback** (list, Export JSONL, Reset). Light and dark follow the system theme; controls respect reduced-motion preferences.
- **Your corrections**: how many posts you marked *Interested* it would have collapsed (**wrongly hidden**), and how many you marked *Not interested* it would have left up (**missed**), computed locally by the same `decide()` the feed uses and the same `score()` the evaluator uses (`src/corrections.ts`, `src/scoring.ts`). It scores corrections from your current model across prompt versions (the quality questions did not change), lists the ones it cannot score and why (no stored classification, another model), and says when a side has fewer than 10 corrections and is too few to judge. It also splits the wrongly hidden count by the rule that hid the post (fear, hype, quality, or unattributed for older corrections), so a mistake on the new axis is not read as a quality mistake.

When there is at least one correction for the current model, **Apply ≥X%** fits a collapse threshold to those marks (a wrongly hidden post costs three times a miss) and applies it as the Advanced override, which also moves the fear threshold by the same offset. Fewer than 10 marks on either side still produces a fit, labelled provisional. The line under the button states the thresholds in force and, before you apply, what the change would do to wrongly hidden, caught and missed. The fit uses only posts you disagreed with, so it leans toward hiding less; clear the Advanced field to undo it. After applying, the line says only how many corrections are newer than that fit, so you can tell when there is anything new to apply.
- **Collapsed post**: a compact bar — "Collapsed", the reason, **Show post**, **Interested**. After revealing: **Hide again**.
- **Suggested modules**: “Recommended for you” (people) and “Jobs recommended for you” (job cards) are hidden in both modes (**Automatic hides › Suggested modules**), with no model call, no bar and no replacement row. They are suggestion blocks, not posts. Detection requires that exact heading, no post text body and no LinkedIn post id, so a post quoting either phrase is not affected, and a longer heading that merely contains it is left alone. They return when Signal is switched off or leaves the feed; LinkedIn replacing a module is picked up on the next scan.
- **Native career announcements**: LinkedIn's English “Starting a new position” celebration cards collapse in both modes without a model call, like promotions. Detection requires native celebration artwork and its separate caption, not phrases in the author's post. **Show post / Hide again** reverses the collapse. Other languages, custom announcement images and unrecognised layouts follow normal model classification.
- **Highlighted post**: a restrained green left edge; hover for the reason. No badges.
- **Feed controls**: bars paint their own light/dark surface so text stays readable even when LinkedIn's theme differs from the OS. Controls wrap in narrow columns; keyboard focus follows Show/Hide and correction actions, with status announcements while the bar remains visible. If a bar disappears, focus returns to its post.
- **Expanded post** ("…more"): judged again on its full text, once (at most 3 re-judgements per post per page load). A post you revealed, or expanded to read (you clicked in it while it was visible), is never hidden by the new verdict (it shows "Signal would collapse this · Hide" instead); text that grows without you (LinkedIn loading it in the background, a script) is re-judged but does not un-hide anything by itself. Your marks still apply, and if the new classification fails the post is left as LinkedIn drew it.
- **Kept post**: untouched in Active mode except for one quiet **Not interested** pill at the top of the post, with no status line; in Review mode a faint line — `kept 90%`, or `kept · model said collapse 62%` when the policy vetoed a collapse — plus **Interested** and **Not interested**, so feedback goes both ways on every post. The reason and the signal breakdown stay on hover.
- **Repeated templates**: a post of **40+ words** whose text closely matches (estimated similarity ≥ 0.85) a post the model already judged, for the same model and prompt version, reuses that verdict instead of calling the model, so template posts ("Thrilled to announce I've joined {Company}…", "{N} lessons from hiring {N} people…") are judged once and consistently. Matching is local: a MinHash signature of 3-word chunks after removing emoji, turning every number into one token and URLs into `url` (`src/shared/similarity.ts`). Chunks are hashed with SipHash-2-4 under a random key created for your install and kept only in the service worker's storage, so nobody else can compute your signatures or craft a post to match one exactly (a genuinely near-identical post can still match; see the design notes). It is deliberately conservative: a verdict is copied only from a post the model judged itself (never from another copy, never from your marks), never when a similar post was judged a **highlight** (its substance may be in the very numbers that are ignored), and never when similar posts got different verdicts; if a similar post is still waiting for the model, the new one waits for that answer. Shorter posts only ever match exactly. Measured on the fixture set (`npm run eval -- --file eval/repeats.jsonl --mode repeats`): all 7 template families held together, 0 of 8 hard negatives matched, 0 matched pairs with different labels. Measured match rate for a swapped single-word name: ~61% at 40 words, ~95% at 50, ~100% from 60 (a two-word name: ~8% at 40 words, where it is genuinely below the threshold, ~82% at 60, ~100% at 80); swapped numbers and emoji always match. The signature has 256 values (16 bits each), so posts whose exact similarity is just below the threshold are rarely matched by chance (~2% at 0.80) and clear repeats are rarely missed (~0.5% at 0.90). A copied verdict shows a second line, *≈ Same template as a post judged earlier · Judge separately* (similarity on hover); **Judge separately** asks the model about that post (one call) and keeps it visible if you had revealed or were reading it. A post you marked, revealed or are reading is never changed by a match, and a post that already has its own verdict is re-judged by the model (not matched) when its text grows. Turn it off under **Model › Advanced › Recognise repeated templates** (applies on Save). The popup counts **repeats** separately from cache hits.
- **Feedback** is persisted in this browser (`chrome.storage.local`), one entry per correction (`fb:<fingerprint>`; feedback saved by older versions in a single map is migrated automatically on first use, in ~1 MB steps so it fits within Chrome's 10 MB storage quota, without losing entries; the migration runs in the background, so the popup and the feed work immediately; if there is not enough room, older entries keep working from the old map and the migration finishes on a later start), keyed by content fingerprint, applies instantly (also to identical reshares), and each override has **Undo**. "Not interested" collapses even in Review mode. Selected marks are sent as request examples as described below; Signal does not train model weights.
- **Export** writes `signal-feedback.jsonl` in the same format the evaluator reads, so your corrections become your personal test set. Each correction carries the classification it corrected (`classification`, `model`, `prompt_version`), so `npm run eval -- --file signal-feedback.jsonl --mode stored` re-scores it with no API calls. A correction on a copied verdict also carries `repeat_of` (the judged post's content fingerprint) and `repeat_similarity`; "Your corrections" and `--mode stored` count those separately. Feedback saved by older versions has no stored classification: it still shows, exports (as before) and can be re-classified with `--mode llm`, but the popup and `--mode stored` leave it out and say so.

### Personal interest prototype

All annotations accumulate in one local pool, including single-post additions. With at least **three distinct usable
marks including both Interested and Not interested**, Signal retrieves up to five relevant examples from that entire
pool (up to two Interested and three Not interested, at most 1,500 characters each) alongside each new post
to your configured decision provider, including the backup if used. Examples stay in request state, never instructions.
The target post and truncated/expanded copies are excluded before selection; too few examples means generic filtering.
This uses your marks across models and prompt versions: the human label, not its old model judgment, is the example.
Retrieval ranks shared words by rarity in your annotation pool, with length normalization. Recency only breaks ties
or fills slots when no vocabulary overlaps. Older annotations remain eligible indefinitely, until you undo or reset them.
This is lexical retrieval, not semantic embeddings: it can miss synonyms. Selection runs locally, without another API call.

Personalized decisions use the probability that **you** would be interested. A post collapses when `1 − interest`
meets your existing collapse threshold. Generic substance, hype and fear rules do not override personal preferences;
a hyped post you would like can stay, and a substantive post you would not read can collapse. Highlights require both
personal interest and a standout judgment of at least 0.60. Your explicit marks still override identical posts.
Without enough examples, all generic rules below remain unchanged. Resetting feedback removes personalization.

Exact example text and labels are hashed into the prompt identity stored with every classification. Exact caches,
repeated-template reuse and in-flight deduplication are scoped to that identity. Feedback saves/undo/reset cancel stale
work and refresh open tabs, using a separate identity for the full pool so additions outside the shortlist are noticed.
Reports and calibration accumulate **historical predictions across example sets under the same personalization
algorithm**. They do not mix generic judgments or older algorithms. Those historical counts measure what happened
with each then-current pool, not what today's pool would predict on every old post. No threshold changes automatically.
Personalized collapses use the existing `noise` attribution bucket, but retain `interest` and a reader-specific reason.

Learning check (OpenCode Go `jev-1.14`, refreshed export of 100 annotations: 88 Not interested, 12 Interested;
all earlier 76 retained, plus 24 newer Not interested marks):
each post was evaluated with its own text and truncated/expanded duplicates removed from the pool **before** example
selection. At the unchanged 0.80 threshold:

| Method | Unwanted caught | Liked wrongly hidden |
|---|---:|---:|
| Generic | 2/88 | 2/12 |
| Recent-only examples | 4/88 | 0/12 |
| Relevant examples from cumulative pool | 4/88 | 0/12 |

Retrieval did **not** beat recent-only at 0.80 on this refreshed dataset. At exploratory 0.70, retrieval caught 16/88
versus recent-only 13/88, both hiding 0/12 liked posts. At 0.60, retrieval caught 35/88 but hid 3/12 liked posts.
No threshold was fitted or applied. All three runs had zero failures, and all 300 per-target exclusion audits passed.
Input tokens per post: generic ~986, recent-only ~2,251, retrieval ~2,278; median latency ~368 / 374 / 373 ms.
Raw predictions and per-target example audits are saved under `eval/results/`.
These are correction-selected annotations, not unbiased feed accuracy; twelve positive marks are a small sample.
Leave-one-out uses other marks from the full snapshot, including later annotations, so this is not a chronological
test of future performance. TypeSafe direct and the live extension were not verified in this experiment.

There is one collapse threshold: the model must be at least **80% confident** that a post is noise (or personally
uninteresting with examples), and in generic mode a post collapses as a fear appeal at **90%** (the collapse threshold
plus a fixed 0.10). These are starting points; the field in the popup and the corrections fit change the first.

These are calibrated on **102 posts of a real `/feed/foryou/`** (one Jev call each), because a real feed's posts score far
lower on the model's confidence than synthetic ones (median 0.65): at 0.60 it hides 22 of 102 posts — all recruitment,
vendor marketing, milestones and engagement bait, no technical or analytical post — and highlight precision holds at
0.60. Raising the collapse threshold to 0.8 hides only 6 of those 102. The live prompt-v4 eval agrees: 0.80 is the only
value with no wrongly hidden post on either split (see below). On the real feed that setting produced no wrongly hidden
technical post in the sample, and your own corrections can move it from there.

**Collapse when confidence ≥ %** is the single threshold (50–99%). Lowering it buys more hides and more mistakes;
the fear threshold follows 0.10 above it, clamped to 99%. The corrections fit writes this field.

Highlights have their own floor of 0.60: below that, certification launches and customer-event posts get highlighted.

On top of the model's confidence, one signal rule applies: **sensationalism ≥ 0.90 or engagement
bait ≥ 0.90 collapses the post outright**, unless the model's own evidence or reasoning clear the substance veto (a practical incident report written in alarm is not bait). On both eval splits that catches 20 of 24
noise posts with zero substantive posts wrongly hidden. On a real feed it was hiding technical posts that carried
evidence, which is why it now honours the same veto as the quality rule.

The **fear rule** is checked before that hype rule and before the substance veto: a post whose fear probability passes
its threshold collapses even when its evidence and reasoning are high. The reason shown is the rule's own ("Bad news or a
warning framed to alarm"), and review mode prints the score that fired it ("would collapse · fear 84%"). A provider that
does not answer the fear question leaves the rule inert: **Test connection** warns, names the model, and later requests
omit the question. The status line counts how many responses lacked the answer.

These numbers are *starting points*, not calibrated probabilities. On top of the threshold, a quality collapse is vetoed if the model's own evidence/reasoning scores are high, and requires positive noise signals (see `src/policy.ts`).

## Permissions and privacy

| Permission | Why |
|---|---|
| `storage` | settings, API key, classification cache, repeated-template signatures, feedback, session stats |
| host `https://www.linkedin.com/*` | run the content script; find LinkedIn tabs to notify and read per-tab stats |
| *optional* host `https://*/*` | requested **only** for the provider hosts you enter (first and second provider), when you press Save |

What leaves your machine: for each classified post, the post text, any reshared text, and link-preview title/description, sent to the endpoint you configured with your key. Nothing else: no author names, profile data, comments, cookies, messages, or page content. Truncation limits: 3,000 / 1,500 / 200 / 400 characters. A long post is sent first with the text LinkedIn shows before "…more"; if its text grows (you expand it), the longer text is sent once more, within the same limits and at most 3 times per post per page load. There is no other network traffic, no analytics, no remote code.

**Threat model for the API key.** The key is kept in `chrome.storage.local`, which Chrome does **not** encrypt. It is read only by the service worker; the content script (which runs beside LinkedIn's scripts) is blocked from the storage area and from every settings API, and the popup never receives the key back. This protects against the LinkedIn page and a bug in content-script code. It does **not** protect against malware or another user with access to your Chrome profile, a malicious extension with debugging access, or someone with your unlocked machine. Use a key with a spend limit.

The cache stores model output only (no post text). The repeated-template index (`repeats:v3`, at most 2,000 entries, ~1.5 MB) stores only a 256 × 16-bit hash signature per judged post, plus your install's 128-bit signature key (an index left by an earlier version is deleted on first load), keyed like the cache; signatures are computed in the service worker, never accepted from the content script, and **Clear cache** clears them too. A change to the questions Signal asks bumps the prompt version and, on first load, deletes the cache and signature entries from the earlier version, because they can never be used again; the popup's counts stop including them. Session statistics are not reset by Clear cache. Feedback stores up to 1,500 characters of each post you mark, plus the model's classification of it (decision, confidence, short reason, sub-signals, fear probability when answered, the rule that collapsed it, model name, prompt version), locally, so you can review, score and export it; **Reset** (under Feedback) deletes it.

**Content script and page boundary.** The content script shares the LinkedIn tab with LinkedIn's own scripts, so the service worker treats everything it sends as untrusted: it re-applies the post-size limits and recomputes the content fingerprint before any LLM call (a mismatch is refused, never sent), accepts only `keep`/`collapse` verdicts and 32-hex fingerprints, validates stored classification records (no control or bidi characters in model names), and caps feedback at 2,000 corrections (the popup says when it is full; export and reset to continue; feedback migrated from an older version is kept even above the cap). If feedback storage fails, the feed keeps working without your overrides rather than stopping. Signal's in-feed bars live in a *closed* shadow root and ignore synthetic clicks, so page scripts can neither read their text nor press their buttons. The service worker decides who is talking by the sender's URL/origin: only Signal's own pages (the popup, even if opened in a tab) get the settings and feedback APIs; anything else is treated as a content script. Leaving the feed (or switching Signal off) in one tab cancels only that tab's pending work; a request another tab still waits for keeps going, and a content script can cancel only its own tab's requests (its tab comes from Chrome's sender record, not from the message). Clear cache, or saving a new model, endpoint or key, cancels everything; such a global cancel also stops requests still being prepared: a request from before it never calls the model, hands out a copied verdict or stores a result afterwards, and an answer that races the abort is discarded. Saving a new model, endpoint or key also holds model calls from the moment the background receives the Save until it is written, so **from then on no model call starts with the replaced endpoint or key** (a call already sent before the Save arrived is aborted, but cannot be unsent); toggles such as mode or threshold hold nothing. When a post's text grows, the content script may cancel the now-obsolete request with `cancel`; the service worker tracks which tab is waiting for each request, so a tab can only give up its own interest and never cancels a request another tab still needs. Re-judging grown text is capped at 3 times per post per page load, and a post only counts as "being read" (not hidden by a collapse verdict) after a trusted click inside it while it was visible, so a page script or LinkedIn's background changes cannot un-hide collapsed posts or run up LLM calls that way. Accepted risk: the model and prompt version stored with a correction are reported by the content script and not cross-checked, so a compromised content script could skew your own "Your corrections" numbers (it could not reach your key or other sites).

Prompt injection: post text is untrusted. It is JSON-encoded in the user turn, the system prompt tells the model to ignore instructions in it, the reply is strictly schema-validated, and the worst an attacker-controlled post can do is get *that post* highlighted or collapsed, reversibly. Model-written reasons are rendered via `textContent` inside a shadow root, never as HTML.

## Architecture

See [`docs/architecture-decision.md`](docs/architecture-decision.md) for research findings, the build-vs-fork decision, risks and exclusions.

```
src/adapter/linkedin.ts      all LinkedIn selectors (repair here)
src/classifier/              decision-API request/parse, client, queue
src/policy.ts                verdict + threshold → collapse / keep / highlight
src/background/              service worker: cache, repeat index, settings, feedback, stats, handlers
src/shared/similarity.ts     repeated-template signatures (cleanup, shingles, MinHash)
src/content/                 controller (observers, dedup, overrides) + presenter (DOM)
src/popup/                   settings UI
eval/                        datasets, metrics, runner, keyword baseline
tests/                       vitest + jsdom, DOM fixtures
```

Reliability behaviours: posts stay visible while pending; classification starts ~1500px before a post scrolls into view; MutationObserver is debounced (250 ms); identical content is classified once; 30 s timeout; up to 2 retries with exponential backoff and jitter, honouring `Retry-After` (≤30 s); stale requests are cancelled on navigation off the feed and on provider changes; when a post's text grows ("…more"), Signal waits for it to settle (400 ms), judges the longer text once (at most 3 times per post per page load), cancels the cut-off request if nothing else waits for it, and drops a late result for the old text; only changes inside post text areas are looked at (not timestamps, reactions or comments); auth/config errors pause further requests until you change settings; every failure path leaves the post alone.

## Tests

```bash
npm test            # 642 tests
npm run typecheck
SIGNAL_TEST_SLOW_HASH=60 npm test   # same suite with fingerprinting slowed by 60 ms, as on a loaded machine
```

Covered: extraction (classic and SDUI fixtures, comments excluded, reshares, link previews, promoted posts, no DOM mutation), dynamic insertion and infinite scroll, deduplication, DOM-node recycling, placeholder cleanup, caching and eviction, parser and malformed model output, API failures/timeouts/rate limits/retries/cancellation, settings persistence, key isolation between content script and popup, overrides and undo, reversible collapse, highlight rendering, fail-open behaviour, route gating, prompt-injection and HTML-injection handling, dataset integrity and metrics, feedback records (validation, legacy entries), the corrections report and its shared-code guarantees (same `score()` in popup and eval, popup bundle free of Node built-ins), the popup UI, export → `--mode stored` round trip, and the eval CLI run offline with network access blocked, the content-script boundary (input re-validation, verdict/fingerprint checks, feedback cap, closed shadow root with trusted clicks only, control-character handling), and re-judging on "…more" (growth in both layouts, in pieces and in reshared text; unchanged, shrinking and unrelated changes ignored; late results dropped; per-sender cancel; revealed/expanded/marked posts; trusted-click rule and re-judge cap; fail-open), checked against deliberately broken code (mutation runs); and repeated templates (signature cleanup and limits, the fixture-set quality check, index scoping/eviction/persistence/no-text, copying rules and no-chaining, waiting for similar in-flight requests with per-sender cancel, noRepeat handling, note row and Judge separately, the four "don't change what the user did" protections, copied-verdict corrections, export and eval); the popup's width and text contrast (WCAG AA computed from the stylesheets, light and dark; real-browser checks in `docs/mockups/finding-f/` and `docs/mockups/finding-g/`); and the decision API (request shape, typed answers, reasons derived from the verdict, TypeSafe endpoints, the second provider).

## Evaluation

```bash
SIGNAL_ENDPOINT=https://openrouter.ai/api/v1 SIGNAL_MODEL=<model> SIGNAL_API_KEY=<key> \
  npm run eval -- --split dev  --in-price <usd/1M> --out-price <usd/1M>
npm run eval -- --split test                      # only after you stop tuning on dev
npm run eval -- --file my-feedback.jsonl           # your exported feedback / hand-labeled posts
npm run eval -- --rescore eval/results/<file>.json # re-score thresholds with no API calls
npm run eval -- --file signal-feedback.jsonl --mode stored  # score exported feedback from its stored classifications, no API calls
npm run eval -- --file signal-feedback.jsonl --examples signal-feedback.jsonl # select examples, exclude them from held-out evaluation
npm run eval -- --file signal-feedback.jsonl --examples signal-feedback.jsonl --generic # fresh generic comparison on the same holdout
npm run eval -- --file signal-feedback.jsonl --examples signal-feedback.jsonl --leave-one-out # retrieve from all other annotations for every target
npm run eval -- --file signal-feedback.jsonl --examples signal-feedback.jsonl --leave-one-out --recent # recency-only control on identical targets
npm run eval -- --mode baseline --split test       # keyword baseline, no API
npm run eval -- --file eval/repeats.jsonl --mode repeats  # which rows count as the same template, no API
```

Reports collapse precision and recall, **false-positive rate on substantive posts** (the number that matters), highlight precision (strict, and lenient where `also_ok` allows it) and recall, a confusion matrix, an adversarial-subset line, latency p50/p95, request/token counts, and cost when prices are supplied, at the configured threshold. It also prints a **threshold curve** (50–95%) showing wrongly hidden, missed, caught and cost at each step, so one run shows the trade-off instead of a single point.

Datasets: `eval/dev.jsonl` (64) for tuning and `eval/test.jsonl` (60) held out; 124 synthetic posts across AI hype, doomposting, reasoned AI criticism, engineering, incidents, research, management, economics, politics, philosophy, science, careers, motivation, bait, announcements, promotions, personal reflections, short insights, long-but-empty posts, and 20 adversarial rows (e.g. dense jargon with no insight; plain-spoken excellent argument; careful pessimism; benchmarked product launch; polished useful post; sloppy valuable post). Four dev rows are **sensational but substantive** on purpose (an all-caps incident postmortem, an alarm-framed scam warning, a loud benchmark launch, a hot-take Kubernetes cost teardown): the hype rule must not hide them, which is the failure a real correction exposed. Every row also carries a descriptive `fear` label (is this a fear appeal about the reader's livelihood, industry or economy?). It is not an outcome: `dev-056` and `dev-040` are fear appeals, `test-057` is not because it is pessimism about a capability.
**All rows are synthetic and were labeled by the same agent that wrote the extension; they are not independent human ground truth.** Treat results as a regression/sanity suite, not a measure of how Signal behaves on your real feed. To add real examples, put rows in JSONL: `{"id","source":"manual","label":"collapse|keep|highlight","text", "also_ok":[…]?}` or use the popup's feedback export.

**Results (jev-latest, prompt v4, 2026-11-29).** Both splits, default 80% threshold, no tuning after the test run:

| split | collapse precision | collapse recall | false-positive rate (substantive) | highlight precision / recall |
|---|---|---|---|---|
| dev (64) | 100% (23/23) | 95.8% (23/24) | 0.0% (0) | 85.7% strict / 100% lenient / 63.2% |
| test (60) | 100% (23/23) | 95.8% (23/24) | 0.0% (0) | 100% / 50.0% |

Fear on the same run: dev precision 100%, coverage 66.7% (6 labelled); test precision 100%, coverage 100% (5 labelled). Collapses split by rule: dev 3 fear / 16 hype / 4 quality, test 3 / 17 / 3. Latency p50 258 ms (dev) and 260 ms (test), p95 368 / 279 ms; 859 input / 131 output tokens per post.

**Why the default is 80%.** At 60% the same run wrongly hid thin-but-fine posts (cost 4 on dev, 7 on test, where cost is 3 × wrongly hidden + missed); cost falls to 1 at both 70–80% dev and 80–85% test, and 0.80 is the only value where both splits hide nothing wrongly. Recall is unchanged from 60% to 80%; it only drops at 85% and above. The four sensational-but-substantive rows all survive (the hype gate did not touch them). One kept fear appeal (`dev-040`, a reasoned worry about the entry-level job market) is collapsed by the fear rule whenever its score clears the fear threshold: fear precision counts that as correct, so the fear axis still has no equivalent counterexample and the threshold curve cannot show it.

The keyword baseline is kept for comparison (`--mode baseline`); it never wrongly hides but misses 58–71% of the noise and cannot highlight.

**All rows are synthetic and were labeled by the same agent that wrote the extension; they are not independent human
ground truth.** Treat these as a regression/sanity suite, not a measure of how Signal behaves on your real feed. To add real
examples, put rows in JSONL: `{"id","source":"manual","label":"collapse|keep|highlight","text", "also_ok":[…]?}` or use the
popup's feedback export.

## Known limitations

- Selectors unverified on live LinkedIn; the SDUI link-preview selector is a guess.
- No browser-level smoke test. Branded Chrome 137+ ignores `--load-extension`, so an automated test would need Chromium or Chrome for Testing plus Playwright; the build sandbox also could not open sockets or download a browser. Manual checklist: load `dist/`, open the feed in Review mode, confirm annotations appear, press each button, switch to Active, reload the extension and confirm nothing breaks.
- Repetition: identical content shares a verdict, and long posts (40+ words) that are the same template as one the model judged reuse its verdict (*Repeated templates*). Topic-level repetition ("too many AI posts today") is not modeled.
- **Near-copies can inherit a verdict (accepted, security S3).** Someone who can predict a post's text can publish a genuine near-copy with a few bait words; if your Signal judges that version first and collapses it, the later original can copy "collapse". Short additions (roughly under 15% of a post) can also ride along with a copied verdict by chance near the threshold. Crafting an exact match is prevented by your install's secret key (S2), but a real near-copy needs no crafting. Mitigations: the "Same template" note and **Judge separately** on every copied verdict, Review mode, and highlights are never copied.
- **Stored hashes reveal what you saw to someone with access to your Chrome profile (accepted, S8).** The cache keys are content fingerprints (unsalted SHA-256), so anyone with the profile can check whether a specific post was shown to you; feedback stores the text of posts you marked. Repeated-template signatures add nothing (they are keyed with your install's secret).
- **Model settings saves briefly hold model calls (accepted, S9).** While a new model, endpoint or key is being saved, model calls wait for the write (milliseconds). The hold is always released, also on failure, and a service-worker restart clears it.
- Images, video, polls and documents are not analysed; an image-only post with a caption is judged by the caption.
- Long posts are first judged on the text LinkedIn shows before "…more". When you expand one, Signal judges the full text once more (one extra LLM call per expanded post; expanding again after "…see less" reuses that verdict). It reacts only to the post's text growing, so relies on the adapter's selectors like everything else.
- Exported feedback keeps only the post text (not the reshared text or link preview the model also saw), so re-classifying an export with `--mode llm` can differ from what the extension saw. `--mode stored` and the popup use the stored classification and are not affected.
- "Your corrections" counts are only as good as your corrections: they are a small, self-selected sample (you mostly correct what you notice), not an unbiased error rate.
- **Promoted posts and recognised native new-position cards are hidden in every mode** (a compact bar with **Show post**; no model call, and their text is never sent). These deterministic rules also apply in Review mode. Promotion detection is the header label "Promoted" or "Promoted by <advertiser>", either on its own or trailing the actor line after a bullet ("… with Acme • Promoted by Acme"), with the advertiser name in a link if LinkedIn renders it as one. It is matched only outside the post's text body and its comments, so a post that talks about being promoted is still judged by the model; a line that is too long to be a label fails open. Career-card detection requires the separate native celebration image and English caption described above; uncertain cases follow normal model classification.

  All three rules are switches (**Automatic hides**), and switching one off sends those posts through the normal model path instead of hiding them: promotion is a claim about intent, and "usually an advert" is a judgment you may not want made for you. The switches take effect immediately for posts already on screen, in both directions: a hidden advert is re-judged, a hidden module comes back, and an advert classified while the rule was off is hidden again when it is switched on. The content script re-decides on the settings change rather than on the next scan.
- Cache is capped at 2,000 entries (oldest evicted). A service-worker kill can lose up to ~2 s of cache writes.
- Layout can shift when a verdict lands for a post already on screen.
- The decision model's `confidence` is a probability from its own API, not a guarantee; the thresholds are still starting points until you tune them against your corrections.
- Using the extension may violate LinkedIn's terms (above).

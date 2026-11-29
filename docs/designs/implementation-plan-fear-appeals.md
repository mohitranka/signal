# Implementation Plan — Filter fear appeals

* **Design:** [filter-fear-appeals.md](./filter-fear-appeals.md)
* **Author:** Mohit Ranka
* **Status:** Proposed
* **Date:** 2026-11-29

--------------------------------------------------------------------------------

## Scope and Phases

Both persisted-shape choices are decided: a boolean fear label on every synthetic eval row (optional elsewhere), and a purge of v3 cache and repeat entries on first load. Everything below follows from those.

### Phase 0 — Label the eval set (before any code)

Every row in `eval/dev.jsonl` and `eval/test.jsonl` gets a boolean `fear` value: `true` for a fear appeal about the reader's livelihood, industry or economy, including flat bad news and warnings with an action; `false` for politics, personal misfortune, capability pessimism and everything else. The labelled rows are committed with the code.

The label is descriptive: it says the post is a fear appeal, not that it should be hidden. Four rows fix the line and must be labelled consistently with the prompt:

* `dev-056` (review capacity as AI code volume rises): `fear: true`. It is about the reader's work and burden.
* `dev-040` ("entry-level job market… getting harder"): `fear: true`.
* `test-057` ("pessimistic about AI agents handling procurement… 70%"): `fear: false`. It is pessimism about a capability, which the prompt excludes.
* All other `ai-doom` rows keep their existing quality label; the fear label is added alongside, never in place of it.

### Phase 1 — Request, parse and storage

#### 1. `src/classifier/systemone.ts` (Modify)

* **Type / Scope**: TypeScript, classifier request and response.
* **Proposed Changes**: Add `FEAR` question text and criteria, and add `fear: { type: 'noul', ...FEAR }` to `systemOneBody`'s questions; `systemOneBody` omits it when the stored capability flag is false. In `parseSystemOne`, read `answers.fear?.noul`; set `classification.fear` only when it is a finite number in 0–1. Do not throw when it is absent. Keep the decision/confidence derivation and the stored model-side reason unchanged. Add and export `collapseReason(cause: 'fear' | 'hype' | 'noise', signals: Signals): string` next to `reasonFor`; `decide()` imports it and the displayed collapse sentence comes from there, so the bar never inherits a quality sentence for a fear collapse.

#### 2. `src/classifier/parse.ts` (Modify)

* **Type / Scope**: TypeScript, untrusted-input coercion.
* **Proposed Changes**: `coerceClassification` copies `fear` only when it is a finite number in 0–1 and omits the key otherwise; it must not fall back to the signal default. No `usefulness` change: the signal loop follows `SIGNAL_NAMES` and the field stays for now.

#### 3. `src/shared/types.ts` (Modify)

* **Type / Scope**: TypeScript, shared types.
* **Proposed Changes**: Add `fear?: number` to `Classification` with a comment that absence means "not assessed" and never blocks or fires. Add `cause?: 'fear' | 'hype' | 'noise'` to `ClassificationRecord` so stored feedback and exports can attribute a collapse. Add `fearUnanswered` to `Stats`; the per-cause collapse counts live in `PageStats`. Add `fearSupported: boolean` to `Settings` (default true) so a provider that does not answer the question is recorded once. No change to `SIGNAL_NAMES`.

#### 4. `src/classifier/prompt.ts` (Modify)

* **Type / Scope**: TypeScript, prompt version constant.
* **Proposed Changes**: `PROMPT_VERSION` becomes `'v4'`. Comment updated to say the version covers the question set, including fear.

### Phase 2 — Policy and presentation

#### 5. `src/policy.ts` (Modify)

* **Type / Scope**: TypeScript, decision policy.
* **Proposed Changes**: Add `FEAR_CONFIDENCE: Record<Sensitivity, number>` (0.80 / 0.70 / 0.60). Add `cause?: 'fear' | 'hype' | 'noise'` and `decidingScore: number` to `PolicyResult`. `decidingScore` holds the fear score for `fear`, `max(sensationalism, engagement_bait)` for `hype`, and `confidence` for `noise`. Restructure `decide()` into three named checks in fixed order: fear (value present and above the threshold), hype (the existing 0.9 rule), quality (the existing confidence, substance veto and noise requirement). Each sets `cause`, `reason` via `collapseReason`, and `decidingScore`. Kept posts keep `veto` unchanged. An explicit `collapseThreshold` shifts both the quality and fear thresholds by the same delta from their preset values, clamped to 0.50–0.99.

#### 6. `src/content/controller.ts` (Modify)

* **Type / Scope**: TypeScript, content controller.
* **Proposed Changes**: Carry `cause` and `decidingScore` from `PolicyResult` into the view model used by the presenter. Count per-cause collapses in `pageStats()` here, where `decide()` runs, so promoted posts, cache hits, copied verdicts and fresh verdicts all count. No change to observation, dedup, overrides, cancellation or re-judging logic.

#### 7. `src/content/presenter.ts` (Modify)

* **Type / Scope**: TypeScript, in-feed DOM.
* **Proposed Changes**: `View` gains `cause` and `decidingScore`. A fear or hype collapse shows "would collapse · fear 84%" or "· hype 92%" using the deciding score; the quality rule keeps its existing "would collapse 93%". The collapsed bar names fear and hype ("Collapsed · fear"), while a quality collapse keeps "Collapsed". `whyBreakdown` gains the fear line. Kept-post veto text is unchanged. All new strings go through `textContent` in the closed shadow root, as today.

#### 8. `src/scoring.ts` (Modify)

* **Type / Scope**: TypeScript, shared scoring.
* **Proposed Changes**: `Row` gains `fear?: boolean` (declared here, re-exported by `eval/lib.ts`). `Metrics` gains per-cause collapse counts. `score()` computes `falsePositiveRate` and `falsePositives` over rows whose `fear` label is `false`; rows with no label are excluded from that denominator and never treated as `fear: false`. `collapsePrecision`, `collapseRecall`, the highlight metrics, the confusion matrix and `n` keep their current denominator and carry a printed footnote that they include fear rows. Fear is reported as precision (share of fear-rule collapses on `fear: true` rows) and coverage (share of `fear: true` rows the rule collapses). Popup and eval keep using the same code.

#### 9. `src/corrections.ts` (Modify)

* **Type / Scope**: TypeScript, corrections report.
* **Proposed Changes**: Carry the stored `cause` through `rowsToInputs` and `toPrediction`; rows without one are unlabelled, never guessed. `correctionReport` gains a per-cause breakdown of wrongly hidden and missed. `rowsToInputs` needs no field-by-field change: it already passes the classification object through (`classification: r.classification`). `partitionCorrections` keeps excluding other prompt versions; the popup keeps its existing "older prompt" list and adds only a one-line notice.

### Phase 3 — Stats, popup and Test connection

#### 10. `src/background/handlers.ts` (Modify)

* **Type / Scope**: TypeScript, service-worker message handlers.
* **Proposed Changes**: No per-cause counting here. The Test connection handler stays a delegate; the capability check is implemented in `classifyService.ts`. Clear cache keeps its current behaviour: it clears cache and repeats and leaves stats untouched.

#### 11. `src/background/classifyService.ts` (Modify)

* **Type / Scope**: TypeScript, classification orchestration.
* **Proposed Changes**: Increment `fearUnanswered` when a response lacks the fear answer while `fearSupported` is true. In `testConnection`, send the probe with the fear question; if the answer is absent or the request is rejected, return `{ ok: false, kind: 'fear-unsupported', message, fearSupported: false }` naming the model, and store the flag; if present, store true. When the flag is false, `systemOneBody` omits the question and the rule is inert. Cache, retries, fallback and cancellation keep their behaviour.

#### 11a. `src/background/store.ts` and `src/background/repeatIndex.ts` (Modify)

* **Type / Scope**: TypeScript, storage.
* **Proposed Changes**: On first load, `store.ts` deletes cache keys whose prompt segment differs from the current `PROMPT_VERSION`; `repeatIndex.ts` deletes entries whose `scope` field differs, comparing the field, never a key prefix (model ids may contain `|`, and keys split at the last `|`). Both run before the first classification, leave no partial state, and free the quota share and index cap the v3 entries held. `emptyStats()` gains the new `PageStats` keys so a first increment cannot produce `NaN`.

#### 12. `src/popup/popup.ts` (Modify)

* **Type / Scope**: TypeScript, popup UI.
* **Proposed Changes**: `SENS_HELP` prints both thresholds per preset, e.g. "Confident noise ≥60% · fear ≥70%"; when an Advanced override is set, print the resulting effective values, not the preset. The session line adds the per-cause split from `PageStats` and the unanswered count. The corrections panel keeps the current table and its existing excluded list, and adds one line saying the prompt changed, old marks are kept, and they can be re-scored by exporting and re-classifying. The Advanced help says the field shifts both thresholds by the same offset.

#### 13. `public/popup.html` (Modify)

* **Type / Scope**: HTML.
* **Proposed Changes**: Static text for the Advanced help only (it shifts both thresholds). No new container, no second corrections group, no new setting control.

#### 14. `public/popup.css` (Modify)

* **Type / Scope**: CSS.
* **Proposed Changes**: No change expected. If the one-line corrections notice or the session split needs styling, reuse existing tokens and keep the contrast pairs; `tests/popup-css.test.ts` and `tests/contrast.test.ts` are the check.

### Phase 4 — Eval tooling

#### 15. `eval/lib.ts` (Modify)

* **Type / Scope**: TypeScript, eval loader and formatting.
* **Proposed Changes**: Validate the optional `Row.fear` field. Require it on rows with `source: 'synthetic'` and reject a missing value with the row id. Exempt `--mode repeats`, `--mode stored` and `source: 'user-feedback'` rows; an unlabelled row is excluded from both the fear metrics and the quality false-positive denominator. `formatMetrics` prints fear precision and coverage, per-cause counts, the footnote for the metrics that include fear rows, and the label-bias note.

#### 16. `eval/run.ts` (Modify)

* **Type / Scope**: TypeScript, eval CLI.
* **Proposed Changes**: Report the new metrics. `--mode stored` prints a version note when a group predates the current prompt ("fear rule inert for this group") instead of a bare confusion matrix, and scores that group with fear absent. `--mode llm` and `--rescore` keep their behaviour otherwise; a result file from before v4 has no fear value and must score with the rule inert.

#### 17. `eval/dev.jsonl`, `eval/test.jsonl` (Modify)

* **Type / Scope**: Data.
* **Proposed Changes**: Every row gains the boolean `fear` value from Phase 0, per the four tripwire rows. No text, label or `also_ok` changes.

### Phase 5 — Docs and version

#### 18. `README.md` (Modify)

* **Type / Scope**: Documentation, the user-facing source of truth.
* **Proposed Changes**: Correct the claims that change: two questions become three; the sensitivity table gains the fear column; the rules paragraph describes the fear bypass and its order; the 102-post real-feed paragraph is marked as quality-only; the results table gains the fear metric and the caveat; a new paragraph states plainly that fear filtering is taste and overrides the top-of-file design rule for that axis; the corrections section explains the v3/v4 split; the cache/repeat purge and the cold rollback are stated; session stats are not reset by Clear cache. Fix the test-count drift while there.

#### 19. `package.json` and `public/manifest.json` (Modify)

* **Type / Scope**: Build metadata.
* **Proposed Changes**: Version `0.18.3` → `0.19.0` in both, per `AGENTS.md` (new user-visible behaviour, pre-release minor). `npm run build` after the bump.

### Tests

#### 20. `tests/helpers.ts` (Modify)

* **Type / Scope**: Test fixtures.
* **Proposed Changes**: `chatResponse` (which builds the `answers` object field by field) gains an optional fear answer; `modelJson` needs no change because it only serialises. `cls()` gains an optional `fear` argument. The default remains "no fear answer" so the inert path is the default.

#### 21. `tests/systemone.test.ts` (Modify)

* **Type / Scope**: Unit tests.
* **Proposed Changes**: The request contains the fear question with its text; a response with fear parses it; a response without fear parses and omits the field; a non-numeric or out-of-range value is omitted; a fear score above threshold on a post whose evidence and reasoning clear the substance veto still collapses, and its reason is the fear sentence, not a quality one.

#### 22. `tests/policy-fear.test.ts` (Create)

* **Type / Scope**: Unit tests.
* **Proposed Changes**: Fear fires at and above each threshold, not below; a missing fear value never collapses; fear beats hype and quality in the order and sets `cause` and `decidingScore`; the substance veto cannot rescue a fear collapse; an Advanced override moves both thresholds by the same offset and clamps at 0.50–0.99; `cause` is absent for keep and highlight.

#### 23. `tests/presenter.test.ts` (Modify)

* **Type / Scope**: DOM tests.
* **Proposed Changes**: Review label shows the deciding score and the printed cause word (`fear`, `hype`, `quality`); the collapsed bar names the cause; the hover breakdown includes fear; fear text is inserted as text, never HTML.

#### 24. `tests/controller.test.ts` (Modify)

* **Type & Scope**: Integration tests.
* **Proposed Changes**: `cause` and `decidingScore` reach the view; per-cause counts include promoted, cached and copied verdicts; overrides, reveal and re-judge paths unchanged; a post with no fear answer behaves as today.

#### 25. `tests/background.test.ts` (Modify)

* **Type & Scope**: Service-worker tests.
* **Proposed Changes**: `fearUnanswered` increments when the answer is absent; it does not increment when `fearSupported` is false; Test connection warns with the model name and stores `fearSupported: false` when the probe lacks the answer or is rejected; `emptyStats()` includes the new keys.

#### 26. `tests/corrections.test.ts` (Modify)

* **Type & Scope**: Unit tests.
* **Proposed Changes**: A stored `cause` survives the export and `rowsToInputs`; `correctionReport` splits wrongly hidden and missed per cause; rows without a cause are unlabelled; the existing v3 "older prompt" list still renders.

#### 27. `tests/eval.test.ts`, `tests/eval-stored.test.ts` (Modify)

* **Type & Scope**: Eval tests.
* **Proposed Changes**: A synthetic row without a fear label is rejected with its id; unlabelled correction rows are excluded from both sides; `--mode repeats` and `--mode stored` run unchanged; the metrics split quality and fear correctly on a small fixture; `--mode stored` prints the version note for a v3 group.

#### 28. `tests/popup.test.ts` (Modify)

* **Type & Scope**: Popup tests.
* **Proposed Changes**: Both thresholds are shown per preset and reflect an Advanced override; the cause split and unanswered count render; the Advanced help says both thresholds shift; the one-line prompt-change notice appears and no second group is created.

#### 29. `tests/bundle.test.ts`, `tests/security.test.ts` (Modify)

* **Type & Scope**: Boundary and bundle tests.
* **Proposed Changes**: The popup bundle still has no Node imports; the new strings do not open an HTML path; the content-script boundary still rejects unknown verdicts and fingerprints. Existing tests should pass unchanged; add one case if the classification shape changes what the boundary accepts.

### Verification Plan

* **Build**: `npm run build` (writes `dist/` with the bumped manifest).
* **Types**: `npm run typecheck`.
* **Unit and integration**: `npm test` (also once with `SIGNAL_TEST_SLOW_HASH=60`).
* **Eval, offline**: `npm run eval -- --file ~/Downloads/signal-feedback.jsonl --mode stored` prints the version note for the v3 group; `--mode repeats` still runs on `eval/repeats.jsonl`.
* **Eval, labelled**: run `eval/dev` and `eval/test` with the configured model after Phase 0; record fear precision, coverage, the quality false-positive rate on `fear: false` rows, and per-cause counts. Adjust the proposed thresholds only if the numbers justify it, and record the before/after in the README.
* **Provider capability**: probe the primary and backup providers with the fear question before shipping. Record in the README which ones answer it. If a provider rejects it, confirm the extension classifies with the original question set and the popup says so.
* **Manual, provider without fear**: point at a model that ignores the question and confirm the feed behaves as before, `fearUnanswered` moves, and Test connection warns with the model name.
* **Manual, feed**: Review mode, check the cause and score on bars, press Interested on a fear collapse, confirm the correction stores the cause and the one-line prompt-change notice is visible.

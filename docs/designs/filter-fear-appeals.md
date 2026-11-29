# Filter fear appeals from the LinkedIn feed

* **Author:** Mohit Ranka
* **Status:** Proposed
* **Date:** 2026-11-29

--------------------------------------------------------------------------------

## Overview

Signal collapses low-quality posts in a LinkedIn feed using a decision model the user configures. The model answers two independent questions — is this confidently low quality, is this notably valuable — plus five supporting signals, and the policy turns those answers into collapse, keep or highlight.

This design adds a third independent question: how strongly the post is a fear appeal about the reader's livelihood, industry or economy. The policy collapses a post when that probability passes a threshold that rides the existing Relaxed / Balanced / Strict control, and it does so before the substance veto, so a well-argued doom post no longer survives on the strength of its evidence. The question is asked in the same request as the existing ones, so there is no extra network call.

The change is a taste filter for one axis. It deliberately overrides the rule stated at the top of the README — that a wrongly hidden good post costs more than a missed bad one — because a measured, well-argued post about layoffs is exactly what the user wants removed. The README must present it that way: a preference, not a quality improvement. Every quality number in the repo is computed on the quality axis and must either exclude fear appeals or say that it includes them.

## The Problem

The model's "low quality" question covers fearmongering only as one flavour of noise. The user's export holds 48 corrections; 15 came from an older model and prompt and are excluded, leaving 33 scored. Of those, 32 are marked as posts the user wanted hidden and one as a post they wanted kept. On the 22 wanted-hidden posts the model judged `keep` (18) or `highlight` (4), the quality rule does not fire. Ten of the 18 have evidence or reasoning at or above the substance veto, so the existing policy blocks a collapse even when the model does call them noise.

Two examples from the export:

- "I'm worried that the entry-level job market for software developers is getting harder…" — model verdict `keep`, evidence and reasoning high enough to survive any threshold.
- "The job market isn't collapsing. It's just not welcoming everyone either…" — model verdict `collapse` at 0.65 confidence, then rescued by the substance veto.

The gap is not confidence and not the cut-off. It is that the model is answering a different question from the one the user wants answered. The existing signals cannot be stretched to cover it: a rule loose enough to catch half of the 18 also hides ordinary harmless posts, and every rule that catches the substantive half must bypass the veto that exists to protect reasoned writing.

## Goals

* Hide fear appeals about the reader's livelihood, industry or economy, including flat bad news and warnings with a stated action, at all three sensitivities by default.
* Leave politics, grievance and personal misfortune untouched.
* Ask the question in the same System One request, adding no HTTP round trip and no added model call.
* Make every collapse say which rule caused it, on the bar and in the hover breakdown, with the score that decided it.
* Store the fear probability with every classification so corrections, exports and later scoring can use it; store "not assessed" distinctly from any number.
* Never hide a post because the provider omitted the answer: the rule stays inert, and the omission is counted.
* Measure the new rule honestly: fear precision and coverage against a label on every synthetic eval row, the quality false-positive rate reported on `fear: false` rows, and a per-cause collapse count. Measured by those numbers plus the label-bias note, not by a claim of accuracy.
* Keep the existing corrections data visible after the prompt version moves from v3 to v4.

## Non-Goals

* Rewriting the question wording from annotations. The shipped calibrator only fits the collapse threshold to stored corrections; it does not change what the model is asked.
* A separate fear switch, slider or provider setting. One control, two thresholds.
* Politics, grievance, personal misfortune, or a general "negativity" score.
* Re-labelling eval rows to bring the existing false-positive number down. The fear label is added so the new rule can be measured; the old number is not redefined.
* A general multi-axis policy engine or a rule table. Three named checks in fixed order, no more.
* Changes to the repeated-template matcher, the cache eviction policy, or the backup provider's failover rules beyond what the prompt version bump forces.
* Any backend, telemetry or remote configuration.

## Open Questions

None outstanding. The fear thresholds live in the Policy section and are confirmed or moved by the labelled run described in the implementation plan; that is a measurement step, not an open design choice.

## Critical User Journeys

### CUJ 1: A reasoned fear appeal disappears in Active mode

* **Given**: Signal is on, mode Active, Balanced, a provider that answers the fear question.
* **When**: The feed loads a well-argued post about layoffs with evidence and reasoning above the substance veto.
* **Then**: The post collapses; the bar says "Collapsed · bad news framed to alarm"; hovering lists the fear score; the session line counts it under fear.

### CUJ 2: Politics and personal news stay

* **Given**: The same settings.
* **When**: The feed loads a political argument and a post about a family illness.
* **Then**: Both are judged as before; fear does not fire; nothing changes in how they render.

### CUJ 3: The provider does not answer the question

* **Given**: A model or deployment that returns no `fear` answer, or rejects the question.
* **When**: Test connection runs, or a post is classified before that.
* **Then**: The post is judged by the quality rule exactly as today; `fearUnanswered` increments when the answer is expected and absent; **Test connection** warns, names the model, and records `fearSupported: false`; the popup shows one line; the question is omitted from later requests and the feed keeps working.

### CUJ 4: A post is wrongly hidden by the new rule

* **Given**: Review mode after v4.
* **When**: A fear collapse appears and the user presses Interested.
* **Then**: The post is restored, the correction is stored with its classification including the fear score, and the bar shows the collapse was a fear collapse so the mistake can be attributed to that axis.

## Technical Plan (Architecture)

### The request

`src/classifier/systemone.ts` builds one request per post: `state` carries the post text, `questions` carries the two `noul` questions (`noise`, `standout`) and five `score` signals. The fear question joins that object as a third `noul`:

- Prompt: "Does this post push fear or anxiety about the reader's own job, income, industry or economy — through bad news, warnings or doom — even when it is well argued or names an action to take? Ignore politics, personal misfortune and pessimism about a technical capability."
- `true`: "Primarily alarm about the reader's livelihood, industry or economy."
- `false`: "Politics, personal misfortune, technical assessment, ordinary news, or unclear."

The last sentence is what keeps a post like "agents won't handle procurement well; pilots showed 70%" out: that is pessimism about a capability, not a threat aimed at the reader. The wording is the only place the two exclusions are enforced, so it is part of the prompt version.

Because the question is added to the same object, the cost is tokens only: one more question in a request that already carries seven. No second call, no extra latency beyond the model's existing answer time.

### Data flow

```text
LinkedIn post
   |
   v
content script (text only, capped)
   |
   v
service worker  -- cache key: (prompt v4, model, content) --> hit? reuse verdict
   |
   v
POST {state:{post}, questions:{noise, standout, fear, 5 signals}}
   |
   v
parseSystemOne  -->  Classification { decision, confidence, signals, fear? }
   |                                   |
   |                                   +-- fear omitted when the answer is absent
   v
decide(c, sensitivity) --> PolicyResult { outcome, cause?, decidingScore, reason }
   |
   +--> presenter: bar names the cause and the score that decided it
   |
   +--> storage: cache (raw), feedback record (classification + cause), page stats (per cause)

corrections -> popup: grouped by (model, prompt version); older prompt kept, labelled; cause shown
eval rows   -> loader requires a fear label on synthetic rows -> report: fear precision/coverage, quality FPR on `fear: false`, per-cause counts
```

System One is the decision API the extension speaks. A `noul` question is answered as P(true) in 0–1; a `score` question is a three-level rubric mapped to 0, 0.5 and 1. The **substance veto** is `max(evidence, reasoning) >= 0.50 / 0.60 / 0.75` for Relaxed / Balanced / Strict; the **noise requirement** is `max(sensationalism, engagement_bait) >= 0.4` or `originality <= 0.25`. The fear rule bypasses both, which is why its reason must come from the rule that fired rather than from the model's verdict.

### Parsing and storage

- `Classification` gains `fear?: number`, range 0–1. `parseSystemOne` reads `answers.fear.noul`; a finite number in range is stored, anything else is omitted. It never throws on a missing fear answer, unlike `noise`/`standout`, because an older model or a different deployment may answer differently.
- `coerceClassification` (`src/classifier/parse.ts`) already rebuilds the object from a whitelist. It gains the same rule: copy `fear` only when it is a finite number in 0–1; otherwise omit the field entirely. It must not use the `0.5` default that missing signals get: the fear rule fires above a threshold, and a neutral value in a field whose absence is meaningful cannot be told apart from an assessed one.
- `ClassificationRecord` gains `cause?: 'fear' | 'hype' | 'noise'`, written when feedback is stored, and carried by the export and `rowsToInputs`. Rows without one are unlabelled, never guessed. This is what lets the corrections report attribute a mistake.
- The cache stores the object as-is, so v4 entries carry fear without a schema change. Repeat-index entries carry a `scope` field of `${PROMPT_VERSION}|${model}`; entries are keyed by the full cache key and filtered by that field, never by a key prefix, because model ids may contain `|`.
- `usefulness` stays in `SIGNAL_NAMES`. Removing the dead signal is unrelated to this change and touches five test fixtures; it is listed under Future Improvements.

### Policy

`decide()` (`src/policy.ts`) gets three named checks in this fixed order:

1. **Fear.** Fire when `fear` is present and `fear >= FEAR_CONFIDENCE[sensitivity]`. Bypasses the substance veto and the noise requirement. Cause `fear`.
2. **Hype.** Existing rule, unchanged threshold, now returns cause `hype` instead of silently winning by line order.
3. **Quality.** Existing confidence + substance veto + noise requirement. Cause `noise`.

First match wins, so a post that is both a fear appeal and sensational gets the fear reason, which is the more specific statement.

Proposed starting values, mirroring the quality table, to be measured against the labelled rows before implementation:

| Sensitivity | Quality threshold | Fear threshold |
|---|---|---|
| Relaxed | 0.70 | 0.80 |
| Balanced | 0.60 | 0.70 |
| Strict | 0.50 | 0.60 |

`PolicyResult` gains `cause?: 'fear' | 'hype' | 'noise'` and `decidingScore: number`, both set only on a collapse. `decidingScore` is the fear score for `fear`, `max(sensationalism, engagement_bait)` for `hype`, and `confidence` for `noise`. The feed reason for a collapse comes from the cause through `collapseReason(cause, signals)`, exported from `src/classifier/systemone.ts` next to `reasonFor`:

- `fear`: "Bad news or a warning framed to alarm."
- `hype`: existing hype sentences, chosen by the same signals as today.
- `noise`: existing quality sentences.

`reasonFor` stays the source for the stored model-side sentence and for keep and highlight; the policy replaces the displayed sentence for a collapse with `collapseReason(cause, signals)`. The record's `cause` is what lets an export or a correction say which rule decided. No collapse may render a sentence that praises the post, and a test asserts the high-evidence fear case.

An explicit `collapseThreshold` from Advanced shifts both thresholds by the same offset from their preset values, clamped to 0.50–0.99, so a user who raises it to stop over-hiding is not left with fear firing at the preset.

### Presentation

- The review bar shows `decidingScore` for a fear or hype collapse: "Signal: would collapse · fear 84%", "· hype 92%". The quality rule, which is the baseline, keeps its existing "would collapse 93%" form, where confidence is the deciding score.
- The collapsed bar names the cause only for the new axes ("Collapsed · fear", "Collapsed · hype"); a quality collapse reads "Collapsed" as before.
- `whyBreakdown` gains fear, so the hover panel lists the number that caused the collapse.
- The kept bar's veto vocabulary is unchanged; a veto only describes why a collapse was withheld, and fear never vetoes.

### Stats and diagnostics

- Per-cause collapse counts live in `PageStats`, incremented where `decide()` runs (`src/content/controller.ts`), so promoted, cached, copied and fresh verdicts all count. `fearUnanswered` lives in `Stats`, incremented when a response lacks the answer while the provider is expected to support it. `emptyStats()` gains the new keys.
- The popup shows "this tab: N collapsed (fear F, hype H, noise Q)" and counts unanswered fear answers next to failures. Session stats are not reset by Clear cache; the README says so.
- **Test connection** sends the probe with the fear question. If the answer is absent or the request is rejected, it warns, names the model, and records `fearSupported: false`; when the flag is false the question is omitted from later requests and the rule is inert. No second request is required.

### Corrections after the prompt moves to v4

- `partitionCorrections` keeps its behaviour: v3 records are excluded from the current-model table.
- The popup keeps its existing excluded list (the "older prompt" pill) and adds one line: what changed, that the marks are kept, and that they can be re-scored by exporting and re-classifying. No second group is added.
- `correctionReport` gains a per-cause breakdown using the stored `cause`, so a fear mistake is not counted as a quality mistake. The table does not merge the two prompt versions into one number.

### Eval

- `Row` gains an optional boolean fear label (`fear?: boolean`). `loadDataset` requires it on synthetic rows and rejects a missing value with the row id; `--mode repeats`, `--mode stored` and `source: 'user-feedback'` rows are exempt. An unlabelled row is excluded from both the fear metrics and the quality false-positive denominator, never treated as `fear: false`.
- The label is descriptive: it says the post is a fear appeal, not that it should be hidden. Fear is reported as precision (share of fear-rule collapses on `fear: true` rows) and coverage (share of `fear: true` rows the rule collapses), never "recall".
- `Metrics` gains per-cause collapse counts; `falsePositiveRate` and `falsePositives` are computed on `fear: false` rows. `collapsePrecision`, `collapseRecall`, the highlight metrics, the confusion matrix and `n` keep their current denominator and carry a printed footnote that they include fear rows.
- `formatMetrics` prints the fear line, the per-cause counts, the footnote, and a note that the labels were written by the same person who chose the rule.
- `--mode stored` on an older-prompt export prints that the fear rule was inert for that group rather than a bare confusion matrix.

### Cache and repeat index on upgrade

**Decided: purge both.** On first load, `src/background/store.ts` deletes cache keys whose prompt segment differs from the current version, and `src/background/repeatIndex.ts` deletes entries whose `scope` field differs, comparing the field and never a key prefix. Both run before the first classification. That reclaims the 10 MB quota share and the 2,000-entry signature cap, and the popup's size numbers stop counting dead entries. A rollback to the previous build starts with a cold cache; that is accepted. The cleanup is bounded, leaves no partial state, and is covered by `tests/store-first-load.test.ts`. The README says so.

## Alternatives Considered

### Alternative A: Stretch the existing signals instead of asking a new question

Use `max(sensationalism, engagement_bait)` or `originality` as a collapse rule, or lower the hype threshold.

* **Pros**: No prompt version bump, no new stored field, no migration. Reuses numbers the model already returns.
* **Cons**: Measured on the 33 scored rows, no setting reaches the intent. The rules that catch half the misses (bait/sensationalism ≥ 0.3, originality ≤ 0.5) are loose enough to hide ordinary harmless posts, and the other half are blocked by the substance veto regardless of the numbers.
* **Reason for rejection**: It does not solve the case that motivated the change — substantive bad news — and the settings that catch anything else trade one kind of over-hiding for another with no measurement to compare them.

### Alternative B: Reword the noise question to include fear

Change `NOISE` so "low quality" explicitly includes fear appeals about the reader's livelihood.

* **Pros**: No new question, no new field; the existing confidence and threshold machinery is reused.
* **Cons**: Conflates quality with taste. The substance veto still rescues the reasoned posts the user wants removed, so the wording change alone does nothing unless the veto is also broken for everyone. The reason vocabulary and the quality metric stop meaning what they say.
* **Reason for rejection**: It hides a second axis inside the first, and the existing numbers become uninterpretable rather than merely changed.

### Alternative C: Add fear to `SIGNAL_NAMES`

Treat the new answer as a sixth signal, alongside `originality` and the rest.

* **Pros**: Smallest code change: the parse loop and the signal type already exist. Estimated at about three lines.
* **Cons**: Missing signals are filled with `0.5`. The fear thresholds are 0.60–0.80, so a default would not mass-collapse as first written; the real defect is different. A neutral `0.5` in a field whose absence is meaningful cannot be told apart from an assessed value, so a provider that omits the answer and a provider that answers `0.5` look the same, and no record can say "not assessed". Once the thresholds move during measurement, the default also becomes a live firing value.
* **Reason for rejection**: The persisted shape needs an absent value with its own meaning. Reusing the "missing means neutral" convention erases the distinction the rule depends on.

### Alternative D: Ship the new rule off by default until labelled data exists

Gate the bypass behind a setting, default off.

* **Pros**: No unmeasured over-hiding; the user opts in after seeing numbers.
* **Cons**: The user asked for the rule on and would have to enable it manually; a hidden switch adds a setting and a second state to test.
* **Reason for rejection**: Declined by the owner. The reviewers' measurement requirement is kept through per-cause counts, stored fear scores and labelled eval rows instead.

### Alternative E: Give fear its own switch and slider

A separate toggle and threshold, independent of Relaxed / Balanced / Strict.

* **Pros**: Two axes can be tuned separately; the corrections table could attribute errors cleanly.
* **Cons**: Two controls to explain and test; the user has to reason about a second scale; the preset copy stays honest.
* **Reason for rejection**: Declined by the owner. One control, two thresholds, with both numbers printed so the coupling is visible.

### Alternative F: Ask fear in a second request

Keep the existing request untouched and send a second call for the fear question.

* **Pros**: No change to the existing answer shape; the fear question could be skipped for posts the quality rule already collapses.
* **Cons**: Doubles requests, latency and cost for one probability that fits in the same object.
* **Reason for rejection**: The protocol takes many questions per request; splitting them multiplies quota for no benefit.

### Alternative G: Local keyword rules for doom

Collapse posts matching a list such as "layoff", "market crash", "industry is dying".

* **Pros**: No prompt change, no API cost, instant.
* **Cons**: Brittle across languages and phrasing; catches flat reporting of real news and misses the calm, well-written fear appeal that is the actual problem; no way to exclude politics without a second list.
* **Reason for rejection**: It fails the case that motivated the change and adds a maintenance surface that will never be complete.

### Alternative H: Re-label the eval rows so the false-positive rate stays flat

Treat fear appeals as `collapse` in the existing labels.

* **Pros**: The headline number does not move, so the README needs no explanation.
* **Cons**: The gate defines the ground truth it is scored against; the number stops being evidence. Quality mistakes and taste mistakes become indistinguishable.
* **Reason for rejection**: The user chose labels as a second measurement, not as a rewrite. The quality rate is reported on non-fear rows and the fear rate separately.

--------------------------------------------------------------------------------

## Non-Functional Requirements

* **Privacy**: the new question asks about the post only. No new data leaves the machine; the stored `fear` value is model output, like the other signals, and the export keeps its existing shape plus that number. Feedback already stores the classification, so no new post text is stored.
* **Cost**: one question per post in an existing request. The measured request is about 790 input tokens; the new question adds a few dozen. No extra HTTP request, so retries, timeouts and the backup-provider rules are untouched.
* **Performance**: no change to cache lookups, repeat-index matching or the 1500px prefetch rule. The policy adds one comparison.
* **Rollout and rollback**: the prompt version moves to v4, so every cached verdict and repeat signature is stale. The purge under Cache and repeat index runs on first load; a rollback to the previous build therefore starts with a cold cache. That cost is accepted.
* **Failure behaviour**: any parse failure leaves the post as LinkedIn drew it, as today. A missing fear answer is not a parse failure: the rule is inert and counted.

### Additional Resources

* `docs/designs/implementation-plan-fear-appeals.md`: the phase-by-phase file list, tests and verification steps.
* `concepts_brief.md` in this repository: the brainstorm record, the six-lens review and the resolved blockers.
* `README.md`: the user-facing behaviour this design changes, including the sensitivity table, the rules paragraph and the evaluation results.
* The user's exported feedback (`signal-feedback.jsonl`): 48 rows, of which 15 came from an older model and prompt and 33 are scored. It is the evidence for the problem and the source of the two examples.
* `docs/design-repeats.md` and `docs/architecture-decision.md`: the conventions this change follows for prompt versioning, caching and review mode.

### Future Improvements

* **Per-rule calibration.** The threshold fit is shipped in the popup. Fitting the hype and substance gates the same way needs labels with the rule that fired on both sides, which newer corrections will carry.
* **Remove the dead `usefulness` signal.** It is asked by nobody, always neutral, and touches five test fixtures. Its own change, with its own file list.
* **A separate fear value.** If Review mode shows the two axes confusing users, the coupling chosen here can be split without changing the stored shape.
* **Question-set versioning.** `PROMPT_VERSION` currently covers every question. A per-question version would let one question change without re-buying the whole cache; not worth it until a second question changes.

--------------------------------------------------------------------------------

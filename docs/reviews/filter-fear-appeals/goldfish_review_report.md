# Goldfish Annotated Review Report

**Status:** resolved
**Resolution:** 18 proposed fixes applied (B1-B6, M1-M8, N1-N4); 1 contested (Stage 5's "purge is premature" — accepted trade-off); 1 partially escalated (full glossary request — protocol and gate definitions added, the rest rests on repository links); 0 declined; 0 unaddressed.
**Target:** `docs/designs/filter-fear-appeals.md` (full file)
**Sources:** Stage 5-9 reports in this directory; consolidated into 6 blockers, 6 majors, 4 nits.

## Prioritized Findings & AI Suggestions

### B1. Phase 0 labels a post the prompt excludes, and the metric has no positive class [`egm-implementation-readiness`, `egm-codebase-details`, `egm-design`, `egm-comprehension`] — Severity: High

* **Affected Scope:** [L19-L26](docs/designs/filter-fear-appeals.md#L19-L26) (The Problem), [L149-L154](docs/designs/filter-fear-appeals.md#L149-L154) (Eval), [L281-L283](docs/designs/filter-fear-appeals.md#L281-L283) (Phase 0)
* **Discrepancy Description:** Phase 0 labels `ai-doom-reasoned` as `fear: true` in both splits, but `test-057` is the procurement-pessimism post the prompt says must be false. `fear: true` is also descriptive, not prescriptive, so "recall" has no defined positive class.
* **Rationale:** A metric scored against a label the prompt forbids measures the wrong thing; a content label cannot say whether a collapse was wanted.
* **AI Suggestion:** PROPOSE FIX
* **Justification:** Verified both rows. `dev-056` is an organisational warning about review capacity (`dev.jsonl:56`), which is about the reader's work and is `true`. `test-057` is explicitly "pessimistic about AI agents handling procurement", which the prompt excludes, so it is `false`. `dev-040` (entry-level dev market) is `true`. The metric contract must be stated or the implementer invents one.
* **Proposed Edit:**
    * Location: Phase 0, L283.
    * Change: replace the tripwire sentence with: "`dev-056` and `dev-040` are `fear: true`; `test-057` is `fear: false` because it is capability pessimism, which the prompt excludes. The label is descriptive: it says the post is a fear appeal, not that it should be hidden."
    * Location: Eval, L151-L154.
    * Change: add: "Fear is scored as precision (share of fear-rule collapses on `fear: true` rows) and coverage (share of `fear: true` rows the rule collapses). `falsePositiveRate` is computed on `fear: false` rows; `collapsePrecision`, `collapseRecall`, `highlight*`, the confusion matrix and `n` keep their current denominator and carry a printed footnote that they include fear rows. `falsePositives` is filtered the same way as the rate."

### B2. A required `Row.fear` breaks `--mode repeats`, `--mode stored` and the corrections path [`egm-codebase-details`, `egm-design`, `egm-comprehension`] — Severity: High

* **Affected Scope:** [L151](docs/designs/filter-fear-appeals.md#L151), [L369-L371](docs/designs/filter-fear-appeals.md#L369-L371), [L432](docs/designs/filter-fear-appeals.md#L432)
* **Discrepancy Description:** `loadDataset` is shared by every mode; `eval/repeats.jsonl` has no label; `--mode stored` runs on exports whose v3 rows cannot have one; `toPrediction` builds rows without a fear value. Required means typecheck failure or corrections leaking into the quality rate.
* **Rationale:** Verified `src/corrections.ts:37-41`, `eval/run.ts:43-49`, `eval/lib.ts:11-41`.
* **AI Suggestion:** PROPOSE FIX
* **Justification:** Making the label optional and requiring it only where quality is scored keeps every documented command working and keeps unlabelled corrections out of both sides.
* **Proposed Edit:**
    * Location: Eval, L151.
    * Change: "`Row` gains `fear?: boolean`. `loadDataset` requires it for `source: 'synthetic'` rows and rejects a missing value with the row id. `--mode repeats`, `--mode stored` and `source: 'user-feedback'` rows are exempt; an unlabelled row is excluded from both the fear metrics and the quality false-positive denominator, never counted as `fear: false`."
    * Location: Item 15, L369-L371.
    * Change: "`Row` is declared in `src/scoring.ts:9-33`; add the optional field there and validate it in `eval/lib.ts`."

### B3. The purge is stated three ways, names the wrong file, and has no test or reset rule [`egm-zoom-out`, `egm-structural`, `egm-style`, `egm-implementation-readiness`, `egm-codebase-details`] — Severity: High

* **Affected Scope:** [L156-L158](docs/designs/filter-fear-appeals.md#L156-L158), [L259](docs/designs/filter-fear-appeals.md#L259), [L344-L349](docs/designs/filter-fear-appeals.md#L344-L349)
* **Discrepancy Description:** "Decided: purge both" (L158) against "the purge decision is open" (L259) and "add the scope cleanup here or in the store" (L344). Item 11a puts repeat-index cleanup in `store.ts`; the index lives in `repeatIndex.ts` and must be filtered by `e.scope`, not a key prefix.
* **Rationale:** Verified `src/background/repeatIndex.ts:30-39, 54-59`; keys split at the last `|`, so prefix parsing is unsound. No test is named and no stats reset exists.
* **AI Suggestion:** PROPOSE FIX
* **Justification:** One location per store, one test, one stated reset rule removes the contradiction and the unsound implementation.
* **Proposed Edit:**
    * Location: L259.
    * Change: "the prompt version moves to v4; v3 cache and repeat entries are purged on first load (see Cache and repeat index). A rollback starts cold."
    * Location: L344.
    * Change: "No change in this file for the purge; it lives in `store.ts` (cache, first load) and `repeatIndex.ts` (entries whose `e.scope` differs)."
    * Location: Item 11a, L346-L349.
    * Change: "Cache: delete keys whose prompt segment differs on first load in `store.ts`. Signatures: delete entries whose `scope` field differs in `repeatIndex.ts`, comparing the field, never a key prefix. Add `tests/store-first-load.test.ts` cases for both. Session stats, including `fearUnanswered` and per-cause counts, follow existing behaviour: they are not reset by Clear cache, and the README says so."

### B4. A provider may reject the question, and only omission is designed for [`egm-design`] — Severity: High

* **Affected Scope:** [L96-L98](docs/designs/filter-fear-appeals.md#L96-L98), [L141](docs/designs/filter-fear-appeals.md#L141), [L174-L178](docs/designs/filter-fear-appeals.md#L174-L178)
* **Discrepancy Description:** The design assumes an unknown question is ignored. It may be rejected, and System One is the only path, so every classification would fail.
* **Rationale:** Unknown provider behaviour, unverifiable from the repository; must be measured.
* **AI Suggestion:** PROPOSE FIX
* **Justification:** A capability check at Test connection, stored as one boolean, handles both ignore and reject without a per-provider question set or a global version split.
* **Proposed Edit:**
    * Location: Stats and diagnostics, L141.
    * Change: "Test connection sends the probe with the fear question. If the answer is absent, it warns and records `fearSupported = false`; if the request is rejected, it records the same and reports the provider error. When `fearSupported` is false, `systemOneBody` omits the fear question and the rule is inert; the popup shows one line naming the model. Remove 'if a second request is required'."
    * Location: CUJ 3, L174-L178.
    * Change: add rejection to the Given/When/Then and the restore path.

### B5. The per-cause counter is planned where no decision is made [`egm-zoom-out`, `egm-codebase-details`] — Severity: High

* **Affected Scope:** [L137-L141](docs/designs/filter-fear-appeals.md#L137-L141), [L300](docs/designs/filter-fear-appeals.md#L300), [L338-L339](docs/designs/filter-fear-appeals.md#L338-L339)
* **Discrepancy Description:** `handlers.ts` and `classifyService.ts` never call `decide()`. Cache hits, promoted posts and copied verdicts would be missing from a background counter, so the split would not sum to the total.
* **Rationale:** Verified `src/content/controller.ts:56,150-164,497`; `emptyStats()` at `src/background/store.ts:413-422` is outside the file list and a missing key yields `NaN` on first bump.
* **AI Suggestion:** PROPOSE FIX
* **Justification:** Count in `pageStats`, where the outcome exists, and initialise the keys.
* **Proposed Edit:**
    * Location: Stats and diagnostics, L137-L141.
    * Change: "Per-cause counts live in `PageStats`, incremented where `decide()` is called in `controller.ts`, so promoted, cached, copied and fresh verdicts all count. `emptyStats()` gains the new keys. `fearUnanswered` is incremented in `classifyService.ts` when a response lacks the answer and a provider is expected to support it."
    * Location: Items 10 and 11.
    * Change: item 10 removes the per-cause counting; item 11 keeps only `fearUnanswered`.

### B6. The cause plumbing has no owner and the stored reason contradicts the bar [`egm-implementation-readiness`, `egm-codebase-details`, `egm-comprehension`] — Severity: High

* **Affected Scope:** [L104-L128](docs/designs/filter-fear-appeals.md#L104-L128), [L130-L135](docs/designs/filter-fear-appeals.md#L130-L135), [L290](docs/designs/filter-fear-appeals.md#L290), [L312-L322](docs/designs/filter-fear-appeals.md#L312-L322)
* **Discrepancy Description:** `decidingScore` is used but never added to `PolicyResult`; the collapse-reason helper is unnamed and split across files; `parseSystemOne` still stores a signal-derived quality sentence for a collapse.
* **Rationale:** Verified `src/classifier/systemone.ts:128`, `src/policy.ts:37-44`; stored reasons flow to feedback and exports.
* **AI Suggestion:** PROPOSE FIX
* **Justification:** Name the field, name and place the helper, and record the cause with the stored classification so feedback and exports agree with the bar.
* **Proposed Edit:**
    * Location: Policy, L116-L128.
    * Change: "`PolicyResult` gains `decidingScore: number` (fear score for `fear`, `max(sensationalism, engagement_bait)` for `hype`, `confidence` for `noise`). `collapseReason(cause, signals)` is exported from `src/classifier/systemone.ts` next to `reasonFor`; `decide()` imports it and sets `reason` from it. `parseSystemOne` keeps `reasonFor` for keep and highlight only."
    * Location: storage.
    * Change: "`ClassificationRecord` gains `cause?: 'fear' | 'hype' | 'noise'`, written by the background when feedback is stored; the export row and `rowsToInputs` carry it. `classification.reason` stays the model-side sentence; the record's cause and the policy's displayed reason are the bar's."

### M1. The Advanced override leaves fear firing while quality is tuned down [`egm-design`, `egm-zoom-out`] — Severity: Medium

* **Affected Scope:** [L42](docs/designs/filter-fear-appeals.md#L42), [L116-L120](docs/designs/filter-fear-appeals.md#L116-L120), [L312](docs/designs/filter-fear-appeals.md#L312)
* **Discrepancy Description:** "One control, two thresholds" is not true: Advanced overrides only quality.
* **Rationale:** Verified `src/policy.ts:31-32,54`; popup field at `src/popup/popup.ts:76,135`.
* **AI Suggestion:** PROPOSE FIX
* **Justification:** A single offset applied to both thresholds preserves the override's meaning without adding a second control.
* **Proposed Edit:**
    * Location: Policy, item 5 and Presentation.
    * Change: "An explicit `collapseThreshold` shifts both thresholds by the same delta from their preset values, clamped to 0.50–0.99. The popup prints the resulting fear threshold next to the field."

### M2. The corrections report cannot name the cause [`egm-zoom-out`] — Severity: Medium

* **Affected Scope:** [L143-L147](docs/designs/filter-fear-appeals.md#L143-L147), [L348-L363](docs/designs/filter-fear-appeals.md#L348-L363)
* **Discrepancy Description:** `correctionReport` reads `score().confusion`, so a fear mistake is a generic "wrongly hidden".
* **Rationale:** Verified `src/corrections.ts:103-121`, `src/popup/popup.ts:348-363`.
* **AI Suggestion:** PROPOSE FIX
* **Justification:** The cause is now stored (B6), so the report can count per cause without new model data.
* **Proposed Edit:**
    * Location: Corrections, L143-L147.
    * Change: "`correctionReport` gains a per-cause breakdown using the stored `cause`; rows without one count as unlabelled. The popup prints 'wrongly hidden: n (fear f, hype h, noise q)' when any cause is present."

### M3. The evidence claims are inconsistent, and one alternative rests on an arithmetic error [`egm-style`, `egm-structural`] — Severity: Medium

* **Affected Scope:** [L19](docs/designs/filter-fear-appeals.md#L19), [L32](docs/designs/filter-fear-appeals.md#L32), [L193](docs/designs/filter-fear-appeals.md#L193), [L208-L210](docs/designs/filter-fear-appeals.md#L208-L210), [L266](docs/designs/filter-fear-appeals.md#L266)
* **Discrepancy Description:** 48 exported rows, 33 scored, 32 marked collapse; the document uses 48 and 33 interchangeably. "On real posts it does not fire" generalises from one feed. "No measurable latency" claims a measurement not taken. Alternative C is rejected because 0.5 would fire at Strict's 0.5 quality threshold, but the fear thresholds are 0.60-0.80, so it would not.
* **Rationale:** Verified against the export: 48 rows, 15 from `jev-1.14`/v2, 33 scored, 32 collapse, 1 rescued.
* **AI Suggestion:** PROPOSE FIX
* **Justification:** One sentence with all five numbers and a corrected rejection keep the evidence checkable.
* **Proposed Edit:**
    * Location: The Problem, L19.
    * Change: "The export holds 48 corrections; 15 came from an older model and prompt and are excluded, leaving 33 scored. Of those, 32 are marked as posts the user wanted hidden and one as a post they wanted kept. On the 22 in that set the model judged `keep` or `highlight`, the quality rule does not fire."
    * Location: Goals, L32; Alternatives A, L193; H, L246; C, L208-L210.
    * Change: "no added model call" for latency; "the 33 scored rows" everywhere; rewrite C's rejection: "The 0.5 neutral would never be distinguished from an assessed value, so a provider that omits the answer and a provider that says 0.5 look the same, and no row can say 'not assessed'."

### M4. The implementation plan belongs in its own file, CUJs are misplaced, and the protocol is undefined [`egm-zoom-out`, `egm-structural`, `egm-comprehension`] — Severity: Medium

* **Affected Scope:** [L53-L67](docs/designs/filter-fear-appeals.md#L53-L67), [L160](docs/designs/filter-fear-appeals.md#L160), [L277](docs/designs/filter-fear-appeals.md#L277)
* **Discrepancy Description:** 40% of the design is a file-by-file plan, while the repo keeps `docs/design-*.md` and `docs/implementation-plan-*.md` separately. CUJs sit after the architecture. System One, `noul`, `score`, FPR, the substance veto values and the noise requirement are undefined.
* **Rationale:** Repo convention verified (`docs/design-repeats.md`, `docs/implementation-plan-repeats.md`); template order verified.
* **AI Suggestion:** PROPOSE FIX
* **Justification:** Splitting matches the repo and stops plan edits from reopening design decisions.
* **Proposed Edit:**
    * Move lines 277-458 to `docs/implementation-plan-fear-appeals.md`.
    * Move `## Critical User Journeys` before `## Technical Plan (Architecture)`.
    * Add after the data-flow paragraph: "System One is the decision API; a `noul` question is answered as P(true) in 0-1; a `score` question is a three-level rubric mapped to 0, 0.5, 1. The substance veto is `max(evidence, reasoning) >= 0.50 / 0.60 / 0.75` for Relaxed / Balanced / Strict; the noise requirement is `max(sensationalism, engagement_bait) >= 0.4 or originality <= 0.25`."

### M5. Deleting `usefulness` is out of scope and its site list is wrong [`egm-zoom-out`, `egm-structural`] — Severity: Medium

* **Affected Scope:** [L100](docs/designs/filter-fear-appeals.md#L100), [L295](docs/designs/filter-fear-appeals.md#L295), [L300](docs/designs/filter-fear-appeals.md#L300)
* **Discrepancy Description:** It breaks five literals and one assertion, is in no goal or non-goal, and the planned instruction to remove it from the parse loop is a no-op because the loop follows `SIGNAL_NAMES`.
* **Rationale:** Verified `tests/helpers.ts:10`, `tests/presenter.test.ts:17`, `tests/corrections.test.ts:67`, `tests/systemone.test.ts:78`, `eval/baseline.ts:20`.
* **AI Suggestion:** PROPOSE FIX
* **Justification:** Unrelated cleanup should not ride a behaviour change, and the stated instruction is wrong.
* **Proposed Edit:**
    * Location: L100, L295, L300.
    * Change: remove all three `usefulness` instructions; leave the signal in place. Add a Future Improvements bullet: "Remove the dead `usefulness` signal in its own change."

### M6. The test plan misses files the change breaks [`egm-implementation-readiness`, `egm-codebase-details`] — Severity: Medium

* **Affected Scope:** [L378-L382](docs/designs/filter-fear-appeals.md#L378-L382), [L397-L400](docs/designs/filter-fear-appeals.md#L397-L400), [L432-L440](docs/designs/filter-fear-appeals.md#L432-L440)
* **Discrepancy Description:** `tests/popup-stats.test.ts:84` pins the session lines; `tests/store-first-load.test.ts` covers first load; the fear answer must be added to `chatResponse`, not `modelJson`; stats need `emptyStats`.
* **Rationale:** Verified.
* **AI Suggestion:** PROPOSE FIX
* **Justification:** Without these, the suite fails or the new behaviour is untested.
* **Proposed Edit:**
    * Location: Tests, items 20, 25, 28.
    * Change: "`chatResponse` in `tests/helpers.ts:120-146` gains an optional fear answer. Add `tests/popup-stats.test.ts` for the new session line, `tests/store-first-load.test.ts` for both purges, and `emptyStats` keys to the stats tests."

### M7. Decisions are restated in several places [`egm-zoom-out`] — Severity: Medium

* **Affected Scope:** [L49-L51](docs/designs/filter-fear-appeals.md#L49-L51), [L114-L120](docs/designs/filter-fear-appeals.md#L114-L120), [L156-L158](docs/designs/filter-fear-appeals.md#L156-L158), [L259](docs/designs/filter-fear-appeals.md#L259), [L307-L332](docs/designs/filter-fear-appeals.md#L307-L332)
* **Discrepancy Description:** The threshold table appears three times, the purge decision four, the parse rule three.
* **Rationale:** Each restatement is another place to edit and the source of B3's contradiction.
* **AI Suggestion:** PROPOSE FIX
* **Justification:** One owner per decision.
* **Proposed Edit:**
    * Change: keep the threshold table only in Policy; delete the Open Questions restatement and item 5's numbers. Keep the purge only under Cache and repeat index; delete L259's parenthetical and L344's conditional. Keep the parse rule only in Parsing and storage; item 1 references it.

### M8. Two planned items are redundant [`egm-zoom-out`, `egm-style`] — Severity: Medium

* **Affected Scope:** [L101](docs/designs/filter-fear-appeals.md#L101), [L143-L147](docs/designs/filter-fear-appeals.md#L143-L147), [L332](docs/designs/filter-fear-appeals.md#L332)
* **Discrepancy Description:** `rowsToInputs` already passes the classification object through (`src/corrections.ts:141-155`), so that edit is a no-op. The popup already lists excluded corrections with an "older prompt" pill; the second group and its tests add nothing.
* **Rationale:** Verified.
* **AI Suggestion:** PROPOSE FIX
* **Justification:** Delete the no-op and the duplicate UI.
* **Proposed Edit:**
    * Location: L101 and item 9.
    * Change: delete; keep only the `coerceClassification` change that already covers the whitelist.
    * Location: Corrections and items 12-14.
    * Change: keep the existing "older prompt" list; add the one-line notice only, no new group, HTML, CSS or tests.

### N1. The third cause is `noise` in code and "quality" in the UI [`egm-style`] — Severity: Low

* **Affected Scope:** [L108-L126](docs/designs/filter-fear-appeals.md#L108-L126), [L322](docs/designs/filter-fear-appeals.md#L322)
* **AI Suggestion:** PROPOSE FIX
* **Proposed Edit:** "The review label prints `fear` for `fear`, `hype` for `hype`, and `quality` for `noise`. Only the third differs from its literal."

### N2. Two goals have no pass criterion [`egm-structural`] — Severity: Low

* **Affected Scope:** [L32](docs/designs/filter-fear-appeals.md#L32), [L36](docs/designs/filter-fear-appeals.md#L36)
* **AI Suggestion:** PROPOSE FIX
* **Proposed Edit:** "no added model call, measured as one HTTP request per post as today"; "measured by the fear precision, coverage and per-cause counts with the label-bias note printed."

### N3. Two names for the post, two for the check [`egm-style`] — Severity: Low

* **Affected Scope:** [L9-L26](docs/designs/filter-fear-appeals.md#L9-L26), [L162](docs/designs/filter-fear-appeals.md#L162)
* **AI Suggestion:** PROPOSE FIX
* **Proposed Edit:** use "fear appeal" for the post and "fear rule" for the check; replace "doom post" and "the fear" accordingly.

### N4. One instruction in two files, one test written twice [`egm-style`] — Severity: Low

* **Affected Scope:** [L354](docs/designs/filter-fear-appeals.md#L354), [L359](docs/designs/filter-fear-appeals.md#L359), [L405-L410](docs/designs/filter-fear-appeals.md#L405-L410)
* **AI Suggestion:** PROPOSE FIX
* **Proposed Edit:** put the Advanced help text only in `public/popup.html`; keep one high-evidence test, phrased against the fear sentence rather than "thin claims".

## Items not proposed for edit

* Stage 5's argument that the purge is premature (LRU would handle it): CONTESTED as an accepted trade-off. The owner chose the purge; the cost is recorded in the design. The specification defects are fixed in B3.
* The zero-context reviewer's demand for a full glossary: partially ESCALATED. The protocol definitions are added (M4); the reviewer's remaining asks assume no repository access, which the brief does not.

# Stage 8 — Intermediate Zoom Out Review

* **Target:** `docs/designs/filter-fear-appeals.md` (full file, 458 lines)
* **Reviewer:** egm-zoom-out
* **Context:** Stage 5-7 reports in this directory
* **Standard:** `resources/document_standards/zoom-out-standard.md`
* **Date:** 2026-11-29
* **Edits made:** none

## Findings

### 1. Blocker — the per-cause counter is planned in a layer that never sees a decision

The design tracks `fear`/`hype`/`noise` counts in `handlers.ts` and `classifyService.ts`, but neither calls `decide()`. The outcome is computed in the tab (`src/content/controller.ts:497`), and the rendered count already lives in `pageStats()` (`src/content/controller.ts:150-164`). Cache hits return before classification accounting (`src/background/classifyService.ts:194-198`), promoted posts collapse with no model call (`src/content/controller.ts:56`), and copied verdicts render by another path. A background counter would count fresh model collapses only, so "this tab: N collapsed (fear F, hype H, noise Q)" would not sum to N and would drift as the cache warms. The counter belongs where the decision is made.

### 2. Major — the metric split covers one number, and the same report prints and ranks the others on the mixed population

The design's rule is that every quality number excludes fear appeals or says it includes them, but only `falsePositiveRate` is filtered. `falsePositives` is still pushed unconditionally (`src/scoring.ts:82`), and `run.ts` prints that list plus the adversarial FPR (`eval/run.ts:89-92,121`), so the tool would print "balanced false positives: ai-doom-reasoned" next to a rate that excludes it. `collapsePrecision`, `collapseRecall`, `highlightRecall` and the confusion matrix keep mixing the axes because a fear `keep` row lands in the collapse column. State which numbers are redefined and which are footnoted.

### 3. Major — fear precision/recall still has no positive class, and the scorer shape is undecided

`fear: true` says "this post is a fear appeal", not "this post should be hidden". A fear-labelled row labelled `keep` (the design makes `ai-doom-reasoned` exactly that) makes a fear collapse a true positive for fear and a false positive for quality: two numbers describing one event in opposite directions, with no acceptance threshold. "A variant or an extra pass" leaves the implementer choosing between denominators. `score()` is also fed by `toPrediction` rows with no fear value, so the non-fear filter has no meaning on the corrections path.

### 4. Major — the one surface that could catch over-hiding cannot name the cause

The goal "make every collapse say which rule caused it" is met on the bar and hover and then stops. `correctionReport` reads `score().confusion` directly, so a fear collapse appears as a generic "wrongly hidden" count with no cause (`src/corrections.ts:103-121`; `src/popup/popup.ts:348-363`). No phase touches that report or the table columns, so the attribution the design promises does not reach the detector.

### 5. Major — the `usefulness` deletion breaks five places, not one

`tests/systemone.test.ts:78` asserts `toMatchObject({... usefulness: 0.5 })`; `tests/presenter.test.ts:17` builds an excess-property literal that fails typecheck; plus `tests/corrections.test.ts:67`, `eval/baseline.ts:20`, `tests/helpers.ts:10`. The plan lists only helpers. The deletion is unrelated to fear appeals and still has no goal or non-goal.

### 6. Nit — the two-threshold copy shows the preset while an override is in force, and decisions are written four times

`SENS_HELP` renders from the preset only, while the Advanced override is read separately, so a user who typed 95% sees "confidence ≥60% · fear ≥70%" while quality fires at 95%. Separately, the threshold table appears at lines 51, 114-120 and 312; the purge decision at 158, 259, 279 and 344; the fear parse rule at 98, 290 and 295. Each restatement is another place to edit and the source of the contradictions found earlier.

## Skipped

Prompt wording, threshold values and the export numbers were not audited. Risk: findings 1-4 all concern the measurement apparatus. If the owner ships the rule and defers measurement, the design should say so plainly rather than carry four half-specified metrics.

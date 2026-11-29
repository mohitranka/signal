# Stage 7 — Critic Review

* **Target:** `docs/designs/filter-fear-appeals.md`, lines 1-276
* **Reviewers:** egm-design, egm-structural, egm-style
* **Standard:** `resources/document_standards/feature-spec-standard.md`
* **Date:** 2026-11-29
* **Edits made:** none

## Design critic

### D1. Blocker — the purge decision contradicts itself

Lines 158 and 259, repeated at 279. The purge irreversibly deletes cached verdicts and repeat signatures; an implementer cannot tell which instruction stands. The deletion itself is feasible (one storage key each: `src/background/store.ts:80`, `src/background/repeatIndex.ts:123`).

### D2. Major — the Advanced threshold override silently does not cover fear

The shipped policy lets the user override the quality threshold (`collapseThreshold`, `src/policy.ts:31-32,54`; popup field at `src/popup/popup.ts:76,135`). As specified, a user who raises it to 0.95 to stop over-hiding still gets fear collapses at 0.70. That is a second control the design says does not exist, and nothing explains it. State whether the override moves the fear threshold, or disable or relabel it while fear is active.

### D3. Major — the promised measurement cannot detect fear over-hiding

The non-goals say the false-positive number is not redefined, but the plan computes it only on non-fear rows, changing both numerator and denominator. The fear label records that a post is a fear appeal, not that it should be hidden, so a fear appeal the user wanted kept is excluded from the quality rate and is a true positive for fear precision. Neither number can show over-hiding. Per-cause counts measure volume, not correctness. The only detector is post-ship corrections. Add a preference metric (corrections per cause, fear-labelled rows marked Interested) with an acceptance threshold, and stop claiming the quality rate is unchanged.

### D4. Major — a required `fear` label breaks other eval modes and the corrections types

`loadDataset` loads every mode, and the README documents `--mode repeats` on `eval/repeats.jsonl`, which Phase 0 does not label. `Row` is also built by the corrections path with no fear value, which fails typecheck against a required field. Label `repeats.jsonl`, or make `fear` optional on `Row` and required only where scored, and name `toPrediction` as a caller to update (`src/corrections.ts:37-41`).

### D5. Major — Alternative C is rejected on an arithmetic error

C is rejected because a 0.5 default would collapse at Strict's quality threshold 0.5. But the proposed fear thresholds are 0.80 / 0.70 / 0.60; a 0.5 default fires at none of them. If fear does not reuse the quality threshold, the reason is wrong. Rewrite around the real defect: a neutral 0.5 in a field whose absence is meaningful, and the loss of "not assessed".

### D6. Major — provider rejection is unverified, and the worst case is not designed for

The design assumes an unknown question is ignored. It may be rejected outright; System One is the only path, so every classification would fail and the extension would stop working. CUJ 3 covers omission only, and Test connection after install is too late. Add a pre-rollout probe against the primary and backup providers, and define the fallback if a provider rejects the question (per-provider question set, not a global prompt version).

## Structural critic

### S1. Blocker — purge contradiction

Same as D1: lines 158, 259, 279.

### S2. Major — CUJs are after the technical plan

The template puts Critical User Journeys before the architecture. As written, a reader meets request shape, policy order, storage and cache semantics before any user journey, so the journeys read as confirmation rather than scope.

### S3. Major — Test connection scope is an unresolved decision

Allowing it to need a second request contradicts the goal of no extra round trip and is not recorded in Open Questions.

### S4. Major — the `usefulness` deletion is in no goal and no non-goal

A persisted-shape change that the boundary list does not bound. Add it as a goal or a non-goal.

### S5. Major — two sample sizes for one evidence base

Line 19 says 48 corrections, line 193 says 33 rows. Neither can be checked from the repository, and the alternative's rejection rests on the count.

### S6. Nit — two goals have no pass criterion

"no measurable latency" names no budget, and "measure honestly" has no threshold. State the bound and the metric.

## Style

### T1. Blocker — settled versus open purge

Line 259 against 158 and 279.

### T2. Major — 33 versus 48

Same evidence base, two sizes (lines 19, 193, 266).

### T3. Major — generalising from one export

"In the 48-row export it did not fire on any of the 22 posts the user marked hidden" rather than "On real posts it does not fire" (line 19).

### T4. Major — "substance veto" undefined at first use

Define it once, then keep the term (lines 13, 19, 24, 108, 165).

### T5. Major — "no measurable latency" claims a measurement not run

Line 32. Replace with "no added model call" and keep the narrower claim at line 65.

### T6. Nit — six names for two things

"fear appeal", "doom post", "bad news framed to alarm", "fear collapse", "fear rule", "fear question", "the fear". Fix two terms: fear appeal for the post, fear rule for the check.

## Skipped

The export numbers cannot be verified from the repository. Technical correctness of the policy and prompt wording were out of scope for these reviewers.

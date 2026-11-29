# Stage 6 — Comprehension Test

* **Target:** `docs/designs/filter-fear-appeals.md`
* **Ranges:** feature specification 1-276, detailed implementation 277-458
* **Reviewer:** egm-comprehension
* **Standard:** `resources/document_standards/re-implementation-standard.md`
* **Date:** 2026-11-29
* **Edits made:** none

## Findings

### 1. Blocker — the required `fear` label breaks two documented eval commands

The design says `fear` is required on every row and `loadDataset` validates it. But `--mode stored` and `--mode repeats` share the same loader (`eval/run.ts:43`, `:49`; `eval/lib.ts:11-41`), and `eval/repeats.jsonl` (40 rows) has no fear field. A non-goal says the repeat matcher is untouched, and the verification plan runs `--mode stored` on the user's existing export, whose v3 rows cannot have the label, expecting a version note rather than a failure. Test 27 wants a missing label rejected unconditionally, which contradicts that. The document never defines which sources are exempt. An engineer either breaks two commands or invents a rule the document does not state.

### 2. Major — the purge contradiction

Line 158 "Decided: purge both", line 279 "both persisted-shape choices are decided", line 259 "the purge decision is open", line 344 "If the purge decision is 'purge'". A reader cannot tell whether to write the cleanup; the rollback behaviour differs between the two readings.

### 3. Major — "fear precision and recall" has no defined positive class

The goal and the metric name the rule but never define what counts as positive. Line 283 makes a `label: keep` row `fear: true`, so the label cannot be both descriptive and prescriptive. If recall counts collapses of `fear: true` rows, that row is a miss although its quality label says keep. Only `falsePositiveRate` is redefined; the document does not say whether `collapsePrecision`, `collapseRecall`, `highlight*`, `confusion` and `n` still include fear rows. The implementer must guess, and the popup shares this code.

### 4. Major — the bypassed gates are never defined

"The substance veto" and "the noise requirement" are used as known, but the actual values vary by sensitivity (`SUBTANCE_VETO` 0.5 / 0.6 / 0.75, `src/policy.ts:26`) and the third gate (`looksLikeNoise`, `src/policy.ts:57`) is never named. "Preserve everything else" is unverifiable, and the test "the substance veto cannot rescue a fear collapse" cannot be written meaningfully without the per-sensitivity values.

### 5. Major — the hype deciding score is ambiguous

The bar must show "the deciding score", but hype fires on `max(sensationalism, engagement_bait)`; the document never says which value `decidingScore` holds. With `sensationalism = 0.2` and `engagement_bait = 0.95`, a bar reading "hype 20%" would show a collapse below its own threshold. The hover vocabulary calls the two signals "hype" and "bait" separately.

### 6. Major — the protocol vocabulary is undefined

"System One", `noul`, `score`, FPR, P/R and CUJ are used without definitions. A reader cannot tell from `answers.fear.noul` whether the provider returns the true/false criteria text, a 0-2 rubric score, or a probability. One sentence is missing: System One is the decision API, `noul` is a yes/no question answered as P(true) in 0-1, `score` is a three-level rubric.

## Skipped

Alternatives, NFRs, CUJ wording and version-bump correctness were not audited. Severities assume a fresh engineer with repository read access but no history.

# Consolidated Review Report — Filter fear appeals

* **Target:** `docs/designs/filter-fear-appeals.md`
* **Date:** 2026-11-29
* **Mode:** Consolidated runs of Stages 5-9
* **Inputs:** `zoom_out_report.md`, `comprehension_report.md`, `critic_report.md`, `intermediate_zoom_out_report.md`, `implementation_readiness_report.md`
* **Edits made:** none

## Verdict

Do not implement as written. Six blockers, six majors and four nits. Four blockers are in the measurement apparatus, which is the part the owner accepted as the price of shipping the rule on by default; two are plumbing that would fail typecheck or leave the purge half-built.

The architecture itself survived: one extra question in the existing request, a fear score stored as an optional field, three checks in fixed order with a cause, and a per-sensitivity threshold. The problems are in how the change is measured, where counters live, and how the plan specifies files.

Several source findings overlap. Each item below is deduplicated and cites every report that raised it.

## Blockers

### B1. The Phase 0 label contradicts the prompt it is meant to test

`test-057` is the procurement-pessimism post the design says must be **not** a fear appeal ("agents won't handle procurement well; pilots showed 70%"). Phase 0 labels `ai-doom-reasoned` as `fear: true` in both splits, so the fear metric would score the rule against a label its own prompt forbids. The positive class is never defined: `fear: true` is descriptive ("this is a fear appeal"), but there is no hide label, so a fear collapse of a `keep` row is a true positive for fear and a false positive for quality.

Sources: R1, C2, D3, D5, Comprehension 3, Stage 8-3, Stage 8-2.

Fix: label the procurement row `fear: false`; keep `ai-doom-reasoned` quality labels untouched; define the fear metrics as precision (share of fear-rule collapses that are `fear: true`) plus coverage (share of `fear: true` rows collapsed), never "recall"; state which quality metrics exclude fear rows and which keep them with a footnote.

### B2. A required `Row.fear` breaks existing modes and the corrections path

`loadDataset` is shared by every mode, `eval/repeats.jsonl` has no labels, `--mode stored` runs on exports whose v3 rows cannot have one, and `toPrediction` builds rows without a fear value. A required field either fails typecheck or silently treats corrections as non-fear rows and leaks them into the quality FPR.

Sources: C1, D4, Comprehension 1, R6.

Fix: `fear?: boolean` optional on `Row`; required only for files that are scored for quality (`dev`, `test`), with the loader naming the row; `--mode repeats` and `--mode stored` unaffected; `toPrediction` marks its rows as unlabelled, and the scorer excludes unlabelled rows from both sides rather than guessing.

### B3. The purge is still an either/or, names the wrong file, and has no test

Line 158 says decided, line 259 says open, line 344 says "here or in the store", and item 11a puts the repeat index in `store.ts` when it lives in `repeatIndex.ts` with a `scope` field per entry. Key-prefix filtering is unsound (model ids can contain `|`; split is at the last `|`). No test is named, and no decision is recorded on whether `fearUnanswered` and the per-cause counts reset with Clear cache — today nothing resets stats.

Sources: D1, S1, T1, R2, C6, C5, Stage 5-3.

Fix: one location (`store.ts` for the cache on first load, `repeatIndex.ts` for signatures, comparing `e.scope`), one test (`tests/store-first-load.test.ts`), and a stated reset rule.

### B4. A provider may reject the question, and the design only handles omission

An unknown question can be rejected instead of ignored. System One is the only path, so every classification would fail and the extension would stop working. CUJ 3 covers omission only; Test connection after install is not a mitigation.

Sources: D6, Stage 5-6.

Fix: pre-rollout probe against primary and backup providers with the new question; record the result; define the fallback (per-provider question set, not a global prompt version). Test connection warns on omission rather than failing, and the "second request is acceptable" note is removed because it contradicts the no-extra-call goal.

### B5. The per-cause counter is planned in a layer that never decides

`handlers.ts` and `classifyService.ts` never call `decide()`. The outcome is computed in the tab, promoted posts collapse without a model call, cache hits return early, and copied verdicts render elsewhere. A background counter would count fresh model collapses only, so the session split would not sum to the total and would drift as the cache warms.

Sources: Stage 8-1, C4.

Fix: count where the decision is made (`controller.ts` `pageStats`), initialise the new keys in `emptyStats()` (`src/background/store.ts:413-422`) or the first `bump` yields `NaN`.

### B6. The cause plumbing has no owner

`decidingScore` is used but never added to `PolicyResult`; its value per cause is undefined (fear score, `max(sensationalism, engagement_bait)` for hype, confidence for quality). The collapse-reason helper has no name, signature or export location. `parseSystemOne` still stores the signal-derived quality sentence for a collapse, so feedback and exports would hold a reason that disagrees with the bar.

Sources: R3, R4, C2, Comprehension 5.

Fix: name the field and the helper, place the helper where both parser and policy can import it, and stop storing a quality reason for a cause that is not `noise`.

## Majors

### M1. The Advanced override leaves fear firing while quality is tuned down

A user who raises "Collapse at ≥ %" to stop over-hiding still gets fear collapses at the preset threshold. The design documents this but does not resolve the user's intent. Sources: D2, Stage 8-6.

Fix: state that the override shifts both thresholds by the same delta (clamped), or relabel it as quality-only and print the fear threshold in force next to it.

### M2. The corrections report cannot name the cause

The one in-product detector for over-hiding reads `score().confusion` directly, so fear mistakes appear as generic "wrongly hidden". The attribution promised for bars does not reach the report. Sources: Stage 8-4.

Fix: carry the cause into the stored classification and add a per-cause column or line to the corrections report; otherwise drop the attribution claim in the goals.

### M3. The evidence claims are inconsistent and overstated

48 exported rows, 15 from an older model, 33 scored, 32 labelled collapse, 1 rescued. The document uses 48 and 33 as if one; "on real posts it does not fire" generalises from one feed; "no measurable latency" claims a measurement not taken. Sources: T2, T3, T5, S5, Stage 5 (numbers check out but are used inconsistently).

Fix: one sentence with all five numbers, scope every claim to the export, and replace the latency claim with "no added model call".

### M4. The implementation plan is in the design document, and the definitions are missing

About 40% of the document is a file-by-file plan, while the repo keeps `docs/implementation-plan-*.md` beside `docs/design-*.md`. CUJs sit after the architecture, contrary to the template. System One, `noul`, `score`, FPR, the substance veto (0.5/0.6/0.75 by sensitivity) and the noise requirement are used but never defined. Sources: Stage 5-5, S2, Comprehension 4, Comprehension 6.

Fix: split the plan into `docs/implementation-plan-fear-appeals.md`; move CUJs before the Technical Plan; add one definition paragraph for the protocol and the three gates.

### M5. Deleting `usefulness` is out of scope and the site list is wrong

It breaks five literals and an assertion, is in no goal or non-goal, and one planned instruction is a no-op because the parse loop follows `SIGNAL_NAMES` generically. Sources: Stage 5-4, S4, Stage 8-5, R6, C3.

Fix: cut it from this change. If kept, give it its own change and file list.

### M6. The test plan misses files the change breaks

`tests/popup-stats.test.ts:84` pins the session lines; `tests/store-first-load.test.ts` covers first load; the fear answer must be added to `chatResponse`, not `modelJson`; stats need `emptyStats`. Sources: R6, C3, C4.

### M7. Decisions are restated in several places, which is how the contradictions appeared

The threshold table appears three times, the purge decision four, the parse rule three. Sources: Stage 8-6.

### M8. Two planned items are redundant

`rowsToInputs` already passes the classification through, so that edit is a no-op; the popup already lists excluded corrections with an "older prompt" pill, so the second group and its tests buy nothing. Sources: Stage 5-1, Stage 5-2, Y3.

## Nits

* **N1.** The third cause is `noise` in code and "quality" in the UI; state the mapping in one line. (Y1)
* **N2.** "No measurable latency" and "measure honestly" have no pass criteria. (S6)
* **N3.** Two names for the post and two for the check; fix "fear appeal" and "fear rule". (T6)
* **N4.** The Advanced help is assigned to both the popup TS and the HTML; the high-evidence test is written twice. (Y6)

## Accepted trade-offs (recorded, not defects)

* Purge of v3 entries: chosen by the owner despite Stage 5's argument that LRU would handle it. Cost: a rollback starts cold.
* Rule on by default with one negative row of evidence: chosen by the owner. The cost is unmeasurable until corrections accumulate; the design must say so.
* The quality false-positive number will rise or be footnoted; the owner accepted that the fear axis is taste.
* The label-bias risk: the person who chose the rule also labels the eval rows.

## Traceability

| Action | Sources |
|---|---|
| B1 label and positive class | R1, C2, D3, D5, Comp 3, Stage 8-3, Stage 8-2 |
| B2 Row.fear optional | C1, D4, Comp 1, R6 |
| B3 purge spec | D1, S1, T1, R2, C5, C6, Stage 5-3 |
| B4 provider rejection | D6, Stage 5-6 |
| B5 counter placement | Stage 8-1, C4 |
| B6 cause plumbing | R3, R4, C2, Comp 5 |
| M1 override | D2, Stage 8-6 |
| M2 corrections cause | Stage 8-4 |
| M3 evidence claims | T2, T3, T5, S5 |
| M4 doc split and definitions | Stage 5-5, S2, Comp 4, Comp 6 |
| M5 usefulness | Stage 5-4, S4, Stage 8-5, R6, C3 |
| M6 tests | R6, C3, C4 |
| M7 duplication | Stage 8-6 |
| M8 redundant items | Stage 5-1, Stage 5-2, Y3 |

## Suggested order

1. B1 and M3: settle the numbers and the label, before any metric code.
2. B2: shape `Row.fear` so every existing mode still runs.
3. B6 and M1: name the plumbing and decide the override behaviour.
4. B5, C4, M2: put counters and attribution where the decision is made.
5. B3: one purge location, one test, one reset rule.
6. B4: probe the providers; define the rejection fallback.
7. M4, M5, M6, M7, M8, N1-N4: split the plan, cut the unrelated deletion and the no-ops, fix the test list.

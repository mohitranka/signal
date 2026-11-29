# Stage 9 — Implementation Readiness Test

* **Target:** `docs/designs/filter-fear-appeals.md`, lines 277-458
* **Reviewers:** egm-implementation-readiness, egm-codebase-details, egm-style
* **Standard:** `resources/document_standards/implementation-readiness-standard.md`
* **Date:** 2026-11-29
* **Edits made:** none

## Implementation readiness

### R1. Blocker — Phase 0 label contradicts the prompt

`test-057` is the procurement-pessimism post the design says must be `false` ("agents won't handle procurement well; pilots showed 70%"), yet Phase 0 labels `ai-doom-reasoned` as `fear: true` in both splits. The measured fear precision would score the rule against a label that contradicts its own prompt. Both rows also keep `label: highlight`, and the plan never says whether a `fear: true` row still counts in the quality and highlight metrics.

### R2. Blocker — the purge is still an either/or and names the wrong file for half the work

Line 344 says "add the scope cleanup here or in the store". Item 11a puts both the cache and the repeat index in `store.ts`, but the repeat index lives in `src/background/repeatIndex.ts:37-58`, entries carry a `scope` field, and keys split at the last `|`. The implementer must choose the call site, the key parsing and the file, none of which is written down. No test is named for the purge.

### R3. Major — `decidingScore` has no source

Item 5 adds only `cause` to `PolicyResult`; items 6 and 7 depend on a deciding score that does not exist. The implementer must invent the field name, compute it per cause, and choose the layer. Item 8 never says whether `fear: true` rows stay in the confusion matrix and precision/recall or are removed only from `falsePositiveRate`.

### R4. Major — the collapse-reason helper is unnamed and split across files

Item 1 puts a "new helper" in `systemone.ts`; item 5 says `decide()` sets the reason in `policy.ts`. No name, signature or export location. `reasonFor` picks among four collapse sentences from signals, and the plan does not say which path runs for `cause: 'noise'`.

### R5. Major — Test connection is attributed to the delegating file

The handler is one line (`src/background/handlers.ts:109-110`); the probe and its return shape live in `ClassifyService.testConnection` (`src/background/classifyService.ts:391`). Item 11 says "nothing else", so the actual change has no instruction.

### R6. Major — the tests list omits files the change breaks

Removing `usefulness` breaks `tests/helpers.ts:10,18,21`, `tests/presenter.test.ts:17`, `tests/corrections.test.ts:67`, `tests/systemone.test.ts:58,78`. `tests/popup-stats.test.ts:84` pins the session lines. `tests/store-first-load.test.ts:23-56` covers first load and is not named, so the purge has no proving test. Item 15 names the wrong file for `Row` (defined in `src/scoring.ts:9-33`).

## Codebase fit

### C1. Blocker — required `Row.fear` breaks the corrections path

`toPrediction` synthesises feedback rows with no fear label (`src/corrections.ts:37-41`). A required member makes `npm run typecheck` fail, or, if defaulted, every popup correction silently counts as a non-fear row and leaks into the quality FPR. The design must say what a user correction scores as.

### C2. Blocker — three crossings are unstated

(a) The collapse sentences are added to `REASONS` in `systemone.ts`, but `decide()` in `policy.ts` must emit them; no export is specified. (b) `parseSystemOne` calls `reasonFor` for every decision including collapse (`src/classifier/systemone.ts:128`), so a fear collapse is stored with a quality sentence while the feed shows the fear one, and that stored reason flows into feedback and exports. (c) `decidingScore` has no source in `PolicyResult`.

### C3. Major — the fixtures are edited in the wrong function

`modelJson` is a one-line serialiser; the answer shape is built in `chatResponse` (`tests/helpers.ts:120-146`). Following the plan edits the wrong function and no test receives a fear answer.

### C4. Major — stats have a zero initialiser outside the file list

`emptyStats()` (`src/background/store.ts:413-422`) and `StatsStore.bump` (`:443-447`) mean a key absent from the initialiser becomes `NaN` on the first increment. `store.ts` is listed only for the purge.

### C5. Major — two references do not exist as described, and one reset does not exist

The probe is in `ClassifyService.testConnection` and returns `{ latencyMs, decision }`. There is no stats reset: `clearCache` leaves `StatsStore` untouched (`src/background/handlers.ts:128-133`). The plan must state whether `fearUnanswered` and the per-cause counts reset on Clear cache.

### C6. Major — the repeat-index key claim is wrong

Entries are keyed by the full cache key `promptVersion|model|fp`, with `scope` as a derived field (`src/background/repeatIndex.ts:30-39, 54-59`). Filtering by key prefix is unsound because model ids may contain `|` and the split is at the last `|`; the purge must compare `e.scope`.

## Style

### Y1. Major — the third cause has two names

`cause: 'noise'` in code, "quality" in the UI. Two union members or two label strings.

### Y2. Major — the scoring mechanism is left open

"a variant or an extra pass" is two signatures for the number in the README table.

### Y3. Major — `groupCorrections` is described as an existing popup call

The popup calls `partitionCorrections`; `groupCorrections` is used only by `eval/run.ts`.

### Y4. Major — the purge is reopened and duplicated

Line 344 reopens what line 279 settles, and names a phase that does not exist.

### Y5. Major — the `usefulness` instruction is a no-op and its site list is incomplete

The `SIGNAL_NAMES` loop in `parse.ts` follows the list generically; there is nothing to remove there, while five literals break elsewhere.

### Y6. Nit — one instruction in two files, one test written twice

The Advanced help appears in both the popup TS and HTML steps; "thin-claims" is not a code term and the high-evidence test is restated.

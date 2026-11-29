# Stage 5 — Initial Zoom Out Review

* **Target:** `docs/designs/filter-fear-appeals.md` (458 lines)
* **Reviewer:** egm-zoom-out
* **Standard:** `resources/document_standards/zoom-out-standard.md`
* **Date:** 2026-11-29
* **Edits made:** none

## Findings

### 1. Major — the `rowsToInputs` change is a no-op

The design says it "rebuilds the classification field by field" and must change to pass the object through. It already passes `classification: r.classification` (`src/corrections.ts:141-156`). The change and its test are unnecessary. The real risk the sentence describes — a field lost on export → `--mode stored` — lives in `coerceClassification`'s whitelist, which item 2 already covers. Delete item 9.

### 2. Major — the corrections group is already shipped

Goal "keep existing corrections visible after v3 → v4" is already met: the popup lists excluded corrections with an "older prompt" pill, sample text and the model · prompt version on hover (`src/popup/popup.ts:282-307, 332-336`; `README.md:75`). A second collapsed group, `groupCorrections` in the popup, new HTML/CSS and two popup tests add nothing. Keep the existing list; at most extend its summary line.

### 3. Major — the cache purge is premature, and the document contradicts itself

Cache keys already carry the version (`src/background/classifyService.ts:171`), so v3 entries are dead weight only, and the cache is a 2,000-entry LRU (`src/background/store.ts:59, 68, 104-107`). No quota or startup pressure is measured. The document says "Decided: purge both" (line 158) and "the purge decision is open" (line 259). Either drop the migration and say v3 entries age out, or state the measured problem it fixes.

### 4. Major — deleting `usefulness` is unrelated and wider than stated

`npm run typecheck` fails at `tests/helpers.ts:10` from a fresh literal; `eval/baseline.ts:20` and `tests/corrections.test.ts:67` also build the field. The plan only mentions helpers. Either leave `usefulness` alone, or make the deletion its own change with its own file list.

### 5. Major — the implementation plan is in the wrong document

Roughly 40% of the 458 lines is a 29-item file plan, down to per-field coercion and "estimated at about three lines". The repo keeps implementation plans beside designs (`docs/design-repeats.md` and `docs/implementation-plan-repeats.md`). Split: architecture, data flow and policy stay in the design; phases and tests move out. That also stops phase edits from reopening design decisions.

### 6. Nit — Test connection should warn, not fail

Failing outright when the fear answer is absent contradicts the inert-by-design path (Goal "never hide because the provider omitted the answer", CUJ 3 "judged by the quality rule exactly as today"). A provider that answers the two existing questions works today; the change would report it broken. Warn instead. Drop "if a second request is required" — it contradicts "no extra network call" and is unplanned scope. Pick one attribution surface instead of `fearUnanswered` + popup counts + per-bar cause as three separate things.

## Checks that passed

The numbers (48 exported / 32 wanted hidden / 18 keep / 4 highlight / 22; 120 eval rows; 33 v3 corrections) match the export and datasets. The eval-metric split and prompt wording were not audited at this stage.

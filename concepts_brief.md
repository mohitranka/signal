# Filter fear appeals from the feed

* **Author:** Mohit Ranka
* **Date:** 2026-11-29

## Overview

Add a third independent question to the System One request: how strongly the post is a fear appeal about the reader's livelihood, industry or economy. Collapse above a per-sensitivity threshold, checked before the substance veto, so a well-argued doom post no longer survives. Flat bad news and actionable warnings count; politics, grievance and personal misfortune do not. The three existing sensitivities (Relaxed / Balanced / Strict) govern both the quality threshold and the new fear threshold. The prompt version goes from v3 to v4, and the 33 annotations the user has already made under v3 stop scoring in the popup.

Why: in the user's export, 18 of 32 posts they wanted hidden came back with the model verdict `keep` and 4 with `highlight`. Those are posts the model judged substantive or notable. No quality threshold reaches them. Examples: "I'm worried that the entry-level job market for software developers is getting harder…" (model: keep) and "The job market isn't collapsing. It's just not welcoming everyone either…" (model: collapse at 0.65, rescued by the substance veto).

This is a taste filter for one axis, and it deliberately overrides the project's stated rule that a wrongly hidden good post costs more than a missed bad one. A measured, well-argued post about layoffs is hidden. That has to be stated in the README as taste, not as quality, or every quality number in the repo becomes uninterpretable.

## Analysis

The six review lenses agreed on five problems and disagreed on one question of scope. Findings below are deduplicated; the same issue raised by several lenses is listed once with all of its consequences.

### Blocker: the fear score has no safe place to live

`Classification` (`src/shared/types.ts:16-22`) is a closed shape, and `coerceClassification` (`src/classifier/parse.ts:26-33`) rebuilds it from a whitelist. That function sits on the feedback, export and eval paths, so a new top-level field is silently deleted from stored corrections and exported rows while surviving in the cache, which stores the object raw.

The obvious shortcut — add `fear` to `SIGNAL_NAMES` — is a live mass-collapse bug. Missing signals are filled with `0.5`, because every current signal is used in a direction where 0.5 is neutral (`src/classifier/parse.ts:30-31`). The fear rule fires *above* a threshold, and the Strict preset is 0.5 (`src/policy.ts:8-12`). Every v3 record, every exported row written before the field existed, and every hand-edited eval row would read `fear = 0.5` and collapse. The failure points toward hiding, the one direction the project forbids. `--rescore` of old result files has the same problem.

Requirement: an optional field on `Classification` whose absence means "do not fire this rule", accepted by `coerceClassification`, threaded through `ClassificationRecord`, `FeedbackEntry`, the export row, `Row` (`src/scoring.ts:9-33`) and `rowsToInputs` (`src/corrections.ts:141-156`), with a round-trip test. `decide()` must be total on an absent value and documented to stay inert. `usefulness` is dead weight (asked by nobody, neutral forever, `src/classifier/systemone.ts:60`); delete it rather than grow the shape.

### Blocker: the reason sentence would argue against the verdict

`reasonFor` (`src/classifier/systemone.ts:90-104`) derives the feed sentence from the verdict and signals, and its comment states the invariant: the policy only collapses posts with low evidence and reasoning, so a collapse can never be described as substantive. A fear rule before the veto voids that premise. A well-argued bad-news post falls through every branch and renders "Thin claims with no reasoning behind them." or "Ordinary news, a personal update, or too little to judge." next to a hover breakdown showing evidence 0.9. The hype rule already has this latent flaw (`src/policy.ts:51`): a kept post with sensationalism ≥ 0.6 is shown as "Sensational in tone, but not clearly noise" under a Collapsed bar.

Requirement: `PolicyResult` carries the cause that fired (`hype`, `fear`, `noise`), and the sentence is chosen from the cause, not the verdict. A test asserts that a high-evidence fear collapse never renders the thin-claims sentence.

The display has the same defect in another place. Review mode appends `confidence` (confidence in low quality) to "would collapse", so a post hidden by fear 0.95 shows "would collapse 34%". The hover breakdown lists five signals and no fear. The number that caused the hide is the one number missing (`src/content/presenter.ts:105-108`, `:340-342`).

### Blocker: the eval set cannot measure this honestly, and the concept collides with its own guard rows

The two rows written to catch exactly this mistake are labelled the opposite way: `ai-doom-reasoned` is `highlight` in both splits (38% PR growth with review times; 70% agent success with silent failures), and the user's own example b is the `ambiguous` / `keep` row "I'm worried that the entry-level job market…". `score()` calls any collapse of a keep/highlight row a false positive and the README calls that "THE number to minimize" (`src/scoring.ts:59,82`). Shipping this feature raises that number by design.

Two lenses disagree about what to do. One says add a manual fear label to the 120 rows and require around 15 labelled fear rows before the bypass ships. The other says relabelling to bring the number back down is circular: the gate would define the ground truth it is scored against, and the measurement stops being evidence. A separate per-cause count is more honest than a redefined false-positive rate.

Cheaper evidence exists already. The `NOISE` question already names "fearmongering" (`src/classifier/systemone.ts:33`) and the hype gate already collapses the shouty class at 0.9 (20 of 24 noise, zero substantive posts hidden, measured). If the existing signals separate the 18, the new question buys little and the answer is a lower hype threshold or a stricter preset. If they do not, the case for a new question is concrete.

**Check run on 2026-11-29, on the 33 stored rows (offline, no API calls).** Targets: 18 misses with model verdict `keep`, 4 with `highlight`; one negative row (the rescued post).

| rule using existing signals only | keep-misses caught (of 18) | highlight-misses (of 4) |
|---|---|---|
| max(sensationalism, engagement_bait) ≥ 0.3 | 11 | 4 |
| max(sensationalism, engagement_bait) ≥ 0.5 | 5 | 3 |
| max(sensationalism, engagement_bait) ≥ 0.6 | 1 | 1 |
| originality ≤ 0.5 | 10 | 0 |
| evidence ≤ 0.7 and reasoning ≤ 0.7 | 11 | 0 |

Conclusion: the rules that reach half the misses are loose enough to hide ordinary harmless posts (originality ≤ 0.5 or sensationalism ≥ 0.3 covers much of a normal feed), and **10 of the 18 keep-misses are substantive** (evidence or reasoning ≥ 0.6), which the substance veto blocks by construction. No existing-signal setting meets the stated intent. The new question is justified for the substantive half and the four highlights. The over-hiding cost remains unmeasured: one negative row cannot estimate it. Measured support for the bypass is therefore absent, and the user has chosen to ship it on by default at all three sensitivities anyway (decision 7).

### Blocker: a provider that ignores the question fails in one of two silent ways

`parseSystemOne` throws on a missing `noise` or `standout` answer (`src/classifier/systemone.ts:117`). If fear is required the same way, a provider or model that drops the unknown question fails every post, retries three times (`src/classifier/client.ts:158,168`), never tries the backup provider (`parse` is not in `FALLBACK_KINDS`, `src/background/classifyService.ts:64`), leaves the feed untouched and triples the bill. Nothing names the cause: eval scores failed classifications as keep (`src/scoring.ts:77-82`), so the run looks like "the fear path never fires", not like a broken provider.

If instead the missing answer defaults, the feature silently never runs — and if it defaults to the 0.5 neutral, it mass-collapses. The cache is not validated on read (`src/background/store.ts:88-94`), so entries written before the field existed yield `undefined`; `decide()` must treat that as "not assessed".

Requirement: absent means no fire, a stats counter reports fear-unanswered separately from failures, and **Test connection** asserts the configured model returns the fear answer.

### Major: one control now sets two different thresholds

The user chose one control. The cost is that "Only the clearest noise · ≥70% confident" (`src/popup/popup.ts:24-29`) and the README table stop describing what the control does. Advanced's "Collapse at ≥ %" (`public/popup.html:76-78`) overrides only the quality threshold, so at a custom value the "one control" claim is already false. The corrections panel blends quality errors and taste errors into one `wrongly hidden` count (`src/corrections.ts:111-121`), so tuning one axis appears to validate the other. `score()` passes only `sensitivity` to `decide()` (`src/scoring.ts:79`), so nothing downstream can separate them.

Reviewers proposed surfacing a separate `fearConfidence` with both values shown, or hardcoding the fear threshold onto the existing `COLLAPSE_CONFIDENCE` table so no second table appears. Either way the popup must show both numbers and the Advanced help must say which one it overrides. A per-cause collapse count in `Stats`/`PageStats` is the only way to notice a fear threshold that is too low: an emptied feed currently looks identical to intended behaviour.

### Major: v4 orphans the cache, the repeat index and the only labelled data

Cache keys embed `PROMPT_VERSION` (`src/background/classifyService.ts:194`); the repeat index scope is `${PROMPT_VERSION}|${model}` (`:208`). Nothing purges by prompt version. After v4 every v3 entry stays on disk until LRU eviction, still counted in the popup's cache size, and crowds v4 signatures out of the 2,000-entry cap. Re-buying the cache is about 1.6M tokens, roughly $0.07 at list price — trivial in money, not in warm cache or template dedupe, which stay inert until posts are re-judged. Rollback to v3 code is compatible with leaving entries alone and incompatible with purging by scope; pick one and write it down.

The 33 v3 annotations drop to `different-prompt` (`src/corrections.ts:44-55`). `groupCorrections` already exists and could show the v3 group separately; it is only wired into `--mode stored`. `--mode stored` on a v3 export would otherwise score old rows with the fear rule inert and print a number that looks comparable to v4 and is not.

### Major: documentation, fixtures and the version bump

Claims in the README that stop being true in the same commit: "two independent yes/no questions" (`:56-59`), the sensitivity table's "Collapse when model confidence ≥" (`:84-99`), the 102-post real-feed calibration (measured on the quality axis only), "one signal rule applies at every sensitivity" (`:103-108`), and the results table once fear collapses join the count. The status table already says 589 tests while the Tests section says 668.

`tests/helpers.ts:5` (`cls()`) and `tests/systemone.test.ts:14` (`reply()`) are the fixture sources; whether the new answer is required or optional decides whether every service, feedback and corrections test changes at once or one fail-open test is added. Per `AGENTS.md`, `public/manifest.json` and `package.json` bump together, then `npm test`.

### The scope question the lenses did not settle

The YAGNI lens argues the feature may not be worth building at all: `NOISE` already names fearmongering, the hype gate already collapses the shouty third of this class, and Strict plus Advanced already hide more of it with no code. What remains is exactly "substantive but undesirable", which is taste. The user has made that call knowingly. The brief records it as taste; reviewers should not reopen it, but the README must not present it as a quality improvement.

## Goals vs. Non-Goals

**In scope**

* One new typed question in the same request: fear appeal about the reader's livelihood, industry or economy.
* Collapse above a per-sensitivity threshold, ahead of the substance veto; includes flat bad news and actionable warnings; excludes politics, grievance and personal misfortune.
* A cause-carrying policy result, a fear-specific reason, and a Review-mode display that shows the score that decided.
* Persistence of the fear probability through cache, feedback, export, eval rows, with absence meaning "not assessed".
* Truthful measurement: per-cause collapse counts; the new cost reported rather than relabelled away; the 33-row re-classification and the existing-signal check before the prompt edit.
* Tests, README correction, semver minor bump.

**Out of scope**

* The calibration/tuning feature (paused; the user is annotating under v3 first).
* A separate fear switch or a separate fear slider (one control, per the user's decision).
* Politics, grievance, personal misfortune.
* Re-labelling the 120 eval rows to make the false-positive rate go down. A fear label is added to every row for measurement, and the quality rate is reported separately on non-fear rows; the existing number is not bent to fit the rule.
* A general multi-axis policy engine; only as much structure as a third rule needs.

## Key Decisions & Staging for Next Steps

1. **Shape:** optional `fear` field on `Classification`, not a `SIGNAL_NAMES` member; absence means do not fire. Delete the dead `usefulness` signal in the same shape change.
2. **Policy:** `decide()` keeps three named checks in fixed order (fear, hype, quality) and returns the cause that fired. No rule table until a fourth axis exists.
3. **Control:** one segmented control, two thresholds. Popup shows both numbers; Advanced states that it overrides only the quality threshold. If this proves confusing in Review mode, revisit a separate fear value.
4. **Measure before editing the prompt:** (b) is done — existing signals do not meet the intent, so the question proceeds. (a) is pending: re-classify all 48 exported rows with the current model (`npm run eval -- --file signal-feedback.jsonl --mode llm`, about 48 calls) to bring the 15 `jev-1.14`/v2 rows under the current model and see whether they agree or flip. That is the only route to more than one negative row without waiting for weeks.
5. **Sequencing:** the user annotates under v3 first; v4 lands afterwards. The popup keeps the v3 corrections visible as a labelled group via `groupCorrections`, with one line saying what changed and that re-scoring is possible.
6. **Rollout:** decide purge-versus-leave for old cache and repeat entries, and say it in the README. Missing fear answer counted, not silent. **Test connection** probes for the answer.
7. **Resolved by the user:** the bypass is on by default at all three sensitivities. The reviewers' requirement is not a switch but measurement support: per-cause counts, the fear score in stored records, and a re-classification path. The "off until measured" option is declined, and the brief records that the over-hiding cost is unmeasured at the time of the decision.
8. **Measurement (user's choice):** every eval row carries a validated `fear` label; the report gives fear precision and recall, the quality false-positive rate on non-fear rows, and per-cause collapse counts, with the label-bias limitation printed next to them.


## Resolved Blockers (2026-11-29)

The user asked for the recommended resolution to be applied. All five blockers now have a mechanism; the measurement shape is the user's choice recorded as B3.

**B1 — fear score storage.** Add `fear?: number` (0–1, optional) to `Classification`, not to `SIGNAL_NAMES`. `coerceClassification` copies it only when it is a finite number in range and omits it otherwise; absence means "not assessed", and `decide()` treats an absent value as "this rule does not fire". Thread it through `parseSystemOne`, the cache (raw object survives), `ClassificationRecord` and `FeedbackEntry` (both embed `Classification`), the export row, and `rowsToInputs`, which must stop re-listing fields and pass the classification object through unchanged. Round-trip test: parse → store → export → `--mode stored`. Delete the dead `usefulness` member from `SIGNAL_NAMES` and its comment in the same change.

**B2 — reason and cause.** Add `cause?: 'hype' | 'fear' | 'noise'` to `PolicyResult`, set only when the outcome is `collapse`. `decide()` keeps three named checks in fixed order (fear, hype, quality) and each returns its cause; the reason for a collapse comes from the cause, not from `reasonFor`. Add one fear sentence (for example "Bad news framed to alarm"), and a test that a fear collapse with evidence 0.9 never renders the thin-claims sentence. The presenter shows the deciding score and names the cause in the bar; `whyBreakdown` gains fear. The existing hype path gets the same treatment in the same edit, since it has the same bug today.

**B4 — provider that ignores the question.** The fear answer is optional at parse time: missing or non-numeric means the field is omitted, never defaulted to 0.5, and the rule stays inert for that post. A `fearUnanswered` counter joins `Stats` and is shown next to failures. **Test connection** sends one probe post and asserts the answer is present, failing with a message that names the model. No fallback-provider change.

**B3 — measurement (chosen by the user).** Every eval row gets an optional `fear` label (boolean, or a small enum such as `fear` / `neutral` / `political-personal` so the two exclusions are testable), validated by `loadDataset`, and all 120 rows must carry it before the rule is scored. The loader rejects a partial set. Reports gain: fear precision and recall against those labels; the quality false-positive rate computed on rows that are not fear appeals, so the headline stays comparable; and a per-cause collapse count. The labels are added for measurement, not to lower the existing number, and the `Row`/`Metrics` shape change is part of the same edit.

The labels come from the same person who chose the rule, so they can encode the gate. The draft must state that limitation next to the numbers, the same way the repo already flags synthetic labels as non-independent.

**B5 — one control, two thresholds.** The popup prints both numbers per preset (quality and fear), and the Advanced help says the override applies to the quality threshold only. The corrections table keeps one count, but each row's bar and hover name the cause, so a mistake can be attributed. No separate fear slider.

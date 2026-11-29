> **Draft / self-review.** Simulation and stub paths verified; live provider
> **not** verified. No merge, deployment, real complaint or paid call.

Tracks [#1](https://github.com/friendly-neighborhood-coding-man/civicpulse/issues/1).

# 15 · AI Release Corrections

**Base:** `stack/14-ai-demo-polish` (`a655590`, including the stage-13 lint fix)
**Head:** `stack/15-ai-release-corrections`
**Status:** Draft.

## Why

The independent review on PR #13 found two pilot blockers: concurrent requests
could bypass the AI call budget, and the consent text did not say that the
resized photo can still contain faces or plates. The review on PR #14 also
recorded a red stage-13 CI run. This branch fixes all three and adds the
submission evidence.

## What changed

### 1. Durable pre-call accounting (migration 11)

`ai_call_reservations` is written before a provider call, inside the same
transaction that checks the per-report and live budgets.

- Partial unique index on `(report_id, input_fingerprint)` for `pending`: two
  identical concurrent requests make **one** call; the other gets
  `409 ANALYSIS_IN_PROGRESS`.
- Failed, timed-out, malformed and guardrail-rejected attempts keep a
  `billable = 1` reservation, so they count toward the attempt budget.
- Pending rows older than two minutes are abandoned on the next attempt; they
  stay billable, which errs toward under-spending.
- No prompt, citizen text, image or provider body is stored in the table.
- `npm run ai:usage` now reports billable attempts separately from token totals.

Reproduction on the old head: **2** provider calls for two identical concurrent
requests, and **2** failed live attempts allowed under a one-call budget. The new
suite fails on the old code and passes now.

### 2. Consent disclosure

- The form states that faces/plates may still be visible and that resizing and
  EXIF removal are not anonymity.
- The checkbox is unchecked by default and is no longer labelled “(선택)”.
- The server returns 400 without consent **before** creating a reservation.
- New `e2e-consent` suite drives the real browser → server → provider path
  against a local stub: no call before opt-in, exactly one after, and a replayed
  HTTP request reuses the result.

### 3. Model and CI

- Default model is now **`gpt-6.1-terra`** (image input, Structured Outputs,
  Responses API, $1/$5 per 1M tokens; checked 2026-11-28). `reasoning.effort`
  defaults to `low`; `off` omits it for non-reasoning overrides.
- Stage 13's unused-parameter lint failure is fixed at `7405ff8`; stage 14 was
  forward-merged (`a655590`). Both check runs are green.

### 4. Submission evidence

- `e2e-demo/journey.spec.ts`: the full 12-step journey on Pixel 5 and desktop.
- `docs/SUBMISSION.md`: description, architecture, demo script, limitations and
  an unexecuted deployment plan.
- `HANDOFF.md`, `docs/AI.md`, `docs/DEPLOYMENT.md`, `docs/ARCHITECTURE.md`,
  `docs/DEMO.md` and `docs/TOSS_READINESS.md` updated.

## Verification

| Check | Result |
| --- | --- |
| typecheck / lint | PASS |
| unit | **215 tests / 32 files** |
| build | PASS |
| demo Chromium | **21 passed** |
| password Chromium | **4 passed** |
| fallback Chromium | **1 passed** |
| consent Chromium (local stub) | **2 passed** |
| demo + journey | **3 passed** (screenshots, phone journey, desktop journey) |

## Limitations

- No live provider call; `LIVE_MODEL_NOT_VERIFIED`.
- The reservation budget bounds attempts, not currency.
- The consent suite's provider is a stub, not a model.
- No hosted demo, no Toss integration, nothing merged or deployed.

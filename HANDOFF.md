# CivicPulse — handoff (AI release corrections)

Latest verified head: **`stack/15-ai-release-corrections`**, at the commit
containing this file (`git log -1`). Date: **2026-11-29**.
Repository: <https://github.com/friendly-neighborhood-coding-man/civicpulse>.

Everything here is synthetic. No real complaint was created or sent, no
email/SMS was sent, no government contact was invented as working, nothing was
deployed, no repository setting was changed, no Toss SDK was added, and **no paid
API call was made**. The default AI path is a simulation and the live adapter is
**not verified** (`LIVE_MODEL_NOT_VERIFIED`).

## Branches and CI

| Stage | Branch | Base | Head | CI |
|---|---|---|---|---|
| 12 | `stack/12-multimodal-ai` | `stack/11-auth-privacy-corrections` | `fc9e9c1` | **success** |
| 13 | `stack/13-ai-verification` | `stack/12-multimodal-ai` | `7405ff8` | **success** |
| 14 | `stack/14-ai-demo-polish` | `stack/13-ai-verification` | `a655590` | **success** |
| 15 | `stack/15-ai-release-corrections` | `stack/14-ai-demo-polish` | this commit | see PR |

- `7405ff8` fixes stage 13's lint failure (unused `failure code` parameter). It
  was reproduced locally: `analysis.ts:234 'code' is defined but never used`.
- `a655590` is a **forward merge** of stage 13 into stage 14, so the stack is
  consistent without a rewrite. Content is identical to `7640bfe`.
- Draft PRs **#13**, **#14** and **#15** exist and are unmerged. Stage 15 needs a
  new Draft PR; `gh` is not installed here, so use:

  <https://github.com/friendly-neighborhood-coding-man/civicpulse/compare/stack/14-ai-demo-polish...stack/15-ai-release-corrections?expand=1>

  or, once authenticated:

  ```bash
  gh pr create --draft \
    --base stack/14-ai-demo-polish --head stack/15-ai-release-corrections \
    --title "15 · AI Release Corrections" \
    --body-file docs/pr/15-ai-release-corrections.md
  ```

## Independent review findings and fixes

### 1. Concurrent requests could bypass the AI call budget (pilot blocker)

The review on PR #13 found that budget checks ran before the `await` on the
provider, while the analysis row was inserted after it. Reproduced on the
pre-fix head with a delayed stub:

- two identical concurrent requests → **2 provider calls** (expected 1);
- two failed live attempts under a one-call global budget → **2 attempts**
  (expected the second to be refused).

Fix (migration 11 + `src/lib/domain/analysis.ts`):

- `ai_call_reservations` is inserted **before** the call, in the same
  `BEGIN IMMEDIATE` transaction as the per-report and live budget checks.
- A partial unique index on `(report_id, input_fingerprint) WHERE status='pending'`
  makes the second identical request fail with `409 ANALYSIS_IN_PROGRESS` before
  any provider call.
- A live attempt is `billable = 1` from reservation time, so timeout, malformed
  JSON and guardrail rejection still count. The budget queries count
  reservations, not `mode='live'` analyses.
- Pending rows older than two minutes are marked `abandoned` by the next attempt
  (crash recovery). They stay billable, which errs toward under-spending.
- The table stores no prompt, citizen text, image or provider body.

Tests: `tests/ai-accounting.test.ts` (6) covers identical overlap, different
reports at a one-call limit, timeout accounting, malformed accounting, restart
plus stale recovery, and simulation not consuming the live budget. The consent
browser suite also replays an HTTP request and asserts no second provider call.

### 2. Consent disclosure was imprecise (pilot blocker)

The resized copy is metadata-free but **not pixel-redacted**. The form now says
so explicitly, the checkbox is unchecked by default and no longer says
“(선택)”, and the server rejects an external call without consent **before** any
reservation. `e2e-consent/ai-consent.spec.ts` drives the real browser path
against a local Responses stub: no call before opt-in, exactly one after, and the
panel shows live provenance only then.

### 3. Stage-13 CI was red

Fixed at `7405ff8`; stage 14 forward-merged at `a655590`. Both commits now have
`completed/success` check runs. This is not hidden behind stage 14's green run:
the stage-13 branch itself is green.

## Provider, model and inference status

- Adapter: OpenAI Responses API via `fetch` (no SDK).
- Default model: **`gpt-6.1-terra`** (official page checked 2026-11-28): image
  input, Structured Outputs, Responses API, $1/$5 per 1M input/output tokens.
  `reasoning.effort` defaults to `low`; set `off` for a non-reasoning override.
  The old `gpt-5-mini` default is deprecated.
- Modes: simulation (default) or `openai`. Live mode without a key records an
  explicit `missing_credentials` fallback — never simulated output labelled as a
  model result.

| Path | Status |
|---|---|
| Simulation | **VERIFIED** — unit + Chromium; human-written fixtures, labelled |
| Live adapter | **CONTRACT-TESTED** against stubs only |
| Live without key | **VERIFIED** — explicit fallback in Chromium |
| Real provider call | **NONE** — `LIVE_MODEL_NOT_VERIFIED` |

### Operator smoke test (only with authorization and a spending limit)

1. Set `CIVICPULSE_AI_MODE=openai`, `OPENAI_API_KEY`,
   `CIVICPULSE_AI_MODEL=gpt-6.1-terra`, `CIVICPULSE_AI_DAILY_LIMIT=1`,
   `CIVICPULSE_AI_USER_DAILY_LIMIT=1`, `CIVICPULSE_AI_PER_REPORT_LIMIT=1`, and a
   provider-side spending limit.
2. Use one synthetic sample photo and one short description; tick consent.
3. Confirm the panel says **실제 AI 분석**, record sanitized observations and
   `npm run ai:usage`, and check the provider invoice separately.
4. Set the mode back to `mock`.

## Verification (working head)

| Check | Result |
|---|---|
| `npm run check` | **PASS — 215 tests / 32 files** |
| `npm run build` | PASS |
| `npm run e2e` | **21 passed** (19 desktop + 2 phone-sized AI) |
| `npm run e2e:password` | **4 passed** |
| `npm run e2e:fallback` | **1 passed** |
| `npm run e2e:consent` | **2 passed** (local stub) |
| `npm run e2e:demo` | **3 passed** (screenshots + phone and desktop journeys) |

The browser suites use a production build. The full journey covers: synthetic
photo + description → labelled analysis → apply/edit → mask/preview/publish →
anonymous read → support → moderated evidence → follow-up draft/review →
withdrawal with 404 photo routes.

## Cost

No paid call was made, so measured spend is **KRW 0**. At `gpt-6.1-terra` list
prices for ~1 500 input + 600 output tokens:

```
1500/1e6 * 1 + 600/1e6 * 5 = $0.0045  ≈ 6 KRW at 1 400 KRW/USD
```

This is an estimate, not an invoice. The attempt budget is not a currency cap;
set a provider-side spending limit for a hard stop.

## Submission materials

- **`docs/SUBMISSION.md`** — description, problem/solution, architecture, AI
  status, privacy, what is simulated, test evidence, limitations, 2–3 minute
  script, screenshot checklist, unexecuted deployment plan and roadmap.
- **`docs/DEMO.md`** — runbook, AI walkthrough, full journey, honest failure demos.
- **`docs/AI.md`** — contract, providers, privacy, guardrails, accounting,
  cost, smoke test.
- **`docs/ARCHITECTURE.md`**, **`docs/DEPLOYMENT.md`**, **`docs/TOSS_READINESS.md`**.
- **`docs/screenshots/`** — five synthetic images, all labelled simulation.
- **`docs/pr/12…15-*.md`** — PR bodies and addenda.

## Demo

```bash
npm ci
npm run demo:ai     # fresh simulation-mode demo on http://127.0.0.1:3500
```

Or `npm run dev` (simulation is the default). The automatic equivalent is
`npm run e2e:demo`.

## Remaining blockers, ranked by submission impact

1. **Live model unverified.** A submission must say so; one authorized,
   bounded smoke test would replace `LIVE_MODEL_NOT_VERIFIED` with measured
   output and cost.
2. **No hosted public demo.** Deployment is not authorized; the plan in
   `docs/SUBMISSION.md` is ready but unexecuted.
3. **Draft PRs only.** #13–#15 are green but unmerged, and #16 still needs
   creation; this is deliberate policy, not a technical blocker.
4. **Retention scheduler absent.** Removed rows and queued media need an
   external cron; `mediaCleanupPending` is unalerted.
5. **Single-node SQLite and local media.** Fine for a demo, not a pilot.
6. **Korean copy review.** The AI prompt, labels and fallback language have not
   been reviewed by a native speaker.
7. **Toss integration.** Not started: no app registration, credentials, SDK or
   verified platform claims.

## Known limitations

- Guardrails are Korean-centric patterns, not a truth classifier.
- No image OCR/PII detector; human masking is the control.
- Simulation analyses no pixels; only the three shipped samples have
  observations.
- Fallback drafts are deterministic templates and cannot be applied.
- The call-count budget is not a guaranteed currency cap.
- Chromium only; Pixel 5 emulation and desktop, not physical devices.
- Published text has no revision flow; withdrawal is the remedy.
- Password accounts still lack registration, reset, MFA and server-side
  revocation.

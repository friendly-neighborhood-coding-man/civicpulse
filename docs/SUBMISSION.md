# CivicPulse — submission package

**Prepared:** 2026-11-29
**Repository:** <https://github.com/friendly-neighborhood-coding-man/civicpulse>
**Working head:** `stack/15-ai-release-corrections` (see `HANDOFF.md` for the exact SHA)
**Hosted demo:** **none.** No deployment has been executed or authorized.
**Live AI:** **not verified.** `LIVE_MODEL_NOT_VERIFIED`; every claim below is
about the simulation path and the tested integration seams.

## One line

CivicPulse turns a photo, an approximate district and a short Korean description
into an editable, private civic-report draft, then lets the citizen decide what
to publish — with explicit provenance, human redaction and no automatic filing.

## Problem

Reporting a broken sidewalk or an overflowing bin is tedious: the citizen has to
work out the right category, write a neutral description, find the official
channel, and decide what personal detail is safe to expose. Existing tools either
publish raw photos or hide the uncertainty behind a confident-sounding text.

## Solution

1. The citizen uploads a photo, chooses a district and writes a sentence.
2. The existing deterministic flow always creates a private draft.
3. Optionally, one multimodal analysis returns **structured observations**,
   hedged interpretations, safety concerns, unknowns, missing evidence, privacy
   review points and a four-field Korean draft.
4. Nothing is published or filed. The citizen applies the draft, edits it, and
   passes the existing mask/preview/consent publication gate.
5. Other citizens can support and add moderated evidence; a follow-up draft is
   prepared only after new approved evidence and explicit human review.

## What is verified

| Claim | Evidence |
|---|---|
| Private draft from photo + district + description | Chromium journey and existing report specs |
| Structured analysis parsed, validated and labelled | 215 unit tests / 32 files; simulation fixtures |
| Observations / interpretations / unknowns separated in UI | `e2e/ai-assist.spec.ts`, `e2e-demo/journey.spec.ts` |
| Editable draft, no silent overwrite of citizen text | unit + Chromium apply tests |
| Publication requires masking, preview and three acknowledgements | `e2e/privacy.spec.ts` |
| Concurrent identical AI requests make **one** provider call | `tests/ai-accounting.test.ts` + browser consent suite |
| Failed/malformed AI attempts still count against the attempt budget | `tests/ai-accounting.test.ts` |
| External transfer requires explicit consent; server rejects without it | `e2e-consent/ai-consent.spec.ts` (local stub) |
| Withdrawal closes the public page, report photo and evidence photo | journey + `e2e/takedown.spec.ts` |
| Full journey on phone (Pixel 5) and desktop | `npm run e2e:demo` — 2 journeys |

**Not verified:** a real model response, real latency, real provider billing, a
hosted URL, Toss integration, real government submission.

## Demonstration walkthrough

`npm run demo:ai` builds and starts a fresh simulation-mode instance on port
3500. No key, no network, no cost. Demo identities are synthetic.

1. Sign in as **김민지**.
2. **새 제보** → **보도 파손** sample → **서울 마포구** → `OO초등학교 후문` →
   `여기 길이 깨져서 위험해요`.
3. Point out the disclosure: simulation, no external transfer, AI optional.
4. Press **AI로 제보 정리하기**. On the draft page read the badge
   **시뮬레이션 · 모델 미호출** and the sections: directly visible, AI
   interpretation (hedged), safety concerns, unknowns, missing evidence, privacy
   review. The clarification question is optional; skip it.
5. **이 초안을 편집기에 적용**, change the title, save. The provenance card says
   **시뮬레이션 · 적용됨** and the original sentence is preserved verbatim.
6. Draw a mask, **서버 미리보기 만들기**, tick the three acknowledgements,
   **가림 처리 후 공개**.
7. Open the public link in a signed-out context; support it as **박준**.
8. As **데모 운영자**, approve a pending evidence photo. As **김민지**, create
   and review the follow-up draft. It is never sent; the official-channel link is
   user-initiated.
9. Withdraw. The public page and both photo routes return 404.

The automatic equivalent is `npm run e2e:demo`, which runs this journey at Pixel
5 and desktop sizes against a production build.

## Suggested 2–3 minute recording

| Time | Shot |
|---|---|
| 0:00 | Home, “데모 · 합성 데이터”, one-sentence problem |
| 0:15 | New report: sample photo, district, sentence, disclosure |
| 0:35 | Simulation badge; observations vs interpretations vs unknowns |
| 1:05 | Apply, edit, save; provenance card |
| 1:25 | Mask, preview, acknowledgements, publish |
| 1:50 | Signed-out public page; support as a second citizen |
| 2:10 | Moderator approves evidence; follow-up draft reviewed, not sent |
| 2:35 | Withdraw; 404 on the public page and photos |
| 2:45 | What is real vs simulated; no auto-filing; limitations |

If the full moderation sequence is too long, pre-approve the evidence and start
at 1:50; say that the evidence was approved in the same run.

## Architecture

```
Browser (Next.js App Router)
  ├─ new report form ── multipart ──> POST /api/reports (private draft)
  │                                   └─ deterministic Korean draft, media sanitised
  ├─ analysis panel ─── JSON ───────> POST /api/reports/{id}/analysis
  │                                   ├─ same-origin + owner + draft-only
  │                                   ├─ consent gate (external provider)
  │                                   ├─ reservation + budget transaction
  │                                   ├─ 512px metadata-free JPEG
  │                                   ├─ one provider call (or simulation)
  │                                   └─ strict schema + guardrails + provenance
  ├─ apply ─────────────────────────> POST /api/reports/{id}/analysis/apply
  ├─ privacy/redaction ─────────────> masks + text review token + publish
  ├─ community ─────────────────────> support, moderated evidence, timeline
  └─ follow-up / withdrawal ────────> human-reviewed draft, public takedown
SQLite (node:sqlite, WAL) + local media   |   one Next.js Node process
```

- **Providers:** simulation (default, no network), OpenAI Responses adapter
  (`fetch`, no SDK), explicit fallback when live mode has no key.
- **Default model:** `gpt-6.1-terra` — image input, Structured Outputs, Responses
  API, $1/$5 per 1M input/output tokens (official pages checked 2026-11-28).
- **Storage:** `report_analyses` (result + provenance) and
  `ai_call_reservations` (attempt accounting) hold no prompt, image or citizen
  text beyond the report itself.

## AI model and inference status

| Path | Status |
|---|---|
| Simulation (`CIVICPULSE_AI_MODE=mock`, default) | **VERIFIED**; observations are human-written for three shipped samples and the UI says so |
| Live adapter request/response contract | **VERIFIED against stubs only** |
| Live mode without a key | **VERIFIED**: explicit `AI 사용 불가 · 대체 초안`, never simulated output relabelled |
| Real provider call | **NONE** — `LIVE_MODEL_NOT_VERIFIED`; no key or spend authorized |

The consent browser suite points the adapter at a **local stub**, so it proves
the real client → server → provider request shape and the consent gate without a
paid call. It is not evidence of inference quality.

## Privacy and safety design

- The AI receives only the resized, metadata-free working copy, the district
  label and the citizen's text. No original, GPS, landmark, account id or storage
  key.
- **The copy is not pixel-redacted.** Faces or plates may be visible. The form
  says this, requires an unchecked-by-default opt-in, and the server returns 400
  without consent. The no-AI path is always available.
- The publication gate is separate and stronger: manual masks, a server-rendered
  preview, and three acknowledgements bound to the exact public text.
- AI output is untrusted: strict schema, guardrails that drop list items or
  reject a whole draft, no URL/agency/legal fields, no database or URL control.
- AI privacy warnings are advisory; their absence is not proof of safety.
- No automatic publication, filing, email or SMS. Official links are
  user-initiated and come from the verified registry, not the model.

## What is simulated

- In the default demo, **no model runs**. Observations for the three shipped
  sample illustrations were written by a human; any other image gets zero
  observations and an explicit “not analysed”.
- All identities, reports, photos, support counts and evidence are synthetic.
- The consent suite's provider is a local HTTP stub returning a canned result.
- The follow-up draft is a deterministic template, not a model completion.

## Testing evidence

Run on the working head, production builds:

```text
npm run check        typecheck + lint + 215 tests / 32 files   PASS
npm run build                                                  PASS
npm run e2e          21 Chromium tests (19 desktop + 2 phone AI) PASS
npm run e2e:password 4 Chromium tests                          PASS
npm run e2e:fallback 1 Chromium test (live mode, no key)       PASS
npm run e2e:consent  2 Chromium tests (local provider stub)    PASS
npm run e2e:demo     3 tests: screenshots + 2 full journeys    PASS
```

The concurrency defect was reproduced on the pre-fix code: two identical
concurrent requests produced **2** provider calls, and two failed live attempts
were allowed under a 1-call budget. Both now fail the suite. Independent review
and the exact commands are recorded in `HANDOFF.md`.

CI: PRs #13, #14 and #15 have green check runs. They remain **Draft**; nothing is
merged or deployed.

## Known limitations

- No live inference has been observed; model quality, latency and cost are
  unknown beyond list-price estimates (~$0.0045 per analysis).
- The attempt budget is not a currency cap; provider-side billing may differ.
- Guardrails are Korean-centric pattern rules, not a truth classifier.
- No automatic PII detection; human masking is the control.
- Simulation analyses no pixels; only the shipped samples have observations.
- Single-node SQLite, local media, in-process rate limits; no horizontal scale.
- Retention needs an external scheduler; no alerting for stuck media cleanup.
- Published text has no revision/erratum flow; withdrawal is the remedy.
- Password mode has no registration, reset, MFA or server-side session
  revocation.
- No Toss SDK, no hosted deployment, no real government integration.

## Deployment plan (not executed)

1. Provision one Node 22 host with a persistent volume mounted at
   `CIVICPULSE_DATA_DIR`; run `npm ci && npm run build && npm start` under a
   supervisor.
2. Put TLS and a request-body limit in front; keep `CIVICPULSE_AUTH_MODE=password`
   for any non-demo audience and provision accounts with `npm run user:create`.
3. Set a 32+ character `CIVICPULSE_SESSION_SECRET`; never inherit one from a
   screenshot or commit.
4. Start with `CIVICPULSE_AI_MODE=mock`. If live AI is authorized, set
   `OPENAI_API_KEY`, `CIVICPULSE_AI_MODEL=gpt-6.1-terra`, small daily limits and a
   **provider-side spending limit**, then run the one-call smoke test in
   `docs/AI.md`.
5. Schedule `npm run retention` daily; back up the SQLite file (using
   `sqlite3 .backup`) and both media directories.
6. Verify `/api/health` (`schemaVersion`, `ai.mode`, `mediaCleanupPending`,
   `retentionEligible`) and run the full browser suites against the deployed
   origin before sharing it.
7. Do not claim a hosted demo until these steps are done and tested.

## Roadmap

1. Authorized live smoke test; record sanitized output, tokens and invoice.
2. Korean copy/UX review with native speakers.
3. External retention scheduler and alerting; published-text erratum flow.
4. Provider-side PII pre-screening (only with a measured false-positive rate).
5. Password account lifecycle: reset, MFA, session revocation.
6. Apps in Toss: server-verified identity, WebView upload, consent, HTTPS
   backend, official-channel navigation, `.ait` build — none started.

## Screenshot checklist

- `docs/screenshots/ai-01-input-mobile.png` — form, synthetic photo, disclosure
- `docs/screenshots/ai-02-analysis-mobile.png` — simulation badge + observations
- `docs/screenshots/ai-05-draft-preview-mobile.png` — draft preview + apply
- `docs/screenshots/ai-03-draft-mobile.png` — applied draft in the editor
- `docs/screenshots/ai-04-analysis-desktop.png` — desktop panel

All are synthetic and show the simulation badge. They must not be presented as
live inference.

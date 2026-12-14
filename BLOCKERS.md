# BLOCKERS.md

Things that could not be completed in this session, why, and what unblocks them. Phase 0 appends entries here automatically.

## Credentials
- **Higgsfield, OpenRouter and ElevenLabs keys are set** (local `.env.local`, gitignored) and each was checked against its service on 2026-12-14. They still have to be added to the deployment's environment.
- **BLOB_READ_WRITE_TOKEN not set.** Media is stored on local disk (`.data/`). That's fine locally but doesn't persist on Vercel serverless.
  *Unblock:* create a Blob store and set the token.
- **EMAIL_SERVER / EMAIL_FROM not set.** Magic links are shown on the login page (dev mode only).
  *Unblock:* set an SMTP URL.

## Higgsfield API credits
- **The Higgsfield API account has no credits.** Phase 0's first request (a Seedream still) was refused with `403 not_enough_credits` on 2026-12-14. Nothing was generated or charged; the refused attempts no longer count against the spend cap.
  *Unblock:* add credits to the Higgsfield API account behind this key, then run `npm run phase0`.

## Models not available on this account's Higgsfield API
Checked against the account's REST catalog (`GET https://api.higgsfield.ai/models`, 118 models) on 2026-12-14.
- **MAGI-2 is not offered over the REST API** (Higgsfield lists it in its own app, but not in the API catalog). Its endpoint stays empty, so Phase 0 records it as unavailable and cannot compare it with Happy Wan.
  *Unblock:* if Higgsfield adds it, set `HF_ENDPOINT_MAGI_2` to the slug shown by `GET /models`.
- **Nano Banana Pro is not offered over the REST API.** Stills, face lock, character sheets and the venue plate use **Seedream 5.0 Pro** instead (`bytedance/seedream/v5.0/pro/edit` with reference images, `…/text-to-image` without). The brief allows "whatever image model Higgsfield offers".
- **Happy Wan** is available: `alibaba/happy-wan/reference-to-video`, with its request fields confirmed using Higgsfield's free estimate check.

## Real-face references
- Not tested (no Higgsfield credits yet). Phase 0 test T1 records whether each engine accepts a real-face reference. If one refuses, the refusal is logged here and that path stops. No workaround is attempted. A Seedance consent-verified route is only used if Higgsfield documents one (`HF_SEEDANCE_CONSENT_ROUTE`); none is documented publicly today.

## Deployment
- **No Vercel preview deployment.** There's no `VERCEL_TOKEN` or Vercel CLI in the session. The Vercel connector returned 403 for the account's team scope and needs the owner to approve team access in a browser, which would mean stopping to ask. A working preview also needs a hosted `DATABASE_URL`, `AUTH_SECRET` and Blob token, none of which exist yet. Exact commands are in REPORT.md under "Deploy".
- **Vercel Cron frequency.** `vercel.json` schedules `/api/cron/jobs` every minute. On the Hobby plan crons run at most once a day. Renders still progress, because the chat UI advances jobs while it polls, but a Pro plan is needed for background progress when no one has the chat open.

## Test media
- `./test-assets` is absent, so Phase 0 (when run) generates a non-real portrait for the face test and notes this in its report. The face-acceptance question for **real** faces then remains open until real, consented test photos are added.


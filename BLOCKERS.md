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
- **Vercel project `pageantcoach` exists in the C-TechAI team** (Hobby plan), with a Blob store (`pageantcoach-media`) and preview-only env vars: the three API keys, invite codes, `AUTH_SECRET`, `CRON_SECRET`, `ALLOW_DEV_LOGIN_LINK`, `FEATURE_VIDEO`, `VIDEO_ENGINE`.
- **Database connected and preview live.** Neon (free plan) is connected to the project, and the Vercel build creates the tables (`prisma db push`). Preview: https://pageantcoach-git-claude-charming-shannon-56etl5-c-tech-ai.vercel.app (Vercel login required). The login page renders; no runtime errors so far.
- **To check on the first real render:** the Vercel build log warns that npm did not run some install scripts, including `ffmpeg-static`'s. If that left ffmpeg missing, frame extraction for the review and the sound mix will fail on Vercel even though they work locally.
- **An accidental production deployment was made and taken offline.** The first deployment through the API (from the branch, no target given) was built as production because the project had no production deployment yet. It had no keys, invite codes or database. The project was paused within minutes, so `pageantcoach.vercel.app` now returns 503. Unpause it only when you choose to go to production.
- **Cron is daily.** Hobby refuses crons that run more than once a day, so `vercel.json` runs `/api/cron/jobs` once a day as a backstop. Renders still progress while the chat is open, because the job-status check advances the job.

## Test media
- `./test-assets` is absent, so Phase 0 (when run) generates a non-real portrait for the face test and notes this in its report. The face-acceptance question for **real** faces then remains open until real, consented test photos are added.


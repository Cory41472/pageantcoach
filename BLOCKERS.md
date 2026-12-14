# BLOCKERS.md

Things that could not be completed in this session, why, and what unblocks them. Phase 0 appends entries here automatically.

## Missing credentials (the mock provider covers each one, so the full flow still runs)
- **HIGGSFIELD_API_KEY (+ HIGGSFIELD_API_SECRET) not set.** Phase 0 was skipped ("skipped: no key"). Stills and video use the mock provider (`public/mock`).
  *Unblock:* set the key, then run `npm run phase0`.
- **ANTHROPIC_API_KEY not set.** The coach runs as the scripted mock coach (`lib/mockCoach.ts`), which calls the same tools. Prompt writing uses templates instead of the skills. The review agent returns a mock "all met" review clearly marked `mock: true` / "(mock)".
  *Unblock:* set the key. The real coach, skill-driven prompt writers and vision review turn on automatically.
- **ELEVENLABS_API_KEY not set.** In mock mode, placeholder crowd and emcee audio is used so the sound path is still tested. **In real mode without this key, only "no sound" is offered** (plus engine sound when the engine has it), as the brief requires.
  *Unblock:* set the key.
- **BLOB_READ_WRITE_TOKEN not set.** Media is stored on local disk (`.data/`). That's fine locally but doesn't persist on Vercel serverless.
  *Unblock:* create a Blob store and set the token.
- **EMAIL_SERVER / EMAIL_FROM not set.** Magic links are shown on the login page (dev mode only).
  *Unblock:* set an SMTP URL.

## Higgsfield endpoint IDs
- **Happy Wan, MAGI-2 and Nano Banana Pro have no endpoint in Higgsfield's public REST catalog** (docs.higgsfield.ai, checked 2026-12-14). The model IDs are verified (`happy_wan`, `magi_2`, `nano_banana_pro`), but the REST path is not, and the brief says never to guess. Calls to these engines raise `EndpointUnverifiedError` until `HF_ENDPOINT_HAPPY_WAN`, `HF_ENDPOINT_MAGI_2` and `HF_ENDPOINT_NANO_BANANA_PRO` are set from the Higgsfield console. Seedance 2.5 has a documented endpoint.
  *Also check:* the request body shape for these engines (see DECISIONS #13).

## Real-face references
- Not tested (no key). Phase 0 test T1 records whether each engine accepts a real-face reference. If one refuses, the refusal is logged here and that path stops. No workaround is attempted. A Seedance consent-verified route is only used if Higgsfield documents one (`HF_SEEDANCE_CONSENT_ROUTE`); none is documented publicly today.

## Deployment
- **No Vercel preview deployment.** There's no `VERCEL_TOKEN` or Vercel CLI in the session. The Vercel connector returned 403 for the account's team scope and needs the owner to approve team access in a browser, which would mean stopping to ask. A working preview also needs a hosted `DATABASE_URL`, `AUTH_SECRET` and Blob token, none of which exist yet. Exact commands are in REPORT.md under "Deploy".
- **Vercel Cron frequency.** `vercel.json` schedules `/api/cron/jobs` every minute. On the Hobby plan crons run at most once a day. Renders still progress, because the chat UI advances jobs while it polls, but a Pro plan is needed for background progress when no one has the chat open.

## Test media
- `./test-assets` is absent, so Phase 0 (when run) generates a non-real portrait for the face test and notes this in its report. The face-acceptance question for **real** faces then remains open until real, consented test photos are added.

## Git push
- **Push to `claude/charming-shannon-56etl5` refused (403):** the Claude GitHub App has no access to Cory41472/pageantcoach for this organization. All work is committed locally in the session.
  *Unblock:* reconnect GitHub at https://claude.ai/connect-github and install the Claude GitHub App on the repository, then push the branch.

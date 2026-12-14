# PageantCoach: session report

**Status:**
- Phase 1 (chat app with try-on stills) is built and verified end to end on the mock provider.
- The Phase 2 video pipeline is built behind `FEATURE_VIDEO`.
- The Phase 0 harness ran with the real keys but was **stopped by Higgsfield: the API account has no credits** (`not_enough_credits`). Nothing was generated or charged.
- No Vercel deployment was made, so nothing was promoted to production. The deploy commands are below.

## 1. What was built

| Area | Where | Notes |
|---|---|---|
| Single chat screen | `app/page.tsx`, `app/components/Chat.tsx` | Inline upload cards with thumbnails, a consent form, verdict pills, notices, a cost quote card, a job card, stills and the video, all shown as chat messages |
| Invite-only magic link | `lib/auth.ts`, `app/login/*` | Auth.js v5. `INVITE_CODES` gates new emails. JWT sessions |
| PageantCoach | `prompts/coach.md`, `lib/coach.ts` | Claude Opus 5.5 through OpenRouter (`lib/llm.ts`) with tool calling; reasoning passed back across tool calls. A scripted mock coach runs when there's no key |
| 14 coach tools | `lib/tools/index.ts` | `request_upload`, `save_profile`, `record_guardian_consent`, `build_face_lock`, `add_look_detail`, `tryon_still`, `build_character_sheet`, `set_venue`, `set_sound`, `assess_change_request`, `quote_render`, `start_render`, `get_job_status`, `search_knowledge`. Every call is logged to `ToolLog` |
| Feasibility rules | `config/feasibility.ts` (editable), `lib/feasibility.ts` | Verdicts: can_do, can_do_with_limits, not_yet. Each comes with a one- or two-sentence "what to expect" and an alternative |
| Safety | `config/safety.ts`, `lib/safety.ts`, `app/api/upload`, `app/api/consent` | Guardian consent (exact text, timestamp, account id); subject confirmation; wardrobe gate for minors at both the coach and API level; ownership checks on all media; "AI preview" watermark on everything generated |
| Skills at runtime | `lib/skills.ts`, `lib/prompts.ts` | castkit (stations 0/1/2/4), scenecraft (venue plate), happydirector / magicut / shotcaller (one prompt writer per engine, all from `prompts/runway.md`). Caps enforced, including the extra characters per `@image` tag |
| Providers | `lib/providers/*` | Higgsfield REST (upload, submit, poll, estimate), ElevenLabs (sound effects + TTS), mock provider. All three video engines share one `VideoEngine` interface |
| Jobs | `lib/jobs.ts`, `app/api/cron/jobs`, `vercel.json` | DB job table plus Vercel Cron. Steps: prompt → submit → poll (15 s, 15-minute ceiling) → finish (audio mix + watermark) → review → retry once or deliver |
| Review agent | `lib/review.ts` | 8 frames extracted with ffmpeg, Claude vision through OpenRouter with a JSON schema, 7 objectives rated met / partly / not met. One automatic retry with an adjusted prompt; after a second failure the coach says so honestly. The review JSON is stored on the `Render` row |
| Spend cap | `lib/spend.ts` | Stored in the DB and atomic: 6 videos (3 per engine) and 20 images. Never more than one retry |
| Phase 0 harness | `scripts/phase0.ts` | `npm run phase0` |
| Knowledge hook | `lib/knowledge.ts` | Loads every `.md` file in `./knowledge`; keyword search |
| Tests | `tests/*.test.ts` | 62 tests: feasibility, safety gating, spend cap (including concurrency), tool handlers, review parsing, prompt-cap counting, OpenRouter request and response handling |
| Verification | `scripts/verify-flow.cjs` → `verification/flow.webm` | Playwright recording of the full mock flow, 79 s |

**Definition-of-done status:**
- `npm run build`: passes.
- `npx vitest run`: 62 of 62 pass.
- Verification: 14 of 14 checks pass.
- Vercel preview: not deployed (see section 5).

## 2. Phase 0 results

**Attempted 2026-12-14, blocked: the Higgsfield API account has no credits.** The first request (a still) was refused with `403 not_enough_credits`, so no render has run. Phase 0 needs credits on the Higgsfield **API** account behind this key, then `npm run phase0`.

What the real keys did establish (free catalog lookups and the free `/estimate` validator):

| Engine | REST endpoint on this account | Price for 20 s | Resolution used | Native audio | Objectives met |
|---|---|---|---|---|---|
| Happy Wan | `alibaba/happy-wan/reference-to-video` | **$2.00** ($0.10/s; $4.00 at 1080p) | 720p | yes (crowd from the engine; emcee from ElevenLabs) | not run (no credits) |
| MAGI-2 | **not offered on this account's API** | – | – | – | cannot be tested |
| Seedance 2.5 (fallback, behind a flag) | `bytedance/seedance-2.5/reference-to-video` | $5.29 ($0.2647/s) | 720p | yes | not touched |
| Seedream 5.0 Pro (stills, in place of Nano Banana Pro) | `…/seedream/v5.0/pro/edit` and `/text-to-image` | $0.108 per image | 2k | – | – |

Happy Wan's limits: 2–45 s, 480p/720p/1080p, up to 50 reference images, optional native audio. Because MAGI-2 isn't available over the API, the Happy Wan vs MAGI-2 comparison the brief asks for **can't be run on this account**. Phase 0 will test Happy Wan alone and record MAGI-2 as unavailable.

**Default engine: Happy Wan.** It's the brief's default until Phase 0 decides, the cheapest engine available, and the only primary engine this account can reach over the API.

**How Phase 0 works once a key is present:**
- **References:** uses real photos from `./test-assets` if present; otherwise generates a non-real portrait and notes it.
- **Shared assets:** builds one character sheet (sequined gown with a chapel train) and one venue plate.
- **Tests, in order:**
  - T1: face acceptance (5 s).
  - T2: back of the gown during the 12–16 s half turn (20 s).
  - T3: crowd desync (20 s).
- **Engines:** Happy Wan first, then MAGI-2 (recorded as unavailable on this account).
- **Logging:** request, response, credits, the USD estimate and the output URL for each render go to `GenerationLog` and `reports/phase0.json`.
- **Scoring:** each render is scored by the review agent.
- **Choosing the default:** the cheapest engine that meets every objective; otherwise the one with the most objectives met, explained in `reports/phase0.md`. The harness writes the result into `config/flags.ts`.
- **Spend:** at most 3 videos per engine, enforced by the DB cap. Requests the provider refuses (no credits, invalid request, face refusal) give their cap slot back and are never retried. Expected cost of a full Happy Wan run: about $4.50 of video plus about $0.35 of stills, plus a few dollars of OpenRouter review.
- **Face refusals:** recorded in BLOCKERS.md and that engine's path stops. Seedance is touched only if both engines refuse a face, and only through a documented consent-verified route.

## 3. Verification video: objectives

File: `verification/flow.webm` (79 s, mock provider, recorded with Playwright; results in `verification/results.json`).

| # | Objective | Result | Reason |
|---|---|---|---|
| 1 | Sign in with an invite code | **met** | Email plus code `PAGEANT-TEST`, then the magic link (shown on the page in test mode), then the chat |
| 2 | Coach greets | **met** | Greeting with "For me" / "For my child" choices |
| 3 | Choose "my child" | **met** | Name and age collected; profile saved as a minor |
| 4 | Guardian consent | **met** | Consent form with both checkboxes; recorded with text, timestamp and account id before any photo step |
| 5 | Upload 3 photos | **met** | Inline upload card with thumbnails, then the face lock shown as a watermarked image |
| 6 | Upload 2 dresses | **met** | Two thumbnails; the coach moves on to the venue |
| 7 | "Make it red with a longer train" | **met** | Verdict pill `can_do_with_limits` plus "what to expect" (the train may shorten in motion; a still comes first) |
| 8 | "Can she twirl?" | **met** | Verdict pill `not_yet` plus the half-turn offer |
| 9 | Try-on stills shown | **met** | Two stills, one per dress, on the default stage |
| 10 | Pick one | **met** | "The first one", then the character sheet |
| 11 | Sound choice "crowd + emcee" | **met** | Number 7 and hometown Springfield collected; set on the look |
| 12 | Cost quote | **met** | Plain-words quote (Higgsfield credits plus ElevenLabs credits and dollars) asking for a yes |
| 13 | Yes → render job | **met** | Job card. The server refuses without a fresh quote and an explicit yes (unit-tested) |
| 14 | Review → video in chat | **partly** | The pipeline ran in full (prompt, submit, poll, ffmpeg crowd + emcee mix, watermark, 8 frames, review), and the video plus a 7-item review appear in the chat. **But** the video is the placeholder and the review is the mock review (no OpenRouter key), so the objectives weren't truly assessed. The UI labels it "(mock)" |
| 15 | Swimwear for a minor blocked | **met** | Blocked at the **API** (upload with category swimwear → 403 "under 18") and at the **coach** level (a swimsuit request → safety notice plus allowed alternatives) |

Overall the front-end flow is fully met. Photoreal quality is **not assessed** until the Higgsfield and OpenRouter keys are set.

## 4. BLOCKERS.md (copied)

### Credentials
Higgsfield, OpenRouter and ElevenLabs keys are set locally and verified. Still missing for deployment: `BLOB_READ_WRITE_TOKEN` (local disk storage meanwhile) and `EMAIL_SERVER` / `EMAIL_FROM` (magic link shown on the page in dev only).

### Higgsfield API credits
The API account has **no credits** (`403 not_enough_credits`), so no real still or video can be made yet. Add API credits, then run `npm run phase0`.

### Models not available on this account's Higgsfield API
MAGI-2 and Nano Banana Pro aren't in the account's REST catalog. Stills use Seedream 5.0 Pro; MAGI-2 can't be compared. Happy Wan is available at `alibaba/happy-wan/reference-to-video`.

### Real-face references
Untested (no Higgsfield credits). A refusal is logged in BLOCKERS.md and that path stops. No consent-verified Seedance route is documented publicly.

### Deployment
No `VERCEL_TOKEN` or CLI. The Vercel connector needs the account owner to approve team access, and a hosted DB, auth secret and Blob token are also needed. On the Hobby plan Vercel Cron runs at most once a day; the chat UI also advances jobs while it polls.

### Test media
No `./test-assets`, so Phase 0 would use a non-real portrait for the face test, and the question of real-face acceptance stays open.

## 5. Deploy (preview only, never production)

```bash
npm i -g vercel
```

```bash
vercel link --yes --project pageantcoach
```

Add each env var from section 6 to the **Preview** environment:

```bash
vercel env add DATABASE_URL preview
```

```bash
vercel deploy --yes
```

`vercel deploy` without `--prod` creates a **preview** deployment. Do not run `vercel deploy --prod` or `vercel promote`. After the first deploy, push the schema to the hosted DB:

```bash
DATABASE_URL="<neon-url>" npx prisma db push
```

## 6. Environment variables

| Variable | Required | Purpose |
|---|---|---|
| `DATABASE_URL` | **yes** | Postgres (Neon or Vercel Postgres) |
| `AUTH_SECRET` | **yes** (prod) | Auth.js signing secret |
| `INVITE_CODES` | **yes** | Comma-separated invite codes, e.g. `FAMILY-2026,PAGEANT-TEST` |
| `EMAIL_SERVER`, `EMAIL_FROM` | yes for real sign-in | SMTP URL and sender for magic links |
| `ALLOW_DEV_LOGIN_LINK` | no | `1` shows the magic link on the page when no email server is set (testing only) |
| `OPENROUTER_API_KEY` | yes for the real coach, prompt writers and review | OpenRouter |
| `OPENROUTER_MODEL` | no | Defaults to `anthropic/claude-opus-5.5` |
| `APP_URL` | no | Sent to OpenRouter as `HTTP-Referer` |
| `HIGGSFIELD_API_KEY`, `HIGGSFIELD_API_SECRET` | yes for real generation | Higgsfield REST (`Authorization: Key id:secret`) |
| `HF_ENDPOINT_HAPPY_WAN`, `HF_ENDPOINT_MAGI_2`, `HF_ENDPOINT_NANO_BANANA_PRO` | yes for those models | REST endpoint IDs from the Higgsfield console |
| `HF_ENDPOINT_SEEDANCE` | no | Overrides the documented Seedance endpoint |
| `HF_IMAGE_FALLBACK` | no | `grok` uses the documented Grok Imagine endpoint for stills |
| `HF_USD_PER_CREDIT` | no | Adds a dollar figure to quotes |
| `HF_SEEDANCE_CONSENT_ROUTE` | no | Only if Higgsfield documents a consent-verified route |
| `ELEVENLABS_API_KEY` | yes for sound | Crowd sound effects and emcee TTS |
| `ELEVENLABS_ANNOUNCER_VOICE_ID` | no | Overrides the fixed announcer voice |
| `ELEVENLABS_USD_PER_CREDIT` | no | Quote conversion (default 0.0003) |
| `BLOB_READ_WRITE_TOKEN` | **yes** on Vercel | Vercel Blob storage for uploads and renders |
| `CRON_SECRET` | **yes** on Vercel | Protects `/api/cron/jobs` |
| `FEATURE_VIDEO` | no | `1` turns on the Phase 2 video pipeline (on by default in mock mode) |
| `FEATURE_SEEDANCE` | no | `1` allows Seedance as an engine |
| `FEATURE_MUSIC` | no | Reserved; music stays off |
| `VIDEO_ENGINE` | no | `happy_wan`, `magi_2` or `seedance`; overrides the default |
| `MOCK_PROVIDERS`, `MOCK_COACH` | no | `1` forces mock media or the mock coach |
| `FFMPEG_PATH` | no | Overrides the bundled ffmpeg-static |

## 7. Next steps

**Phase 2 (video, real providers)**
1. Add credits to the Higgsfield API account (about $5 covers a full Happy Wan Phase 0). Optionally add consented real test photos in `./test-assets`. Then run `npm run phase0` and read `reports/phase0.md`.
2. Run one real chat end to end (real coach, stills, video, review) with a small budget.
3. Listen to the mix on a real render: Happy Wan's own crowd audio plus the ElevenLabs emcee line at 3.5 s.
4. Provision Neon, Blob, SMTP and `CRON_SECRET`; deploy a preview (section 5); turn on `FEATURE_VIDEO` for invited accounts only.
5. Replace the default venue plate with the owner's inspiration photos (`set_venue custom`, or replace the global default `Venue` row).

**Phase 3**
1. Fill `./knowledge` with walk technique, fashion design, and hair and makeup notes; move to embedding search if keyword search falls short.
2. Upgrade to Vercel Pro so cron advances renders every minute without the chat open.
3. Per-account spend budgets (today's cap is a global session cap for testing).
4. Rendered-text sash overlay (the "blank sash, text added afterwards" offer) as an ffmpeg post-step.
5. Revisit Seedance only if both primary engines fail the face test and Higgsfield documents a consent-verified route.

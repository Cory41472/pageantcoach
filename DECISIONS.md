# DECISIONS.md: judgement calls

Every choice I made where the brief was silent or ambiguous, with the reason.

## Stack and versions
1. **Next.js 16 (App Router, Turbopack), React 19, Tailwind v4, TypeScript 5.9.** These were the current stable versions. I pinned TypeScript to 5.9 because npm pulled TypeScript 7, which Next's type check doesn't support yet.
2. **Prisma 7.10 with the `@prisma/adapter-pg` driver adapter.** The client is generated to `generated/prisma` (gitignored; `postinstall` regenerates it), and the datasource URL lives in `prisma.config.ts`, which Prisma 7 requires. I pinned 7.10 because npm defaulted to an 8.0 release candidate.
3. **Auth.js v5 (next-auth beta) with the Prisma adapter and JWT sessions.** JWT sessions keep the edge-free middleware simple. Magic links are sent with nodemailer when `EMAIL_SERVER` is set.
4. **Dev sign-in link.** With no `EMAIL_SERVER`, the magic link is saved to the DB and shown on the login page as a button. This only happens outside production, or with `ALLOW_DEV_LOGIN_LINK=1`, which the Playwright run needs. Without it the flow can't be tested end to end with no mail server. In production with no email server, sign-in is simply unavailable.
5. **Invite gate.** A new email must present a code from `INVITE_CODES`. A valid code creates a 30-minute `InviteGrant`, and the `signIn` callback refuses new users without one. Existing users don't need a code again.
6. **Local Postgres 16 for development and tests.** Neon or Vercel Postgres in deployment, through `DATABASE_URL`.
7. **Storage.** Vercel Blob (with `addRandomSuffix`) when `BLOB_READ_WRITE_TOKEN` is set, otherwise local disk under `.data/`. All media is served through `/api/media/[id]`, which checks ownership. Blob URLs are never shown to the client, so nothing is share-by-default even though Blob objects are technically public-by-URL.

## Higgsfield models
8. **Model IDs come from Higgsfield's own model catalog** (`models_explore`): `happy_wan`, `magi_2`, `nano_banana_pro`, `seedance_2_5`, all in `config/models.ts`.
9. **REST endpoints left unset where the public catalog doesn't list them.** Happy Wan, MAGI-2 and Nano Banana Pro aren't in the public REST catalog at docs.higgsfield.ai, so their `restEndpoint` is `null` and is read from env vars (`HF_ENDPOINT_HAPPY_WAN`, `HF_ENDPOINT_MAGI_2`, `HF_ENDPOINT_NANO_BANANA_PRO`). This follows "never guess an ID". A missing endpoint raises `EndpointUnverifiedError`, which is logged and never retried. Seedance 2.5 has a documented endpoint (`bytedance/seedance-2.5/reference-to-video`).
10. **Image fallback.** If the Nano Banana Pro endpoint is unknown, `HF_IMAGE_FALLBACK=grok` switches stills to the documented `xai/grok-imagine-image-2.0` endpoint. It's off by default.
11. **Resolution 720p for Happy Wan and Seedance; MAGI-2 runs at its only resolution, 1080p.** Credit estimates from Higgsfield's estimator for 20 s: Happy Wan 40 (720p) or 80 (1080p); MAGI-2 50 (1080p); Seedance 140 (720p) or 320 (1080p). Using 720p keeps Happy Wan the cheapest, as the brief describes. **Note: at 1080p MAGI-2 (50) is cheaper than Happy Wan (80).** Phase 0's "cheapest engine" rule uses the configured `credits20s`.
12. **Default engine: Happy Wan**, as the brief says to use until Phase 0 runs. Phase 0 rewrites `DEFAULT_VIDEO_ENGINE` in `config/flags.ts` once it has real results. `VIDEO_ENGINE` overrides it at runtime. Seedance is used only with `FEATURE_SEEDANCE=1`.
13. **Request body shape** (`prompt`, `image_urls`, `duration`, `resolution`, `aspect_ratio`, `generate_audio`) follows the documented Seedance reference-to-video schema. I used the same shape for the other engines because their REST schemas aren't public; this must be checked when their endpoints are known.
14. **Face-rejection detection.** A 400 or 422 response mentioning face, identity or likeness, or a final status of `nsfw`, is treated as `FaceRejectedError`: recorded, never retried, and the path stops. No workaround is ever attempted.

## Spend and jobs
15. **Spend cap stored in the DB.** `SpendCounter` rows `video` (6), `video:<engine>` (3) and `image` (20) are incremented atomically with a conditional `UPDATE … WHERE count < cap`. The slot is reserved **before** the paid call. Mock mode doesn't count. The cap is global, not per user, as the brief says ("for the whole session").
16. **At most one retry per paid generation.** Images get 2 attempts. Video renders get 2 attempts in total: the first, plus one automatic retry after a failed review.
17. **Jobs.** A `Job` table with `step`, `nextRunAt` and `deadlineAt`. Vercel Cron calls `/api/cron/jobs` every minute (protected by `CRON_SECRET`), and the chat UI also advances the job while it polls, so local dev works without cron. Video is polled every 15 s with a 15-minute ceiling. A claimed lock goes stale after 5 minutes.
18. **Stills run inline in the request.** Images take a few seconds; `maxDuration` is 300 s. Each still is still recorded as a Job row for logging. Only video renders go through the queue.

## Coach
19. **LLM through OpenRouter** (the owner's choice, replacing the Anthropic SDK named in the original brief). `lib/llm.ts` calls OpenRouter's OpenAI-compatible Chat Completions API, because OpenRouter documents no Anthropic-compatible endpoint. Model `anthropic/claude-opus-5.5` by default, changeable with `OPENROUTER_MODEL`. The coach uses tool calling with `reasoning.effort: medium` and at most 8 tool rounds per turn. Assistant messages, including `reasoning_details`, are stored and passed back unchanged, as OpenRouter recommends for tool calling. The review agent uses `response_format` json_schema with `provider.require_parameters: true`, so only endpoints that support structured output are used. Two Anthropic-only extras were dropped: the server-side refusal fallback and prompt caching. A `content_filter` finish is treated as a refusal. Images are sent as base64 data URLs; OpenRouter documents base64 images but not the exact data-URL prefix for chat, so check this on the first real review.
20. **App-state block.** Every turn appends a short "[App state]" block to the user's message: profile, consent, counts and current step. The coach always knows where the flow stands, even after app-posted messages such as "video ready".
21. **Mock coach.** No `OPENROUTER_API_KEY` is available here, so `lib/mockCoach.ts` is a scripted, deterministic coach that calls **the same tools** as the real one. Every gate (consent, wardrobe, quote then explicit yes, spend cap) is therefore exercised by the verification run. The real coach turns on automatically when the key is set.
22. **Explicit yes is enforced in code.** `start_render` refuses unless a quote under an hour old exists for that look **and** the user's latest message matches an affirmative pattern with no negation ("yes but wait" is refused).
23. **Change requests made before any look exists** are stored as pending details and applied to every new look.
24. **Unknown change requests** default to `can_do_with_limits` with "I'll try it in a still first". This is the conservative choice: never over-promise.
25. **Feasibility output** is capped at two sentences in code. When several limits match, the first rule's explanation is followed by one sentence listing the others.

## Safety
26. **Wardrobe gate in one function** (`checkWardrobe`), called by the upload API, the dress tools and `assess_change_request`. It checks both the category and keywords (bikini, swimsuit, sports bra and so on). Minors are limited to evening gown, fun fashion, interview and talent costume.
27. **Consent record.** `GuardianConsent` stores the exact checkbox text, a timestamp and the account id. `assertCanProcessPhotos` checks it, together with ownership and the subject confirmation, before any photo is uploaded, processed or sent to a model.
28. **"AI preview" watermark.** A PNG overlay burned into every generated still and video with ffmpeg (16% of frame width, bottom-right). The bundled `ffmpeg-static` binary has no `drawtext`, so the label is a pre-rendered PNG (`assets/watermark.png`) generated with system ffmpeg.

## Sound
29. **Announcer voice: "Ben – Voice Actor, Announcer, Narrator"** (`5iBcBM564PNASldhiO5u`), picked from the account's ElevenLabs voice list. It can be overridden with `ELEVENLABS_ANNOUNCER_VOICE_ID`.
30. **Crowd bed.** ElevenLabs sound generation, 20 s. Native engine audio is used instead when the engine produces it (Seedance). Emcee line at 3.5 s, crowd at 0.45 volume, emcee at 1.4 volume. Music stays off (`FEATURE_MUSIC` exists only as a flag; no music is generated).
31. **ElevenLabs cost estimate.** 40 credits per second of sound effects plus 1 credit per character of speech, at $0.0003 per credit by default (`ELEVENLABS_USD_PER_CREDIT`). Higgsfield is quoted in credits; a dollar figure is added only if `HF_USD_PER_CREDIT` is set, because the price per credit depends on the plan.

## Verification and tooling
32. **Playwright.** I used the pre-installed global Playwright 1.63 with its matching Chromium rather than a project dependency, because the version npm installed needed a browser build that isn't present. The script is `scripts/verify-flow.cjs`.
33. **Mock media.** Placeholder images and a 20-second mock runway video (a gold figure walking under a follow spot) are generated by `scripts/make-mock-assets.sh` into `public/mock/`. Test photo fixtures are abstract gradients, not real people.
34. **Knowledge base.** Simple keyword search over markdown chunks split by heading (no embeddings), since `./knowledge` is still empty. Swapping in embeddings later only changes `lib/knowledge.ts`.
35. **Vercel preview not deployed from this session.** There's no `VERCEL_TOKEN` or CLI. The Vercel connector needs the user to approve team access, which would break "never stop to ask", and a preview also needs a hosted Postgres, an auth secret and a Blob token. The exact deploy steps are in REPORT.md.

## Real keys (added 2026-12-14)
36. **Endpoints from the account's own catalog.** With the key, `GET https://api.higgsfield.ai/models` lists the 118 models this account can call. Request fields were confirmed with the free `POST /estimate/{endpoint}` validator, so nothing is guessed. This supersedes #9, #10 and #13 for Happy Wan.
37. **Happy Wan uses `alibaba/happy-wan/reference-to-video`**, sending the character sheet and venue plate as reference images, rather than `image-to-video`, which would treat the first image as the opening frame. 720p, $0.10 per second.
38. **Seedream 5.0 Pro for stills** (`bytedance/seedream/v5.0/pro/edit` with references, `/text-to-image` without), because Nano Banana Pro isn't in the account's API catalog. The scenecraft skill already lists Seedream 5.0 Pro as a target. 2k, about $0.11 per image.
39. **MAGI-2 stays empty** because it isn't in the account's API catalog. Phase 0 records it as unavailable instead of falling back to another engine on its own.
40. **Quotes show dollars** when the engine's per-second price is known (Happy Wan: about $2.00 for 20 s), instead of credits only.
41. **Refused requests don't use the spend cap.** If Higgsfield refuses a request before generating anything (no credits, invalid request, face refusal, missing endpoint), the reserved slot is given back and the request is not retried. This fixes a bug where an out-of-credits refusal was retried and used two image slots.
42. **Keys live only in `.env.local` / `.env`** (both gitignored), as the owner chose.
43. **Stills stay on Seedream 5.0 Pro through the Higgsfield API; no Nano Banana Pro comparison.** The owner chose one provider (Higgsfield API for stills and video) and skipped the side-by-side test. Nano Banana Pro through Google's Gemini API stays an option if face likeness turns out weak.
44. **Cron runs once a day on Vercel Hobby.** The C-TechAI team is on the Hobby plan, which refuses crons that run more than once a day. Jobs still move every 1.5–15 s while the chat is open, because the job-status check the chat makes also advances the job. The daily cron only picks up jobs left behind when nobody had the chat open. On a Pro plan, set the schedule back to `* * * * *`.
45. **Vercel builds create the tables.** The Neon connection string is hidden from the session, so the Vercel build runs `npm run vercel-build` (`prisma generate && prisma db push && next build`) over the unpooled Neon URL. `db push` stops on any change that would lose data (no `--accept-data-loss`), so a bad schema change fails the build instead of dropping data.

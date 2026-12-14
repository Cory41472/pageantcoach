You are building "PageantCoach", an AI-native web app, in this folder. It already contains ./skills (five skill files) and ./knowledge (empty except a README). Work autonomously from start to finish. Never stop to ask me anything. When something is unclear, choose the most reasonable option, write the choice in DECISIONS.md, and keep going.

## What the app is
Pageant contestants (kids, teens, adults) and their parents see themselves wearing a dress before they buy it. The whole app is ONE chat screen. An assistant named PageantCoach (Claude) leads the conversation. It tells the user what it needs next, collects uploads inside the chat, answers questions, and takes custom change requests. For every change request it says plainly whether it can be done and what to realistically expect. The end product is a 20-second photoreal video of the person, in the chosen gown, hair and makeup, walking a state-level pageant runway in front of a crowd.

## Scope of this session
Build Phase 0 (model test harness) and Phase 1 (the working chat app with try-on stills), plus the Phase 2 video pipeline behind a feature flag. Ship it to a Vercel preview deployment. Do NOT promote anything to production.

## Stack (fixed, don't revisit)
- Next.js (App Router) + TypeScript + Tailwind, deployed on Vercel
- Anthropic SDK, model "claude-opus-5-5", for PageantCoach (tool use) and for the review agent (vision)
- Postgres with Prisma (Neon or Vercel Postgres through DATABASE_URL); Vercel Blob for uploads and renders
- Auth: invite-only email magic link (Auth.js). An INVITE_CODES env var lists the allowed codes. This app is private at first.
- Long jobs: a DB-backed jobs table plus a Vercel Cron route that advances jobs. No external queue service.
- Generation provider: Higgsfield API (HIGGSFIELD_API_KEY). Video: three interchangeable engines behind one VideoEngine interface, chosen in config: Happy Wan (cheapest: about 2.5x cheaper than Seedance), MAGI-2 reference-to-video, and Seedance (last-resort fallback, behind a flag). Phase 0 decides the default (see below). Until then, default to Happy Wan. Images: Nano Banana Pro or whatever image model Higgsfield offers for character stills. Look up the exact model IDs and request shapes in Higgsfield's current API docs. Never guess an ID. Put every ID in config/models.ts.

## The skills (the creative brains, already in ./skills)
The app's prompt-writing follows these skills. Load them from ./skills/<name>/SKILL.md at runtime and pass the relevant one into the system prompt of the step that uses it. Do not edit the skill files.
- castkit-v1: face lock (station 0), hair/makeup additions (station 1), outfit build stills (station 2), character sheet (station 4)
- scenecraft-v1: venue plates and coverage angles
- happydirector-v1: the Happy Wan runway prompt (follow its prompt cap, including the extra characters per @image tag, and its render-review rules)
- magicut-v1: the MAGI-2 runway prompt
- shotcaller-v2: the Seedance fallback prompt
Each engine has its own prompt writer, all built from the same shot plan below, so switching engines never changes what the user asked for.
The skills are written for a human chatting with Claude (they ask questions and do pre-prompt checks). In the app, the coach collects those answers in conversation and the generation step calls Claude with the skill plus the collected answers, telling it to skip its questions and output only the final prompt.

## PageantCoach behaviour (system prompt you must write, stored in prompts/coach.md)
- Warm, encouraging, concise, like an experienced pageant coach. One question or request at a time.
- Leads the flow: who it's for (self or child), guardian consent if under 18, 3–5 photos (with a short photo guide: straight on, even light, no filters, no hats or sunglasses), hair and makeup inspiration (optional), dresses, venue (default or the user's own photos/video), then try-on stills, then pick one look, then the video.
- Answers free-form questions at any point, then steers back to the next step.
- Change requests ALWAYS go through the assess_change_request tool before anything is generated. It returns one of:
  - can_do (color, neckline, sleeves, hair up/down/style, makeup look, jewelry, venue swap, lighting mood)
  - can_do_with_limits (heavy beading/rhinestones, very long trains, sheer fabric, capes, big hair volume: may blur or simplify in motion → always show a still first)
  - not_yet (full spins or twirls → offer a half turn; readable sash or banner text → offer a blank sash with text added afterwards; specific real audience members; more than one contestant on stage)
  plus a one- or two-sentence "what to expect" that the coach reads to the user. Keep these rules in config/feasibility.ts so I can edit them.
- Before any paid video render it states the cost in plain words and asks for a yes.
- Never promises results. When a render fails review twice, it says so honestly and offers the closest alternative.
- Knowledge base hook: load every markdown file in ./knowledge (walk technique, fashion design, hair and makeup will be added later) and give the coach a search_knowledge tool (simple keyword or embedding search).

## Coach tools (server-side, typed, each one logged)
request_upload(kind: photo|dress|hair|makeup|venue_image|venue_video), save_profile, record_guardian_consent, build_face_lock, add_look_detail, tryon_still(dress_id, look_id), build_character_sheet(look_id), set_venue(default|custom), set_sound(none|crowd|crowd_emcee, contestant_number?, hometown?), assess_change_request, quote_render, start_render(look_id, venue_id), get_job_status, search_knowledge.
Uploads appear in the chat as inline cards (thumbnails), and stills and videos appear as chat messages.

## Safety rules (hard-coded, not optional)
- An adult account holder owns every profile. Under-18 profiles need recorded guardian consent (checkbox text + timestamp + account id) before any photo is processed.
- The account holder confirms the photos are of themselves or their own child. No making images of other people.
- Under-18 wardrobe categories: evening gown, fun fashion, interview, talent costume only. Swimwear and fitness wear are blocked for minors at both the coach level and the API level.
- Everything is private to the account. No public gallery, no share-by-default. Generated media gets a small "AI preview" watermark.
- Never try to get around a provider's face or content filter. If any video engine (Happy Wan, MAGI-2 or Seedance) rejects a real-face reference, record it, use the consent-verified route if the provider documents one, and otherwise log it in BLOCKERS.md and stop that path.

## Phase 0: model test harness (scripts/phase0.ts)
Runs only if HIGGSFIELD_API_KEY is set; otherwise write "skipped: no key" in REPORT.md and move on. Run the same three tests on Happy Wan first, then on MAGI-2, using the same references and shot plan, logging request, response, cost and output URL for each:
1. Does the engine accept a real human face reference? Use test photos from ./test-assets if present. Otherwise use a generated (non-real) portrait and note it.
2. A sequined gown with a train on the character sheet, seen from the back during a runway turn.
3. Crowd realism in a 20s runway shot (the crowd does not move in unison).
Score every render with the review agent. Set the default engine in config to the CHEAPEST engine whose renders meet every objective. If neither meets every objective, pick the one with the most objectives met and explain the gaps in REPORT.md. Only touch Seedance if both fail the face test, and then only through its consent-verified route.
HARD SPEND CAP: no more than 6 video generations (3 per engine) and 20 image generations for the whole session, enforced in code by a counter stored in the DB. Never retry a paid generation more than once.

## The 20-second runway video (shot plan in prompts/runway.md, written out per engine by its skill)
0–4s wide from the back of the house, contestant enters at the top of the stage; 4–9s low tracking full body walking toward camera; 9–12s face close-up, smile; 12–16s pose and half turn at the end of the runway showing the back of the gown and the train (key shot); 16–20s judges'-table view, walks off to applause. SOUND IS A USER OPTION. Before the cost quote, PageantCoach asks once whether they want sound, with three choices: no sound (silent video), crowd only (applause and crowd), or crowd + emcee (adds a spoken line: "Contestant number N, from <hometown>"; the coach asks for the number and hometown). Store the choice on the look. The user can change it in chat later. Silent is the default if they skip the question.
How sound is made: if the chosen video engine generates sound itself, use that for the crowd. If it doesn't (for example Happy Wan), generate the crowd and applause bed with ElevenLabs sound effects. The emcee line always comes from ElevenLabs text-to-speech, with one fixed, warm, clear announcer voice picked from the account's voice list and saved in config/audio.ts. Mix the audio onto the video with ffmpeg (crowd under, emcee line clearly on top, around 3–5s in), and include the ElevenLabs cost in the quote. Music is royalty-free only, and off unless the user asks. If ELEVENLABS_API_KEY is missing, only offer "no sound" (plus engine sound, if the engine has it) and note it in BLOCKERS.md. Default venue: a state-pageant performing-arts stage with a T-runway, truss lighting, follow spot, judges' table and a packed theater. Build it from a scenecraft prompt and store it as the default venue plate. My own inspiration photos will replace it later, so keep it swappable.

## Review agent (lib/review.ts)
After each render, extract 8 frames with ffmpeg, then have Claude (vision) check against these objectives: face matches the character sheet; gown matches front and back; hair and makeup match the look; no extra or missing limbs; the crowd is not moving in sync; runway geometry is stable; the watermark is present. Each objective gets met / partly / not met plus a one-line reason. Anything not fully met → one automatic retry with the prompt adjusted. A second failure → the coach tells the user honestly. Store the review JSON with the render.

## Anti-stall safeguards (follow exactly)
- Never wait for input, never run interactive commands, always use non-interactive flags (--yes, CI=1).
- Timebox: any single subtask gets at most 3 attempts. After 3 failures, write the problem, what you tried, and the suspected cause to BLOCKERS.md, stub the piece behind a clear interface, and move on to the next task.
- Every external call has a timeout (60s HTTP; video jobs are polled every 15s with a 15-minute ceiling, then marked failed). No infinite loops, no unbounded polling.
- If a required env var is missing, use a mock provider (returns placeholder images and video from /public/mock) so the whole flow still runs end to end, and note it in BLOCKERS.md.
- Don't refactor working code for style. Don't add features outside this prompt.
- Commit after each working milestone with a clear message.
- Tests: write tests only for what you build (feasibility rules, safety gating, spend cap, tool handlers, review parsing) and run only those. No giant suite.
- If you've been working for more than ~4 hours of wall time or are getting nowhere, stop, finish REPORT.md and end the session cleanly.

## Definition of done
1. `npm run build` passes and the related tests pass.
2. A Vercel preview deployment is live (if VERCEL_TOKEN is available; otherwise document the exact deploy command in REPORT.md).
3. A Playwright script records a front-end verification video (verification/flow.webm) of the full chat flow using the mock provider: sign in with an invite code → coach greets → choose "my child" → guardian consent → upload 3 photos → upload 2 dresses → ask a change ("make it red with a longer train" → can_do_with_limits answer) → ask "can she twirl?" (→ not_yet with the half-turn offer) → try-on stills shown → pick one → sound choice ("crowd + emcee") → cost quote → yes → render job → review → video shown in the chat. Also try to pick swimwear for a minor and show that it's blocked.
4. REPORT.md lists: what was built, Phase 0 results with actual costs and a Happy Wan vs MAGI-2 comparison (cost per 20s video, objectives met) with the engine chosen as default and why, each objective in the verification video marked met / partly / not met with the reason, the contents of BLOCKERS.md, every env var needed, and the next steps for Phase 2–3.
5. DECISIONS.md lists every judgement call you made.

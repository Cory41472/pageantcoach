import type { ToolDef } from "../llm";
import { prisma } from "../db";
import { assessChangeRequest } from "../feasibility";
import { assertCanProcessPhotos, checkWardrobe, isMinorAge, SafetyError } from "../safety";
import { GUARDIAN_CONSENT_TEXT, SUBJECT_CONFIRM_TEXT_CHILD, SUBJECT_CONFIRM_TEXT_SELF, BLOCKED_FOR_MINORS_KEYWORDS } from "../../config/safety";
import { runImageStation } from "../stills";
import { assetRef } from "../assets";
import { lookFacts } from "../looks";
import { enqueueRender, advanceJob } from "../jobs";
import { loadKnowledge, searchChunks } from "../knowledge";
import { flags, videoEngine, isMockMode } from "../../config/flags";
import { VIDEO_MODELS } from "../../config/models";
import { ELEVEN_COST, EMCEE_LINE, type SoundChoice } from "../../config/audio";
import { audioProvider } from "../providers";

export type UiBlock = Record<string, unknown> & { type: string };

export interface ConvState {
  profileId?: string;
  venueId?: string;
  selectedLookId?: string;
  pendingUpload?: string;
  quote?: { lookId: string; engine: string; credits: number; audioCredits: number; text: string; quotedAt: string };
}

export interface ToolCtx {
  userId: string;
  conversationId: string;
  state: ConvState;
  /** The latest user message text (used to enforce the explicit "yes" before paid renders). */
  lastUserText: string;
  blocks: UiBlock[];
}

type Handler = (input: Record<string, unknown>, ctx: ToolCtx) => Promise<Record<string, unknown>>;

const s = (props: Record<string, unknown>, required: string[] = []) => ({ type: "object" as const, properties: props, required, additionalProperties: false });

export const TOOL_DEFS: ToolDef[] = [
  { name: "request_upload", description: "Show an upload card in the chat for the given kind of media. Use for photos (3–5, with the photo guide), dresses, hair/makeup inspiration (optional), or custom venue images/video.", input_schema: s({ kind: { type: "string", enum: ["photo", "dress", "hair", "makeup", "venue_image", "venue_video"] }, note: { type: "string", description: "Short instruction shown on the card." } }, ["kind"]) },
  { name: "save_profile", description: "Create or update the contestant profile: who it's for, first name, age. Under 18 requires guardian consent next.", input_schema: s({ relation: { type: "string", enum: ["self", "child"] }, first_name: { type: "string" }, age: { type: "integer", minimum: 1, maximum: 120 } }, ["relation"]) },
  { name: "record_guardian_consent", description: "Show the consent / photo-confirmation form (show_form=true). The app records consent (exact text, timestamp, account id) only when the account holder ticks the box. Call with show_form=false to check whether it has been recorded.", input_schema: s({ show_form: { type: "boolean" } }, ["show_form"]) },
  { name: "build_face_lock", description: "Build the contestant's face lock (canonical chest-up plate) from their uploaded photos. Needs 3+ photos and recorded consent/confirmation.", input_schema: s({}) },
  { name: "add_look_detail", description: "Record a hair, makeup, jewelry or approved change detail on a look (or on all looks if look_id is omitted). Change requests must be assessed with assess_change_request first and pass its verdict here.", input_schema: s({ look_id: { type: "string" }, category: { type: "string", enum: ["hair", "makeup", "jewelry", "change", "other"] }, detail: { type: "string" }, assessed_verdict: { type: "string", enum: ["can_do", "can_do_with_limits", "not_yet"] } }, ["category", "detail"]) },
  { name: "tryon_still", description: "Generate a try-on still of the contestant wearing a dress. Creates a look for the dress if look_id is omitted.", input_schema: s({ dress_id: { type: "string" }, look_id: { type: "string" }, category: { type: "string", enum: ["evening_gown", "fun_fashion", "interview", "talent_costume", "swimwear", "fitness_wear"], description: "Wardrobe category if the user named one." } }, ["dress_id"]) },
  { name: "build_character_sheet", description: "The user picked this look: build its 3-panel character sheet (front, rear with train, face) for the video.", input_schema: s({ look_id: { type: "string" } }, ["look_id"]) },
  { name: "set_venue", description: "Use the default state-pageant stage, or the user's own uploaded venue photos/video.", input_schema: s({ kind: { type: "string", enum: ["default", "custom"] } }, ["kind"]) },
  { name: "set_sound", description: "Store the sound choice on the look: none (silent), crowd (applause), crowd_emcee (adds 'Contestant number N, from <hometown>'). Returns the options actually available.", input_schema: s({ choice: { type: "string", enum: ["none", "crowd", "crowd_emcee"] }, look_id: { type: "string" }, contestant_number: { type: "integer", minimum: 1, maximum: 999 }, hometown: { type: "string" } }, ["choice"]) },
  { name: "assess_change_request", description: "ALWAYS call before acting on any change request. Returns verdict can_do | can_do_with_limits | not_yet and a what_to_expect line to read to the user.", input_schema: s({ request: { type: "string" } }, ["request"]) },
  { name: "quote_render", description: "Work out the cost of the 20-second runway video for a look and return it in plain words. Must be read to the user and confirmed with an explicit yes before start_render.", input_schema: s({ look_id: { type: "string" } }, ["look_id"]) },
  { name: "start_render", description: "Start the paid runway video render. Only after quote_render AND the user said yes in their latest message.", input_schema: s({ look_id: { type: "string" }, venue_id: { type: "string" } }, ["look_id"]) },
  { name: "get_job_status", description: "Check a render job's progress.", input_schema: s({ job_id: { type: "string" } }, ["job_id"]) },
  { name: "search_knowledge", description: "Search the PageantCoach knowledge base (walk technique, fashion design, hair and makeup).", input_schema: s({ query: { type: "string" } }, ["query"]) },
];

async function profileOf(ctx: ToolCtx) {
  if (!ctx.state.profileId) throw new ToolError("No profile yet. Ask who the video is for and call save_profile first.");
  const p = await prisma.profile.findUnique({ where: { id: ctx.state.profileId } });
  if (!p || p.userId !== ctx.userId) throw new ToolError("Profile not found.");
  return p;
}

async function ownedLook(ctx: ToolCtx, lookId: string) {
  const look = await prisma.look.findUnique({ where: { id: lookId }, include: { profile: true } });
  if (!look || look.profile.userId !== ctx.userId) throw new ToolError(`Look ${lookId} not found.`);
  return look;
}

export class ToolError extends Error {}

export function soundOptions(engineNative: boolean): SoundChoice[] {
  const audio = audioProvider();
  const opts: SoundChoice[] = ["none"];
  if (engineNative || audio) opts.push("crowd");
  if (audio) opts.push("crowd_emcee");
  return opts;
}

const AFFIRMATIVE = /\b(yes|yeah|yep|yup|sure|ok|okay|go ahead|do it|please do|let'?s do it|sounds good|confirm(ed)?|absolutely|go for it)\b/i;
const NEGATIVE = /\b(no|not yet|wait|hold on|don'?t|stop|cancel)\b/i;

export function isExplicitYes(text: string) {
  return AFFIRMATIVE.test(text) && !NEGATIVE.test(text.replace(/\bno problem\b/gi, ""));
}

const handlers: Record<string, Handler> = {
  async request_upload(input, ctx) {
    const kind = String(input.kind);
    if (kind === "photo") {
      const p = await profileOf(ctx);
      await assertCanProcessPhotos(p.id, ctx.userId);
    }
    ctx.state.pendingUpload = kind;
    const guide = kind === "photo" ? "3–5 photos · straight on · even light · no filters · no hats or sunglasses" : undefined;
    ctx.blocks.push({ type: "upload_request", kind, note: input.note ?? null, guide, min: kind === "photo" ? 3 : 1, max: kind === "photo" ? 5 : kind === "dress" ? 6 : 4 });
    return { shown: true, kind };
  },

  async save_profile(input, ctx) {
    const relation = String(input.relation);
    const age = typeof input.age === "number" ? input.age : null;
    if (relation === "self" && isMinorAge(age)) {
      throw new SafetyError("adult_required", "The account holder must be an adult. A parent or guardian needs to own the account and create the profile as 'my child'.");
    }
    const data = { relation, displayName: (input.first_name as string) ?? undefined, age: age ?? undefined, isMinor: relation === "child" ? age === null ? true : isMinorAge(age) : false };
    const profile = ctx.state.profileId
      ? await prisma.profile.update({ where: { id: ctx.state.profileId }, data })
      : await prisma.profile.create({ data: { ...data, userId: ctx.userId } });
    ctx.state.profileId = profile.id;
    await prisma.conversation.update({ where: { id: ctx.conversationId }, data: { profileId: profile.id } });
    return { profile_id: profile.id, is_minor: profile.isMinor, next: profile.isMinor ? "Show the guardian consent form (record_guardian_consent show_form=true) before any photos." : "Show the photo confirmation form (record_guardian_consent show_form=true), then ask for photos." };
  },

  async record_guardian_consent(input, ctx) {
    const p = await prisma.profile.findUniqueOrThrow({ where: { id: (await profileOf(ctx)).id }, include: { consents: true } });
    const recorded = p.isMinor ? p.consents.some((c) => c.userId === ctx.userId) && !!p.subjectConfirmedAt : !!p.subjectConfirmedAt;
    if (recorded) return { recorded: true };
    if (input.show_form) {
      ctx.blocks.push({ type: "consent_form", profileId: p.id, minor: p.isMinor, name: p.displayName, consentText: p.isMinor ? GUARDIAN_CONSENT_TEXT : null, confirmText: p.isMinor ? SUBJECT_CONFIRM_TEXT_CHILD : SUBJECT_CONFIRM_TEXT_SELF });
      return { recorded: false, form_shown: true, note: "Wait for the user to tick the box; the app will tell you when it's recorded." };
    }
    return { recorded: false };
  },

  async build_face_lock(_input, ctx) {
    const p = await profileOf(ctx);
    await assertCanProcessPhotos(p.id, ctx.userId);
    const photos = await prisma.asset.findMany({ where: { profileId: p.id, kind: "photo", userId: ctx.userId }, orderBy: { createdAt: "asc" }, take: 5 });
    if (photos.length < 3) throw new ToolError(`Only ${photos.length} photo(s) uploaded; 3–5 are needed.`);
    const refs = await Promise.all(photos.map((a, i) => assetRef(a.id, `photo ${i + 1}`)));
    const asset = await runImageStation({ userId: ctx.userId, profileId: p.id, station: "face_lock", refs, facts: { contestant: { firstName: p.displayName ?? "contestant", age: p.age, isMinor: p.isMinor }, details: [], venue: { kind: "default", description: "n/a" }, sound: "none" } });
    ctx.blocks.push({ type: "image", assetId: asset.id, kind: "face_lock", caption: "Face lock (private)" });
    return { face_lock_asset_id: asset.id };
  },

  async add_look_detail(input, ctx) {
    const p = await profileOf(ctx);
    const detail = String(input.detail);
    const category = String(input.category);
    checkWardrobe({ isMinor: p.isMinor, description: detail });
    if (category === "change") {
      if (!input.assessed_verdict) throw new ToolError("Call assess_change_request first and pass its verdict.");
      if (input.assessed_verdict === "not_yet") throw new ToolError("not_yet changes can't be recorded; offer the alternative instead.");
    }
    const looks = input.look_id ? [await ownedLook(ctx, String(input.look_id))] : await prisma.look.findMany({ where: { profileId: p.id } });
    const entry = { category, text: detail, at: new Date().toISOString() };
    if (looks.length === 0) {
      // No looks yet: keep as a profile-level pending detail, applied when looks are created.
      const pending = ((await prisma.conversation.findUniqueOrThrow({ where: { id: ctx.conversationId } })).state as Record<string, unknown>).pendingDetails as unknown[] ?? [];
      (ctx.state as Record<string, unknown>).pendingDetails = [...pending, entry];
      return { recorded: true, applies_to: "all upcoming looks" };
    }
    for (const l of looks) await prisma.look.update({ where: { id: l.id }, data: { details: [...((l.details as unknown[]) ?? []), entry] as object } });
    return { recorded: true, look_ids: looks.map((l) => l.id) };
  },

  async tryon_still(input, ctx) {
    const p = await profileOf(ctx);
    await assertCanProcessPhotos(p.id, ctx.userId);
    const dress = await prisma.dress.findUnique({ where: { id: String(input.dress_id) } });
    if (!dress || dress.profileId !== p.id) throw new ToolError(`Dress ${input.dress_id} not found.`);
    const category = (input.category as string) ?? dress.category;
    checkWardrobe({ isMinor: p.isMinor, category, description: dress.label });
    if (category !== dress.category) await prisma.dress.update({ where: { id: dress.id }, data: { category } });
    const faceLock = await prisma.asset.findFirst({ where: { profileId: p.id, kind: "face_lock" }, orderBy: { createdAt: "desc" } });
    if (!faceLock) throw new ToolError("No face lock yet; call build_face_lock first.");
    let look = input.look_id ? await ownedLook(ctx, String(input.look_id)) : await prisma.look.findFirst({ where: { profileId: p.id, dressId: dress.id } });
    if (!look) {
      const pending = ((ctx.state as Record<string, unknown>).pendingDetails as object[]) ?? [];
      look = await prisma.look.create({ data: { profileId: p.id, dressId: dress.id, faceLockAssetId: faceLock.id, details: pending as object } });
    }
    for (const d of look.details as { text: string }[]) checkWardrobe({ isMinor: p.isMinor, description: d.text });
    const inspo = await prisma.asset.findMany({ where: { profileId: p.id, kind: { in: ["hair", "makeup"] } }, take: 4 });
    const refs = [await assetRef(faceLock.id, "face lock"), await assetRef(dress.assetId, "dress"), ...(await Promise.all(inspo.map((a) => assetRef(a.id, a.kind))))];
    const asset = await runImageStation({ userId: ctx.userId, profileId: p.id, station: "outfit", refs, facts: await lookFacts(look.id), meta: { lookId: look.id, dressId: dress.id } });
    await prisma.look.update({ where: { id: look.id }, data: { stillAssetId: asset.id } });
    ctx.blocks.push({ type: "image", assetId: asset.id, kind: "still", caption: `${dress.label ?? "Gown"} · look ${look.id.slice(-4)}`, lookId: look.id });
    return { look_id: look.id, still_asset_id: asset.id };
  },

  async build_character_sheet(input, ctx) {
    const look = await ownedLook(ctx, String(input.look_id));
    await assertCanProcessPhotos(look.profileId, ctx.userId);
    if (!look.stillAssetId || !look.faceLockAssetId) throw new ToolError("This look needs a try-on still first.");
    await prisma.look.updateMany({ where: { profileId: look.profileId }, data: { selected: false } });
    const asset = await runImageStation({ userId: ctx.userId, profileId: look.profileId, station: "character_sheet", refs: [await assetRef(look.stillAssetId, "outfit still"), await assetRef(look.faceLockAssetId, "face lock")], facts: await lookFacts(look.id), meta: { lookId: look.id } });
    await prisma.look.update({ where: { id: look.id }, data: { characterSheetId: asset.id, selected: true } });
    ctx.state.selectedLookId = look.id;
    ctx.blocks.push({ type: "image", assetId: asset.id, kind: "character_sheet", caption: "Character sheet: front · back · face" });
    return { look_id: look.id, character_sheet_asset_id: asset.id };
  },

  async set_venue(input, ctx) {
    if (input.kind === "custom") {
      const imgs = await prisma.asset.findMany({ where: { userId: ctx.userId, kind: { in: ["venue_image", "venue_video"] } }, orderBy: { createdAt: "desc" }, take: 5 });
      if (!imgs.length) throw new ToolError("No venue photos/video uploaded yet; call request_upload with venue_image or venue_video.");
      const plate = imgs.find((a) => a.kind === "venue_image");
      const v = await prisma.venue.create({ data: { userId: ctx.userId, kind: "custom", plateAssetId: plate?.id ?? null, sourceAssets: imgs.map((a) => a.id), description: "The user's own venue, exactly as in the venue reference." } });
      ctx.state.venueId = v.id;
      return { venue_id: v.id, kind: "custom" };
    }
    const v = await ensureDefaultVenue(ctx.userId);
    ctx.state.venueId = v.id;
    return { venue_id: v.id, kind: "default" };
  },

  async set_sound(input, ctx) {
    const lookId = (input.look_id as string) ?? ctx.state.selectedLookId;
    if (!lookId) throw new ToolError("Pick a look first.");
    const look = await ownedLook(ctx, lookId);
    const cfg = VIDEO_MODELS[videoEngine()];
    const available = soundOptions(cfg.nativeAudio);
    const choice = String(input.choice) as SoundChoice;
    if (!available.includes(choice)) throw new ToolError(`"${choice}" isn't available right now. Available: ${available.join(", ")}.`);
    if (choice === "crowd_emcee" && (!input.contestant_number || !input.hometown)) {
      const missing = [!input.contestant_number && "contestant_number", !input.hometown && "hometown"].filter(Boolean);
      return { stored: false, ask_for: missing, available };
    }
    await prisma.look.update({ where: { id: look.id }, data: { sound: choice, contestantNumber: (input.contestant_number as number) ?? null, hometown: (input.hometown as string) ?? null } });
    return { stored: true, sound: choice, emcee_line: choice === "crowd_emcee" ? EMCEE_LINE(input.contestant_number as number, input.hometown as string) : null, available };
  },

  async assess_change_request(input, ctx) {
    const req = String(input.request);
    const a = assessChangeRequest(req);
    if (ctx.state.profileId) {
      const p = await prisma.profile.findUnique({ where: { id: ctx.state.profileId } });
      const hit = p?.isMinor && BLOCKED_FOR_MINORS_KEYWORDS.find((k) => req.toLowerCase().includes(k));
      if (hit) {
        ctx.blocks.push({ type: "notice", tone: "warn", text: "Swimwear and fitness wear aren't available for contestants under 18." });
        return { verdict: "not_yet", safety_block: true, what_to_expect: "Swimwear and fitness wear aren't available for contestants under 18. Fun fashion or an evening gown are great alternatives.", alternative: "a fun fashion or evening gown look", still_first: false };
      }
    }
    ctx.blocks.push({ type: "assessment", verdict: a.verdict, text: a.what_to_expect });
    return a as unknown as Record<string, unknown>;
  },

  async quote_render(input, ctx) {
    const look = await ownedLook(ctx, String(input.look_id));
    if (!flags.videoPipeline()) throw new ToolError("The runway video is not switched on for this account yet.");
    if (!look.characterSheetId) throw new ToolError("Build the character sheet first.");
    if (!ctx.state.venueId) ctx.state.venueId = (await ensureDefaultVenue(ctx.userId)).id;
    const engine = videoEngine();
    const cfg = VIDEO_MODELS[engine];
    const needsSfx = look.sound !== "none" && !cfg.nativeAudio;
    const audioCredits = (needsSfx ? 20 * ELEVEN_COST.sfxCreditsPerSecond : 0) + (look.sound === "crowd_emcee" ? EMCEE_LINE(look.contestantNumber, look.hometown).length * ELEVEN_COST.ttsCreditsPerChar : 0);
    const audioUsd = audioCredits * ELEVEN_COST.usdPerCredit;
    const usdPerCredit = Number(process.env.HF_USD_PER_CREDIT || 0);
    const videoUsd = cfg.usdPerSecond != null ? cfg.usdPerSecond * 20 : usdPerCredit ? cfg.credits20s * usdPerCredit : null;
    const videoMoney = videoUsd != null ? ` (about $${videoUsd.toFixed(2)})` : "";
    const soundTxt = look.sound === "none" ? "no sound" : look.sound === "crowd" ? "crowd sound" : `crowd sound plus the emcee line "${EMCEE_LINE(look.contestantNumber, look.hometown)}"`;
    const text = `The 20-second runway video with ${soundTxt} costs about ${cfg.credits20s} Higgsfield credits${videoMoney}` +
      (audioCredits ? `, plus about ${audioCredits} ElevenLabs credits (roughly $${audioUsd.toFixed(2)}) for the sound` : "") +
      `. If the first try doesn't pass our quality check, I retry once automatically, which can cost the same again.` + (isMockMode() ? " (Test mode: nothing is actually charged.)" : "");
    ctx.state.quote = { lookId: look.id, engine, credits: cfg.credits20s, audioCredits, text, quotedAt: new Date().toISOString() };
    ctx.blocks.push({ type: "quote", lookId: look.id, engine: cfg.label, credits: cfg.credits20s, audioCredits, text });
    return { quote: text, engine: cfg.label, needs_explicit_yes: true };
  },

  async start_render(input, ctx) {
    const look = await ownedLook(ctx, String(input.look_id));
    await assertCanProcessPhotos(look.profileId, ctx.userId);
    if (!flags.videoPipeline()) throw new ToolError("The runway video is not switched on for this account yet.");
    const q = ctx.state.quote;
    if (!q || q.lookId !== look.id) throw new ToolError("Quote the render first with quote_render and get a yes.");
    if (Date.now() - new Date(q.quotedAt).getTime() > 60 * 60_000) throw new ToolError("The quote is over an hour old; quote again.");
    if (!isExplicitYes(ctx.lastUserText)) throw new ToolError("The user hasn't said yes to the quote in their latest message. Ask for a clear yes first.");
    const venueId = (input.venue_id as string) ?? ctx.state.venueId ?? (await ensureDefaultVenue(ctx.userId)).id;
    const job = await enqueueRender(ctx.userId, { lookId: look.id, venueId, conversationId: ctx.conversationId });
    ctx.state.quote = undefined;
    ctx.blocks.push({ type: "job", jobId: job.id, label: "Runway video" });
    return { job_id: job.id, status: "queued", note: "Takes a few minutes. The video will appear in the chat when it's ready." };
  },

  async get_job_status(input, ctx) {
    const job = await prisma.job.findUnique({ where: { id: String(input.job_id) } });
    if (!job || job.userId !== ctx.userId) throw new ToolError("Job not found.");
    const j = job.status === "succeeded" || job.status === "failed" ? job : await advanceJob(job.id);
    const p = j.payload as { events?: { msg: string }[]; attempt?: number };
    return { status: j.status, step: j.step, attempt: p.attempt, last_event: p.events?.at(-1)?.msg ?? null, error: j.error };
  },

  async search_knowledge(input) {
    const hits = searchChunks(await loadKnowledge(), String(input.query));
    return { results: hits, note: hits.length ? undefined : "Nothing in the knowledge base yet; answer from general coaching experience and say so." };
  },
};

export async function ensureDefaultVenue(userId: string) {
  const existing = await prisma.venue.findFirst({ where: { userId: null, kind: "default", plateAssetId: { not: null } } });
  if (existing) return existing;
  const asset = await runImageStation({ userId, station: "venue_plate", refs: [], facts: { contestant: { firstName: "", age: null, isMinor: false }, details: [], venue: { kind: "default", description: "Default venue" }, sound: "none" }, meta: { defaultVenue: true } });
  return prisma.venue.create({ data: { userId: null, kind: "default", plateAssetId: asset.id, description: "A state-pageant performing-arts stage with a T-runway extending into the house, overhead truss lighting, a follow spot, a judges' table at the foot of the runway and a packed theater." } });
}

export async function runTool(name: string, input: Record<string, unknown>, ctx: ToolCtx): Promise<{ ok: boolean; output: Record<string, unknown> }> {
  const t0 = Date.now();
  let ok = true;
  let output: Record<string, unknown>;
  try {
    const h = handlers[name];
    if (!h) throw new ToolError(`Unknown tool ${name}`);
    output = await h(input, ctx);
  } catch (e) {
    ok = false;
    const safety = e instanceof SafetyError;
    output = { error: (e as Error).message, ...(safety ? { safety_block: (e as SafetyError).code } : {}) };
    if (safety && (e as SafetyError).code === "minor_wardrobe") ctx.blocks.push({ type: "notice", tone: "warn", text: (e as Error).message });
    if (!(e instanceof ToolError) && !safety) console.error(`[tool ${name}]`, e);
  }
  await prisma.toolLog.create({ data: { userId: ctx.userId, conversationId: ctx.conversationId, tool: name, input: input as object, output: output as object, ok, ms: Date.now() - t0 } });
  return { ok, output };
}

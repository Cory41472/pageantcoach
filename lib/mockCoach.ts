import { prisma } from "./db";
import { runTool, type ToolCtx } from "./tools";
import type { TurnInput } from "./coach";
import { assessChangeRequest } from "./feasibility";

/**
 * Deterministic stand-in for PageantCoach when OPENROUTER_API_KEY is missing. It follows
 * prompts/coach.md's flow and calls the SAME server-side tools, so safety gating, spend
 * caps and the render pipeline are exercised for real. It is not a language model.
 */
type M = { relation?: "self" | "child"; askedInspo?: boolean; venueAsked?: boolean; soundChoice?: string; number?: number; hometown?: string; awaiting?: string; renderJob?: string };

const CHANGE = /(twirl|spin|red|blue|pink|gold|color|colour|train|sleeve|neckline|beading|rhinestone|sequin|sash|banner|cape|sheer|updo|hair (up|down)|makeup|lipstick|earrings|necklace|crown|tiara|lighting|volume|curls|audience|two contestants)/i;
const SWIM = /(swim|bikini|bathing suit|fitness wear|sports bra)/i;

export async function mockCoachTurn(ctx: ToolCtx, input: TurnInput) {
  const st = ctx.state as ToolCtx["state"] & { mock?: M };
  const m: M = (st.mock ??= {});
  const t = (input.text ?? "").trim();
  const say = (text: string) => ctx.blocks.push({ type: "text", text });
  const choices = (options: string[]) => ctx.blocks.push({ type: "choices", options });
  const tool = (n: string, i: Record<string, unknown> = {}) => runTool(n, i, ctx);

  const profile = st.profileId ? await prisma.profile.findUnique({ where: { id: st.profileId }, include: { consents: true } }) : null;
  const pronoun = profile?.relation === "self" ? "you" : profile?.displayName ?? "your child";

  if (t === "__start__") {
    say("Hi, I'm PageantCoach! I'll help you see the look before you buy the dress, and finish with a private runway video. First things first: is this for you, or for your child?");
    return choices(["For me", "For my child"]);
  }

  // ---- free-form intents first ----
  if (SWIM.test(t) && profile) {
    const r = await tool("assess_change_request", { request: t });
    say(`${r.output.what_to_expect} Let's keep going with the gowns you uploaded.`);
  } else
  if (CHANGE.test(t) && profile && !m.awaiting) {
    const r = await tool("assess_change_request", { request: t });
    const a = r.output as { verdict: string; what_to_expect: string };
    const lead = a.verdict === "can_do" ? "Yes, we can do that!" : a.verdict === "can_do_with_limits" ? "Yes, with a couple of limits." : "Not yet, I'm afraid.";
    if (a.verdict !== "not_yet") await tool("add_look_detail", { category: "change", detail: t, assessed_verdict: a.verdict });
    say(`${lead} ${a.what_to_expect}${a.verdict === "not_yet" ? " Would that work for you?" : ""}`);
  } else
  if (/\?$/.test(t) && /^(how|what|why|should|do|does|which|when)\b/i.test(t)) {
    const r = await tool("search_knowledge", { query: t });
    const hits = (r.output.results as { heading: string; excerpt: string }[]) ?? [];
    say(hits.length ? `Good question! From our coaching notes (${hits[0].heading}): ${hits[0].excerpt.slice(0, 300)}` : "Good question! My knowledge library is still being filled in, so here's the short version: practise in the shoes you'll compete in, keep your shoulders back and your chin level, and smile with your eyes.");
    say("Now, back to your look:");
  }

  // ---- the flow ----
  if (!profile) {
    if (/child|daughter|son|kid/i.test(t)) m.relation = "child";
    else if (/\b(me|myself|mine)\b/i.test(t)) m.relation = "self";
    const age = Number(/\b(\d{1,2})\b/.exec(t)?.[1]);
    const name = /(?:name is|named|she'?s|he'?s|i'?m|it'?s)\s+([A-Z][a-z]+)/.exec(t)?.[1] ?? /^([A-Z][a-z]+)\b/.exec(t)?.[1];
    if (!m.relation) { say("Is this for you, or for your child?"); return choices(["For me", "For my child"]); }
    if (!age || !name) { say(m.relation === "child" ? "Lovely! What's your child's first name, and how old are they?" : "Great! What's your first name, and how old are you?"); return; }
    const r = await tool("save_profile", { relation: m.relation, first_name: name, age });
    if (!r.ok) { say(String(r.output.error)); return; }
    await tool("record_guardian_consent", { show_form: true });
    say(r.output.is_minor ? `Thank you! Because ${name} is under 18, I need your permission as their parent or guardian before I look at any photos. Please read and tick the box below.` : `Thanks, ${name}! Please confirm the photos you'll share are of you.`);
    return;
  }
  const consentOk = profile.isMinor ? profile.consents.length > 0 && !!profile.subjectConfirmedAt : !!profile.subjectConfirmedAt;
  if (!consentOk) { await tool("record_guardian_consent", { show_form: true }); say("Please tick the box above so we can continue."); return; }

  const photos = await prisma.asset.count({ where: { profileId: profile.id, kind: "photo" } });
  if (photos < 3) {
    await tool("request_upload", { kind: "photo" });
    say(photos ? `I have ${photos} so far. I need at least 3 photos.` : `Thank you, that's recorded. Now I need 3–5 photos of ${pronoun}: straight on, even light, no filters, and no hats or sunglasses.`);
    return;
  }
  const faceLock = await prisma.asset.findFirst({ where: { profileId: profile.id, kind: "face_lock" } });
  if (!faceLock) {
    const r = await tool("build_face_lock");
    if (!r.ok) { say(`I couldn't build the face lock: ${r.output.error}`); return; }
    say(`Beautiful photos! That's ${pronoun === "you" ? "your" : `${pronoun}'s`} face lock. It keeps the face consistent in every image. Do you have any hair or makeup inspiration? Upload it, or say "skip".`);
    await tool("request_upload", { kind: "hair", note: "Optional: hair or makeup inspiration" });
    m.askedInspo = true;
    return;
  }
  const dresses = await prisma.dress.findMany({ where: { profileId: profile.id }, orderBy: { createdAt: "asc" } });
  if (!dresses.length) {
    await tool("request_upload", { kind: "dress" });
    say("Now the fun part: upload photos of the gowns you're considering. One photo per dress is fine.");
    return;
  }
  if (!st.venueId) {
    if (/default|stage|perfect|fine|standard/i.test(t)) {
      await tool("set_venue", { kind: "default" });
    } else if (/own venue|my venue|custom/i.test(t)) {
      await tool("request_upload", { kind: "venue_image" });
      say("Upload a photo or two of the venue and I'll use it.");
      return;
    } else {
      if (!m.venueAsked) say(`Got ${dresses.length} gown${dresses.length > 1 ? "s" : ""}! Where should ${pronoun} walk? I can use our default state-pageant stage, or your own venue photos.`);
      else say("Shall I use the default state-pageant stage, or your own venue?");
      m.venueAsked = true;
      return choices(["Default stage", "Use my own venue"]);
    }
    say("Here come the try-on stills…");
    for (const d of dresses.slice(0, 3)) {
      const r = await tool("tryon_still", { dress_id: d.id });
      if (!r.ok) say(`I couldn't make a still for "${d.label}": ${r.output.error}`);
    }
    say("Which look do you love? Tell me the first, second or third.");
    return;
  }
  const looks = await prisma.look.findMany({ where: { profileId: profile.id, stillAssetId: { not: null } }, orderBy: { createdAt: "asc" } });
  const selected = looks.find((l) => l.selected && l.characterSheetId);
  if (!selected) {
    const idx = /first|1|one/i.test(t) ? 0 : /second|2|two/i.test(t) ? 1 : /third|3|three/i.test(t) ? 2 : -1;
    if (idx < 0 || !looks[idx]) { say("Which look do you love most: the first, second or third?"); return; }
    await tool("build_character_sheet", { look_id: looks[idx].id });
    say("Great choice! I've built the character sheet (front, back and face) that keeps the video accurate. Would you like sound on the video? No sound, crowd only (applause), or crowd + emcee announcing the contestant.");
    return choices(["No sound", "Crowd only", "Crowd + emcee"]);
  }
  if (!m.soundChoice) {
    m.soundChoice = /emcee|announc/i.test(t) ? "crowd_emcee" : /crowd|applause/i.test(t) ? "crowd" : /no sound|silent|none|skip/i.test(t) ? "none" : undefined;
    if (!m.soundChoice) { say("No sound, crowd only, or crowd + emcee?"); return choices(["No sound", "Crowd only", "Crowd + emcee"]); }
  }
  if (m.soundChoice === "crowd_emcee" && !m.number) {
    const n = Number(/\b(\d{1,3})\b/.exec(t)?.[1]);
    if (m.awaiting !== "number" || !n) { m.awaiting = "number"; say("What contestant number should the emcee announce?"); return; }
    m.number = n; m.awaiting = "hometown"; say("And which hometown should the emcee say?"); return;
  }
  if (m.soundChoice === "crowd_emcee" && !m.hometown) {
    if (!t) { say("Which hometown should the emcee say?"); return; }
    m.hometown = t.replace(/^(from|she'?s from|he'?s from)\s+/i, "").replace(/[.!]$/, ""); m.awaiting = undefined;
  }
  if (selected.sound !== m.soundChoice || (m.soundChoice === "crowd_emcee" && selected.hometown !== m.hometown)) {
    const r = await tool("set_sound", { look_id: selected.id, choice: m.soundChoice, contestant_number: m.number, hometown: m.hometown });
    if (!r.ok) { say(String(r.output.error)); m.soundChoice = undefined; return; }
    const q = await tool("quote_render", { look_id: selected.id });
    if (!q.ok) { say(`I can't quote the video yet: ${q.output.error}`); return; }
    say(`${q.output.quote} Shall I go ahead?`);
    return choices(["Yes, go ahead", "Not yet"]);
  }
  if (st.quote && !m.renderJob) {
    if (/^(no|not yet|wait)/i.test(t)) { say("No problem. Just say the word whenever you're ready."); return; }
    const r = await tool("start_render", { look_id: selected.id });
    if (!r.ok) { say(`${r.output.error}`); return choices(["Yes, go ahead", "Not yet"]); }
    m.renderJob = String(r.output.job_id);
    say("Wonderful! The runway video is rendering now. It usually takes a few minutes, and I'll show it right here when it's ready.");
    return;
  }
  if (m.renderJob) {
    const r = await tool("get_job_status", { job_id: m.renderJob });
    say(r.output.status === "succeeded" ? "The video is ready, just above! Would you like to try another look?" : `Still working on it (${r.output.last_event ?? r.output.step}). I'll post it here as soon as it's done.`);
    return;
  }
  say(`Tell me what you'd like to change, or ask me anything. (Assessment preview: ${assessChangeRequest(t || "hair").verdict})`);
}

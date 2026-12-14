import { promises as fs } from "fs";
import path from "path";
import type Anthropic from "@anthropic-ai/sdk";
import { prisma } from "./db";
import { anthropic, FALLBACK_BETA } from "./anthropic";
import { ANTHROPIC_MODEL, VIDEO_MODELS } from "../config/models";
import { coachIsMock, flags, videoEngine } from "../config/flags";
import { TOOL_DEFS, runTool, soundOptions, type ConvState, type ToolCtx, type UiBlock } from "./tools";
import { mockCoachTurn } from "./mockCoach";

let coachPrompt: string | null = null;
async function systemPrompt() {
  if (!coachPrompt) coachPrompt = await fs.readFile(path.join(process.cwd(), "prompts", "coach.md"), "utf8");
  return coachPrompt;
}

/** Facts about the account's progress, sent with every user turn (after the cache breakpoint). */
export async function stateSummary(userId: string, state: ConvState) {
  const lines: string[] = [];
  const p = state.profileId ? await prisma.profile.findUnique({ where: { id: state.profileId }, include: { consents: true } }) : null;
  if (!p) lines.push("profile: none yet");
  else {
    lines.push(`profile ${p.id}: ${p.relation}, ${p.displayName ?? "?"}, age ${p.age ?? "?"}, minor=${p.isMinor}, photo confirmation=${!!p.subjectConfirmedAt}, guardian consent=${p.isMinor ? p.consents.length > 0 : "n/a"}`);
    const photos = await prisma.asset.count({ where: { profileId: p.id, kind: "photo" } });
    const faceLock = await prisma.asset.findFirst({ where: { profileId: p.id, kind: "face_lock" } });
    const inspo = await prisma.asset.count({ where: { profileId: p.id, kind: { in: ["hair", "makeup"] } } });
    lines.push(`photos: ${photos}; face lock: ${faceLock ? "yes" : "no"}; hair/makeup inspiration uploads: ${inspo}`);
    const dresses = await prisma.dress.findMany({ where: { profileId: p.id }, orderBy: { createdAt: "asc" } });
    lines.push(`dresses: ${dresses.length ? dresses.map((d) => `${d.id} "${d.label}" [${d.category}]`).join("; ") : "none"}`);
    const looks = await prisma.look.findMany({ where: { profileId: p.id }, orderBy: { createdAt: "asc" } });
    lines.push(`looks: ${looks.length ? looks.map((l) => `${l.id} dress=${l.dressId} still=${!!l.stillAssetId} sheet=${!!l.characterSheetId} selected=${l.selected} sound=${l.sound}`).join("; ") : "none"}`);
  }
  lines.push(`venue: ${state.venueId ?? "not chosen"}; pending quote: ${state.quote ? `${state.quote.credits} credits for look ${state.quote.lookId}` : "none"}`);
  const cfg = VIDEO_MODELS[videoEngine()];
  lines.push(`video pipeline: ${flags.videoPipeline() ? "on" : "off"}; sound options available: ${soundOptions(cfg.nativeAudio).join(", ")}`);
  return `[App state — not written by the user]\n${lines.join("\n")}`;
}

export interface TurnInput { conversationId: string; userId: string; text: string; uploads?: { assetId: string; kind: string; dressId?: string; label?: string }[]; event?: string }

export async function runTurn(input: TurnInput): Promise<{ blocks: UiBlock[] }> {
  const conv = await prisma.conversation.findUniqueOrThrow({ where: { id: input.conversationId } });
  if (conv.userId !== input.userId) throw new Error("not your conversation");
  const state = (conv.state ?? {}) as ConvState;
  const ctx: ToolCtx = { userId: input.userId, conversationId: conv.id, state, lastUserText: input.text, blocks: [] };

  const userUi: UiBlock[] = [];
  if (input.text && input.text !== "__start__" && !input.event) userUi.push({ type: "text", text: input.text });
  if (input.uploads?.length) userUi.push({ type: "uploads", items: input.uploads });
  if (input.event) userUi.push({ type: "event", text: input.event });

  let api: Anthropic.Beta.BetaMessageParam[] = [];
  if (coachIsMock()) {
    await mockCoachTurn(ctx, input);
  } else {
    api = await claudeTurn(ctx, input, conv.id);
  }
  // Persist: user message, assistant message, updated state.
  if (userUi.length || api.length) await prisma.message.create({ data: { conversationId: conv.id, role: "user", blocks: userUi as object, api: api.slice(0, 1) as object } });
  await prisma.message.create({ data: { conversationId: conv.id, role: "assistant", blocks: ctx.blocks as object, api: api.slice(1) as object } });
  await prisma.conversation.update({ where: { id: conv.id }, data: { state: state as object } });
  return { blocks: ctx.blocks };
}

function describeUploads(input: TurnInput) {
  if (!input.uploads?.length) return "";
  return `\n[Uploads just received: ${input.uploads.map((u) => `${u.kind}${u.dressId ? ` dress_id=${u.dressId}` : ""}${u.label ? ` "${u.label}"` : ""}`).join(", ")}]`;
}

async function claudeTurn(ctx: ToolCtx, input: TurnInput, conversationId: string): Promise<Anthropic.Beta.BetaMessageParam[]> {
  const prior = await prisma.message.findMany({ where: { conversationId }, orderBy: { createdAt: "asc" } });
  const history: Anthropic.Beta.BetaMessageParam[] = [];
  let lastUserIdx = -1;
  prior.forEach((m, i) => { if (m.role === "user") lastUserIdx = i; });
  for (const m of prior) history.push(...((m.api as unknown as Anthropic.Beta.BetaMessageParam[]) ?? []));
  // App-posted messages (e.g. a finished render) since the last user turn become notes on this turn.
  const notes = prior.slice(lastUserIdx + 1).filter((m) => m.role === "assistant" && (m.api as unknown[]).length === 0)
    .flatMap((m) => (m.blocks as UiBlock[]).map((b) => b.type === "text" ? `App posted: ${b.text}` : b.type === "video" ? `App posted the runway video (review passed=${(b.review as { passed?: boolean })?.passed}).` : null)).filter(Boolean);

  const text = input.text === "__start__" ? "[The user just opened the app. Greet them and start the flow.]" : input.event ? `[App event: ${input.event}]` : input.text;
  const userContent: Anthropic.Beta.BetaContentBlockParam[] = [
    { type: "text", text: `${text}${describeUploads(input)}` },
    { type: "text", text: `${notes.length ? `[${notes.join(" | ")}]\n` : ""}${await stateSummary(ctx.userId, ctx.state)}` },
  ];
  const newApi: Anthropic.Beta.BetaMessageParam[] = [{ role: "user", content: userContent }];
  const messages = [...history, ...newApi];
  const system = await systemPrompt();

  for (let i = 0; i < 8; i++) {
    const resp = await anthropic().beta.messages.create(
      {
        model: ANTHROPIC_MODEL,
        max_tokens: 16000,
        betas: [FALLBACK_BETA],
        fallbacks: "default",
        output_config: { effort: "medium" },
        system: [{ type: "text", text: system, cache_control: { type: "ephemeral" } }],
        tools: TOOL_DEFS as Anthropic.Beta.BetaToolUnion[],
        messages,
      },
      { timeout: 60_000 },
    );
    const asst: Anthropic.Beta.BetaMessageParam = { role: "assistant", content: resp.content as Anthropic.Beta.BetaContentBlockParam[] };
    messages.push(asst); newApi.push(asst);
    for (const b of resp.content) if (b.type === "text" && b.text.trim()) ctx.blocks.push({ type: "text", text: b.text.trim() });
    if (resp.stop_reason === "refusal") { ctx.blocks.push({ type: "text", text: "I'm sorry, I can't help with that one." }); break; }
    if (resp.stop_reason !== "tool_use") break;
    const results: Anthropic.Beta.BetaToolResultBlockParam[] = [];
    for (const b of resp.content) {
      if (b.type !== "tool_use") continue;
      const r = await runTool(b.name, (b.input ?? {}) as Record<string, unknown>, ctx);
      results.push({ type: "tool_result", tool_use_id: b.id, content: JSON.stringify(r.output), is_error: !r.ok });
    }
    const tr: Anthropic.Beta.BetaMessageParam = { role: "user", content: results };
    messages.push(tr); newApi.push(tr);
  }
  return newApi;
}

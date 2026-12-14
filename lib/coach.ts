import { promises as fs } from "fs";
import path from "path";
import { prisma } from "./db";
import { chat, type ChatMessage } from "./llm";
import { VIDEO_MODELS } from "../config/models";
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

  let api: ChatMessage[] = [];
  if (coachIsMock()) {
    await mockCoachTurn(ctx, input);
  } else {
    api = await llmTurn(ctx, input, conv.id);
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

function isChatMessage(x: unknown): x is ChatMessage {
  const m = x as { role?: string; content?: unknown };
  if (!m || !["user", "assistant", "tool"].includes(m.role ?? "")) return false;
  if (m.content == null || typeof m.content === "string") return true;
  return Array.isArray(m.content) && (m.content as { type?: string }[]).every((p) => p.type === "text" || p.type === "image_url");
}

async function llmTurn(ctx: ToolCtx, input: TurnInput, conversationId: string): Promise<ChatMessage[]> {
  const prior = await prisma.message.findMany({ where: { conversationId }, orderBy: { createdAt: "asc" } });
  const history: ChatMessage[] = [];
  let lastUserIdx = -1;
  prior.forEach((m, i) => { if (m.role === "user") lastUserIdx = i; });
  // Stored turns are OpenRouter chat messages; anything else (older formats) is skipped.
  for (const m of prior) for (const x of ((m.api as unknown as ChatMessage[]) ?? [])) if (isChatMessage(x)) history.push(x);
  // App-posted messages (e.g. a finished render) since the last user turn become notes on this turn.
  const notes = prior.slice(lastUserIdx + 1).filter((m) => m.role === "assistant" && (m.api as unknown[]).length === 0)
    .flatMap((m) => (m.blocks as UiBlock[]).map((b) => b.type === "text" ? `App posted: ${b.text}` : b.type === "video" ? `App posted the runway video (review passed=${(b.review as { passed?: boolean })?.passed}).` : null)).filter(Boolean);

  const text = input.text === "__start__" ? "[The user just opened the app. Greet them and start the flow.]" : input.event ? `[App event: ${input.event}]` : input.text;
  const userMsg: ChatMessage = {
    role: "user",
    content: [
      { type: "text", text: `${text}${describeUploads(input)}` },
      { type: "text", text: `${notes.length ? `[${notes.join(" | ")}]\n` : ""}${await stateSummary(ctx.userId, ctx.state)}` },
    ],
  };
  const newApi: ChatMessage[] = [userMsg];
  const system: ChatMessage = { role: "system", content: await systemPrompt() };
  const messages: ChatMessage[] = [system, ...history, userMsg];

  for (let i = 0; i < 8; i++) {
    const res = await chat({ messages, tools: TOOL_DEFS, maxTokens: 16000, effort: "medium", timeoutMs: 120_000 });
    const asst = res.message; // appended unchanged (incl. reasoning_details) so reasoning carries across tool calls
    messages.push(asst); newApi.push(asst);
    if (asst.content?.trim()) ctx.blocks.push({ type: "text", text: asst.content.trim() });
    if (res.finishReason === "content_filter") { ctx.blocks.push({ type: "text", text: "I'm sorry, I can't help with that one." }); break; }
    if (!asst.tool_calls?.length) break;
    for (const call of asst.tool_calls) {
      let args: Record<string, unknown> = {};
      let r: { ok: boolean; output: Record<string, unknown> };
      try {
        args = JSON.parse(call.function.arguments || "{}");
        r = await runTool(call.function.name, args, ctx);
      } catch {
        r = { ok: false, output: { error: "Tool arguments were not valid JSON; call the tool again with valid arguments." } };
      }
      const tr: ChatMessage = { role: "tool", tool_call_id: call.id, content: JSON.stringify(r.output) };
      messages.push(tr); newApi.push(tr);
    }
  }
  return newApi;
}

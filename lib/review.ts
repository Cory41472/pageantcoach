import { extractFrames } from "./media";
import { anthropic, FALLBACK_BETA, textOf } from "./anthropic";
import { ANTHROPIC_MODEL } from "../config/models";
import { coachIsMock } from "../config/flags";
import { prisma } from "./db";

export const OBJECTIVES = [
  { id: "face_match", label: "Face matches the character sheet" },
  { id: "gown_match", label: "Gown matches front and back" },
  { id: "hair_makeup", label: "Hair and makeup match the look" },
  { id: "anatomy", label: "No extra or missing limbs" },
  { id: "crowd_desync", label: "Crowd is not moving in sync" },
  { id: "runway_geometry", label: "Runway geometry is stable" },
  { id: "watermark", label: "AI preview watermark is present" },
] as const;
export type ObjectiveId = (typeof OBJECTIVES)[number]["id"];
export type ObjStatus = "met" | "partly" | "not_met";
export interface ReviewItem { id: ObjectiveId; label: string; status: ObjStatus; reason: string }
export interface Review { items: ReviewItem[]; passed: boolean; summary: string; mock?: boolean }

const STATUS_ALIASES: Record<string, ObjStatus> = {
  met: "met", yes: "met", pass: "met", passed: "met",
  partly: "partly", partial: "partly", partially: "partly", "partly met": "partly", "partially met": "partly",
  not_met: "not_met", "not met": "not_met", no: "not_met", fail: "not_met", failed: "not_met", unmet: "not_met",
};

/** Robust parser for the review JSON (tolerates prose around it, aliases, missing items). */
export function parseReview(text: string): Review {
  const m = text.match(/\{[\s\S]*\}/);
  let obj: { items?: unknown[]; objectives?: unknown[]; summary?: string } = {};
  try { obj = m ? JSON.parse(m[0]) : {}; } catch { obj = {}; }
  const raw = (obj.items ?? obj.objectives ?? []) as Record<string, unknown>[];
  const items: ReviewItem[] = OBJECTIVES.map((o) => {
    const r = raw.find((x) => x && (x.id === o.id || String(x.label ?? x.objective ?? "").toLowerCase() === o.label.toLowerCase()));
    const status = r ? STATUS_ALIASES[String(r.status ?? "").toLowerCase().trim()] : undefined;
    return {
      id: o.id,
      label: o.label,
      status: status ?? "not_met",
      reason: r && status ? String(r.reason ?? "").slice(0, 200) || "(no reason given)" : "Not assessed by the reviewer.",
    };
  });
  return { items, passed: items.every((i) => i.status === "met"), summary: String(obj.summary ?? "").slice(0, 400) };
}

export function retryNotesFrom(review: Review): string {
  return review.items.filter((i) => i.status !== "met").map((i) => `- ${i.label}: ${i.status.replace("_", " ")} — ${i.reason}`).join("\n");
}

const SCHEMA = {
  type: "object",
  additionalProperties: false,
  required: ["items", "summary"],
  properties: {
    summary: { type: "string" },
    items: {
      type: "array",
      items: {
        type: "object",
        additionalProperties: false,
        required: ["id", "status", "reason"],
        properties: {
          id: { type: "string", enum: OBJECTIVES.map((o) => o.id) },
          status: { type: "string", enum: ["met", "partly", "not_met"] },
          reason: { type: "string" },
        },
      },
    },
  },
};

/** Extract 8 frames and have Claude (vision) check them against the objectives. */
export async function reviewRender(opts: { video: Buffer; characterSheet?: Buffer | null; lookSummary: string; context: string }): Promise<Review> {
  const frames = await extractFrames(opts.video, 8);
  if (coachIsMock()) {
    const review: Review = {
      mock: true,
      passed: true,
      summary: `Mock review (no ANTHROPIC_API_KEY): ${frames.length} frames extracted; objectives not truly assessed.`,
      items: OBJECTIVES.map((o) => ({ id: o.id, label: o.label, status: "met", reason: "Mock review — placeholder video, not assessed." })),
    };
    await prisma.generationLog.create({ data: { kind: "review", engine: "mock", context: opts.context, request: { frames: frames.length }, response: review as unknown as object } });
    return review;
  }
  const img = (b: Buffer) => ({ type: "image" as const, source: { type: "base64" as const, media_type: "image/jpeg" as const, data: b.toString("base64") } });
  const content: Record<string, unknown>[] = [];
  if (opts.characterSheet) content.push({ type: "text", text: "CHARACTER SHEET (ground truth for face, gown front/back, hair, makeup):" }, img(opts.characterSheet));
  frames.forEach((f, i) => content.push({ type: "text", text: `Frame ${i + 1} at ${f.t}s:` }, img(f.jpg)));
  content.push({
    type: "text",
    text: `Look: ${opts.lookSummary}\nThe video should follow a 20 s runway shot plan (wide entrance, tracking walk, face close-up, half turn showing the back of the gown and train at 12–16 s, judges'-table exit). Rate each objective as met / partly / not_met with a one-line reason:\n${OBJECTIVES.map((o) => `- ${o.id}: ${o.label}`).join("\n")}\nFor watermark: look for a small "AI preview" label in the bottom-right. Be strict; "met" means no visible problem in any frame.`,
  });
  const msg = await anthropic().beta.messages.create(
    {
      model: ANTHROPIC_MODEL,
      max_tokens: 4000,
      betas: [FALLBACK_BETA],
      fallbacks: "default",
      output_config: { effort: "medium", format: { type: "json_schema", schema: SCHEMA } },
      system: "You are a strict video QA reviewer for photoreal pageant runway previews. Reply with JSON only.",
      messages: [{ role: "user", content: content as never }],
    },
    { timeout: 120_000 },
  );
  const review = parseReview(textOf(msg.content));
  await prisma.generationLog.create({ data: { kind: "review", engine: ANTHROPIC_MODEL, context: opts.context, request: { frames: frames.length }, response: review as unknown as object } });
  return review;
}

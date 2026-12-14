import { promises as fs } from "fs";
import path from "path";
import { loadSkill, APP_MODE_PREAMBLE, type SkillName } from "./skills";
import { generateText } from "./anthropic";
import { coachIsMock } from "../config/flags";
import { VIDEO_MODELS, type VideoEngineId } from "../config/models";

export interface LookFacts {
  contestant: { firstName: string; age: number | null; isMinor: boolean };
  dress?: { label: string; category: string; description?: string };
  details: string[]; // hair, makeup, jewelry, approved change requests
  venue: { kind: "default" | "custom"; description: string };
  sound: "none" | "crowd" | "crowd_emcee";
}

export type ImageStation = "face_lock" | "outfit" | "character_sheet" | "venue_plate";

export async function shotPlan(): Promise<string> {
  return fs.readFile(path.join(process.cwd(), "prompts", "runway.md"), "utf8");
}

export function countPromptChars(prompt: string, extraPerTag: number) {
  const tags = prompt.match(/@image\d+/g)?.length ?? 0;
  return prompt.length + tags * extraPerTag;
}

function factsBlock(f: LookFacts) {
  return [
    `Contestant: ${f.contestant.firstName}, ${f.contestant.age ?? "adult"}${f.contestant.isMinor ? " (minor: wardrobe stays age-appropriate, modest, evening-gown standard)" : ""}. Photoreal.`,
    f.dress ? `Gown: ${f.dress.label} (${f.dress.category.replace("_", " ")})${f.dress.description ? ` — ${f.dress.description}` : ""}. Match the dress reference photo exactly unless a change below says otherwise.` : "",
    f.details.length ? `Look details and approved changes:\n- ${f.details.join("\n- ")}` : "Look details: hair and makeup as in the reference photos, polished pageant styling.",
    `Venue: ${f.venue.description}`,
  ].filter(Boolean).join("\n");
}

const STATION_TASK: Record<ImageStation, { skill: SkillName; task: string }> = {
  face_lock: { skill: "castkit-v1", task: "Station 0 — face lock: the contestant's canonical chest-up plate from the attached photos (@image1… are the contestant's own photos)." },
  outfit: { skill: "castkit-v1", task: "Station 2 — single-image outfit build: the locked contestant (@image1 = face lock) wearing the gown in the dress reference (@image2), full body, with the hair and makeup details below. Use Station 1 additions for hair/makeup changes." },
  character_sheet: { skill: "castkit-v1", task: "Station 4 — 3-panel character sheet (headless front, full rear showing the back of the gown and the full train, tight face panel) from the approved outfit still (@image1) and face lock (@image2)." },
  venue_plate: { skill: "scenecraft-v1", task: "An empty venue plate for the runway video: a state-pageant performing-arts stage with a T-runway extending into the house, overhead truss lighting, a follow spot, a judges' table at the foot of the runway and a packed theater audience, seen wide from the back of the house. Photoreal, lit night interior, no readable text anywhere." },
};

/** Template used when no ANTHROPIC_API_KEY is configured (mock mode). */
function templateImagePrompt(station: ImageStation, f: LookFacts) {
  return `[template prompt — no Claude key]\n${STATION_TASK[station].task}\n${factsBlock(f)}\nFlat 18% neutral gray field, shadowless (castkit rule) for character plates. No text.`;
}

export async function writeImagePrompt(station: ImageStation, f: LookFacts): Promise<string> {
  if (coachIsMock()) return templateImagePrompt(station, f);
  const { skill, task } = STATION_TASK[station];
  const system = APP_MODE_PREAMBLE(skill) + (await loadSkill(skill)) + "\n</skill>";
  const user = `Write the image prompt for Nano Banana Pro.\nTask: ${task}\n\nCollected facts:\n${factsBlock(f)}`;
  return generateText({ system, user, maxTokens: 8000, effort: "medium" });
}

function templateVideoPrompt(engine: VideoEngineId, f: LookFacts, plan: string) {
  return [
    `[template prompt — no Claude key] ${VIDEO_MODELS[engine].label}, 20 seconds, 16:9.`,
    "@image1 is the contestant's three-panel character sheet (face, front, back): only the person carries over. @image2 is the venue plate.",
    factsBlock(f),
    plan.split("## Shots")[1]?.split("## Sound")[0]?.trim() ?? "",
    f.sound === "none" ? "Silent." : "Audience applause and crowd ambience; no music; no speech.",
  ].join("\n\n");
}

/** Writes the engine-specific runway prompt from the SAME shot plan, enforcing that engine's cap. */
export async function writeVideoPrompt(engine: VideoEngineId, f: LookFacts, retryNotes?: string, previous?: string): Promise<{ prompt: string; chars: number }> {
  const cfg = VIDEO_MODELS[engine];
  const plan = await shotPlan();
  if (coachIsMock()) {
    let p = templateVideoPrompt(engine, f, plan);
    if (retryNotes) p += `\n\nRENDER REVIEW FIXES (apply narrowly):\n${retryNotes}`;
    return { prompt: p, chars: countPromptChars(p, cfg.extraCharsPerImageTag) };
  }
  const system = APP_MODE_PREAMBLE(cfg.skill) + (await loadSkill(cfg.skill)) + "\n</skill>";
  const capRule = `Hard cap: ${cfg.promptCap} characters INCLUDING ${cfg.extraCharsPerImageTag} extra characters per @imageN tag. Aim for at most ${Math.floor(cfg.promptCap * 0.9)}.`;
  const base = `Write the ${cfg.label} prompt for a 20-second runway video.\nReferences in attach order: @image1 = three-panel character sheet of the contestant; @image2 = venue plate.\n${capRule}\n\nShot plan (follow exactly; do not add or remove shots):\n${plan}\n\nCollected facts:\n${factsBlock(f)}`;
  const user = retryNotes && previous
    ? `${base}\n\nThe previous prompt is below. A render review found problems. Revise it narrowly — change only the moments flagged, keep everything else:\n${retryNotes}\n\n<previous_prompt>\n${previous}\n</previous_prompt>`
    : base;
  let prompt = await generateText({ system, user, maxTokens: 16000, effort: "high" });
  let chars = countPromptChars(prompt, cfg.extraCharsPerImageTag);
  if (chars > cfg.promptCap) {
    prompt = await generateText({ system, user: `This prompt is ${chars} characters (counting ${cfg.extraCharsPerImageTag} extra per @image tag); the cap is ${cfg.promptCap}. Compress it under the cap without cutting any lock or shot. Output only the prompt.\n\n${prompt}`, maxTokens: 16000, effort: "medium" });
    chars = countPromptChars(prompt, cfg.extraCharsPerImageTag);
    if (chars > cfg.promptCap) throw new Error(`${cfg.label} prompt still over cap (${chars}/${cfg.promptCap}) after one compression.`);
  }
  return { prompt, chars };
}

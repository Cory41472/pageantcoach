import { promises as fs } from "fs";
import path from "path";

export type SkillName = "castkit-v1" | "scenecraft-v1" | "happydirector-v1" | "magicut-v1" | "shotcaller-v2";
const cache = new Map<string, string>();

/** Loads ./skills/<name>/SKILL.md at runtime (files are never edited). */
export async function loadSkill(name: SkillName): Promise<string> {
  if (cache.has(name)) return cache.get(name)!;
  const text = await fs.readFile(path.join(process.cwd(), "skills", name, "SKILL.md"), "utf8");
  cache.set(name, text);
  return text;
}

export const APP_MODE_PREAMBLE = (skill: string) => `You are running inside the PageantCoach app as an automated prompt writer.
Follow the ${skill} skill below exactly for craft, structure, caps and locks, with these app-mode overrides:
- Do NOT ask questions, run pre-prompt checks with the user, pitch treatments, or wait for approval. The answers were already collected in conversation and are given to you.
- Where the skill would ask, make the most reasonable choice from the provided facts.
- Output ONLY the final prompt text. No preamble, no code fences, no commentary, no character count line.

<skill name="${skill}">
`;

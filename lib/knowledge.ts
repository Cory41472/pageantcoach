import { promises as fs } from "fs";
import path from "path";

export interface KnowledgeChunk { file: string; heading: string; text: string }
let cache: KnowledgeChunk[] | null = null;

/** Loads every markdown file in ./knowledge and splits it by heading. */
export async function loadKnowledge(dir = path.join(process.cwd(), "knowledge")): Promise<KnowledgeChunk[]> {
  if (cache && dir === path.join(process.cwd(), "knowledge")) return cache;
  const out: KnowledgeChunk[] = [];
  async function walk(d: string) {
    for (const e of await fs.readdir(d, { withFileTypes: true }).catch(() => [])) {
      const p = path.join(d, e.name);
      if (e.isDirectory()) await walk(p);
      else if (e.name.endsWith(".md") && e.name.toLowerCase() !== "readme.md") {
        const text = await fs.readFile(p, "utf8");
        let heading = e.name;
        let buf: string[] = [];
        const flush = () => { if (buf.join("").trim()) out.push({ file: path.relative(dir, p), heading, text: buf.join("\n").trim() }); buf = []; };
        for (const line of text.split("\n")) {
          if (/^#{1,3}\s/.test(line)) { flush(); heading = line.replace(/^#+\s*/, ""); }
          buf.push(line);
        }
        flush();
      }
    }
  }
  await walk(dir);
  if (dir === path.join(process.cwd(), "knowledge")) cache = out;
  return out;
}

const STOP = new Set("the a an and or of to in for on is it with how what do does can my her his i you be are".split(" "));

/** Simple keyword (TF-style) search. */
export function searchChunks(chunks: KnowledgeChunk[], query: string, k = 3) {
  const terms = query.toLowerCase().split(/[^a-z0-9]+/).filter((t) => t.length > 2 && !STOP.has(t));
  if (!terms.length) return [];
  return chunks
    .map((c) => {
      const hay = (c.heading + " " + c.text).toLowerCase();
      const score = terms.reduce((s, t) => s + (hay.split(t).length - 1) + (c.heading.toLowerCase().includes(t) ? 3 : 0), 0);
      return { ...c, score };
    })
    .filter((c) => c.score > 0)
    .sort((a, b) => b.score - a.score)
    .slice(0, k)
    .map((c) => ({ file: c.file, heading: c.heading, excerpt: c.text.slice(0, 1200), score: c.score }));
}

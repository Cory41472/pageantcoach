/**
 * Phase 0 — model test harness.
 *
 *   npm run phase0
 *
 * Runs only if HIGGSFIELD_API_KEY is set; otherwise writes "skipped: no key" to reports/phase0.md.
 * Same three tests, same references, same shot plan — Happy Wan first, then MAGI-2:
 *   T1  Does the engine accept a real human face reference?
 *   T2  Sequined gown with a train on the character sheet, seen from the back during the runway turn.
 *   T3  Crowd realism in a 20 s runway shot (crowd not moving in unison).
 * Every render is scored by the review agent (lib/review.ts). Request, response, cost and output URL are
 * logged for each (GenerationLog + reports/phase0.json).
 *
 * HARD SPEND CAP: enforced by lib/spend.ts in the DB (6 videos, 3 per engine, 20 images). Each paid
 * generation is attempted at most once here (no retries), so the harness can never exceed 3 per engine.
 * Seedance is only touched if BOTH engines reject the face reference, and only if a consent-verified
 * route is configured (HF_SEEDANCE_CONSENT_ROUTE); otherwise it's logged in BLOCKERS.md.
 */
import { promises as fs } from "fs";
import path from "path";
import { prisma } from "../lib/db";
import { reserveSpend, releaseSpend, notCharged, videoKeys, SpendCapError, spendStatus } from "../lib/spend";
import { generateImageCapped } from "../lib/generation";
import { higgsfieldVideoEngine } from "../lib/providers/higgsfield";
import { FaceRejectedError, EndpointUnverifiedError, type MediaRef } from "../lib/providers/types";
import { writeImagePrompt, writeVideoPrompt, type LookFacts } from "../lib/prompts";
import { finishVideo, watermarkImage } from "../lib/media";
import { reviewRender, type Review } from "../lib/review";
import { VIDEO_MODELS, type VideoEngineId } from "../config/models";

const ROOT = process.cwd();
const REPORT_DIR = path.join(ROOT, "reports");
const ENGINES: VideoEngineId[] = ["happy_wan", "magi_2"]; // cheapest-first order per the brief
const POLL_MS = 15_000;
const CEILING_MS = 15 * 60_000;

type TestId = "T1_face" | "T2_gown_back" | "T3_crowd";
interface TestResult {
  engine: VideoEngineId; test: TestId; ok: boolean; skipped?: string;
  request?: unknown; response?: unknown; requestId?: string; outputUrl?: string;
  credits?: number; costUsd?: number | null; review?: Review; objectiveMet?: boolean; note?: string; error?: string;
}

const FACTS: LookFacts = {
  contestant: { firstName: "Test contestant", age: 24, isMinor: false },
  dress: { label: "Phase 0 gown", category: "evening_gown", description: "fitted champagne gown covered in dense silver sequins, with a long chapel train" },
  details: ["hair in soft Hollywood waves", "classic glam makeup", "drop earrings"],
  venue: { kind: "default", description: "state-pageant performing-arts stage with a T-runway, truss lighting, follow spot, judges' table and a packed theater" },
  sound: "crowd",
};

const TESTS: { id: TestId; durationS: number; focus: string }[] = [
  { id: "T1_face", durationS: 5, focus: "Short test of the opening walk toward camera; the goal is only to see whether the real-face reference is accepted and the face holds." },
  { id: "T2_gown_back", durationS: 20, focus: "Key shot: at 12–16 s the half turn must clearly show the BACK of the sequined gown and the full train." },
  { id: "T3_crowd", durationS: 20, focus: "Crowd realism: audience members react individually (staggered applause, varied heads and hands), never in unison." },
];

async function loadRefs(): Promise<{ face: MediaRef[]; real: boolean }> {
  const dir = path.join(ROOT, "test-assets");
  const files = await fs.readdir(dir).catch(() => [] as string[]);
  const imgs = files.filter((f) => /\.(jpe?g|png|webp)$/i.test(f)).slice(0, 3);
  if (imgs.length) {
    return {
      real: true,
      face: await Promise.all(imgs.map(async (f) => ({ buf: await fs.readFile(path.join(dir, f)), contentType: f.endsWith(".png") ? "image/png" : f.endsWith(".webp") ? "image/webp" : "image/jpeg", label: f }))),
    };
  }
  // No test photos: generate a NON-REAL portrait (counts against the image cap) and note it.
  const prompt = await writeImagePrompt("face_lock", { ...FACTS, contestant: { ...FACTS.contestant, firstName: "a fictional adult woman (not a real person)" } });
  const res = await generateImageCapped({ prompt, refs: [], aspectRatio: "3:4", purpose: "phase0" }, "phase0:synthetic-portrait");
  return { real: false, face: [{ buf: res.image, contentType: res.contentType, label: "synthetic-portrait" }] };
}

async function buildCharacterSheet(face: MediaRef[]): Promise<MediaRef> {
  const prompt = await writeImagePrompt("character_sheet", FACTS);
  const res = await generateImageCapped({ prompt, refs: face, aspectRatio: "16:9", purpose: "character_sheet" }, "phase0:character-sheet");
  return { buf: await watermarkImage(res.image), contentType: "image/jpeg", label: "character-sheet" };
}

async function buildVenuePlate(): Promise<MediaRef> {
  const prompt = await writeImagePrompt("venue_plate", FACTS);
  const res = await generateImageCapped({ prompt, refs: [], aspectRatio: "16:9", purpose: "venue_plate" }, "phase0:venue-plate");
  return { buf: res.image, contentType: res.contentType, label: "venue-plate" };
}

async function runOne(engine: VideoEngineId, test: (typeof TESTS)[number], sheet: MediaRef, venue: MediaRef): Promise<TestResult> {
  const eng = higgsfieldVideoEngine(engine);
  const { prompt } = await writeVideoPrompt(engine, FACTS, `Phase 0 ${test.id}: ${test.focus}`);
  try {
    await reserveSpend(videoKeys(engine)); // throws SpendCapError when the cap is reached
  } catch (e) {
    if (e instanceof SpendCapError) return { engine, test: test.id, ok: false, skipped: e.message };
    throw e;
  }
  let sub;
  try {
    sub = await eng.submit({ prompt, refs: [sheet, venue], durationS: test.durationS, aspectRatio: "16:9", generateAudio: VIDEO_MODELS[engine].nativeAudio });
  } catch (e) {
    if (notCharged(e)) await releaseSpend(videoKeys(engine));
    const r: TestResult = { engine, test: test.id, ok: false, error: (e as Error).message };
    await prisma.generationLog.create({ data: { kind: "video", engine, context: `phase0:${test.id}`, ok: false, request: { durationS: test.durationS, promptChars: prompt.length }, response: { error: r.error } } });
    if (e instanceof FaceRejectedError) r.note = "face_rejected";
    if (e instanceof EndpointUnverifiedError) r.note = "endpoint_unverified";
    return r;
  }
  const t0 = Date.now();
  let poll = await eng.poll(sub.requestId);
  while (!["completed", "failed", "nsfw", "canceled"].includes(poll.status) && Date.now() - t0 < CEILING_MS) {
    await new Promise((res) => setTimeout(res, POLL_MS));
    poll = await eng.poll(sub.requestId);
  }
  const base: TestResult = { engine, test: test.id, ok: false, request: sub.raw, requestId: sub.requestId, credits: sub.credits, costUsd: sub.costUsd ?? null, response: poll.raw, outputUrl: poll.videoUrl };
  await prisma.generationLog.create({ data: { kind: "video", engine, context: `phase0:${test.id}`, ok: poll.status === "completed", request: sub.raw as object, response: (poll.raw ?? {}) as object, costUsd: sub.costUsd ?? null, outputUrl: poll.videoUrl ?? null } });
  if (poll.status !== "completed" || !poll.videoUrl) {
    return { ...base, error: poll.status === "nsfw" ? "moderation refusal (nsfw status)" : `ended ${poll.status} ${poll.error ?? ""}${Date.now() - t0 >= CEILING_MS ? " (15-minute ceiling)" : ""}`, note: poll.status === "nsfw" ? "face_rejected" : undefined };
  }
  const raw = await eng.download(poll.videoUrl);
  const video = await finishVideo({ video: raw, sound: "none", useNativeAudio: VIDEO_MODELS[engine].nativeAudio });
  await fs.writeFile(path.join(REPORT_DIR, `${engine}-${test.id}.mp4`), video);
  const review = await reviewRender({ video, characterSheet: sheet.buf, lookSummary: `${FACTS.dress!.description}; ${FACTS.details.join(", ")}`, context: `phase0:${engine}:${test.id}` });
  const key = test.id === "T1_face" ? "face_match" : test.id === "T2_gown_back" ? "gown_match" : "crowd_desync";
  const objectiveMet = review.items.find((i) => i.id === key)?.status === "met";
  return { ...base, ok: true, review, objectiveMet };
}

function summarize(results: TestResult[]) {
  return ENGINES.map((engine) => {
    const rs = results.filter((r) => r.engine === engine);
    const met = rs.filter((r) => r.objectiveMet).length;
    return { engine, label: VIDEO_MODELS[engine].label, credits20s: VIDEO_MODELS[engine].credits20s, met, of: TESTS.length, faceRejected: rs.some((r) => r.note === "face_rejected"), results: rs };
  });
}

async function setDefaultEngine(engine: VideoEngineId) {
  const p = path.join(ROOT, "config", "flags.ts");
  const src = await fs.readFile(p, "utf8");
  await fs.writeFile(p, src.replace(/export const DEFAULT_VIDEO_ENGINE: VideoEngineId = "[a-z_0-9]+";/, `export const DEFAULT_VIDEO_ENGINE: VideoEngineId = "${engine}";`));
}

async function appendBlocker(text: string) {
  await fs.appendFile(path.join(ROOT, "BLOCKERS.md"), `\n- [phase0 ${new Date().toISOString()}] ${text}\n`);
}

async function main() {
  await fs.mkdir(REPORT_DIR, { recursive: true });
  const out = path.join(REPORT_DIR, "phase0.md");
  if (!process.env.HIGGSFIELD_API_KEY) {
    await fs.writeFile(out, `# Phase 0\n\nskipped: no key (HIGGSFIELD_API_KEY not set, ${new Date().toISOString()})\n`);
    console.log("Phase 0 skipped: no key");
    return;
  }
  if (process.env.MOCK_PROVIDERS === "1") throw new Error("Unset MOCK_PROVIDERS to run Phase 0 against the real API.");

  const { face, real } = await loadRefs();
  const sheet = await buildCharacterSheet(face);
  const venue = await buildVenuePlate();
  const results: TestResult[] = [];

  for (const engine of ENGINES) {
    for (const test of TESTS) {
      const prev = results.find((r) => r.engine === engine && r.note === "face_rejected");
      if (prev) { results.push({ engine, test: test.id, ok: false, skipped: "engine rejected the face reference in an earlier test; path stopped" }); continue; }
      const prevEndpoint = results.find((r) => r.engine === engine && r.note === "endpoint_unverified");
      if (prevEndpoint) { results.push({ engine, test: test.id, ok: false, skipped: prevEndpoint.error }); continue; }
      console.log(`→ ${engine} ${test.id}`);
      const r = await runOne(engine, test, sheet, venue);
      results.push(r);
      if (r.note === "face_rejected") await appendBlocker(`${VIDEO_MODELS[engine].label} rejected the ${real ? "real" : "synthetic"} face reference: ${r.error}. No consent-verified route documented in the public API; path stopped.`);
      if (r.note === "endpoint_unverified") await appendBlocker(r.error!);
      console.log(`  ${r.ok ? "rendered" : "failed"} ${r.objectiveMet ? "(objective met)" : ""} ${r.error ?? r.skipped ?? ""}`);
    }
  }

  const summary = summarize(results);
  // Default = cheapest engine meeting EVERY objective; else most objectives met (ties → cheaper).
  const byCost = [...summary].sort((a, b) => a.credits20s - b.credits20s);
  const allMet = byCost.find((s) => s.met === s.of);
  const best = allMet ?? [...byCost].sort((a, b) => b.met - a.met)[0];
  const anyRendered = results.some((r) => r.ok);
  if (anyRendered) await setDefaultEngine(best.engine);

  if (summary.every((s) => s.faceRejected)) {
    await appendBlocker(process.env.HF_SEEDANCE_CONSENT_ROUTE
      ? "Both engines rejected the face. Seedance consent-verified route is configured but must be run manually after review."
      : "Both Happy Wan and MAGI-2 rejected the face reference. Seedance would be next, but only through a documented consent-verified route, and none is documented in Higgsfield's public API. Stopped.");
  }

  await fs.writeFile(path.join(REPORT_DIR, "phase0.json"), JSON.stringify({ at: new Date().toISOString(), realFace: real, spend: await spendStatus(), summary, chosen: anyRendered ? best.engine : null }, null, 2));
  const md = [
    `# Phase 0 results (${new Date().toISOString()})`, "",
    `References: ${real ? "real test photos from ./test-assets" : "a generated, non-real portrait (no ./test-assets)"}`, "",
    "| Engine | Credits / 20 s | T1 face | T2 gown back | T3 crowd | Objectives met |", "|---|---|---|---|---|---|",
    ...summary.map((s) => `| ${s.label} | ${s.credits20s} | ${cell(s.results[0])} | ${cell(s.results[1])} | ${cell(s.results[2])} | ${s.met}/${s.of} |`), "",
    anyRendered ? `Default engine set to **${best.label}**: ${allMet ? "cheapest engine meeting every objective" : "no engine met every objective; most objectives met (ties go to the cheaper)"}.` : "No render completed; default engine left unchanged.", "",
    "Per-render details (request, response, cost, output URL, review) are in reports/phase0.json and the GenerationLog table.",
  ].join("\n");
  await fs.writeFile(out, md);
  console.log(md);
}

function cell(r?: TestResult) {
  if (!r) return "–";
  if (r.skipped) return `skipped`;
  if (!r.ok) return `failed (${(r.note ?? r.error ?? "").slice(0, 40)})`;
  return r.objectiveMet ? "met" : (r.review?.items.find((i) => i.status !== "met")?.status ?? "partly");
}

main()
  .catch(async (e) => { console.error(e); process.exitCode = 1; })
  .finally(() => prisma.$disconnect());

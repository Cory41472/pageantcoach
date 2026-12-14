import { prisma } from "./db";
import { generateImageCapped } from "./generation";
import { writeImagePrompt, type ImageStation, type LookFacts } from "./prompts";
import { saveAsset } from "./assets";
import type { MediaRef } from "./providers/types";

const ASPECT: Record<ImageStation, "3:4" | "16:9"> = { face_lock: "3:4", outfit: "3:4", character_sheet: "16:9", venue_plate: "16:9" };
const PURPOSE = { face_lock: "face_lock", outfit: "still", character_sheet: "character_sheet", venue_plate: "venue_plate" } as const;
const KIND = { face_lock: "face_lock", outfit: "still", character_sheet: "character_sheet", venue_plate: "venue_plate" } as const;

/** Runs one image station inline, recorded as a Job row for traceability. */
export async function runImageStation(opts: { userId: string; profileId?: string | null; station: ImageStation; refs: MediaRef[]; facts: LookFacts; meta?: Record<string, unknown> }) {
  const job = await prisma.job.create({ data: { userId: opts.userId, type: opts.station, status: "running", step: "generate", payload: { meta: opts.meta ?? {} } as object } });
  try {
    const prompt = await writeImagePrompt(opts.station, opts.facts);
    const res = await generateImageCapped({ prompt, refs: opts.refs, aspectRatio: ASPECT[opts.station], purpose: PURPOSE[opts.station] }, `${opts.station} job ${job.id}`);
    const asset = await saveAsset({ userId: opts.userId, profileId: opts.profileId, kind: KIND[opts.station], buf: res.image, contentType: res.contentType, meta: { ...opts.meta, jobId: job.id, prompt: prompt.slice(0, 2000) }, watermark: true });
    await prisma.job.update({ where: { id: job.id }, data: { status: "succeeded", step: "done", result: { assetId: asset.id } } });
    return asset;
  } catch (e) {
    await prisma.job.update({ where: { id: job.id }, data: { status: "failed", error: (e as Error).message } });
    throw e;
  }
}

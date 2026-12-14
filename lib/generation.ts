import { prisma } from "./db";
import { reserveSpend, releaseSpend, notCharged } from "./spend";
import { imageProvider } from "./providers";
import { isMockMode } from "../config/flags";
import type { ImageGenInput, ImageGenResult } from "./providers/types";
import { FaceRejectedError, EndpointUnverifiedError } from "./providers/types";

/**
 * Every paid image generation goes through here: spend cap reserved first (in the DB),
 * logged, and retried AT MOST once. Face/content refusals and missing endpoints are
 * never retried.
 */
export async function generateImageCapped(input: ImageGenInput, context: string): Promise<ImageGenResult> {
  const provider = imageProvider();
  let lastErr: unknown;
  for (let attempt = 1; attempt <= 2; attempt++) {
    if (!isMockMode()) await reserveSpend(["image"]);
    try {
      const res = await provider.generate(input);
      await prisma.generationLog.create({
        data: { kind: "image", engine: provider.name, context, request: { purpose: input.purpose, aspectRatio: input.aspectRatio, refs: input.refs.length, prompt: input.prompt.slice(0, 4000), attempt }, response: (res.raw ?? { requestId: res.requestId }) as object, costUsd: res.costUsd ?? null, outputUrl: res.requestId ?? null },
      });
      return res;
    } catch (e) {
      lastErr = e;
      await prisma.generationLog.create({
        data: { kind: "image", engine: provider.name, context, ok: false, request: { purpose: input.purpose, attempt }, response: { error: String((e as Error).message ?? e) } },
      });
      // Refused before anything was generated: give the cap slot back, and never retry (retrying can't succeed).
      if (notCharged(e)) {
        if (!isMockMode()) await releaseSpend(["image"]);
        throw e;
      }
    }
  }
  throw lastErr;
}

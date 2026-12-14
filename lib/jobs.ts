import { prisma } from "./db";
import { reserveSpend, releaseSpend, notCharged, videoKeys, SpendCapError } from "./spend";
import { videoEngineFor, audioProvider } from "./providers";
import { FaceRejectedError, EndpointUnverifiedError, OutOfCreditsError } from "./providers/types";
import { writeVideoPrompt, type LookFacts } from "./prompts";
import { finishVideo, hasAudioStream } from "./media";
import { saveAsset, readAsset, assetRef } from "./assets";
import { reviewRender, retryNotesFrom, type Review } from "./review";
import { isMockMode, videoEngine } from "../config/flags";
import { VIDEO_MODELS, type VideoEngineId } from "../config/models";
import { ANNOUNCER_VOICE, CROWD_SFX_PROMPT, EMCEE_LINE, EMCEE_START_S, CROWD_VOLUME, EMCEE_VOLUME } from "../config/audio";
import { lookFacts } from "./looks";

export const POLL_INTERVAL_MS = 15_000;
export const RENDER_CEILING_MS = 15 * 60_000;
const LOCK_STALE_MS = 5 * 60_000;

type Payload = {
  lookId: string; venueId: string; conversationId?: string; engine: VideoEngineId;
  attempt: number; prompt?: string; promptChars?: number; retryNotes?: string; renderId?: string; requestId?: string;
  lastReview?: Review; videoAssetId?: string; sound?: string; events?: { at: string; msg: string }[];
};

export async function enqueueRender(userId: string, p: { lookId: string; venueId: string; conversationId?: string }) {
  const engine = videoEngine();
  return prisma.job.create({
    data: { userId, type: "render", step: "prompt", payload: { ...p, engine, attempt: 1, events: [] } as object },
  });
}

/** Called by the Vercel Cron route and by job-status polling. Bounded: at most `limit` jobs, one step each. */
export async function advanceJobs(limit = 3) {
  const now = new Date();
  const due = await prisma.job.findMany({
    where: { status: { in: ["queued", "running"] }, nextRunAt: { lte: now }, OR: [{ lockedAt: null }, { lockedAt: { lt: new Date(now.getTime() - LOCK_STALE_MS) } }] },
    orderBy: { nextRunAt: "asc" },
    take: limit,
  });
  const out = [];
  for (const j of due) out.push(await advanceJob(j.id));
  return out;
}

export async function advanceJob(jobId: string) {
  // Claim the job (optimistic lock).
  const claimed = await prisma.job.updateMany({
    where: { id: jobId, status: { in: ["queued", "running"] }, OR: [{ lockedAt: null }, { lockedAt: { lt: new Date(Date.now() - LOCK_STALE_MS) } }] },
    data: { lockedAt: new Date(), status: "running" },
  });
  const job = await prisma.job.findUniqueOrThrow({ where: { id: jobId } });
  if (claimed.count === 0 || job.nextRunAt > new Date()) {
    if (claimed.count) await prisma.job.update({ where: { id: jobId }, data: { lockedAt: null } });
    return job;
  }
  try {
    if (job.type === "render") return await stepRender(job.id);
    return await prisma.job.update({ where: { id: jobId }, data: { status: "failed", error: `unknown job type ${job.type}`, lockedAt: null } });
  } catch (e) {
    const msg = e instanceof Error ? e.message : String(e);
    return prisma.job.update({ where: { id: jobId }, data: { status: "failed", error: msg, lockedAt: null } });
  }
}

async function save(jobId: string, p: Payload, data: { step?: string; status?: string; delayMs?: number; error?: string | null; deadlineAt?: Date; result?: object; event?: string }) {
  if (data.event) p.events = [...(p.events ?? []), { at: new Date().toISOString(), msg: data.event }];
  return prisma.job.update({
    where: { id: jobId },
    data: {
      payload: p as object,
      step: data.step,
      status: data.status ?? "running",
      error: data.error,
      deadlineAt: data.deadlineAt,
      result: data.result,
      nextRunAt: new Date(Date.now() + (data.delayMs ?? 0)),
      lockedAt: null,
    },
  });
}

async function postToChat(conversationId: string | undefined, blocks: object[]) {
  if (!conversationId) return;
  await prisma.message.create({ data: { conversationId, role: "assistant", blocks: blocks as object, api: [] } });
}

async function stepRender(jobId: string) {
  const job = await prisma.job.findUniqueOrThrow({ where: { id: jobId } });
  const p = job.payload as unknown as Payload;
  const look = await prisma.look.findUniqueOrThrow({ where: { id: p.lookId }, include: { profile: true } });
  const engine = videoEngineFor(p.engine);
  const cfg = VIDEO_MODELS[p.engine];
  const facts: LookFacts = await lookFacts(look.id, p.venueId);

  switch (job.step) {
    case "prompt": {
      const { prompt, chars } = await writeVideoPrompt(p.engine, facts, p.retryNotes, p.prompt);
      p.prompt = prompt; p.promptChars = chars;
      return save(jobId, p, { step: "submit", event: `Prompt written for ${cfg.label} (${chars}/${cfg.promptCap} chars, attempt ${p.attempt}).` });
    }
    case "submit": {
      if (!look.characterSheetId) throw new Error("Look has no character sheet.");
      const venue = await prisma.venue.findUniqueOrThrow({ where: { id: p.venueId } });
      const refs = [await assetRef(look.characterSheetId, "character sheet")];
      if (venue.plateAssetId) refs.push(await assetRef(venue.plateAssetId, "venue plate"));
      try {
        if (!isMockMode()) await reserveSpend(videoKeys(p.engine));
      } catch (e) {
        if (e instanceof SpendCapError) return save(jobId, p, { status: "failed", error: `spend_cap: ${e.message}`, event: e.message });
        throw e;
      }
      try {
        const res = await engine.submit({ prompt: p.prompt!, refs, durationS: 20, aspectRatio: "16:9", generateAudio: look.sound !== "none" && cfg.nativeAudio });
        const render = await prisma.render.create({ data: { jobId, lookId: look.id, venueId: venue.id, engine: p.engine, attempt: p.attempt, prompt: p.prompt!, requestId: res.requestId, costUsd: res.costUsd ?? null, status: "submitted" } });
        await prisma.generationLog.create({ data: { kind: "video", engine: p.engine, context: `render ${jobId} attempt ${p.attempt}`, request: { refs: refs.length, promptChars: p.promptChars, sound: look.sound }, response: (res.raw ?? { requestId: res.requestId }) as object, costUsd: res.costUsd ?? null } });
        p.renderId = render.id; p.requestId = res.requestId;
        return save(jobId, p, { step: "poll", delayMs: isMockMode() ? 0 : POLL_INTERVAL_MS, deadlineAt: new Date(Date.now() + RENDER_CEILING_MS), event: `Submitted to ${cfg.label}.` });
      } catch (e) {
        if (notCharged(e) && !isMockMode()) await releaseSpend(videoKeys(p.engine));
        if (e instanceof OutOfCreditsError) {
          await postToChat(p.conversationId, [{ type: "text", text: "I couldn't start the video: the video service account is out of credits. Nothing was charged. Once credits are added I can start it again." }]);
          return save(jobId, p, { status: "failed", error: e.message, event: e.message });
        }
        if (e instanceof FaceRejectedError || e instanceof EndpointUnverifiedError) {
          await prisma.generationLog.create({ data: { kind: e instanceof FaceRejectedError ? "face_rejected" : "endpoint_unverified", engine: p.engine, ok: false, context: `render ${jobId}`, request: {}, response: { error: e.message } } });
          await postToChat(p.conversationId, [{ type: "text", text: e instanceof FaceRejectedError
            ? `I'm sorry — the video service declined to use the photo reference, so I can't make this video right now. I won't try to work around that. Your stills are still saved here.`
            : `The video service isn't fully connected yet, so I can't start this video. Nothing was charged. Your stills are still saved here.` }]);
          return save(jobId, p, { status: "failed", error: e.message, event: e.message });
        }
        throw e;
      }
    }
    case "poll": {
      const r = await engine.poll(p.requestId!);
      if (r.status === "completed" && r.videoUrl) {
        const video = await engine.download(r.videoUrl);
        const raw = await saveAsset({ userId: job.userId, profileId: look.profileId, kind: "video_raw", buf: video, contentType: "video/mp4", meta: { renderId: p.renderId } });
        await prisma.render.update({ where: { id: p.renderId! }, data: { status: "completed", videoKey: raw.storageKey } });
        p.videoAssetId = raw.id;
        return save(jobId, p, { step: "finish", event: "Render finished; adding sound and watermark." });
      }
      if (["failed", "nsfw", "canceled"].includes(r.status)) {
        await prisma.render.update({ where: { id: p.renderId! }, data: { status: r.status } });
        if (r.status === "nsfw") {
          await prisma.generationLog.create({ data: { kind: "face_rejected", engine: p.engine, ok: false, context: `render ${jobId}`, request: {}, response: (r.raw ?? {}) as object } });
          await postToChat(p.conversationId, [{ type: "text", text: "The video service's content check declined this render. I won't try to get around it. Your stills are still here." }]);
          return save(jobId, p, { status: "failed", error: "provider moderation (nsfw)", event: "Provider moderation declined the render." });
        }
        return retryOrFail(jobId, p, `the video service reported "${r.status}"`);
      }
      if (job.deadlineAt && Date.now() > job.deadlineAt.getTime()) {
        await prisma.render.update({ where: { id: p.renderId! }, data: { status: "timeout" } });
        return retryOrFail(jobId, p, "the render took longer than 15 minutes");
      }
      return save(jobId, p, { step: "poll", delayMs: POLL_INTERVAL_MS });
    }
    case "finish": {
      const { buf: video } = await readAsset(p.videoAssetId!);
      const audio = audioProvider();
      let crowd: Buffer | null = null, emcee: Buffer | null = null;
      const nativeOk = cfg.nativeAudio && !isMockMode() && (await hasAudioStream(video));
      if (look.sound !== "none" && !nativeOk && audio) crowd = await audio.crowd(20, CROWD_SFX_PROMPT);
      if (look.sound === "crowd_emcee" && audio) emcee = await audio.speech(EMCEE_LINE(look.contestantNumber, look.hometown), ANNOUNCER_VOICE.id);
      const finished = await finishVideo({ video, crowd, emcee, useNativeAudio: nativeOk, sound: look.sound as "none" | "crowd" | "crowd_emcee", emceeStart: EMCEE_START_S, crowdVolume: CROWD_VOLUME, emceeVolume: EMCEE_VOLUME });
      const final = await saveAsset({ userId: job.userId, profileId: look.profileId, kind: "video", buf: finished, contentType: "video/mp4", meta: { renderId: p.renderId, engine: p.engine, sound: look.sound } });
      p.videoAssetId = final.id;
      return save(jobId, p, { step: "review", event: `Sound "${look.sound}" mixed, watermark added.` });
    }
    case "review": {
      const { buf: video } = await readAsset(p.videoAssetId!);
      const sheet = look.characterSheetId ? (await readAsset(look.characterSheetId)).buf : null;
      const review = await reviewRender({ video, characterSheet: sheet, lookSummary: facts.details.join("; ") + (facts.dress ? `; gown: ${facts.dress.label}` : ""), context: `render ${jobId} attempt ${p.attempt}` });
      await prisma.render.update({ where: { id: p.renderId! }, data: { review: review as unknown as object } });
      p.lastReview = review;
      if (review.passed) {
        await postToChat(p.conversationId, [
          { type: "text", text: `Here's ${facts.contestant.firstName}'s runway preview! Every quality check passed${review.mock ? " (mock review)" : ""}. It's private to your account and marked "AI preview".` },
          { type: "video", assetId: p.videoAssetId, review },
        ]);
        return save(jobId, p, { status: "succeeded", step: "done", result: { videoAssetId: p.videoAssetId, review }, event: "Review passed." });
      }
      return retryOrFail(jobId, p, "the quality review found problems", review);
    }
    default:
      return save(jobId, p, { status: "failed", error: `bad step ${job.step}` });
  }
}

async function retryOrFail(jobId: string, p: Payload, why: string, review?: Review) {
  if (p.attempt < 2) {
    p.attempt += 1;
    p.retryNotes = review ? retryNotesFrom(review) : `Previous render failed: ${why}. Keep the prompt, simplify the hardest moment.`;
    return save(jobId, p, { step: "prompt", event: `Attempt 1 failed (${why}); one automatic retry with an adjusted prompt.` });
  }
  const weak = review ? review.items.filter((i) => i.status !== "met").map((i) => i.label.toLowerCase()) : [];
  const blocks: object[] = [{
    type: "text",
    text: `I have to be honest: the video didn't pass our quality check twice${weak.length ? ` (it fell short on: ${weak.join(", ")})` : ` (${why})`}. ` +
      `The closest thing I can offer is to keep the stills you loved, or try a simpler version, for example fewer embellishments or a shorter train. Would you like that?`,
  }];
  if (p.videoAssetId && review) blocks.push({ type: "video", assetId: p.videoAssetId, review, caveat: "Did not pass review" });
  await postToChat(p.conversationId, blocks);
  return save(jobId, p, { status: "failed", error: `review_failed_twice: ${why}`, result: { videoAssetId: p.videoAssetId, review }, event: "Second attempt failed; user told honestly." });
}

import crypto from "crypto";
import { fetchT } from "../http";
import {
  HIGGSFIELD_API_BASE, IMAGE_MODEL, IMAGE_MODEL_REST_FALLBACK, VIDEO_MODELS, resolveEndpoint,
  type ImageModelConfig, type VideoEngineId,
} from "../../config/models";
import {
  EndpointUnverifiedError, FaceRejectedError, OutOfCreditsError, SubmitRejectedError, type ImageProvider, type MediaRef, type VideoEngine, type VideoPoll,
} from "./types";

/**
 * Higgsfield REST client (docs.higgsfield.ai, Dec 2026):
 *  - Auth: `Authorization: Key KEY_ID:KEY_SECRET`
 *  - Submit: POST /{endpoint}  → { request_id, status, status_url }
 *  - Status: GET /requests/{id}/status → completed | failed | nsfw | canceled
 *  - Upload: POST /files/generate-upload-url → presigned PUT + public_url
 *  - Estimate: POST /estimate/{endpoint} → { usd }
 */
function authHeader() {
  const k = process.env.HIGGSFIELD_API_KEY ?? "";
  const s = process.env.HIGGSFIELD_API_SECRET;
  return `Key ${s ? `${k}:${s}` : k}`;
}

async function hf(pathname: string, init: RequestInit & { json?: unknown } = {}) {
  const headers: Record<string, string> = { Authorization: authHeader(), Accept: "application/json" };
  if (init.json !== undefined) headers["Content-Type"] = "application/json";
  if (init.method === "POST" && init.json !== undefined) headers["Idempotency-Key"] = crypto.randomUUID();
  const r = await fetchT(`${HIGGSFIELD_API_BASE}/${pathname.replace(/^\//, "")}`, {
    ...init,
    headers: { ...headers, ...(init.headers as Record<string, string>) },
    body: init.json !== undefined ? JSON.stringify(init.json) : init.body,
  });
  const text = await r.text();
  let body: unknown = text;
  try { body = JSON.parse(text); } catch {}
  return { ok: r.ok, status: r.status, body: body as Record<string, unknown>, correlationId: r.headers.get("x-correlation-id") };
}

/** Upload a reference to Higgsfield's temporary storage and return its public URL. */
export async function uploadRef(ref: MediaRef): Promise<string> {
  const ct = ref.contentType === "image/jpg" ? "image/jpeg" : ref.contentType;
  const u = await hf("files/generate-upload-url", { method: "POST", json: { content_type: ct } });
  if (!u.ok) throw new Error(`upload url failed ${u.status}: ${JSON.stringify(u.body)}`);
  const { upload_url, public_url, upload_headers } = u.body as { upload_url: string; public_url: string; upload_headers: Record<string, string> };
  const put = await fetchT(upload_url, { method: "PUT", headers: upload_headers, body: new Uint8Array(ref.buf) });
  if (!put.ok) throw new Error(`upload PUT failed ${put.status}`);
  return public_url;
}

const FACE_HINT = /face|real (person|human)|celebrit|identity|likeness|portrait.*(not|refus)/i;

function classify(engine: string, status: number, body: unknown): Error {
  const detail = typeof body === "string" ? body : JSON.stringify(body);
  if ((status === 400 || status === 422) && FACE_HINT.test(detail)) return new FaceRejectedError(engine, detail);
  if ((status === 402 || status === 403) && /credit|balance|insufficient/i.test(detail)) return new OutOfCreditsError(engine, status, detail);
  if (status >= 400 && status < 500 && status !== 408 && status !== 429) return new SubmitRejectedError(engine, status, detail);
  return new Error(`${engine} HTTP ${status}: ${detail.slice(0, 500)}`);
}

export async function estimateUsd(endpoint: string, body: unknown): Promise<number | null> {
  const r = await hf(`estimate/${endpoint}`, { method: "POST", json: body });
  if (!r.ok) return null;
  const usd = Number((r.body as { usd?: string }).usd);
  return Number.isFinite(usd) ? usd : null;
}

export async function pollRequest(requestId: string): Promise<VideoPoll & { images?: { url: string }[] }> {
  const r = await hf(`requests/${requestId}/status`);
  if (!r.ok) {
    if (r.status >= 500) return { status: "in_progress", raw: r.body };
    return { status: "failed", error: `status HTTP ${r.status}`, raw: r.body };
  }
  const b = r.body as { status: VideoPoll["status"]; video?: { url: string }; images?: { url: string }[]; error?: string };
  return { status: b.status, videoUrl: b.video?.url, images: b.images, error: b.error, raw: b };
}

export function higgsfieldImageProvider(): ImageProvider {
  let model: ImageModelConfig = IMAGE_MODEL;
  let endpoint = resolveEndpoint(IMAGE_MODEL);
  if (!endpoint && process.env.HF_IMAGE_FALLBACK === "grok") {
    model = IMAGE_MODEL_REST_FALLBACK;
    endpoint = resolveEndpoint(IMAGE_MODEL_REST_FALLBACK);
  }
  return {
    name: `higgsfield:${model.label}`,
    async generate(input) {
      if (!endpoint) throw new EndpointUnverifiedError(model.label, model.restEndpointEnv);
      const image_urls = await Promise.all(input.refs.slice(0, model.maxImageRefs).map(uploadRef));
      const body: Record<string, unknown> = { prompt: input.prompt, aspect_ratio: input.aspectRatio };
      if (image_urls.length) body.image_urls = image_urls;
      if (model === IMAGE_MODEL_REST_FALLBACK) Object.assign(body, { resolution: "2k", quality: "medium" });
      else body.resolution = "2k";
      const ep = !image_urls.length && model.restEndpointNoRefs && !process.env[model.restEndpointEnv] ? model.restEndpointNoRefs : endpoint;
      const costUsd = await estimateUsd(ep, body).catch(() => null);
      const sub = await hf(ep, { method: "POST", json: body });
      if (!sub.ok) throw classify(model.label, sub.status, sub.body);
      const requestId = String((sub.body as { request_id: string }).request_id);
      // Images are quick: poll every 3 s for up to 3 minutes.
      for (let i = 0; i < 60; i++) {
        await new Promise((r) => setTimeout(r, 3000));
        const p = await pollRequest(requestId);
        if (p.status === "completed" && p.images?.[0]?.url) {
          const img = await fetchT(p.images[0].url);
          return { image: Buffer.from(await img.arrayBuffer()), contentType: img.headers.get("content-type") ?? "image/png", costUsd: costUsd ?? undefined, credits: model.creditsPerImage, requestId, raw: p.raw };
        }
        if (p.status === "nsfw") throw new FaceRejectedError(model.label, "moderation (nsfw status)");
        if (p.status === "failed" || p.status === "canceled") throw new Error(`${model.label} ${p.status}: ${p.error ?? ""}`);
      }
      throw new Error(`${model.label} timed out after 3 minutes`);
    },
  };
}

export function higgsfieldVideoEngine(id: VideoEngineId): VideoEngine {
  const config = VIDEO_MODELS[id];
  return {
    id,
    config,
    async submit(input) {
      const endpoint = resolveEndpoint(config);
      if (!endpoint) throw new EndpointUnverifiedError(config.label, config.restEndpointEnv);
      const image_urls = await Promise.all(input.refs.slice(0, config.maxImageRefs).map(uploadRef));
      const body = {
        prompt: input.prompt,
        image_urls,
        duration: input.durationS,
        resolution: config.resolution,
        aspect_ratio: input.aspectRatio,
        generate_audio: input.generateAudio,
      };
      const costUsd = await estimateUsd(endpoint, body).catch(() => null);
      const r = await hf(endpoint, { method: "POST", json: body });
      if (!r.ok) throw classify(config.label, r.status, r.body);
      return { requestId: String((r.body as { request_id: string }).request_id), raw: { request: { ...body, prompt: `[${body.prompt.length} chars]` }, response: r.body }, credits: config.credits20s, costUsd: costUsd ?? undefined };
    },
    async poll(requestId) {
      return pollRequest(requestId);
    },
    async download(url) {
      const r = await fetchT(url, {}, 120_000);
      if (!r.ok) throw new Error(`download ${r.status}`);
      return Buffer.from(await r.arrayBuffer());
    },
  };
}

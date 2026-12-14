/**
 * Every generation model ID used by PageantCoach lives here. Nothing else in the
 * codebase may hard-code a model ID.
 *
 * Sources (looked up 2026-12-14, see DECISIONS.md):
 *  - `platformId`: Higgsfield's own model catalog (models_explore), the IDs Higgsfield
 *    uses for these models. Credit prices come from Higgsfield's estimate tool.
 *  - `restEndpoint`: the endpoint ID from the public REST docs (docs.higgsfield.ai).
 *    Happy Wan, MAGI-2 and Nano Banana Pro are NOT listed in the public REST catalog
 *    yet, so their REST endpoint is left null rather than guessed. Set the matching
 *    env var (shown in `restEndpointEnv`) once Higgsfield's console shows the endpoint
 *    for your account. Until then the real provider refuses that model with a clear
 *    error (logged in BLOCKERS.md) instead of calling a made-up URL.
 */

/** LLM for the coach, prompt writers and review agent, served through OpenRouter. Slug from openrouter.ai/anthropic. */
export const DEFAULT_LLM_MODEL = "anthropic/claude-opus-5.5";
export const LLM_MODEL = () => process.env.OPENROUTER_MODEL || DEFAULT_LLM_MODEL;
export const OPENROUTER_API_BASE = "https://openrouter.ai/api/v1";

export const HIGGSFIELD_API_BASE = "https://api.higgsfield.ai";

export type VideoEngineId = "happy_wan" | "magi_2" | "seedance";

export interface VideoModelConfig {
  engine: VideoEngineId;
  label: string;
  platformId: string;
  restEndpoint: string | null;
  restEndpointEnv: string;
  /** Skill folder in ./skills used to write this engine's prompt. */
  skill: "happydirector-v1" | "magicut-v1" | "shotcaller-v2";
  promptCap: number;
  /** Extra characters Higgsfield adds per @imageN tag (happydirector rule). */
  extraCharsPerImageTag: number;
  maxImageRefs: number;
  resolution: "720p" | "1080p";
  /** Engine generates its own crowd sound. */
  nativeAudio: boolean;
  /** Higgsfield credits for a 20 s clip at `resolution` (estimate tool, 2026-12-14). */
  credits20s: number;
}

export const VIDEO_MODELS: Record<VideoEngineId, VideoModelConfig> = {
  happy_wan: {
    engine: "happy_wan",
    label: "Happy Wan",
    platformId: "happy_wan",
    restEndpoint: null,
    restEndpointEnv: "HF_ENDPOINT_HAPPY_WAN",
    skill: "happydirector-v1",
    promptCap: 20000,
    extraCharsPerImageTag: 12,
    maxImageRefs: 50,
    resolution: "720p",
    nativeAudio: true,
    credits20s: 40, // 80 at 1080p
  },
  magi_2: {
    engine: "magi_2",
    label: "MAGI-2",
    platformId: "magi_2",
    restEndpoint: null,
    restEndpointEnv: "HF_ENDPOINT_MAGI_2",
    skill: "magicut-v1",
    promptCap: 15000,
    extraCharsPerImageTag: 0,
    maxImageRefs: 10,
    resolution: "1080p", // only resolution MAGI-2 offers
    nativeAudio: true,
    credits20s: 50,
  },
  seedance: {
    engine: "seedance",
    label: "Seedance 2.5",
    platformId: "seedance_2_5",
    restEndpoint: "bytedance/seedance-2.5/reference-to-video",
    restEndpointEnv: "HF_ENDPOINT_SEEDANCE",
    skill: "shotcaller-v2",
    promptCap: 20000,
    extraCharsPerImageTag: 0,
    maxImageRefs: 30,
    resolution: "720p",
    nativeAudio: true,
    credits20s: 140, // 320 at 1080p
  },
};

export interface ImageModelConfig {
  label: string;
  platformId: string;
  restEndpoint: string | null;
  restEndpointEnv: string;
  maxImageRefs: number;
  creditsPerImage: number;
}

/** Character stills (face lock, outfit builds, character sheets) and venue plates. */
export const IMAGE_MODEL: ImageModelConfig = {
  label: "Nano Banana Pro",
  platformId: "nano_banana_pro",
  restEndpoint: null,
  restEndpointEnv: "HF_ENDPOINT_NANO_BANANA_PRO",
  maxImageRefs: 14,
  creditsPerImage: 2, // 2k
};

/**
 * Documented REST image model with reference-image editing, used only if
 * HF_IMAGE_FALLBACK=grok is set while Nano Banana Pro has no REST endpoint.
 */
export const IMAGE_MODEL_REST_FALLBACK: ImageModelConfig = {
  label: "Grok Image 2.0",
  platformId: "xai/grok-imagine-image-2.0",
  restEndpoint: "xai/grok-imagine-image-2.0",
  restEndpointEnv: "HF_ENDPOINT_GROK_IMAGE",
  maxImageRefs: 10,
  creditsPerImage: 2,
};

export function resolveEndpoint(m: { restEndpoint: string | null; restEndpointEnv: string }): string | null {
  return process.env[m.restEndpointEnv] || m.restEndpoint;
}

export const ELEVENLABS_API_BASE = "https://api.elevenlabs.io";
export const ELEVENLABS_TTS_MODEL = "eleven_multilingual_v2";

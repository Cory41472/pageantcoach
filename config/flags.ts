import type { VideoEngineId } from "./models";

/**
 * Default video engine. Phase 0 sets this; until it runs with a real key it stays on
 * Happy Wan as the brief requires. Override with VIDEO_ENGINE.
 */
export const DEFAULT_VIDEO_ENGINE: VideoEngineId = "happy_wan";

export function videoEngine(): VideoEngineId {
  const e = process.env.VIDEO_ENGINE as VideoEngineId | undefined;
  if (e === "seedance" && !flags.seedanceEnabled()) return DEFAULT_VIDEO_ENGINE;
  return e && ["happy_wan", "magi_2", "seedance"].includes(e) ? e : DEFAULT_VIDEO_ENGINE;
}

const on = (v: string | undefined, dflt = false) => (v === undefined ? dflt : ["1", "true", "yes", "on"].includes(v.toLowerCase()));

export const flags = {
  /** Phase 2 runway-video pipeline. Off by default in production; on in mock mode. */
  videoPipeline: () => on(process.env.FEATURE_VIDEO, isMockMode()),
  /** Seedance is a last-resort fallback and needs its own flag. */
  seedanceEnabled: () => on(process.env.FEATURE_SEEDANCE, false),
  /** Royalty-free music bed (off unless the user asks). */
  music: () => on(process.env.FEATURE_MUSIC, false),
};

/** Mock mode = no Higgsfield key. Placeholder media from /public/mock is used. */
export function isMockMode(): boolean {
  return !process.env.HIGGSFIELD_API_KEY || process.env.MOCK_PROVIDERS === "1";
}

export function coachIsMock(): boolean {
  return !process.env.OPENROUTER_API_KEY || process.env.MOCK_COACH === "1";
}

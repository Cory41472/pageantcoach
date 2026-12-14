import { isMockMode } from "../../config/flags";
import type { VideoEngineId } from "../../config/models";
import { higgsfieldImageProvider, higgsfieldVideoEngine } from "./higgsfield";
import { elevenLabsProvider } from "./elevenlabs";
import { mockAudioProvider, mockImageProvider, mockVideoEngine } from "./mock";
import type { AudioProvider, ImageProvider, VideoEngine } from "./types";

export function imageProvider(): ImageProvider {
  return isMockMode() ? mockImageProvider : higgsfieldImageProvider();
}

export function videoEngineFor(id: VideoEngineId): VideoEngine {
  return isMockMode() ? mockVideoEngine(id) : higgsfieldVideoEngine(id);
}

export function hasElevenLabs() {
  return !!process.env.ELEVENLABS_API_KEY || isMockMode();
}

/** In mock mode placeholder audio is used so the full flow (incl. crowd + emcee) can be exercised. */
export function audioProvider(): AudioProvider | null {
  if (process.env.ELEVENLABS_API_KEY) return elevenLabsProvider;
  return isMockMode() ? mockAudioProvider : null;
}

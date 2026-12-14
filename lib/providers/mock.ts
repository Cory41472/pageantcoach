import { promises as fs } from "fs";
import path from "path";
import type { AudioProvider, ImageProvider, VideoEngine } from "./types";
import { VIDEO_MODELS, type VideoEngineId } from "../../config/models";

const MOCK = (f: string) => path.join(process.cwd(), "public", "mock", f);
let stillCounter = 0;

/** Placeholder provider used whenever HIGGSFIELD_API_KEY is missing. */
export const mockImageProvider: ImageProvider = {
  name: "mock-image",
  async generate(input) {
    const file =
      input.purpose === "face_lock" ? "face_lock.jpg"
      : input.purpose === "character_sheet" ? "character_sheet.jpg"
      : input.purpose === "venue_plate" ? "venue_plate.jpg"
      : `still-${(stillCounter++ % 3) + 1}.jpg`;
    return { image: await fs.readFile(MOCK(file)), contentType: "image/jpeg", credits: 0, costUsd: 0, requestId: `mock-${Date.now()}` };
  },
};

export function mockVideoEngine(id: VideoEngineId): VideoEngine {
  return {
    id,
    config: VIDEO_MODELS[id],
    async submit() { return { requestId: `mock-video-${Date.now()}`, credits: 0, costUsd: 0 }; },
    async poll() { return { status: "completed", videoUrl: "mock:runway.mp4" }; },
    async download() { return fs.readFile(MOCK("runway.mp4")); },
  };
}

export const mockAudioProvider: AudioProvider = {
  name: "mock-audio",
  async crowd() { return fs.readFile(MOCK("crowd.mp3")); },
  async speech() { return fs.readFile(MOCK("emcee.mp3")); },
};

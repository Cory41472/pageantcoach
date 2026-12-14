import type { VideoEngineId, VideoModelConfig } from "../../config/models";

export interface MediaRef { buf: Buffer; contentType: string; label?: string }

export interface ImageGenInput {
  prompt: string;
  refs: MediaRef[];
  aspectRatio: "3:4" | "1:1" | "16:9" | "2:1" | "4:3";
  purpose: "face_lock" | "still" | "character_sheet" | "venue_plate" | "phase0";
}
export interface ImageGenResult { image: Buffer; contentType: string; credits?: number; costUsd?: number; requestId?: string; raw?: unknown }

export interface ImageProvider {
  name: string;
  generate(input: ImageGenInput): Promise<ImageGenResult>;
}

export interface VideoSubmitInput {
  prompt: string;
  refs: MediaRef[];
  durationS: number;
  aspectRatio: "16:9" | "9:16";
  generateAudio: boolean;
}
export type VideoStatus = "queued" | "in_progress" | "completed" | "failed" | "nsfw" | "canceled";
export interface VideoPoll { status: VideoStatus; videoUrl?: string; error?: string; raw?: unknown }

export class FaceRejectedError extends Error {
  constructor(public engine: string, public detail: string) { super(`${engine} rejected the real-face reference: ${detail}`); }
}
/** The provider refused the request before generating anything (nothing charged): never retried. */
export class SubmitRejectedError extends Error {
  readonly notCharged = true;
  constructor(public engine: string, public status: number, public detail: string) { super(`${engine} HTTP ${status}: ${detail.slice(0, 500)}`); }
}
/** The Higgsfield account has no credits left for API generations. */
export class OutOfCreditsError extends SubmitRejectedError {}

export class EndpointUnverifiedError extends Error {
  constructor(public model: string, public envVar: string) {
    super(`${model} has no verified Higgsfield REST endpoint. Set ${envVar} to the endpoint ID shown in console.higgsfield.ai.`);
  }
}

export interface VideoEngine {
  id: VideoEngineId;
  config: VideoModelConfig;
  submit(input: VideoSubmitInput): Promise<{ requestId: string; raw?: unknown; credits?: number; costUsd?: number }>;
  poll(requestId: string): Promise<VideoPoll>;
  download(url: string): Promise<Buffer>;
}

export interface AudioProvider {
  name: string;
  crowd(durationS: number, prompt: string): Promise<Buffer>;
  speech(text: string, voiceId: string): Promise<Buffer>;
}

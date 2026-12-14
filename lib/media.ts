import { execFile } from "child_process";
import { promises as fs } from "fs";
import os from "os";
import path from "path";
import crypto from "crypto";
import { WATERMARK_TEXT } from "../config/safety";

export function ffmpegPath(): string {
  if (process.env.FFMPEG_PATH) return process.env.FFMPEG_PATH;
  try {
    // eslint-disable-next-line @typescript-eslint/no-require-imports
    const p = require("ffmpeg-static") as string | null;
    if (p) return p;
  } catch {}
  return "ffmpeg";
}

const WATERMARK_PNG = () => path.join(process.cwd(), "assets", "watermark.png");

export function runFfmpeg(args: string[], timeoutMs = 180_000): Promise<{ stdout: string; stderr: string }> {
  return new Promise((resolve, reject) => {
    execFile(/*turbopackIgnore: true*/ ffmpegPath(), ["-hide_banner", "-nostdin", "-y", ...args], { timeout: timeoutMs, maxBuffer: 64 * 1024 * 1024 }, (err, stdout, stderr) => {
      if (err) reject(Object.assign(err, { stderr }));
      else resolve({ stdout, stderr });
    });
  });
}

export async function tmpFile(ext: string) {
  const dir = path.join(os.tmpdir(), "pageantcoach");
  await fs.mkdir(dir, { recursive: true });
  return path.join(dir, `${crypto.randomBytes(8).toString("hex")}.${ext}`);
}

/**
 * Small "AI preview" watermark (assets/watermark.png, text = WATERMARK_TEXT), bottom-right,
 * 16% of the frame width. Uses overlay, not drawtext, so it works on the bundled ffmpeg build.
 * Expects the (looped) watermark PNG as input index `wmIdx`. Produces label [v].
 */
export function watermarkGraph(base: string, wmIdx: number, frameWidth: number) {
  const w = Math.max(80, Math.round(frameWidth * 0.16 / 2) * 2);
  return `[${wmIdx}:v]scale=${w}:-2[wm];[${base}][wm]overlay=x=W-w-W*0.02:y=H-h-H*0.025:shortest=1[v]`;
}

export async function probeSize(file: string): Promise<{ w: number; h: number }> {
  const r = await runFfmpeg(["-i", file, "-f", "null", "-frames:v", "1", "-"]).catch((e) => ({ stderr: String(e.stderr ?? "") }));
  const m = /Video:.*?, (\d{2,5})x(\d{2,5})/.exec(r.stderr);
  return m ? { w: +m[1], h: +m[2] } : { w: 1280, h: 720 };
}
export const WATERMARK_LABEL = WATERMARK_TEXT;

export async function watermarkImage(input: Buffer, ext = "jpg"): Promise<Buffer> {
  const i = await tmpFile(ext);
  const o = await tmpFile("jpg");
  await fs.writeFile(i, input);
  try {
    const { w } = await probeSize(i);
    await runFfmpeg(["-i", i, "-loop", "1", "-t", "1", "-i", WATERMARK_PNG(), "-filter_complex", watermarkGraph("0:v", 1, w), "-map", "[v]", "-frames:v", "1", "-q:v", "3", o]);
    return await fs.readFile(o);
  } finally {
    await Promise.all([fs.rm(i, { force: true }), fs.rm(o, { force: true })]);
  }
}

export async function probeDuration(file: string): Promise<number> {
  try {
    await runFfmpeg(["-i", file, "-f", "null", "-t", "0", "-"]);
  } catch {}
  const r = await runFfmpeg(["-i", file, "-f", "null", "-"]).catch((e) => ({ stderr: String(e.stderr ?? "") }));
  const m = /Duration: (\d+):(\d+):([\d.]+)/.exec(r.stderr);
  return m ? +m[1] * 3600 + +m[2] * 60 + +m[3] : 20;
}

/** Extract n evenly spaced frames as JPEG buffers. */
export async function extractFrames(video: Buffer, n = 8): Promise<{ t: number; jpg: Buffer }[]> {
  const v = await tmpFile("mp4");
  await fs.writeFile(v, video);
  try {
    const dur = await probeDuration(v);
    const frames: { t: number; jpg: Buffer }[] = [];
    for (let k = 0; k < n; k++) {
      const t = +((dur * (k + 0.5)) / n).toFixed(2);
      const o = await tmpFile("jpg");
      await runFfmpeg(["-ss", String(t), "-i", v, "-frames:v", "1", "-vf", "scale=768:-2", "-q:v", "4", o]);
      frames.push({ t, jpg: await fs.readFile(o) });
      await fs.rm(o, { force: true });
    }
    return frames;
  } finally {
    await fs.rm(v, { force: true });
  }
}

/**
 * Burn the watermark in and lay the sound on top.
 *  - sound "none": silent (audio stripped)
 *  - crowd: crowd bed (external buffer, or the engine's native audio if useNative)
 *  - crowd + emcee: crowd under, emcee clearly on top starting at emceeStart seconds
 */
export async function finishVideo(opts: {
  video: Buffer;
  crowd?: Buffer | null;
  emcee?: Buffer | null;
  useNativeAudio?: boolean;
  sound: "none" | "crowd" | "crowd_emcee";
  emceeStart?: number;
  crowdVolume?: number;
  emceeVolume?: number;
}): Promise<Buffer> {
  const v = await tmpFile("mp4");
  const out = await tmpFile("mp4");
  const files = [v, out];
  await fs.writeFile(v, opts.video);
  const args = ["-i", v];
  let idx = 1;
  let crowdIn: string | null = null;
  let emceeIn: string | null = null;
  if (opts.sound !== "none") {
    if (opts.crowd && !opts.useNativeAudio) {
      const c = await tmpFile("mp3"); files.push(c); await fs.writeFile(c, opts.crowd);
      args.push("-i", c); crowdIn = `${idx++}:a`;
    } else if (opts.useNativeAudio) {
      crowdIn = "0:a";
    }
    if (opts.sound === "crowd_emcee" && opts.emcee) {
      const e = await tmpFile("mp3"); files.push(e); await fs.writeFile(e, opts.emcee);
      args.push("-i", e); emceeIn = `${idx++}:a`;
    }
  }
  const wmIdx = idx++;
  args.push("-loop", "1", "-t", "120", "-i", WATERMARK_PNG());
  const { w: frameW } = await probeSize(v);
  const parts = [watermarkGraph("0:v", wmIdx, frameW)];
  let amap: string | null = null;
  const cv = opts.crowdVolume ?? 0.45, ev = opts.emceeVolume ?? 1.4, delay = Math.round((opts.emceeStart ?? 3.5) * 1000);
  if (crowdIn && emceeIn) {
    parts.push(`[${crowdIn}]volume=${cv}[c]`, `[${emceeIn}]adelay=${delay}|${delay},volume=${ev}[e]`, `[c][e]amix=inputs=2:duration=first:normalize=0[a]`);
    amap = "[a]";
  } else if (crowdIn) {
    parts.push(`[${crowdIn}]volume=${Math.max(cv, 0.8)}[a]`); amap = "[a]";
  } else if (emceeIn) {
    parts.push(`[${emceeIn}]adelay=${delay}|${delay},volume=${ev}[a]`); amap = "[a]";
  }
  args.push("-filter_complex", parts.join(";"), "-map", "[v]");
  if (amap) args.push("-map", amap, "-c:a", "aac", "-b:a", "160k");
  else args.push("-an");
  args.push("-shortest");
  args.push("-c:v", "libx264", "-preset", "veryfast", "-crf", "22", "-pix_fmt", "yuv420p", "-movflags", "+faststart", out);
  try {
    await runFfmpeg(args, 300_000);
    return await fs.readFile(out);
  } catch (e) {
    // Engine had no audio stream: retry silently-crowd from external source not possible → drop audio.
    if (crowdIn === "0:a") return finishVideo({ ...opts, useNativeAudio: false, crowd: null, sound: opts.emcee ? "crowd_emcee" : "none" });
    throw e;
  } finally {
    await Promise.all(files.map((f) => fs.rm(f, { force: true })));
  }
}

export async function hasAudioStream(video: Buffer): Promise<boolean> {
  const v = await tmpFile("mp4");
  await fs.writeFile(v, video);
  const r = await runFfmpeg(["-i", v, "-f", "null", "-t", "0.1", "-"]).catch((e) => ({ stderr: String(e.stderr ?? "") }));
  await fs.rm(v, { force: true });
  return /Stream #\d+:\d+.*Audio/.test(r.stderr);
}

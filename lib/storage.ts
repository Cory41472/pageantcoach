import { promises as fs } from "fs";
import path from "path";
import crypto from "crypto";
import { fetchT } from "./http";

/**
 * Private media storage. Vercel Blob when BLOB_READ_WRITE_TOKEN is set, otherwise the
 * local filesystem (.data/, or /tmp on serverless). Media is never linked directly in
 * the UI: it is always served through /api/media/[assetId] after an ownership check.
 */
const LOCAL_ROOT = process.env.VERCEL ? "/tmp/pageantcoach-data" : path.join(process.cwd(), ".data");

const useBlob = () => !!process.env.BLOB_READ_WRITE_TOKEN;

export function newKey(prefix: string, ext: string) {
  return `${prefix}/${Date.now()}-${crypto.randomBytes(8).toString("hex")}.${ext.replace(/^\./, "")}`;
}

export async function putObject(key: string, body: Buffer, contentType: string): Promise<string> {
  if (useBlob()) {
    const { put } = await import("@vercel/blob");
    const res = await put(key, body, { access: "public", contentType, addRandomSuffix: true });
    return `blob:${res.url}`;
  }
  const file = path.join(LOCAL_ROOT, key);
  await fs.mkdir(path.dirname(file), { recursive: true });
  await fs.writeFile(file, body);
  return `local:${key}`;
}

export async function getObject(storageKey: string): Promise<Buffer> {
  if (storageKey.startsWith("blob:")) {
    const r = await fetchT(storageKey.slice(5));
    if (!r.ok) throw new Error(`blob fetch ${r.status}`);
    return Buffer.from(await r.arrayBuffer());
  }
  if (storageKey.startsWith("local:")) return fs.readFile(path.join(LOCAL_ROOT, storageKey.slice(6)));
  if (storageKey.startsWith("public:")) return fs.readFile(path.join(process.cwd(), "public", storageKey.slice(7)));
  throw new Error(`unknown storage key ${storageKey}`);
}

export function extFor(contentType: string) {
  const map: Record<string, string> = {
    "image/jpeg": "jpg", "image/png": "png", "image/webp": "webp", "image/gif": "gif",
    "video/mp4": "mp4", "video/quicktime": "mov", "video/webm": "webm", "audio/mpeg": "mp3", "audio/wav": "wav",
  };
  return map[contentType] ?? "bin";
}

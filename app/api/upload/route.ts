import { NextResponse } from "next/server";
import { prisma } from "@/lib/db";
import { requireUserId } from "@/lib/auth";
import { saveAsset } from "@/lib/assets";
import { assertCanProcessPhotos, checkWardrobe, SafetyError } from "@/lib/safety";
import { WARDROBE_CATEGORIES } from "@/config/safety";

export const runtime = "nodejs";
export const maxDuration = 60;

const KINDS = ["photo", "dress", "hair", "makeup", "venue_image", "venue_video"];
const MAX_BYTES = 25 * 1024 * 1024;

export async function POST(req: Request) {
  const userId = await requireUserId();
  if (!userId) return NextResponse.json({ error: "unauthorized" }, { status: 401 });
  const form = await req.formData();
  const kind = String(form.get("kind") ?? "");
  const category = String(form.get("category") ?? "evening_gown");
  if (!KINDS.includes(kind)) return NextResponse.json({ error: "bad kind" }, { status: 400 });
  const conv = await prisma.conversation.findFirst({ where: { userId }, orderBy: { createdAt: "desc" } });
  const profileId = (conv?.state as { profileId?: string } | null)?.profileId ?? conv?.profileId ?? null;
  if (!profileId) return NextResponse.json({ error: "Tell the coach who the video is for first." }, { status: 400 });
  const profile = await prisma.profile.findUnique({ where: { id: profileId } });
  if (!profile || profile.userId !== userId) return NextResponse.json({ error: "forbidden" }, { status: 403 });
  const files = form.getAll("files").filter((f): f is File => typeof f !== "string");
  if (!files.length) return NextResponse.json({ error: "no files" }, { status: 400 });

  try {
    // Hard safety gates at the API level (independent of the coach).
    if (kind === "photo" || kind === "hair" || kind === "makeup") await assertCanProcessPhotos(profile.id, userId);
    if (kind === "dress") {
      if (!(WARDROBE_CATEGORIES as readonly string[]).includes(category)) return NextResponse.json({ error: "bad category" }, { status: 400 });
      checkWardrobe({ isMinor: profile.isMinor, category, description: files.map((f) => f.name).join(" ") + " " + String(form.get("label") ?? "") });
    }
  } catch (e) {
    if (e instanceof SafetyError) return NextResponse.json({ error: e.message, code: e.code }, { status: 403 });
    throw e;
  }

  const out = [];
  for (const [i, f] of files.slice(0, 6).entries()) {
    if (f.size > MAX_BYTES) return NextResponse.json({ error: `${f.name} is over 25 MB` }, { status: 413 });
    const ct = f.type || "application/octet-stream";
    if (kind === "venue_video" ? !ct.startsWith("video/") : !ct.startsWith("image/")) return NextResponse.json({ error: `${f.name}: wrong file type` }, { status: 415 });
    const asset = await saveAsset({ userId, profileId: profile.id, kind, buf: Buffer.from(await f.arrayBuffer()), contentType: ct, meta: { name: f.name } });
    let dressId: string | undefined;
    let label: string | undefined;
    if (kind === "dress") {
      label = String(form.get("label") || "") || f.name.replace(/\.[^.]+$/, "").replace(/[-_]+/g, " ");
      const d = await prisma.dress.create({ data: { profileId: profile.id, assetId: asset.id, label: files.length > 1 ? `${label}${String(form.get("label") || "") ? ` ${i + 1}` : ""}` : label, category } });
      dressId = d.id; label = d.label ?? undefined;
    }
    out.push({ assetId: asset.id, kind, dressId, label });
  }
  return NextResponse.json({ uploads: out });
}

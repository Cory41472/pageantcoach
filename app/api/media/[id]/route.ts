import { prisma } from "@/lib/db";
import { requireUserId } from "@/lib/auth";
import { getObject } from "@/lib/storage";

export const runtime = "nodejs";

/** Private media: served only to the owning account. */
export async function GET(_req: Request, { params }: { params: Promise<{ id: string }> }) {
  const userId = await requireUserId();
  if (!userId) return new Response("unauthorized", { status: 401 });
  const { id } = await params;
  const a = await prisma.asset.findUnique({ where: { id } });
  if (!a || a.userId !== userId) {
    // The default venue plate is shared app content, not user media.
    const v = a ? await prisma.venue.findFirst({ where: { plateAssetId: a.id, userId: null } }) : null;
    if (!v) return new Response("not found", { status: 404 });
  }
  const buf = await getObject(a!.storageKey);
  return new Response(new Uint8Array(buf), { headers: { "Content-Type": a!.contentType, "Cache-Control": "private, max-age=3600", "X-Content-Type-Options": "nosniff" } });
}

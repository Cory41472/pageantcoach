import { NextResponse } from "next/server";
import { prisma } from "@/lib/db";
import { requireUserId } from "@/lib/auth";
import { runTurn } from "@/lib/coach";

export const runtime = "nodejs";
export const maxDuration = 300;

async function conversationFor(userId: string) {
  return (await prisma.conversation.findFirst({ where: { userId }, orderBy: { createdAt: "desc" } })) ?? prisma.conversation.create({ data: { userId } });
}

export async function GET() {
  const userId = await requireUserId();
  if (!userId) return NextResponse.json({ error: "unauthorized" }, { status: 401 });
  const conv = await conversationFor(userId);
  const messages = await prisma.message.findMany({ where: { conversationId: conv.id }, orderBy: { createdAt: "asc" }, select: { id: true, role: true, blocks: true, createdAt: true } });
  return NextResponse.json({ conversationId: conv.id, messages });
}

export async function POST(req: Request) {
  const userId = await requireUserId();
  if (!userId) return NextResponse.json({ error: "unauthorized" }, { status: 401 });
  const body = (await req.json()) as { text?: string; uploads?: { assetId: string; kind: string; dressId?: string; label?: string }[]; event?: string };
  const conv = await conversationFor(userId);
  // Uploaded asset ids must belong to this account.
  if (body.uploads?.length) {
    const n = await prisma.asset.count({ where: { id: { in: body.uploads.map((u) => u.assetId) }, userId } });
    if (n !== body.uploads.length) return NextResponse.json({ error: "forbidden" }, { status: 403 });
  }
  try {
    const { blocks } = await runTurn({ conversationId: conv.id, userId, text: body.text ?? "", uploads: body.uploads, event: body.event });
    return NextResponse.json({ blocks });
  } catch (e) {
    console.error("[chat]", e);
    return NextResponse.json({ blocks: [{ type: "text", text: "Sorry, something went wrong on my side. Please try that again." }], error: String((e as Error).message) }, { status: 500 });
  }
}

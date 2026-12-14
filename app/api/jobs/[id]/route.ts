import { NextResponse } from "next/server";
import { prisma } from "@/lib/db";
import { requireUserId } from "@/lib/auth";
import { advanceJob } from "@/lib/jobs";

export const runtime = "nodejs";
export const maxDuration = 300;

export async function GET(_req: Request, { params }: { params: Promise<{ id: string }> }) {
  const userId = await requireUserId();
  if (!userId) return NextResponse.json({ error: "unauthorized" }, { status: 401 });
  const { id } = await params;
  let job = await prisma.job.findUnique({ where: { id } });
  if (!job || job.userId !== userId) return NextResponse.json({ error: "not found" }, { status: 404 });
  if (job.status === "queued" || job.status === "running") job = await advanceJob(job.id);
  const p = job.payload as { events?: { at: string; msg: string }[]; attempt?: number };
  return NextResponse.json({ id: job.id, status: job.status, step: job.step, attempt: p.attempt ?? 1, events: p.events ?? [], error: job.error });
}

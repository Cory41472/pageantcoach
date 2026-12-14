import { NextResponse } from "next/server";
import { prisma } from "@/lib/db";
import { requireUserId } from "@/lib/auth";
import { GUARDIAN_CONSENT_TEXT } from "@/config/safety";

export const runtime = "nodejs";

/** Records guardian consent (exact text + timestamp + account id) and the photo-subject confirmation. */
export async function POST(req: Request) {
  const userId = await requireUserId();
  if (!userId) return NextResponse.json({ error: "unauthorized" }, { status: 401 });
  const { profileId, consent, confirm } = (await req.json()) as { profileId: string; consent?: boolean; confirm?: boolean };
  const profile = await prisma.profile.findUnique({ where: { id: profileId } });
  if (!profile || profile.userId !== userId) return NextResponse.json({ error: "forbidden" }, { status: 403 });
  if (!confirm) return NextResponse.json({ error: "Please confirm the photos are of you or your own child." }, { status: 400 });
  if (profile.isMinor && !consent) return NextResponse.json({ error: "Guardian consent is required for contestants under 18." }, { status: 400 });
  const at = new Date();
  if (profile.isMinor) await prisma.guardianConsent.create({ data: { profileId, userId, text: GUARDIAN_CONSENT_TEXT, checkedAt: at } });
  await prisma.profile.update({ where: { id: profileId }, data: { subjectConfirmedAt: at } });
  return NextResponse.json({ ok: true, recordedAt: at.toISOString() });
}

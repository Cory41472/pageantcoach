"use server";
import { prisma } from "@/lib/db";
import { isValidInvite, signIn, devLinksAllowed } from "@/lib/auth";
import { redirect } from "next/navigation";

export async function requestLink(formData: FormData) {
  const email = String(formData.get("email") ?? "").trim().toLowerCase();
  const code = String(formData.get("code") ?? "").trim();
  if (!/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(email)) redirect("/login?error=email");
  const existing = await prisma.user.findUnique({ where: { email } });
  if (!existing) {
    if (!isValidInvite(code)) redirect("/login?error=invite");
    await prisma.inviteGrant.create({ data: { email, code } });
  }
  await signIn("email", { email, redirect: false, redirectTo: "/" });
  redirect(`/login?sent=1${devLinksAllowed() ? `&email=${encodeURIComponent(email)}` : ""}`);
}

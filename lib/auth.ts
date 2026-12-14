import NextAuth from "next-auth";
import { PrismaAdapter } from "@auth/prisma-adapter";
import type { EmailConfig } from "next-auth/providers/email";
import { prisma } from "./db";

export function inviteCodes(): string[] {
  return (process.env.INVITE_CODES ?? "").split(",").map((c) => c.trim()).filter(Boolean);
}

export function isValidInvite(code: string) {
  const codes = inviteCodes();
  return codes.length > 0 && codes.includes(code.trim());
}

/** Dev/mock only: when no SMTP server is configured the link is stored and shown on the login page. */
export function devLinksAllowed() {
  return !process.env.EMAIL_SERVER && (process.env.NODE_ENV !== "production" || process.env.ALLOW_DEV_LOGIN_LINK === "1");
}

const emailProvider: EmailConfig = {
  id: "email",
  type: "email",
  name: "Email",
  from: process.env.EMAIL_FROM ?? "PageantCoach <no-reply@pageantcoach.local>",
  maxAge: 15 * 60,
  options: {},
  async sendVerificationRequest({ identifier, url }) {
    if (process.env.EMAIL_SERVER) {
      const nodemailer = await import("nodemailer");
      const t = nodemailer.createTransport(process.env.EMAIL_SERVER);
      await t.sendMail({
        to: identifier,
        from: process.env.EMAIL_FROM ?? "PageantCoach <no-reply@pageantcoach.local>",
        subject: "Your PageantCoach sign-in link",
        text: `Sign in to PageantCoach:\n${url}\n\nThis link expires in 15 minutes.`,
        html: `<p>Sign in to PageantCoach:</p><p><a href="${url}">Sign in</a></p><p>This link expires in 15 minutes.</p>`,
      });
      return;
    }
    if (!devLinksAllowed()) throw new Error("No EMAIL_SERVER configured.");
    await prisma.devMagicLink.create({ data: { email: identifier, url } });
    console.log(`[dev magic link] ${identifier}: ${url}`);
  },
};

export const { handlers, auth, signIn, signOut } = NextAuth({
  adapter: PrismaAdapter(prisma as never),
  session: { strategy: "jwt" },
  trustHost: true,
  secret: process.env.AUTH_SECRET ?? (process.env.NODE_ENV !== "production" ? "dev-insecure-secret-change-me" : undefined),
  providers: [emailProvider],
  pages: { signIn: "/login", verifyRequest: "/login?sent=1", error: "/login" },
  callbacks: {
    /** Invite gate: a link is only sent to existing users or emails that just redeemed a valid invite code. */
    async signIn({ user, email }) {
      const addr = (user.email ?? "").toLowerCase();
      if (email?.verificationRequest) {
        const existing = await prisma.user.findUnique({ where: { email: addr } });
        if (existing) return true;
        const grant = await prisma.inviteGrant.findFirst({ where: { email: addr, createdAt: { gt: new Date(Date.now() - 30 * 60_000) } } });
        return !!grant;
      }
      return true;
    },
    async jwt({ token, user }) {
      if (user?.id) token.uid = user.id;
      return token;
    },
    async session({ session, token }) {
      if (token.uid && session.user) (session.user as { id?: string }).id = token.uid as string;
      return session;
    },
  },
});

export async function requireUserId(): Promise<string | null> {
  const s = await auth();
  return ((s?.user as { id?: string } | undefined)?.id) ?? null;
}

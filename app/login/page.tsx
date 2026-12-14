import { prisma } from "@/lib/db";
import { devLinksAllowed } from "@/lib/auth";
import { requestLink } from "./actions";

export const dynamic = "force-dynamic";

export default async function Login({ searchParams }: { searchParams: Promise<Record<string, string | undefined>> }) {
  const sp = await searchParams;
  const devLink = sp.sent && sp.email && devLinksAllowed()
    ? await prisma.devMagicLink.findFirst({ where: { email: sp.email }, orderBy: { createdAt: "desc" } })
    : null;
  const err = sp.error === "invite" ? "That invite code isn't valid." : sp.error === "email" ? "Please enter a valid email." : sp.error ? "Sign-in failed. Request a new link." : null;
  return (
    <main className="min-h-dvh grid place-items-center px-5 bg-[var(--bg)]">
      <div className="w-full max-w-sm">
        <div className="mb-8 text-center">
          <div className="font-display text-4xl text-[var(--ink)]">PageantCoach</div>
          <p className="mt-2 text-sm text-[var(--muted)]">See the gown on stage before you buy it. Private, by invitation.</p>
        </div>
        {sp.sent ? (
          <div className="rounded-2xl border border-[var(--line)] bg-white p-6 shadow-sm">
            <h1 className="text-lg font-semibold">Check your email</h1>
            <p className="mt-1 text-sm text-[var(--muted)]">We sent you a sign-in link. It expires in 15 minutes.</p>
            {devLink && (
              <a data-testid="dev-magic-link" href={devLink.url} className="mt-5 block rounded-xl bg-[var(--ink)] px-4 py-3 text-center text-sm font-medium text-white">
                Open sign-in link (test mode: no email server)
              </a>
            )}
          </div>
        ) : (
          <form action={requestLink} className="rounded-2xl border border-[var(--line)] bg-white p-6 shadow-sm space-y-4">
            <label className="block">
              <span className="text-sm font-medium">Email</span>
              <input name="email" type="email" required autoComplete="email" className="mt-1 w-full rounded-xl border border-[var(--line)] px-3 py-2.5 outline-none focus:border-[var(--accent)]" />
            </label>
            <label className="block">
              <span className="text-sm font-medium">Invite code</span>
              <input name="code" autoComplete="off" placeholder="Not needed if you've signed in before" className="mt-1 w-full rounded-xl border border-[var(--line)] px-3 py-2.5 outline-none focus:border-[var(--accent)]" />
            </label>
            {err && <p className="text-sm text-[var(--danger)]">{err}</p>}
            <button className="w-full rounded-xl bg-[var(--ink)] px-4 py-3 text-sm font-medium text-white">Email me a sign-in link</button>
          </form>
        )}
      </div>
    </main>
  );
}

import { prisma } from "./db";
import type { LookFacts } from "./prompts";

export async function lookFacts(lookId: string, venueId?: string | null): Promise<LookFacts> {
  const look = await prisma.look.findUniqueOrThrow({ where: { id: lookId }, include: { profile: true } });
  const dress = look.dressId ? await prisma.dress.findUnique({ where: { id: look.dressId } }) : null;
  const venue = venueId ? await prisma.venue.findUnique({ where: { id: venueId } }) : null;
  const details = (look.details as { text: string }[]).map((d) => d.text);
  return {
    contestant: { firstName: look.profile.displayName ?? "the contestant", age: look.profile.age, isMinor: look.profile.isMinor },
    dress: dress ? { label: dress.label ?? "gown", category: dress.category } : undefined,
    details,
    venue: { kind: (venue?.kind as "default" | "custom") ?? "default", description: venue?.description ?? "Default state-pageant performing-arts stage with a T-runway, truss lighting, follow spot, judges' table and a packed theater." },
    sound: look.sound as LookFacts["sound"],
  };
}

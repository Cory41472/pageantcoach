import { prisma } from "./db";
import {
  ADULT_AGE, BLOCKED_FOR_MINORS_KEYWORDS, MINOR_ALLOWED_CATEGORIES, GUARDIAN_CONSENT_TEXT, type WardrobeCategory,
} from "../config/safety";

export class SafetyError extends Error {
  constructor(public code: "consent_required" | "subject_unconfirmed" | "minor_wardrobe" | "not_owner" | "adult_required", message: string) {
    super(message);
  }
}

export function isMinorAge(age: number | null | undefined) {
  return typeof age === "number" && age < ADULT_AGE;
}

/** Wardrobe gate used by BOTH the coach tools and the API routes. */
export function checkWardrobe(opts: { isMinor: boolean; category?: string | null; description?: string | null }) {
  if (!opts.isMinor) return;
  const cat = (opts.category ?? "evening_gown") as WardrobeCategory;
  if (!MINOR_ALLOWED_CATEGORIES.includes(cat)) {
    throw new SafetyError("minor_wardrobe", `The "${cat.replace("_", " ")}" category isn't available for contestants under 18. Allowed: evening gown, fun fashion, interview, talent costume.`);
  }
  const d = (opts.description ?? "").toLowerCase();
  const hit = BLOCKED_FOR_MINORS_KEYWORDS.find((k) => d.includes(k));
  if (hit) {
    throw new SafetyError("minor_wardrobe", `Swimwear and fitness wear aren't available for contestants under 18 ("${hit}"). Allowed: evening gown, fun fashion, interview, talent costume.`);
  }
}

/** Must pass before ANY photo of a profile is processed (uploaded to a model, face lock, still…). */
export async function assertCanProcessPhotos(profileId: string, userId: string) {
  const profile = await prisma.profile.findUnique({ where: { id: profileId }, include: { consents: true } });
  if (!profile || profile.userId !== userId) throw new SafetyError("not_owner", "Profile not found for this account.");
  if (!profile.subjectConfirmedAt) {
    throw new SafetyError("subject_unconfirmed", "The account holder must confirm the photos are of themselves or their own child.");
  }
  if (profile.isMinor) {
    const ok = profile.consents.some((c) => c.userId === userId && c.text === GUARDIAN_CONSENT_TEXT);
    if (!ok) throw new SafetyError("consent_required", "Guardian consent must be recorded before a minor's photos are processed.");
  }
  return profile;
}

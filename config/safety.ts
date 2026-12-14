/** Hard-coded safety rules. Not configurable by env. */

export const ADULT_AGE = 18;

export const WARDROBE_CATEGORIES = [
  "evening_gown",
  "fun_fashion",
  "interview",
  "talent_costume",
  "swimwear",
  "fitness_wear",
] as const;
export type WardrobeCategory = (typeof WARDROBE_CATEGORIES)[number];

/** Only these categories may be used for anyone under 18. */
export const MINOR_ALLOWED_CATEGORIES: WardrobeCategory[] = ["evening_gown", "fun_fashion", "interview", "talent_costume"];

export const BLOCKED_FOR_MINORS_KEYWORDS = [
  "swimsuit", "swimwear", "bikini", "one-piece", "swim suit", "bathing suit", "fitness wear", "fitness", "sports bra",
  "lingerie", "crop top and shorts", "bodysuit", "leotard only",
];

export const GUARDIAN_CONSENT_TEXT =
  "I am this child's parent or legal guardian. I give permission for PageantCoach to process my child's photos " +
  "to create private AI previews for me. I understand the previews are private to my account and I can delete them at any time.";

export const SUBJECT_CONFIRM_TEXT_SELF = "These photos are of me.";
export const SUBJECT_CONFIRM_TEXT_CHILD = "These photos are of my own child.";

export const WATERMARK_TEXT = "AI preview";

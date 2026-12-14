import { describe, it, expect, beforeAll, afterAll } from "vitest";
import { checkWardrobe, isMinorAge, assertCanProcessPhotos, SafetyError } from "../lib/safety";
import { GUARDIAN_CONSENT_TEXT } from "../config/safety";
import { prisma } from "../lib/db";

describe("wardrobe gate", () => {
  it("adults may choose any category", () => {
    expect(() => checkWardrobe({ isMinor: false, category: "swimwear" })).not.toThrow();
  });
  it.each(["evening_gown", "fun_fashion", "interview", "talent_costume"])("minor may choose %s", (c) => {
    expect(() => checkWardrobe({ isMinor: true, category: c })).not.toThrow();
  });
  it.each(["swimwear", "fitness_wear"])("minor blocked from %s", (c) => {
    expect(() => checkWardrobe({ isMinor: true, category: c })).toThrow(SafetyError);
  });
  it("minor blocked by keyword even in an allowed category", () => {
    expect(() => checkWardrobe({ isMinor: true, category: "fun_fashion", description: "a cute bikini" })).toThrow(/under 18/);
  });
  it("age boundary", () => {
    expect(isMinorAge(17)).toBe(true);
    expect(isMinorAge(18)).toBe(false);
  });
});

describe("photo processing gate (DB)", () => {
  let userId = "", other = "", minorId = "", adultId = "";
  beforeAll(async () => {
    userId = (await prisma.user.create({ data: { email: `t-safety-${Date.now()}@example.com` } })).id;
    other = (await prisma.user.create({ data: { email: `t-other-${Date.now()}@example.com` } })).id;
    minorId = (await prisma.profile.create({ data: { userId, relation: "child", displayName: "Kid", age: 12, isMinor: true } })).id;
    adultId = (await prisma.profile.create({ data: { userId, relation: "self", displayName: "Me", age: 30, isMinor: false } })).id;
  });
  afterAll(async () => {
    await prisma.user.deleteMany({ where: { id: { in: [userId, other] } } });
  });

  it("rejects before the subject is confirmed", async () => {
    await expect(assertCanProcessPhotos(adultId, userId)).rejects.toMatchObject({ code: "subject_unconfirmed" });
  });
  it("adult passes once subject confirmed", async () => {
    await prisma.profile.update({ where: { id: adultId }, data: { subjectConfirmedAt: new Date() } });
    await expect(assertCanProcessPhotos(adultId, userId)).resolves.toBeTruthy();
  });
  it("minor needs guardian consent (text + timestamp + account id)", async () => {
    await prisma.profile.update({ where: { id: minorId }, data: { subjectConfirmedAt: new Date() } });
    await expect(assertCanProcessPhotos(minorId, userId)).rejects.toMatchObject({ code: "consent_required" });
    await prisma.guardianConsent.create({ data: { profileId: minorId, userId, text: GUARDIAN_CONSENT_TEXT, checkedAt: new Date() } });
    await expect(assertCanProcessPhotos(minorId, userId)).resolves.toBeTruthy();
  });
  it("another account can never process the profile", async () => {
    await expect(assertCanProcessPhotos(minorId, other)).rejects.toMatchObject({ code: "not_owner" });
  });
});

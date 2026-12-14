import { describe, it, expect, beforeAll, afterAll } from "vitest";
import { reserveSpend, SpendCapError, videoKeys, SPEND_CAPS } from "../lib/spend";
import { prisma } from "../lib/db";

// Snapshot and restore real counters so the test never changes the session's actual spend count.
let saved: { key: string; count: number }[] = [];
beforeAll(async () => { saved = await prisma.spendCounter.findMany(); await prisma.spendCounter.deleteMany(); });
afterAll(async () => { await prisma.spendCounter.deleteMany(); if (saved.length) await prisma.spendCounter.createMany({ data: saved }); });

describe("hard spend cap", () => {
  it("caps are 6 video (3 per engine) and 20 images", () => {
    expect(SPEND_CAPS.video).toBe(6);
    expect(SPEND_CAPS["video:happy_wan"]).toBe(3);
    expect(SPEND_CAPS["video:magi_2"]).toBe(3);
    expect(SPEND_CAPS.image).toBe(20);
  });

  it("allows 3 per engine, then refuses the 4th", async () => {
    for (let i = 0; i < 3; i++) await reserveSpend(videoKeys("happy_wan"));
    await expect(reserveSpend(videoKeys("happy_wan"))).rejects.toBeInstanceOf(SpendCapError);
    const total = await prisma.spendCounter.findUnique({ where: { key: "video" } });
    expect(total?.count).toBe(3); // the refused attempt did not increment the total
  });

  it("total video cap of 6 holds across engines", async () => {
    for (let i = 0; i < 3; i++) await reserveSpend(videoKeys("magi_2"));
    await expect(reserveSpend(videoKeys("seedance"))).rejects.toBeInstanceOf(SpendCapError);
  });

  it("image cap of 20 holds under concurrency", async () => {
    const results = await Promise.allSettled(Array.from({ length: 25 }, () => reserveSpend(["image"])));
    expect(results.filter((r) => r.status === "fulfilled")).toHaveLength(20);
    expect((await prisma.spendCounter.findUnique({ where: { key: "image" } }))?.count).toBe(20);
  });
});

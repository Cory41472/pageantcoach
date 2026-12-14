import { describe, it, expect, beforeAll, afterAll } from "vitest";
import { runTool, isExplicitYes, type ToolCtx } from "../lib/tools";
import { prisma } from "../lib/db";

let userId = "", conversationId = "";
const ctx = (over: Partial<ToolCtx> = {}): ToolCtx => ({ userId, conversationId, state: {}, lastUserText: "", blocks: [], ...over });

beforeAll(async () => {
  userId = (await prisma.user.create({ data: { email: `t-tools-${Date.now()}@example.com` } })).id;
  conversationId = (await prisma.conversation.create({ data: { userId, state: {} } })).id;
});
afterAll(async () => { await prisma.user.deleteMany({ where: { id: userId } }); });

describe("isExplicitYes", () => {
  it.each(["Yes", "yes, go ahead", "Sure, do it", "OK!", "Sounds good"])("%s is a yes", (t) => expect(isExplicitYes(t)).toBe(true));
  it.each(["", "hmm", "no", "not yet", "yes but wait", "how much is it?", "don't start yet"])("%s is not a yes", (t) => expect(isExplicitYes(t)).toBe(false));
});

describe("tool handlers", () => {
  it("every call is logged", async () => {
    const c = ctx();
    await runTool("assess_change_request", { request: "make it blue" }, c);
    const log = await prisma.toolLog.findFirst({ where: { userId, tool: "assess_change_request" } });
    expect(log?.ok).toBe(true);
  });

  it("unknown tool → error, not a crash", async () => {
    const r = await runTool("nope", {}, ctx());
    expect(r.ok).toBe(false);
  });

  it("minor profile: swimwear request blocked at the coach level with a notice", async () => {
    const c = ctx();
    const p = await runTool("save_profile", { relation: "child", first_name: "Ava", age: 12 }, c);
    expect(p.ok).toBe(true);
    expect(p.output.is_minor).toBe(true);
    const r = await runTool("assess_change_request", { request: "can she wear a bikini for swimwear?" }, c);
    expect(JSON.stringify(r.output)).toMatch(/under 18/i);
    expect(c.blocks.some((b) => b.type === "notice")).toBe(true);
  });

  it("photo upload request refused before guardian consent", async () => {
    const c = ctx();
    await runTool("save_profile", { relation: "child", first_name: "Mia", age: 9 }, c);
    const r = await runTool("request_upload", { kind: "photo" }, c);
    expect(r.ok).toBe(false);
    expect(r.output.safety_block).toBeDefined();
  });

  it("add_look_detail change requires an assessed verdict", async () => {
    const c = ctx();
    await runTool("save_profile", { relation: "self", first_name: "Jo", age: 25 }, c);
    const r = await runTool("add_look_detail", { category: "change", detail: "red" }, c);
    expect(r.ok).toBe(false);
    expect(String(r.output.error)).toMatch(/assess_change_request/);
  });

  it("start_render refused without a quote and without an explicit yes", async () => {
    const c = ctx({ lastUserText: "yes" });
    await runTool("save_profile", { relation: "self", first_name: "Lee", age: 30 }, c);
    const profile = await prisma.profile.findUniqueOrThrow({ where: { id: c.state.profileId! } });
    await prisma.profile.update({ where: { id: profile.id }, data: { subjectConfirmedAt: new Date() } });
    const asset = await prisma.asset.create({ data: { userId, profileId: profile.id, kind: "dress", storageKey: "public:mock/still-1.jpg", contentType: "image/jpeg" } });
    const dress = await prisma.dress.create({ data: { profileId: profile.id, assetId: asset.id, label: "Dress 1", category: "evening_gown" } });
    const look = await prisma.look.create({ data: { profileId: profile.id, dressId: dress.id, details: {}, characterSheetId: asset.id } });

    const noQuote = await runTool("start_render", { look_id: look.id }, c);
    expect(noQuote.ok).toBe(false);
    expect(String(noQuote.output.error)).toMatch(/quote/i);

    c.state.quote = { lookId: look.id, engine: "happy_wan", credits: 40, audioCredits: 0, text: "x", quotedAt: new Date().toISOString() };
    c.lastUserText = "hmm, how long does it take?";
    const noYes = await runTool("start_render", { look_id: look.id }, c);
    expect(noYes.ok).toBe(false);
    expect(String(noYes.output.error)).toMatch(/yes/i);

    c.state.quote.quotedAt = new Date(Date.now() - 2 * 3600_000).toISOString();
    c.lastUserText = "yes go ahead";
    const stale = await runTool("start_render", { look_id: look.id }, c);
    expect(stale.ok).toBe(false);
  });
});

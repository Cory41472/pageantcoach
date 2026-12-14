import { describe, it, expect } from "vitest";
import { parseReview, retryNotesFrom, OBJECTIVES } from "../lib/review";
import { countPromptChars } from "../lib/prompts";

const allMet = { items: OBJECTIVES.map((o) => ({ id: o.id, status: "met", reason: "ok" })), summary: "fine" };

describe("review parsing", () => {
  it("parses clean JSON, all met → passed", () => {
    const r = parseReview(JSON.stringify(allMet));
    expect(r.items).toHaveLength(7);
    expect(r.passed).toBe(true);
  });

  it("tolerates code fences, prose and status aliases", () => {
    const items = allMet.items.map((i, n) => (n === 0 ? { ...i, status: "Partially met" } : n === 1 ? { ...i, status: "NOT MET" } : i));
    const r = parseReview("Here you go:\n```json\n" + JSON.stringify({ ...allMet, items }) + "\n```");
    expect(r.items[0].status).toBe("partly");
    expect(r.items[1].status).toBe("not_met");
    expect(r.passed).toBe(false);
  });

  it("missing objectives become not_met (never silently passed)", () => {
    const r = parseReview(JSON.stringify({ items: allMet.items.slice(0, 3) }));
    expect(r.items).toHaveLength(7);
    expect(r.passed).toBe(false);
    expect(r.items.filter((i) => i.status === "not_met")).toHaveLength(4);
  });

  it("garbage → all not_met, not passed", () => {
    const r = parseReview("the model said something odd");
    expect(r.passed).toBe(false);
    expect(r.items.every((i) => i.status === "not_met")).toBe(true);
  });

  it("retry notes mention each unmet objective", () => {
    const items = allMet.items.map((i) => (i.id === OBJECTIVES[4].id ? { ...i, status: "not_met", reason: "crowd claps in unison" } : i));
    const notes = retryNotesFrom(parseReview(JSON.stringify({ items })));
    expect(notes).toMatch(/unison/);
  });
});

describe("prompt cap counting", () => {
  it("adds the extra characters per @image tag", () => {
    expect(countPromptChars("abc", 12)).toBe(3);
    expect(countPromptChars("@image1 walks past @image2", 12)).toBe("@image1 walks past @image2".length + 24);
  });
});

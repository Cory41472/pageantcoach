import { describe, it, expect } from "vitest";
import { assessChangeRequest } from "../lib/feasibility";
import { FEASIBILITY_RULES } from "../config/feasibility";

describe("assess_change_request rules", () => {
  it.each([
    ["Make the dress blue", "can_do"],
    ["Can we try a sweetheart neckline?", "can_do"],
    ["Put her hair up in an updo", "can_do"],
    ["Softer makeup please", "can_do"],
    ["Add drop earrings", "can_do"],
    ["Warmer lighting", "can_do"],
  ])("%s → %s", (req, verdict) => {
    expect(assessChangeRequest(req).verdict).toBe(verdict);
  });

  it("red + longer train → can_do_with_limits, still first", () => {
    const a = assessChangeRequest("Make it red with a longer train");
    expect(a.verdict).toBe("can_do_with_limits");
    expect(a.still_first).toBe(true);
    expect(a.matched_rules).toContain("long_train");
    expect(a.what_to_expect.length).toBeGreaterThan(10);
  });

  it.each(["heavy rhinestones all over", "a sheer overlay", "add a cape", "big voluminous hair"])("%s → can_do_with_limits", (req) => {
    expect(assessChangeRequest(req).verdict).toBe("can_do_with_limits");
  });

  it("twirl → not_yet with half-turn alternative", () => {
    const a = assessChangeRequest("Can she twirl?");
    expect(a.verdict).toBe("not_yet");
    expect(`${a.what_to_expect} ${a.alternative}`).toMatch(/half turn/i);
  });

  it("sash text → not_yet, blank sash offered", () => {
    const a = assessChangeRequest("Put 'Miss Texas' on her sash");
    expect(a.verdict).toBe("not_yet");
    expect(`${a.what_to_expect} ${a.alternative}`).toMatch(/blank sash/i);
  });

  it("two contestants and real audience members → not_yet", () => {
    expect(assessChangeRequest("Put her sister on stage too, two contestants").verdict).toBe("not_yet");
    expect(assessChangeRequest("Put grandma in the audience").verdict).toBe("not_yet");
  });

  it("most restrictive verdict wins when several rules match", () => {
    expect(assessChangeRequest("Make it gold and have her spin").verdict).toBe("not_yet");
  });

  it("what to expect stays at 1–2 sentences", () => {
    const a = assessChangeRequest("red, long train, cape, rhinestones and sheer sleeves");
    expect(a.what_to_expect.split(/(?<=[.!?])\s+/).length).toBeLessThanOrEqual(2);
  });

  it("rules are editable data (custom rule set)", () => {
    const custom = [{ ...FEASIBILITY_RULES.find((r) => r.id === "color")!, verdict: "not_yet" as const }];
    expect(assessChangeRequest("make it green", custom).verdict).toBe("not_yet");
  });
});

import { FEASIBILITY_RULES, UNKNOWN_REQUEST_EXPECT, type Verdict, type FeasibilityRule } from "../config/feasibility";

export interface Assessment {
  verdict: Verdict;
  what_to_expect: string;
  alternative?: string;
  still_first: boolean;
  matched_rules: string[];
}

const rank: Record<Verdict, number> = { can_do: 0, can_do_with_limits: 1, not_yet: 2 };

function matches(text: string, rule: FeasibilityRule) {
  return rule.match.some((m) => {
    const esc = m.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
    return new RegExp(`(^|[^a-z])${esc}([^a-z]|$)`, "i").test(text);
  });
}

export function assessChangeRequest(request: string, rules: FeasibilityRule[] = FEASIBILITY_RULES): Assessment {
  const text = request.toLowerCase();
  let hits = rules.filter((r) => matches(text, r));
  // "longer train" shouldn't also count as a generic hit of a broader rule with the same id family.
  hits = hits.filter((r, i) => hits.findIndex((h) => h.id === r.id) === i);
  if (hits.length === 0) {
    return { verdict: "can_do_with_limits", what_to_expect: UNKNOWN_REQUEST_EXPECT, still_first: true, matched_rules: [] };
  }
  const worst = hits.reduce((a, b) => (rank[b.verdict] > rank[a.verdict] ? b : a)).verdict;
  const ordered = [...hits].sort((a, b) => rank[b.verdict] - rank[a.verdict]);
  const STILL = /\s*(I'll show you a still first|A still comes first)\.?$/i;
  const notYet = ordered.find((r) => r.verdict === "not_yet");
  const limits = ordered.filter((r) => r.verdict === "can_do_with_limits");
  let expect: string;
  if (notYet) {
    expect = `${notYet.expect}${notYet.alternative ? ` I can offer ${notYet.alternative} instead.` : ""}`;
  } else if (limits.length) {
    const others = limits.slice(1).map((r) => r.id.replace(/_/g, " "));
    expect = limits[0].expect.replace(STILL, "") +
      (others.length ? ` The ${others.join(", ")} may also simplify in motion, so I'll show you a still first.` : " I'll show you a still first.");
  } else {
    expect = ordered[0].expect;
  }
  // Hard limit: one or two sentences.
  const what_to_expect = (expect.match(/[^.!?]+[.!?]+(\s|$)/g) ?? [expect]).slice(0, 2).join("").trim();
  return {
    verdict: worst,
    what_to_expect,
    alternative: notYet?.alternative,
    still_first: ordered.some((r) => r.stillFirst) || worst !== "can_do",
    matched_rules: ordered.map((r) => r.id),
  };
}

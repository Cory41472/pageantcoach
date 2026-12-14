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
  const lines: string[] = [];
  for (const r of ordered) {
    if (r.verdict === "not_yet") lines.push(`${r.expect}${r.alternative ? ` I can offer ${r.alternative} instead.` : ""}`);
    else if (r.verdict === "can_do_with_limits") lines.push(r.expect);
  }
  if (worst === "can_do") lines.push(ordered[0].expect);
  const notYet = ordered.find((r) => r.verdict === "not_yet");
  // Keep it to one or two sentences' worth of content: first two distinct lines.
  const uniq = [...new Set(lines)].slice(0, 2);
  return {
    verdict: worst,
    what_to_expect: uniq.join(" "),
    alternative: notYet?.alternative,
    still_first: ordered.some((r) => r.stillFirst) || worst !== "can_do",
    matched_rules: ordered.map((r) => r.id),
  };
}

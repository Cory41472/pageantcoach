/**
 * Change-request feasibility rules. Edit freely: the coach's assess_change_request
 * tool reads ONLY this file. Rules are checked in order: not_yet first, then
 * can_do_with_limits, then can_do. A request touching several rules gets the most
 * restrictive verdict, and every matched "what to expect" line is returned.
 */

export type Verdict = "can_do" | "can_do_with_limits" | "not_yet";

export interface FeasibilityRule {
  id: string;
  verdict: Verdict;
  /** Lower-case keywords / phrases; a match on any one triggers the rule. */
  match: string[];
  /** One or two sentences the coach reads to the user. */
  expect: string;
  /** For not_yet: the closest thing we CAN do. */
  alternative?: string;
  /** Show a still first before any video. */
  stillFirst?: boolean;
}

export const FEASIBILITY_RULES: FeasibilityRule[] = [
  // ---- not_yet ----
  {
    id: "spin",
    verdict: "not_yet",
    match: ["twirl", "spin", "full turn", "360", "pirouette", "spinning", "twirling"],
    expect: "Full spins and twirls aren't reliable yet: the gown and face tend to warp mid-turn.",
    alternative: "a graceful half turn at the end of the runway that shows off the back of the gown",
  },
  {
    id: "sash_text",
    verdict: "not_yet",
    match: ["sash text", "sash that says", "sash saying", "banner", "name on the sash", "title on the sash", "write on the sash", "readable sash", "sash with her name", "sash with his name", "sash with my name", "sign that says", "on her sash", "on his sash", "on the sash", "on my sash", "sash reading", "sash says", "sash read"],
    expect: "Readable words on a sash or banner usually come out garbled in video.",
    alternative: "a blank sash, with the text added cleanly afterwards",
  },
  {
    id: "real_audience",
    verdict: "not_yet",
    match: ["my mom in the audience", "my dad in the audience", "grandma in the audience", "put my family", "real audience", "specific person in the crowd", "my friend in the crowd", "in the audience"],
    expect: "We can't place specific real people in the audience; the crowd is always made up.",
    alternative: "a packed, cheering crowd of generic audience members",
  },
  {
    id: "multi_contestant",
    verdict: "not_yet",
    match: ["two contestants", "other contestants", "with her sister", "with my sister", "both of them", "group walk", "together on stage", "with another girl", "with another contestant", "more than one contestant"],
    expect: "Only one contestant can be on stage per video for now, so faces stay accurate.",
    alternative: "a separate video for each contestant",
  },
  // ---- can_do_with_limits ----
  {
    id: "beading",
    verdict: "can_do_with_limits",
    match: ["beading", "beaded", "rhinestone", "rhinestones", "crystals", "sequins", "sequined", "sparkle all over", "embellish"],
    expect: "Heavy beading and rhinestones look great in stills but can blur or simplify while walking. I'll show you a still first.",
    stillFirst: true,
  },
  {
    id: "long_train",
    verdict: "can_do_with_limits",
    match: ["longer train", "long train", "cathedral train", "chapel train", "very long train", "dramatic train", "train"],
    expect: "A very long train is possible, but it can shorten or flatten as she moves. I'll show you a still first.",
    stillFirst: true,
  },
  {
    id: "sheer",
    verdict: "can_do_with_limits",
    match: ["sheer", "illusion", "see-through", "mesh", "tulle overlay"],
    expect: "Sheer fabric can render more opaque or more uneven than in real life, especially in motion. A still comes first.",
    stillFirst: true,
  },
  {
    id: "cape",
    verdict: "can_do_with_limits",
    match: ["cape", "capelet", "watteau", "flowing panels"],
    expect: "Capes can move a bit stiffly or merge with the train in video. I'll show you a still first.",
    stillFirst: true,
  },
  {
    id: "big_hair",
    verdict: "can_do_with_limits",
    match: ["big hair", "voluminous", "volume", "teased", "huge curls", "big curls"],
    expect: "Very full hair can soften or lose some volume in motion. I'll show you a still first.",
    stillFirst: true,
  },
  // ---- can_do ----
  {
    id: "color",
    verdict: "can_do",
    match: ["red", "blue", "pink", "white", "black", "gold", "silver", "emerald", "green", "purple", "lavender", "navy", "ivory", "champagne", "yellow", "orange", "coral", "teal", "color", "colour"],
    expect: "Color changes come through well in stills and video.",
  },
  { id: "neckline", verdict: "can_do", match: ["neckline", "sweetheart", "v-neck", "halter", "off the shoulder", "off-shoulder", "high neck", "boat neck", "one shoulder", "square neck"], expect: "Neckline changes are reliable." },
  { id: "sleeves", verdict: "can_do", match: ["sleeve", "sleeves", "sleeveless", "long sleeves", "cap sleeve", "strapless", "straps"], expect: "Sleeve changes are reliable." },
  { id: "hair_style", verdict: "can_do", match: ["hair up", "hair down", "updo", "ponytail", "bun", "curls", "waves", "straight hair", "braid", "half up", "hairstyle", "hair"], expect: "Hair styling changes work well; the face stays locked." },
  { id: "makeup", verdict: "can_do", match: ["makeup", "lipstick", "lip color", "eyeshadow", "smoky eye", "natural look", "glam", "blush", "lashes"], expect: "Makeup looks come through clearly in close-ups." },
  { id: "jewelry", verdict: "can_do", match: ["earrings", "necklace", "jewelry", "jewellery", "bracelet", "crown", "tiara", "ring"], expect: "Jewelry is fine; very small pieces may soften in wide shots." },
  { id: "venue", verdict: "can_do", match: ["venue", "stage", "theater", "theatre", "ballroom", "auditorium", "different stage"], expect: "Venue swaps are straightforward." },
  { id: "lighting", verdict: "can_do", match: ["lighting", "spotlight", "warmer light", "cooler light", "darker", "brighter", "mood"], expect: "Lighting mood changes are reliable." },
];

export const UNKNOWN_REQUEST_EXPECT =
  "That's a new one for me. I'll try it in a still first so you can judge it before any video.";

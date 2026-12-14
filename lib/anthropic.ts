import Anthropic from "@anthropic-ai/sdk";
import { ANTHROPIC_MODEL } from "../config/models";

let client: Anthropic | null = null;
export function anthropic(): Anthropic {
  if (!client) client = new Anthropic({ timeout: 60_000, maxRetries: 1 });
  return client;
}

/** Server-side refusal fallback (recommended default for claude-opus-5-5). */
export const FALLBACK_BETA = "server-side-fallback-2026-07-01";

export function textOf(content: Anthropic.Beta.BetaContentBlock[] | Anthropic.ContentBlock[]): string {
  return (content as { type: string; text?: string }[]).filter((b) => b.type === "text").map((b) => b.text ?? "").join("\n").trim();
}

/** One-shot generation (prompt writing). Streams so long outputs don't hit HTTP timeouts. */
export async function generateText(opts: { system: string; user: string | Anthropic.Beta.BetaContentBlockParam[]; maxTokens?: number; effort?: "low" | "medium" | "high"; timeoutMs?: number }) {
  const stream = anthropic().beta.messages.stream(
    {
      model: ANTHROPIC_MODEL,
      max_tokens: opts.maxTokens ?? 32000,
      betas: [FALLBACK_BETA],
      fallbacks: "default",
      output_config: { effort: opts.effort ?? "high" },
      system: [{ type: "text", text: opts.system, cache_control: { type: "ephemeral" } }],
      messages: [{ role: "user", content: opts.user }],
    },
    { timeout: opts.timeoutMs ?? 180_000 },
  );
  const msg = await stream.finalMessage();
  if (msg.stop_reason === "refusal") throw new Error("The model declined this request.");
  return textOf(msg.content);
}

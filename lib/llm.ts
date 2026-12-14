import { fetchT } from "./http";
import { LLM_MODEL, OPENROUTER_API_BASE } from "../config/models";

/**
 * OpenRouter client (OpenAI-compatible Chat Completions, POST {base}/chat/completions).
 * Used by the coach (tool calling), the prompt writers and the review agent (vision + JSON schema).
 * Docs (Dec 2026): Bearer auth; optional HTTP-Referer / X-Title headers; tools as
 * {type:"function", function:{name, description, parameters}}; tool results as {role:"tool", tool_call_id};
 * reasoning via {reasoning:{effort}}; reasoning_details passed back unchanged with tool calls.
 */

export type Effort = "low" | "medium" | "high";

export type ContentPart =
  | { type: "text"; text: string }
  | { type: "image_url"; image_url: { url: string; detail?: "auto" | "low" | "high" } };

export interface ToolCall { id: string; type: "function"; function: { name: string; arguments: string } }

export type ChatMessage =
  | { role: "system"; content: string }
  | { role: "user"; content: string | ContentPart[] }
  | { role: "assistant"; content: string | null; tool_calls?: ToolCall[]; reasoning?: string | null; reasoning_details?: unknown[] }
  | { role: "tool"; tool_call_id: string; content: string };

export interface ToolDef { name: string; description: string; input_schema: Record<string, unknown> }

export interface ChatRequest {
  messages: ChatMessage[];
  tools?: ToolDef[];
  maxTokens?: number;
  effort?: Effort;
  jsonSchema?: { name: string; schema: Record<string, unknown> };
  timeoutMs?: number;
}

export interface ChatResult {
  message: Extract<ChatMessage, { role: "assistant" }>;
  finishReason: string;
  model?: string;
  usage?: unknown;
}

export class LlmError extends Error {}

export function hasLlmKey() {
  return !!process.env.OPENROUTER_API_KEY;
}

export function imagePart(jpg: Buffer, mime = "image/jpeg"): ContentPart {
  return { type: "image_url", image_url: { url: `data:${mime};base64,${jpg.toString("base64")}` } };
}

export async function chat(req: ChatRequest): Promise<ChatResult> {
  const body: Record<string, unknown> = {
    model: LLM_MODEL(),
    messages: req.messages,
    max_tokens: req.maxTokens ?? 16000,
    reasoning: { effort: req.effort ?? "medium" },
  };
  if (req.tools?.length) {
    body.tools = req.tools.map((t) => ({ type: "function", function: { name: t.name, description: t.description, parameters: t.input_schema } }));
    body.tool_choice = "auto";
  }
  if (req.jsonSchema) {
    body.response_format = { type: "json_schema", json_schema: { name: req.jsonSchema.name, strict: true, schema: req.jsonSchema.schema } };
    body.provider = { require_parameters: true };
  }
  const headers: Record<string, string> = {
    Authorization: `Bearer ${process.env.OPENROUTER_API_KEY ?? ""}`,
    "Content-Type": "application/json",
    "X-Title": "PageantCoach",
  };
  if (process.env.APP_URL) headers["HTTP-Referer"] = process.env.APP_URL;

  // One retry on 429/5xx (no generation is paid twice for media here; this is text only).
  for (let attempt = 1; attempt <= 2; attempt++) {
    const r = await fetchT(`${OPENROUTER_API_BASE}/chat/completions`, { method: "POST", headers, body: JSON.stringify(body) }, req.timeoutMs ?? 120_000);
    const text = await r.text();
    if ((r.status === 429 || r.status >= 500) && attempt === 1) { await new Promise((s) => setTimeout(s, 2000)); continue; }
    if (!r.ok) throw new LlmError(`OpenRouter HTTP ${r.status}: ${text.slice(0, 500)}`);
    const json = JSON.parse(text) as { choices?: { message: ChatResult["message"]; finish_reason: string }[]; error?: { message: string }; model?: string; usage?: unknown };
    if (json.error || !json.choices?.length) throw new LlmError(`OpenRouter error: ${json.error?.message ?? "no choices"}`);
    const c = json.choices[0];
    const m = c.message;
    const message: ChatResult["message"] = { role: "assistant", content: m.content ?? null };
    if (m.tool_calls?.length) message.tool_calls = m.tool_calls;
    if (m.reasoning_details?.length) message.reasoning_details = m.reasoning_details;
    return { message, finishReason: c.finish_reason, model: json.model, usage: json.usage };
  }
  throw new LlmError("OpenRouter: retry exhausted");
}

/** One-shot generation (prompt writing). */
export async function generateText(opts: { system: string; user: string | ContentPart[]; maxTokens?: number; effort?: Effort; timeoutMs?: number }) {
  const r = await chat({
    messages: [{ role: "system", content: opts.system }, { role: "user", content: opts.user }],
    maxTokens: opts.maxTokens ?? 32000,
    effort: opts.effort ?? "high",
    timeoutMs: opts.timeoutMs ?? 180_000,
  });
  if (r.finishReason === "content_filter") throw new LlmError("The model declined this request.");
  return (r.message.content ?? "").trim();
}

import { describe, it, expect, vi, afterEach } from "vitest";
import { chat, generateText, imagePart } from "../lib/llm";
import { TOOL_DEFS } from "../lib/tools";

afterEach(() => { vi.unstubAllGlobals(); delete process.env.OPENROUTER_MODEL; });

function stubFetch(reply: unknown, status = 200) {
  const calls: { url: string; init: RequestInit }[] = [];
  vi.stubGlobal("fetch", vi.fn(async (url: string, init: RequestInit) => {
    calls.push({ url, init });
    return new Response(JSON.stringify(reply), { status });
  }));
  return calls;
}

describe("OpenRouter client", () => {
  it("sends tools in function format with bearer auth to chat/completions", async () => {
    process.env.OPENROUTER_API_KEY = "test-key";
    const calls = stubFetch({ choices: [{ finish_reason: "tool_calls", message: { role: "assistant", content: null, tool_calls: [{ id: "c1", type: "function", function: { name: "save_profile", arguments: "{\"relation\":\"child\"}" } }], reasoning_details: [{ type: "reasoning.encrypted", data: "x" }] } }] });
    const r = await chat({ messages: [{ role: "user", content: "hi" }], tools: TOOL_DEFS, effort: "medium" });
    expect(calls[0].url).toBe("https://openrouter.ai/api/v1/chat/completions");
    const h = calls[0].init.headers as Record<string, string>;
    expect(h.Authorization).toBe("Bearer test-key");
    const body = JSON.parse(String(calls[0].init.body));
    expect(body.model).toBe("anthropic/claude-opus-5.5");
    expect(body.reasoning).toEqual({ effort: "medium" });
    expect(body.tools).toHaveLength(TOOL_DEFS.length);
    expect(body.tools[0]).toMatchObject({ type: "function", function: { name: TOOL_DEFS[0].name, parameters: TOOL_DEFS[0].input_schema } });
    expect(r.message.tool_calls?.[0].function.name).toBe("save_profile");
    expect(r.message.reasoning_details).toHaveLength(1); // kept so it can be passed back unchanged
  });

  it("model is configurable with OPENROUTER_MODEL", async () => {
    process.env.OPENROUTER_MODEL = "anthropic/claude-opus-5";
    const calls = stubFetch({ choices: [{ finish_reason: "stop", message: { role: "assistant", content: "ok" } }] });
    await chat({ messages: [{ role: "user", content: "hi" }] });
    expect(JSON.parse(String(calls[0].init.body)).model).toBe("anthropic/claude-opus-5");
  });

  it("structured output uses response_format json_schema and requires the parameter", async () => {
    const calls = stubFetch({ choices: [{ finish_reason: "stop", message: { role: "assistant", content: "{}" } }] });
    await chat({ messages: [{ role: "user", content: [{ type: "text", text: "x" }, imagePart(Buffer.from("abc"))] }], jsonSchema: { name: "r", schema: { type: "object" } } });
    const body = JSON.parse(String(calls[0].init.body));
    expect(body.response_format).toMatchObject({ type: "json_schema", json_schema: { name: "r", strict: true } });
    expect(body.provider).toEqual({ require_parameters: true });
    expect(body.messages[0].content[1].image_url.url).toBe("data:image/jpeg;base64,YWJj");
  });

  it("errors are thrown, content filter is a refusal", async () => {
    stubFetch({ error: { message: "bad key" } }, 401);
    await expect(chat({ messages: [{ role: "user", content: "hi" }] })).rejects.toThrow(/401/);
    stubFetch({ choices: [{ finish_reason: "content_filter", message: { role: "assistant", content: "" } }] });
    await expect(generateText({ system: "s", user: "u" })).rejects.toThrow(/declined/);
  });
});

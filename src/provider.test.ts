import { describe, expect, test } from "bun:test";
import { askModel, providerConfigured, providerFromEnv, reportedUsage, usageLine, type Usage } from "./provider";

const provider = { url: "https://example.invalid/v1/chat/completions", model: "m", key: "FICTIONAL-KEY" };
const reply = (content: unknown, status = 200) => new Response(JSON.stringify({ choices: [{ message: { content } }] }), { status });

describe("own model connection", () => {
  test("configuration: both values needed, https required off this machine, key required for hosted providers", () => {
    expect(providerConfigured({})).toBe(false);
    expect(() => providerFromEnv({ TRONM_API_URL: "http://example.com/v1", TRONM_MODEL: "m", TRONM_API_KEY: "k" })).toThrow();
    expect(() => providerFromEnv({ TRONM_API_URL: "https://example.com/v1", TRONM_MODEL: "m" })).toThrow();
    expect(() => providerFromEnv({ TRONM_API_URL: "https://user:pw@example.com/v1", TRONM_MODEL: "m", TRONM_API_KEY: "k" })).toThrow();
    expect(providerFromEnv({ TRONM_API_URL: "http://localhost:11434/v1/", TRONM_MODEL: "m" })).toEqual({ url: "http://localhost:11434/v1/chat/completions", model: "m", key: "" });
    expect(providerFromEnv({ TRONM_API_URL: "https://example.com/v1", TRONM_MODEL: "m", TRONM_API_KEY: "k" }).url).toBe("https://example.com/v1/chat/completions");
  });
  test("one request with system and user text; the key travels only in the header", async () => {
    const calls: Array<{ url: string; init: RequestInit }> = [];
    const fake = (async (url: string, init: RequestInit) => { calls.push({ url, init }); return reply('{"ok":true}'); }) as unknown as typeof fetch;
    expect(await askModel(provider, "SYS", "USER", fake)).toBe('{"ok":true}');
    expect(calls).toHaveLength(1);
    const body = JSON.parse(String(calls[0]?.init.body));
    expect(body.messages).toEqual([{ role: "system", content: "SYS" }, { role: "user", content: "USER" }]);
    expect(String(calls[0]?.init.body)).not.toContain("FICTIONAL-KEY");
    expect((calls[0]?.init.headers as Record<string, string>)["authorization"]).toBe("Bearer FICTIONAL-KEY");
    expect(calls[0]?.init.redirect).toBe("error");
  });
  test("a server that rejects response_format gets one retry without it", async () => {
    let n = 0;
    const fake = (async (_url: string, init: RequestInit) => (++n === 1 ? new Response("unknown field", { status: 400 }) : (expect(String(init.body)).not.toContain("response_format"), reply("text")))) as unknown as typeof fetch;
    expect(await askModel(provider, "s", "u", fake)).toBe("text");
    expect(n).toBe(2);
  });
  test("a free-text work request asks for no JSON object and is not retried on 400", async () => {
    const bodies: string[] = [];
    const fake = (async (_url: string, init: RequestInit) => { bodies.push(String(init.body)); return reply("plain answer"); }) as unknown as typeof fetch;
    expect(await askModel(provider, "s", "u", fake, { json: false })).toBe("plain answer");
    expect(bodies[0]).not.toContain("response_format");
    let n = 0;
    const refusing = (async () => { n++; return new Response("bad", { status: 400 }); }) as unknown as typeof fetch;
    await expect(askModel(provider, "s", "u", refusing, { json: false })).rejects.toThrow("status 400");
    expect(n).toBe(1);
  });
  test("errors name the cause without the key or the provider's response", async () => {
    for (const [status, word] of [[401, "rejected the key"], [429, "limit"], [500, "status 500"]] as const) {
      const fake = (async () => new Response("SECRET-BODY FICTIONAL-KEY", { status })) as unknown as typeof fetch;
      const error = await askModel(provider, "s", "u", fake).catch(e => e as Error);
      expect((error as Error).message).toContain(word);
      expect((error as Error).message).not.toContain("SECRET-BODY");
      expect((error as Error).message).not.toContain("FICTIONAL-KEY");
    }
    const refused = (async () => reply(null)) as unknown as typeof fetch;
    await expect(askModel(provider, "s", "u", refused)).rejects.toThrow("no text");
    const down = (async () => { throw new Error("connect ECONNREFUSED 10.0.0.1 FICTIONAL-KEY"); }) as unknown as typeof fetch;
    await expect(askModel(provider, "s", "u", down)).rejects.toThrow("could not be reached");
  });
});

describe("fast model (TRONM_FAST_MODEL)", () => {
  const base = { TRONM_API_URL: "http://localhost:11434/v1", TRONM_MODEL: "big" };
  const models = async (given: Parameters<typeof askModel>[0], fast: boolean | undefined) => {
    const sent: string[] = [];
    const fake = (async (_url: string, init: RequestInit) => { sent.push(JSON.parse(String(init.body)).model); return reply("ok"); }) as unknown as typeof fetch;
    await askModel(given, "s", "u", fake, fast === undefined ? {} : { fast });
    return sent;
  };
  test("unset, empty or the same name as the main model configures no second model", () => {
    for (const value of [undefined, "", "   ", "big", " big "]) expect(providerFromEnv({ ...base, TRONM_FAST_MODEL: value }).fastModel).toBeUndefined();
    expect(providerFromEnv({ ...base, TRONM_FAST_MODEL: " small " })).toEqual({ url: "http://localhost:11434/v1/chat/completions", model: "big", key: "", fastModel: "small" });
  });
  test("only a request marked fast names the second model; the endpoint and the key stay the same", async () => {
    const tiered = providerFromEnv({ ...base, TRONM_FAST_MODEL: "small" });
    expect(await models(tiered, true)).toEqual(["small"]);
    expect(await models(tiered, false)).toEqual(["big"]);
    expect(await models(tiered, undefined)).toEqual(["big"]);
    expect(await models(providerFromEnv(base), true)).toEqual(["big"]);
  });
});

describe("token figures reported by the provider", () => {
  test("read as sent, with the cache figure only when it is a plausible count", () => {
    expect(reportedUsage({ usage: { prompt_tokens: 1200, completion_tokens: 80, prompt_tokens_details: { cached_tokens: 1024 } } }, "m")).toEqual({ model: "m", prompt: 1200, completion: 80, cached: 1024 });
    expect(reportedUsage({ usage: { prompt_tokens: 1200, completion_tokens: 80 } }, "m")).toEqual({ model: "m", prompt: 1200, completion: 80, cached: null });
    expect(reportedUsage({ usage: { prompt_tokens: 10, completion_tokens: 2, prompt_tokens_details: { cached_tokens: 11 } } }, "m")?.cached).toBeNull();
    for (const bad of [{}, null, { usage: null }, { usage: "many" }, { usage: { prompt_tokens: -1, completion_tokens: 2 } }, { usage: { prompt_tokens: 1.5, completion_tokens: 2 } }, { usage: { prompt_tokens: "9", completion_tokens: 2 } }, { usage: { prompt_tokens: 9 } }]) expect(reportedUsage(bad, "m")).toBeNull();
  });
  test("askModel passes the figures on with the model that was asked, and stays silent when none were sent", async () => {
    const seen: Usage[] = [];
    const withUsage = (async () => new Response(JSON.stringify({ choices: [{ message: { content: "ok" } }], usage: { prompt_tokens: 7, completion_tokens: 3 } }))) as unknown as typeof fetch;
    await askModel({ ...provider, fastModel: "small" }, "s", "u", withUsage, { fast: true, onUsage: usage => { seen.push(usage); } });
    await askModel(provider, "s", "u", (async () => reply("ok")) as unknown as typeof fetch, { onUsage: usage => { seen.push(usage); } });
    expect(seen).toEqual([{ model: "small", prompt: 7, completion: 3, cached: null }]);
  });
  test("the line for people adds up what was reported and says when no cache figure came", () => {
    expect(usageLine([], 3)).toBe("");
    const line = usageLine([{ model: "a", prompt: 100, completion: 10, cached: 40 }, { model: "b", prompt: 50, completion: 5, cached: null }], 3);
    expect(line).toContain("for 2 of 3 request(s): 150 prompt (40 of them reported as read from its cache), 15 completion");
    expect(line).toContain("TRONM did not count them itself");
    expect(usageLine([{ model: "a", prompt: 100, completion: 10, cached: null }], 1)).toContain("(no cache figure reported)");
  });
});

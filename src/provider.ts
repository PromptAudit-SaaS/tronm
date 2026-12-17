/** Opt-in connection to the user's own model. Nothing here runs unless a command is given `--ask`. */
export interface Provider { url: string; model: string; key: string }
const LOCAL_HOSTS = new Set(["localhost", "127.0.0.1", "[::1]"]);
const MAX_RESPONSE = 1_048_576;

/** Reads TRONM_API_URL, TRONM_MODEL and optional TRONM_API_KEY. Plain http is accepted only for this machine. */
export function providerFromEnv(env: Record<string, string | undefined>): Provider {
  const base = env["TRONM_API_URL"]?.trim();
  const model = env["TRONM_MODEL"]?.trim();
  if (!base || !model) throw new Error("--ask needs TRONM_API_URL and TRONM_MODEL (and TRONM_API_KEY for hosted providers). See README, \"Your own model\".");
  let url: URL;
  try { url = new URL(base); } catch { throw new Error("TRONM_API_URL is not a valid URL."); }
  if (url.username || url.password || url.search || url.hash) throw new Error("TRONM_API_URL must not contain credentials, a query or a fragment.");
  const local = LOCAL_HOSTS.has(url.hostname);
  if (url.protocol !== "https:" && !(url.protocol === "http:" && local)) throw new Error("TRONM_API_URL must use https; plain http is accepted only for localhost.");
  const key = env["TRONM_API_KEY"]?.trim() ?? "";
  if (!key && !local) throw new Error("TRONM_API_KEY is required for a provider that is not on this machine.");
  return { url: `${url.origin}${url.pathname.replace(/\/+$/, "")}/chat/completions`, model, key };
}
export function providerConfigured(env: Record<string, string | undefined>): boolean {
  try { providerFromEnv(env); return true; } catch { return false; }
}

async function limitedText(response: Response): Promise<string> {
  const reader = response.body?.getReader();
  if (!reader) return "";
  const decoder = new TextDecoder();
  let out = "";
  let bytes = 0;
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    bytes += value.byteLength;
    if (bytes > MAX_RESPONSE) { await reader.cancel(); throw new Error("Provider response exceeds 1 MiB."); }
    out += decoder.decode(value, { stream: true });
  }
  return out + decoder.decode();
}

/** One chat-completions request (OpenAI-compatible wire format). Errors never contain the key or the provider's response body. */
export async function askModel(provider: Provider, system: string, user: string, fetchImpl: typeof fetch = fetch, options: { json?: boolean } = {}): Promise<string> {
  const send = (json: boolean) => fetchImpl(provider.url, {
    method: "POST",
    redirect: "error",
    signal: AbortSignal.timeout(120_000),
    headers: { "content-type": "application/json", ...(provider.key ? { authorization: `Bearer ${provider.key}` } : {}) },
    body: JSON.stringify({
      model: provider.model,
      messages: [{ role: "system", content: system }, { role: "user", content: user }],
      ...(json ? { response_format: { type: "json_object" } } : {}),
    }),
  });
  let response: Response;
  try {
    // `json: false` is for free-text work answers; readings and reviews ask for a JSON object.
    const json = options.json !== false;
    response = await send(json);
    // Some servers do not know response_format; the reply is parsed leniently either way.
    if (json && response.status === 400) { await response.body?.cancel(); response = await send(false); }
  } catch (error) {
    if (error instanceof Error && error.name === "TimeoutError") throw new Error("The model did not answer within 120 seconds.");
    throw new Error("The model endpoint could not be reached.");
  }
  if (!response.ok) {
    await response.body?.cancel();
    throw new Error(response.status === 401 || response.status === 403 ? "The model endpoint rejected the key."
      : response.status === 429 ? "The model endpoint reports a rate or quota limit."
      : `The model endpoint answered with status ${response.status}.`);
  }
  let parsed: unknown;
  try { parsed = JSON.parse(await limitedText(response)); } catch (error) {
    throw new Error(error instanceof Error && error.message.includes("1 MiB") ? error.message : "The model endpoint returned no JSON.");
  }
  const content = (parsed as { choices?: Array<{ message?: { content?: unknown } }> } | null)?.choices?.[0]?.message?.content;
  if (typeof content !== "string" || !content.trim()) throw new Error("The model returned no text (it may have refused the input).");
  return content;
}

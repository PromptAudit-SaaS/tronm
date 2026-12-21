/** Local page for people who do not use a terminal: direct mode and project mode. It listens on this machine only and keeps no state; it writes into the chosen directory only when started with `write`. */
import { WITNESS_LIMITS, issueWitness, receiptSignal, renderWitness, verificationSignal, verifyWitness } from "./witness";
import metadata from "../package.json";
import { createServer, type IncomingMessage, type Server, type ServerResponse } from "node:http";
import { randomBytes, timingSafeEqual } from "node:crypto";
import { assembleIntentBrief, buildUnderstanding, intentRequest, parseReading, readingWarnings, validateReading, type IntentReply } from "./intent";
import { basename } from "node:path";
import { askModel, providerConfigured, providerFromEnv, type Usage } from "./provider";
import { KINDS, addEntry, emptyMemory, writeMemory, type Kind } from "./memory";
import { anchorText, checkDrift, type Lang } from "./steer";
import { inspect, ruleBlock, writeRuleFile } from "./guard";
import { conduct } from "./run";
import { assessContract, blockerText } from "./contract";
import { architectRequest, assembleBuildOrder, parseDraft } from "./architect";
import { composeBrief } from "./communication";
import { AREAS, AREA_LABEL, AREA_LABEL_EN, CLOSING_CHECKS, CLOSING_CHECKS_EN, STANDING_RULE, STANDING_RULE_EN, composeHandover, fingerprint, type CheckAnswer, type CheckState } from "./handover";

const MAX_BODY = 98_304;
class Refused extends Error {}
const isRecord = (v: unknown): v is Record<string, unknown> => v !== null && typeof v === "object" && !Array.isArray(v);

async function readJson(req: IncomingMessage): Promise<Record<string, unknown>> {
  const chunks: Buffer[] = [];
  let bytes = 0;
  for await (const chunk of req) {
    const buffer = Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk as string);
    bytes += buffer.length;
    if (bytes > MAX_BODY) throw new Refused("Request is too large.");
    chunks.push(buffer);
  }
  let value: unknown;
  try { value = JSON.parse(Buffer.concat(chunks).toString("utf8")); } catch { throw new Refused("Request is not JSON."); }
  if (!isRecord(value)) throw new Refused("Request is not an object.");
  return value;
}
const string = (value: unknown, field: string): string => {
  if (typeof value !== "string") throw new Refused(`${field} is missing.`);
  return value;
};

export interface UiOptions {
  env: Record<string, string | undefined>;
  fetchImpl?: typeof fetch;
  /** Project directory for project mode; without it that mode reports that no directory was chosen. */
  directory?: string;
  /** Allows the page to save TRONM.md and the section in AGENTS.md in `directory`. Off unless the person started the page with --write. */
  write?: boolean;
}
const PATHS = new Set(["/api/witness", "/api/witness-verify", "/api/contract", "/api/understand", "/api/brief", "/api/work", "/api/guard", "/api/memory", "/api/rules", "/api/form", "/api/build", "/api/close"]);
const optional = (value: unknown): string => (typeof value === "string" ? value : "");
const CHECK_IDS = new Set(CLOSING_CHECKS.map(item => item.id));
/** Only known points, known states and text notes; anything else is refused instead of guessed. */
function checkAnswers(value: unknown): Record<string, CheckAnswer> {
  if (value === undefined || value === null) return {};
  if (!isRecord(value)) throw new Refused("checks is not an object.");
  const out: Record<string, CheckAnswer> = {};
  for (const [id, entry] of Object.entries(value)) {
    if (!CHECK_IDS.has(id) || !isRecord(entry)) throw new Refused("checks contains an unknown point.");
    const state = entry["state"];
    if (state !== "" && state !== "checked" && state !== "open" && state !== "na") throw new Refused("checks contains an unknown state.");
    const noteText = optional(entry["note"]);
    if (noteText.length > 2_000) throw new Refused("A note is too long.");
    out[id] = { state: state as CheckState, note: noteText };
  }
  return out;
}
const langOf = (value: unknown): Lang => (value === "de" ? "de" : "en");
const today = () => new Date().toISOString().slice(0, 10);
/** Creates the server without listening. Every request must carry the exact local Host; POSTs also need the page's token, so another website cannot drive it. */
export function createUi(options: UiOptions): { server: Server; token: string } {
  const token = randomBytes(24).toString("hex");
  const sameToken = (given: unknown) => {
    if (typeof given !== "string") return false;
    const a = Buffer.from(given);
    const b = Buffer.from(token);
    return a.length === b.length && timingSafeEqual(a, b);
  };
  const server = createServer((req, res) => {
    void handle(req, res).catch(() => { if (!res.headersSent) send(res, 500, { error: "Unexpected error." }); else res.end(); });
  });
  const send = (res: ServerResponse, status: number, body: unknown) => {
    res.writeHead(status, { "content-type": "application/json; charset=utf-8", "cache-control": "no-store", "x-content-type-options": "nosniff" });
    res.end(JSON.stringify(body));
  };
  async function handle(req: IncomingMessage, res: ServerResponse) {
    const address = server.address();
    const port = address && typeof address === "object" ? address.port : 0;
    const host = req.headers.host ?? "";
    if (host !== `127.0.0.1:${port}` && host !== `localhost:${port}`) { send(res, 421, { error: "Wrong host." }); return; }
    const path = (req.url ?? "/").split("?")[0];
    if (req.method === "GET" && path === "/") {
      const nonce = randomBytes(16).toString("base64");
      res.writeHead(200, {
        "content-type": "text/html; charset=utf-8",
        "cache-control": "no-store",
        "x-content-type-options": "nosniff",
        "x-frame-options": "DENY",
        "referrer-policy": "no-referrer",
        "content-security-policy": `default-src 'none'; script-src 'nonce-${nonce}'; style-src 'nonce-${nonce}'; connect-src 'self'; base-uri 'none'; form-action 'none'; frame-ancestors 'none'`,
      });
      res.end(page(nonce, token, providerConfigured(options.env), options.write === true && options.directory !== undefined));
      return;
    }
    if (req.method !== "POST" || !PATHS.has(path ?? "")) { send(res, 404, { error: "Not found." }); return; }
    const origin = req.headers.origin;
    if (!sameToken(req.headers["x-tronm-token"]) || (origin !== undefined && origin !== `http://${host}`) || !(req.headers["content-type"] ?? "").startsWith("application/json")) {
      send(res, 403, { error: "Refused." });
      return;
    }
    try {
      const body = await readJson(req);
      if (path === "/api/witness" || path === "/api/witness-verify") {
        if (Object.keys(body).some(k => !["reply", "lang", ...(path === "/api/witness" ? ["priorReply", "words"] : [])].includes(k))) throw new Refused("Unknown receipt field.");
        const reply = string(body["reply"], "reply"), lang = langOf(body["lang"]);
        if (path === "/api/witness-verify") {
          const check = await verifyWitness(reply, options.directory ?? null, metadata.version, lang);
          send(res, 200, {...check, signal: verificationSignal(check, lang)});
        }
        else {
          const priorReply = body["priorReply"] === undefined ? "" : string(body["priorReply"], "priorReply");
          if (priorReply.length > WITNESS_LIMITS.reply) throw new Refused("Previous draft is too long.");
          // The person's own words are optional; without them the receipt is amber and says the task limit was not checked.
          const words = body["words"] === undefined ? "" : string(body["words"], "words").trim();
          const issued = await issueWitness({reply, priorReply, ...(words ? {words} : {}), directory: options.directory ?? null, time: `${new Date().toISOString().slice(0,19)}Z`, version: metadata.version, lang});
          send(res, 200, {receipt: renderWitness(issued.witness, lang), findings: issued.drift.findings.length, kinds: issued.witness.findings, signal: receiptSignal(issued.witness, null, lang)});
        }
        return;
      }
      if (path === "/api/contract") {
        // Read-only: re-reads the files a bound work contract names, inside the directory given at start. Nothing is written, no command is run,
        // and neither file contents, the condition texts nor the reply are returned.
        const directory = options.directory;
        if (directory === undefined) throw new Refused("No project directory was chosen for this page.");
        if (Object.keys(body).some(k => !["snapshot", "reply", "lang", "complete"].includes(k))) throw new Refused("Unknown contract field.");
        const lang = langOf(body["lang"]), de = lang === "de";
        let snapshot: unknown;
        try { snapshot = JSON.parse(string(body["snapshot"], "snapshot")); } catch (error) { throw error instanceof Refused ? error : new Refused("Snapshot is not JSON."); }
        const result = await assessContract(directory, snapshot, string(body["reply"], "reply"), body["complete"] === true, (await inspect(directory)).memory, lang);
        const held = result.status === "hold";
        send(res, 200, {
          status: result.status, releaseAsCompleted: false, contractId: result.contractId, snapshotCode: result.snapshotCode, boundAt: result.boundAt,
          protectedFiles: result.protectedFiles.map(f => ({ path: f.path, status: f.status })),
          changeable: result.changeable.map(f => ({ path: f.path, status: f.status })),
          checks: result.checks.map(c => ({ id: c.id, path: c.path, status: c.status })),
          pending: result.pending, wording: result.wording.length, blockers: result.blockers, blockersShown: result.blockers.map(b => blockerText(b, lang)), boundary: result.boundary,
          signal: held
            ? { tone: "red", symbol: "✕", title: de ? "Vertrag hält an" : "Contract holds", detail: de ? "Mindestens ein Punkt ist offen oder weicht ab. Kein Abschluss bestätigt." : "At least one point is open or differs. No completion confirmed." }
            : { tone: "green", symbol: "✓", title: de ? "Vertragsbedingungen erfüllt" : "Contract conditions passed", detail: de ? "Nur die benannten Dateien und wörtlichen Bedingungen wurden gelesen. Kein Abschluss- und kein Wahrheitsnachweis." : "Only the named files and literal conditions were read. Not proof of completion or of truth." },
        });
        return;
      }
      if (path === "/api/guard" || path === "/api/memory" || path === "/api/rules") {
        const directory = options.directory;
        if (directory === undefined) throw new Refused("No project directory was chosen for this page.");
        const lang = langOf(body["lang"]);
        let written: Awaited<ReturnType<typeof writeRuleFile>> | null = null;
        if (path !== "/api/guard") {
          if (options.write !== true) { send(res, 403, { error: "This page was started without --write; nothing was saved." }); return; }
          if (path === "/api/memory") {
            const kind = body["kind"];
            if (typeof kind !== "string" || !(KINDS as readonly string[]).includes(kind)) throw new Refused("kind is missing.");
            const before = (await inspect(directory)).memory ?? emptyMemory();
            await writeMemory(directory, addEntry(before, kind as Kind, string(body["text"], "text"), today()));
          } else written = await writeRuleFile(directory, "AGENTS.md", lang);
        }
        const { memory, status } = await inspect(directory);
        const reply = path === "/api/guard" && typeof body["reply"] === "string" ? body["reply"].trim() : "";
        send(res, 200, {
          folder: basename(directory), status, written,
          rules: ruleBlock(lang),
          anchor: memory ? anchorText(memory, today(), lang) : "",
          drift: reply ? checkDrift(memory, reply, lang, path === "/api/guard" && typeof body["words"] === "string" && body["words"].trim() ? body["words"] : undefined) : null,
        });
        return;
      }
      if (path === "/api/form") {
        const result = composeBrief({ idea: string(body["idea"], "idea"), goal: optional(body["goal"]), firstResult: optional(body["first"]), exclusions: optional(body["not"]), acceptance: optional(body["accept"]) }, { online: body["online"] === true, lang: langOf(body["lang"]) });
        // An incomplete order is not handed out: the page shows the missing questions instead.
        send(res, 200, { ready: result.readyForReview, questions: result.questions, prompt: result.readyForReview ? result.prompt : "", specialists: result.readyForReview ? result.specialists : [] });
        return;
      }
      if (path === "/api/close") {
        const lang = langOf(body["lang"]);
        const result = composeHandover({ project: optional(body["project"]), done: optional(body["done"]), open: optional(body["open"]), decisions: optional(body["decisions"]), untouchable: optional(body["keep"]), nextStep: optional(body["next"]), online: body["online"] === true, checks: checkAnswers(body["checks"]) }, { date: today(), lang });
        send(res, 200, { ready: result.ready, complete: result.complete, questions: result.questions, counts: result.counts, pending: result.pending, prompt: result.ready ? result.prompt : "", fingerprint: result.ready ? await fingerprint(result.prompt) : "", rule: lang === "en" ? STANDING_RULE_EN : STANDING_RULE });
        return;
      }
      if (path === "/api/build") {
        const built = architectRequest({ facts: string(body["facts"], "facts"), existing: optional(body["existing"]), limits: optional(body["limits"]), online: body["online"] === true });
        const given = body["reply"];
        if (typeof given !== "string" && !providerConfigured(options.env)) { send(res, 200, { mode: "manual", request: built.text }); return; }
        const raw = typeof given === "string" ? given : await askModel(providerFromEnv(options.env), built.system, built.user, options.fetchImpl ?? fetch);
        send(res, 200, assembleBuildOrder(built.input, parseDraft(raw), langOf(body["lang"])));
        return;
      }
      const request = intentRequest(string(body["words"], "words"));
      if (path === "/api/understand") {
        const reply = body["reply"];
        if (typeof reply !== "string" && !providerConfigured(options.env)) { send(res, 200, { mode: "manual", request: request.text }); return; }
        const raw = typeof reply === "string" ? reply : await askModel(providerFromEnv(options.env), request.system, request.user, options.fetchImpl ?? fetch, { fast: true });
        const reading = parseReading(raw);
        const understanding = buildUnderstanding(request.words, reading);
        send(res, 200, { mode: "reading", reading, understanding, warnings: readingWarnings(understanding) });
        return;
      }
      const understanding = buildUnderstanding(request.words, validateReading(body["reading"]));
      const given = body["reply"];
      const reply: IntentReply | null = !isRecord(given) ? null
        : given["kind"] === "answered" && typeof given["answer"] === "string" && given["answer"].trim() ? { kind: "answered", answer: given["answer"] }
        : given["kind"] === "skipped" ? { kind: "skipped" } : null;
      const brief = assembleIntentBrief(request.words, understanding, reply, { confirmed: body["confirmed"] === true });
      if (path === "/api/brief") { send(res, 200, { brief }); return; }
      // Direct mode: the working AI starts only on a confirmed reading and only with the person's own configured model.
      if (body["confirmed"] !== true) throw new Error("Confirm the reading first; no work was started.");
      const provider = providerFromEnv(options.env);
      let requests = 0;
      let fastRequests = 0;
      const usage: Usage[] = [];
      const memory = options.directory === undefined ? null : (await inspect(options.directory)).memory;
      const result = await conduct(brief, (system, user, json, fast = false) => { requests++; if (fast && provider.fastModel !== undefined) fastRequests++; return askModel(provider, system, user, options.fetchImpl ?? fetch, { json, fast, onUsage: reported => { usage.push(reported); } }); }, { memory, date: today(), lang: langOf(body["lang"]), words: request.words });
      send(res, 200, { ...result, memoryUsed: memory !== null, requests, fastRequests, usage });
    } catch (error) {
      // Own messages only; they never contain the person's words or a provider response.
      send(res, error instanceof Refused ? 400 : 422, { error: error instanceof Error ? error.message : "Unexpected error." });
    }
  }
  return { server, token };
}

export async function startUi(port: number, options: UiOptions): Promise<{ url: string; server: Server }> {
  const { server } = createUi(options);
  await new Promise<void>((resolve, reject) => {
    server.once("error", reject);
    server.listen(port, "127.0.0.1", () => resolve());
  });
  const address = server.address();
  const actual = address && typeof address === "object" ? address.port : port;
  return { url: `http://127.0.0.1:${actual}/`, server };
}

/** The closing's security points in both page languages, as data for the page script. Own text only; "<" is escaped so it can never end the script. */
const CHECK_DATA = JSON.stringify({
  areas: AREAS.map(id => ({ id, label: { de: AREA_LABEL[id], en: AREA_LABEL_EN[id] } })),
  items: CLOSING_CHECKS.map(item => ({ id: item.id, area: item.area, text: { de: item.text, en: CLOSING_CHECKS_EN[item.id] ?? item.text } })),
}).replace(/</g, "\\u003c");
function page(nonce: string, token: string, direct: boolean, write: boolean): string {
  return `<!doctype html>
<html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>TRONM</title>
<style nonce="${nonce}">
:root{color-scheme:light dark;--bg:#f6f7f9;--fg:#101828;--card:#fff;--line:#d0d5dd;--accent:#1d4ed8;--warn:#92400e;--warnbg:#fef3c7}
@media (prefers-color-scheme:dark){:root{--bg:#0b1220;--fg:#e6e9ef;--card:#131c2e;--line:#2b3750;--accent:#7aa2ff;--warn:#fde68a;--warnbg:#3b2f0b}}
*{box-sizing:border-box}body{margin:0;background:var(--bg);color:var(--fg);font:17px/1.55 system-ui,sans-serif}
main{max-width:760px;margin:0 auto;padding:24px 16px 64px}h1{font-size:28px;margin:0 0 4px}h2{font-size:19px;margin:0 0 8px}
section{background:var(--card);border:1px solid var(--line);border-radius:10px;padding:18px;margin-top:16px}
#brief,#request{min-height:240px}textarea{width:100%;min-height:120px;font:inherit;padding:10px;border:1px solid var(--line);border-radius:8px;background:transparent;color:inherit}
button{font:inherit;padding:10px 16px;border-radius:8px;border:1px solid var(--accent);background:var(--accent);color:#fff;cursor:pointer;margin:8px 8px 0 0}
button.plain{background:transparent;color:var(--accent)}button:disabled{opacity:.5;cursor:default}
ul{margin:4px 0 12px;padding-left:22px}.muted{opacity:.75;font-size:15px}.warn{background:var(--warnbg);color:var(--warn);padding:10px;border-radius:8px}
.err{color:#b42318;font-weight:600}label{display:block;margin-top:10px}[hidden]{display:none}
select{font:inherit;padding:8px;border:1px solid var(--line);border-radius:8px;background:var(--card);color:inherit;max-width:100%}
#modes button[aria-pressed="false"]{background:transparent;color:var(--accent)}textarea.s{min-height:72px}input[type=text]{width:100%;font:inherit;padding:8px 10px;border:1px solid var(--line);border-radius:8px;background:transparent;color:inherit}h3{font-size:16px;margin:16px 0 4px}.item{border-top:1px solid var(--line);padding:10px 0}.item p{margin:0 0 6px}#f-out,#a-out,#a-request,#h-out{min-height:240px}#answer,#g-rules,#g-anchor{min-height:240px}li,p,label,summary{overflow-wrap:anywhere}#receipt-output{min-height:240px}#receipt-status{font-weight:600}
:root{--ok:#166534;--okbg:#f0fdf4;--bad:#991b1b;--badbg:#fef2f2;--idle:#475467;--idlebg:#f2f4f7}
@media(prefers-color-scheme:dark){:root{--ok:#86efac;--okbg:#102a1c;--bad:#fca5a5;--badbg:#351719;--idle:#cbd5e1;--idlebg:#202b3c}}
.signal{padding:14px;border:1px solid currentColor;border-left:6px solid currentColor;border-radius:8px;overflow-wrap:anywhere}.signal:empty{display:none}.signal[data-tone=green]{color:var(--ok);background:var(--okbg)}.signal[data-tone=amber]{color:var(--warn);background:var(--warnbg)}.signal[data-tone=red]{color:var(--bad);background:var(--badbg)}.signal[data-tone=neutral]{color:var(--idle);background:var(--idlebg)}.signal strong{display:block;font-size:18px}.signal span{display:block;font-size:15px;font-weight:400;margin-top:4px}.legend{font-size:15px;display:flex;flex-wrap:wrap;gap:8px 16px}.legend span{font-weight:600}.legend .green{color:var(--ok)}.legend .amber{color:var(--warn)}.legend .red{color:var(--bad)}
</style></head><body><main>
<h1>TRONM</h1><p class="muted" id="tag"></p>
<div id="modes" role="group"><button id="b-direct" aria-pressed="true"></button><button id="b-project" aria-pressed="false"></button><button id="b-form" aria-pressed="false"></button><button id="b-build" aria-pressed="false"></button><button id="b-close" aria-pressed="false"></button></div><p class="muted" id="mode-hint"></p>
<div id="m-direct">
<section><h2 id="l-words"></h2><textarea id="words" maxlength="4000"></textarea><div><button id="go"></button></div><p class="err" id="err" role="alert"></p></section>
<section id="manual" hidden><h2 id="l-manual"></h2><p id="l-manual-1"></p><textarea id="request" readonly></textarea><div><button class="plain" id="copy-request"></button></div>
<label for="reply" id="l-manual-2"></label><textarea id="reply"></textarea><div><button id="check"></button></div></section>
<section id="reading" hidden><h2 id="l-reading"></h2><div id="warnings"></div><p id="goal"></p>
<h2 id="l-said"></h2><ul id="said"></ul><h2 id="l-possible"></h2><ul id="possible"></ul><h2 id="l-open"></h2><ul id="open"></ul>
<div id="question" hidden><h2 id="l-question"></h2><p id="q-text"></p><p class="muted" id="q-why"></p><div id="q-options"></div>
<label for="q-answer" id="l-answer"></label><textarea id="q-answer" maxlength="600"></textarea><div><button id="q-use"></button><button class="plain" id="q-skip"></button></div></div>
<div id="confirm" hidden><label><input type="checkbox" id="yes"> <span id="l-yes"></span></label><div><button id="make"></button></div></div></section>
<section id="result" hidden><h2 id="l-result"></h2><p class="muted" id="l-result-1"></p><textarea id="brief" readonly></textarea><div><button id="copy-brief"></button><button id="work" hidden></button></div><p class="err" id="w-err" role="alert"></p></section>
<section id="answer-box" hidden><h2 id="l-answer2"></h2><p class="muted" id="l-answer-note"></p><textarea id="answer" readonly></textarea><div><button class="plain" id="copy-answer"></button></div><h2 id="l-findings"></h2><ul id="w-findings"></ul></section>
</div>
<div id="m-project" hidden>
<section><h2 id="g-l-state"></h2><p id="g-state"></p><ul id="g-files"></ul><p class="err" id="g-err" role="alert"></p></section>
<section><h2 id="g-l-add"></h2><p class="muted" id="g-add-note"></p><label for="g-kind" id="g-l-kind"></label><select id="g-kind"></select><label for="g-text" id="g-l-text"></label><textarea id="g-text" maxlength="2000"></textarea><div><button id="g-save"></button></div><p class="muted" id="g-save-msg" role="status"></p></section>
<section><h2 id="g-l-rules"></h2><p class="muted" id="g-rules-note"></p><textarea id="g-rules" readonly></textarea><div><button class="plain" id="g-copy-rules"></button><button id="g-write-rules" hidden></button></div><p class="muted" id="g-rules-msg" role="status"></p>
<div id="g-anchor-box" hidden><h2 id="g-l-anchor"></h2><p class="muted" id="g-anchor-note"></p><textarea id="g-anchor" readonly></textarea><div><button class="plain" id="g-copy-anchor"></button></div></div></section>
<section><h2 id="g-l-check"></h2><label for="g-reply" id="g-l-reply"></label><textarea id="g-reply" maxlength="48000"></textarea><label for="g-words" id="g-l-words"></label><textarea id="g-words" class="s" maxlength="8000"></textarea><div><button id="g-check"></button></div><p class="muted" id="g-verdict" role="status"></p><ul id="g-findings" hidden></ul>
<div id="g-fix-box" hidden><h2 id="g-l-fix"></h2><textarea id="g-fix" readonly></textarea><div><button class="plain" id="g-copy-fix"></button></div></div></section>
</div>
<div id="m-form" hidden>
<section><h2 id="f-l"></h2><p class="muted" id="f-note"></p>
<label for="f-idea" id="f-l-idea"></label><textarea id="f-idea" maxlength="4000"></textarea>
<label for="f-goal" id="f-l-goal"></label><textarea class="s" id="f-goal" maxlength="2000"></textarea>
<label for="f-first" id="f-l-first"></label><textarea class="s" id="f-first" maxlength="2000"></textarea>
<label for="f-not" id="f-l-not"></label><textarea class="s" id="f-not" maxlength="2000"></textarea>
<label for="f-accept" id="f-l-accept"></label><textarea class="s" id="f-accept" maxlength="2000"></textarea>
<label><input type="checkbox" id="f-online"> <span id="f-l-online"></span></label>
<div><button id="f-make"></button></div><p class="err" id="f-err" role="alert"></p><ul id="f-questions" hidden></ul></section>
<section id="f-result" hidden><h2 id="f-l-result"></h2><p class="muted" id="f-result-note"></p><textarea id="f-out" readonly></textarea>
<label><input type="checkbox" id="f-read"> <span id="f-l-read"></span></label><div><button id="f-copy" disabled></button></div>
<div id="f-tools" hidden><h2 id="f-l-tools"></h2><p class="muted" id="f-tools-note"></p><ul id="f-tool-list"></ul></div></section>
</div>
<div id="m-build" hidden>
<section><h2 id="a-l"></h2><p class="muted" id="a-note"></p>
<label for="a-facts" id="a-l-facts"></label><textarea id="a-facts" maxlength="12000"></textarea>
<label for="a-existing" id="a-l-existing"></label><textarea class="s" id="a-existing" maxlength="8000"></textarea>
<label for="a-limits" id="a-l-limits"></label><textarea class="s" id="a-limits" maxlength="4000"></textarea>
<label><input type="checkbox" id="a-online"> <span id="a-l-online"></span></label>
<div><button id="a-go"></button></div><p class="err" id="a-err" role="alert"></p></section>
<section id="a-manual" hidden><h2 id="a-l-manual"></h2><p id="a-m1"></p><textarea id="a-request" readonly></textarea><div><button class="plain" id="a-copy-request"></button></div>
<label for="a-reply" id="a-m2"></label><textarea id="a-reply"></textarea><div><button id="a-check"></button></div></section>
<section id="a-ask" hidden><h2 id="a-l-ask"></h2><p class="muted" id="a-ask-note"></p><ul id="a-questions"></ul></section>
<section id="a-result" hidden><h2 id="a-l-result"></h2><p class="muted" id="a-result-note"></p><p class="warn" id="a-warn" hidden></p><textarea id="a-out" readonly></textarea><div><button id="a-copy"></button></div></section>
</div>
<div id="m-close" hidden>
<section><h2 id="h-l"></h2><p class="muted" id="h-note"></p>
<label for="h-project" id="h-l-project"></label><input type="text" id="h-project" maxlength="300">
<label for="h-done" id="h-l-done"></label><textarea class="s" id="h-done" maxlength="4000"></textarea>
<label for="h-open" id="h-l-open"></label><textarea class="s" id="h-open" maxlength="4000"></textarea>
<label for="h-decisions" id="h-l-decisions"></label><textarea class="s" id="h-decisions" maxlength="4000"></textarea>
<label for="h-keep" id="h-l-keep"></label><textarea class="s" id="h-keep" maxlength="4000"></textarea>
<label for="h-next" id="h-l-next"></label><textarea class="s" id="h-next" maxlength="2000"></textarea>
<label><input type="checkbox" id="h-online"> <span id="h-l-online"></span></label>
<div id="h-checks" hidden></div>
<div><button id="h-make"></button></div><p class="err" id="h-err" role="alert"></p><ul id="h-questions" hidden></ul></section>
<section id="h-result" hidden><h2 id="h-l-result"></h2><p class="muted" id="h-result-note"></p><p class="warn" id="h-count" hidden></p><textarea id="h-out" readonly></textarea><div><button id="h-copy"></button></div><p class="muted" id="h-print"></p>
<h2 id="h-l-rule"></h2><p class="muted" id="h-rule-note"></p><textarea class="s" id="h-rule" readonly></textarea><div><button class="plain" id="h-copy-rule"></button></div></section>
</div>
<section aria-labelledby="receipt-title">
<h2 id="receipt-title"></h2><p class="muted" id="receipt-note"></p>
<div class="legend" id="receipt-legend"></div>
<label for="receipt-reply" id="receipt-label"></label><textarea id="receipt-reply" maxlength="48000"></textarea>
<label for="receipt-words" id="receipt-words-label"></label><textarea id="receipt-words" class="s" maxlength="8000"></textarea>
<label for="receipt-before" id="receipt-before-label"></label><textarea id="receipt-before" class="s" maxlength="48000"></textarea>
<div><button id="receipt-issue"></button></div><p class="signal" data-tone="neutral" id="receipt-status" role="status"></p><ul id="receipt-findings" hidden></ul>
<details id="receipt-details" hidden><summary id="receipt-summary"></summary><textarea id="receipt-output" readonly></textarea><button id="receipt-copy" class="plain"></button></details>
<label for="receipt-combined" id="receipt-verify-label"></label><textarea id="receipt-combined" maxlength="64000"></textarea><button id="receipt-verify"></button><p class="signal" id="receipt-verified" role="status"></p><p class="signal" data-tone="red" id="receipt-error" role="alert"></p>
</section>
<section aria-labelledby="contract-title">
<h2 id="contract-title"></h2><p class="muted" id="contract-note"></p>
<label for="contract-snapshot" id="contract-snapshot-label"></label><textarea id="contract-snapshot" maxlength="60000"></textarea>
<label for="contract-reply" id="contract-reply-label"></label><textarea id="contract-reply" class="s" maxlength="30000"></textarea>
<label for="contract-complete"><input type="checkbox" id="contract-complete"> <span id="contract-complete-label"></span></label>
<div><button id="contract-check"></button></div><p class="signal" data-tone="neutral" id="contract-status" role="status"></p><ul id="contract-list" hidden></ul><p class="signal" data-tone="red" id="contract-error" role="alert"></p>
</section><p class="muted" id="foot"></p>
</main><script nonce="${nonce}">
const TOKEN=${JSON.stringify(token)},DIRECT=${direct ? "true" : "false"},WRITE=${write ? "true" : "false"};
const CHECKS=${CHECK_DATA};
const T={en:{bForm:"Form",bBuild:"Software",bClose:"Closing",hForm:"Form: five statements in your own words become an order for any AI. No AI reads them here; TRONM arranges them and adds nothing.",hBuild:"Software: for something that is to be built. An AI drafts parts, steps and tests from your description; TRONM checks the draft and writes the build order for your coding AI.",hClose:"Closing: at the end of a working session. Your statements become the text with which the next session starts. TRONM examines nothing.",online:"The result goes online (a website, a shop, an app others can reach).",read:"I have read it.",stillMissing:"Still missing:",fTitle:"Order from five statements",fNote:"Only the first field and the three marked ones are needed.",fIdea:"Your idea, in your words",fGoal:"What do you want to achieve? (needed)",fFirst:"What should the AI deliver first? (needed)",fNot:"What must not happen? (optional)",fAccept:"How will you recognise that the result fits? (needed)",fMake:"Create the order",fResult:"Order for the AI",fResultNote:"Your statements are unchanged. Read the order, then copy it into the AI that should do the work.",fTools:"Independent tools to consider before going online",fToolsNote:"TRONM did not install or run any of them.",aTitle:"What should be built?",aNote:"Write what you know. What you leave out stays open; nothing is assumed for you.",aFacts:"What it should do, for whom, and what the first working step is",aExisting:"What already exists (optional)",aLimits:"What must not happen or change (optional)",aGo:"Draft the build order",aManual:"Two steps with any AI",aAsk:"Questions first",aAskNote:"The draft asks before it plans. Add your answers to your description above and draft again. If you do not want to decide, write that the AI should propose it.",why:"Why: ",aResult:"Build order for your coding AI",aResultNote:"The parts, steps and tests are proposals from a draft. Nothing in it was run or verified.",aNumbers:"The draft contains numbers that are not in your statements: {n}. Read where they come from.",hTitle:"Closing of this working session",hNote:"State what is the case. What you did not check belongs under “open”.",hProject:"Project (optional)",hDone:"What is finished today, and how was it checked?",hOpen:"What is open or unchecked?",hDecisions:"Decisions of this session (optional)",hKeep:"What must not be changed? (optional)",hNext:"First step next time",hMake:"Create the re-entry text",hResult:"Text for the start of the next session",hResultNote:"These are your own statements. No tool examined the project for it.",hCount:"{p} of {t} security points do not count as checked (open, without evidence or not answered).",hPrint:"SHA-256 of the text: {h} — it shows whether the text was changed later; it proves nothing about the project.",hRule:"Standing instruction for your AI tool",hRuleNote:"Give it once to the AI that builds, so that it asks for the closing itself.",states:{"":"Not answered",checked:"Checked",open:"Open",na:"Does not apply"},notePh:"Evidence, or the reason why it does not apply",tag:"Say it in your own words. TRONM shows how it was understood before any AI starts working.",words:"Your words",go:"Understand",manual:"Two steps with any AI",m1:"1. Copy this text into an AI chat of your choice.",copy:"Copy",copied:"Copied",m2:"2. Paste the AI's reply here.",check:"Check the reply",reading:"How it was understood",said:"You said",possible:"Possibly meant (not said)",open:"Still open",question:"One question",answer:"Your own answer",use:"Use my answer",skip:"Continue without answering",yes:"Yes, this is what I mean.",make:"Create the order for the AI",result:"Order for the AI",r1:"Copy this into the AI that should do the work. Your original words are at the top and take precedence.",none:"Nothing recorded.",need:"Please write a few words first.",bDirect:"Direct",bProject:"Project",hDirect:"Direct: you say it here. TRONM shows how it was understood and prepares the order; with your own AI set up, it lets that AI work and reviews the answer.",hProject:"Project: you work in your usual AI tool. TRONM keeps what is settled in one file in your project folder and checks replies against it.",work:"Let my AI do the work",working:"Your AI is working …",needYes:"Tick “Yes, this is what I mean” first, then create the order again.",answer2:"Unverified draft of your AI",answerNote:"The review compares texts. Nothing was checked against the real world; read the answer before you rely on it.",held:"Draft held: correct the findings before copying. No completion approval.",findings:"What the review found",noFind:"No finding from the review and the word checks. This does not mean the answer is right.",reviewOff:"The review was not available: ",st:{backed:"basis named",claimed:"no basis named",deviation:"deviates from the order",missing:"missing",absolute:"absolute wording"},dk:{repeat:"asks about something that looks settled",rejected:"touches an idea that looks rejected",filler:"praise, agreement or apology",absolute:"absolute wording",questions:"more than one question",report:"reports finished work without “Checked” and “Not checked”",effect:"states an effect without naming a measurement",scope:"names something outside your limiting statement"},gState:"Project memory",gNone:"There is no TRONM.md in the folder “{f}” yet. Record a first entry below.",gHas:"TRONM.md in “{f}”: {s} settled, {r} rejected, {o} open.",gNoNext:" No next step is stated.",gFiles:{current:"carries the current TRONM section",outdated:"carries an older TRONM section","no-section":"has no TRONM section",unreadable:"could not be read safely"},gNoFiles:"No rule file of an AI tool was found in this folder.",gAdd:"Record something",gAddNote:"These are your own statements. TRONM does not check them.",gNoWrite:"This page may not save. Start it with “tronm ui --write” to save from here.",gKind:"What is it?",kinds:{project:"What the project is",rule:"A rule that must not change",decision:"A decision",rejected:"A rejected idea",done:"Something that is done",open:"Something still open",next:"The next step"},gText:"In your words",gSave:"Save in TRONM.md",gSaved:"Saved.",gRules:"Section for your AI tool",gRulesNote:"This short section tells your AI tool to read TRONM.md before every task. It belongs where the tool keeps its standing rules. It is guidance: TRONM cannot make a tool follow it.",gWriteRules:"Write it into AGENTS.md",gWritten:{created:"AGENTS.md was created with this section.",added:"The section was added at the end of AGENTS.md. Previous content: ",updated:"TRONM's section in AGENTS.md was replaced. Previous content: ",current:"AGENTS.md already carries this section."},gAnchor:"Text for the start of a chat",gAnchorNote:"For AI tools that do not read files in your project: paste this at the start of a chat.",gCheck:"Check a reply of your AI",gReply:"Paste the reply here",gCheckBtn:"Check the reply",gFix:"Correction to send back",gClean:"No finding from the word checks. This does not mean the reply is right.",gFound:"{n} finding(s) from word lists and word overlap. A match is not a judgement; read each one.",gNeed:"Please paste a reply first.",footWrite:" In Project mode it saves only what you save yourself, in your project folder.",footDirect:"This page runs on your computer. Your words are sent once to the model you configured, and nowhere else. Nothing is stored.",footManual:"This page runs on your computer and sends nothing anywhere. Nothing is stored."},
de:{bForm:"Formular",bBuild:"Software",bClose:"Abschluss",hForm:"Formular: Fünf Angaben in Ihren eigenen Worten werden zu einem Auftrag für eine beliebige KI. Hier liest keine KI mit; TRONM ordnet sie und ergänzt nichts.",hBuild:"Software: für etwas, das gebaut werden soll. Eine KI entwirft aus Ihrer Beschreibung Bausteine, Schritte und Tests; TRONM prüft den Entwurf und schreibt den Bauauftrag für Ihre Coding-KI.",hClose:"Abschluss: am Ende einer Arbeitssitzung. Aus Ihren Angaben entsteht der Text, mit dem die nächste Sitzung beginnt. TRONM untersucht nichts.",online:"Das Ergebnis geht online (eine Website, ein Shop, eine Anwendung, die andere erreichen).",read:"Ich habe es gelesen.",stillMissing:"Es fehlt noch:",fTitle:"Auftrag aus fünf Angaben",fNote:"Nötig sind nur das erste Feld und die drei gekennzeichneten.",fIdea:"Ihre Idee, in Ihren Worten",fGoal:"Was möchten Sie erreichen? (nötig)",fFirst:"Was soll die KI als Erstes liefern? (nötig)",fNot:"Was darf nicht geschehen? (freiwillig)",fAccept:"Woran erkennen Sie, dass das Ergebnis passt? (nötig)",fMake:"Auftrag erstellen",fResult:"Auftrag für die KI",fResultNote:"Ihre Angaben sind unverändert. Lesen Sie den Auftrag und kopieren Sie ihn dann in die KI, die die Arbeit erledigen soll.",fTools:"Unabhängige Werkzeuge, die vor dem Onlinegang zu erwägen sind",fToolsNote:"TRONM hat keines davon installiert oder ausgeführt.",aTitle:"Was soll gebaut werden?",aNote:"Schreiben Sie, was Sie wissen. Was Sie weglassen, bleibt offen; nichts wird für Sie angenommen.",aFacts:"Was es tun soll, für wen, und was der erste funktionierende Schritt ist",aExisting:"Was bereits besteht (freiwillig)",aLimits:"Was nicht geschehen oder sich nicht ändern darf (freiwillig)",aGo:"Bauauftrag entwerfen",aManual:"Zwei Schritte mit einer beliebigen KI",aAsk:"Zuerst Rückfragen",aAskNote:"Der Entwurf fragt, bevor er plant. Ergänzen Sie Ihre Antworten oben in der Beschreibung und entwerfen Sie erneut. Wenn Sie nicht entscheiden möchten, schreiben Sie, dass die KI es vorschlagen soll.",why:"Warum: ",aResult:"Bauauftrag für Ihre Coding-KI",aResultNote:"Bausteine, Schritte und Tests sind Vorschläge aus einem Entwurf. Nichts davon wurde ausgeführt oder geprüft.",aNumbers:"Der Entwurf enthält Zahlen, die nicht in Ihren Angaben stehen: {n}. Lesen Sie nach, woher sie kommen.",hTitle:"Abschluss dieser Arbeitssitzung",hNote:"Halten Sie fest, was der Fall ist. Was Sie nicht geprüft haben, gehört unter «offen».",hProject:"Projekt (freiwillig)",hDone:"Was ist heute fertig, und womit wurde es geprüft?",hOpen:"Was ist offen oder ungeprüft?",hDecisions:"Entscheide dieser Sitzung (freiwillig)",hKeep:"Was darf nicht verändert werden? (freiwillig)",hNext:"Erster Schritt beim nächsten Mal",hMake:"Text für den Wiedereinstieg erstellen",hResult:"Text für den Beginn der nächsten Sitzung",hResultNote:"Das sind Ihre eigenen Angaben. Kein Werkzeug hat das Projekt dafür untersucht.",hCount:"{p} von {t} Sicherheitspunkten gelten nicht als geprüft (offen, ohne Beleg oder nicht beantwortet).",hPrint:"SHA-256 des Textes: {h} – er zeigt, ob der Text später verändert wurde; über das Projekt beweist er nichts.",hRule:"Feste Anweisung für Ihr KI-Werkzeug",hRuleNote:"Geben Sie sie der KI, die baut, einmal mit, damit sie den Abschluss selbst verlangt.",states:{"":"Nicht beantwortet",checked:"Geprüft",open:"Offen",na:"Trifft nicht zu"},notePh:"Beleg oder Begründung, warum es nicht zutrifft",tag:"Sagen Sie es in Ihren eigenen Worten. TRONM zeigt, wie es verstanden wurde, bevor eine KI zu arbeiten beginnt.",words:"Ihre Worte",go:"Verstehen",manual:"Zwei Schritte mit einer beliebigen KI",m1:"1. Kopieren Sie diesen Text in einen KI-Chat Ihrer Wahl.",copy:"Kopieren",copied:"Kopiert",m2:"2. Fügen Sie die Antwort der KI hier ein.",check:"Antwort prüfen",reading:"So wurde es verstanden",said:"Das haben Sie gesagt",possible:"Vielleicht gemeint (nicht gesagt)",open:"Noch offen",question:"Eine Rückfrage",answer:"Ihre eigene Antwort",use:"Meine Antwort verwenden",skip:"Ohne Antwort weiter",yes:"Ja, so meine ich es.",make:"Auftrag für die KI erstellen",result:"Auftrag für die KI",r1:"Kopieren Sie das in die KI, die die Arbeit erledigen soll. Ihre Originalworte stehen zuoberst und haben Vorrang.",none:"Nichts festgehalten.",need:"Bitte schreiben Sie zuerst ein paar Worte.",bDirect:"Direkt",bProject:"Projekt",hDirect:"Direkt: Sie sagen es hier. TRONM zeigt, wie es verstanden wurde, und bereitet den Auftrag vor; mit eingerichteter eigener KI lässt es diese arbeiten und prüft die Antwort.",hProject:"Projekt: Sie arbeiten in Ihrem gewohnten KI-Werkzeug. TRONM hält Entschiedenes in einer Datei in Ihrem Projektordner fest und prüft Antworten dagegen.",work:"Meine KI arbeiten lassen",working:"Ihre KI arbeitet …",needYes:"Bitte zuerst «Ja, so meine ich es.» ankreuzen und den Auftrag neu erstellen.",answer2:"Ungeprüfter Entwurf Ihrer KI",answerNote:"Die Prüfung vergleicht Texte. Nichts wurde an der Wirklichkeit geprüft; lesen Sie die Antwort, bevor Sie sich darauf stützen.",held:"Entwurf zurückgehalten: Befunde vor dem Kopieren korrigieren. Keine Freigabe als erledigt.",findings:"Was die Prüfung gefunden hat",noFind:"Kein Befund aus Prüfung und Wortprüfung. Das heisst nicht, dass die Antwort stimmt.",reviewOff:"Die Prüfung war nicht möglich: ",st:{backed:"Grundlage genannt",claimed:"keine Grundlage genannt",deviation:"weicht vom Auftrag ab",missing:"fehlt",absolute:"absolute Formulierung"},dk:{repeat:"fragt nach etwas, das entschieden aussieht",rejected:"berührt eine Idee, die verworfen aussieht",filler:"Lob, Zustimmung oder Entschuldigung",absolute:"absolute Formulierung",questions:"mehr als eine Frage",report:"meldet erledigte Arbeit ohne «Geprüft» und «Nicht geprüft»",effect:"nennt eine Wirkung ohne Messung",scope:"nennt etwas ausserhalb Ihrer Eingrenzung"},gState:"Projektgedächtnis",gNone:"Im Ordner «{f}» gibt es noch keine TRONM.md. Halten Sie unten einen ersten Eintrag fest.",gHas:"TRONM.md in «{f}»: {s} entschieden, {r} verworfen, {o} offen.",gNoNext:" Kein nächster Schritt genannt.",gFiles:{current:"enthält den aktuellen TRONM-Abschnitt",outdated:"enthält einen älteren TRONM-Abschnitt","no-section":"enthält keinen TRONM-Abschnitt",unreadable:"konnte nicht sicher gelesen werden"},gNoFiles:"In diesem Ordner wurde keine Regeldatei eines KI-Werkzeugs gefunden.",gAdd:"Etwas festhalten",gAddNote:"Das sind Ihre eigenen Aussagen. TRONM prüft sie nicht.",gNoWrite:"Diese Seite darf nicht speichern. Starten Sie sie mit «tronm ui --write», um hier zu speichern.",gKind:"Was ist es?",kinds:{project:"Was das Projekt ist",rule:"Eine Regel, die nicht geändert werden darf",decision:"Ein Entscheid",rejected:"Eine verworfene Idee",done:"Etwas Erledigtes",open:"Etwas noch Offenes",next:"Der nächste Schritt"},gText:"In Ihren Worten",gSave:"In TRONM.md speichern",gSaved:"Gespeichert.",gRules:"Abschnitt für Ihr KI-Werkzeug",gRulesNote:"Dieser kurze Abschnitt sagt Ihrem KI-Werkzeug, vor jeder Aufgabe TRONM.md zu lesen. Er gehört dorthin, wo das Werkzeug seine festen Regeln hält. Er ist eine Vorgabe: TRONM kann ein Werkzeug nicht zwingen, sie zu befolgen.",gWriteRules:"In AGENTS.md eintragen",gWritten:{created:"AGENTS.md wurde mit diesem Abschnitt angelegt.",added:"Der Abschnitt wurde am Ende von AGENTS.md angefügt. Bisheriger Inhalt: ",updated:"Der TRONM-Abschnitt in AGENTS.md wurde ersetzt. Bisheriger Inhalt: ",current:"AGENTS.md enthält diesen Abschnitt bereits."},gAnchor:"Text für den Beginn eines Chats",gAnchorNote:"Für KI-Werkzeuge, die keine Dateien in Ihrem Projekt lesen: Fügen Sie das am Anfang eines Chats ein.",gCheck:"Eine Antwort Ihrer KI prüfen",gReply:"Antwort hier einfügen",gCheckBtn:"Antwort prüfen",gFix:"Korrektur zum Zurücksenden",gClean:"Kein Befund aus der Wortprüfung. Das heisst nicht, dass die Antwort stimmt.",gFound:"{n} Befund(e) aus Wortlisten und Wortüberschneidung. Ein Treffer ist kein Urteil; lesen Sie jeden.",gNeed:"Bitte zuerst eine Antwort einfügen.",footWrite:" Im Projektmodus speichert sie nur, was Sie selbst speichern, in Ihrem Projektordner.",footDirect:"Diese Seite läuft auf Ihrem Computer. Ihre Worte gehen einmal an das von Ihnen eingerichtete Modell und sonst nirgends hin. Nichts wird gespeichert.",footManual:"Diese Seite läuft auf Ihrem Computer und sendet nichts. Nichts wird gespeichert."}};
const t=T[(navigator.language||"en").toLowerCase().startsWith("de")?"de":"en"];
const $=id=>document.getElementById(id);
const set=(id,text)=>{$(id).textContent=text};
document.documentElement.lang=t===T.de?"de":"en";
set("tag",t.tag);set("l-words",t.words);set("go",t.go);set("l-manual",t.manual);set("l-manual-1",t.m1);set("copy-request",t.copy);set("l-manual-2",t.m2);set("check",t.check);
set("l-reading",t.reading);set("l-said",t.said);set("l-possible",t.possible);set("l-open",t.open);set("l-question",t.question);set("l-answer",t.answer);set("q-use",t.use);set("q-skip",t.skip);
set("l-yes",t.yes);set("make",t.make);set("l-result",t.result);set("l-result-1",t.r1);set("copy-brief",t.copy);set("foot",(DIRECT?t.footDirect:t.footManual)+(WRITE?t.footWrite:""));
const LANG=t===T.de?"de":"en";
const RT=LANG==="de"?{title:"TRONM-Schrittquittung",note:"Eine lokale Wortprüfung, kein Wahrheitsnachweis. Ohne Quittung ist die Beteiligung nicht bestätigt.",label:"Antwort für die Quittung",issue:"Quittung ausstellen",summary:"Prüfdaten und Quittung",verifyLabel:"Antwort mit Quittung zum Nachprüfen",verify:"Quittung nachprüfen",clean:"Wortprüfung ohne Befund. Inhaltliche Wahrheit nicht geprüft.",found:"Wortprüfung mit Befunden. Inhaltliche Wahrheit nicht geprüft.",changed:"Text geändert: neue Quittung nötig."}:{title:"TRONM step receipt",note:"A local word check, not proof of truth. Without a receipt, involvement is unconfirmed.",label:"Reply for the receipt",issue:"Issue receipt",summary:"Check data and receipt",verifyLabel:"Reply with receipt to re-check",verify:"Re-check receipt",clean:"Word check without findings. Factual truth not checked.",found:"Word check with findings. Factual truth not checked.",changed:"Text changed: issue a new receipt."};
for(const [id,key] of [["receipt-title","title"],["receipt-note","note"],["receipt-label","label"],["receipt-issue","issue"],["receipt-summary","summary"],["receipt-verify-label","verifyLabel"],["receipt-verify","verify"]])set(id,RT[key]);
set("receipt-copy",t.copy);
set("receipt-before-label",LANG==="de"?"Vorheriger Entwurf (freiwilliger Vergleich)":"Previous draft (optional comparison)");
const WORDS_LABEL=LANG==="de"?"Ihre eigenen Worte zu dieser Aufgabe, unverändert (freiwillig; ohne sie bleibt die Auftragsgrenze ungeprüft)":"Your own words for this task, unchanged (optional; without them the task limit stays unchecked)";
set("receipt-words-label",WORDS_LABEL);set("g-l-words",WORDS_LABEL);
const SCOPE_NOTE=LANG==="de"?{"not-given":" Ihre Worte wurden nicht angegeben: Die Auftragsgrenze wurde nicht geprüft.","no-limit":" Ihre Worte enthalten kein eingrenzendes Wort (nur, selbst, ausschliesslich …): Der Namensabgleich lief nicht.","checked":" Der Namensabgleich mit Ihrer Eingrenzung lief; er erkennt nur Namen mit Binnengrossbuchstaben, keine Themen."}:{"not-given":" Your words were not given: the task limit was not checked.","no-limit":" Your words carry no limiting word (only, itself, solely …): the name match did not run.","checked":" The name match against your limit ran; it sees names written with an inner capital only, not topics."};
for(const [tone,text] of [["green",LANG==="de"?"✓ Grün · Quittung stimmt bei Nachprüfung überein":"✓ Green · Receipt matches on verification"],["amber",LANG==="de"?"▲ Gelb · Auftragsinhalt ungeprüft oder Wortbefunde beseitigt":"▲ Amber · Task content not reviewed, or word findings removed"],["red",LANG==="de"?"✕ Rot · Befund oder Abweichung":"✕ Red · Finding or mismatch"]]){const el=document.createElement("span");el.className=tone;el.textContent=text;$("receipt-legend").append(el)}
const showSignal=(id,d)=>{const el=$(id);el.replaceChildren();el.dataset.tone=d.tone;const title=document.createElement("strong"),detail=document.createElement("span");title.textContent=d.symbol+" "+d.title;detail.textContent=d.detail;el.append(title,detail)};
const idle=()=>({tone:"neutral",symbol:"○",title:LANG==="de"?"Noch nicht geprüft":"Not checked yet",detail:LANG==="de"?"Eingaben geändert: erneut prüfen.":"Inputs changed: check again."});
showSignal("receipt-status",idle());
let receiptRevision=0,verifyRevision=0;
for(const id of ["receipt-reply","receipt-words","receipt-before"])$(id).addEventListener("input",()=>{receiptRevision++;showSignal("receipt-status",idle());$("receipt-output").value="";$("receipt-details").hidden=true;$("receipt-findings").hidden=true;set("receipt-error","")});
$("receipt-combined").addEventListener("input",()=>{verifyRevision++;showSignal("receipt-verified",idle());set("receipt-error","")});
$("receipt-issue").addEventListener("click",async()=>{const rev=receiptRevision;set("receipt-error","");$("receipt-issue").disabled=true;try{const d=await post("/api/witness",Object.assign({reply:$("receipt-reply").value,priorReply:$("receipt-before").value,lang:LANG},$("receipt-words").value.trim()?{words:$("receipt-words").value}:{}));if(rev!==receiptRevision)return;$("receipt-output").value=d.receipt;$("receipt-details").hidden=false;showSignal("receipt-status",d.signal);$("receipt-findings").replaceChildren();for(const [kind,n] of d.kinds){const li=document.createElement("li");li.textContent=(t.dk[kind]||kind)+": "+n;$("receipt-findings").append(li)}$("receipt-findings").hidden=!d.findings}catch(e){if(rev===receiptRevision){showSignal("receipt-status",{tone:"red",symbol:"✕",title:LANG==="de"?"Prüfung nicht möglich":"Check unavailable",detail:LANG==="de"?"Eingabe prüfen; keine gültige Quittung ausgestellt.":"Check the input; no valid receipt issued."});set("receipt-error",e.message)}}finally{$("receipt-issue").disabled=false}});
$("receipt-verify").addEventListener("click",async()=>{const rev=verifyRevision;set("receipt-error","");set("receipt-verified","");$("receipt-verify").disabled=true;try{const d=await post("/api/witness-verify",{reply:$("receipt-combined").value,lang:LANG});if(rev===verifyRevision)showSignal("receipt-verified",d.signal)}catch(e){if(rev===verifyRevision){showSignal("receipt-verified",{tone:"red",symbol:"✕",title:LANG==="de"?"Quittung nicht nachprüfbar":"Receipt cannot be checked",detail:LANG==="de"?"Antwort und unveränderte Quittung zusammen einfügen. Keine Übereinstimmung bestätigt.":"Paste the reply with its unchanged receipt. No match confirmed."});set("receipt-error",e.message)}}finally{$("receipt-verify").disabled=false}});
$("receipt-copy").addEventListener("click",()=>navigator.clipboard.writeText($("receipt-reply").value+"\\n\\n"+$("receipt-output").value));
const CT=LANG==="de"?{title:"Arbeitsvertrag prüfen",note:"Liest die im Vertrag benannten Dateien im Projektordner dieser Seite erneut. Es wird nichts geschrieben und kein Befehl ausgeführt; nicht benannte Dateien bleiben ungesehen.",snap:"Vertrags-Snapshot (Ausgabe von «tronm contract --bind»)",reply:"Antwort oder Meldung zu dieser Arbeit",complete:"Die Antwort meldet die Arbeit als erledigt",check:"Vertrag prüfen",prot:"Geschützt",may:"Freigegeben",cond:"Bedingung",run:"Laufzeitprüfung, von TRONM nicht ausgeführt",block:"Hinderungsgrund",word:"Wortbefunde in der Antwort",fail:"Prüfung nicht möglich",failDetail:"Eingabe prüfen; kein Vertragsergebnis.",st:{unchanged:"unverändert",changed:"geändert",created:"neu angelegt",removed:"entfernt",unreadable:"nicht lesbar",passed:"erfüllt",failed:"nicht erfüllt"}}:{title:"Check a work contract",note:"Re-reads the files the contract names in this page's project directory. Nothing is written and no command is run; files nobody named stay unseen.",snap:"Contract snapshot (output of “tronm contract --bind”)",reply:"Reply or report on this work",complete:"The reply reports the work as done",check:"Check contract",prot:"Protected",may:"Released",cond:"Condition",run:"Runtime check, not run by TRONM",block:"Blocker",word:"Word findings in the reply",fail:"Check unavailable",failDetail:"Check the input; no contract result.",st:{}};
for(const [id,key] of [["contract-title","title"],["contract-note","note"],["contract-snapshot-label","snap"],["contract-reply-label","reply"],["contract-complete-label","complete"],["contract-check","check"]])set(id,CT[key]);
showSignal("contract-status",idle());
let contractRevision=0;
const contractReset=()=>{contractRevision++;showSignal("contract-status",idle());$("contract-list").replaceChildren();$("contract-list").hidden=true;set("contract-error","")};
for(const id of ["contract-snapshot","contract-reply"])$(id).addEventListener("input",contractReset);
$("contract-complete").addEventListener("change",contractReset);
$("contract-check").addEventListener("click",async()=>{const rev=contractRevision;set("contract-error","");$("contract-check").disabled=true;try{const d=await post("/api/contract",{snapshot:$("contract-snapshot").value,reply:$("contract-reply").value,complete:$("contract-complete").checked,lang:LANG});if(rev!==contractRevision)return;showSignal("contract-status",d.signal);const st=s=>CT.st[s]||s,rows=[];for(const f of d.protectedFiles)rows.push(CT.prot+": "+f.path+" · "+st(f.status));for(const f of d.changeable)rows.push(CT.may+": "+f.path+" · "+st(f.status));for(const c of d.checks)rows.push(CT.cond+" "+c.id+" ("+c.path+") · "+st(c.status));for(const p of d.pending)rows.push(CT.run+": "+p.check);if(d.wording)rows.push(CT.word+": "+d.wording);for(const b of d.blockersShown)rows.push(CT.block+": "+b);$("contract-list").replaceChildren();for(const row of rows){const li=document.createElement("li");li.textContent=row;$("contract-list").append(li)}$("contract-list").hidden=!rows.length}catch(e){if(rev===contractRevision){showSignal("contract-status",{tone:"red",symbol:"✕",title:CT.fail,detail:CT.failDetail});set("contract-error",e.message)}}finally{$("contract-check").disabled=false}});
set("b-direct",t.bDirect);set("b-project",t.bProject);set("work",t.work);set("l-answer2",t.answer2);set("l-answer-note",t.answerNote);set("copy-answer",t.copy);set("l-findings",t.findings);
set("g-l-state",t.gState);set("g-l-add",t.gAdd);set("g-add-note",WRITE?t.gAddNote:t.gNoWrite);set("g-l-kind",t.gKind);set("g-l-text",t.gText);set("g-save",t.gSave);
set("g-l-rules",t.gRules);set("g-rules-note",t.gRulesNote);set("g-copy-rules",t.copy);set("g-write-rules",t.gWriteRules);set("g-l-anchor",t.gAnchor);set("g-anchor-note",t.gAnchorNote);set("g-copy-anchor",t.copy);
set("g-l-check",t.gCheck);set("g-l-reply",t.gReply);set("g-check",t.gCheckBtn);set("g-l-fix",t.gFix);set("g-copy-fix",t.copy);
for(const kind of Object.keys(t.kinds)){const o=document.createElement("option");o.value=kind;o.textContent=t.kinds[kind];$("g-kind").append(o)}
let state={words:"",reading:null,reply:null};
const show=(id,on)=>{$(id).hidden=!on};
const fill=(id,items)=>{const ul=$(id);ul.replaceChildren();for(const text of items.length?items:[t.none]){const li=document.createElement("li");li.textContent=text;ul.append(li)}};
async function post(path,body){const res=await fetch(path,{method:"POST",headers:{"content-type":"application/json","x-tronm-token":TOKEN},body:JSON.stringify(body)});const data=await res.json();if(!res.ok)throw new Error(data.error||"Error");return data}
function reset(){set("err","");for(const id of["manual","reading","result","question","confirm","answer-box"])show(id,false);set("w-err","");$("yes").checked=false;$("q-answer").value="";state.reading=null;state.reply=null}
function render(data){state.reading=data.reading;const u=data.understanding;set("goal",u.goal);
fill("said",u.said.map(s=>s.point+" («"+s.quote+"»)"));fill("possible",u.possible.map(p=>p.point));fill("open",u.open);
const w=$("warnings");w.replaceChildren();for(const text of data.warnings){const p=document.createElement("p");p.className="warn";p.textContent=text;w.append(p)}
show("reading",true);
if(u.question){set("q-text",u.question.text);set("q-why",u.question.why);const box=$("q-options");box.replaceChildren();
for(const option of u.question.options){const b=document.createElement("button");b.className="plain";b.textContent=option;b.addEventListener("click",()=>answer({kind:"answered",answer:option}));box.append(b)}
show("question",true)}else show("confirm",true)}
function answer(reply){state.reply=reply;show("question",false);show("confirm",true)}
async function run(extra){const words=$("words").value.trim();if(words.length<3){set("err",t.need);$("words").focus();return}
const keep=extra?$("reply").value:"";reset();state.words=words;$("go").disabled=true;
try{const data=await post("/api/understand",extra?{words,reply:keep}:{words});
if(data.mode==="manual"){$("request").value=data.request;show("manual",true)}else render(data)}
catch(e){set("err",e.message);if(extra){show("manual",true)}}finally{$("go").disabled=false}}
const copy=async(source,button)=>{try{await navigator.clipboard.writeText($(source).value);set(button,t.copied)}catch{$(source).select()}};
$("go").addEventListener("click",()=>run(false));$("check").addEventListener("click",()=>run(true));
$("copy-request").addEventListener("click",()=>copy("request","copy-request"));$("copy-brief").addEventListener("click",()=>copy("brief","copy-brief"));
$("q-use").addEventListener("click",()=>{const a=$("q-answer").value.trim();if(a)answer({kind:"answered",answer:a});else $("q-answer").focus()});
$("q-skip").addEventListener("click",()=>answer({kind:"skipped"}));
$("make").addEventListener("click",async()=>{set("err","");try{const data=await post("/api/brief",{words:state.words,reading:state.reading,reply:state.reply,confirmed:$("yes").checked});$("brief").value=data.brief;show("answer-box",false);set("w-err","");show("result",true);$("result").scrollIntoView()}catch(e){set("err",e.message)}});
$("work").hidden=!DIRECT;$("g-save").disabled=!WRITE;$("g-write-rules").hidden=!WRITE;
$("work").addEventListener("click",async()=>{set("w-err","");if(!$("yes").checked||!$("brief").value){set("w-err",t.needYes);return}$("work").disabled=true;set("work",t.working);
try{const d=await post("/api/work",{words:state.words,reading:state.reading,reply:state.reply,confirmed:true,lang:LANG});$("answer").value=d.answer;const held=d.delivery.status==="hold";$("copy-answer").disabled=held;set("l-answer-note",held?t.held:t.answerNote);const lines=[];
if(d.review){for(const i of d.review.items)if(i.status!=="backed"||i.absolute)lines.push("["+t.st[i.status]+(i.absolute?", "+t.st.absolute:"")+"] "+i.claim+(i.reason?" — "+i.reason:""));
for(const m of d.review.missing)lines.push("["+t.st.missing+"] "+m.requirement);for(const a of d.review.unclassifiedAbsolutes)lines.push("["+t.st.absolute+"] "+a)}else lines.push(t.reviewOff+d.reviewNote);
if(d.drift)for(const f of d.drift.findings)if(!(d.review&&f.kind==="absolute"))lines.push("["+t.dk[f.kind]+"] "+f.quote+(f.entry?" ← "+f.entry:""));
fill("w-findings",lines.length?lines:[t.noFind]);show("answer-box",true);$("answer-box").scrollIntoView()}catch(e){set("w-err",e.message)}finally{$("work").disabled=false;set("work",t.work)}});
$("yes").addEventListener("change",()=>{show("result",false);show("answer-box",false)});
$("copy-answer").addEventListener("click",()=>copy("answer","copy-answer"));
function renderGuard(d){const m=d.status.memory;
set("g-state",m?t.gHas.replace("{f}",d.folder).replace("{s}",m.settled).replace("{r}",m.rejected).replace("{o}",m.open)+(m.next?"":t.gNoNext):t.gNone.replace("{f}",d.folder));
fill("g-files",d.status.files.length?d.status.files.map(f=>f.name+": "+t.gFiles[f.state]):[t.gNoFiles]);
$("g-rules").value=d.rules;$("g-anchor").value=d.anchor;show("g-anchor-box",!!d.anchor);
if(d.written)set("g-rules-msg",t.gWritten[d.written.change]+(d.written.backup||""));
if(d.drift){const n=d.drift.findings.length;set("g-verdict",(n?t.gFound.replace("{n}",n):t.gClean)+(SCOPE_NOTE[d.drift.scope]||""));show("g-findings",n>0);
if(n)fill("g-findings",d.drift.findings.map(f=>"["+t.dk[f.kind]+"] "+f.quote+(f.entry?" ← "+f.entry:"")));$("g-fix").value=d.drift.followUp;show("g-fix-box",!!d.drift.followUp)}}
async function guard(path,body,button){set("g-err","");if(button)$(button).disabled=true;try{const d=await post(path,Object.assign({lang:LANG},body));renderGuard(d);return true}catch(e){set("g-err",e.message);$("g-err").scrollIntoView();return false}finally{if(button)$(button).disabled=button==="g-save"?!WRITE:false}}
const MODES={direct:t.hDirect,project:t.hProject,form:t.hForm,build:t.hBuild,close:t.hClose};
function mode(m){for(const k of Object.keys(MODES)){show("m-"+k,k===m);$("b-"+k).setAttribute("aria-pressed",String(k===m))}set("mode-hint",MODES[m]);if(m==="project")guard("/api/guard",{})}
for(const k of Object.keys(MODES))$("b-"+k).addEventListener("click",()=>mode(k));mode("direct");
set("b-form",t.bForm);set("b-build",t.bBuild);set("b-close",t.bClose);
set("f-l",t.fTitle);set("f-note",t.fNote);set("f-l-idea",t.fIdea);set("f-l-goal",t.fGoal);set("f-l-first",t.fFirst);set("f-l-not",t.fNot);set("f-l-accept",t.fAccept);set("f-l-online",t.online);set("f-make",t.fMake);set("f-l-result",t.fResult);set("f-result-note",t.fResultNote);set("f-l-read",t.read);set("f-copy",t.copy);set("f-l-tools",t.fTools);set("f-tools-note",t.fToolsNote);
set("a-l",t.aTitle);set("a-note",t.aNote);set("a-l-facts",t.aFacts);set("a-l-existing",t.aExisting);set("a-l-limits",t.aLimits);set("a-l-online",t.online);set("a-go",t.aGo);set("a-l-manual",t.aManual);set("a-m1",t.m1);set("a-copy-request",t.copy);set("a-m2",t.m2);set("a-check",t.check);set("a-l-ask",t.aAsk);set("a-ask-note",t.aAskNote);set("a-l-result",t.aResult);set("a-result-note",t.aResultNote);set("a-copy",t.copy);
set("h-l",t.hTitle);set("h-note",t.hNote);set("h-l-project",t.hProject);set("h-l-done",t.hDone);set("h-l-open",t.hOpen);set("h-l-decisions",t.hDecisions);set("h-l-keep",t.hKeep);set("h-l-next",t.hNext);set("h-l-online",t.online);set("h-make",t.hMake);set("h-l-result",t.hResult);set("h-result-note",t.hResultNote);set("h-copy",t.copy);set("h-l-rule",t.hRule);set("h-rule-note",t.hRuleNote);set("h-copy-rule",t.copy);
const val=id=>$(id).value.trim();
const missing=(id,questions)=>{show(id,questions.length>0);if(questions.length)fill(id,questions.map(q=>t.stillMissing+" "+q))};
$("f-make").addEventListener("click",async()=>{set("f-err","");show("f-result",false);show("f-questions",false);if(val("f-idea").length<3){set("f-err",t.need);$("f-idea").focus();return}$("f-make").disabled=true;
try{const d=await post("/api/form",{idea:val("f-idea"),goal:val("f-goal"),first:val("f-first"),not:val("f-not"),accept:val("f-accept"),online:$("f-online").checked,lang:LANG});missing("f-questions",d.questions);if(!d.ready)return;
$("f-out").value=d.prompt;$("f-read").checked=false;$("f-copy").disabled=true;show("f-tools",d.specialists.length>0);if(d.specialists.length)fill("f-tool-list",d.specialists.map(s=>s.name+" — "+s.when+": "+s.purpose+" "+s.boundary+" "+s.url));show("f-result",true);$("f-result").scrollIntoView()}catch(e){set("f-err",e.message)}finally{$("f-make").disabled=false}});
$("f-read").addEventListener("change",()=>{$("f-copy").disabled=!$("f-read").checked});$("f-copy").addEventListener("click",()=>copy("f-out","f-copy"));
async function build(withReply){set("a-err","");const keep=withReply?$("a-reply").value:"";for(const id of["a-ask","a-result"])show(id,false);if(!withReply)show("a-manual",false);if(val("a-facts").length<10){set("a-err",t.need);$("a-facts").focus();return}
const body={facts:val("a-facts"),existing:val("a-existing"),limits:val("a-limits"),online:$("a-online").checked,lang:LANG};if(withReply)body.reply=keep;$("a-go").disabled=true;$("a-check").disabled=true;
try{const d=await post("/api/build",body);if(d.mode==="manual"){$("a-request").value=d.request;show("a-manual",true);$("a-manual").scrollIntoView()}
else if(d.mode==="clarify"){fill("a-questions",d.questions.map(q=>q.question+" — "+t.why+q.reason));show("a-ask",true);$("a-ask").scrollIntoView()}
else{$("a-out").value=d.text;show("a-warn",d.numbers.length>0);set("a-warn",d.numbers.length?t.aNumbers.replace("{n}",d.numbers.join(", ")):"");show("a-result",true);$("a-result").scrollIntoView()}}
catch(e){set("a-err",e.message);$("a-err").scrollIntoView()}finally{$("a-go").disabled=false;$("a-check").disabled=false}}
$("a-go").addEventListener("click",()=>build(false));$("a-check").addEventListener("click",()=>build(true));$("a-copy-request").addEventListener("click",()=>copy("a-request","a-copy-request"));$("a-copy").addEventListener("click",()=>copy("a-out","a-copy"));
for(const area of CHECKS.areas){const h=document.createElement("h3");h.textContent=area.label[LANG];$("h-checks").append(h);for(const item of CHECKS.items.filter(i=>i.area===area.id)){const box=document.createElement("div");box.className="item";const p=document.createElement("p");p.id="hc-"+item.id;p.textContent=item.text[LANG];
const sel=document.createElement("select");sel.id="hs-"+item.id;sel.setAttribute("aria-labelledby",p.id);for(const k of["","checked","open","na"]){const o=document.createElement("option");o.value=k;o.textContent=t.states[k];sel.append(o)}
const inp=document.createElement("input");inp.type="text";inp.id="hn-"+item.id;inp.maxLength=2000;inp.placeholder=t.notePh;inp.setAttribute("aria-label",t.notePh);inp.style.marginTop="6px";box.append(p,sel,inp);$("h-checks").append(box)}}
$("h-online").addEventListener("change",()=>show("h-checks",$("h-online").checked));
$("h-make").addEventListener("click",async()=>{set("h-err","");show("h-result",false);show("h-questions",false);const checks={};if($("h-online").checked)for(const item of CHECKS.items)checks[item.id]={state:$("hs-"+item.id).value,note:$("hn-"+item.id).value};$("h-make").disabled=true;
try{const d=await post("/api/close",{project:val("h-project"),done:val("h-done"),open:val("h-open"),decisions:val("h-decisions"),keep:val("h-keep"),next:val("h-next"),online:$("h-online").checked,checks,lang:LANG});missing("h-questions",d.questions);if(!d.ready)return;
$("h-out").value=d.prompt;const on=$("h-online").checked&&d.pending>0;show("h-count",on);set("h-count",on?t.hCount.replace("{p}",d.pending).replace("{t}",CHECKS.items.length):"");set("h-print",t.hPrint.replace("{h}",d.fingerprint));$("h-rule").value=d.rule;show("h-result",true);$("h-result").scrollIntoView()}catch(e){set("h-err",e.message)}finally{$("h-make").disabled=false}});
$("h-copy").addEventListener("click",()=>copy("h-out","h-copy"));$("h-copy-rule").addEventListener("click",()=>copy("h-rule","h-copy-rule"));
$("g-save").addEventListener("click",async()=>{set("g-save-msg","");const text=$("g-text").value.trim();if(!text){$("g-text").focus();return}if(await guard("/api/memory",{kind:$("g-kind").value,text},"g-save")){$("g-text").value="";set("g-save-msg",t.gSaved)}});
$("g-write-rules").addEventListener("click",()=>{set("g-rules-msg","");guard("/api/rules",{},"g-write-rules")});
$("g-check").addEventListener("click",()=>{const reply=$("g-reply").value.trim();if(reply.length<2){set("g-verdict",t.gNeed);$("g-reply").focus();return}guard("/api/guard",Object.assign({reply},$("g-words").value.trim()?{words:$("g-words").value}:{}),"g-check")});
$("g-copy-rules").addEventListener("click",()=>copy("g-rules","g-copy-rules"));$("g-copy-anchor").addEventListener("click",()=>copy("g-anchor","g-copy-anchor"));$("g-copy-fix").addEventListener("click",()=>copy("g-fix","g-copy-fix"));
</script></body></html>`;
}

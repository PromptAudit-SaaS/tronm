import { afterAll, beforeAll, describe, expect, test } from "bun:test";
import { request } from "node:http";
import type { Server } from "node:http";
import { mkdtemp, readFile, readdir, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { createUi } from "./ui";
import { bindContract } from "./contract";

const reading = { language: "en", goal: "The person wants a story about a cat.", said: [{ point: "A story about a cat.", quote: "story abot a cat" }, { point: "Ten pages long.", quote: "ten pages" }], possible: [], open: ["How long it should be."], expertise: ["Storytelling"], question: { text: "", why: "", options: [] } };
const words = "i want a story abot a cat";

/** Raw request so the Host header can be forged, as another website or a rebinding attack would. */
function call(port: number, options: { method?: string; path?: string; host?: string; headers?: Record<string, string>; body?: string }) {
  return new Promise<{ status: number; headers: Record<string, unknown>; text: string }>((resolve, reject) => {
    const req = request({ host: "127.0.0.1", port, method: options.method ?? "GET", path: options.path ?? "/", headers: { host: options.host ?? `127.0.0.1:${port}`, ...options.headers } }, res => {
      let text = "";
      res.setEncoding("utf8");
      res.on("data", chunk => { text += chunk; });
      res.on("end", () => resolve({ status: res.statusCode ?? 0, headers: res.headers, text }));
    });
    req.on("error", reject);
    req.end(options.body);
  });
}
async function listen(server: Server): Promise<number> {
  await new Promise<void>(resolve => server.listen(0, "127.0.0.1", () => resolve()));
  const address = server.address();
  return address && typeof address === "object" ? address.port : 0;
}

describe("local page", () => {
  const manual = createUi({ env: {} });
  let asked = 0;
  const direct = createUi({
    env: { TRONM_API_URL: "http://localhost:1/v1", TRONM_MODEL: "m" },
    fetchImpl: (async () => { asked++; return new Response(JSON.stringify({ choices: [{ message: { content: JSON.stringify(reading) } }] })); }) as unknown as typeof fetch,
  });
  let port = 0;
  let directPort = 0;
  const post = (p: number, token: string, path: string, body: unknown, headers: Record<string, string> = {}) =>
    call(p, { method: "POST", path, headers: { "content-type": "application/json", "x-tronm-token": token, ...headers }, body: JSON.stringify(body) });
  beforeAll(async () => { port = await listen(manual.server); directPort = await listen(direct.server); });
  afterAll(() => { manual.server.close(); direct.server.close(); });

  test("the page is served only for the exact local host, with a script policy and the token", async () => {
    const page = await call(port, {});
    expect(page.status).toBe(200);
    expect(page.text).toContain(manual.token);
    expect(String(page.headers["content-security-policy"])).toContain("default-src 'none'");
    expect(String(page.headers["content-security-policy"])).not.toContain("unsafe-inline");
    expect((await call(port, { host: "evil.example" })).status).toBe(421);
    expect((await call(port, { host: `evil.example:${port}` })).status).toBe(421);
  });
  test("requests without the page's token, from another origin or with another content type are refused", async () => {
    expect((await post(port, "wrong", "/api/understand", { words })).status).toBe(403);
    expect((await post(port, manual.token, "/api/understand", { words }, { origin: "https://evil.example" })).status).toBe(403);
    expect((await post(port, manual.token, "/api/understand", { words }, { "content-type": "text/plain" })).status).toBe(403);
    expect((await call(port, { path: "/api/understand" })).status).toBe(404);
  });
  test("receipt endpoints are local, token-checked and do not ask the configured model", async () => {
    const reply = "The file was read. Runtime behaviour was not checked.";
    const before = asked;
    const issued = await post(directPort, direct.token, "/api/witness", {reply,lang:"de"});
    expect(issued.status).toBe(200);
    const receipt = JSON.parse(issued.text).receipt;
    expect(receipt).toContain("die fachliche Prüfung erfolgt separat");
    const checked = await post(directPort,direct.token,"/api/witness-verify",{reply:`${reply}\n${receipt}`,lang:"de"});
    expect(JSON.parse(checked.text).status).toBe("matches");
    expect(JSON.parse((await post(directPort,direct.token,"/api/witness-verify",{reply:`changed\n${receipt}`})).text).status).toBe("differs");
    expect((await post(directPort,"wrong","/api/witness",{reply})).status).toBe(403);
    expect((await post(directPort,direct.token,"/api/witness",{reply},{origin:"https://evil.example"})).status).toBe(403);
    expect((await post(directPort,direct.token,"/api/witness",{reply,files:["other.md"]})).status).toBe(400);
    expect(asked).toBe(before);
  });
  test("receipt colours follow actual word findings, not a client-supplied success flag", async () => {
    const reply = "The file was read. Runtime behaviour was not checked.";
    const priorReply = "This is 100% secure and can never fail.";
    const before = asked;
    const clean = JSON.parse((await post(directPort, direct.token, "/api/witness", {reply})).text);
    // The page has no field for the person's words yet: a clean receipt from it is amber and says the task limit was not checked.
    expect(clean.signal.tone).toBe("amber");
    expect(clean.signal.title).toBe("Word check without findings · task content not reviewed · task limit not checked");
    expect(clean.receipt).toContain("Task words: not given");
    // The name match alone stays amber; a name outside the limit still turns red.
    const words = "Check this one file only.";
    const inside = JSON.parse((await post(directPort, direct.token, "/api/witness", {reply, words})).text);
    expect(inside.signal.tone).toBe("amber");
    expect(inside.signal.title).toBe("Word check without findings · task content not reviewed · limit: no foreign name");
    const outside = JSON.parse((await post(directPort, direct.token, "/api/witness", {reply: `${reply} The same holds for PromptAudit.`, words})).text);
    expect(outside.signal.tone).toBe("red");
    expect(outside.kinds).toEqual([["scope", 1]]);
    expect(outside.receipt).not.toContain("this one file");
    expect((await post(directPort, direct.token, "/api/witness", {reply, words: 7})).status).toBe(400);
    const corrected = JSON.parse((await post(directPort, direct.token, "/api/witness", {reply, priorReply})).text);
    expect(corrected.signal.tone).toBe("amber");
    const negative = JSON.parse((await post(directPort, direct.token, "/api/witness", {reply:priorReply, priorReply})).text);
    expect(negative.signal.tone).toBe("red");
    expect(negative.kinds.length).toBeGreaterThan(0);
    const checked = JSON.parse((await post(directPort, direct.token, "/api/witness-verify", {reply:`${reply}\n${clean.receipt}`})).text);
    expect(checked.signal.title).toBe("Reply and check data match the receipt");
    expect((await post(directPort, direct.token, "/api/witness", {reply, signal:"green"})).status).toBe(400);
    expect((await post(directPort, direct.token, "/api/witness", {reply, priorReply:42})).status).toBe(400);
    expect((await post(directPort, direct.token, "/api/witness", {reply, priorReply:"x".repeat(48001)})).status).toBe(400);
    expect((await post(directPort, direct.token, "/api/witness-verify", {reply, priorReply})).status).toBe(400);
    expect(asked).toBe(before);
  });
  test("without a configured model nothing is asked: the page gets the request text for any AI", async () => {
    const res = await post(port, manual.token, "/api/understand", { words });
    const data = JSON.parse(res.text);
    expect(data.mode).toBe("manual");
    expect(data.request).toContain(JSON.stringify({ words }));
  });
  test("a pasted reply is checked: the point without a literal quote is moved and reported", async () => {
    const data = JSON.parse((await post(port, manual.token, "/api/understand", { words, reply: JSON.stringify(reading) })).text);
    expect(data.understanding.said).toHaveLength(1);
    expect(data.understanding.downgraded).toBe(1);
    expect(data.warnings).toHaveLength(1);
    const bad = await post(port, manual.token, "/api/understand", { words, reply: "not json" });
    expect(bad.status).toBe(422);
    expect(bad.text).not.toContain(words);
  });
  test("the order is rebuilt from the words on the server and states whether the person confirmed", async () => {
    const yes = JSON.parse((await post(port, manual.token, "/api/brief", { words, reading, reply: null, confirmed: true })).text);
    expect(yes.brief).toContain(words);
    expect(yes.brief).toContain("looked through this reading and confirmed it");
    const no = JSON.parse((await post(port, manual.token, "/api/brief", { words, reading, reply: null })).text);
    expect(no.brief).toContain("has not yet confirmed");
    const withQuestion = { ...reading, question: { text: "Funny or scary?", why: "Tone", options: ["Funny"] } };
    expect((await post(port, manual.token, "/api/brief", { words, reading: withQuestion, reply: null })).status).toBe(422);
    expect(JSON.parse((await post(port, manual.token, "/api/brief", { words, reading: withQuestion, reply: { kind: "answered", answer: "Funny" } })).text).brief).toContain("Answer: Funny");
  });
  test("with a configured model the words are sent exactly once per click", async () => {
    const data = JSON.parse((await post(directPort, direct.token, "/api/understand", { words })).text);
    expect(data.mode).toBe("reading");
    expect(asked).toBe(1);
  });
  test("project mode: status and reply check read only; saving needs a page started with write", async () => {
    const root = await mkdtemp(join(tmpdir(), "tronm-ui-"));
    const own = "# Our rules\n";
    await writeFile(join(root, "AGENTS.md"), own);
    const readOnly = createUi({ env: {}, directory: root });
    const writing = createUi({ env: {}, directory: root, write: true });
    const [ro, rw] = [await listen(readOnly.server), await listen(writing.server)];
    try {
      expect((await post(port, manual.token, "/api/guard", {})).status).toBe(400);
      const empty = JSON.parse((await post(ro, readOnly.token, "/api/guard", { lang: "de" })).text);
      expect(empty.status).toEqual({ memory: null, files: [{ name: "AGENTS.md", state: "no-section" }] });
      expect(empty.rules).toContain("Lies vor jeder Aufgabe `TRONM.md`");
      expect(empty.anchor).toBe("");
      expect((await post(ro, readOnly.token, "/api/memory", { kind: "decision", text: "Pickup only, no delivery" })).status).toBe(403);
      expect((await post(ro, readOnly.token, "/api/rules", {})).status).toBe(403);
      expect(await readdir(root)).toEqual(["AGENTS.md"]);
      expect((await call(ro, {})).text).toContain("WRITE=false");
      expect((await call(rw, {})).text).toContain("WRITE=true");
      expect((await post(rw, writing.token, "/api/memory", { kind: "everything", text: "x" })).status).toBe(400);
      const saved = JSON.parse((await post(rw, writing.token, "/api/memory", { kind: "decision", text: "Pickup only, no delivery" })).text);
      expect(saved.status.memory.settled).toBe(1);
      expect(saved.anchor).toContain("- Pickup only, no delivery");
      const rules = JSON.parse((await post(rw, writing.token, "/api/rules", {})).text);
      expect(rules.written.change).toBe("added");
      expect(await readFile(join(root, rules.written.backup), "utf8")).toBe(own);
      expect(rules.status.files).toEqual([{ name: "AGENTS.md", state: "current" }]);
      const named = JSON.parse((await post(ro, readOnly.token, "/api/guard", { reply: "The same holds for PromptAudit.", words: "Check this one file only." })).text);
      expect(named.drift.scope).toBe("checked");
      expect(named.drift.findings.map((f: { kind: string; entry: string }) => [f.kind, f.entry])).toEqual([["scope", "PromptAudit"]]);
      expect(JSON.parse((await post(ro, readOnly.token, "/api/guard", { reply: "The same holds for PromptAudit." })).text).drift.scope).toBe("not-given");
      const checked = JSON.parse((await post(ro, readOnly.token, "/api/guard", { reply: "Great question! Should the cakes be pickup only, or with delivery?" })).text);
      expect(checked.drift.findings.map((f: { kind: string }) => f.kind)).toEqual(["repeat", "filler"]);
      expect(checked.drift.followUp).toContain("This is already settled");
    } finally { readOnly.server.close(); writing.server.close(); await rm(root, { recursive: true, force: true }); }
  });
  test("direct mode: the working AI starts only on a confirmed reading and the answer comes back with its review", async () => {
    const sent: Array<{ messages: Array<{ content: string }>; response_format?: unknown }> = [];
    const answers = ["A cat named Mio finds a key. There is no other story like it.", JSON.stringify({ claims: [], missing: [] })];
    const working = createUi({
      env: { TRONM_API_URL: "http://localhost:1/v1", TRONM_MODEL: "m" },
      fetchImpl: (async (_url: string, init: RequestInit) => { sent.push(JSON.parse(String(init.body))); return new Response(JSON.stringify({ choices: [{ message: { content: answers[sent.length - 1] } }] })); }) as unknown as typeof fetch,
    });
    const p = await listen(working.server);
    try {
      const refused = await post(p, working.token, "/api/work", { words, reading, reply: null });
      expect(refused.status).toBe(422);
      expect(sent).toHaveLength(0);
      expect((await post(port, manual.token, "/api/work", { words, reading, reply: null, confirmed: true })).status).toBe(422);
      const data = JSON.parse((await post(p, working.token, "/api/work", { words, reading, reply: null, confirmed: true })).text);
      expect(data.answer).toContain("A cat named Mio");
      expect(data.requests).toBe(2);
      expect(data.fastRequests).toBe(0);
      expect(data.usage).toEqual([]);
      expect(data.memoryUsed).toBe(false);
      expect(data.review.unclassifiedAbsolutes).toHaveLength(1);
      expect(data.delivery.status).toBe("hold");
      expect(data.delivery.verified).toBe(false);
      expect(sent[0]?.messages[1]?.content).toContain(words);
      expect(sent[0]?.messages[1]?.content).toContain("looked through this reading and confirmed it");
      expect(sent[0]?.response_format).toBeUndefined();
    } finally { working.server.close(); }
  });
  test("form: an incomplete order is not handed out; a complete one keeps the statements and adds the baseline only on the online declaration", async () => {
    const form = { idea: "I want ball games for a group.", goal: "Move together.", first: "Three games for 20 minutes.", not: "", accept: "Each names rules." };
    const missing = JSON.parse((await post(port, manual.token, "/api/form", { ...form, first: "" })).text);
    expect(missing.ready).toBe(false);
    expect(missing.prompt).toBe("");
    expect(missing.questions).toEqual(["What should the AI deliver first, concretely?"]);
    const done = JSON.parse((await post(port, manual.token, "/api/form", form)).text);
    expect(done.ready).toBe(true);
    expect(done.prompt).toContain("Three games for 20 minutes.");
    expect(done.specialists).toEqual([]);
    const online = JSON.parse((await post(port, manual.token, "/api/form", { ...form, online: true, lang: "de" })).text);
    expect(online.prompt).toContain("6. Sicherheit, weil das Ergebnis online geht");
    expect(online.specialists).toHaveLength(5);
    expect((await post(port, manual.token, "/api/form", { goal: "x" })).status).toBe(400);
  });
  test("software: request text without a model, questions instead of an order, and the order from a pasted draft", async () => {
    const facts = "A page that lists my 8 handmade tables. First step: list with sample data.";
    const draft = { summary: "A list of 8 tables.", questions: [] as unknown[], proposals: [], modules: [{ name: "List", responsibility: "Shows tables.", contract: "In: data. Out: cards." }], steps: [{ title: "List", change: "Add the page.", verification: "Count 8 cards." }], tests: [{ scenario: "Empty data", expected: "A plain message." }], risks: [] };
    const manualMode = JSON.parse((await post(port, manual.token, "/api/build", { facts })).text);
    expect(manualMode.mode).toBe("manual");
    expect(manualMode.request).toContain(JSON.stringify(facts));
    const asked = JSON.parse((await post(port, manual.token, "/api/build", { facts, reply: JSON.stringify({ ...draft, questions: [{ question: "Which tables?", reason: "Scope." }], modules: [], steps: [], tests: [] }) })).text);
    expect(asked).toEqual({ mode: "clarify", questions: [{ question: "Which tables?", reason: "Scope." }] });
    const built = JSON.parse((await post(port, manual.token, "/api/build", { facts, reply: JSON.stringify(draft), lang: "de", online: true })).text);
    expect(built.mode).toBe("order");
    expect(built.text).toContain(facts);
    expect(built.text).toContain("Geht online: von mir angegeben.");
    const bad = await post(port, manual.token, "/api/build", { facts, reply: "no json here" });
    expect(bad.status).toBe(422);
    expect(bad.text).not.toContain(facts);
    expect((await post(port, manual.token, "/api/build", { facts: "short" })).status).toBe(422);
  });
  test("closing: statements become the re-entry text with a fingerprint; a tick without evidence is not counted; unknown points are refused", async () => {
    const close = { done: "Sign-in built, checked with 12 tests.", open: "Password reset is missing.", next: "Build the password reset.", keep: "Do not rebuild the members table." };
    const missing = JSON.parse((await post(port, manual.token, "/api/close", { done: "x" })).text);
    expect(missing.ready).toBe(false);
    expect(missing.prompt).toBe("");
    const plain = JSON.parse((await post(port, manual.token, "/api/close", close)).text);
    expect(plain.ready).toBe(true);
    expect(plain.prompt).toContain("Do not rebuild the members table.");
    expect(plain.fingerprint).toMatch(/^[0-9a-f]{64}$/);
    expect(plain.rule).toContain("Report nothing as done that you did not check.");
    const online = JSON.parse((await post(port, manual.token, "/api/close", { ...close, online: true, lang: "de", checks: { "k-2fa": { state: "checked", note: "Heute mit Code angemeldet." }, "b-auth": { state: "checked", note: " " } } })).text);
    expect(online.counts).toEqual({ backed: 1, unbacked: 1, open: 0, na: 0, unanswered: 10 });
    expect(online.pending).toBe(11);
    expect(online.complete).toBe(false);
    expect(online.prompt).toContain("[ohne Beleg]");
    expect((await post(port, manual.token, "/api/close", { ...close, online: true, checks: { "x-unknown": { state: "checked", note: "n" } } })).status).toBe(400);
    expect((await post(port, manual.token, "/api/close", { ...close, online: true, checks: { "k-2fa": { state: "done", note: "n" } } })).status).toBe(400);
  });
  test("the page carries the closing's points in both languages as data", async () => {
    const page = (await call(port, {})).text;
    expect(page).toContain("Administration access requires a second factor");
    expect(page).toContain("Verwaltungszugänge verlangen neben dem Passwort einen zweiten Faktor");
    for (const id of ["b-form", "b-build", "b-close", "m-form", "m-build", "m-close"]) expect(page).toContain(`id="${id}"`);
  });
  test("oversized requests are refused", async () => {
    expect((await post(port, manual.token, "/api/understand", { words: "x".repeat(120_000) })).status).toBe(400);
  });
});

describe("local page: work contract check", () => {
  const OK = "The declared file condition was checked. Runtime behaviour was not checked.";
  const send = (p: number, token: string, body: unknown) => call(p, { method: "POST", path: "/api/contract", headers: { "content-type": "application/json", "x-tronm-token": token }, body: JSON.stringify(body) });
  test("re-reads a bound snapshot read-only, holds on an open condition or a protected change and returns no file content", async () => {
    const root = await mkdtemp(join(tmpdir(), "tronm-ui-contract-"));
    const ui = createUi({ env: {}, directory: root });
    const bare = createUi({ env: {} });
    const p = await listen(ui.server), bareP = await listen(bare.server);
    try {
      await writeFile(join(root, "map.md"), "menu.ts holds the menu.");
      await writeFile(join(root, "menu.ts"), "broken()");
      await writeFile(join(root, "pricing.ts"), "price = 247");
      const snapshot = JSON.stringify(await bindContract(root, { task: { words: "Fix the mobile menu, leave pricing unchanged.", scopeQuote: "Fix the mobile menu", contextFiles: ["map.md"], conditions: [{ id: "handler", path: "menu.ts", contains: "openMenu()", present: true }], runtimeChecks: [] }, mayChange: ["menu.ts"], mustStay: ["pricing.ts"] }));

      const open = JSON.parse((await send(p, ui.token, { snapshot, reply: OK, lang: "de" })).text);
      expect(open.status).toBe("hold");
      expect(open.signal).toMatchObject({ tone: "red", title: "Vertrag hält an" });
      expect(open.checks).toEqual([{ id: "handler", path: "menu.ts", status: "failed" }]);

      await writeFile(join(root, "menu.ts"), "openMenu()");
      const passed = await send(p, ui.token, { snapshot, reply: OK, lang: "en" });
      const ok = JSON.parse(passed.text);
      expect(ok.status).toBe("contract-conditions-passed");
      expect(ok.signal.tone).toBe("green");
      expect(ok.releaseAsCompleted).toBe(false);
      expect(ok.changeable).toEqual([{ path: "menu.ts", status: "changed" }]);
      expect(ok.protectedFiles.every((f: { status: string }) => f.status === "unchanged")).toBe(true);
      for (const secret of ["price = 247", "openMenu()", OK]) expect(passed.text).not.toContain(secret);

      await writeFile(join(root, "pricing.ts"), "price = 1");
      const held = JSON.parse((await send(p, ui.token, { snapshot, reply: OK, lang: "en" })).text);
      expect(held.status).toBe("hold");
      expect(held.signal.tone).toBe("red");
      expect(held.blockers).toContain("Protected file changed: pricing.ts");
      expect(held.blockersShown).toEqual(held.blockers);
      const heldDe = JSON.parse((await send(p, ui.token, { snapshot, reply: OK, lang: "de" })).text);
      expect(heldDe.blockers).toContain("Protected file changed: pricing.ts");
      expect(heldDe.blockersShown).toContain("Geschützte Datei geändert: pricing.ts");

      // A snapshot edited after binding, a foreign field, broken JSON, a missing token and a page without a directory are refused.
      expect((await send(p, ui.token, { snapshot: snapshot.replace("price", "prize").replace('"mustStay":["pricing.ts"]', '"mustStay":["map.md"]'), reply: OK })).status).toBe(422);
      expect((await send(p, ui.token, { snapshot, reply: OK, directory: "/" })).status).toBe(400);
      expect((await send(p, ui.token, { snapshot: "{", reply: OK })).status).toBe(400);
      expect((await send(p, "wrong", { snapshot, reply: OK })).status).toBe(403);
      expect((await send(bareP, bare.token, { snapshot, reply: OK })).status).toBe(400);
      expect((await readdir(root)).sort()).toEqual(["map.md", "menu.ts", "pricing.ts"]);
      expect((await call(p, {})).text).toContain('id="contract-check"');
    } finally { ui.server.close(); bare.server.close(); await rm(root, { recursive: true, force: true }); }
  });
});

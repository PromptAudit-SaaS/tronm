import { describe, expect, test } from "bun:test";
import { mkdtemp, rm, writeFile, readdir, readFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { spawnSync } from "node:child_process";
import { fileURLToPath } from "node:url";
import { MCP_TOOLS, callTool, clientConfig, handle, type McpContext } from "./mcp";
import { addEntry, emptyMemory, serializeMemory, MEMORY_FILE } from "./memory";
import { verifyWitness } from "./witness";
import { AUTO_LINE, HANDOVER_FILE, WAIT_LINE, serializeHandover } from "./resume";

const context: McpContext = { version: "9.9.9", directory: null, date: () => "2026-12-16" };
const words = "ich wil ein spil mit einem drachen der feuer macht und man kan fligen";
const reading = (question = "") => ({
  language: "de", goal: "Die Person möchte ein Spiel mit einem Drachen, der Feuer macht.",
  said: [{ point: "Ein Spiel.", quote: "ich wil ein spil" }, { point: "Mit 3 Leveln.", quote: "drei level" }],
  possible: [], open: ["Was man im Spiel tun soll."], expertise: ["Spielgestaltung"],
  question: { text: question, why: question ? "Richtung" : "", options: question ? ["Neu bauen", "Fertiges suchen"] : [] },
});
const facts = "A booking page for a small bakery where customers reserve cakes for pickup.";
const draft = {
  summary: "A booking page.", questions: [], proposals: [],
  modules: [{ name: "Form", responsibility: "Takes the reservation.", contract: "Name, cake, day." }],
  steps: [{ title: "Form", change: "Add the form.", verification: "Submit one reservation." }],
  tests: [{ scenario: "Empty name", expected: "Refused for up to 250 entries." }], risks: [],
};
const data = async (name: string, input: unknown, ctx = context) => {
  const result = await callTool(name, input, ctx);
  return { result, payload: (result.structuredContent ?? {}) as Record<string, any> };
};

describe("connection for AI clients", () => {
  test("understand hands out the instructions and the unchanged words, and no order", async () => {
    const { result, payload } = await data("understand", { words });
    expect(result.isError).toBeUndefined();
    expect(payload["instructions"]).toContain(JSON.stringify({ words }));
    expect(payload["order"]).toBeUndefined();
    expect((await callTool("understand", { words: "a" }, context)).isError).toBe(true);
    expect((await callTool("understand", { words, extra: 1 }, context)).isError).toBe(true);
  });
  test("check_reading moves an unquoted point, reports the invented number and builds the order", async () => {
    const { payload } = await data("check_reading", { words, reading: reading() });
    expect(payload["status"]).toBe("order");
    expect(payload["statedPoints"]).toBe(1);
    expect(payload["movedToPossible"]).toBe(1);
    expect(payload["warnings"].join(" ")).toContain("3");
    expect(payload["order"]).toContain(words);
    expect(payload["order"]).toContain("noch nicht bestätigt");
    expect(payload["confirmed"]).toBe(false);
    const confirmed = await data("check_reading", { words, reading: JSON.stringify(reading()), confirmed: true });
    expect(confirmed.payload["order"]).toContain("durchgesehen und bestätigt");
  });
  test("a reading with a question yields the question and no order until answered or skipped", async () => {
    const open = await data("check_reading", { words, reading: reading("Neu bauen oder ein fertiges Spiel?") });
    expect(open.payload["status"]).toBe("question");
    expect(open.payload["order"]).toBeUndefined();
    expect(open.payload["question"].options).toEqual(["Neu bauen", "Fertiges suchen"]);
    const answered = await data("check_reading", { words, reading: reading("Neu bauen oder ein fertiges Spiel?"), answer: "Neu bauen" });
    expect(answered.payload["order"]).toContain("Antwort: Neu bauen");
    const skipped = await data("check_reading", { words, reading: reading("Neu bauen oder ein fertiges Spiel?"), skip: true });
    expect(skipped.payload["status"]).toBe("order");
    expect((await callTool("check_reading", { words, reading: { goal: 5 } }, context)).isError).toBe(true);
  });
  test("plan_software and check_plan: questions stop the order, a full draft gives it with the number hint", async () => {
    const plan = await data("plan_software", { facts, online: true });
    expect(plan.payload["instructions"]).toContain("stated by the person");
    const order = await data("check_plan", { facts, draft });
    expect(order.payload["mode"]).toBe("order");
    expect(order.payload["order"]).toContain(facts);
    expect(order.payload["numbersNotInStatements"]).toEqual(["250"]);
    const clarify = await data("check_plan", { facts, draft: { ...draft, questions: [{ question: "Who pays how?", reason: "Changes the parts." }] } });
    expect(clarify.payload["mode"]).toBe("clarify");
    expect(clarify.payload["order"]).toBeUndefined();
    expect((await callTool("check_plan", { facts, draft: { ...draft, steps: [] } }, context)).isError).toBe(true);
    expect((await callTool("check_plan", { facts, draft, lang: "fr" }, context)).isError).toBe(true);
  });
  test("working_agreement and check_reply use TRONM.md only when a directory was given, and never write", async () => {
    const rulesOnly = await data("working_agreement", {});
    expect(rulesOnly.payload["source"]).toBe("rules-only");
    const root = await mkdtemp(join(tmpdir(), "tronm-mcp-"));
    try {
      let memory = addEntry(emptyMemory(), "project", "Booking page for a bakery.", "2026-12-16");
      memory = addEntry(memory, "rejected", "Online payment by credit card at booking.", "2026-12-16");
      await writeFile(join(root, MEMORY_FILE), serializeMemory(memory));
      const ctx = { ...context, directory: root };
      const agreement = await data("working_agreement", { lang: "de" }, ctx);
      expect(agreement.payload["source"]).toBe(MEMORY_FILE);
      expect(agreement.payload["agreement"]).toContain("Booking page for a bakery.");
      const reply = "Great question! I suggest we add online payment by credit card at booking. Everything is done and fully secure.";
      const checked = await data("check_reply", { reply }, ctx);
      const kinds = checked.payload["findings"].map((f: { kind: string }) => f.kind);
      expect(kinds).toContain("rejected");
      expect(kinds).toContain("report");
      expect(checked.payload["correction"]).not.toBe("");
      const without = await data("check_reply", { reply });
      expect(without.payload["memoryUsed"]).toBe(false);
      expect(without.payload["findings"].map((f: { kind: string }) => f.kind)).not.toContain("rejected");
      expect(await readdir(root)).toEqual([MEMORY_FILE]);
    } finally { await rm(root, { recursive: true, force: true }); }
  });
  test("protocol: initialize, list, unknown method, notification, unknown tool", async () => {
    const init = await handle({ jsonrpc: "2.0", id: 1, method: "initialize", params: { protocolVersion: "2024-11-05" } }, context);
    expect(init?.result).toMatchObject({ protocolVersion: "2024-11-05", serverInfo: { name: "tronm", version: "9.9.9" } });
    const list = await handle({ jsonrpc: "2.0", id: 2, method: "tools/list" }, context);
    expect((list?.result as { tools: unknown[] }).tools).toHaveLength(MCP_TOOLS.length);
    expect(await handle({ jsonrpc: "2.0", method: "notifications/initialized" }, context)).toBeNull();
    expect((await handle({ jsonrpc: "2.0", id: 3, method: "resources/list" }, context))?.error?.code).toBe(-32601);
    expect((await handle({ id: 4, method: "ping" }, context))?.error?.code).toBe(-32600);
    expect((await callTool("write_file", {}, context)).isError).toBe(true);
    for (const tool of MCP_TOOLS) expect(tool.annotations.readOnlyHint).toBe(true);
  });
  test("the client entry names the program, the command and the directory, nothing else", () => {
    expect(JSON.parse(clientConfig("/usr/bin/node", "/x/cli.js", "/p"))).toEqual({ mcpServers: { tronm: { command: "/usr/bin/node", args: ["/x/cli.js", "mcp", "--dir", "/p"] } } });
    expect(JSON.parse(clientConfig("/usr/bin/node", "/x/cli.js", null)).mcpServers.tronm.args).toEqual(["/x/cli.js", "mcp"]);
  });
});

describe("built CLI as a connection", () => {
  const cli = fileURLToPath(new URL("../dist/cli.js", import.meta.url));
  const env = Object.fromEntries(Object.entries(process.env).filter(([key]) => !key.startsWith("TRONM_")));
  test("a real process answers line by line on stdout only and ends with its input", () => {
    const lines = [
      { jsonrpc: "2.0", id: 1, method: "initialize", params: { protocolVersion: "2025-06-18", capabilities: {}, clientInfo: { name: "t", version: "1" } } },
      { jsonrpc: "2.0", method: "notifications/initialized" },
      { jsonrpc: "2.0", id: 2, method: "tools/list" },
      { jsonrpc: "2.0", id: 3, method: "tools/call", params: { name: "check_reading", arguments: { words, reading: reading() } } },
    ].map(line => JSON.stringify(line)).join("\n") + "\nnot json\n";
    const result = spawnSync("node", [cli, "mcp"], { encoding: "utf8", env, input: lines });
    expect(result.status).toBe(0);
    const replies = result.stdout.trim().split("\n").map(line => JSON.parse(line));
    expect(replies).toHaveLength(4);
    expect(replies[0].result.serverInfo.version).toBe(spawnSync("node", [cli, "--version"], { encoding: "utf8", env }).stdout.trim());
    expect(replies[1].result.tools.map((t: { name: string }) => t.name)).toEqual(["draft_guide", "prepare_guide", "assess_guide_step", "prepare_answer", "assess_answer", "prepare_task", "assess_task", "prepare_contract", "assess_contract", "understand", "check_reading", "plan_software", "check_plan", "working_agreement", "check_reply", "witness_step", "read_closing", "suggest_context", "read_skeleton", "find_symbol"]);
    expect(replies[2].result.structuredContent.status).toBe("order");
    expect(replies[3].error.code).toBe(-32700);
  });
  test("--config prints a valid entry pointing at this program and writes nothing", async () => {
    const root = await mkdtemp(join(tmpdir(), "tronm-mcp-"));
    try {
      const result = spawnSync("node", [cli, "mcp", "--config", "--dir", root], { encoding: "utf8", env });
      expect(result.status).toBe(0);
      const entry = JSON.parse(result.stdout).mcpServers.tronm;
      expect(entry.args.slice(1, 3)).toEqual(["mcp", "--dir"]);
      expect(entry.args[0].endsWith("cli.js")).toBe(true);
      expect(result.stderr).toContain("Nothing was written");
      expect(await readdir(root)).toEqual([]);
      expect(spawnSync("node", [cli, "mcp", "--dir", join(root, "missing")], { encoding: "utf8", env, input: "" }).status).toBe(1);
    } finally { await rm(root, { recursive: true, force: true }); }
  });
});

describe("step receipts through the AI connection", () => {
  test("the description states use, siblings, return fields and limits", () => {
    const tool = MCP_TOOLS.find(t => t.name === "witness_step");
    for (const part of ["check_reply instead", "assess_task", "append unchanged", "Never write or edit receipt lines yourself", "factual review is separate", "12 named source files", "48000 characters", "files without a directory fail"]) expect(tool?.description).toContain(part);
  });
  test("each call gets the next step of one session; a refused call is not counted; another connection is another session", async () => {
    const ctx: McpContext = { ...context };
    const reply = "The file was read. Runtime behaviour was not checked.";
    const first = await data("witness_step", { reply, lang: "de" }, ctx);
    expect(first.result.isError).toBeUndefined();
    expect(first.payload["step"]).toBe(1);
    expect(first.payload["receipt"]).toContain(`Code: ${first.payload["code"]}`);
    expect(first.payload["receipt"]).toContain(`Sitzung: ${first.payload["session"]} · Schritt 1`);
    expect(first.payload["memory"]).toBe("not-read");
    expect(first.payload["findings"]).toEqual([]);
    expect(first.payload["receipt"]).toContain("Nachweis: Dokumentiert das lokale Wortprüfergebnis");
    expect(first.payload["receipt"]).toContain("Status: Wortprüfung bestanden");
    expect((await verifyWitness(`${reply}\n${first.payload["receipt"]}`, null, "9.9.9")).status).toBe("matches");
    expect((await callTool("witness_step", { reply, files: ["menu.ts"] }, ctx)).isError).toBe(true);
    expect((await callTool("witness_step", { reply, previous: "nope" }, ctx)).isError).toBe(true);
    expect((await callTool("witness_step", { reply, note: "x" }, ctx)).isError).toBe(true);
    const second = await data("witness_step", { reply: "Everything is done and 100% secure.", previous: first.payload["code"] }, ctx);
    expect(second.payload["step"]).toBe(2);
    expect(second.payload["session"]).toBe(first.payload["session"]);
    expect(second.payload["findings"].length).toBeGreaterThan(0);
    expect(second.payload["correction"]).not.toBe("");
    expect(second.payload["receipt"]).toContain(`Previous receipt: ${first.payload["code"]}`);
    const elsewhere = await data("witness_step", { reply }, { ...context });
    expect(elsewhere.payload["step"]).toBe(1);
    expect(elsewhere.payload["session"]).not.toBe(first.payload["session"]);
  });
  test("with a project directory the named file and TRONM.md are hashed and nothing is written", async () => {
    const root = await mkdtemp(join(tmpdir(), "tronm-witness-mcp-"));
    try {
      await writeFile(join(root, MEMORY_FILE), serializeMemory(addEntry(emptyMemory(), "project", "Booking page.", "2026-12-16")));
      await writeFile(join(root, "menu.ts"), "openMenu()");
      const made = await data("witness_step", { reply: "menu.ts was read. Nothing else was checked.", files: ["menu.ts"] }, { ...context, directory: root });
      expect(made.payload["memory"]).toBe("read");
      expect(made.payload["files"][0].sha256).toHaveLength(64);
      expect(JSON.stringify(made.payload)).not.toContain("openMenu()");
      expect((await readdir(root)).sort()).toEqual([MEMORY_FILE, "menu.ts"]);
    } finally { await rm(root, { recursive: true, force: true }); }
  });
});

describe("work contract through the AI connection", () => {
  test("descriptions state the limits the calls keep", async () => {
    const prepare = MCP_TOOLS.find(t => t.name === "prepare_contract"), assess = MCP_TOOLS.find(t => t.name === "assess_contract");
    expect(prepare?.description).toContain("no write is blocked");
    expect(assess?.description).toContain("TRONM itself writes nothing");
    const root = await mkdtemp(join(tmpdir(), "tronm-contract-mcp-"));
    try {
      await writeFile(join(root, "map.md"), "menu.ts is the menu."); await writeFile(join(root, "menu.ts"), "broken()"); await writeFile(join(root, "pricing.ts"), "price = 247");
      const ctx = { ...context, directory: root };
      const contract = { task: { words: "Fix the mobile menu, leave pricing unchanged.", scopeQuote: "mobile menu", contextFiles: ["map.md"], conditions: [{ id: "menu", path: "menu.ts", contains: "openMenu()", present: true }], runtimeChecks: [] }, mayChange: ["menu.ts"], mustStay: ["pricing.ts"] };
      expect((await callTool("prepare_contract", { contract }, context)).isError).toBe(true);
      const p = await data("prepare_contract", { contract }, ctx);
      expect(JSON.stringify(p.payload)).not.toContain("price = 247");
      await writeFile(join(root, "menu.ts"), "openMenu()");
      const input = { contractRef: p.payload["contractRef"], reply: "The file condition passed. Runtime not checked.", claimsComplete: false };
      const ok = await data("assess_contract", input, ctx);
      expect(ok.payload["status"]).toBe("contract-conditions-passed");
      expect(ok.payload["releaseAsCompleted"]).toBe(false);
      expect((await callTool("assess_contract", input, { ...ctx })).isError).toBe(true);
      await writeFile(join(root, "pricing.ts"), "1");
      const held = await data("assess_contract", input, ctx);
      expect(held.payload["status"]).toBe("hold");
      expect(held.payload["lessons"][0].command).toContain("memory add rule");
      expect(await readFile(join(root, "pricing.ts"), "utf8")).toBe("1");
    } finally { await rm(root, { recursive: true, force: true }); }
  });
  test("linked review travels through assessment and witness, never falling back on file-only success", async () => {
    const root = await mkdtemp(join(tmpdir(), "tronm-linked-mcp-"));
    try {
      await writeFile(join(root, "map.md"), "Menu map"); await writeFile(join(root, "menu.ts"), "broken()");
      const ctx = { ...context, directory: root }, words = "Fix the mobile menu";
      const contract = { task: { words, scopeQuote: words, contextFiles: ["map.md"], conditions: [{ id: "menu", path: "menu.ts", contains: "openMenu()", present: true }], runtimeChecks: [] }, mayChange: ["menu.ts"], review: { reading: { language: "en", goal: words, said: [{ point: words, quote: words }], possible: [], open: [], expertise: [], question: { text: "", why: "", options: [] } }, confirmed: true, answerPlan: { words, requirements: [{ id: "menu", quote: words }] } } };
      const p = await data("prepare_contract", { contract }, ctx);
      await writeFile(join(root, "menu.ts"), "openMenu()");
      const reply = "The declared menu condition passed.", input = { contractRef: p.payload["contractRef"], reply, claimsComplete: false };
      expect((await data("assess_contract", input, ctx)).payload["status"]).toBe("hold");
      const answer = { reply, coverage: [{ id: "menu", quote: reply }], claims: [{ quote: reply, kind: "fact", source: { path: "menu.ts", quote: "openMenu()" } }] };
      expect((await data("assess_contract", { ...input, answer }, ctx)).payload["status"]).toBe("contract-conditions-passed");
      expect((await data("witness_step", { ...input, words }, ctx)).payload["contractStatus"]).toBe("hold");
      expect((await data("witness_step", { ...input, words, answer }, ctx)).payload["contractStatus"]).toBe("contract-conditions-passed");
      for (const suffix of ["\n", "\r\n", "  \n", "\nCafe\u0301"]) {
        const original = reply + suffix, exactAnswer = { ...answer, reply: original };
        expect((await data("assess_contract", { ...input, reply: original, answer: exactAnswer }, ctx)).payload["status"]).toBe("contract-conditions-passed");
        expect((await data("witness_step", { ...input, reply: original, words, answer: exactAnswer }, ctx)).payload["contractStatus"]).toBe("contract-conditions-passed");
        expect((await callTool("witness_step", { ...input, reply: original, words, answer: { ...exactAnswer, reply: original + " Different" } }, ctx)).isError).toBe(true);
      }
    } finally { await rm(root, { recursive: true, force: true }); }
  });
  test("witness_step prints the contract result of the same connection in the receipt", async () => {
    expect(MCP_TOOLS.find(t => t.name === "witness_step")?.description).toContain("an unknown or expired reference fails");
    const root = await mkdtemp(join(tmpdir(), "tronm-contract-witness-mcp-"));
    try {
      await writeFile(join(root, "map.md"), "menu.ts is the menu."); await writeFile(join(root, "menu.ts"), "broken()"); await writeFile(join(root, "pricing.ts"), "price = 247");
      const ctx = { ...context, directory: root };
      const contract = { task: { words: "Fix the mobile menu, leave pricing unchanged.", scopeQuote: "mobile menu", contextFiles: ["map.md"], conditions: [{ id: "menu", path: "menu.ts", contains: "openMenu()", present: true }], runtimeChecks: [] }, mayChange: ["menu.ts"], mustStay: ["pricing.ts"] };
      const p = await data("prepare_contract", { contract }, ctx);
      const reply = "The file condition passed. Runtime not checked.";
      const held = await data("witness_step", { reply, contractRef: p.payload["contractRef"], claimsComplete: false }, ctx);
      expect(held.payload["contractStatus"]).toBe("hold");
      expect(held.payload["contractBlockers"]).toEqual(["File condition not passed: menu"]);
      expect(held.payload["receipt"]).toStartWith("🔴 TRONM · Work contract held");
      expect(held.payload["step"]).toBe(1);
      await writeFile(join(root, "menu.ts"), "openMenu()");
      const ok = await data("witness_step", { reply, contractRef: p.payload["contractRef"], claimsComplete: false, previous: held.payload["code"] }, ctx);
      expect(ok.payload["contractStatus"]).toBe("contract-conditions-passed");
      expect(ok.payload["receipt"]).toContain(`Work contract: ${p.payload["contractId"].slice(0, 12)} · snapshot ${p.payload["snapshotCode"].slice(0, 12)} · conditions passed · 0 hold reason(s)`);
      expect(ok.payload["step"]).toBe(2);
      // Refused calls leave no gap in the numbering and never fall back to a receipt without the contract.
      expect((await callTool("witness_step", { reply, contractRef: "nope", claimsComplete: false }, ctx)).isError).toBe(true);
      expect((await callTool("witness_step", { reply, contractRef: p.payload["contractRef"] }, ctx)).isError).toBe(true);
      expect((await callTool("witness_step", { reply, claimsComplete: true }, ctx)).isError).toBe(true);
      expect((await callTool("witness_step", { reply, contractRef: p.payload["contractRef"], claimsComplete: false }, { ...ctx })).isError).toBe(true);
      expect((await data("witness_step", { reply }, ctx)).payload["step"]).toBe(3);
      expect(JSON.stringify(ok.payload)).not.toContain("price = 247");
    } finally { await rm(root, { recursive: true, force: true }); }
  });
});

describe("task-bound evidence through the AI connection", () => {
  test("tools publish their scope and limits; no completion certification is promised", () => {
    const prepare = MCP_TOOLS.find(t => t.name === "prepare_task");
    const assess = MCP_TOOLS.find(t => t.name === "assess_task");
    expect(prepare?.description).toContain("128 KiB/file");
    expect(prepare?.description).toContain("30-minute expiry");
    expect(assess?.description).toContain("releaseAsCompleted is always false");
    expect(assess?.description).toContain("No scripts");
  });
  test("a real context binds a task; edits are re-read and another context cannot reuse the reference", async () => {
    const root = await mkdtemp(join(tmpdir(), "tronm-task-mcp-"));
    try {
      await writeFile(join(root, "map.md"), "menu.ts is the menu.");
      await writeFile(join(root, "menu.ts"), "openMenu()");
      const ctx = { ...context, directory: root };
      const task = { words: "Fix the mobile menu.", scopeQuote: "mobile menu", contextFiles: ["map.md"], conditions: [{ id: "menu", path: "menu.ts", contains: "openMenu()", present: true }], runtimeChecks: [] };
      expect((await callTool("prepare_task", { task }, context)).isError).toBe(true);
      const p = await data("prepare_task", { task }, ctx);
      expect(p.result.isError).toBeUndefined();
      const input = { taskId: p.payload["taskId"], reply: "The file condition passed. Runtime not checked.", claimsComplete: false };
      expect((await data("assess_task", input, ctx)).payload["status"]).toBe("file-conditions-passed");
      expect((await callTool("assess_task", input, { ...ctx })).isError).toBe(true);
      await writeFile(join(root, "menu.ts"), "broken()");
      expect((await data("assess_task", input, ctx)).payload["status"]).toBe("hold");
      expect((await callTool("assess_task", { ...input, conditions: [] }, ctx)).isError).toBe(true);
      expect((await data("assess_task", { ...input, claimsComplete: true }, ctx)).payload["releaseAsCompleted"]).toBe(false);
      expect((await readdir(root)).sort()).toEqual(["map.md", "menu.ts"]);
    } finally { await rm(root, { recursive: true, force: true }); }
  });
});

describe("answer requirements through MCP", () => {
  test("bound coverage holds omissions and references cannot cross clients", async () => {
    const ctx = {...context};
    const prepared = await data("prepare_answer", {plan:{words:"Discuss facts and gaps",requirements:[{id:"facts",quote:"facts"},{id:"gaps",quote:"gaps"}]}},ctx);
    const submission={reply:"Facts need checking.",coverage:[{id:"facts",quote:"Facts need checking."}],claims:[{quote:"Facts need checking.",kind:"proposal"}]};
    const checked=await data("assess_answer",{answerId:prepared.payload["answerId"],submission},ctx);
    expect(checked.payload["status"]).toBe("hold"); expect(checked.payload["truthCertified"]).toBe(false);
    expect((await callTool("assess_answer",{answerId:prepared.payload["answerId"],submission},{...context})).isError).toBe(true);
    for(const name of ["prepare_answer","assess_answer"]){const tool=MCP_TOOLS.find(t=>t.name===name);expect(tool?.description).toContain("No model");}
  });
});

describe("the person's own words through the connection", () => {
  test("check_reply and witness_step run the name match only with words and say when it did not run", async () => {
    const reply = "A harder comparison would be a real task in PromptAudit.", limit = "This will be a task for the Tronm project itself.";
    for (const name of ["check_reply", "witness_step"]) expect(MCP_TOOLS.find(t => t.name === name)?.inputSchema.properties).toHaveProperty("words");
    expect(MCP_TOOLS.find(t => t.name === "check_reply")?.description).toContain("name match, not topic understanding");
    expect(MCP_TOOLS.find(t => t.name === "witness_step")?.description).toContain("a receipt issued without words says so and is not green");
    const none = await data("check_reply", { reply });
    expect(none.payload["scope"]).toBe("not-given");
    expect(none.payload["findings"]).toEqual([]);
    const found = await data("check_reply", { reply, words: limit });
    expect(found.payload["scope"]).toBe("checked");
    expect(found.payload["findings"].map((f: { kind: string; entry: string }) => [f.kind, f.entry])).toEqual([["scope", "PromptAudit"]]);
    expect(found.payload["correction"]).toContain("I limited the task");
    expect((await data("check_reply", { reply, words: "Is that the best task?" })).payload["scope"]).toBe("no-limit");
    const red = await data("witness_step", { reply, words: limit }, { ...context });
    expect(red.payload["receipt"]).toStartWith("🔴 TRONM");
    expect(red.payload["scope"]).toBe("checked");
    const amber = await data("witness_step", { reply }, { ...context });
    expect(amber.payload["receipt"]).toStartWith("🟡 TRONM · Word check without findings · task content not reviewed · task limit not checked");
    expect((await callTool("check_reply", { reply, words: 5 }, context)).isError).toBe(true);
  });
});
test("assess_task and assess_answer state that the bound words feed the name match", () => {
  for (const name of ["assess_task", "assess_answer"]) expect(MCP_TOOLS.find(t => t.name === name)?.description).toContain("nameMatch");
});
describe("closing, context proposal and brief results", () => {
  test("read_closing returns the saved closing with its state and never the automatic start; it needs --dir", async () => {
    const root = await mkdtemp(join(tmpdir(), "tronm-mcp-closing-"));
    try {
      const ctx: McpContext = { ...context, directory: root };
      expect((await callTool("read_closing", {}, context)).isError).toBe(true);
      expect((await callTool("read_closing", { auto: true }, ctx)).isError).toBe(true);
      expect((await data("read_closing", {}, ctx)).payload["status"]).toBe("none");
      const text = `Stand: Formular fertig.\n${WAIT_LINE.de}`;
      await writeFile(join(root, HANDOVER_FILE), await serializeHandover(text, "2026-12-21", "de"));
      const intact = await data("read_closing", {}, ctx);
      expect(intact.payload["status"]).toBe("intact");
      expect(intact.payload["text"]).toBe(text);
      expect(intact.payload["text"]).not.toContain(AUTO_LINE.de);
      expect(intact.payload["next"]).toContain("wait for the person's confirmation");
      const file = await readFile(join(root, HANDOVER_FILE), "utf8");
      await writeFile(join(root, HANDOVER_FILE), file.replace("Formular fertig", "Formular und Zahlung fertig"));
      const changed = await data("read_closing", {}, ctx);
      expect(changed.payload["status"]).toBe("changed");
      expect(changed.payload["next"]).toContain("unchecked");
      await writeFile(join(root, HANDOVER_FILE), "my own notes\n");
      expect((await callTool("read_closing", {}, ctx)).isError).toBe(true);
      expect(await readFile(join(root, HANDOVER_FILE), "utf8")).toBe("my own notes\n");
    } finally { await rm(root, { recursive: true, force: true }); }
  });
  test("suggest_context lists the files the words name with hashes, no contents, and needs --dir", async () => {
    const root = await mkdtemp(join(tmpdir(), "tronm-mcp-context-"));
    try {
      const ctx: McpContext = { ...context, directory: root };
      await writeFile(join(root, "webhook.js"), "export const retry = 3;\n");
      const task = "Change only webhook.js; .env stays, and see gone.ts.";
      expect((await callTool("suggest_context", { words: task }, context)).isError).toBe(true);
      expect((await callTool("suggest_context", { words: "" }, ctx)).isError).toBe(true);
      const { result, payload } = await data("suggest_context", { words: task }, ctx);
      expect(payload["contextFiles"]).toEqual(["webhook.js"]);
      expect(payload["confirmed"]).toBe(false);
      expect(payload["skipped"]).toEqual([{ name: "gone.ts", reason: "not-found", meaning: expect.any(String) }]);
      expect(result.content[0]?.text).not.toContain("retry = 3");
      expect((await data("suggest_context", { words: "Make it nicer." }, ctx)).payload["next"]).toContain("do not search the project");
    } finally { await rm(root, { recursive: true, force: true }); }
  });
  test("read_skeleton returns declaration lines of one named file without bodies or literal contents, and needs --dir", async () => {
    const root = await mkdtemp(join(tmpdir(), "tronm-mcp-skeleton-"));
    try {
      const ctx: McpContext = { ...context, directory: root };
      await writeFile(join(root, "tax.ts"), 'const KEY = "sk-live-1234";\nexport type Canton = "ZH" | "SG";\nexport function tax(income: number, canton: Canton = "ZH"): number {\n  const hidden = income * 0.2;\n  return hidden;\n}\n');
      await writeFile(join(root, "notes.md"), "# notes\n");
      await writeFile(join(root, "broken.ts"), "export function open() {\n  if (true) {\n");
      expect((await callTool("read_skeleton", { path: "tax.ts" }, context)).isError).toBe(true);
      for (const path of ["notes.md", "gone.ts", ".env", "../tax.ts", "secrets/tax.ts"]) expect((await callTool("read_skeleton", { path }, ctx)).isError).toBe(true);
      const { result, payload } = await data("read_skeleton", { path: "tax.ts" }, ctx);
      expect(payload["entries"]).toEqual([
        { line: 1, text: "const KEY = …" },
        { line: 2, text: 'export type Canton = "ZH" | "SG"' },
        { line: 3, text: 'export function tax(income: number, canton: Canton = "…"): number { … }' },
      ]);
      expect(payload["complete"]).toBe(true);
      expect((payload["file"] as { sha256: string }).sha256).toMatch(/^[0-9a-f]{64}$/);
      for (const absent of ["sk-live", "hidden", "0.2"]) expect(result.content[0]?.text).not.toContain(absent);
      const partial = (await data("read_skeleton", { path: "broken.ts" }, ctx)).payload;
      expect(partial["complete"]).toBe(false);
      expect(partial["next"]).toContain("partial");
    } finally { await rm(root, { recursive: true, force: true }); }
  });
  test("brief leaves out the words and the reply the caller passed in and changes no check result", async () => {
    const root = await mkdtemp(join(tmpdir(), "tronm-mcp-brief-"));
    try {
      const ctx: McpContext = { ...context, directory: root };
      await writeFile(join(root, "menu.ts"), "export function openMenu() {}\n");
      const taskWords = `Only the menu: add openMenu. ${"Background the person wrote. ".repeat(60)}`;
      const task = { words: taskWords, scopeQuote: "Only the menu", contextFiles: ["menu.ts"], conditions: [{ id: "menu", path: "menu.ts", contains: "openMenu()", present: true }], runtimeChecks: [] };
      const reply = `menu.ts now exports openMenu. ${"The change is described here. ".repeat(40)}`;
      const fullPrepared = await data("prepare_task", { task }, ctx);
      const briefPrepared = await data("prepare_task", { task, brief: true }, ctx);
      expect(briefPrepared.payload["originalWords"]).toBeUndefined();
      expect(briefPrepared.payload["omitted"]).toEqual([{ field: "originalWords", characters: taskWords.length, sha256: expect.stringMatching(/^[0-9a-f]{12}$/) }]);
      const full = await data("assess_task", { taskId: fullPrepared.payload["taskId"], reply, claimsComplete: false }, ctx);
      const brief = await data("assess_task", { taskId: briefPrepared.payload["taskId"], reply, claimsComplete: false, brief: true }, ctx);
      expect(full.payload["draftReply"]).toBe(reply);
      expect(brief.payload["draftReply"]).toBeUndefined();
      expect(brief.payload["omitted"].map((o: { field: string }) => o.field)).toEqual(["originalWords", "draftReply"]);
      for (const key of ["status", "releaseAsCompleted", "scopeQuote", "context", "changedContext", "checks", "pending", "blockers", "wording", "nameMatch", "boundary"]) expect(brief.payload[key]).toEqual(full.payload[key]);
      expect(brief.result.content[0]?.text).toBe(JSON.stringify(brief.payload));
      const fullSize = full.result.content[0]?.text.length ?? 0, briefSize = brief.result.content[0]?.text.length ?? 0;
      expect(briefSize).toBeLessThan(fullSize - taskWords.length - reply.length);
      expect((await callTool("assess_task", { taskId: briefPrepared.payload["taskId"], reply, claimsComplete: false, brief: "yes" }, ctx)).isError).toBe(true);
    } finally { await rm(root, { recursive: true, force: true }); }
  });
});

test("find_symbol returns metadata in both result forms and enforces its scope", async () => {
 const root=await mkdtemp(join(tmpdir(),"tronm-mcp-symbol-")); try {
 await writeFile(join(root,"a.ts"),"function Wanted() { return 'PRIVATE_BODY'; }\n");
 expect((await callTool("find_symbol",{name:"Wanted"},context)).isError).toBe(true); const ctx={...context,directory:root};
 for(const input of [{name:"../x"},{name:"Wanted",extra:true}]) expect((await callTool("find_symbol",input,ctx)).isError).toBe(true);
 const {result,payload}=await data("find_symbol",{name:"wanted"},ctx); expect(payload["matches"][0].name).toBe("Wanted"); expect(payload["complete"]).toBe(true); expect(JSON.parse(result.content[0]!.text)).toEqual(payload); expect(JSON.stringify(result)).not.toContain("PRIVATE_BODY");
 const d=MCP_TOOLS.find(t=>t.name === "find_symbol")!.description; for(const word of ["read_skeleton","suggest_context","complete","128 KiB","20 matches","--dir"]) expect(d).toContain(word);
 } finally { await rm(root,{recursive:true,force:true}); }
});

describe("tool definitions a client chooses from", () => {
  const names = MCP_TOOLS.map(t => t.name as string);
  const undescribed = (schema: unknown, at: string): string[] => {
    if (schema === null || typeof schema !== "object") return [];
    const node = schema as { properties?: Record<string, unknown>; items?: unknown };
    const found: string[] = [];
    for (const [key, value] of Object.entries(node.properties ?? {})) {
      const text = (value as { description?: unknown }).description;
      if (typeof text !== "string" || text.trim().length < 12) found.push(`${at}.${key}`);
      found.push(...undescribed(value, `${at}.${key}`));
    }
    if (node.items) found.push(...undescribed(node.items, `${at}[]`));
    return found;
  };
  test("every input field at every depth explains itself", () => {
    expect(MCP_TOOLS.flatMap(tool => undescribed(tool.inputSchema, tool.name))).toEqual([]);
  });
  test("every description says when to use the tool, which other tool to use instead and what comes back", () => {
    for (const tool of MCP_TOOLS) {
      const text: string = tool.description, parts = text.split("\n");
      const use = parts.find(line => line.startsWith("Use when: ")) ?? "";
      expect(parts.some(line => line.startsWith("Returns: "))).toBe(true);
      expect(parts.some(line => line.startsWith("Limits: "))).toBe(true);
      expect(use).toMatch(/ instead | first | Skip it /);
      expect(names.some(other => other !== tool.name && use.includes(other))).toBe(true);
      expect(parts[0]?.length ?? 0).toBeLessThanOrEqual(260);
      expect(text.length).toBeLessThanOrEqual(1300);
    }
  });
  test("a directory requirement is named as a start option, never as a tool argument", async () => {
    for (const name of ["prepare_guide", "prepare_task", "prepare_contract", "read_closing", "suggest_context", "read_skeleton", "find_symbol"]) {
      const tool = MCP_TOOLS.find(t => t.name === name)!;
      expect(tool.description).toContain("a start option, not a tool argument");
      expect(Object.keys(tool.inputSchema.properties)).not.toContain("dir");
    }
    for (const [name, input] of [["read_closing", {}], ["suggest_context", { words: "Change src/a.ts." }], ["read_skeleton", { path: "src/a.ts" }], ["find_symbol", { name: "wanted" }]] as const) {
      const refused = await callTool(name, input, { version: "9.9.9", directory: null, date: () => "2026-12-24" });
      expect(refused.isError).toBe(true);
      expect(refused.content[0]?.text).toContain("--dir");
    }
  });
  test("the fields a description promises are the fields a call returns", async () => {
    const ctx = { version: "9.9.9", directory: null, date: () => "2026-12-24" };
    const keys = async (name: string, input: Record<string, unknown>) => Object.keys((await callTool(name, input, ctx)).structuredContent ?? {});
    expect(await keys("draft_guide", { words: "Add a note field to the form." })).toEqual(["words", "instructions", "boundary"]);
    expect(await keys("understand", { words: "make it nicer pls" })).toEqual(["instructions", "next"]);
    expect(await keys("plan_software", { facts: "A booking page for a bakery." })).toEqual(["instructions", "next"]);
    expect(await keys("working_agreement", {})).toEqual(["source", "agreement", "note"]);
    const reply = await keys("check_reply", { reply: "This always works." });
    for (const field of ["findings", "correction", "scope", "note"]) expect(reply).toContain(field);
    expect(await keys("prepare_answer", { plan: { words: "Explain the price.", requirements: [{ id: "price", quote: "the price" }] } })).toEqual(["answerId", "requirements", "originalWords", "boundary"]);
  });
});

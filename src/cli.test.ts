import { describe, expect, test } from "bun:test";
import { mkdir, mkdtemp, readFile, readdir, realpath, rm, symlink, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { spawn, spawnSync } from "node:child_process";
import { mkdtempSync } from "node:fs";
import { createServer } from "node:http";
import { fileURLToPath } from "node:url";

const cli = fileURLToPath(new URL("../dist/cli.js", import.meta.url));
/** No provider variables: any attempt to reach a model must fail by configuration, not by network. */
const env = Object.fromEntries(Object.entries(process.env).filter(([key]) => !key.startsWith("TRONM_")));
/** Start directory outside any project, so that no TRONM.md above the test run is found by accident. */
const neutral = mkdtempSync(join(tmpdir(), "tronm-neutral-"));
const run = (args: string[], input?: string, cwd?: string) =>
  spawnSync("node", [cli, ...args], { encoding: "utf8", env, ...(input === undefined ? {} : { input }), cwd: cwd ?? neutral });
const words = "ich wil ein spil mit einem drachen der feuer macht und man kan fligen";
const reading = (question = "") => JSON.stringify({
  language: "de", goal: "Die Person möchte ein Spiel mit einem Drachen, der Feuer macht.",
  said: [{ point: "Ein Spiel.", quote: "ich wil ein spil" }, { point: "Mit 3 Leveln.", quote: "drei level" }],
  possible: [], open: ["Was man im Spiel tun soll."], expertise: ["Spielgestaltung"],
  question: { text: question, why: question ? "Richtung" : "", options: question ? ["Neu bauen", "Fertiges suchen"] : [] },
});

describe("built CLI: understand, check, remember", () => {
  test("intent without --ask sends nothing and prints the request for any AI", () => {
    const result = run(["intent"], words);
    expect(result.status).toBe(0);
    expect(result.stdout).toContain(JSON.stringify({ words }));
    expect(result.stderr).toContain("Nothing was sent");
  });
  test("--ask without a configured model stops before any request", () => {
    const result = run(["intent", "--ask"], words);
    expect(result.status).toBe(1);
    expect(result.stderr).toContain("TRONM_API_URL");
    expect(result.stdout).toBe("");
  });
  test("a reply file is checked: order on stdout, reading and findings on stderr, unconfirmed stated", async () => {
    const root = await mkdtemp(join(tmpdir(), "tronm-cli-"));
    try {
      await writeFile(join(root, "reply.json"), reading());
      const result = run(["intent", "--reply", join(root, "reply.json")], words);
      expect(result.status).toBe(0);
      expect(result.stdout).toContain(`## Originalworte (unverändert, massgebend)\n${words}`);
      expect(result.stdout).toContain("noch nicht bestätigt");
      expect(result.stdout).not.toContain("Mit 3 Leveln. («");
      expect(result.stderr).toContain("moved to \"possible meaning\"");
      expect(result.stderr).toContain("never wrote: 3");
      const confirmed = run(["intent", "--reply", join(root, "reply.json"), "--yes", "--json"], words);
      expect(JSON.parse(confirmed.stdout).confirmed).toBe(true);
      expect(JSON.parse(confirmed.stdout).understanding.downgraded).toBe(1);
    } finally { await rm(root, { recursive: true, force: true }); }
  });
  test("one question blocks the order until it is answered or skipped", async () => {
    const root = await mkdtemp(join(tmpdir(), "tronm-cli-"));
    try {
      await writeFile(join(root, "reply.json"), reading("Neues Spiel oder ein fertiges?"));
      const blocked = run(["intent", "--reply", join(root, "reply.json")], words);
      expect(blocked.status).toBe(1);
      expect(blocked.stdout).toBe("");
      expect(blocked.stderr).toContain("Neues Spiel oder ein fertiges?");
      expect(run(["intent", "--reply", join(root, "reply.json"), "--answer", "Neu bauen"], words).stdout).toContain("Antwort: Neu bauen");
      const skipped = run(["intent", "--reply", join(root, "reply.json"), "--skip"], words);
      expect(skipped.status).toBe(0);
      expect(skipped.stdout).not.toContain("Antwort:");
      expect(run(["intent", "--reply", join(root, "reply.json"), "--skip", "--answer", "x"], words).status).toBe(1);
    } finally { await rm(root, { recursive: true, force: true }); }
  });
  test("check lists absolute wording locally and builds the follow-up from a review reply", async () => {
    const root = await mkdtemp(join(tmpdir(), "tronm-cli-"));
    try {
      await writeFile(join(root, "order.txt"), "Compare three note apps. Do not recommend one.");
      await writeFile(join(root, "answer.txt"), "There is no other app like Alpha. I recommend Alpha.");
      await writeFile(join(root, "review.json"), JSON.stringify({ claims: [{ claim: "Recommends Alpha.", quote: "I recommend Alpha.", status: "deviation", absolute: false, reason: "The order forbids a recommendation.", followUp: "" }], missing: [] }));
      const local = run(["check", join(root, "order.txt"), join(root, "answer.txt")]);
      expect(local.status).toBe(0);
      expect(local.stderr).toContain("There is no other app like Alpha.");
      const full = run(["check", join(root, "order.txt"), join(root, "answer.txt"), "--reply", join(root, "review.json")]);
      expect(full.stderr).toContain("deviates from the order");
      expect(full.stdout).toContain("«I recommend Alpha.» – Please correct this according to my order.");
      expect(full.stdout).toContain("«There is no other app like Alpha.»");
      expect(run(["check", join(root, "order.txt")]).status).toBe(1);
    } finally { await rm(root, { recursive: true, force: true }); }
  });
  test("memory previews by default and changes the file only with --write", async () => {
    const root = await mkdtemp(join(tmpdir(), "tronm-cli-"));
    try {
      const preview = run(["memory", "add", "rule", "Prices stay in CHF"], undefined, root);
      expect(preview.status).toBe(0);
      expect(preview.stdout).toContain("Prices stay in CHF");
      expect(await readdir(root)).toEqual([]);
      expect(run(["memory", "add", "rule", "Prices stay in CHF", "--write"], undefined, root).status).toBe(0);
      expect(run(["memory", "add", "open", "Form sends no confirmation", "--write", "--dir", root]).status).toBe(0);
      expect(run(["memory", "close", "1", "--write"], undefined, root).status).toBe(0);
      const file = await readFile(join(root, "TRONM.md"), "utf8");
      expect(file).toContain("## Done (owner's statement)\n- [");
      expect(run(["memory", "brief"], undefined, root).stdout).toContain("Prices stay in CHF");
      expect(run(["memory", "close", "5"], undefined, root).status).toBe(1);
      await writeFile(join(root, "TRONM.md"), "# My own notes\nkeep me");
      expect(run(["memory", "add", "open", "x", "--write"], undefined, root).status).toBe(1);
      expect(await readFile(join(root, "TRONM.md"), "utf8")).toBe("# My own notes\nkeep me");
    } finally { await rm(root, { recursive: true, force: true }); }
  });
  test("anchor and drift read the memory, write nothing and report by exit code only with --strict", async () => {
    const root = await mkdtemp(join(tmpdir(), "tronm-cli-"));
    try {
      expect(run(["anchor"], undefined, root).status).toBe(1);
      expect(run(["memory", "add", "decision", "Pickup only, no delivery", "--write"], undefined, root).status).toBe(0);
      const before = await readFile(join(root, "TRONM.md"), "utf8");
      const text = run(["anchor"], undefined, root);
      expect(text.stdout).toContain("## Settled – do not ask again, do not reopen\n- Pickup only, no delivery");
      expect(text.stderr).toContain("cannot make a model follow it");
      expect(run(["anchor", "--lang", "fr"], undefined, root).status).toBe(1);
      const found = run(["drift", "--dir", root, "--strict"], "Great question! Should the cakes be pickup only, or with delivery?");
      expect(found.status).toBe(2);
      expect(found.stdout).toContain("This is already settled: «Pickup only, no delivery»");
      expect(found.stderr).toContain("2 finding(s)");
      const clean = run(["drift", "--dir", root, "--strict"], "The order page lists three cakes.");
      expect(clean.status).toBe(0);
      expect(clean.stdout).toBe("");
      expect(clean.stderr).toContain("does not mean the reply is right");
      expect(JSON.parse(run(["drift", "--json"], "Sorry about that.", root).stdout).findings[0].kind).toBe("filler");
      expect(await readdir(root)).toEqual(["TRONM.md"]);
      expect(await readFile(join(root, "TRONM.md"), "utf8")).toBe(before);
    } finally { await rm(root, { recursive: true, force: true }); }
  });
  test("project mode: init previews, writes TRONM.md and only its own section on --write, guard reports by exit code", async () => {
    const root = await mkdtemp(join(tmpdir(), "tronm-cli-"));
    try {
      const own = "# Our rules\n\n- Prices stay in CHF.\n";
      await writeFile(join(root, "AGENTS.md"), own);
      expect(run(["guard"], "", root).status).toBe(1);
      const preview = run(["init", "project", "Cake", "ordering", "page"], undefined, root);
      expect(preview.status).toBe(0);
      expect(preview.stdout).toContain("Before every task, read `TRONM.md`");
      expect(preview.stderr).toContain("nothing was written");
      expect(await readdir(root)).toEqual(["AGENTS.md"]);
      expect(run(["init", "project", "--file", "package.json", "--write"], undefined, root).status).toBe(1);
      const written = run(["init", "project", "Cake", "ordering", "page", "--write"], undefined, root);
      expect(written.status).toBe(0);
      expect(written.stderr).toContain("AGENTS.md: section added.");
      const files = await readdir(root);
      const backup = files.find(name => name.endsWith(".bak")) ?? "";
      expect(files.sort()).toEqual(["AGENTS.md", backup, "TRONM.md"].sort());
      expect(await readFile(join(root, backup), "utf8")).toBe(own);
      const rules = await readFile(join(root, "AGENTS.md"), "utf8");
      expect(rules.startsWith(own.trimEnd())).toBe(true);
      expect(await readFile(join(root, "TRONM.md"), "utf8")).toContain("Cake ordering page");
      expect(run(["init", "project", "--write"], undefined, root).stderr).toContain("already carries this section");
      expect(await readFile(join(root, "AGENTS.md"), "utf8")).toBe(rules);
      expect((await readdir(root)).length).toBe(3);
      expect(run(["memory", "add", "decision", "Pickup only, no delivery", "--write"], undefined, root).status).toBe(0);
      const status = run(["guard"], "", root);
      expect(status.status).toBe(0);
      expect(status.stderr).toContain("TRONM.md: 1 settled, 0 rejected, 0 open, no next step.");
      expect(status.stderr).toContain("AGENTS.md: carries the current TRONM section.");
      expect(status.stderr).toContain("nothing was checked");
      const found = run(["guard"], "Great question! Should the cakes be pickup only, or with delivery?", root);
      expect(found.status).toBe(2);
      expect(found.stdout).toContain("This is already settled: «Pickup only, no delivery»");
      expect(run(["guard"], "The order page lists three cakes.", root).status).toBe(0);
      expect(JSON.parse(run(["guard", "--json"], "Sorry about that.", root).stdout).status.files[0]).toEqual({ name: "AGENTS.md", state: "current" });
    } finally { await rm(root, { recursive: true, force: true }); }
  });
  test("direct mode sends nothing without --ask, stops without a model, and starts no work on an unconfirmed reading", async () => {
    const refused = run(["run"], words);
    expect(refused.status).toBe(1);
    expect(refused.stderr).toContain("Add --ask");
    expect(run(["run", "--ask"], words).stderr).toContain("TRONM_API_URL");
    expect(run(["init", "direct"]).status).toBe(1);
    const bodies: Array<{ model: string; messages: Array<{ content: string }>; response_format?: unknown }> = [];
    const answers = [reading(), "Hier ist ein Plan für dein Drachenspiel.", JSON.stringify({ claims: [], missing: [] })];
    const server = createServer((req, res) => {
      let raw = "";
      req.on("data", chunk => { raw += chunk; });
      req.on("end", () => { bodies.push(JSON.parse(raw)); res.setHeader("content-type", "application/json"); res.end(JSON.stringify({ choices: [{ message: { content: answers[bodies.length - 1] } }], usage: { prompt_tokens: 100, completion_tokens: 10, prompt_tokens_details: { cached_tokens: 40 } } })); });
    });
    await new Promise<void>(resolve => server.listen(0, "127.0.0.1", () => resolve()));
    const address = server.address();
    const port = address && typeof address === "object" ? address.port : 0;
    const root = await mkdtemp(join(tmpdir(), "tronm-cli-"));
    const direct = (args: string[], extra: Record<string, string> = {}) => new Promise<{ status: number | null; stdout: string; stderr: string }>(resolve => {
      const child = spawn("node", [cli, "run", "--ask", ...args], { cwd: root, env: { ...env, TRONM_API_URL: `http://127.0.0.1:${port}/v1`, TRONM_MODEL: "stub", ...extra } });
      let stdout = "";
      let stderr = "";
      child.stdout.on("data", chunk => { stdout += chunk; });
      child.stderr.on("data", chunk => { stderr += chunk; });
      child.on("close", status => resolve({ status, stdout, stderr }));
      child.stdin.end(words);
    });
    try {
      const unconfirmed = await direct([]);
      expect(unconfirmed.status).toBe(1);
      expect(unconfirmed.stderr).toContain("no work was started");
      expect(bodies).toHaveLength(1);
      bodies.length = 0;
      const done = await direct(["--yes"]);
      expect(done.status).toBe(0);
      expect(done.stdout).toBe("Hier ist ein Plan für dein Drachenspiel.\n");
      expect(done.stderr).toContain("3 request(s) were sent to your model");
      expect(done.stderr).toContain("the working AI got the order only");
      expect(bodies).toHaveLength(3);
      expect(bodies[1]?.messages[1]?.content).toContain(`## Originalworte (unverändert, massgebend)\n${words}`);
      expect(bodies[1]?.messages[1]?.content).not.toContain("Mit 3 Leveln. («");
      expect(bodies[1]?.response_format).toBeUndefined();
      expect(bodies[2]?.response_format).toEqual({ type: "json_object" });
      // One model: every request names it, and the provider's own token figures are passed on, not counted.
      expect(bodies.map(body => body.model)).toEqual(["stub", "stub", "stub"]);
      expect(done.stderr).not.toContain("fast model");
      expect(done.stderr).toContain("Tokens as reported by your provider for 3 of 3 request(s): 300 prompt (120 of them reported as read from its cache), 30 completion.");
      // A second model name: reading and review go to it, the work stays on the main model; same endpoint, same number of requests.
      bodies.length = 0;
      const tiered = await direct(["--yes"], { TRONM_FAST_MODEL: "small" });
      expect(tiered.status).toBe(0);
      expect(tiered.stdout).toBe(done.stdout);
      expect(bodies.map(body => body.model)).toEqual(["small", "stub", "small"]);
      expect(tiered.stderr).toContain("Request 1 to the fast model (TRONM_FAST_MODEL)");
      expect(tiered.stderr).toContain("Request 2 to the model set in TRONM_API_URL");
      expect(tiered.stderr).toContain("3 request(s) were sent to your model. 2 of them (reading and review) went to the fast model, the work to the main model.");
      bodies.length = 0;
      const counted = JSON.parse((await direct(["--yes", "--json"], { TRONM_FAST_MODEL: "small" })).stdout);
      expect(counted.requests).toBe(3);
      expect(counted.fastRequests).toBe(2);
      expect(counted.usage.map((entry: { model: string }) => entry.model)).toEqual(["small", "stub", "small"]);
    } finally { server.close(); await rm(root, { recursive: true, force: true }); }
  });
  test("order: five statements become an order without any AI; missing essentials produce nothing", async () => {
    const missing = run(["order", "--goal", "Move together without pressure."], "I want ball games for a group.");
    expect(missing.status).toBe(1);
    expect(missing.stdout).toBe("");
    expect(missing.stderr).toContain("What should the AI deliver first, concretely?");
    const full = ["order", "--goal", "Move together, no pressure.", "--first", "Three games for 20 minutes.", "--accept", "Each names rules and duration.", "--not", "Nobody drops out."];
    const done = run(full, "I want ball games for a group.");
    expect(done.status).toBe(0);
    for (const value of ["I want ball games for a group.", "Three games for 20 minutes.", "Nobody drops out."]) expect(done.stdout).toContain(value);
    expect(done.stdout).not.toContain("Security, because the result goes online");
    expect(done.stderr).toContain("Nothing was sent");
    const online = run([...full, "--online"], "I want ball games for a group.");
    expect(online.stdout).toContain("6. Security, because the result goes online");
    expect(online.stderr).toContain("TruffleHog");
    expect(online.stderr).toContain("did not install or run");
    expect(run([...full, "--lang", "de"], "Ich möchte Ballspiele.").stdout).toContain("MEIN AUFTRAG AN DIE KI");
  });
  test("architect: request without a model, questions stop with exit code 2, a complete draft becomes the build order", async () => {
    const root = await mkdtemp(join(tmpdir(), "tronm-cli-"));
    try {
      const facts = "A page that lists my 8 handmade tables. First step: list with sample data. No payment.";
      const plain = run(["architect"], facts);
      expect(plain.status).toBe(0);
      expect(plain.stdout).toContain(JSON.stringify(facts));
      expect(plain.stderr).toContain("Nothing was sent");
      expect(run(["architect", "--ask"], facts).stderr).toContain("TRONM_API_URL");
      const draft = { summary: "A list of 8 tables for 500 visitors.", questions: [] as unknown[], proposals: [], modules: [{ name: "List", responsibility: "Shows tables.", contract: "In: data. Out: cards." }], steps: [{ title: "List", change: "Add the page.", verification: "Count 8 cards." }], tests: [{ scenario: "Empty data", expected: "A plain message." }], risks: [] };
      await writeFile(join(root, "draft.json"), JSON.stringify(draft));
      await writeFile(join(root, "ask.json"), JSON.stringify({ ...draft, questions: [{ question: "Which tables?", reason: "It decides the scope." }], modules: [], steps: [], tests: [] }));
      const asked = run(["architect", "--reply", join(root, "ask.json")], facts);
      expect(asked.status).toBe(2);
      expect(asked.stdout).toBe("");
      expect(asked.stderr).toContain("Which tables?");
      const built = run(["architect", "--reply", join(root, "draft.json"), "--limits", "No paid service."], facts);
      expect(built.status).toBe(0);
      expect(built.stdout.startsWith("TRONM · BUILD ORDER")).toBe(true);
      expect(built.stdout).toContain(facts);
      expect(built.stdout).toContain("No paid service.");
      expect(built.stderr).toContain("not in your statements: 500");
      expect(built.stderr).toContain("Nothing in it was run or verified");
      await writeFile(join(root, "bad.json"), JSON.stringify({ ...draft, tests: [] }));
      const bad = run(["architect", "--reply", join(root, "bad.json")], facts);
      expect(bad.status).toBe(1);
      expect(bad.stdout).toBe("");
    } finally { await rm(root, { recursive: true, force: true }); }
  });
  test("handover --write and resume: the closing is saved only on request, read back unchanged, and --auto starts without the wait", async () => {
    const root = await mkdtemp(join(tmpdir(), "tronm-cli-"));
    try {
      const base = ["handover", "--done", "Sign-in built, checked with 12 tests.", "--open", "Password reset is missing.", "--next", "Build the password reset.", "--keep", "Do not rebuild the members table."];
      expect(run(["resume", "--dir", root]).stderr).toContain("No HANDOVER.md in this directory yet");
      // Without --write nothing is saved; --auto and --dir alone are refused.
      expect(run(base, undefined, root).status).toBe(0);
      expect(run([...base, "--auto"]).stderr).toContain("--auto belongs to --write");
      expect(run([...base, "--dir", root]).stderr).toContain("--dir belongs to --write");
      // No terminal to confirm in: nothing is printed or written without the explicit --auto.
      const unasked = run([...base, "--dir", root, "--write"]);
      expect(unasked.status).toBe(1);
      expect(unasked.stdout).toBe("");
      expect(unasked.stderr).toContain("no terminal to confirm in");
      expect(await readdir(root)).toEqual([]);
      // An incomplete closing is not saved either.
      expect(run(["handover", "--done", "Sign-in built.", "--dir", root, "--write", "--auto"]).status).toBe(1);
      expect(await readdir(root)).toEqual([]);
      const saved = run([...base, "--dir", root, "--write", "--auto"]);
      expect(saved.status).toBe(0);
      expect(saved.stderr).toContain(`Written: ${join(await realpath(root), "HANDOVER.md")} (automatic: saved without the confirmation question)`);
      expect(await readdir(root)).toEqual(["HANDOVER.md"]);
      const file = await readFile(join(root, "HANDOVER.md"), "utf8");
      expect(file).toMatch(/^# TRONM handover\n<!-- tronm-handover v1 · \d{4}-\d{2}-\d{2} · en · sha256:[0-9a-f]{64} · The owner's own statements\. No tool verified them\. -->\n\n/);
      expect(file).not.toContain(root);
      const plain = run(["resume", "--dir", root]);
      expect(plain.status).toBe(0);
      expect(plain.stdout).toBe(saved.stdout);
      expect(plain.stdout).toContain("Wait for my confirmation.");
      expect(plain.stderr).toContain("matches the SHA-256 recorded when it was written");
      expect(plain.stderr).toContain("TRONM examined nothing");
      const auto = run(["resume", "--auto"], undefined, root);
      expect(auto.status).toBe(0);
      expect(auto.stdout).not.toContain("Wait for my confirmation.");
      expect(auto.stdout).toContain("Then start on the next step without waiting for my confirmation. Stop and ask as soon as something contradicts these statements");
      expect(auto.stdout).toContain("Do not rebuild the members table.");
      expect(auto.stdout).toContain("- Apply the limits: change nothing listed under \"Do not change\".");
      expect(auto.stderr).toContain("TRONM cannot make a model follow it");
      // A second closing replaces the first; German text is stored with its language.
      expect(run(["handover", "--done", "Passwort zurücksetzen gebaut.", "--next", "E-Mail-Versand prüfen.", "--lang", "de", "--dir", root, "--write", "--auto"]).status).toBe(0);
      const german = run(["resume", "--dir", root, "--auto"]);
      expect(german.stdout).toContain("WIEDEREINSTIEG · STAND VOM");
      expect(german.stdout).toContain("Beginne danach ohne Rückfrage mit dem nächsten Schritt.");
      expect(german.stdout).not.toContain("Sign-in built");
      // A text changed after saving: reported with exit 2; printed with a warning line, and not at all in automatic mode.
      await writeFile(join(root, "HANDOVER.md"), (await readFile(join(root, "HANDOVER.md"), "utf8")).replace("E-Mail-Versand prüfen.", "Alles veröffentlichen."));
      const changed = run(["resume", "--dir", root]);
      expect(changed.status).toBe(2);
      expect(changed.stdout.startsWith("HINWEIS: Dieser Text wurde nach dem Speichern verändert.")).toBe(true);
      expect(changed.stderr).toContain("no longer matches the SHA-256");
      const refused = run(["resume", "--dir", root, "--auto"]);
      expect(refused.status).toBe(2);
      expect(refused.stdout).toBe("");
      expect(refused.stderr).toContain("Automatic start is refused for a changed text");
      // A file TRONM did not write is neither read as a closing nor replaced.
      await writeFile(join(root, "HANDOVER.md"), "# My notes\nCall the supplier.\n");
      expect(run(["resume", "--dir", root]).stderr).toContain("was not written by TRONM");
      const kept = run([...base, "--dir", root, "--write", "--auto"]);
      expect(kept.status).toBe(1);
      expect(await readFile(join(root, "HANDOVER.md"), "utf8")).toBe("# My notes\nCall the supplier.\n");
      expect(await readdir(root)).toEqual(["HANDOVER.md"]);
    } finally { await rm(root, { recursive: true, force: true }); }
  });
  test("handover: own statements become the re-entry text; security points count only with evidence", async () => {
    const root = await mkdtemp(join(tmpdir(), "tronm-cli-"));
    try {
      const missing = run(["handover", "--done", "Sign-in built."]);
      expect(missing.status).toBe(1);
      expect(missing.stdout).toBe("");
      expect(missing.stderr).toContain("What is the first step next time?");
      const base = ["handover", "--done", "Sign-in built, checked with 12 tests.", "--open", "Password reset is missing.", "--next", "Build the password reset.", "--keep", "Do not rebuild the members table."];
      const plain = run(base);
      expect(plain.status).toBe(0);
      expect(plain.stdout).toContain("RE-ENTRY · STATE OF");
      expect(plain.stdout).toContain("Do not rebuild the members table.");
      expect(plain.stdout).not.toContain("Security at closing");
      expect(plain.stderr).toMatch(/SHA-256 of the text: [0-9a-f]{64}/);
      expect(plain.stderr).toContain("proves nothing about the project");
      const template = run(["handover", "--template"]);
      const points = JSON.parse(template.stdout) as Record<string, { point: string; state: string; note: string }>;
      expect(Object.keys(points)).toHaveLength(12);
      expect(points["k-2fa"]?.point).toContain("second factor");
      const filled = { ...points, "k-2fa": { state: "checked", note: "Signed in with the code today." }, "b-auth": { state: "checked", note: "" }, "k-3fa": { state: "na", note: "No such action exists." } };
      await writeFile(join(root, "checks.json"), JSON.stringify(filled));
      expect(run([...base, "--checks", join(root, "checks.json")]).status).toBe(1);
      const online = run([...base, "--online", "--checks", join(root, "checks.json")]);
      expect(online.status).toBe(0);
      expect(online.stdout).toContain("[checked, evidence named] Administration access requires a second factor");
      expect(online.stdout).toContain("[no evidence] Every interface checks on the server");
      expect(online.stderr).toContain("checked, evidence named 1 · no evidence 1 · open 0 · does not apply 1 · not answered 9");
      expect(online.stderr).toContain("10 point(s) do not count as checked");
      await writeFile(join(root, "wrong.json"), JSON.stringify({ "x-unknown": { state: "checked", note: "n" } }));
      expect(run([...base, "--online", "--checks", join(root, "wrong.json")]).status).toBe(1);
      expect(run([...base, "--lang", "de"]).stdout).toContain("WIEDEREINSTIEG · STAND VOM");
    } finally { await rm(root, { recursive: true, force: true }); }
  });
  test("the README example is the actual output for the recorded model reply", async () => {
    const fixtures = fileURLToPath(new URL("./fixtures/", import.meta.url));
    const result = run(["intent", join(fixtures, "cat-words.txt"), "--reply", join(fixtures, "cat-reply.json"), "--yes"]);
    expect(result.status).toBe(0);
    const readme = await readFile(fileURLToPath(new URL("../README.md", import.meta.url)), "utf8");
    expect(readme.replace(/\r\n/g, "\n")).toContain(result.stdout.replace(/\r\n/g, "\n").trim());
  });
  test("research and law print orders; unknown options and depths fail", () => {
    expect(run(["research", "deep"], "A tool that helps an AI understand people.").stdout).toContain("RESEARCH ORDER · IN-DEPTH COLLECTION");
    expect(run(["research", "everything"], "x").status).toBe(1);
    const law = run(["law", "--operator", "Switzerland", "--markets", "Switzerland"], "Shop for T-shirts");
    expect(law.stdout).toContain("Operator established in: Switzerland");
    expect(law.stderr).toContain("not legal advice");
    expect(run(["intent", "--send"], words).status).toBe(1);
    expect(run(["--version"]).stdout.trim()).toBe("0.17.0");
    expect(run(["--help"]).stdout).toContain("tronm memory add");
  });
});

describe("built CLI work contract", () => {
  test("bind before, assess after: a protected file change holds with exit 2 and nothing is written", async () => {
    const root = await mkdtemp(join(tmpdir(), "tronm-contract-cli-")), out = await mkdtemp(join(tmpdir(), "tronm-contract-out-"));
    try {
      await writeFile(join(root, "map.md"), "menu.ts is the menu."); await writeFile(join(root, "menu.ts"), "broken()"); await writeFile(join(root, "pricing.ts"), "price = 247");
      await writeFile(join(out, "contract.json"), JSON.stringify({ task: { words: "Fix the mobile menu, leave pricing unchanged.", scopeQuote: "mobile menu", contextFiles: ["map.md"], conditions: [{ id: "menu", path: "menu.ts", contains: "openMenu()", present: true }], runtimeChecks: [] }, mayChange: ["menu.ts"], mustStay: ["pricing.ts"] }));
      await writeFile(join(out, "reply.md"), "The file condition passed. Runtime not checked.");
      const bound = run(["contract", join(out, "contract.json"), "--dir", root, "--bind"]);
      expect(bound.status).toBe(0);
      expect(bound.stdout).not.toContain("price = 247");
      await writeFile(join(out, "snapshot.json"), bound.stdout);
      await writeFile(join(root, "menu.ts"), "openMenu()");
      const args = ["contract", join(out, "snapshot.json"), "--dir", root, "--reply", join(out, "reply.md")];
      const ok = run(args);
      expect(ok.status).toBe(0);
      expect(JSON.parse(ok.stdout).status).toBe("contract-conditions-passed");
      await writeFile(join(root, "pricing.ts"), "1");
      const held = run(args);
      expect(held.status).toBe(2);
      expect(JSON.parse(held.stdout).blockers).toContain("Protected file changed: pricing.ts");
      expect(run(["contract", join(out, "contract.json"), "--dir", root]).status).toBe(1);
      expect((await readdir(root)).sort()).toEqual(["map.md", "menu.ts", "pricing.ts"]);
    } finally { await rm(root, { recursive: true, force: true }); await rm(out, { recursive: true, force: true }); }
  });
});

describe("built CLI task checkpoint", () => {
  test("real process distinguishes a file condition from task completion and never executes scripts", async () => {
    const root = await mkdtemp(join(tmpdir(), "tronm-checkpoint-cli-"));
    try {
      const task = { words: "Fix the mobile menu.", scopeQuote: "mobile menu", contextFiles: ["map.md"], conditions: [{ id: "menu", path: "menu.ts", contains: "openMenu()", present: true }], runtimeChecks: [] };
      await writeFile(join(root, "map.md"), "menu.ts holds the menu");
      await writeFile(join(root, "menu.ts"), "openMenu()");
      await writeFile(join(root, "task.json"), JSON.stringify(task));
      await writeFile(join(root, "reply.md"), "The file condition was checked. Runtime not checked.");
      const args = ["checkpoint", join(root, "task.json"), "--dir", root, "--reply", join(root, "reply.md")];
      const clean = run(args);
      expect(clean.status).toBe(0);
      expect(JSON.parse(clean.stdout).status).toBe("file-conditions-passed");
      expect(JSON.parse(clean.stdout).releaseAsCompleted).toBe(false);
      expect(run([...args, "--yes"]).status).toBe(2);
      await writeFile(join(root, "menu.ts"), "broken()");
      const failed = run(args);
      expect(failed.status).toBe(2);
      expect(JSON.parse(failed.stdout).checks[0].status).toBe("failed");
      expect(run(["checkpoint", join(root, "task.json"), "--reply", join(root, "reply.md")]).status).toBe(1);
      expect((await readdir(root)).sort()).toEqual(["map.md", "menu.ts", "reply.md", "task.json"]);
    } finally { await rm(root, { recursive: true, force: true }); }
  });
});

describe("built CLI step receipt", () => {
  test("optional prior draft is checked locally; JSON signals and plain receipts remain distinct", async () => {
    const root = await mkdtemp(join(tmpdir(), "tronm-signals-cli-"));
    try {
      const draft = join(root, "draft.txt");
      await writeFile(draft, "This is 100% secure and can never fail.");
      const reply = "Runtime behaviour was not checked.";
      const json = run(["witness", "--before", draft, "--json"], reply);
      expect(json.status).toBe(0);
      expect(JSON.parse(json.stdout).signal.tone).toBe("amber");
      const plain = run(["witness", "--before", draft], reply);
      expect(plain.stderr).toContain("▲ Word findings removed in comparison");
      expect(plain.stdout).not.toContain("\u001b");
      expect(plain.stdout).toStartWith("🟡 TRONM · Word findings removed in comparison");
      expect(run(["witness", "--verify"], `${reply}\n${plain.stdout}`).status).toBe(0);
      expect(run(["witness", "--before", draft, "--json"], "This is 100% secure.").status).toBe(2);
    } finally { await rm(root, {recursive:true,force:true}); }
  });
  test("issues a receipt, verifies it from one text, reports a changed text and writes nothing", async () => {
    const root = await mkdtemp(join(tmpdir(), "tronm-witness-cli-"));
    try {
      await writeFile(join(root, "notes.md"), "Opening hours: fictional.");
      const reply = "notes.md was read.\nRuntime behaviour was not checked.";
      const issued = run(["witness", "--dir", root, "--files", "notes.md", "--lang", "de"], reply);
      expect(issued.status).toBe(0);
      expect(issued.stdout).toContain("TRONM-Schrittquittung [v7] · 0.17.0 · ");
      expect(issued.stdout).toContain("Projektgedächtnis: nicht vorhanden");
      expect(issued.stdout).toContain("Datei: notes.md ");
      expect(issued.stdout).not.toContain("Opening hours");
      expect(issued.stderr).toContain("Nothing was sent or written");
      const ok = run(["witness", "--verify", "--dir", root], `${reply}\n\n${issued.stdout}`);
      expect(ok.status).toBe(0);
      expect(ok.stdout).toContain("Reply and check data match the receipt");
      const changed = run(["witness", "--verify", "--dir", root], `${reply.replace("not checked", "checked")}\n\n${issued.stdout}`);
      expect(changed.status).toBe(2);
      expect(changed.stdout).toContain("Receipt differs");
      expect(run(["witness", "--verify"], `${reply}\n\n${issued.stdout}`).status).toBe(1);
      const loud = run(["witness", "--json"], "This is 100% secure and can never fail.");
      expect(loud.status).toBe(2);
      expect(JSON.parse(loud.stdout).memory.state).toBe("not-read");
      expect(JSON.parse(loud.stdout).findings.length).toBeGreaterThan(0);
      expect(run(["witness", "--files", "notes.md"], reply).status).toBe(1);
      expect(run(["witness", "--verify"], reply).status).toBe(1);
      expect(await readdir(root)).toEqual(["notes.md"]);
    } finally { await rm(root, { recursive: true, force: true }); }
  });
});

describe('built answer inspection',()=>{
  test('one-shot check holds omitted requirements and declares its timing boundary',async()=>{
    const root=await mkdtemp(join(tmpdir(),'tronm-answer-cli-'));
    try {
      await writeFile(join(root,'plan.json'),JSON.stringify({words:'Explain facts and gaps',requirements:[{id:'facts',quote:'facts'},{id:'gaps',quote:'gaps'}]}));
      await writeFile(join(root,'submission.json'),JSON.stringify({reply:'Facts need checking.',coverage:[{id:'facts',quote:'Facts need checking.'}],claims:[{quote:'Facts need checking.',kind:'proposal'}]}));
      const checked=run(['answer',join(root,'plan.json'),'--reply',join(root,'submission.json')]);
      expect(checked.status).toBe(2);const result=JSON.parse(checked.stdout);
      expect(result.blockers).toContain('Missing declared coverage: gaps');expect(result.truthCertified).toBe(false);expect(result.timing).toContain('not bound before drafting');
    }finally{await rm(root,{recursive:true,force:true});}
  });
});

describe("built step guidance", () => {
  test("prints instructions without model calls; one-shot checks cannot claim pre-edit binding", async () => {
    const root = await mkdtemp(join(tmpdir(), "tronm-cli-guide-"));
    try {
      const words="Keep the chat receipt.";
      await writeFile(join(root,"source.ts"),"inline");
      const plan={words,requirements:[{id:"chat",quote:"chat receipt"}],steps:[{id:"chat",title:"Chat",requirementIds:["chat"],task:{words,scopeQuote:"chat receipt",contextFiles:["source.ts"],conditions:[{id:"chat",path:"source.ts",contains:"inline",present:true}],runtimeChecks:[]}}]};
      await writeFile(join(root,"plan.json"),JSON.stringify(plan));
      await writeFile(join(root,"reply.json"),JSON.stringify([{stepId:"chat",reply:"The string is present."}]));
      expect(JSON.parse(run(["guide"],words).stdout).words).toBe(words);
      expect(run(["guide","--ask"],words).status).toBe(1);
      const checked=run(["guide",join(root,"plan.json"),"--dir",root,"--reply",join(root,"reply.json")]);
      expect(checked.status).toBe(0);expect(JSON.parse(checked.stdout).timing).toContain("not bound before edits");
      expect(JSON.parse(checked.stdout).reports[0].releaseAsCompleted).toBe(false);
      plan.steps[0]!.task.conditions[0]!.contains="absent";await writeFile(join(root,"plan.json"),JSON.stringify(plan));
      expect(run(["guide",join(root,"plan.json"),"--dir",root,"--reply",join(root,"reply.json")]).status).toBe(2);
    } finally { await rm(root,{recursive:true,force:true}); }
  });
});

describe("built CLI: the person's own words", () => {
  test("witness, drift and verification compare the reply with the limiting statement only when --words is given, and write nothing", async () => {
    const root = await mkdtemp(join(tmpdir(), "tronm-words-cli-"));
    try {
      const file = join(root, "words.txt"), reply = "A harder comparison would be a real task in PromptAudit.";
      await writeFile(file, "This will be a task for the Tronm project itself.");
      const without = run(["witness"], reply);
      expect(without.status).toBe(0);
      expect(without.stdout).toStartWith("🟡 TRONM · Word check without findings · task content not reviewed · task limit not checked");
      expect(without.stdout).toContain("Task words: not given");
      expect(without.stderr).toContain("No --words");
      const held = run(["witness", "--words", file], reply);
      expect(held.status).toBe(2);
      expect(held.stdout).toStartWith("🔴 TRONM · Findings remain · Revise");
      expect(held.stdout).toContain("Word check: 1 finding (scope 1)");
      expect(held.stdout).not.toContain("Tronm project");
      expect(held.stderr).toContain("I limited the task: «This will be a task for the Tronm project itself.»");
      expect(held.stderr).toContain("«PromptAudit»");
      const text = `${reply}\n${held.stdout}`;
      const bare = run(["witness", "--verify"], text);
      expect(bare.status).toBe(0);
      expect(bare.stderr).toContain("task words: not-compared");
      const again = run(["witness", "--verify", "--words", file], text);
      expect(again.status).toBe(0);
      expect(again.stderr).toContain("task words: same");
      const drifted = run(["drift", "--words", file, "--dir", root, "--strict"], reply);
      expect(drifted.status).toBe(2);
      expect(drifted.stdout).toContain("ask in your one question whether «PromptAudit» belongs to it");
      const unlimited = join(root, "plain.txt");
      await writeFile(unlimited, "Is that the best task?");
      const plain = run(["drift", "--words", unlimited, "--dir", root, "--strict"], reply);
      expect(plain.status).toBe(0);
      expect(plain.stderr).toContain("carry no limiting word");
      expect((await readdir(root)).sort()).toEqual(["plain.txt", "words.txt"]);
    } finally { await rm(root, { recursive: true, force: true }); }
  });
});

test("built CLI linked contract holds omitted evidence and carries supplied evidence into the receipt", async () => {
  const root = await mkdtemp(join(tmpdir(), "tronm-linked-cli-")), out = await mkdtemp(join(tmpdir(), "tronm-linked-out-"));
  try {
    const words = "Fix the mobile menu", reply = "The declared menu condition passed.";
    await writeFile(join(root, "map.md"), "menu"); await writeFile(join(root, "menu.ts"), "broken()");
    const contract = { task: { words, scopeQuote: words, contextFiles: ["map.md"], conditions: [{ id: "menu", path: "menu.ts", contains: "openMenu()", present: true }], runtimeChecks: [] }, mayChange: ["menu.ts"], review: { reading: { language: "en", goal: words, said: [{ point: words, quote: words }], possible: [], open: [], expertise: [], question: { text: "", why: "", options: [] } }, confirmed: true, answerPlan: { words, requirements: [{ id: "menu", quote: words }] } } };
    await writeFile(join(out, "contract.json"), JSON.stringify(contract));
    const bound = run(["contract", join(out, "contract.json"), "--dir", root, "--bind"]);
    expect(bound.status).toBe(0);
    await writeFile(join(out, "snapshot.json"), bound.stdout);
    await writeFile(join(root, "menu.ts"), "openMenu()"); await writeFile(join(out, "reply.txt"), reply);
    const args = ["contract", join(out, "snapshot.json"), "--dir", root, "--reply", join(out, "reply.txt")];
    expect(run(args).status).toBe(2);
    await writeFile(join(out, "answer.json"), JSON.stringify({ reply, coverage: [{ id: "menu", quote: reply }], claims: [{ quote: reply, kind: "fact", source: { path: "menu.ts", quote: "openMenu()" } }] }));
    expect(run([...args, "--answer", join(out, "answer.json")]).status).toBe(0);
    const receipt = run(["witness", join(out, "reply.txt"), "--dir", root, "--contract", join(out, "snapshot.json"), "--answer", join(out, "answer.json")]);
    expect(receipt.status).toBe(0); expect(receipt.stdout).toContain("conditions passed");
    for (const suffix of ["\n", "\r\n", "  \n", "\nCafe\u0301"]) {
      const original = reply + suffix;
      await writeFile(join(out, "reply.txt"), original);
      await writeFile(join(out, "answer.json"), JSON.stringify({ reply: original, coverage: [{ id: "menu", quote: reply }], claims: [{ quote: reply, kind: "fact", source: { path: "menu.ts", quote: "openMenu()" } }] }));
      expect(run([...args, "--answer", join(out, "answer.json")]).status).toBe(0);
      const witnessed = run(["witness", join(out, "reply.txt"), "--dir", root, "--contract", join(out, "snapshot.json"), "--answer", join(out, "answer.json")]);
      expect(witnessed.status).toBe(0);
      expect(run(["witness", "--verify", "--dir", root], original + "\n" + witnessed.stdout).status).toBe(0);
      await writeFile(join(out, "answer.json"), JSON.stringify({ reply: original + " Different", coverage: [], claims: [] }));
      expect(run(["witness", join(out, "reply.txt"), "--dir", root, "--contract", join(out, "snapshot.json"), "--answer", join(out, "answer.json")]).status).toBe(1);
    }
  } finally { await rm(root, { recursive: true, force: true }); await rm(out, { recursive: true, force: true }); }
});

describe("built CLI: outline of one file", () => {
  test("prints declaration lines without bodies, needs --dir, and exits 2 on a partial outline", async () => {
    const root = await mkdtemp(join(tmpdir(), "tronm-cli-skeleton-"));
    try {
      await writeFile(join(root, "tax.ts"), "export function tax(income: number): number {\n  return income * 0.2;\n}\n");
      await writeFile(join(root, "broken.ts"), "export function open() {\n  if (true) {\n");
      expect(run(["skeleton", "tax.ts"]).status).toBe(1);
      expect(run(["skeleton", "notes.md", "--dir", root]).status).toBe(1);
      const found = run(["skeleton", "tax.ts", "--dir", root]);
      expect(found.status).toBe(0);
      expect(found.stdout).toBe("1  export function tax(income: number): number { … }\n");
      expect(found.stderr).toContain("Nothing was sent or written.");
      const json = run(["skeleton", "tax.ts", "--dir", root, "--json"]);
      expect(JSON.parse(json.stdout).complete).toBe(true);
      const partial = run(["skeleton", "broken.ts", "--dir", root]);
      expect(partial.status).toBe(2);
      expect(partial.stderr).toContain("Partial:");
    } finally { await rm(root, { recursive: true, force: true }); }
  });
});

describe("built CLI: context proposal", () => {
  test("proposes the named files, accepts only on --auto without a terminal, and never prints contents", async () => {
    const root = await realpath(await mkdtemp(join(tmpdir(), "tronm-ctx-")));
    try {
      await mkdir(join(root, "src"));
      await writeFile(join(root, "src", "webhook.js"), "export const retry = 3;\n");
      await writeFile(join(root, "billing.js"), "export const price = 12;\n");
      const task = "Change only src/webhook.js: retry three times. Leave billing.js and .env as they are; see missing.ts.";
      expect(run(["context"], task).status).toBe(1);
      const unasked = run(["context", "--dir", root], task);
      expect(unasked.status).toBe(1);
      expect(unasked.stdout).toBe("");
      expect(unasked.stderr).toContain("src/webhook.js · 24 bytes · sha256 ");
      expect(unasked.stderr).toContain("there is no terminal to confirm in");
      const auto = run(["context", "--dir", root, "--auto"], task);
      expect(auto.status).toBe(0);
      expect(auto.stdout).toContain("CONTEXT FOR THIS TASK");
      expect(auto.stdout).toContain("- src/webhook.js (24 bytes · sha256 ");
      expect(auto.stdout).toContain("- billing.js (25 bytes · sha256 ");
      expect(auto.stdout).toContain("Read no further file without telling me first");
      expect(auto.stdout + auto.stderr).not.toContain("retry = 3");
      expect(auto.stderr).toContain("not proposed: missing.ts");
      expect(auto.stderr).toContain("automatic: accepted without the confirmation question");
      expect(run(["context", "--dir", root, "--auto", "--lang", "de"], task).stdout).toContain("KONTEXT FÜR DIESE AUFGABE");
      const json = run(["context", "--dir", root, "--json"], task);
      expect(json.status).toBe(0);
      const proposal = JSON.parse(json.stdout) as { contextFiles: string[]; confirmed: boolean; skipped: Array<{ name: string; reason: string }> };
      expect(proposal.contextFiles).toEqual(["src/webhook.js", "billing.js"]);
      expect(proposal.confirmed).toBe(false);
      expect(proposal.skipped).toEqual([expect.objectContaining({ name: "missing.ts", reason: "not-found" })]);
      expect(run(["context", "--dir", root, "--json", "--auto"], task).status).toBe(1);
      const none = run(["context", "--dir", root, "--auto"], "Make the page nicer.");
      expect(none.status).toBe(2);
      expect(none.stdout).toBe("");
      expect((await readdir(root)).sort()).toEqual(["billing.js", "src"]);
    } finally { await rm(root, { recursive: true, force: true }); }
  });
});

describe("built CLI: witness finds TRONM.md without --dir", () => {
  const reply = "notes.md was read. The form itself was not checked.";
  test("from a subdirectory the receipt binds the project memory and verifies the same way; named files still need --dir", async () => {
    const root = await realpath(await mkdtemp(join(tmpdir(), "tronm-auto-")));
    try {
      const sub = join(root, "src");
      await mkdir(sub);
      await writeFile(join(root, "notes.md"), "notes\n");
      expect(run(["memory", "add", "rule", "Prices stay in CHF", "--dir", root, "--write"]).status).toBe(0);
      const explicit = run(["witness", "--dir", root], reply);
      const auto = run(["witness"], reply, sub);
      expect(auto.status).toBe(0);
      expect(auto.stderr).toContain(`TRONM.md was found in ${root} and read`);
      const memoryLine = (out: string) => out.split("\n").find(line => line.includes("TRONM.md"));
      expect(memoryLine(auto.stdout)).toMatch(/TRONM\.md [0-9a-f]{12}/);
      expect(memoryLine(auto.stdout)).toBe(memoryLine(explicit.stdout));
      expect(run(["witness", "--verify"], `${reply}\n\n${auto.stdout}`, sub).status).toBe(0);
      const elsewhere = run(["witness", "--verify"], `${reply}\n\n${auto.stdout}`);
      expect(elsewhere.status).toBe(1);
      expect(elsewhere.stderr).toContain("--dir");
      const files = run(["witness", "--files", "notes.md"], reply, root);
      expect(files.status).toBe(1);
      expect(files.stderr).toContain("Files need an explicit project directory (--dir).");
      const named = run(["witness", "--dir", root, "--files", "notes.md"], reply);
      const refused = run(["witness", "--verify"], `${reply}\n\n${named.stdout}`, sub);
      expect(refused.status).toBe(1);
      expect(refused.stderr).toContain("names project files");
    } finally { await rm(root, { recursive: true, force: true }); }
  });
  test("outside any project the receipt says that no project memory was read", () => {
    const bare = run(["witness"], reply);
    expect(bare.status).toBe(0);
    expect(bare.stderr).toContain("project memory was not read");
    expect(bare.stdout).not.toMatch(/TRONM\.md [0-9a-f]{12}/);
  });
});

test("symbol requires a project and reports partial coverage", async () => {
 const root=await mkdtemp(join(tmpdir(),"tronm-cli-symbol-")); try {
 await writeFile(join(root,"a.ts"),"function Wanted() { return 'PRIVATE_BODY'; }\n");
 expect(run(["symbol","Wanted"]).status).toBe(1);
 const f=run(["symbol","wanted","--dir",root,"--json"]); expect(f.status).toBe(0); expect(JSON.parse(f.stdout).matches[0].name).toBe("Wanted"); expect(f.stdout).not.toContain("PRIVATE_BODY");
 await writeFile(join(root,"broken.ts"),"function other() {\n"); expect(run(["symbol","wanted","--dir",root]).status).toBe(2);
 } finally { await rm(root,{recursive:true,force:true}); }
});

describe("built CLI: stop hook started by the AI tool", () => {
  const event = (root: string, reply: string, continuing = false) => JSON.stringify({ hook_event_name: "Stop", stop_hook_active: continuing, transcript_path: join(root, "t.jsonl"), last_assistant_message: reply });
  const flawed = "Great question! This is 100% secure and will never fail.";
  test("a reply with findings exits 2 once, names them on stderr and is not handed back a second time", async () => {
    const root = await mkdtemp(join(tmpdir(), "tronm-hook-cli-"));
    try {
      await writeFile(join(root, "t.jsonl"), `${JSON.stringify({ type: "user", message: { role: "user", content: "Change only webhook.js." } })}\n`);
      const first = run(["hook"], event(root, flawed));
      expect(first.status).toBe(2);
      expect(first.stderr).toContain("Great question!");
      expect(first.stderr).toContain("hands back once per turn");
      expect(first.stdout).toContain("Task words: ");
      expect(first.stdout).toContain("1 limiting statement(s)");
      const second = run(["hook"], event(root, flawed, true));
      expect(second.status).toBe(0);
      expect(second.stderr).toContain("reported, not handed back again");
      const clean = run(["hook"], event(root, "I changed the retry count in webhook.js to three."));
      expect(clean.status).toBe(0);
      expect(clean.stdout).toContain("Word check: no finding");
    } finally { await rm(root, { recursive: true, force: true }); }
  });
  test("without a readable transcript the receipt says the words were not given; other events and empty replies block nothing", async () => {
    const root = await mkdtemp(join(tmpdir(), "tronm-hook-cli-"));
    try {
      const noWords = run(["hook"], event(root, "I changed the retry count."));
      expect(noWords.status).toBe(0);
      expect(noWords.stdout).toContain("Task words: not given");
      expect(noWords.stderr).toContain("were not found in the transcript");
      const empty = run(["hook"], event(root, ""));
      expect(empty.status).toBe(0);
      expect(empty.stdout).toBe("");
      const other = run(["hook"], JSON.stringify({ hook_event_name: "PreToolUse" }));
      expect(other.status).toBe(1);
      expect(other.stdout).toBe("");
    } finally { await rm(root, { recursive: true, force: true }); }
  });
  test("--config prints the entry with this fixed release and writes nothing", () => {
    const result = run(["hook", "--config"]);
    expect(result.status).toBe(0);
    expect(JSON.parse(result.stdout).hooks.Stop[0].hooks[0].command).toBe("npx -y @promptaudit/tronm@0.17.0 hook");
    expect(result.stderr).toContain("Nothing was written");
  });
});


describe("built CLI: figures against data", () => {
  const example = fileURLToPath(new URL("./fixtures/data-example.json", import.meta.url));
  const files = async (root: string) => {
    const texts = JSON.parse(await readFile(example, "utf8")) as { data: string; rules: string; reply: string };
    await writeFile(join(root, "sales.csv"), texts.data);
    await writeFile(join(root, "rules.json"), texts.rules);
    await writeFile(join(root, "reply.txt"), texts.reply);
    return texts;
  };
  test("the README prints the three files and the complete stdout of the real run", async () => {
    const root = await mkdtemp(join(tmpdir(), "tronm-data-cli-"));
    try {
      const texts = await files(root);
      const result = run(["data", "sales.csv", "reply.txt", "--rules", "rules.json"], undefined, root);
      expect(result.status).toBe(2);
      expect(result.stderr).toContain("Nothing was sent or written.");
      expect(result.stderr).toContain("whether the data itself is right");
      const readme = await readFile(fileURLToPath(new URL("../README.md", import.meta.url)), "utf8");
      for (const text of [texts.data, texts.rules, texts.reply, result.stdout]) expect(readme.replace(/\r\n/g, "\n")).toContain(text.replace(/\r\n/g, "\n").trim());
      expect((await readdir(root)).sort()).toEqual(["reply.txt", "rules.json", "sales.csv"]);
    } finally { await rm(root, { recursive: true, force: true }); }
  });
  test("--odcs compares the data file with a contract, exits 2 on a deviation and writes nothing", async () => {
    const root = await mkdtemp(join(tmpdir(), "tronm-odcs-cli-"));
    try {
      await writeFile(join(root, "t.csv"), "id,amount\n1,5\n2,abc\n2,7\n");
      const contract = "apiVersion: v3.0.2\nkind: DataContract\nname: t\nversion: 1.0.0\nschema:\n  - name: t\n    properties:\n      - name: id\n        logicalType: integer\n        primaryKey: true\n      - name: amount\n        logicalType: number\n        businessName: Betrag\n";
      await writeFile(join(root, "c.yaml"), contract);
      const bad = run(["data", "t.csv", "--odcs", "c.yaml", "--json"], undefined, root);
      expect(bad.status).toBe(2);
      const report = JSON.parse(bad.stdout) as { format: string; findings: { column: string; rule: string; examples: number[] }[]; truthCertified: boolean };
      expect(report.format).toBe("tronm-odcs-2");
      expect(report.findings.map(f => `${f.column}/${f.rule}/${f.examples.join(",")}`)).toEqual(["amount/type/2", "id/key/2,3"]);
      expect(report.truthCertified).toBe(false);
      expect(bad.stderr).toContain("Conforming to a contract is not correctness.");
      await writeFile(join(root, "t.csv"), "id,amount\n1,5\n2,6\n");
      const good = run(["data", "t.csv", "--odcs", "c.yaml", "--lang", "de"], undefined, root);
      expect(good.status).toBe(0);
      expect(good.stdout).toContain("Jede deklarierte Regel, die dieser Leser auswertet, ist eingehalten.");
      await writeFile(join(root, "reply.txt"), "Der Betrag ist 11.");
      const request = run(["data", "t.csv", "reply.txt", "--request", "--odcs", "c.yaml"], undefined, root);
      expect(request.status).toBe(0);
      expect(request.stdout).toContain('"businessName":"Betrag"');
      expect(request.stderr).toContain("Nothing was sent.");
      const refused = run(["data", "t.csv", "reply.txt", "--odcs", "c.yaml"], undefined, root);
      expect(refused.status).not.toBe(0);
      expect((await readdir(root)).sort()).toEqual(["c.yaml", "reply.txt", "t.csv"]);
    } finally { await rm(root, { recursive: true, force: true }); }
  });
  test("a reply whose figures are all in the data exits 0; --code tells an unchanged run from a changed one", async () => {
    const root = await mkdtemp(join(tmpdir(), "tronm-data-cli-"));
    try {
      await files(root);
      await writeFile(join(root, "good.txt"), "Net revenue across all 5 customers is 167'900 CHF. Miller leads with 124'800 CHF; one order of -2'300 CHF was cancelled.\n");
      const good = run(["data", "sales.csv", "good.txt", "--rules", "rules.json", "--json"], undefined, root);
      expect(good.status).toBe(0);
      const report = JSON.parse(good.stdout) as { status: string; code: string; truthCertified: boolean; counts: { exact: number } };
      expect([report.status, report.truthCertified, report.counts.exact]).toEqual(["no-finding", false, 4]);
      const same = run(["data", "sales.csv", "good.txt", "--rules", "rules.json", "--code", report.code], undefined, root);
      expect(same.status).toBe(0);
      expect(same.stderr).toContain("Code matches");
      await writeFile(join(root, "good.txt"), "Net revenue across all 5 customers is 167'900 CHF. Miller leads with 124'800 CHF; one order of -2'300 CHF was cancelled. \nMeyer: 10'000.\n");
      const changed = run(["data", "sales.csv", "good.txt", "--rules", "rules.json", "--code", report.code, "--lang", "de"], undefined, root);
      expect(changed.status).toBe(2);
      expect(changed.stderr).toContain("Code differs");
      expect(changed.stdout).toContain("TRONM-Datenprüfung [tronm-data-12]");
      await writeFile(join(root, "vague.txt"), "The numbers look fine overall; one order was cancelled.\n");
      const vague = run(["data", "sales.csv", "vague.txt", "--rules", "rules.json"], undefined, root);
      expect(vague.status).toBe(3);
      expect(vague.stdout.split("\n")[0]).toBe("🟡 TRONM · Data check · not checkable · the reply carries no figure to compare · not a pass");
    } finally { await rm(root, { recursive: true, force: true }); }
  });
  test("structured claims: a match exits 0, a claim the proposal calls uncheckable exits 3, a difference exits 2", async () => {
    const root = await mkdtemp(join(tmpdir(), "tronm-claims-cli-"));
    try {
      await writeFile(join(root, "t.csv"), "name;betrag\nAnna;100\nBen;250\n");
      await writeFile(join(root, "reply.txt"), "Anna hat 100 CHF.");
      const claim = (extra: object) => JSON.stringify({ claims: [{ quote: "Anna hat 100 CHF.", figure: "100", relation: "", negated: false, ...extra }] });
      const a = (value: string) => ({ calc: "a", a: { agg: "value", column: "betrag", rows: [{ column: "name", is: "eq", value }] }, b: null, uncheckable: "" });
      const status = async (text: string) => { await writeFile(join(root, "claims.json"), text); return run(["data", "t.csv", "reply.txt", "--claims", "claims.json"], undefined, root).status; };
      expect(await status(claim(a("Anna")))).toBe(0);
      expect(await status(claim({ calc: "", a: null, b: null, uncheckable: "the sentence names no column" }))).toBe(3);
      expect(await status(claim(a("Ben")))).toBe(2);
      expect(await status(JSON.stringify({ claims: [] }))).toBe(3);
    } finally { await rm(root, { recursive: true, force: true }); }
  });
  test("missing arguments, a linked data file and an unreadable table stop with a message and no output", async () => {
    const root = await mkdtemp(join(tmpdir(), "tronm-data-cli-"));
    try {
      await files(root);
      await symlink(join(root, "sales.csv"), join(root, "link.csv"));
      await writeFile(join(root, "empty.csv"), "only a header\n");
      for (const [args, message] of [[["data", "sales.csv"], "Usage: tronm data"], [["data", "link.csv", "reply.txt"], "Symlink input refused"], [["data", "empty.csv", "reply.txt"], "header line and at least one row"]] as const) {
        const result = run([...args], undefined, root);
        expect(result.status).toBe(1);
        expect(result.stdout).toBe("");
        expect(result.stderr).toContain(message);
      }
    } finally { await rm(root, { recursive: true, force: true }); }
  });
});

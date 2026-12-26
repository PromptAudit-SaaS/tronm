#!/usr/bin/env node
import { createInterface } from "node:readline/promises";
import { stdin, stdout, stderr, env } from "node:process";
import { realpath, lstat } from "node:fs/promises";
import { dirname, basename, join } from "node:path";
import { tune, heal, MAX_BYTES } from "./core";
import { readLocal, ship } from "./ship";
import { assembleIntentBrief, buildUnderstanding, intentRequest, parseReading, readingWarnings, renderReading, type IntentReply } from "./intent";
import { VERDICT_TEXT, absoluteSentences, effectSentences, buildReview, parseReview, reviewRequest, type Review } from "./review";
import { KINDS, MEMORY_FILE, addEntry, closeOpen, emptyMemory, findMemoryDirectory, memoryBrief, readMemory, serializeMemory, writeMemory, type Kind } from "./memory";
import { DEPTHS, lawBrief, researchBrief, type Depth } from "./briefs";
import { askModel, providerFromEnv, usageLine, type Usage } from "./provider";
import { DRIFT_TEXT, LANGS, anchorText, checkDrift, type Drift, type Lang } from "./steer";
import { RULE_FILES, inspect, planRuleFile, ruleBlock, writeRuleFile } from "./guard";
import { AnswerGates } from "./answer-gate";
import { Guides, guideRequest } from "./guide";
import { Checkpoints } from "./checkpoint";
import { CONTEXT_BOUNDARY, CONTEXT_LIMITS, SKIP_TEXT, contextOrder, suggestContext } from "./context";
import { findSymbols, SYMBOL_BOUNDARY } from "./symbol";
import { SKELETON_BOUNDARY, SKELETON_LIMITS, readSkeleton, skeletonText } from "./skeleton";
import { assessContract, bindContract, blockerText } from "./contract";
import { DATA_FORMAT, DATA_LIMITS, checkData, parseTable, renderData } from "./data";
import { CLAIMS_FORMAT, checkClaims, claimsRequest, renderClaims } from "./claims";
import { ODCS_FORMAT, checkContract, contractDefinitions, readContract, renderContract } from "./odcs";
import { issueWitness, parseWitness, receiptSignal, renderSignal, renderWitness, verificationSignal, verifyWitness } from "./witness";
import { conduct, type Ask } from "./run";
import { startUi } from "./ui";
import { clientConfig, serve } from "./mcp";
import { fileURLToPath } from "node:url";
import { HOOK_BOUNDARY, HOOK_LIMITS, hookConfig, lastHumanWords, parseStopEvent, readTranscriptTail } from "./hook";
import { architectRequest, assembleBuildOrder, parseDraft } from "./architect";
import { composeBrief } from "./communication";
import { HANDOVER_FILE, automaticStart, readHandover, serializeHandover, writeHandover } from "./resume";
import { CLOSING_CHECKS, OUTCOME_LABEL, OUTCOME_LABEL_EN, STANDING_RULE, STANDING_RULE_EN, checkText, composeHandover, fingerprint, type CheckAnswer, type CheckState } from "./handover";

export const VERSION = "0.17.0";
const HELP = `TRONM ${VERSION} — helps an AI understand what a person means, and keeps the work honest.

Two ways to work
  tronm run [file] --ask               Direct mode: your words, a reading you confirm, then your own model does the work and
      [--answer <text> | --skip] [--yes] [--revise] [--dir <d>] [--lang <en|de>] [--json]
                                       the answer is reviewed. Up to 3 requests to your model (5 with --revise).
  tronm init project [project words] [--file <name>] [--dir <d>] [--lang <en|de>] [--write]
                                       Project mode: start ${MEMORY_FILE} and put a short section into your AI tool's rule file
                                       (default AGENTS.md; also ${RULE_FILES.slice(1).join(", ")}).
  tronm guard [reply file] [--dir <d>] [--lang <en|de>] [--json]
                                       Project mode status; with a reply, the word check. Exit code 2 when something was found.
  tronm init direct                    Says whether your own model is set up for direct mode.

Understand
  tronm intent [file]                  Print a request for any AI: how can these words be understood?
                                       Separate stated points, possible meanings and open questions; the AI proposes, you review.
  tronm intent [file] --reply <file>   Check the AI's reply against the words; print the order for the working AI.
  tronm intent [file] --ask            Ask your own model directly (see "Your own model" in the README).
      --answer <text> | --skip         Reply to the single follow-up question, or leave it open.
      --yes                            You have read the reading and confirm it.
      --json                           Machine-readable output.
  tronm ui [--port <n>] [--dir <d>] [--write]
                                       Both ways of working on a local page in your browser, for people without a terminal.
                                       With --write the page may save ${MEMORY_FILE} and the rule-file section in that directory.

  tronm order [idea file] --goal <text> --first <text> --accept <text> [--not <text>] [--online] [--lang <en|de>]
                                       An order from five statements of your own, without any AI. --online adds the security baseline.
  tronm architect [file] [--existing <file>] [--limits <text>] [--online] [--lang <en|de>]
                                       Software work: print a request for any AI to draft parts, steps and tests.
  tronm architect [file] … --reply <file> | --ask
                                       Check the draft and print the build order for your coding AI, or the questions to answer first.

Check
  tronm guide <words file>             Print step-drafting instructions; no model call.
  tronm guide <plan.json> --dir <d> --reply <submissions.json> [--lang <en|de>]
                                       One-shot inspection of ordered {stepId,reply} submissions; not pre-edit binding.
                                       Runtime checks remain not-run; no scripts, writes or host lock.
  tronm answer <plan.json> --reply <submission.json> [--dir <d>]
                                       Checks declared answer coverage and local source quotes; not truth. No pre-draft binding in this one-shot CLI.
  tronm checkpoint <task.json> --dir <d> --reply <file> [--yes] [--lang <en|de>]
                                       Read named source files and check declared literal conditions. --yes means the draft claims
                                       whole-task completion, which is held. JSON report; exit 2 on hold. No scripts or writes.
  tronm context [words file] --dir <d> [--auto] [--lang <en|de>] [--json]
                                       Which files does this task name? Proposes the project files written in your own words by
                                       their path (${MEMORY_FILE} first when present): at most ${CONTEXT_LIMITS.files} files and ${CONTEXT_LIMITS.total} bytes in total, with
                                       size and SHA-256, never contents. After you confirm in the terminal it prints the context
                                       order for your AI; --auto accepts the list without that question. Lists no directory.
  tronm symbol <name> --dir <d> [--json]
  tronm skeleton <path> --dir <d> [--json]
                                       What does this file declare? Prints the declaration lines of one TypeScript or JavaScript
                                       file (functions, classes, interfaces, types) with line numbers, without bodies, initialisers,
                                       comments or string contents: at most ${SKELETON_LIMITS.entries} entries and ${SKELETON_LIMITS.total} bytes. A textual outline, not a
                                       parser; exit 2 when it is partial. Lists no directory, writes nothing.
  tronm contract <contract.json> --dir <d> --bind [--previous <snapshot.json> --reason "<why>"]
                                       BEFORE edits: record which files may change and which must stay, with their hashes, plus names
                                       and hashes of the other project files (never contents).
                                       Prints a snapshot to keep (for example > /tmp/contract.snapshot.json); nothing is written.
                                       --previous with --reason: the new snapshot names the one it replaces, the reason in the person's
                                       words and the files that became changeable or lost protection. The reason is not checked, the
                                       earlier snapshot is not kept, and a contract bound without this reference is not noticed.
  tronm contract <snapshot.json> --dir <d> --reply <file> [--answer <submission.json>] [--yes] [--lang <en|de>]
                                       AFTER edits: re-read the files. Holds (exit 2) on a changed protected file, a file nobody named
                                       that was created, changed or removed, a failed
                                       condition, a wording finding or an unrun runtime check; proposes rule lines for ${MEMORY_FILE}.
                                       Blocks no write and runs no command; a snapshot bound before format 3 observes named files only.
  tronm witness [reply file] [--words <file>] [--dir <d>] [--files <a,b>] [--after <code>] [--before <draft file>] [--lang <en|de>] [--json]
      [--contract <snapshot.json> [--yes]]
                                       --words names a file with the person's own words for this task. When they carry a limiting
                                       word (only, itself, nur, selbst …), a name with an inner capital that the reply uses and that
                                       stands neither in those words nor in ${MEMORY_FILE} is a finding. Without --words the receipt
                                       (format v6) says so and is never green. A name match, not topic understanding.
                                       --contract re-reads the files of a bound work contract for this reply and prints its result in
                                       the receipt (format v4); --yes means the reply claims completion. Exit 2 when the contract holds.
                                       --before locally compares two supplied drafts; amber only if word findings disappear.
                                       Colours appear only in a terminal (NO_COLOR disables them); receipt lines remain plain.
                                       Step receipt for one reply: word check, hash of the exact text, hashes of ${MEMORY_FILE} and the
                                       named files. Without --dir, ${MEMORY_FILE} is looked for in this directory and above it, up to
                                       the repository top; named files need --dir. Put the printed lines below the reply. Exit 2 on findings.
  tronm witness [file] --verify [--dir <d>] [--words <file>] [--contract <snapshot.json>] [--lang <en|de>] [--json]
                                       With --words: also says whether the receipt names those words and repeats the name match.
                                       With --contract: also says whether the receipt names that snapshot. The contract is not assessed again.
                                       Recompute a receipt from a text that carries it. Exit 2 when it no longer matches.
                                       A receipt records one call; it does not show who ran it or that the text is true.
  tronm hook [--dir <d>] [--lang <en|de>]
                                       For AI tools that run a command when a reply ends (tried shape: Claude Code Stop hook). Reads
                                       the Stop event from stdin, takes the reply from it and the person's last message from the
                                       transcript it names, and runs the witness word check. Exit 2 hands the findings back to the
                                       AI once per turn. The tool starts it, not the AI. Reads only.
  tronm hook --config [--lang <en|de>] Print the settings entry with this fixed release. Nothing is written.
  tronm data <data file> <reply file> [--rules <rules.json>] [--path <list>] [--header <line>] [--code <code>] [--lang <en|de>] [--json]
                                       Are the figures of a reply in the data? Reads one CSV/TSV file with a header line or a JSON
                                       list of flat objects (at most ${DATA_LIMITS.rows} rows) and compares every figure the reply writes in digits
                                       by value: a cell, a column sum, mean, smallest or largest value, a row count, or a sum,
                                       difference or share of other figures of the reply. One line per figure says where it was
                                       found. Exit 2 when a figure has no match, stands only in another row or column than the
                                       sentence names, or a value the rules say must be named is missing.
                                       --rules: your own {"terms": {"word": "column"}, "watch": [{"column": "…", "value": "…"}],
                                       "measures": [{"name": "…", "numerator": "column", "denominator": "column"}]}.
                                       Nested JSON: an object that holds one list of objects is read as that list (--path
                                       <keys.joined.by.points> when it holds several); objects inside a row become columns such
                                       as konto.saldo. Lists inside a row and numbers outside the list are not read and are
                                       named as not checkable (exit 3). "totals": [{"total": "path", "column": "…", "where":
                                       {"column": "…", "value": "…"}}] in the rules has a stated total recomputed from its column.
                                       Period table (a yearly ledger: one column per month and a total column): "matrix":
                                       {"label": "column", "columns": ["Jan", …], "total": "column", "empty": "zero", "sums":
                                       [{"row": "…", "plus": ["…"], "minus": ["…"]}]} has every row recomputed against its total and
                                       every declared sum of rows in each column. Without "empty": "zero" an empty cell is not a 0.
                                       Statement with rate and base (a monthly pay slip): "rates": {"label": "column", "rate":
                                       "column", "base": "column", "amount": "column", "round": 0.05, "sums": [{"row": "…", "plus":
                                       ["…"], "minus": ["…"]}]} has every line with a rate (in percent) and a base recomputed and
                                       every declared sum of lines. Without "round" amounts are rounded to 0.01.
                                       Summary line under the table: "footer": {"label": "column", "row": "Total", "columns":
                                       ["…"]} takes the last line out of the data lines and recomputes each named column from the
                                       lines above. Undeclared, a last line that equals the sum above it is named as not checkable
                                       (exit 3); "footer": "none" states that it is a data line.
                                       Lines above the table (client, period, export date): a header line further down is recognised
                                       by shape and named as not checkable (exit 3) until you declare it with --header <line number>.
                                       --code: compare with the code of an earlier run on the same files (format ${DATA_FORMAT}).
                                       Arithmetic and text matching, no model. It does not show that the data is right or that the
                                       reply means what the figure says; a value that matches by coincidence counts as found.
  tronm data <data file> <reply file> --request
                                       Second way (format ${CLAIMS_FORMAT}, source only): print a request for any AI to say, per sentence,
                                       which column, rows and calculation it means. The request carries the reply, the column names
                                       and the distinct values of text columns; no numeric cell. Nothing is sent.
  tronm data <data file> <reply file> --claims <file> | --ask [--lang <en|de>] [--json]
                                       Check that proposal: the quote must stand literally in the reply and the columns must exist;
                                       the value is recomputed locally. Each claim: matches, differs, not checkable or rejected.
                                       Exit 2 when a claim differs. --ask sends the request once to your own model (TRONM_API_URL).
                                       The proposal is not checked for reading the sentence correctly.
  tronm data <data file> --odcs <contract.yaml|json> [--object <name>] [--lang <en|de>] [--json]
                                       Data contract (format ${ODCS_FORMAT}, source only): read one contract in the layout of the Open
                                       Data Contract Standard v3 and compare each declared column with the data file: present,
                                       logical type, required, unique, key, numeric and length limits. Exit 2 on a deviation.
                                       Quality rules, patterns, formats and nested types are listed as not checked. With --request
                                       or --ask, --odcs adds the business name and description of each column to the request.
                                       The contract is your statement; conforming to it does not show that the data is right.
  tronm check <order> <answer>         Print a model-review request comparing meaning against the order; list absolute/effect wording locally.
  tronm check <order> <answer> --reply <file> | --ask
                                       Check model-proposed deviations and missing requirements; not factual verification.
                                       --reply reads a saved review; --ask sends the texts to your configured model.
  tronm tune [file]                    Review hints for a prompt; the task is not changed.
  tronm heal [file]                    Conservative JSON repair (fence, trailing commas).
  tronm ship [directory]               Read-only project observations and specialist tools to consider.

Prepare
  tronm research <quick|deep|expert> [file]            Research order with source rules.
  tronm law [file] --operator <place> --markets <places> [--users <kind>]
                                                        Legal-scope order. Not legal advice.

Remember
  tronm memory [show|brief] [--dir <d>]                Show ${MEMORY_FILE}, or print the re-entry text for a new AI session.
  tronm memory add <${KINDS.join("|")}> <text> [--dir <d>] [--write]
  tronm memory close <number> [--dir <d>] [--write]    Move an open entry to done.

  tronm handover --done <text> --open <text> --next <text> [--project <text>] [--decisions <text>] [--keep <text>]
      [--online --checks <file>] [--lang <en|de>] [--dir <d>] [--write [--auto]]
                                       Closing of a working session: the re-entry text for the next one, from your own statements.
                                       --write saves it as ${HANDOVER_FILE} in the directory after you confirm in the terminal;
                                       --auto saves without that question (scripts, routine). An earlier closing is replaced.
  tronm handover --template [--lang <en|de>]         Print the security points of the closing as a file to fill in for --checks.
  tronm resume [--dir <d>] [--auto]    Start of the next session: print the saved closing from ${HANDOVER_FILE} for your AI, after
                                       comparing it with the SHA-256 recorded when it was written (exit 2 when it differs).
                                       --auto prints it with the instruction to start the next step without waiting for your
                                       confirmation, and prints nothing when the text differs. Limits and scope stay as written.

Steer
  tronm anchor [--dir <d>] [--lang <en|de>]            Standing working agreement for a long AI session, built from ${MEMORY_FILE}.
  tronm drift [reply file] [--words <file>] [--dir <d>] [--lang <en|de>] [--json] [--strict]
                                                        Word-check one AI reply against it; print the correction to send back.
                                                        --words adds the name match against the person's limiting statement
                                                        (also for: tronm guard [reply file] --words <file>).

Connect an AI client
  tronm mcp [--dir <d>]                Local connection for AI clients that speak the Model Context Protocol (for example Claude
                                       Desktop): the AI itself calls TRONM before it works. Reads ${MEMORY_FILE} in --dir only;
                                       no model call, no network, no file change.
  tronm mcp --config [--dir <d>]       Print the entry for the client's configuration file. Nothing is written.

Input: a file, a pipe or one interactive line. Without --ask nothing is sent anywhere; without --write no file is changed.
--write changes only ${MEMORY_FILE}, ${HANDOVER_FILE} and TRONM's own marked section in the rule file you name; an existing rule file is backed up first.
Results go to stdout, notes to stderr. No telemetry. No guarantee of correctness, security or legal compliance.`;

const VALUE_FLAGS = new Set(["--path", "--header", "--odcs", "--object", "--words", "--reply", "--answer", "--dir", "--operator", "--markets", "--users", "--port", "--lang", "--file", "--goal", "--first", "--accept", "--not", "--existing", "--limits", "--done", "--open", "--next", "--project", "--decisions", "--keep", "--checks", "--files", "--after", "--before", "--contract", "--previous", "--reason", "--rules", "--code", "--claims"]);
const BOOLEAN_FLAGS = new Set(["--ask", "--skip", "--yes", "--json", "--write", "--strict", "--revise", "--online", "--template", "--config", "--verify", "--bind", "--auto", "--help", "--version", "--request"]);
function parseArgs(argv: string[]) {
  const positional: string[] = [];
  const values = new Map<string, string>();
  const flags = new Set<string>();
  for (let i = 0; i < argv.length; i++) {
    const arg = argv[i] ?? "";
    if (VALUE_FLAGS.has(arg)) {
      const value = argv[++i];
      if (value === undefined) throw new Error(`${arg} needs a value.`);
      values.set(arg, value);
    } else if (BOOLEAN_FLAGS.has(arg)) flags.add(arg);
    else if (arg.startsWith("--")) throw new Error(`Unknown option ${arg}. Use --help.`);
    else positional.push(arg);
  }
  return { positional, values, flags };
}

async function readFileArg(file: string): Promise<string> {
  // Reject an explicitly named symlink before resolving its parent.
  if ((await lstat(file).catch(() => { throw new Error("Input not found."); })).isSymbolicLink()) throw new Error("Symlink input refused.");
  const path = await realpath(file);
  const text = await readLocal(dirname(path), basename(path));
  if (text === null) throw new Error("Input not found.");
  return text;
}
async function ask(question: string): Promise<string> {
  const rl = createInterface({ input: stdin, output: stderr });
  try { return await rl.question(question); } finally { rl.close(); }
}
async function input(file?: string): Promise<string> {
  if (file) return readFileArg(file);
  if (stdin.isTTY) return ask("Input (one line; use a file or pipe for multiline text): ");
  const chunks: Buffer[] = [];
  let bytes = 0;
  for await (const chunk of stdin) {
    const buffer = Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk);
    bytes += buffer.length;
    if (bytes > MAX_BYTES) throw new Error("Input exceeds 1 MiB.");
    chunks.push(buffer);
  }
  return Buffer.concat(chunks).toString("utf8");
}
const note = (text: string) => { stderr.write(`${text}\n`); };
const today = () => new Date().toISOString().slice(0, 10);
const limit = (positional: string[], max: number) => { if (positional.length > max) throw new Error("Too many arguments."); };
type Args = ReturnType<typeof parseArgs>;

/** `fast` marks a reading or review: it goes to TRONM_FAST_MODEL when that is set, otherwise to TRONM_MODEL like everything else. */
async function modelReply(args: Args, system: string, user: string, fast = false): Promise<string> {
  const file = args.values.get("--reply");
  if (file !== undefined && args.flags.has("--ask")) throw new Error("Use either --reply or --ask.");
  if (file !== undefined) return readFileArg(file);
  const provider = providerFromEnv(env);
  note(fast && provider.fastModel ? "Sending your text once to the fast model (TRONM_FAST_MODEL) at TRONM_API_URL …" : "Sending your text once to the model set in TRONM_API_URL …");
  return askModel(provider, system, user, fetch, { fast });
}

/** Shows the reading, collects the one answer and the confirmation, and builds the order. With `mustConfirm` an unconfirmed reading stops here. */
async function settle(args: Args, words: string, raw: string, mustConfirm: boolean) {
  const understanding = buildUnderstanding(words, parseReading(raw));
  note(`\n${renderReading(understanding)}\n`);
  for (const warning of readingWarnings(understanding)) note(`Note: ${warning}`);
  // Prompts are possible only when the words did not arrive through a pipe.
  const interactive = stdin.isTTY === true;
  let reply: IntentReply | null = null;
  if (understanding.question) {
    const answer = args.values.get("--answer");
    if (answer !== undefined && args.flags.has("--skip")) throw new Error("Use either --answer or --skip.");
    if (answer !== undefined && answer.trim()) reply = { kind: "answered", answer };
    else if (args.flags.has("--skip")) reply = { kind: "skipped" };
    else if (interactive) {
      const given = (await ask("Your answer (a number, your own words, or empty to leave it open): ")).trim();
      const option = /^\d+$/.test(given) ? understanding.question.options[Number(given) - 1] : undefined;
      reply = given ? { kind: "answered", answer: option ?? given } : { kind: "skipped" };
    } else throw new Error("The reading has one question (shown above). Run again with --answer \"…\" or --skip.");
  }
  let confirmed = args.flags.has("--yes");
  if (!confirmed && interactive) {
    confirmed = /^(y|yes|j|ja)$/i.test((await ask("Is this what you mean? [y/N] ")).trim());
    if (!confirmed) throw new Error("Not confirmed. Nothing was produced; change your words and run again.");
  }
  if (!confirmed && mustConfirm) throw new Error("The reading above is not confirmed, so no work was started. Read it, then run again with --yes.");
  if (!confirmed) note("Note: the reading is not confirmed (no --yes); the order says so.");
  return { understanding, reply, confirmed, brief: assembleIntentBrief(words, understanding, reply, { confirmed }) };
}

async function intent(args: Args) {
  limit(args.positional, 1);
  const request = intentRequest(await input(args.positional[0]));
  if (!args.values.has("--reply") && !args.flags.has("--ask")) {
    stdout.write(`${request.text}\n`);
    note("\nNothing was sent. Paste the text above into any AI, save its reply to a file and run:\n  tronm intent <your words file> --reply <reply file>\nOr let TRONM ask your own model: tronm intent <file> --ask");
    return;
  }
  const { understanding, reply, confirmed, brief } = await settle(args, request.words, await modelReply(args, request.system, request.user, true), false);
  stdout.write(args.flags.has("--json") ? `${JSON.stringify({ words: request.words, understanding, reply, confirmed, brief }, null, 2)}\n` : `${brief}\n`);
}

function reviewNotes(review: Review) {
  note(`\n${VERDICT_TEXT[review.verdict]}`);
  note(`backed ${review.counts.backed} · claimed ${review.counts.claimed} · deviation ${review.counts.deviation} · missing ${review.missing.length}`);
  for (const item of review.items) note(`  [${item.status}${item.absolute ? ", absolute" : ""}${item.quoteFound ? "" : ", quote not found in the answer"}] ${item.claim}${item.reason ? ` — ${item.reason}` : ""}`);
  for (const m of review.missing) note(`  [missing] ${m.requirement}`);
  for (const s of review.unclassifiedAbsolutes) note(`  [absolute wording, not classified] ${s}`);
  for (const s of review.unclassifiedEffects) note(`  [states an effect without a measurement, not classified] ${s}`);
  note("The review compares two texts. \"backed\" means a basis is named, not that it was verified.");
}
/** Says plainly when the name match against the person's limiting statement did not run. */
function scopeNote(result: Drift) {
  if (result.scope === "not-given") note("No --words: the reply was not compared with the person's limiting statement.");
  else if (result.scope === "no-limit") note("The words passed carry no limiting word (only, itself, nur, selbst …): the name match did not run.");
  else note("Name match against the limiting statement ran. It sees names written with an inner capital only, not topics.");
}
const wordsArg = async (args: Args): Promise<string | undefined> => { const file = args.values.get("--words"); return file === undefined ? undefined : readFileArg(file); };
function driftNotes(result: Drift) {
  for (const f of result.findings) note(`  [${DRIFT_TEXT[f.kind]}]${f.quote && f.kind !== "questions" ? ` ${f.quote}` : ""}${f.entry ? ` ← ${f.entry}` : ""}`);
  note(result.findings.length
    ? `${result.findings.length} finding(s) from word lists and word overlap. Read each one; a match is not a judgement.`
    : "No finding from the word checks. This does not mean the reply is right.");
}

async function check(args: Args) {
  limit(args.positional, 2);
  const [orderFile, answerFile] = args.positional;
  if (!orderFile || !answerFile) throw new Error("Usage: tronm check <order file> <answer file> [--reply <file> | --ask]");
  const request = reviewRequest(await readFileArg(orderFile), await readFileArg(answerFile));
  if (!args.values.has("--reply") && !args.flags.has("--ask")) {
    stdout.write(`${request.text}\n`);
    const local = absoluteSentences(request.answer);
    note(`\nNothing was sent. Local word check: ${local.length ? `${local.length} sentence(s) with absolute wording:` : "no absolute wording found (a word list, not a judgement)."}`);
    for (const sentence of local) note(`  - ${sentence}`);
    const effects = effectSentences(request.answer).filter(s => !local.includes(s));
    if (effects.length) note(`${effects.length} sentence(s) that state an effect without naming a measurement:`);
    for (const sentence of effects) note(`  - ${sentence}`);
    note("For the full review paste the text above into an independent AI and run again with --reply <file>, or use --ask.");
    return;
  }
  const review = buildReview(parseReview(await modelReply(args, request.system, request.user, true)), request.answer);
  if (args.flags.has("--json")) { stdout.write(`${JSON.stringify(review, null, 2)}\n`); return; }
  reviewNotes(review);
  if (review.followUp) stdout.write(`${review.followUp}\n`); else note("No follow-up needed from this review.");
}

/** Figures of a reply against one named data file. Reads three files at most (a data contract is one of them); sends nothing without --ask and writes nothing. */
async function data(args: Args) {
  limit(args.positional, 2);
  const [dataFile, replyFile] = args.positional;
  const rulesFile = args.values.get("--rules");
  const lang = language(args);
  const contractFile = args.values.get("--odcs");
  const objectName = args.values.get("--object");
  const listPath = args.values.get("--path");
  if (objectName !== undefined && contractFile === undefined) throw new Error("--object belongs to --odcs.");
  const headerText = args.values.get("--header");
  if (headerText !== undefined && !/^[1-9]\d{0,6}$/.test(headerText.trim())) throw new Error("--header needs the line number of the header line, for example --header 4.");
  const headerLine = headerText === undefined ? undefined : Number(headerText.trim());
  if (headerLine !== undefined && (contractFile !== undefined || args.values.get("--claims") !== undefined || args.flags.has("--request") || args.flags.has("--ask"))) throw new Error("--header belongs to the figure check (data file and reply file); --odcs, --request, --claims and --ask read a table that starts with its header line.");
  if (listPath !== undefined && (contractFile !== undefined || args.values.get("--claims") !== undefined || args.flags.has("--request") || args.flags.has("--ask"))) throw new Error("--path belongs to the figure check (data file and reply file); --odcs, --request, --claims and --ask read flat data only.");
  if (contractFile !== undefined && dataFile && !replyFile) {
    if (rulesFile !== undefined || args.values.get("--code") !== undefined || args.values.get("--claims") !== undefined || args.flags.has("--request") || args.flags.has("--ask")) throw new Error("Without a reply file --odcs only compares the data file with the contract.");
    const report = checkContract(await readFileArg(dataFile), await readFileArg(contractFile), lang, objectName);
    stdout.write(args.flags.has("--json") ? `${JSON.stringify(report, null, 2)}\n` : `${renderContract(report, VERSION, lang)}\n`);
    for (const text of report.notes) note(`Note: ${text}`);
    if (report.status === "differs") process.exitCode = 2;
    note(report.boundary);
    note("Nothing was sent or written.");
    return;
  }
  if (!dataFile || !replyFile) throw new Error("Usage: tronm data <data file> <reply file> [--rules <rules.json>] [--path <list>] [--header <line>] [--code <code>] [--lang <en|de>] [--json]");
  const claimsFile = args.values.get("--claims");
  if (args.flags.has("--request") || claimsFile !== undefined || args.flags.has("--ask")) {
    if (rulesFile !== undefined || args.values.get("--code") !== undefined) throw new Error("--rules and --code belong to the figure check, not to --request, --claims or --ask.");
    if ([args.flags.has("--request"), claimsFile !== undefined, args.flags.has("--ask")].filter(Boolean).length > 1) throw new Error("Use one of --request, --claims or --ask.");
    const dataText = await readFileArg(dataFile);
    const reply = await readFileArg(replyFile);
    if (contractFile !== undefined && claimsFile !== undefined) throw new Error("--odcs adds definitions to the request (--request or --ask); a finished proposal is checked without it.");
    const definitions = contractFile === undefined ? [] : contractDefinitions(readContract(await readFileArg(contractFile), objectName), parseTable(dataText));
    const request = claimsRequest(dataText, reply, definitions);
    if (contractFile !== undefined) note(`Data contract: business name or description of ${definitions.length} column(s) added to the request. The data file was not compared with the contract here; run tronm data <data file> --odcs <contract> for that.`);
    if (args.flags.has("--request")) {
      stdout.write(`${request.system}\n\n${request.user}\n`);
      note("\nNothing was sent. The text above carries your reply, the column names and the distinct values of text columns; no numeric cell.");
      note("Paste it into any AI, save its answer to a file and run:\n  tronm data <data file> <reply file> --claims <that file>");
      return;
    }
    let proposal: string;
    if (claimsFile !== undefined) proposal = await readFileArg(claimsFile);
    else {
      const provider = providerFromEnv(env);
      note("Sending the reply, the column names and the distinct values of text columns once to the model set in TRONM_API_URL …");
      proposal = await askModel(provider, request.system, request.user, fetch, { fast: false });
    }
    const report = checkClaims(dataText, reply, proposal, lang);
    stdout.write(args.flags.has("--json") ? `${JSON.stringify(report, null, 2)}\n` : `${renderClaims(report, VERSION, lang)}\n`);
    for (const text of report.notes) note(`Note: ${text}`);
    if (report.status === "contradicted") process.exitCode = 2;
    else if (report.status === "open") process.exitCode = 3;
    note(report.boundary);
    note(claimsFile !== undefined ? "Nothing was sent or written." : "One request was sent to your own model. Nothing was written.");
    return;
  }
  if (contractFile !== undefined) throw new Error("--odcs belongs to the contract comparison (no reply file) or to --request / --ask.");
  const report = checkData(await readFileArg(dataFile), await readFileArg(replyFile), rulesFile === undefined ? null : await readFileArg(rulesFile), lang, listPath ?? "", headerLine);
  stdout.write(args.flags.has("--json") ? `${JSON.stringify(report, null, 2)}\n` : `${renderData(report, VERSION, lang)}\n`);
  for (const text of report.notes) note(`Note: ${text}`);
  const expected = args.values.get("--code");
  if (expected !== undefined) {
    if (expected.trim() === report.code) note("Code matches: same data, reply, rules and result as the run that printed it.");
    else { note(`Code differs: this run gives ${report.code}. The data, the reply, the rules or the result is not what that run saw.`); process.exitCode = 2; }
  }
  if (report.status === "findings") process.exitCode = 2;
  else if (report.status === "not-checkable" && process.exitCode !== 2) process.exitCode = 3;
  note(report.boundary);
  note("Nothing was sent or written.");
}

async function memory(args: Args) {
  const [action = "show", ...rest] = args.positional;
  const directory = await projectDirectory(args);
  const current = await readMemory(directory);
  if (action === "show" || action === "brief") {
    limit(rest, 0);
    if (!current) throw new Error(`No ${MEMORY_FILE} in this directory yet. Start with: tronm memory add project "…" --write`);
    stdout.write(action === "show" ? serializeMemory(current) : `${memoryBrief(current, today())}\n`);
    return;
  }
  let next;
  if (action === "add") {
    const [kind, ...words] = rest;
    if (!kind || !(KINDS as readonly string[]).includes(kind)) throw new Error(`Usage: tronm memory add <${KINDS.join("|")}> <text>`);
    next = addEntry(current ?? emptyMemory(), kind as Kind, words.length ? words.join(" ") : await input(), today());
  } else if (action === "close") {
    limit(rest, 1);
    if (!current) throw new Error(`No ${MEMORY_FILE} in this directory yet.`);
    next = closeOpen(current, Number(rest[0]), today());
  } else throw new Error("Unknown memory action. Use show, brief, add or close.");
  if (args.flags.has("--write")) note(`Written: ${await writeMemory(directory, next)}`);
  else { stdout.write(serializeMemory(next)); note(`\nPreview only; nothing was written. Add --write to save ${MEMORY_FILE}.`); }
}

function language(args: Args): Lang {
  const lang = args.values.get("--lang") ?? "en";
  if (!(LANGS as readonly string[]).includes(lang)) throw new Error(`--lang must be one of: ${LANGS.join(", ")}.`);
  return lang as Lang;
}
async function projectDirectory(args: Args): Promise<string> {
  const directory = await realpath(args.values.get("--dir") ?? process.cwd());
  if (!(await lstat(directory)).isDirectory()) throw new Error("Choose a project directory.");
  return directory;
}
async function anchor(args: Args) {
  limit(args.positional, 0);
  const current = await readMemory(await projectDirectory(args));
  if (!current) throw new Error(`No ${MEMORY_FILE} in this directory yet. Start with: tronm memory add project "…" --write`);
  stdout.write(`${anchorText(current, today(), language(args))}\n`);
  note("\nNothing was sent or written. Put this text where your AI tool keeps standing instructions, or at the start of a session. It is guidance; TRONM cannot make a model follow it.");
}
async function drift(args: Args) {
  limit(args.positional, 1);
  const current = await readMemory(await projectDirectory(args));
  const result = checkDrift(current, await input(args.positional[0]), language(args), await wordsArg(args));
  if (args.flags.has("--json")) stdout.write(`${JSON.stringify(result, null, 2)}\n`);
  else {
    if (!current) note(`No ${MEMORY_FILE} here: settled and rejected points were not compared.`);
    scopeNote(result);
    driftNotes(result);
    if (result.followUp) stdout.write(`${result.followUp}\n`);
  }
  if (args.flags.has("--strict") && result.findings.length) process.exitCode = 2;
}

/** Step receipt for one reply, or the re-check of a text that carries one. Reads only; project files only with an explicit --dir. */
async function witness(args: Args) {
  limit(args.positional, 1);
  const chosen = args.values.has("--dir") ? await projectDirectory(args) : null;
  // Without --dir only TRONM.md is looked for (start directory, then upwards to the repository top); named files and contracts keep needing --dir.
  const found = chosen ? null : await findMemoryDirectory(process.cwd());
  const directory = chosen ?? found;
  const text = await input(args.positional[0]);
  if (args.flags.has("--verify")) {
    if (args.values.has("--files") || args.values.has("--after") || args.values.has("--before")) throw new Error("--verify takes the receipt's own values; leave out --files, --after and --before.");
    const lang = language(args);
    const held = args.values.get("--contract");
    if (!chosen && found && (parseWitness(text)?.stated.files.length ?? 0) > 0) throw new Error("This receipt names project files. Pass the project directory with --dir.");
    const result = await verifyWitness(text, directory, VERSION, lang, held === undefined ? undefined : JSON.parse(await readFileArg(held)) as unknown, await wordsArg(args));
    if (args.flags.has("--json")) stdout.write(`${JSON.stringify({...result, signal: verificationSignal(result, lang)}, null, 2)}\n`);
    else {
      note(`Text: ${result.reply} · word check: ${result.wordCheck} · ${MEMORY_FILE}: ${result.memory}${result.files.map(f => ` · ${f.path}: ${f.state}`).join("")}${result.contract === "none" ? "" : ` · work contract: ${result.contract}`}${result.task === "none" ? "" : ` · task words: ${result.task}`} · TRONM version: ${result.version}`);
      note(`Code stated ${result.code.stated}, recomputed ${result.code.computed}.`);
      stdout.write(`${renderSignal(verificationSignal(result, lang), Boolean(stdout.isTTY) && env["NO_COLOR"] === undefined)}\n`);
    }
    if (result.status === "differs") process.exitCode = 2;
    return;
  }
  const lang = language(args);
  const files = (args.values.get("--files") ?? "").split(",").map(f => f.trim()).filter(Boolean);
  const previous = args.values.get("--after");
  const beforePath = args.values.get("--before");
  const priorReply = beforePath === undefined ? undefined : await input(beforePath);
  const snapshotFile = args.values.get("--contract");
  if (files.length && !chosen) throw new Error("Files need an explicit project directory (--dir).");
  if (snapshotFile !== undefined && !chosen) throw new Error("--contract needs the project directory (--dir).");
  if (args.flags.has("--yes") && snapshotFile === undefined) throw new Error("--yes belongs to --contract here.");
  const snapshot: unknown = snapshotFile === undefined ? undefined : JSON.parse(await readFileArg(snapshotFile));
  const answerFile = args.values.get("--answer");
  if (answerFile && snapshotFile === undefined) throw new Error("--answer needs --contract here.");
  const answer: unknown = answerFile ? JSON.parse(await readFileArg(answerFile)) : undefined;
  let blockers: readonly string[] = [];
  const contract = snapshotFile === undefined ? {} : { contract: async (_normalized: string, memory: Awaited<ReturnType<typeof readMemory>>) => { const report = await assessContract(directory as string, snapshot, text, args.flags.has("--yes"), memory, lang, answer); blockers = report.blockers; return report; } };
  const words = await wordsArg(args);
  const issued = await issueWitness({ reply: text, directory, files, ...contract, ...(words === undefined ? {} : { words }), ...(priorReply === undefined ? {} : { priorReply }), time: `${new Date().toISOString().slice(0, 19)}Z`, version: VERSION, lang, ...(previous === undefined ? {} : { previous }) });
  const signal = receiptSignal(issued.witness, null, lang);
  if (args.flags.has("--json")) stdout.write(`${JSON.stringify({ ...issued.witness, receipt: renderWitness(issued.witness, lang), signal, findings: issued.drift.findings, scope: issued.drift.scope, correction: issued.drift.followUp, ...(snapshotFile === undefined ? {} : { contractBlockers: blockers }) }, null, 2)}\n`);
  else {
    stderr.write(`${renderSignal(signal, Boolean(stderr.isTTY) && env["NO_COLOR"] === undefined)}\n`);
    if (found) note(`No --dir: ${MEMORY_FILE} was found in ${found} and read. Named project files still need --dir.`);
    else if (!chosen) note(`No --dir and no ${MEMORY_FILE} in this directory or above it (search ends at the repository top): project memory was not read.`);
    scopeNote(issued.drift);
    driftNotes(issued.drift);
    if (issued.drift.followUp) note(`\n${issued.drift.followUp}\n`);
    for (const blocker of blockers) note(lang === "de" ? `Arbeitsvertrag hält an: ${blockerText(blocker, "de")}` : `Work contract holds: ${blocker}`);
    stdout.write(`${renderWitness(issued.witness, lang)}\n`);
    note("\nNothing was sent or written. Put these lines unchanged below the reply. A receipt with findings is still a receipt: it states them.");
  }
  if (issued.drift.findings.length || issued.witness.contract?.status === "hold") process.exitCode = 2;
}

/** Stop hook: the AI tool pipes its Stop event in and starts this command itself. Reads only; exit 2 hands the findings back to the AI once per turn. */
async function hook(args: Args) {
  limit(args.positional, 0);
  const lang = language(args);
  if (args.flags.has("--config")) {
    stdout.write(`${hookConfig(VERSION, lang)}\n`);
    note(`\nNothing was written. Merge this "hooks" entry into your own settings file (Claude Code: ~/.claude/settings.json, outside the project) and start a new session.\n${HOOK_BOUNDARY}`);
    return;
  }
  if (stdin.isTTY) throw new Error("tronm hook reads the Stop event an AI tool pipes in. For the settings entry run: tronm hook --config");
  const event = parseStopEvent(await input());
  if (event.reply.trim() === "") { note("TRONM hook: the Stop event carries no reply text; nothing was checked."); return; }
  const reply = event.reply.length > HOOK_LIMITS.reply ? null : event.reply;
  if (reply === null) { note(`TRONM hook: the reply exceeds ${HOOK_LIMITS.reply} characters; it was not checked.`); return; }
  const chosen = args.values.has("--dir") ? await projectDirectory(args) : null;
  const directory = chosen ?? await findMemoryDirectory(process.cwd());
  const transcript = event.transcriptPath === null ? null : await readTranscriptTail(event.transcriptPath);
  const found = transcript === null ? null : lastHumanWords(transcript);
  const words = found !== null && found.length <= HOOK_LIMITS.words ? found : undefined;
  const issued = await issueWitness({ reply, directory, files: [], ...(words === undefined ? {} : { words }), time: `${new Date().toISOString().slice(0, 19)}Z`, version: VERSION, lang });
  stderr.write(`${renderSignal(receiptSignal(issued.witness, null, lang), false)}\n`);
  if (words === undefined) note(found === null ? "The person's words were not found in the transcript: the reply was not compared with their limiting statement." : `The person's last message exceeds ${HOOK_LIMITS.words} characters: the name match did not run.`);
  else scopeNote(issued.drift);
  driftNotes(issued.drift);
  if (issued.drift.followUp) note(`\n${issued.drift.followUp}\n`);
  stdout.write(`${renderWitness(issued.witness, lang)}\n`);
  if (!issued.drift.findings.length) return;
  if (event.continuing) { note("Second round in this turn: the findings are reported, not handed back again."); return; }
  note("TRONM stop hook: revise the reply for the findings above, or say plainly why a finding does not apply. This check hands back once per turn.");
  process.exitCode = 2;
}

/** Direct mode. Needs --ask: the words, the order and the answer travel to the person's own model and nowhere else. */
async function run(args: Args) {
  limit(args.positional, 1);
  const revise = args.flags.has("--revise");
  if (args.values.has("--reply")) throw new Error("run takes no --reply. For copy and paste use: tronm intent --reply <file>");
  if (!args.flags.has("--ask")) throw new Error(`Direct mode sends your words, the order and the answer to your own model (up to ${revise ? 5 : 3} requests). Add --ask to allow that. Without a model use: tronm intent`);
  const provider = providerFromEnv(env);
  const lang = language(args);
  const memory = await readMemory(await projectDirectory(args));
  const request = intentRequest(await input(args.positional[0]));
  let requests = 0;
  let fastRequests = 0;
  const usage: Usage[] = [];
  const askOwn: Ask = (system, user, json, fast = false) => {
    requests++;
    const second = fast && provider.fastModel !== undefined;
    if (second) fastRequests++;
    note(second ? `Request ${requests} to the fast model (TRONM_FAST_MODEL) at TRONM_API_URL …` : `Request ${requests} to the model set in TRONM_API_URL …`);
    return askModel(provider, system, user, fetch, { json, fast, onUsage: reported => { usage.push(reported); } });
  };
  const settled = await settle(args, request.words, await askOwn(request.system, request.user, true, true), true);
  const result = await conduct(settled.brief, askOwn, { memory, date: today(), lang, revise, words: request.words });
  if (args.flags.has("--json")) { stdout.write(`${JSON.stringify({ words: request.words, order: settled.brief, ...result, memoryUsed: memory !== null, requests, fastRequests, usage }, null, 2)}\n`); if (result.delivery.status === "hold") process.exitCode = 2; return; }
  note(memory ? `\n${MEMORY_FILE} was given to the working AI as the working agreement.` : `\nNo ${MEMORY_FILE} here: the working AI got the order only.`);
  if (result.firstAnswer !== null) note("The first answer was sent back once with the review's points. What follows refers to the second answer.");
  if (result.review) {
    reviewNotes(result.review);
    if (result.review.followUp) note(`\nStill open after the review. You can send this to the working AI:\n${result.review.followUp}`);
  } else note(`\nNo review: ${result.reviewNote}`);
  // The review already lists absolute wording; the word check adds only its other findings.
  const listed = result.review?.unclassifiedEffects ?? [];
  if (result.drift) driftNotes(result.review ? { ...result.drift, findings: result.drift.findings.filter(f => f.kind !== "absolute" && !(f.kind === "effect" && listed.includes(f.quote))) } : result.drift);
  note(`${requests} request(s) were sent to your model.${provider.fastModel ? ` ${fastRequests} of them (reading and review) went to the fast model, the work to the main model.` : ""} Nothing was checked against the real world; read the answer before you rely on it.`);
  const reported = usageLine(usage, requests);
  note(reported ? `${reported}\n` : "");
  if (result.delivery.status === "hold") {
    note(`TRONM held the draft: ${result.delivery.blockers.join(" ")} Use --json to inspect the preserved draft and findings.`);
    process.exitCode = 2;
    return;
  }
  note("What follows is an unverified draft, not completion approval.");
  stdout.write(`${result.answer}\n`);
}

/** Project mode: status of the chosen directory and, when a reply is given, the word check. Reads only. */
async function guard(args: Args) {
  limit(args.positional, 1);
  const directory = await projectDirectory(args);
  const { memory, status } = await inspect(directory);
  if (!memory) throw new Error(`No ${MEMORY_FILE} in this directory yet. Start project mode with: tronm init project "what the project is" --write`);
  const file = args.positional[0];
  const reply = file !== undefined || stdin.isTTY !== true ? (await input(file)).trim() : "";
  const drifted = reply ? checkDrift(memory, reply, language(args), await wordsArg(args)) : null;
  if (args.flags.has("--json")) stdout.write(`${JSON.stringify({ status, drift: drifted }, null, 2)}\n`);
  else {
    const m = status.memory;
    if (m) note(`${MEMORY_FILE}: ${m.settled} settled, ${m.rejected} rejected, ${m.open} open${m.project ? "" : ", no project statement"}${m.next ? "" : ", no next step"}.`);
    for (const f of status.files) note(`${f.name}: ${f.state === "current" ? "carries the current TRONM section" : f.state === "outdated" ? "carries an older TRONM section (tronm init project --write updates it)" : f.state === "no-section" ? "has no TRONM section" : "could not be read safely"}.`);
    if (!status.files.some(f => f.state === "current")) note("No rule file here carries the current TRONM section. If your AI tool keeps its standing rules elsewhere, TRONM cannot see that.");
    if (drifted) { scopeNote(drifted); driftNotes(drifted); if (drifted.followUp) stdout.write(`${drifted.followUp}\n`); }
    else note("No reply given: nothing was checked. Pass a reply file or pipe one in.");
  }
  if (drifted?.findings.length) process.exitCode = 2;
}

async function init(args: Args) {
  const [mode, ...words] = args.positional;
  if (mode === "direct") {
    limit(words, 0);
    try { providerFromEnv(env); note("Your own model is set up (TRONM_API_URL, TRONM_MODEL). Direct mode: tronm run <words file> --ask"); }
    catch (error) { note(`Direct mode is not set up: ${error instanceof Error ? error.message : "configuration missing."}`); process.exitCode = 1; }
    note("Nothing was sent or written.");
    return;
  }
  if (mode !== "project") throw new Error("Usage: tronm init <direct|project>");
  const directory = await projectDirectory(args);
  const lang = language(args);
  const name = args.values.get("--file") ?? "AGENTS.md";
  const current = await readMemory(directory);
  if (current && words.length) throw new Error(`${MEMORY_FILE} already exists. Change the project statement with: tronm memory add project "…" --write`);
  const fresh = current ? null : words.length ? addEntry(emptyMemory(), "project", words.join(" "), today()) : emptyMemory();
  const plan = await planRuleFile(directory, name, lang);
  if (!args.flags.has("--write")) {
    stdout.write(`${ruleBlock(lang)}\n`);
    note(`\nPreview only; nothing was written. With --write:\n  ${MEMORY_FILE}: ${fresh ? "would be created" : "exists, stays as it is"}\n  ${name}: ${plan.change === "created" ? "would be created with the section above" : plan.change === "added" ? "the section above would be added at the end; the rest stays, a backup is made" : plan.change === "updated" ? "TRONM's section would be replaced; the rest stays, a backup is made" : "already carries this section"}`);
    return;
  }
  if (fresh) note(`Written: ${await writeMemory(directory, fresh)}`);
  const written = await writeRuleFile(directory, name, lang);
  note(written.change === "current" ? `${name} already carries this section; not changed.` : `${name}: section ${written.change}.${written.backup ? ` Previous content: ${written.backup}` : ""}`);
  note(`This section is guidance. TRONM cannot make an AI tool follow it; check replies with: tronm guard <reply file>`);
}

/** An order from the person's five statements. No model is involved; missing essentials stop it. */
async function order(args: Args) {
  limit(args.positional, 1);
  const lang = language(args);
  const value = (flag: string) => args.values.get(flag) ?? "";
  const online = args.flags.has("--online");
  const result = composeBrief({ idea: await input(args.positional[0]), goal: value("--goal"), firstResult: value("--first"), exclusions: value("--not"), acceptance: value("--accept") }, { online, lang });
  if (!result.readyForReview) {
    for (const question of result.questions) note(`Still missing: ${question}`);
    throw new Error("The order is not complete. Add --goal, --first and --accept in your own words; nothing was produced.");
  }
  stdout.write(`${result.prompt}\n`);
  note("\nNothing was sent. TRONM arranged your statements and inferred nothing. Read the order before you give it to an AI.");
  if (online) {
    note("Independent tools to consider before going online. TRONM did not install or run any of them:");
    for (const tool of result.specialists) note(`  ${tool.name} — ${tool.when}: ${tool.purpose} ${tool.boundary} ${tool.url}`);
  }
}

/** Build order for software work: the model drafts, TRONM checks the shape and the numbers and writes the order. */
async function architect(args: Args) {
  limit(args.positional, 1);
  const lang = language(args);
  const existing = args.values.get("--existing");
  const request = architectRequest({ facts: await input(args.positional[0]), existing: existing === undefined ? "" : await readFileArg(existing), limits: args.values.get("--limits") ?? "", online: args.flags.has("--online") });
  if (!args.values.has("--reply") && !args.flags.has("--ask")) {
    stdout.write(`${request.text}\n`);
    note("\nNothing was sent. Paste the text above into any AI, save its reply to a file and run the same command with --reply <reply file>.\nOr let TRONM ask your own model: add --ask");
    return;
  }
  const draft = parseDraft(await modelReply(args, request.system, request.user));
  const result = assembleBuildOrder(request.input, draft, lang);
  if (args.flags.has("--json")) stdout.write(`${JSON.stringify({ ...result, draft }, null, 2)}\n`);
  if (result.mode === "clarify") {
    if (!args.flags.has("--json")) {
      note("\nThe draft asks before it plans. No build order was produced:");
      result.questions.forEach((q, i) => note(`  ${i + 1}. ${q.question}\n     Why: ${q.reason}`));
      note("Add your answers to your description and run again. If you do not want to decide, write that the AI should propose it.");
    }
    process.exitCode = 2;
    return;
  }
  if (args.flags.has("--json")) return;
  if (result.numbers.length) note(`Note: the draft contains number(s) that are not in your statements: ${result.numbers.join(", ")}. Read where they come from.`);
  note(`\nDraft: ${draft.modules.length} part(s), ${draft.steps.length} step(s), ${draft.tests.length} acceptance case(s), ${draft.risks.length} risk(s). Nothing in it was run or verified; it is a proposal for your coding AI.\n`);
  stdout.write(`${result.text}\n`);
}

const CHECK_STATES: readonly CheckState[] = ["", "checked", "open", "na"];
async function readChecks(file: string): Promise<Record<string, CheckAnswer>> {
  let value: unknown;
  try { value = JSON.parse(await readFileArg(file)); } catch (error) { throw new Error(error instanceof Error && error.message.startsWith("Input") ? error.message : "--checks is not a readable JSON file. Create one with: tronm handover --template"); }
  if (value === null || typeof value !== "object" || Array.isArray(value)) throw new Error("--checks must be the object printed by: tronm handover --template");
  const known = new Set(CLOSING_CHECKS.map(item => item.id));
  const out: Record<string, CheckAnswer> = {};
  for (const [id, entry] of Object.entries(value as Record<string, unknown>)) {
    if (!known.has(id)) throw new Error(`--checks contains an unknown point: ${id.slice(0, 40)}`);
    const record = entry !== null && typeof entry === "object" ? entry as Record<string, unknown> : {};
    const state = record["state"] ?? "";
    const text = record["note"] ?? "";
    if (typeof state !== "string" || !(CHECK_STATES as readonly string[]).includes(state)) throw new Error(`--checks: state of ${id} must be "checked", "open", "na" or empty.`);
    if (typeof text !== "string") throw new Error(`--checks: note of ${id} must be text.`);
    out[id] = { state: state as CheckState, note: text };
  }
  return out;
}
/** Closing of a working session. It arranges the person's statements; it inspects nothing. */
async function handover(args: Args) {
  limit(args.positional, 0);
  const lang = language(args);
  if (args.flags.has("--template")) {
    stdout.write(`${JSON.stringify(Object.fromEntries(CLOSING_CHECKS.map(item => [item.id, { point: checkText(item, lang), state: "", note: "" }])), null, 2)}\n`);
    note("\nFill in per point: state \"checked\" (note = the evidence), \"open\", or \"na\" (note = the reason). A tick without a note does not count as checked.\nThen: tronm handover … --online --checks <this file>");
    return;
  }
  const value = (flag: string) => args.values.get(flag) ?? "";
  const online = args.flags.has("--online");
  const checksFile = args.values.get("--checks");
  const write = args.flags.has("--write"), auto = args.flags.has("--auto");
  if (auto && !write) throw new Error("--auto belongs to --write: it saves the closing without the confirmation question.");
  if (args.values.has("--dir") && !write) throw new Error(`--dir belongs to --write: it names the directory for ${HANDOVER_FILE}.`);
  // Without a terminal nobody can answer the question; saving unasked needs the explicit --auto.
  if (write && !auto && stdin.isTTY !== true) throw new Error(`Nothing was written: there is no terminal to confirm in. Run it without --write to read the text, or add --auto to save ${HANDOVER_FILE} without the question.`);
  const directory = write ? await projectDirectory(args) : null;
  if (checksFile !== undefined && !online) throw new Error("--checks belongs to --online: the security points are added only when you say the work is online.");
  const result = composeHandover({ project: value("--project"), done: value("--done"), open: value("--open"), decisions: value("--decisions"), untouchable: value("--keep"), nextStep: value("--next"), online, checks: checksFile === undefined ? {} : await readChecks(checksFile) }, { date: today(), lang });
  if (!result.ready) {
    for (const question of result.questions) note(`Still missing: ${question}`);
    throw new Error("The closing is not complete. Add --done or --open, and --next; nothing was produced.");
  }
  const content = directory === null ? null : await serializeHandover(result.prompt, today(), lang);
  stdout.write(`${result.prompt}\n`);
  if (directory !== null && content !== null) {
    const confirmed = auto || /^(y|yes|j|ja)$/i.test((await ask(`\nSave this text as ${HANDOVER_FILE} in ${directory}? An earlier closing there is replaced. [y/N] `)).trim());
    if (confirmed) note(`\nWritten: ${await writeHandover(directory, content)}${auto ? " (automatic: saved without the confirmation question)" : ""}\nNothing was sent. These are your own statements; TRONM examined nothing. Next session: tronm resume --dir ${directory}`);
    else note("\nNot saved. Nothing was sent or written.");
  } else note(`\nNothing was sent or written. These are your own statements; TRONM examined nothing. Add --write to save the text as ${HANDOVER_FILE} for: tronm resume`);
  if (online) {
    const label = lang === "en" ? OUTCOME_LABEL_EN : OUTCOME_LABEL;
    note(`Security points: ${(Object.keys(result.counts) as Array<keyof typeof result.counts>).map(key => `${label[key]} ${result.counts[key]}`).join(" · ")}.`);
    if (result.pending) note(`${result.pending} point(s) do not count as checked. Without --checks every point is "not answered"; create the file with: tronm handover --template`);
  }
  note(`SHA-256 of the text: ${await fingerprint(result.prompt)}\nIt shows whether the text was changed later; it proves nothing about the project.`);
  note(`Standing instruction you can give your AI tool once:\n${lang === "en" ? STANDING_RULE_EN : STANDING_RULE}`);
}

/** Start of the next session from the saved closing. Reads one fixed file; examines nothing else, sends nothing, writes nothing. */
async function resume(args: Args) {
  limit(args.positional, 0);
  const directory = await projectDirectory(args);
  const saved = await readHandover(directory);
  if (!saved) throw new Error(`No ${HANDOVER_FILE} in this directory yet. Save a closing with: tronm handover --done "…" --next "…" --write`);
  const auto = args.flags.has("--auto");
  if (!saved.intact) {
    process.exitCode = 2;
    note(`${HANDOVER_FILE} no longer matches the SHA-256 recorded when it was written (${saved.recorded.slice(0, 12)}…): the text was changed afterwards.`);
    if (auto) { note("Automatic start is refused for a changed text; nothing was printed. Read the file yourself, or save a new closing with: tronm handover … --write"); return; }
    stdout.write(`${saved.lang === "de" ? "HINWEIS: Dieser Text wurde nach dem Speichern verändert. Behandle jede Angabe darin als ungeprüft und frage mich, bevor du danach handelst." : "NOTE: this text was changed after it was saved. Treat every statement in it as unchecked and ask me before you act on it."}\n\n${saved.text}\n`);
    note("Printed with a warning line for the AI. If the change is yours, save a new closing with: tronm handover … --write");
    return;
  }
  stdout.write(`${auto ? automaticStart(saved) : saved.text}\n`);
  note(`\nNothing was sent or written. Saved closing of ${saved.date}; the text matches the SHA-256 recorded when it was written.\nThat comparison notices a later change of the text, not a change of text and recorded value together. These are your own statements; TRONM examined nothing, and things may have changed since.`);
  if (auto) note("Automatic start: the text tells the AI to begin the next step without waiting for your confirmation. What you listed as not to change, the open points and the limit to the next step are unchanged. It is an instruction; TRONM cannot make a model follow it.");
  if (await lstat(join(directory, MEMORY_FILE)).catch(() => null)) note(`This directory also has ${MEMORY_FILE}. For the standing agreement of a long session: tronm anchor --dir ${directory}`);
}

/** Context proposal for one task: the files the person's own words name. Reads them for size and hash only; lists no directory. */
async function context(args: Args) {
  limit(args.positional, 1);
  if (!args.values.has("--dir")) throw new Error("Use context [words file] --dir <d>. The project directory is never guessed.");
  const auto = args.flags.has("--auto"), json = args.flags.has("--json");
  if (auto && json) throw new Error("--json prints the proposal only; --auto accepts it. Use one of them.");
  const proposal = await suggestContext(await projectDirectory(args), await input(args.positional[0]));
  if (json) {
    stdout.write(`${JSON.stringify({ ...proposal, skipped: proposal.skipped.map(item => ({ ...item, meaning: SKIP_TEXT[item.reason] })) }, null, 2)}\n`);
    note("\nProposal only; nothing was accepted, sent or written.");
    if (!proposal.files.length) process.exitCode = 2;
    return;
  }
  for (const file of proposal.files) note(`  ${file.path} · ${file.bytes} bytes · sha256 ${file.sha256.slice(0, 12)}`);
  for (const item of proposal.skipped) note(`  not proposed: ${item.name} (${SKIP_TEXT[item.reason]})`);
  if (!proposal.files.length) {
    process.exitCode = 2;
    note("Your words name no readable project file by its path from the project top. Nothing was printed, sent or written.\nTRONM lists no directory: write the path as it is in the project, for example src/form.ts.");
    return;
  }
  note(`${proposal.files.length} file(s), ${proposal.totalBytes} bytes in total (limits: ${CONTEXT_LIMITS.files} files, ${CONTEXT_LIMITS.total} bytes).`);
  // Without a terminal nobody can answer the question; accepting unasked needs the explicit --auto.
  if (!auto && stdin.isTTY !== true) throw new Error("The list was not accepted: there is no terminal to confirm in. Add --auto to accept it without the question, or --json to read the proposal.");
  const accepted = auto || /^(y|yes|j|ja)$/i.test((await ask(`\nGive these ${proposal.files.length} file(s) to your AI as the context of this task? [y/N] `)).trim());
  if (!accepted) { note("\nNot accepted. Nothing was printed, sent or written."); return; }
  stdout.write(`${contextOrder(proposal, language(args))}\n`);
  note(`\nNothing was sent or written${auto ? " (automatic: accepted without the confirmation question)" : ""}. ${CONTEXT_BOUNDARY}\nFor a task or work contract, the same names as contextFiles: ${JSON.stringify(proposal.contextFiles)}`);
}

/** Outline of one named file: what it declares, without bodies. Reads that file only; lists no directory. */
async function skeleton(args: Args) {
  limit(args.positional, 1);
  const path = args.positional[0];
  if (!path || !args.values.has("--dir")) throw new Error("Use skeleton <path> --dir <d>. The path is relative to the project directory, which is never guessed.");
  const found = await readSkeleton(await projectDirectory(args), path);
  if (args.flags.has("--json")) stdout.write(`${JSON.stringify(found, null, 2)}\n`);
  else if (found.entries.length) stdout.write(`${skeletonText(found)}\n`);
  note(`\n${found.file.path} · ${found.file.bytes} bytes · ${found.lines} lines · sha256 ${found.file.sha256.slice(0, 12)} · outline ${found.entries.length} declaration(s), ${found.outlineBytes} bytes`);
  for (const text of found.notes) note(`Partial: ${text}`);
  note(`Nothing was sent or written. ${SKELETON_BOUNDARY}`);
  if (!found.complete) process.exitCode = 2;
}

async function symbolSearch(args: Args) {
  limit(args.positional, 1);
  const name = args.positional[0];
  if (!name || !args.values.has("--dir")) throw new Error("Use symbol <name> --dir <d>. The project directory is never guessed.");
  const found = await findSymbols(await projectDirectory(args), name);
  if (args.flags.has("--json")) stdout.write(`${JSON.stringify(found, null, 2)}\n`);
  else stdout.write(found.matches.map(m => `${m.path}:${m.line}  ${m.kind} ${m.name}  sha256 ${m.sha256.slice(0, 12)}`).join("\n") + "\n");
  note(`${found.scannedFiles} files · ${found.scannedBytes} bytes · ${found.matches.length} matches`);
  for (const text of found.notes) note(`Partial: ${text}`);
  note(SYMBOL_BOUNDARY);
  if (!found.complete) process.exitCode = 2;
}

async function main() {
  const args = parseArgs(process.argv.slice(2));
  let command = args.positional.shift();
  if (args.flags.has("--version")) { console.log(VERSION); return; }
  if (!command && !args.flags.has("--help") && stdin.isTTY) {
    const menu = ["intent", "architect", "check", "tune", "heal", "ship", "memory", "ui", "demo"];
    note(`TRONM ${VERSION}\n${menu.map((name, i) => `${i + 1} ${name}`).join(" · ")}`);
    command = menu[Number((await ask(`Choose 1–${menu.length}: `)).trim()) - 1];
    if (!command) throw new Error(`Choose 1 to ${menu.length}.`);
    if (command === "check") throw new Error("Run: tronm check <order file> <answer file>");
  }
  if (!command || args.flags.has("--help")) { console.log(HELP); return; }
  if (command === "intent") await intent(args);
  else if (command === "run") await run(args);
  else if (command === "guard") await guard(args);
  else if (command === "init") await init(args);
  else if (command === "check") await check(args);
  else if (command === "guide") {
    limit(args.positional, 1); const file = args.positional[0], replyFile = args.values.get("--reply");
    if (args.flags.has("--ask") || args.flags.has("--write")) throw new Error("guide makes no model call and writes no file.");
    if (!replyFile) { stdout.write(`${JSON.stringify(guideRequest(await input(file)), null, 2)}\n`); return; }
    if (!file || !args.values.has("--dir")) throw new Error("Use guide <plan.json> --dir <d> --reply <submissions.json>.");
    const directory = await projectDirectory(args), gate = new Guides();
    const bound = await gate.prepare(directory, JSON.parse(await input(file)));
    const submissions: unknown = JSON.parse(await input(replyFile));
    if (!Array.isArray(submissions) || !submissions.length || submissions.length > 8) throw new Error("Use 1 to 8 step submissions.");
    const reports = [];
    for (const sub of submissions) {
      if (!sub || typeof sub !== "object" || Array.isArray(sub) || Object.keys(sub).some(k => !["stepId", "reply"].includes(k)) || typeof sub.stepId !== "string" || typeof sub.reply !== "string") throw new Error("Invalid step submission.");
      const report = await gate.assess(directory, bound.guideId, sub.stepId, sub.reply, await readMemory(directory), language(args));
      reports.push(report); if (report.status === "hold") break;
    }
    const last = reports.at(-1);
    stdout.write(`${JSON.stringify({ reports, timing: "One-shot inspection; not bound before edits." }, null, 2)}\n`);
    if (last?.status !== "declared-file-steps-passed") process.exitCode = 2;
  }
  else if (command === "answer") {
    limit(args.positional, 1); const file = args.positional[0], replyFile = args.values.get("--reply");
    if (!file || !replyFile) throw new Error("Use answer <plan.json> --reply <submission.json>.");
    const directory = args.values.has("--dir") ? await projectDirectory(args) : null;
    const gate = new AnswerGates(); const plan = await gate.prepare(directory, JSON.parse(await input(file)));
    const result = await gate.assess(directory, plan.answerId, JSON.parse(await input(replyFile)), language(args));
    stdout.write(`${JSON.stringify({ ...result, timing: "One-shot inspection; not bound before drafting." }, null, 2)}\n`);
    if (result.status === "hold") process.exitCode = 2;
  }
  else if (command === "witness") await witness(args);
  else if (command === "hook") await hook(args);
  else if (command === "checkpoint") {
    limit(args.positional, 1);
    const file = args.positional[0], replyFile = args.values.get("--reply");
    if (!file || !replyFile || !args.values.has("--dir")) throw new Error("Use checkpoint <task.json> --dir <d> --reply <file>.");
    const directory = await projectDirectory(args);
    const gate = new Checkpoints();
    const prepared = await gate.prepare(directory, JSON.parse(await readFileArg(file)));
    const report = await gate.assess(directory, prepared.taskId, await readFileArg(replyFile), args.flags.has("--yes"), await readMemory(directory), language(args));
    stdout.write(`${JSON.stringify(report, null, 2)}\n`);
    if (report.status === "hold") process.exitCode = 2;
  }
  else if (command === "contract") {
    limit(args.positional, 1);
    const file = args.positional[0], replyFile = args.values.get("--reply"), bind = args.flags.has("--bind");
    if (!file || !args.values.has("--dir") || bind === (replyFile !== undefined)) throw new Error("Use contract <contract.json> --dir <d> --bind, then contract <snapshot.json> --dir <d> --reply <file>.");
    const directory = await projectDirectory(args), parsed: unknown = JSON.parse(await readFileArg(file));
    const previousFile = args.values.get("--previous"), reason = args.values.get("--reason");
    if ((previousFile === undefined) !== (reason === undefined) || (previousFile !== undefined && !bind)) throw new Error("--previous and --reason belong together and to --bind.");
    if (bind) {
      const replaces = previousFile === undefined ? undefined : { snapshot: JSON.parse(await readFileArg(previousFile)) as unknown, reason };
      const snapshot = await bindContract(directory, parsed, Date.now, replaces);
      stdout.write(`${JSON.stringify(snapshot, null, 2)}\n`);
      note("Bound. Keep this snapshot outside the project and pass it back after the work. Nothing was written.");
      if (snapshot.previous) note(`Replaces snapshot ${snapshot.previous.snapshotCode.slice(0, 12)} (bound ${snapshot.previous.boundAt}). Newly changeable: ${snapshot.previous.released.join(", ") || "none"} · no longer protected: ${snapshot.previous.unprotected.join(", ") || "none"}. The reason is the caller's text and was not checked; keep the earlier snapshot yourself, TRONM does not.`);
    } else {
      const answerFile = args.values.get("--answer");
      const answer: unknown = answerFile ? JSON.parse(await readFileArg(answerFile)) : undefined;
      const report = await assessContract(directory, parsed, await readFileArg(replyFile as string), args.flags.has("--yes"), await readMemory(directory), language(args), answer);
      stdout.write(`${JSON.stringify(report, null, 2)}\n`);
      if (report.status === "hold") process.exitCode = 2;
    }
  }
  else if (command === "data") await data(args);
  else if (command === "context") await context(args);
  else if (command === "symbol") await symbolSearch(args);
  else if (command === "skeleton") await skeleton(args);
  else if (command === "order") await order(args);
  else if (command === "architect") await architect(args);
  else if (command === "handover") await handover(args);
  else if (command === "resume") await resume(args);
  else if (command === "memory") await memory(args);
  else if (command === "anchor") await anchor(args);
  else if (command === "drift") await drift(args);
  else if (command === "research") {
    limit(args.positional, 2);
    const depth = args.positional[0];
    if (!depth || !(DEPTHS as readonly string[]).includes(depth)) throw new Error(`Usage: tronm research <${DEPTHS.join("|")}> [file]`);
    stdout.write(`${researchBrief(depth as Depth, await input(args.positional[1]))}\n`);
  } else if (command === "law") {
    limit(args.positional, 1);
    stdout.write(`${lawBrief({ project: await input(args.positional[0]), operator: args.values.get("--operator") ?? "", markets: args.values.get("--markets") ?? "", users: args.values.get("--users") ?? "" })}\n`);
    note("\nThis is an order for an AI, not legal advice. TRONM contains no legal rules.");
  } else if (command === "mcp") {
    limit(args.positional, 0);
    const directory = args.values.has("--dir") ? await projectDirectory(args) : null;
    if (args.flags.has("--config")) {
      stdout.write(`${clientConfig(process.execPath, await realpath(fileURLToPath(import.meta.url)), directory)}\n`);
      note(`\nNothing was written. Add the "tronm" entry to "mcpServers" in the client's configuration file and restart the client.\nClaude Desktop: Settings > Developer > Edit Config (claude_desktop_config.json).${directory ? "" : `\nWithout --dir the AI gets the answering rules only, not your ${MEMORY_FILE}.`}`);
      return;
    }
    if (stdin.isTTY) note("TRONM connection is waiting for an AI client on stdin. Press Ctrl+C to stop. For the client entry run: tronm mcp --config");
    await serve({ version: VERSION, directory, date: today }, stdin, stdout);
  } else if (command === "ui") {
    limit(args.positional, 0);
    const port = Number(args.values.get("--port") ?? "0");
    if (!Number.isInteger(port) || port < 0 || port > 65_535) throw new Error("--port must be 0 to 65535.");
    const { url } = await startUi(port, { env, directory: await projectDirectory(args), write: args.flags.has("--write") });
    note(`TRONM page: ${url}\nReachable from this computer only. Press Ctrl+C to stop.`);
  } else if (command === "tune") { limit(args.positional, 1); console.log(JSON.stringify(tune(await input(args.positional[0])), null, 2)); }
  else if (command === "heal") { limit(args.positional, 1); const result = heal(await input(args.positional[0])); console.log(result.json); console.error(JSON.stringify({ repairs: result.repairs, note: result.note })); }
  else if (command === "ship") { limit(args.positional, 1); console.log(JSON.stringify(await ship(args.positional[0] ?? process.cwd()), null, 2)); }
  else if (command === "demo") {
    limit(args.positional, 0);
    const words = "ich wil ein spil mit einem drachen der feuer macht";
    // A fixed, fictional model reply: the second "said" point has no literal quote and is moved to "possible".
    const reading = parseReading('{"language":"de","goal":"Die Person möchte ein Spiel mit einem Drachen, der Feuer macht.","said":[{"point":"Ein Spiel mit einem Drachen.","quote":"ein spil mit einem drachen"},{"point":"Das Spiel soll 3 Level haben.","quote":"drei Level"}],"possible":[],"open":["Was man im Spiel tun soll."],"expertise":["Spielgestaltung"],"question":{"text":"","why":"","options":[]}}');
    const understanding = buildUnderstanding(words, reading);
    console.log(JSON.stringify({
      intent: { words, said: understanding.said.length, movedToPossible: understanding.downgraded, inventedNumbers: understanding.inventedNumbers },
      tune: tune("Write a CSV import function. Preserve CHF amounts and reject invalid rows."),
      heal: heal('```json\n{"fictional":true,"items":[1,2,],}\n```'),
      stage: "Run ship in a chosen project directory to discover specialists. Nothing is installed or executed.",
    }, null, 2));
  } else throw new Error("Unknown command. Use --help.");
}
main().catch(error => { console.error(`TRONM: ${error instanceof Error ? error.message : "Operation failed."}`); process.exitCode = 1; });

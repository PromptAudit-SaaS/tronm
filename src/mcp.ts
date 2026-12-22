/** Local connection for AI clients that speak the Model Context Protocol over stdin/stdout (for example Claude Desktop).
 * The connected AI does the reading and the drafting itself; every check on its proposal runs here, locally.
 * This file makes no network call, calls no model and writes no file. */
import { Guides, guideRequest, GUIDE_BOUNDARY } from "./guide";
import { AnswerGates, ANSWER_BOUNDARY } from "./answer-gate";
import { Checkpoints, CHECKPOINT_BOUNDARY } from "./checkpoint";
import { Contracts, CONTRACT_BOUNDARY } from "./contract";
import { createInterface } from "node:readline";
import { INTENT_LIMITS, assembleIntentBrief, buildUnderstanding, intentRequest, parseReading, readingWarnings, renderReading, validateReading, type IntentReply } from "./intent";
import { ARCHITECT_LIMITS, architectRequest, assembleBuildOrder, parseDraft, validateDraft, type ArchitectInput } from "./architect";
import { DRIFT_TEXT, LANGS, STEER_LIMITS, anchorText, answerRules, checkDrift, type Lang } from "./steer";
import { MEMORY_FILE, readMemory } from "./memory";
import { createHash, randomBytes } from "node:crypto";
import { WITNESS_BOUNDARY, WITNESS_LIMITS, issueWitness, renderWitness } from "./witness";
import { HANDOVER_FILE, HANDOVER_LIMITS, readHandover } from "./resume";
import { CONTEXT_BOUNDARY, CONTEXT_LIMITS, SKIP_TEXT, suggestContext } from "./context";
import { findSymbols, SYMBOL_BOUNDARY, SYMBOL_LIMITS } from "./symbol";
import { SKELETON_BOUNDARY, SKELETON_LIMITS, readSkeleton } from "./skeleton";

export interface McpContext { version: string; directory: string | null; date: () => string }
export const MCP_MAX_LINE = 400_000;

const isRecord = (v: unknown): v is Record<string, unknown> => v !== null && typeof v === "object" && !Array.isArray(v);
const BOUNDARY = "TRONM checks wording and shape locally; it does not verify facts, cannot make you follow a result and calls no model and no network.";
const langSchema = { type: "string", enum: [...LANGS], description: "Language of the fixed frame text: en (default) or de. Use the person's language when it is German." };
const briefSchema = { type: "boolean", description: "True to leave out texts you already hold: the task words and the reply you passed in are replaced by their length and SHA-256 prefix under omitted. Every check result, hash, blocker and boundary stays. Default false: the full result." };
const BRIEF_NOTE = "With brief: true the words and reply you passed in are not sent back (see omitted); use it in long work to keep results small.";
const readOnly = (title: string) => ({ title, readOnlyHint: true, destructiveHint: false, idempotentHint: true, openWorldHint: false });

const checkpoints = new WeakMap<McpContext, Checkpoints>();
function checkpointFor(context: McpContext): Checkpoints {
  let gate = checkpoints.get(context);
  if (!gate) { gate = new Checkpoints(); checkpoints.set(context, gate); }
  return gate;
}
const contracts = new WeakMap<McpContext, Contracts>();
function contractsFor(context: McpContext): Contracts {
  let gate = contracts.get(context);
  if (!gate) { gate = new Contracts(); contracts.set(context, gate); }
  return gate;
}
/** One id per running connection and a step count: receipts of one session can be told apart and put in order. RAM only. */
const sessions = new WeakMap<McpContext, { id: string; step: number }>();
function nextStep(context: McpContext): { id: string; step: number } {
  let session = sessions.get(context);
  if (!session) { session = { id: randomBytes(4).toString("hex"), step: 0 }; sessions.set(context, session); }
  session.step++;
  return { id: session.id, step: session.step };
}
const answerGates = new WeakMap<McpContext, AnswerGates>();
function answersFor(context: McpContext) { let gate = answerGates.get(context); if (!gate) { gate = new AnswerGates(); answerGates.set(context, gate); } return gate; }
const guides = new WeakMap<McpContext, Guides>();
function guidesFor(context: McpContext) { let gate = guides.get(context); if (!gate) { gate = new Guides(); guides.set(context, gate); } return gate; }
export const MCP_TOOLS = [
  {
    name: "draft_guide",
    description: `Before multi-step project work, get instructions to draft at most 8 steps from unchanged words. Returns words, instructions and boundary; the connected AI drafts, no model is called. Use understand for unclear intent and prepare_guide to validate and bind the draft. Invalid/empty or over-12,000-character words fail. ${GUIDE_BOUNDARY}`,
    inputSchema: { type: "object", properties: { words: { type: "string", minLength: 1, maxLength: 12000 } }, required: ["words"], additionalProperties: false }, annotations: readOnly("Draft small project steps"),
  },
  {
    name: "prepare_guide",
    description: `Before edits, bind a caller-drafted plan with unchanged words, requirements [{id,quote}] and steps [{id,title,requirementIds,task}]. Each task has the prepare_task shape and repeats words. Returns guideId, literal requirements, context hashes and currentStep. Requires explicit --dir; 8 steps, 24 requirements, 16 per-client RAM guides, 30-minute expiry, 128 KiB/source. Invented quotes, uncovered declared requirements, duplicate ids, unsafe/missing sources fail. Use assess_guide_step in this same connection; use prepare_task for one task. Later context files must already exist. ${BRIEF_NOTE} ${GUIDE_BOUNDARY}`,
    inputSchema: { type: "object", properties: { plan: { type: "object", required: ["words", "requirements", "steps"], additionalProperties: false, properties: { words: { type: "string", maxLength: 12000 }, requirements: { type: "array", minItems: 1, maxItems: 24, items: { type: "object", required: ["id", "quote"], additionalProperties: false, properties: { id: { type: "string" }, quote: { type: "string" } } } }, steps: { type: "array", minItems: 1, maxItems: 8, items: { type: "object", required: ["id", "title", "requirementIds", "task"], additionalProperties: false, properties: { id: { type: "string" }, title: { type: "string" }, requirementIds: { type: "array", items: { type: "string" } }, task: { type: "object", description: "The complete prepare_task task schema." } } } } } } , brief: briefSchema }, required: ["plan"], additionalProperties: false }, annotations: readOnly("Bind ordered project steps"),
  },
  {
    name: "assess_guide_step",
    description: `After prepare_guide, assess only the current step before requesting the next. Returns hold, next-step or declared-file-steps-passed, currentStep, blockers, reports and releaseAsCompleted=false. Re-reads all earlier file conditions; runtime checks remain not-run and hold progression. Skips, replays, simultaneous assessments, expired/cross-client/cross-project references fail. A held step can be retried after correction. Use witness_step for the final receipt, assess_task for one task. No filesystem or host lock. ${BRIEF_NOTE} ${GUIDE_BOUNDARY}`,
    inputSchema: { type: "object", properties: { guideId: { type: "string" }, stepId: { type: "string" }, reply: { type: "string", minLength: 1, maxLength: 48000 }, lang: langSchema, brief: briefSchema }, required: ["guideId", "stepId", "reply"], additionalProperties: false }, annotations: readOnly("Check the current step before advancing"),
  },
  {
    name: "prepare_answer",
    description: `Before drafting an important answer, bind the unchanged task and up to 24 distinct requirements quoted literally from it. Returns answerId and requirements, scoped to this client and directory in RAM for 30 minutes (32 references maximum). Rejects invented quotes and invalid fields. You choose the requirements; omitted requirements can escape. Use understand for unclear intent, assess_answer before delivery, prepare_task for file edits. ${ANSWER_BOUNDARY}`,
    inputSchema: { type: "object", properties: { plan: { type: "object", additionalProperties: false, required: ["words", "requirements"], properties: { words: { type: "string", maxLength: 12000 }, requirements: { type: "array", minItems: 1, maxItems: 24, items: { type: "object", required: ["id", "quote"], additionalProperties: false, properties: { id: { type: "string" }, quote: { type: "string" } } } } } } }, required: ["plan"], additionalProperties: false }, annotations: readOnly("Bind answer requirements"),
  },
  {
    name: "assess_answer",
    description: `After prepare_answer, check final reply coverage quotes and classified claims (fact/proposal/unknown). Facts require a named local source quote and explicit server --dir; no web fetch is made. Returns hold or declared-checks-passed, blockers, nameMatch (the name match of check_reply against a limiting word in the bound task words; a scope finding holds), fresh source hashes, literal coverage and word findings; truthCertified and wholeAnswerCertified remain false. Invalid/expired/cross-client references and unsafe paths fail. Limits: 48,000 reply characters, 24 coverage items and claims, 128 KiB/source. A source match does not prove the claim follows from it. Use witness_step last for a receipt; check_reply for wording alone. ${ANSWER_BOUNDARY}`,
    inputSchema: { type: "object", properties: { answerId: { type: "string" }, submission: { type: "object", required: ["reply", "coverage", "claims"], additionalProperties: false, properties: { reply: { type: "string", maxLength: 48000 }, coverage: { type: "array", maxItems: 24, items: { type: "object", required: ["id", "quote"], additionalProperties: false, properties: { id: { type: "string" }, quote: { type: "string" } } } }, claims: { type: "array", maxItems: 24, items: { type: "object", required: ["quote", "kind"], additionalProperties: false, properties: { quote: { type: "string" }, kind: { type: "string", enum: ["fact", "proposal", "unknown"] }, source: { type: "object", required: ["path", "quote"], additionalProperties: false, properties: { path: { type: "string" }, quote: { type: "string" } } } } } } } }, lang: langSchema }, required: ["answerId", "submission"], additionalProperties: false }, annotations: readOnly("Check declared answer coverage and evidence"),
  },
  {
    name: "prepare_task",
    description: `Before changing a specific project, bind the person's unchanged words, a literal scope quote, named context files (including the existing project map when present), and explicit literal file conditions. Requires the server's explicit --dir. Returns a taskId, file-read hashes and the bound scope; no file contents. Missing, linked, secret-like or oversized context files are refused. Limits: 12 context files, 20 conditions, 128 KiB/file, 32 RAM tasks, 30-minute expiry. Conditions are your declared tests, not proof of the person's intent. Use understand/check_reading for unclear intent first; use assess_task after work. No network, model call, script execution or file changes. ${BRIEF_NOTE} ${CHECKPOINT_BOUNDARY}`,
    inputSchema: { type: "object", properties: {
      task: { type: "object", additionalProperties: false, required: ["words", "scopeQuote", "contextFiles", "conditions", "runtimeChecks"], properties: {
        words: { type: "string", minLength: 1, maxLength: 12000 }, scopeQuote: { type: "string", minLength: 1, maxLength: 2000 },
        contextFiles: { type: "array", minItems: 1, maxItems: 12, items: { type: "string" } },
        conditions: { type: "array", minItems: 1, maxItems: 20, items: { type: "object", required: ["id", "path", "contains", "present"], additionalProperties: false, properties: { id: { type: "string" }, path: { type: "string" }, contains: { type: "string", minLength: 1, maxLength: 2000 }, present: { type: "boolean" } } } },
        runtimeChecks: { type: "array", maxItems: 12, items: { type: "string", minLength: 1, maxLength: 500 } }
      } },
      brief: briefSchema,
    }, required: ["task"], additionalProperties: false }, annotations: readOnly("Bind a specific task and inspect context"),
  },
  {
    name: "assess_task",
    description: `After prepare_task and before reporting delivery, re-read that task's context and condition files. Returns status hold or file-conditions-passed, fresh hashes, changed context, exact condition results, pending runtime checks, wording findings, nameMatch and draftReply (always a draft). The bound original words also feed the name match of check_reply: when they carry a limiting word, a name with an inner capital that the draft uses and that stands neither in those words nor in ${MEMORY_FILE} is a scope finding and holds; nameMatch says checked, no-limit or not-run-words-too-long. A missing file never passes a negative condition. Any claimed whole-task completion is held: releaseAsCompleted is always false. A clean word check never proves truth. Task references are bound to this client and directory and expire in 30 minutes; invalid arguments or references fail. Use check_reply for conversation wording without project evidence. No scripts, browser, network or writes. ${BRIEF_NOTE} ${CHECKPOINT_BOUNDARY}`,
    inputSchema: { type: "object", properties: { taskId: { type: "string" }, reply: { type: "string", minLength: 1, maxLength: 48000 }, claimsComplete: { type: "boolean", description: "True when your draft claims the whole task is complete. Such claims cannot be supported by literal file checks." }, lang: langSchema, brief: briefSchema }, required: ["taskId", "reply", "claimsComplete"], additionalProperties: false }, annotations: readOnly("Assess evidence before reporting delivery"),
  },
  {
    name: "prepare_contract",
    description: `Before the first edit of a specific project task, bind a work contract: the task (same shape as prepare_task), mayChange (1-12 files released for change; a file that does not exist yet is allowed) and mustStay (0-12 files that must not change). Context files not released count as protected. Use it instead of prepare_task whenever the person limited where work may happen; use prepare_task when no file boundary matters. Requires the server's explicit --dir. Returns contractRef, contractId, snapshotCode, the hashes of all named files and unnamedFiles (how many other project files were recorded by name and hash, and whether that reading was complete); no file contents and no file list. Overlapping lists, condition files named nowhere, missing protected files, links, secret-like or oversized files are refused. Limits: 128 KiB/file, 16 RAM contracts, 30-minute expiry. No network, model call, script execution or file changes. ${BRIEF_NOTE} ${CONTRACT_BOUNDARY}`,
    inputSchema: { type: "object", properties: { contract: { type: "object", additionalProperties: false, required: ["task", "mayChange"], properties: {
      task: { type: "object", description: "The prepare_task object: words, scopeQuote, contextFiles, conditions, runtimeChecks." },
      mayChange: { type: "array", minItems: 1, maxItems: 12, items: { type: "string" } },
      mustStay: { type: "array", maxItems: 12, items: { type: "string" } },
      review: { type: "object", description: "Optional pre-bound reading, confirmed: true (caller-reported), and answerPlan with exactly the task words and literal requirements. Unresolved questions or reading warnings are refused." }
    } }, brief: briefSchema }, required: ["contract"], additionalProperties: false }, annotations: readOnly("Bind a work contract before edits"),
  },
  {
    name: "assess_contract",
    description: `After prepare_contract and before reporting delivery, re-read every named file. With a pre-bound review, supply answer (the assess_answer submission: exact same reply, coverage and classified claims with named local sources); missing evidence holds, mismatched reply or unbound sources fail. Confirmation and claim classifications remain caller-reported, not truth certification. Returns status hold or contract-conditions-passed, per-file status (unchanged, changed, created, removed, unreadable), unnamedFiles (observed, complete, total and up to 12 listed paths nobody named that were created, changed or removed since binding), condition results, pending runtime checks, wording findings, blockers, draftReply (always a draft) and lessons: proposed rule lines with the command the person can run to store one in TRONM.md; TRONM itself writes nothing. Any changed, removed or unreadable protected file holds, as does every created, changed or removed file nobody named, and claimed completion with no released file changed; releaseAsCompleted is always false. References are bound to this client and directory and expire in 30 minutes; invalid arguments or references fail. Use witness_step last for a receipt; pass it the same contractRef to have the result printed in the receipt. No scripts, browser, network or writes. ${BRIEF_NOTE} ${CONTRACT_BOUNDARY}`,
    inputSchema: { type: "object", properties: { answer: { type: "object", description: "Answer submission required when review was bound; otherwise refused." }, contractRef: { type: "string" }, reply: { type: "string", minLength: 1, maxLength: 48000 }, claimsComplete: { type: "boolean", description: "True when your draft claims the whole task is complete." }, lang: langSchema, brief: briefSchema }, required: ["contractRef", "reply", "claimsComplete"], additionalProperties: false }, annotations: readOnly("Assess the contract before reporting delivery"),
  },
  {
    name: "understand",
    description: `Step 1 of 2 for a person's request that is short, unordered, emotional, in dialect or full of typos. Call it BEFORE you start working whenever the words could be understood in more than one way; skip it for a plain factual question. It returns reading instructions and the JSON shape to fill in: you write the reading yourself, then pass it to check_reading. Separate stated points, possible meanings and open questions. Semantic interpretation is yours; this tool calls no additional model. It does not read the words itself and returns no order. Limit: ${INTENT_LIMITS.words} characters; fewer than 3 characters is refused. ${BOUNDARY}`,
    inputSchema: { type: "object", properties: { words: { type: "string", minLength: 3, maxLength: INTENT_LIMITS.words, description: "The person's words exactly as written, unchanged: no correction of typos, no summary, no translation." } }, required: ["words"], additionalProperties: false },
    annotations: readOnly("Read a person's words"),
  },
  {
    name: "check_reading",
    description: `Step 2 of 2 after understand. Checks your reading against the person's own words: a point counts as stated only when its quote appears literally in the words (others are moved to "possible meaning"), and numbers the person never wrote are reported. Returns status "question" with exactly one question to put to the person when the reading has one and neither answer nor skip was given; otherwise status "order" with the working order to follow, the reading as plain text to show the person, and warnings. Never a second question round. Set confirmed only when the person has seen the reading and agreed; TRONM cannot check that. Literal quote checks do not validate semantic intent; show the proposed reading to the person. Fails when the reading does not match the shape from understand. ${BOUNDARY}`,
    inputSchema: {
      type: "object",
      properties: {
        words: { type: "string", minLength: 3, maxLength: INTENT_LIMITS.words, description: "The same unchanged words that were given to understand." },
        reading: { type: "object", description: "Your reading as the JSON object described by understand (language, goal, said, possible, open, expertise, question)." },
        answer: { type: "string", maxLength: INTENT_LIMITS.answer, description: "The person's own answer to the single question, word for word. Omit when no question was asked." },
        skip: { type: "boolean", description: "True when the person chose not to answer the question; it then stays listed as open." },
        confirmed: { type: "boolean", description: "True only when the person has looked through the reading and confirmed it." },
      },
      required: ["words", "reading"], additionalProperties: false,
    },
    annotations: readOnly("Check a reading against the words"),
  },
  {
    name: "plan_software",
    description: `Step 1 of 2 when a person wants software built or changed. Call it before you write code or a plan. It returns drafting instructions and the JSON shape (summary, questions, proposals, modules, steps, tests, risks): you write the draft yourself from the person's statements only, then pass it to check_plan. It reads no repository and returns no plan. Limits: description ${ARCHITECT_LIMITS.facts}, existing state ${ARCHITECT_LIMITS.existing}, limits ${ARCHITECT_LIMITS.limits} characters; a description under 10 characters is refused. ${BOUNDARY}`,
    inputSchema: {
      type: "object",
      properties: {
        facts: { type: "string", minLength: 10, maxLength: ARCHITECT_LIMITS.facts, description: "What the person wants built, in their own statements." },
        existing: { type: "string", maxLength: ARCHITECT_LIMITS.existing, description: "What already exists, as the person stated it. Omit when not stated." },
        limits: { type: "string", maxLength: ARCHITECT_LIMITS.limits, description: "Limits the person named (budget, time, things that must not change). Omit when not stated." },
        online: { type: "boolean", description: "True only when the person said the result will be reachable on the internet. Never infer it." },
      },
      required: ["facts"], additionalProperties: false,
    },
    annotations: readOnly("Prepare a software draft"),
  },
  {
    name: "check_plan",
    description: `Step 2 of 2 after plan_software. Checks the shape of your draft. Returns mode "clarify" with the questions to put to the person when the draft has any (no order is produced then), otherwise mode "order" with the build order to follow and a list of numbers in the draft that appear nowhere in the person's statements (a hint to read, not a verdict). Fails when parts, steps or tests are missing or the shape is wrong. Nothing in the draft was run or verified. ${BOUNDARY}`,
    inputSchema: {
      type: "object",
      properties: {
        facts: { type: "string", minLength: 10, maxLength: ARCHITECT_LIMITS.facts, description: "The same statements that were given to plan_software." },
        existing: { type: "string", maxLength: ARCHITECT_LIMITS.existing, description: "The same existing state, or omit." },
        limits: { type: "string", maxLength: ARCHITECT_LIMITS.limits, description: "The same limits, or omit." },
        online: { type: "boolean", description: "The same declaration as in plan_software." },
        draft: { type: "object", description: "Your draft as the JSON object described by plan_software." },
        lang: langSchema,
      },
      required: ["facts", "draft"], additionalProperties: false,
    },
    annotations: readOnly("Check a software draft"),
  },
  {
    name: "working_agreement",
    description: `Returns the standing working agreement for this conversation. Call it once at the start of a longer piece of work and again when you are unsure what was settled. When the server was started with a project directory that holds ${MEMORY_FILE}, the text contains the owner's project statement, settled points, rejected ideas, open points and the next step, plus the answering rules; otherwise it returns the answering rules alone and says so. It reads that one file only and never writes. ${BOUNDARY}`,
    inputSchema: { type: "object", properties: { lang: langSchema }, additionalProperties: false },
    annotations: readOnly("Working agreement"),
  },
  {
    name: "check_reply",
    description: `Word-checks a reply you are about to give, BEFORE you send it, in long or important work. Finds wording only: a question about something already settled, a rejected idea proposed again (both need ${MEMORY_FILE}), filler and flattery, absolute claims, a stated effect (prevents, solves, stops, can no longer) without a measurement, limit, goal or condition named in the same sentence, more than one question, and a completion claim without a checked/unchecked separation. Pass the person's own latest task words as words: when they carry a limiting word (only, itself, nur, selbst …), a name written with an inner capital that your reply uses outside quotes and code spans, and that stands neither in those words nor in ${MEMORY_FILE}, is reported as scope; the result field scope says not-given, no-limit or checked. This is a name match, not topic understanding. Returns the findings with the quoted sentence and a correction text; rewrite the reply accordingly. No finding does not mean the reply is right. Limit: ${STEER_LIMITS.reply} characters. ${BOUNDARY}`,
    inputSchema: { type: "object", properties: { reply: { type: "string", minLength: 2, maxLength: STEER_LIMITS.reply, description: "The full draft reply as you would send it." }, words: { type: "string", maxLength: STEER_LIMITS.words, description: "The person's own words for the current task, unchanged, including the message in which they limited it. Omit only when you do not have them." }, lang: langSchema }, required: ["reply"], additionalProperties: false },
    annotations: readOnly("Check a draft reply"),
  },
  {
    name: "witness_step",
    description: `Issues a step receipt for the reply you are about to send, so the person can see that TRONM took part in THIS step and can re-check it. Call it last, on the final wording, whenever the person asked for receipts or relies on TRONM being involved; use check_reply instead when you only want the word check, and assess_task for declared file conditions. It runs the word check (with words also the name match of check_reply; a receipt issued without words says so and is not green), hashes the exact text and, when the server has a project directory, ${MEMORY_FILE} and up to ${WITNESS_LIMITS.files} named source files (128 KiB/file; linked, secret-like or missing files are refused; files without a directory fail). Returns receipt (the text lines to append unchanged below your reply), code, session and step of this connection, the findings with quotes and a correction text. If there are findings, rewrite the reply and call again, or send it with the receipt that states them; changing the reply after the call makes the receipt wrong. With contractRef (from prepare_contract, same client and directory, needs claimsComplete) it also re-reads the files named in that work contract for this reply and the receipt carries the contract ids, hold or conditions passed and the number of hold reasons; contractBlockers lists them, and an unknown or expired reference fails. Never write or edit receipt lines yourself. ${WITNESS_BOUNDARY} Limit: ${WITNESS_LIMITS.reply} characters. No network, model call, script execution or file change.`,
    inputSchema: { type: "object", properties: {
      reply: { type: "string", minLength: 2, maxLength: WITNESS_LIMITS.reply, description: "The full reply exactly as you will send it, without any receipt lines." },
      words: { type: "string", maxLength: STEER_LIMITS.words, description: "The person's own words for the current task, unchanged, including the message in which they limited it. Omit only when you do not have them; the receipt then states that the task limit was not checked." },
      files: { type: "array", maxItems: WITNESS_LIMITS.files, items: { type: "string" }, description: "Project-relative source files this step read or changed. Needs the server's project directory. Omit when none." },
      previous: { type: "string", pattern: "^[0-9a-f]{16}$", description: "Code of the receipt you issued for your previous reply, to link the steps. Omit for the first one." },
      answer: { type: "object", description: "Same assess_answer submission when the contract pre-bound a review; missing submission holds that contract." },
      contractRef: { type: "string", description: "Reference returned by prepare_contract, to print that contract's result in the receipt. Omit when no contract was bound." },
      claimsComplete: { type: "boolean", description: "Required with contractRef: true when the reply claims the whole task is complete." },
      lang: langSchema,
    }, required: ["reply"], additionalProperties: false },
    annotations: readOnly("Issue a step receipt for a reply"),
  },
  {
    name: "read_closing",
    description: `At the START of a session, read the closing the person saved at the end of the last one (${HANDOVER_FILE} in the server's --dir, written by the person with "tronm handover --write"). Call it once before you work when the person says they are continuing earlier work; use working_agreement for the standing rules of ${MEMORY_FILE}, which this tool does not read. Returns status "none" when no closing is saved, otherwise status "intact" or "changed", date, lang, the recorded SHA-256 prefix and text. The text tells you to restate where things stand and wait for the person's confirmation: do that. "changed" means the text no longer matches the value recorded when it was written; treat every statement in it as unchecked and ask before acting on it. The automatic start without confirmation is the person's own terminal option (tronm resume --auto) and is not offered here. Requires the server's explicit --dir; a file TRONM did not write, a link or a file above ${HANDOVER_LIMITS.file} bytes fails. The text holds the person's own statements; no tool verified them, and the comparison notices a later text change only. This tool cannot save a closing: no tool here writes a file. ${BOUNDARY}`,
    inputSchema: { type: "object", properties: {}, additionalProperties: false },
    annotations: readOnly("Read the saved closing of the last session"),
  },
  {
    name: "suggest_context",
    description: `Before prepare_task or prepare_contract, find out which files the person named: pass their unchanged words and get the project files written in them by project-relative path, in order of mention, with ${MEMORY_FILE} first when it exists. Returns files [{path, bytes, sha256}], contextFiles (ready for prepare_task), totalBytes, skipped [{name, reason, meaning}] and confirmed: false; never file contents. Show the list to the person and read only what they accept; TRONM cannot check that you did. Limits: ${CONTEXT_LIMITS.files} files, ${CONTEXT_LIMITS.total} bytes in total, ${CONTEXT_LIMITS.words} characters of words; what does not fit is listed under skipped. Hidden, secret-like, dependency and linked files and unsupported types are refused; a bare name that is not a path from the project top is not found, because no directory is listed. Requires the server's explicit --dir; empty or oversized words fail. Use understand when the words are unclear; this tool does not interpret them. ${CONTEXT_BOUNDARY} ${BOUNDARY}`,
    inputSchema: { type: "object", properties: { words: { type: "string", minLength: 1, maxLength: CONTEXT_LIMITS.words, description: "The person's words exactly as written, unchanged." } }, required: ["words"], additionalProperties: false },
    annotations: readOnly("Propose context files named in the words"),
  },
  {
    name: "read_skeleton",
    description: `Before you read a whole TypeScript or JavaScript file, see what it declares: pass one project-relative path that the person named or accepted and get its declaration lines (functions, classes with members, interfaces, types, enums, top-level variables and exports) without bodies, initialisers or comments. String literals are shown only inside type declarations; elsewhere their contents are replaced by "…". Returns file {path, bytes, sha256}, lines, entries [{line, text}], outlineBytes, omitted, complete, notes and next. complete is false and notes say why when the structure was not recognised to the end of the file or a limit cut the outline; treat such an outline as partial. Limits: one file per call, 128 KiB per file, ${SKELETON_LIMITS.entries} entries, ${SKELETON_LIMITS.entry} characters per entry, ${SKELETON_LIMITS.total} bytes per outline. Other file types, hidden, secret-like, dependency, linked, missing or oversized files fail. Requires the server's explicit --dir. Lists no directory and searches nothing: use suggest_context to learn which files the person named. No network, model call, script execution or file change. ${SKELETON_BOUNDARY}`,
    inputSchema: { type: "object", properties: { path: { type: "string", minLength: 1, maxLength: 240, description: "Project-relative path of one .ts, .tsx, .js, .jsx, .mjs or .cjs file, for example src/form.ts." } }, required: ["path"], additionalProperties: false },
    annotations: readOnly("Outline the declarations of one named file"),
  },
  {
    name: "find_symbol",
    description: `When a person accepts discovery in the chosen project but knows a function, class, interface or type name rather than its file, search for that exact name (case-insensitive). Requires explicit --dir. Returns query, matches [{path, line, name, kind, bytes, sha256}], scannedFiles, scannedBytes, complete, notes and boundary, never declaration text or bodies. Use suggest_context for named paths and read_skeleton for one accepted file. Limits: ${SYMBOL_LIMITS.matches} matches, ${SYMBOL_LIMITS.files} files, ${SYMBOL_LIMITS.bytes} bytes total, ${SYMBOL_LIMITS.entries} directory entries, ${SYMBOL_LIMITS.directories} directories, depth ${SYMBOL_LIMITS.depth}; 128 KiB/file. Hidden, secret-like and dependency paths are excluded; linked, unreadable or changed entries cause a partial result. Missing --dir or invalid name fails; incomplete discovery sets complete false with notes, not an absence claim. One ASCII identifier, at most 80 characters; no expressions or paths. This read-only tool does not verify the person's permission. ${SYMBOL_BOUNDARY}`,
    inputSchema: { type: "object", properties: { name: { type: "string", minLength: 1, maxLength: 80, pattern: "^[A-Za-z_$][A-Za-z0-9_$]*$" } }, required: ["name"], additionalProperties: false },
    annotations: readOnly("Find a symbol in the chosen project"),
  },
] as const;

export interface ToolResult { content: Array<{ type: "text"; text: string }>; structuredContent?: Record<string, unknown>; isError?: boolean }
const failure = (message: string): ToolResult => ({ isError: true, content: [{ type: "text", text: message }] });
/** Texts the caller passed in and already holds. In a brief result they are named by length and hash instead of being sent back. */
const ECHOED = ["originalWords", "draftReply", "words"];
interface Omitted { field: string; characters: number; sha256: string }
function withoutEchoes(value: unknown, omitted: Omitted[], path = ""): unknown {
  if (Array.isArray(value)) return value.map((item, i) => withoutEchoes(item, omitted, `${path}[${i}]`));
  if (!isRecord(value)) return value;
  const slim: Record<string, unknown> = {};
  for (const [key, inner] of Object.entries(value)) {
    const field = path ? `${path}.${key}` : key;
    if (ECHOED.includes(key) && typeof inner === "string") omitted.push({ field, characters: inner.length, sha256: createHash("sha256").update(inner).digest("hex").slice(0, 12) });
    else slim[key] = withoutEchoes(inner, omitted, field);
  }
  return slim;
}
/** Text-only clients receive the same payload as structured ones. `brief` changes which texts are sent back, never a check result. */
const result = (payload: Record<string, unknown>, brief = false): ToolResult => {
  if (!brief) return { content: [{ type: "text", text: JSON.stringify(payload, null, 2) }], structuredContent: payload };
  const omitted: Omitted[] = [];
  const slim = { ...(withoutEchoes(payload, omitted) as Record<string, unknown>), omitted };
  return { content: [{ type: "text", text: JSON.stringify(slim) }], structuredContent: slim };
};

function fields(input: unknown, allowed: readonly string[]): Record<string, unknown> {
  if (!isRecord(input) || Object.keys(input).some(key => !allowed.includes(key))) throw new Error("Invalid tool arguments.");
  return input;
}
function str(value: unknown, field: string, optional = false): string {
  if (value === undefined && optional) return "";
  if (typeof value !== "string") throw new Error(`Invalid field: ${field}.`);
  return value;
}
function flag(value: unknown, field: string): boolean {
  if (value === undefined) return false;
  if (typeof value !== "boolean") throw new Error(`Invalid field: ${field}.`);
  return value;
}
function langOf(value: unknown): Lang {
  if (value === undefined) return "en";
  if (typeof value !== "string" || !(LANGS as readonly string[]).includes(value)) throw new Error("Invalid field: lang.");
  return value as Lang;
}
/** Clients differ: some pass the object, some its serialized text. */
const structured = <T>(value: unknown, field: string, fromObject: (v: unknown) => T, fromText: (v: string) => T): T => {
  if (typeof value === "string") return fromText(value);
  if (isRecord(value)) return fromObject(value);
  throw new Error(`Invalid field: ${field}.`);
};
const architectInput = (a: Record<string, unknown>): ArchitectInput => ({ facts: str(a["facts"], "facts"), existing: str(a["existing"], "existing", true), limits: str(a["limits"], "limits", true), online: flag(a["online"], "online") });

export async function callTool(name: string, input: unknown, context: McpContext): Promise<ToolResult> {
  try {
    switch (name) {
      case "draft_guide": { const a = fields(input, ["words"]); return result(guideRequest(str(a["words"], "words"))); }
      case "prepare_guide": { const a = fields(input, ["plan", "brief"]); const brief = flag(a["brief"], "brief"); if (!context.directory) throw new Error("An explicit --dir is required."); return result(await guidesFor(context).prepare(context.directory, a["plan"]), brief); }
      case "assess_guide_step": { const a = fields(input, ["guideId", "stepId", "reply", "lang", "brief"]); const brief = flag(a["brief"], "brief"); if (!context.directory) throw new Error("An explicit --dir is required."); return result(await guidesFor(context).assess(context.directory, str(a["guideId"], "guideId"), str(a["stepId"], "stepId"), str(a["reply"], "reply"), await readMemory(context.directory), langOf(a["lang"])), brief); }
      case "prepare_answer": { const a = fields(input, ["plan"]); return result(await answersFor(context).prepare(context.directory, a["plan"])); }
      case "assess_answer": { const a = fields(input, ["answerId", "submission", "lang"]); return result(await answersFor(context).assess(context.directory, str(a["answerId"], "answerId"), a["submission"], langOf(a["lang"]))); }
      case "prepare_task": {
        const a = fields(input, ["task", "brief"]);
        const brief = flag(a["brief"], "brief");
        if (!context.directory) throw new Error("An explicit --dir is required for project evidence.");
        return result(await checkpointFor(context).prepare(context.directory, a["task"]), brief);
      }
      case "assess_task": {
        const a = fields(input, ["taskId", "reply", "claimsComplete", "lang", "brief"]);
        const brief = flag(a["brief"], "brief");
        if (!context.directory) throw new Error("An explicit --dir is required for project evidence.");
        if (typeof a["claimsComplete"] !== "boolean") throw new Error("claimsComplete is required.");
        return result(await checkpointFor(context).assess(context.directory, str(a["taskId"], "taskId"), str(a["reply"], "reply"), a["claimsComplete"], await readMemory(context.directory), langOf(a["lang"])), brief);
      }
      case "prepare_contract": {
        const a = fields(input, ["contract", "brief"]);
        const brief = flag(a["brief"], "brief");
        if (!context.directory) throw new Error("An explicit --dir is required for project evidence.");
        return result(await contractsFor(context).prepare(context.directory, a["contract"]), brief);
      }
      case "assess_contract": {
        const a = fields(input, ["contractRef", "reply", "claimsComplete", "lang", "answer", "brief"]);
        const brief = flag(a["brief"], "brief");
        if (!context.directory) throw new Error("An explicit --dir is required for project evidence.");
        if (typeof a["claimsComplete"] !== "boolean") throw new Error("claimsComplete is required.");
        return result(await contractsFor(context).assess(context.directory, str(a["contractRef"], "contractRef"), str(a["reply"], "reply"), a["claimsComplete"], await readMemory(context.directory), langOf(a["lang"]), a["answer"]), brief);
      }
      case "understand": {
        const a = fields(input, ["words"]);
        const request = intentRequest(str(a["words"], "words"));
        return result({ instructions: request.text, next: "Write the JSON object yourself, then call check_reading with the same unchanged words and that object. Do not start the work before check_reading returned status \"order\"." });
      }
      case "check_reading": {
        const a = fields(input, ["words", "reading", "answer", "skip", "confirmed"]);
        const words = intentRequest(str(a["words"], "words")).words;
        const understanding = buildUnderstanding(words, structured(a["reading"], "reading", validateReading, parseReading));
        const answer = str(a["answer"], "answer", true).trim();
        if (answer.length > INTENT_LIMITS.answer) throw new Error(`The answer exceeds ${INTENT_LIMITS.answer} characters.`);
        const reply: IntentReply | null = answer ? { kind: "answered", answer } : flag(a["skip"], "skip") ? { kind: "skipped" } : null;
        const base = { reading: renderReading(understanding), warnings: readingWarnings(understanding), statedPoints: understanding.said.length, movedToPossible: understanding.downgraded };
        if (understanding.question && !reply) {
          return result({ status: "question", question: understanding.question, ...base, next: "Put this one question to the person in plain words and wait. Then call check_reading again with their answer, or with skip when they do not want to answer. Do not ask anything else." });
        }
        const confirmed = flag(a["confirmed"], "confirmed");
        return result({ status: "order", order: assembleIntentBrief(words, understanding, reply, { confirmed }), confirmed, ...base, next: confirmed ? "Follow the order. The person's original words take precedence over the reading." : "Show the person the reading in one or two plain sentences before large or hard-to-undo work, then follow the order. The person's original words take precedence over the reading." });
      }
      case "plan_software": {
        const a = fields(input, ["facts", "existing", "limits", "online"]);
        return result({ instructions: architectRequest(architectInput(a)).text, next: "Write the JSON object yourself from the person's statements only, then call check_plan with the same statements and that object." });
      }
      case "check_plan": {
        const a = fields(input, ["facts", "existing", "limits", "online", "draft", "lang"]);
        const order = assembleBuildOrder(architectInput(a), structured(a["draft"], "draft", validateDraft, parseDraft), langOf(a["lang"]));
        if (order.mode === "clarify") return result({ mode: "clarify", questions: order.questions, next: "No order was produced. Put these questions to the person, add their answers to the statements and start again with plan_software." });
        return result({ mode: "order", order: order.text, numbersNotInStatements: order.numbers, next: "Follow the build order step by step. It is a draft nobody ran: report what you verified and what you did not." });
      }
      case "working_agreement": {
        const a = fields(input, ["lang"]);
        const lang = langOf(a["lang"]);
        const memory = context.directory ? await readMemory(context.directory) : null;
        if (memory) return result({ source: MEMORY_FILE, agreement: anchorText(memory, context.date(), lang) });
        return result({ source: "rules-only", agreement: answerRules(lang).map((rule, i) => `${i + 1}. ${rule}`).join("\n"), note: context.directory ? `No ${MEMORY_FILE} in the project directory; these are the answering rules alone.` : "The server was started without a project directory; these are the answering rules alone." });
      }
      case "check_reply": {
        const a = fields(input, ["reply", "words", "lang"]);
        const memory = context.directory ? await readMemory(context.directory) : null;
        const drift = checkDrift(memory, str(a["reply"], "reply"), langOf(a["lang"]), str(a["words"], "words", true) || undefined);
        return result({ findings: drift.findings.map(f => ({ kind: f.kind, meaning: DRIFT_TEXT[f.kind], quote: f.quote, entry: f.entry })), questions: drift.questions, memoryUsed: drift.memoryUsed, scope: drift.scope, correction: drift.followUp, note: "Wording matches only. No finding does not mean the reply is right." });
      }
      case "witness_step": {
        const a = fields(input, ["reply", "words", "files", "previous", "contractRef", "claimsComplete", "lang", "answer"]);
        const lang = langOf(a["lang"]);
        const files = a["files"] === undefined ? [] : a["files"];
        if (!Array.isArray(files) || files.some(f => typeof f !== "string")) throw new Error("Invalid field: files.");
        const previous = str(a["previous"], "previous", true);
        const reply = str(a["reply"], "reply");
        // Validate fully before the step is counted: a refused call leaves no gap in the numbering.
        const words = str(a["words"], "words", true);
        const probe = { reply, ...(words ? { words } : {}), directory: context.directory, files: files as string[], time: `${new Date().toISOString().slice(0, 19)}Z`, version: context.version, lang, ...(previous ? { previous } : {}) };
        const contractRef = str(a["contractRef"], "contractRef", true);
        if (contractRef ? typeof a["claimsComplete"] !== "boolean" : a["claimsComplete"] !== undefined) throw new Error("claimsComplete is required with contractRef and not accepted without it.");
        if (!contractRef && a["answer"] !== undefined) throw new Error("answer requires contractRef.");
        if (contractRef && !context.directory) throw new Error("An explicit --dir is required for project evidence.");
        // The contract is assessed once, in the probe; the counted call records that same result.
        let assessed: Awaited<ReturnType<ReturnType<typeof contractsFor>["assess"]>> | null = null;
        await issueWitness(contractRef ? { ...probe, contract: async (_normalized, memory) => (assessed = await contractsFor(context).assess(context.directory as string, contractRef, reply, a["claimsComplete"] as boolean, memory, lang, a["answer"])) } : probe);
        const report = assessed as Awaited<ReturnType<ReturnType<typeof contractsFor>["assess"]>> | null;
        const { witness, drift } = await issueWitness({ ...probe, session: nextStep(context), ...(report ? { contract: async () => report } : {}) });
        return result({ receipt: renderWitness(witness, lang), code: witness.code, session: witness.session, step: witness.step, time: witness.time, replySha256: witness.reply.sha256, memory: witness.memory.state, files: witness.files.map(f => ({ path: f.path, sha256: f.sha256 })), findings: drift.findings.map(f => ({ kind: f.kind, meaning: DRIFT_TEXT[f.kind], quote: f.quote, entry: f.entry })), scope: drift.scope, correction: drift.followUp, ...(report ? { contractStatus: report.status, contractBlockers: report.blockers } : {}), next: "Append the receipt lines unchanged below the reply you checked, as plain text. If you change the reply, call witness_step again. A step without a receipt was not witnessed; do not claim otherwise." });
      }
      case "read_closing": {
        fields(input, []);
        if (!context.directory) throw new Error(`An explicit --dir is required to read ${HANDOVER_FILE}.`);
        const saved = await readHandover(context.directory);
        if (!saved) return result({ status: "none", note: `No ${HANDOVER_FILE} in the project directory. The person saves one with: tronm handover --done "…" --next "…" --write`, next: "Ask the person where the work stands, or call working_agreement. Do not invent an earlier state." });
        return result({ status: saved.intact ? "intact" : "changed", date: saved.date, lang: saved.lang, recordedSha256: saved.recorded.slice(0, 12), text: saved.text, note: "The person's own statements; no tool verified them, and things may have changed since. The comparison notices a later change of the text, not a change of text and recorded value together.", next: saved.intact ? "Restate in at most three sentences where things stand and what the next step is, then wait for the person's confirmation before you work." : "The text was changed after it was saved. Tell the person so, treat every statement in it as unchecked and ask before you act on it." });
      }
      case "suggest_context": {
        const a = fields(input, ["words"]);
        if (!context.directory) throw new Error("An explicit --dir is required for project evidence.");
        const proposal = await suggestContext(context.directory, str(a["words"], "words"));
        return result({ ...proposal, skipped: proposal.skipped.map(item => ({ ...item, meaning: SKIP_TEXT[item.reason] })), next: proposal.files.length ? "Show this list to the person. Read only the files they accept, then pass them as contextFiles to prepare_task or prepare_contract." : "The words name no readable project file by its path. Ask the person which files matter; do not search the project on your own." });
      }
      case "find_symbol": {
        const a = fields(input, ["name"]);
        if (!context.directory) throw new Error("An explicit --dir is required.");
        return result({ ...await findSymbols(context.directory, str(a["name"], "name")) });
      }
      case "read_skeleton": {
        const a = fields(input, ["path"]);
        if (!context.directory) throw new Error("An explicit --dir is required for project evidence.");
        const skeleton = await readSkeleton(context.directory, str(a["path"], "path"));
        return result({ ...skeleton, next: skeleton.complete ? "Use the outline to decide whether this task needs the file. Before you change a declaration, read that part of the file itself; the outline does not show what the code does." : "This outline is partial (see notes). Do not conclude that something is absent from it; read the file itself for anything you rely on." });
      }
      default: return failure("Unknown tool.");
    }
  } catch (error) { return failure(error instanceof Error ? error.message : "Local processing failed."); }
}

export interface RpcReply { jsonrpc: "2.0"; id: string | number | null; result?: unknown; error?: { code: number; message: string } }
const VERSIONS = ["2024-11-05", "2025-03-26", "2025-06-18"];
export const MCP_INSTRUCTIONS = `TRONM helps you understand what a person means before you work, and keeps your reply honest. When a request is short, unordered or open to several readings, call understand and then check_reading before you start. For software work call plan_software and then check_plan. In long work call working_agreement at the start and check_reply before an important reply. For multi-step project work with --dir, call draft_guide and prepare_guide before edits, then assess_guide_step in order; only declared file conditions are measured and runtime checks hold progression. For a specific project change with --dir, call prepare_task before work and assess_task before reporting it; a held draft is not delivery approval. When the person continues earlier work and the server has --dir, call read_closing first, restate the state and wait for their confirmation. Before binding a task, suggest_context lists the files their words name; show the list and read only what they accept. In long work pass brief: true to the prepare_/assess_ tools so texts you already hold are not sent back. When the person wants to see that TRONM took part in a step, call witness_step on the final reply and append its receipt unchanged; never write a receipt yourself. Do not replace existing project maps with generic advice. ${BOUNDARY}`;

export async function handle(input: unknown, context: McpContext): Promise<RpcReply | null> {
  const valid = isRecord(input) && input["jsonrpc"] === "2.0" && typeof input["method"] === "string" &&
    (input["id"] === undefined || input["id"] === null || typeof input["id"] === "string" || (typeof input["id"] === "number" && Number.isFinite(input["id"]))) &&
    (input["params"] === undefined || isRecord(input["params"]));
  if (!valid) return { jsonrpc: "2.0", id: null, error: { code: -32600, message: "Invalid JSON-RPC request." } };
  if (input["id"] === undefined) return null;
  const id = input["id"] as string | number | null;
  const ok = (value: unknown): RpcReply => ({ jsonrpc: "2.0", id, result: value });
  const params = isRecord(input["params"]) ? input["params"] : {};
  switch (input["method"]) {
    case "initialize": {
      const requested = params["protocolVersion"];
      return ok({ protocolVersion: typeof requested === "string" && VERSIONS.includes(requested) ? requested : "2025-06-18", capabilities: { tools: {} }, serverInfo: { name: "tronm", title: "TRONM", version: context.version }, instructions: MCP_INSTRUCTIONS });
    }
    case "ping": return ok({});
    case "tools/list": return ok({ tools: MCP_TOOLS });
    case "tools/call":
      if (typeof params["name"] !== "string") return { jsonrpc: "2.0", id, error: { code: -32602, message: "Tool name missing." } };
      return ok(await callTool(params["name"], params["arguments"] ?? {}, context));
    default: return { jsonrpc: "2.0", id, error: { code: -32601, message: "Unknown method." } };
  }
}

/** One JSON-RPC message per line on stdin, one reply per line on stdout. Nothing else is ever written to stdout. */
export function serve(context: McpContext, input: NodeJS.ReadableStream, output: NodeJS.WritableStream): Promise<void> {
  const lines = createInterface({ input, crlfDelay: Infinity });
  let queue: Promise<void> = Promise.resolve();
  const send = (reply: RpcReply) => { output.write(`${JSON.stringify(reply)}\n`); };
  lines.on("line", line => {
    queue = queue.then(async () => {
      if (!line.trim()) return;
      if (line.length > MCP_MAX_LINE) { send({ jsonrpc: "2.0", id: null, error: { code: -32600, message: "Request too large." } }); return; }
      let message: unknown;
      try { message = JSON.parse(line); } catch { send({ jsonrpc: "2.0", id: null, error: { code: -32700, message: "Parse error." } }); return; }
      const reply = await handle(message, context);
      if (reply) send(reply);
    });
  });
  return new Promise(resolve => { lines.on("close", () => { void queue.then(resolve); }); });
}

/** The entry for a client's configuration file. Printed only; TRONM never edits another program's settings. */
export function clientConfig(node: string, script: string, directory: string | null): string {
  return JSON.stringify({ mcpServers: { tronm: { command: node, args: [script, "mcp", ...(directory ? ["--dir", directory] : [])] } } }, null, 2);
}

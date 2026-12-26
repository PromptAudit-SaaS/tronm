/** Local connection for AI clients that speak the Model Context Protocol over stdin/stdout (for example Claude Desktop).
 * The connected AI does the reading and the drafting itself; every check on its proposal runs here, locally.
 * This file makes no network call, calls no model and writes no file. */
import { Guides, guideRequest } from "./guide";
import { AnswerGates } from "./answer-gate";
import { Checkpoints } from "./checkpoint";
import { Contracts } from "./contract";
import { createInterface } from "node:readline";
import { INTENT_LIMITS, assembleIntentBrief, buildUnderstanding, intentRequest, parseReading, readingWarnings, renderReading, validateReading, type IntentReply } from "./intent";
import { ARCHITECT_LIMITS, architectRequest, assembleBuildOrder, parseDraft, validateDraft, type ArchitectInput } from "./architect";
import { DRIFT_TEXT, LANGS, STEER_LIMITS, anchorText, answerRules, checkDrift, type Lang } from "./steer";
import { MEMORY_FILE, readMemory } from "./memory";
import { createHash, randomBytes } from "node:crypto";
import { WITNESS_LIMITS, issueWitness, renderWitness } from "./witness";
import { HANDOVER_FILE, HANDOVER_LIMITS, readHandover } from "./resume";
import { CONTEXT_LIMITS, SKIP_TEXT, suggestContext } from "./context";
import { findSymbols, SYMBOL_LIMITS } from "./symbol";
import { SKELETON_LIMITS, readSkeleton } from "./skeleton";

export interface McpContext { version: string; directory: string | null; date: () => string }
export const MCP_MAX_LINE = 400_000;

const isRecord = (v: unknown): v is Record<string, unknown> => v !== null && typeof v === "object" && !Array.isArray(v);
const BOUNDARY = "A local check of wording and shape: no fact is verified, no model and no network is called.";
const langSchema = { type: "string", enum: [...LANGS], description: "Language of the fixed frame text: en (default) or de. Use the person's language when it is German." };
const briefSchema = { type: "boolean", description: "True to leave out texts you already hold: the task words and the reply you passed in are replaced by their length and SHA-256 prefix under omitted. Every check result, hash, blocker and boundary stays. Default false: the full result." };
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
/** Shared wording for the tool list. A description is built from fixed lines: what the tool does, when to use it and which
 * sibling to use instead, what it returns, how it behaves, when it fails and its limits. Field details live in the schema. */
const NO_IO = "No model, network, script execution or file change.";
const NEEDS_DIR = "a server started without --dir (a start option, not a tool argument)";
const lines = (...parts: string[]) => parts.join("\n");
const wordsSchema = (max: number, min?: number) => ({ type: "string", ...(min === undefined ? {} : { minLength: min }), maxLength: max, description: `The person's own words for this task exactly as written: no correction of typos, no summary, no translation. At most ${max} characters.` });
const replySchema = (max: number, min: number, what: string) => ({ type: "string", minLength: min, maxLength: max, description: `${what} At most ${max} characters.` });
const quotedItems = (what: string) => ({ type: "object", required: ["id", "quote"], additionalProperties: false, properties: { id: { type: "string", description: "Short identifier you choose, unique within the list." }, quote: { type: "string", description: what } } });
const requirementsSchema = { type: "array", minItems: 1, maxItems: 24, description: "The 1 to 24 distinct points the result must cover. You choose them; a point you leave out is not checked.", items: quotedItems("Contiguous excerpt copied character for character from words.") };
const claimsCompleteSchema = { type: "boolean", description: "True when your draft claims the whole task is complete. Such a claim is always held, because literal file checks cannot support it." };
const taskSchema = { type: "object", additionalProperties: false, required: ["words", "scopeQuote", "contextFiles", "conditions", "runtimeChecks"], description: "The task to bind: words, scope, context files, file conditions and runtime checks.", properties: {
  words: wordsSchema(12000, 1),
  scopeQuote: { type: "string", minLength: 1, maxLength: 2000, description: "Contiguous excerpt of words that says what is to be done and where. It must stand literally in words and becomes the bound scope." },
  contextFiles: { type: "array", minItems: 1, maxItems: 12, items: { type: "string" }, description: "Project-relative paths of 1 to 12 distinct existing files you read for this task, the project map included when one exists. suggest_context returns such a list." },
  conditions: { type: "array", minItems: 1, maxItems: 20, description: "The 1 to 20 literal file checks that will show the result, each with its own id.", items: { type: "object", required: ["id", "path", "contains", "present"], additionalProperties: false, properties: {
    id: { type: "string", description: "Identifier of letters, digits, - and _, unique within the list." },
    path: { type: "string", description: "Project-relative path of the file this check reads." },
    contains: { type: "string", minLength: 1, maxLength: 2000, description: "Literal text to look for in that file. In a TypeScript or JavaScript file a match inside a comment alone does not pass." },
    present: { type: "boolean", description: "true: the file must contain the text. false: it must not; a missing file does not pass." } } } },
  runtimeChecks: { type: "array", maxItems: 12, items: { type: "string", minLength: 1, maxLength: 500 }, description: "Up to 12 checks that need running code (tests, browser). TRONM runs none of them: each is returned as not-run for you to carry out. Pass an empty list when there are none." },
} };
export const MCP_TOOLS = [
  {
    name: "draft_guide",
    description: lines(
      "Returns the instructions for drafting a plan of at most 8 small ordered steps from the person's words. You write the draft; this tool drafts nothing and binds nothing.",
      "Use when: project work needs several steps. Use understand first when the words are unclear, and prepare_task instead for a single task. Next call: prepare_guide.",
      "Returns: words, instructions, boundary.",
      "Fails: empty words or more than 12000 characters.",
      `Limits: the plan is your proposal until prepare_guide checks it. ${NO_IO}`),
    inputSchema: { type: "object", properties: { words: wordsSchema(12000, 1) }, required: ["words"], additionalProperties: false }, annotations: readOnly("Draft small project steps"),
  },
  {
    name: "prepare_guide",
    description: lines(
      "Validates and binds your drafted step plan before the first edit.",
      "Use when: you drafted steps with draft_guide. Use prepare_task instead for one task and prepare_contract when the person limited which files may change. Next call: assess_guide_step, in this same connection.",
      "Returns: guideId, originalWords, requirements, context (file hashes per step), currentStep, boundary.",
      `Fails: a quote that is not literally in words, a requirement no step covers, duplicate ids, a context file of any step that is missing, linked, secret-like or over 128 KiB, or ${NEEDS_DIR}.`,
      `Limits: 8 steps, 24 requirements and 16 open guides per connection, kept in RAM for 30 minutes. Only what you declare is checked; an omitted requirement escapes. ${NO_IO}`),
    inputSchema: { type: "object", properties: { plan: { type: "object", required: ["words", "requirements", "steps"], additionalProperties: false, description: "The drafted plan: the unchanged words, the requirements quoted from them and the ordered steps.", properties: {
      words: wordsSchema(12000),
      requirements: requirementsSchema,
      steps: { type: "array", minItems: 1, maxItems: 8, description: "The 1 to 8 steps in working order. Every requirement must be covered by at least one step.", items: { type: "object", required: ["id", "title", "requirementIds", "task"], additionalProperties: false, properties: {
        id: { type: "string", description: "Short identifier you choose, unique within the list; assess_guide_step takes it as stepId." },
        title: { type: "string", description: "What this step does, in a few words (at most 240 characters)." },
        requirementIds: { type: "array", items: { type: "string" }, description: "The ids from requirements that this step covers, each at most once." },
        task: { type: "object", description: "This step's task: the same object as the task argument of prepare_task (words, scopeQuote, contextFiles, conditions, runtimeChecks); its words repeat the plan's words." } } } },
    } }, brief: briefSchema }, required: ["plan"], additionalProperties: false }, annotations: readOnly("Bind ordered project steps"),
  },
  {
    name: "assess_guide_step",
    description: lines(
      "Checks the current step of a bound guide and releases the next one.",
      "Use when: you finished the current step of a prepare_guide plan. Use assess_task instead for a single bound task; call witness_step last for the receipt.",
      "Returns: status (hold, next-step or declared-file-steps-passed), currentStep, blockers, reports, releaseAsCompleted (always false), boundary.",
      "Behaviour: re-reads the file conditions of all earlier steps; declared runtime checks stay not-run and hold the step; a held step can be assessed again after correction.",
      "Fails: a step other than the current one (no skip, no replay), two assessments at once, an unknown or expired guideId, another client or project directory.",
      `Limits: declared literal file conditions and wording only. It locks no file and no other tool and proves neither runtime behaviour nor completion. ${NO_IO}`),
    inputSchema: { type: "object", properties: {
      guideId: { type: "string", description: "The guideId returned by prepare_guide in this connection." },
      stepId: { type: "string", description: "The id of the current step, as returned in currentStep." },
      reply: replySchema(48000, 1, "Your draft report for this step, as you would send it."),
      lang: langSchema, brief: briefSchema }, required: ["guideId", "stepId", "reply"], additionalProperties: false }, annotations: readOnly("Check the current step before advancing"),
  },
  {
    name: "prepare_answer",
    description: lines(
      "Binds the task words and the requirements an important answer must cover, before you draft it.",
      "Use when: the answer matters and must cover named points. Use understand first when the words are unclear and prepare_task instead when files will change. Next call: assess_answer.",
      "Returns: answerId, requirements, originalWords, boundary.",
      "Fails: a quote that is not literally in words, duplicate or unknown fields, or more than 32 open answer references in this connection.",
      `Limits: 24 requirements; the reference is kept in RAM for 30 minutes and belongs to this connection and directory. You choose the requirements; one you leave out is not checked. ${NO_IO}`),
    inputSchema: { type: "object", properties: { plan: { type: "object", additionalProperties: false, required: ["words", "requirements"], description: "What the answer is bound to: the unchanged words and the requirements quoted from them.", properties: { words: wordsSchema(12000), requirements: requirementsSchema } } }, required: ["plan"], additionalProperties: false }, annotations: readOnly("Bind answer requirements"),
  },
  {
    name: "assess_answer",
    description: lines(
      "Checks your final reply against the requirements bound by prepare_answer and against the local sources you name.",
      "Use when: the reply is final and not yet sent. Use check_reply instead for a word check without bound requirements; call witness_step last for the receipt.",
      "Returns: status (hold or declared-checks-passed), blockers, literal coverage, claims with fresh source hashes, word findings, nameMatch, truthCertified and wholeAnswerCertified (both always false).",
      "Behaviour: a claim of kind fact needs a source quote that stands literally in a named local file, which needs a server started with --dir. nameMatch is the name match of check_reply against a limiting word in the bound words; a scope finding holds.",
      "Fails: an unknown or expired answerId, another client or directory, an unsafe path.",
      `Limits: 24 coverage items, 24 claims, 128 KiB per source, no web fetch. A literal match does not show that a claim follows from its source, and a claim you do not declare is not checked. ${NO_IO}`),
    inputSchema: { type: "object", properties: {
      answerId: { type: "string", description: "The answerId returned by prepare_answer in this connection." },
      submission: { type: "object", required: ["reply", "coverage", "claims"], additionalProperties: false, description: "The final reply with your own declaration of what covers each requirement and which statements it makes.", properties: {
        reply: { type: "string", maxLength: 48000, description: "The full reply exactly as you will send it. At most 48000 characters." },
        coverage: { type: "array", maxItems: 24, description: "One entry per bound requirement: its id and the passage of the reply that covers it.", items: quotedItems("Contiguous excerpt copied character for character from reply.") },
        claims: { type: "array", maxItems: 24, description: "The statements the reply makes, each classified by you.", items: { type: "object", required: ["quote", "kind"], additionalProperties: false, properties: {
          quote: { type: "string", description: "The statement, copied character for character from reply." },
          kind: { type: "string", enum: ["fact", "proposal", "unknown"], description: "fact: stated as true, needs source. proposal: a suggestion. unknown: something you could not establish." },
          source: { type: "object", required: ["path", "quote"], additionalProperties: false, description: "Required for kind fact: where the statement can be read.", properties: {
            path: { type: "string", description: "Project-relative path of the local file." },
            quote: { type: "string", description: "Text that stands literally in that file." } } } } } },
      } }, lang: langSchema }, required: ["answerId", "submission"], additionalProperties: false }, annotations: readOnly("Check declared answer coverage and evidence"),
  },
  {
    name: "prepare_task",
    description: lines(
      "Binds one project task before the first edit: the person's words, a scope quote, the context files and the file conditions that will show the result.",
      "Use when: you are about to change files for one task. Use prepare_contract instead when the person limited which files may change, prepare_guide for several steps, and understand first when the words are unclear. Next call: assess_task.",
      "Returns: taskId, originalWords, scopeQuote, context (file hashes, never file contents), conditions, runtimeChecks, note.",
      `Fails: a scope quote that is not in words, a missing, linked, secret-like or oversized context file, duplicate or invalid ids, or ${NEEDS_DIR}.`,
      `Limits: 12 context files, 20 conditions, 128 KiB/file, 32 open tasks, 30-minute expiry in RAM. Conditions are your own declared tests, not proof of what the person meant. ${NO_IO}`),
    inputSchema: { type: "object", properties: { task: taskSchema, brief: briefSchema }, required: ["task"], additionalProperties: false }, annotations: readOnly("Bind a specific task and inspect context"),
  },
  {
    name: "assess_task",
    description: lines(
      "Re-reads the files of a bound task and checks your delivery draft, before you report the work.",
      "Use when: the edits for a prepare_task are done. Use assess_contract instead for a work contract and check_reply for a reply without project evidence; call witness_step last for the receipt.",
      "Returns: status (hold or file-conditions-passed), fresh hashes, changed context, condition results, pending runtime checks, word findings, nameMatch (checked, no-limit or not-run-words-too-long) and draftReply (always a draft); releaseAsCompleted is always false.",
      `Behaviour: a claimed whole-task completion always holds. A missing file never passes a negative condition. When the bound words carry a limiting word, a name with an inner capital that the draft uses and that stands neither in those words nor in ${MEMORY_FILE} is a scope finding and holds.`,
      "Fails: an unknown or expired taskId, another client or directory, invalid arguments.",
      `Limits: literal file conditions and wording only; a clean result proves neither truth nor completion. No scripts, browser, network or writes.`),
    inputSchema: { type: "object", properties: {
      taskId: { type: "string", description: "The taskId returned by prepare_task in this connection." },
      reply: replySchema(48000, 1, "Your draft delivery report, as you would send it."),
      claimsComplete: claimsCompleteSchema, lang: langSchema, brief: briefSchema }, required: ["taskId", "reply", "claimsComplete"], additionalProperties: false }, annotations: readOnly("Assess evidence before reporting delivery"),
  },
  {
    name: "prepare_contract",
    description: lines(
      "Binds a work contract before the first edit: the task plus the files that may change and the files that must stay.",
      "Use when: the person limited where work may happen. Use prepare_task instead when no file boundary matters. Next call: assess_contract.",
      "Returns: contractRef, contractId, snapshotCode, hashes of all named files and unnamedFiles (count of other project files recorded by name and hash, and whether that reading was complete); never file contents or a file list.",
      "Behaviour: a context file that is not released counts as protected; a released file may not exist yet.",
      `Fails: a file in both lists, a condition file named in neither, a missing protected file, a linked, secret-like or oversized file, a review with open questions or reading warnings, or ${NEEDS_DIR}.`,
      `Limits: 128 KiB/file, 16 open contracts, 30-minute expiry in RAM. Files are observed by hash: no write is blocked and nothing is run. The snapshot code is an unkeyed hash, not a signature, and a contract bound after an edit takes the edited state as its start. ${NO_IO}`),
    inputSchema: { type: "object", properties: { contract: { type: "object", additionalProperties: false, required: ["task", "mayChange"], description: "The work contract: the task and its file boundary.", properties: {
      task: { type: "object", description: "The same object as the task argument of prepare_task: words, scopeQuote, contextFiles, conditions, runtimeChecks." },
      mayChange: { type: "array", minItems: 1, maxItems: 12, items: { type: "string" }, description: "Project-relative paths of the 1 to 12 files released for change. A file that does not exist yet is allowed." },
      mustStay: { type: "array", maxItems: 12, items: { type: "string" }, description: "Project-relative paths of up to 12 existing files that must not change. Must not overlap mayChange. Omit when none." },
      review: { type: "object", description: "Optional. Binds a reading and an answer plan to the contract: reading (the object from understand), confirmed: true (your report that the person agreed) and answerPlan (the prepare_answer plan with exactly the task words). assess_contract then needs answer." },
    } }, brief: briefSchema }, required: ["contract"], additionalProperties: false }, annotations: readOnly("Bind a work contract before edits"),
  },
  {
    name: "assess_contract",
    description: lines(
      "Re-reads every file of a work contract and checks your delivery draft, before you report the work.",
      "Use when: the edits for a prepare_contract are done. Use assess_task instead for a task bound without a file boundary; call witness_step last with the same contractRef to print the result in the receipt.",
      "Returns: status (hold or contract-conditions-passed), per-file status (unchanged, changed, created, removed, unreadable), unnamedFiles (up to 12 paths nobody named that were created, changed or removed), condition results, pending runtime checks, word findings, blockers, draftReply (always a draft) and lessons (rule lines the person can store in TRONM.md; TRONM itself writes nothing); releaseAsCompleted is always false.",
      "Holds: a changed, removed or unreadable protected file; a created, changed or removed file nobody named; claimed completion with no released file changed; a bound review without answer.",
      "Fails: an unknown or expired contractRef, another client or directory, an answer without a bound review, or with a bound review a different reply or a source that was not bound.",
      `Limits: confirmation and claim kinds stay your own report; meaning, truth and completion are not established. No scripts, browser, network or writes.`),
    inputSchema: { type: "object", properties: {
      contractRef: { type: "string", description: "The contractRef returned by prepare_contract in this connection." },
      reply: replySchema(48000, 1, "Your draft delivery report, as you would send it."),
      claimsComplete: claimsCompleteSchema,
      answer: { type: "object", description: "The assess_answer submission (reply, coverage, claims) with exactly the same reply. Required when the contract bound a review, refused otherwise." },
      lang: langSchema, brief: briefSchema }, required: ["contractRef", "reply", "claimsComplete"], additionalProperties: false }, annotations: readOnly("Assess the contract before reporting delivery"),
  },
  {
    name: "understand",
    description: lines(
      "Step 1 of 2 for reading a person's request: returns the reading instructions and the JSON shape to fill in. You write the reading yourself; this tool does not interpret the words.",
      "Use when: the words are short, unordered, emotional, in dialect, full of typos or open to more than one reading, before you start working. Skip it for a plain factual question, and use plan_software instead when the request is to build software. Next call: check_reading.",
      "Returns: instructions (stated points, possible meanings and open questions are kept apart) and next.",
      `Fails: fewer than 3 or more than ${INTENT_LIMITS.words} characters.`,
      `Limits: it returns no order. ${BOUNDARY}`),
    inputSchema: { type: "object", properties: { words: wordsSchema(INTENT_LIMITS.words, 3) }, required: ["words"], additionalProperties: false },
    annotations: readOnly("Read a person's words"),
  },
  {
    name: "check_reading",
    description: lines(
      "Step 2 of 2 after understand: checks your reading against the person's own words and returns the working order.",
      "Use when: you wrote the reading that understand asked for. Use check_plan instead for a software draft.",
      "Returns: status \"question\" with exactly one question to put to the person, when the reading has one and neither answer nor skip was given; otherwise status \"order\" with the working order to follow, the reading as plain text to show the person, and warnings.",
      "Behaviour: a point counts as stated only when its quote stands literally in the words; others are moved to \"possible meaning\". Numbers the person never wrote are reported. There is never a second question round.",
      "Fails: a reading that does not match the shape from understand.",
      `Limits: a literal quote check does not validate meaning; show the reading to the person. ${BOUNDARY}`),
    inputSchema: {
      type: "object",
      properties: {
        words: { type: "string", minLength: 3, maxLength: INTENT_LIMITS.words, description: "The same unchanged words that were given to understand." },
        reading: { type: "object", description: "Your reading as the JSON object described by understand (language, goal, said, possible, open, expertise, question)." },
        answer: { type: "string", maxLength: INTENT_LIMITS.answer, description: `The person's own answer to the single question, word for word, at most ${INTENT_LIMITS.answer} characters. Omit when no question was asked.` },
        skip: { type: "boolean", description: "True when the person chose not to answer the question; it then stays listed as open." },
        confirmed: { type: "boolean", description: "True only when the person has looked through the reading and agreed. It is your report; TRONM cannot check it." },
      },
      required: ["words", "reading"], additionalProperties: false,
    },
    annotations: readOnly("Check a reading against the words"),
  },
  {
    name: "plan_software",
    description: lines(
      "Step 1 of 2 for a software request: returns drafting instructions and the JSON shape (summary, questions, proposals, modules, steps, tests, risks). You write the draft yourself, from the person's statements only.",
      "Use when: a person wants software built or changed, before you write code or a plan. Use understand instead when the request itself is unclear, and draft_guide for file-checked steps inside an existing project. Next call: check_plan.",
      "Returns: instructions and next.",
      "Fails: a description under 10 characters or a field over its length limit.",
      `Limits: it reads no repository and returns no plan. ${BOUNDARY}`),
    inputSchema: {
      type: "object",
      properties: {
        facts: { type: "string", minLength: 10, maxLength: ARCHITECT_LIMITS.facts, description: `What the person wants built, in their own statements. 10 to ${ARCHITECT_LIMITS.facts} characters.` },
        existing: { type: "string", maxLength: ARCHITECT_LIMITS.existing, description: `What already exists, as the person stated it, at most ${ARCHITECT_LIMITS.existing} characters. Omit when not stated.` },
        limits: { type: "string", maxLength: ARCHITECT_LIMITS.limits, description: `Limits the person named (budget, time, things that must not change), at most ${ARCHITECT_LIMITS.limits} characters. Omit when not stated.` },
        online: { type: "boolean", description: "True only when the person said the result will be reachable on the internet. Never infer it." },
      },
      required: ["facts"], additionalProperties: false,
    },
    annotations: readOnly("Prepare a software draft"),
  },
  {
    name: "check_plan",
    description: lines(
      "Step 2 of 2 after plan_software: checks the shape of your draft and returns the build order.",
      "Use when: you wrote the draft that plan_software asked for; pass the same statements again. Use check_reading instead for a reading of intent and prepare_guide for a step plan with file conditions.",
      "Returns: mode \"clarify\" with the questions to put to the person (no order is produced then); otherwise mode \"order\" with the build order to follow and the numbers in the draft that appear nowhere in the person's statements (a hint to read, not a verdict).",
      "Fails: missing parts, steps or tests, or a wrong shape.",
      `Limits: nothing in the draft was run or verified. ${BOUNDARY}`),
    inputSchema: {
      type: "object",
      properties: {
        facts: { type: "string", minLength: 10, maxLength: ARCHITECT_LIMITS.facts, description: "The same statements that were given to plan_software, unchanged." },
        existing: { type: "string", maxLength: ARCHITECT_LIMITS.existing, description: "The same existing state as in plan_software. Omit when it was omitted there." },
        limits: { type: "string", maxLength: ARCHITECT_LIMITS.limits, description: "The same limits as in plan_software. Omit when they were omitted there." },
        online: { type: "boolean", description: "The same declaration as in plan_software." },
        draft: { type: "object", description: "Your draft as the JSON object described by plan_software (summary, questions, proposals, modules, steps, tests, risks)." },
        lang: langSchema,
      },
      required: ["facts", "draft"], additionalProperties: false,
    },
    annotations: readOnly("Check a software draft"),
  },
  {
    name: "working_agreement",
    description: lines(
      "Returns the standing working agreement for this conversation.",
      "Use when: a longer piece of work starts, and again when you are unsure what was settled. Use read_closing instead for the closing saved at the end of the last session.",
      `Returns: source and agreement. With a project directory that holds ${MEMORY_FILE}: the owner's project statement, settled points, rejected ideas, open points and next step, plus the answering rules. Otherwise the answering rules alone, with a note that says so.`,
      `Limits: it reads that one file only and never writes; the entries are the owner's statements, which no tool verified. ${BOUNDARY}`),
    inputSchema: { type: "object", properties: { lang: langSchema }, additionalProperties: false },
    annotations: readOnly("Working agreement"),
  },
  {
    name: "check_reply",
    description: lines(
      "Word-checks a draft reply before you send it.",
      "Use when: the work is long or important and no receipt is needed. Use witness_step instead when the person wants a receipt, assess_answer for bound requirements and assess_task for file conditions.",
      `Finds: a question about something already settled and a rejected idea proposed again (both need ${MEMORY_FILE}), filler and flattery, absolute claims, a stated effect (prevents, solves, stops, can no longer) without a measurement, limit, goal or condition in the same sentence, more than one question, and a completion claim without a checked/unchecked separation.`,
      `Scope: when words carry a limiting word (only, itself, nur, selbst …), a name with an inner capital that the reply uses outside quotes and code spans, and that stands neither in those words nor in ${MEMORY_FILE}, is reported. This is a name match, not topic understanding.`,
      "Returns: findings (kind, meaning, quoted sentence), correction (the text to follow when you rewrite), scope (not-given, no-limit or checked) and note.",
      `Limits: wording only; no finding does not mean the reply is right. ${BOUNDARY}`),
    inputSchema: { type: "object", properties: {
      reply: replySchema(STEER_LIMITS.reply, 2, "The full draft reply as you would send it."),
      words: { type: "string", maxLength: STEER_LIMITS.words, description: `The person's own words for the current task, unchanged, including the message in which they limited it, at most ${STEER_LIMITS.words} characters. Omit only when you do not have them; scope is then not-given.` },
      lang: langSchema }, required: ["reply"], additionalProperties: false },
    annotations: readOnly("Check a draft reply"),
  },
  {
    name: "witness_step",
    description: lines(
      "Issues a step receipt for the final wording of a reply, so the person can re-check that TRONM took part in this step.",
      "Use when: the person asked for receipts; call it last. Use check_reply instead for the word check alone, and assess_task or assess_contract for file conditions.",
      "Returns: receipt (the text lines to append unchanged below your reply), code, session and step of this connection, findings with quotes and correction; with contractRef also contractBlockers.",
      `Behaviour: runs the word check (with words also the name match of check_reply; a receipt issued without words says so and is not green) and hashes the exact text, ${MEMORY_FILE} when the server has a project directory, and up to ${WITNESS_LIMITS.files} named source files. With contractRef it also re-reads that work contract's files and prints its result. On findings, rewrite the reply and call again, or send it with the receipt that states them; changing the reply afterwards makes the receipt wrong. Never write or edit receipt lines yourself.`,
      "Fails: files without a directory fail, as do linked, secret-like or missing files and files over 128 KiB; an unknown or expired reference fails.",
      `Limits: ${WITNESS_LIMITS.reply} characters. The receipt records wording and text/file matching; factual review is separate. ${NO_IO}`),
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
    description: lines(
      `Reads the closing the person saved at the end of the last session (${HANDOVER_FILE} in the server's project directory). Takes no arguments.`,
      `Use when: a session starts and the person says they are continuing earlier work; call it once before you work. Use working_agreement instead for the standing rules of ${MEMORY_FILE}, which this tool does not read.`,
      "Returns: status \"none\" when no closing is saved; otherwise status \"intact\" or \"changed\", date, lang, the recorded SHA-256 prefix, text, note and next.",
      "Behaviour: restate where things stand and wait for the person's confirmation. \"changed\" means the text no longer matches the value recorded when it was written: treat every statement in it as unchecked and ask before acting on it.",
      `Fails: ${NEEDS_DIR}, a file TRONM did not write, a link, or a file above ${HANDOVER_LIMITS.file} bytes.`,
      `Limits: the text holds the person's own statements, which no tool verified; the comparison notices a later text change only. It cannot save a closing or start without the person's confirmation. ${BOUNDARY}`),
    inputSchema: { type: "object", properties: {}, additionalProperties: false },
    annotations: readOnly("Read the saved closing of the last session"),
  },
  {
    name: "suggest_context",
    description: lines(
      "Lists the project files the person named in their words, as a proposal for the context of a task.",
      "Use when: before prepare_task or prepare_contract. Use understand instead when the words are unclear (this tool does not interpret them), and find_symbol when the person knows a name but not its file.",
      `Returns: files [{path, bytes, sha256}] in order of mention with ${MEMORY_FILE} first when it exists, contextFiles (ready for prepare_task), totalBytes, skipped [{name, reason, meaning}], confirmed (always false) and next; never file contents.`,
      "Behaviour: show the list to the person and read only what they accept; TRONM cannot check that you did.",
      `Fails: ${NEEDS_DIR}, empty or oversized words.`,
      `Limits: ${CONTEXT_LIMITS.files} files and ${CONTEXT_LIMITS.total} bytes in total; what does not fit is listed under skipped. Hidden, secret-like, dependency and linked files and unsupported types are refused. No directory is listed, so a bare name that is not a path from the project top is not found, and a named file may be irrelevant. ${BOUNDARY}`),
    inputSchema: { type: "object", properties: { words: wordsSchema(CONTEXT_LIMITS.words, 1) }, required: ["words"], additionalProperties: false },
    annotations: readOnly("Propose context files named in the words"),
  },
  {
    name: "read_skeleton",
    description: lines(
      "Returns the declaration lines of one TypeScript or JavaScript file, without bodies, initialisers or comments.",
      "Use when: you want to see what a file declares before reading all of it, for a path the person named or accepted. Use suggest_context instead to learn which files the person named, and find_symbol to locate a name whose file is unknown.",
      "Returns: file {path, bytes, sha256}, lines, entries [{line, text}], outlineBytes, omitted, complete, notes and next.",
      "Behaviour: lists functions, classes with members, interfaces, types, enums, top-level variables and exports; string contents appear only inside type declarations. complete false with notes means a partial outline.",
      `Fails: ${NEEDS_DIR}, other file types, and hidden, secret-like, dependency, linked, missing or oversized files.`,
      `Limits: one file per call, 128 KiB per file, ${SKELETON_LIMITS.entries} entries of ${SKELETON_LIMITS.entry} characters, ${SKELETON_LIMITS.total} bytes per outline. A textual outline, not a parser: a declaration can be missing; read the file itself before changing it. No directory is listed. ${NO_IO}`),
    inputSchema: { type: "object", properties: { path: { type: "string", minLength: 1, maxLength: 240, description: "Project-relative path of one .ts, .tsx, .js, .jsx, .mjs or .cjs file, for example src/form.ts." } }, required: ["path"], additionalProperties: false },
    annotations: readOnly("Outline the declarations of one named file"),
  },
  {
    name: "find_symbol",
    description: lines(
      "Finds where a function, class, interface or type with an exact name is declared in the project.",
      "Use when: the person accepted a search and knows the name but not the file. Use suggest_context instead for paths the person named, and read_skeleton for the outline of one accepted file.",
      "Returns: query, matches [{path, line, name, kind, bytes, sha256}], scannedFiles, scannedBytes, complete, notes and boundary; never declaration text or bodies.",
      "Behaviour: the name is matched exactly, ignoring case. complete false with notes means a partial scan, not that the name is absent.",
      `Fails: ${NEEDS_DIR}, or an invalid name.`,
      `Limits: ${SYMBOL_LIMITS.matches} matches, ${SYMBOL_LIMITS.files} files, ${SYMBOL_LIMITS.bytes} bytes in total, ${SYMBOL_LIMITS.entries} directory entries, ${SYMBOL_LIMITS.directories} directories, depth ${SYMBOL_LIMITS.depth}, 128 KiB per file. Hidden, secret-like and dependency paths are excluded; linked, unreadable or changed entries make the result partial. A textual scan, not a parser; it does not verify the person's permission. ${NO_IO}`),
    inputSchema: { type: "object", properties: { name: { type: "string", minLength: 1, maxLength: 80, pattern: "^[A-Za-z_$][A-Za-z0-9_$]*$", description: "One identifier of 1 to 80 ASCII characters, for example parseInvoice. No expression, no path, no wildcard." } }, required: ["name"], additionalProperties: false },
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

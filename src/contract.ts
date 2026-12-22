/** Work contract: binds scope, the files that may change and the files that must stay, before edits, plus names and hashes of the other project files. Read-only; it cannot block another tool's write. */
import { lstat } from "node:fs/promises";
import { join } from "node:path";
import { createHash, randomUUID } from "node:crypto";
import { Checkpoints, CHECKPOINT_LIMITS, checkedPath, parseTask, projectRoot, readSource, type TaskSpec } from "./checkpoint";
import { AnswerGates, parseAnswerPlan, parseAnswerSubmission, type AnswerPlan } from "./answer-gate";
import { buildUnderstanding, validateReading, readingWarnings, type IntentModel } from "./intent";
import type { Memory } from "./memory";
import type { Lang } from "./steer";
import { leftoverName, INVENTORY_BOUNDARY, INVENTORY_LIMITS, compareInventory, parseInventory, takeInventory, type Inventory } from "./inventory";

export const CONTRACT_FORMAT = "tronm-contract-5";
const FORMATS: Record<string, string> = { "tronm-contract-1": "tronm-contract-snapshot-1", "tronm-contract-2": "tronm-contract-snapshot-2", "tronm-contract-3": "tronm-contract-snapshot-3", "tronm-contract-4": "tronm-contract-snapshot-4", "tronm-contract-5": "tronm-contract-snapshot-5" };
/** Formats whose snapshot carries an inventory, with the inventory reading each one was bound with. */
const INVENTORY_VERSION: Record<string, 1 | 2> = { "tronm-contract-3": 1, "tronm-contract-4": 2, "tronm-contract-5": 2 };
export const CONTRACT_LIMITS = { paths: 12, sessions: 16, lifetime: CHECKPOINT_LIMITS.lifetime, reply: 48_000, reason: 500 } as const;
/** What a re-bound snapshot says about the one it replaces. A statement by whoever bound it; TRONM keeps no earlier snapshot. */
export const REBIND_BOUNDARY = "From format 5 a snapshot may name the snapshot it replaces, the reason given and the files that became changeable or lost protection. The earlier snapshot was read and matched its own code at that moment; TRONM does not keep it. The reason is the caller's text and was not checked, and a contract bound without this reference is not noticed.";
export const CONTRACT_BOUNDARY = `Named files are observed by hash and declared literal conditions. ${INVENTORY_BOUNDARY} Snapshots bound before format 3 observe the named files only; no write is blocked, and no command, test or browser is run. A snapshot bound in format 3 is compared the way it was bound: dependency directories are not seen and operating-system and editor files count. A file condition that is met only inside a comment of a TypeScript or JavaScript file does not pass. A snapshot code is an unkeyed hash anyone can recompute, not a signature, and a contract bound after an edit takes the edited state as its start: the time of binding is shown for that reason. Meaning, truth and whole-task completion are not established.`;
export interface ContractReview { reading: IntentModel; confirmed: true; answerPlan: AnswerPlan }
export interface ContractSpec { task: TaskSpec; mayChange: string[]; mustStay: string[]; review?: ContractReview }
export interface Observed { path: string; sha256: string | null }
/** The snapshot this one replaces: its code, id and time, the reason given, and what the new contract opens that the old one did not. */
export interface Rebind { snapshotCode: string; contractId: string; boundAt: string; reason: string; released: string[]; unprotected: string[] }
export interface Snapshot { format: string; contractId: string; boundAt: string; spec: ContractSpec; protectedFiles: Observed[]; changeable: Observed[]; inventory?: Inventory; previous?: Rebind; snapshotCode: string }
export interface Lesson { reason: string; proposedRule: string; command: string }

const record = (v: unknown): v is Record<string, unknown> => !!v && typeof v === "object" && !Array.isArray(v);
const only = (v: Record<string, unknown>, keys: string[]) => { if (Object.keys(v).some(k => !keys.includes(k))) throw new Error("Unknown contract field."); };
const paths = (v: unknown, min: number): string[] => {
  if (!Array.isArray(v) || v.length < min || v.length > CONTRACT_LIMITS.paths) throw new Error("Invalid or excessive contract file list.");
  const out = v.map(checkedPath);
  if (new Set(out).size !== out.length) throw new Error("Contract file lists must name distinct files.");
  return out;
};
/** Stable text for hashing: object keys sorted at every depth. */
function canonical(v: unknown): string {
  if (Array.isArray(v)) return `[${v.map(canonical).join(",")}]`;
  if (record(v)) return `{${Object.keys(v).sort().map(k => `${JSON.stringify(k)}:${canonical(v[k])}`).join(",")}}`;
  return JSON.stringify(v);
}
const digest = (domain: string, v: unknown) => createHash("sha256").update(`${domain}\n${canonical(v)}`).digest("hex");

export function parseContract(input: unknown): ContractSpec {
  if (!record(input)) throw new Error("Contract must be an object.");
  only(input, ["task", "mayChange", "mustStay", "review"]);
  const task = parseTask(input["task"]);
  const mayChange = paths(input["mayChange"], 1), mustStay = paths(input["mustStay"] ?? [], 0);
  if (mustStay.some(p => mayChange.includes(p))) throw new Error("A file cannot be both changeable and protected.");
  // A condition on a file outside both lists would let work happen where the contract does not look.
  const named = new Set([...mayChange, ...mustStay, ...task.contextFiles]);
  if (task.conditions.some(c => !named.has(c.path))) throw new Error("Every condition file must be named as changeable, protected or context.");
  let review: ContractReview | undefined;
  if (input["review"] !== undefined) {
    const r = input["review"];
    if (!record(r)) throw new Error("Invalid contract review.");
    only(r, ["reading", "confirmed", "answerPlan"]);
    if (JSON.stringify(r).length > 24_000) throw new Error("Excessive contract review.");
    const reading = validateReading(r["reading"]), answerPlan = parseAnswerPlan(r["answerPlan"]);
    const understanding = buildUnderstanding(task.words, reading);
    if (r["confirmed"] !== true || understanding.question || !understanding.said.length || readingWarnings(understanding).length) throw new Error("Reading needs confirmation, literal support and no unresolved question.");
    if (answerPlan.words !== task.words) throw new Error("Answer plan must bind the same original words.");
    review = { reading, confirmed: true, answerPlan };
  }
  return { task, mayChange, mustStay, ...(review ? { review } : {}) };
}
/** Context files the contract does not release for change count as protected. */
export const protectedPaths = (spec: ContractSpec): string[] => [...new Set([...spec.mustStay, ...spec.task.contextFiles.filter(p => !spec.mayChange.includes(p))])];

async function observe(root: string, path: string): Promise<Observed> {
  try { return { path, sha256: (await readSource(root, path)).receipt.sha256 }; }
  catch (error) {
    // Only a file that does not exist yet counts as absent; links, oversize and unreadable parents stay errors.
    try { await lstat(join(root, path)); } catch (e) { if ((e as NodeJS.ErrnoException).code === "ENOENT") return { path, sha256: null }; }
    throw error;
  }
}
const code = (s: Omit<Snapshot, "snapshotCode">) => digest(FORMATS[s.format] as string, s);
const reasonText = (v: unknown): string => {
  if (typeof v !== "string" || !v.trim() || v.trim().length > CONTRACT_LIMITS.reason) throw new Error(`A re-bound contract needs a reason of at most ${CONTRACT_LIMITS.reason} characters.`);
  return v.trim();
};
/** What the new contract opens that the earlier one did not: files newly released, and files that were protected and no longer are. */
const widening = (before: ContractSpec, after: ContractSpec) => ({
  released: after.mayChange.filter(p => !before.mayChange.includes(p)),
  unprotected: protectedPaths(before).filter(p => !protectedPaths(after).includes(p)),
});

export async function bindContract(directory: string, input: unknown, now: () => number = Date.now, replaces?: { snapshot: unknown; reason: unknown }): Promise<Snapshot> {
  const spec = parseContract(input), root = await projectRoot(directory);
  let previous: Rebind | undefined;
  if (replaces) {
    // The earlier snapshot must still match its own code; a changed one cannot be named as the predecessor.
    const before = parseSnapshot(replaces.snapshot), reason = reasonText(replaces.reason);
    if (Date.parse(before.boundAt) > now()) throw new Error("The earlier snapshot is dated after this binding.");
    previous = { snapshotCode: before.snapshotCode, contractId: before.contractId, boundAt: before.boundAt, reason, ...widening(before.spec, spec) };
  }
  const protectedFiles: Observed[] = [];
  for (const path of protectedPaths(spec)) {
    const seen = await observe(root, path);
    if (seen.sha256 === null) throw new Error(`Protected file does not exist: ${path}`);
    protectedFiles.push(seen);
  }
  const changeable: Observed[] = [];
  for (const path of spec.mayChange) changeable.push(await observe(root, path));
  // Read last, so that it is the state the work starts from.
  const inventory = await takeInventory(root);
  const base = { format: CONTRACT_FORMAT, contractId: digest("tronm-contract-spec-1", spec), boundAt: new Date(now()).toISOString(), spec, protectedFiles, changeable, inventory, ...(previous ? { previous } : {}) };
  return { ...base, snapshotCode: code(base) };
}
export function parseSnapshot(input: unknown): Snapshot {
  if (!record(input)) throw new Error("Snapshot must be an object.");
  only(input, ["format", "contractId", "boundAt", "spec", "protectedFiles", "changeable", "inventory", "previous", "snapshotCode"]);
  const format = input["format"];
  if (typeof format !== "string" || !Object.hasOwn(FORMATS, format)) throw new Error("Unknown snapshot format.");
  // The inventory belongs to format 3 and later: older snapshots keep their fields and their code.
  if (Object.hasOwn(INVENTORY_VERSION, format) !== (input["inventory"] !== undefined)) throw new Error("Snapshot inventory does not match its format.");
  const spec = parseContract(input["spec"]);
  if (input["format"] === "tronm-contract-1" && spec.review) throw new Error("Legacy snapshot cannot carry review fields.");
  const seen = (v: unknown, expected: string[]): Observed[] => {
    if (!Array.isArray(v) || v.length !== expected.length) throw new Error("Snapshot file list does not match the contract.");
    return v.map((entry, i) => {
      if (!record(entry)) throw new Error("Invalid snapshot entry.");
      only(entry, ["path", "sha256"]);
      const sha = entry["sha256"];
      if (entry["path"] !== expected[i] || !(sha === null || (typeof sha === "string" && /^[0-9a-f]{64}$/.test(sha)))) throw new Error("Snapshot file list does not match the contract.");
      return { path: expected[i] as string, sha256: sha };
    });
  };
  const boundAt = input["boundAt"];
  if (typeof boundAt !== "string" || Number.isNaN(Date.parse(boundAt))) throw new Error("Invalid snapshot time.");
  // The reference to an earlier snapshot belongs to format 5 and later; it is optional there.
  let previous: Rebind | undefined;
  if (input["previous"] !== undefined) {
    const p = input["previous"];
    if (format !== "tronm-contract-5" || !record(p)) throw new Error("Snapshot reference to an earlier snapshot does not match its format.");
    only(p, ["snapshotCode", "contractId", "boundAt", "reason", "released", "unprotected"]);
    const hex = (v: unknown): string => { if (typeof v !== "string" || !/^[0-9a-f]{64}$/.test(v)) throw new Error("Invalid reference to an earlier snapshot."); return v; };
    const list = (v: unknown): string[] => { if (!Array.isArray(v) || v.length > CONTRACT_LIMITS.paths * 2) throw new Error("Invalid reference to an earlier snapshot."); return v.map(checkedPath); };
    const at = p["boundAt"];
    if (typeof at !== "string" || Number.isNaN(Date.parse(at)) || p["reason"] !== reasonText(p["reason"])) throw new Error("Invalid reference to an earlier snapshot.");
    previous = { snapshotCode: hex(p["snapshotCode"]), contractId: hex(p["contractId"]), boundAt: at, reason: p["reason"] as string, released: list(p["released"]), unprotected: list(p["unprotected"]) };
    // A file listed as newly released must be released here, and one listed as no longer protected must not be protected here.
    if (previous.released.some(f => !spec.mayChange.includes(f)) || previous.unprotected.some(f => protectedPaths(spec).includes(f))) throw new Error("Invalid reference to an earlier snapshot.");
  }
  const base = { format, contractId: digest("tronm-contract-spec-1", spec), boundAt, spec, protectedFiles: seen(input["protectedFiles"], protectedPaths(spec)), changeable: seen(input["changeable"], spec.mayChange), ...(input["inventory"] === undefined ? {} : { inventory: parseInventory(input["inventory"]) }), ...(previous ? { previous } : {}) };
  if (base.protectedFiles.some(p => p.sha256 === null)) throw new Error("Snapshot file list does not match the contract.");
  if (input["contractId"] !== base.contractId || input["snapshotCode"] !== code(base)) throw new Error("Snapshot does not match its own code; it was changed after binding.");
  return { ...base, snapshotCode: code(base) };
}

const RULES = {
  de: { protected: (p: string) => `Dateien ausserhalb des vereinbarten Bereichs nicht ändern (${p}).`, condition: (id: string) => `Vor einer Abschlussmeldung die vereinbarte Dateibedingung ${id} am aktuellen Stand prüfen.`, wording: (k: string) => `Keine Aussage der Art ${k} ohne genannte Messung abgeben.`, runtime: "Vereinbarte Laufzeitprüfungen ausführen und ihr Ergebnis nennen, bevor ein Abschluss gemeldet wird.", idle: "Keine Arbeit als erledigt melden, solange keine der freigegebenen Dateien geändert wurde.", unnamed: "Keine Datei anlegen, ändern oder entfernen, die im Arbeitsvertrag nicht genannt ist." },
  en: { protected: (p: string) => `Do not change files outside the agreed area (${p}).`, condition: (id: string) => `Check the agreed file condition ${id} on the current state before reporting completion.`, wording: (k: string) => `Make no statement of the kind ${k} without naming a measurement.`, runtime: "Run the agreed runtime checks and state their result before reporting completion.", idle: "Do not report work as done while none of the released files has changed.", unnamed: "Do not create, change or remove a file the work contract does not name." },
} as const;
/** Added to a hold reason when the file carries a name operating systems and editors leave behind. A note for the person, never a reason to pass. */
const LEFTOVER_NOTE = " (a name operating systems and editors leave behind; the content was not judged)";
const STATUS_DE: Record<string, string> = { changed: "geändert", removed: "entfernt", unreadable: "nicht lesbar", created: "neu angelegt" };
const BLOCKER_DE: readonly (readonly [RegExp, (m: RegExpMatchArray) => string])[] = [
  [/^Bound answer review was not submitted\.$/, () => "Die gebundene Antwortprüfung wurde nicht eingereicht."],
  [/^Answer review: (.+)$/, m => `Antwortprüfung: ${m[1]}`],
  [/^Protected file (changed|removed|unreadable): (.+)$/, m => `Geschützte Datei ${STATUS_DE[m[1] as string]}: ${m[2]}`],
  [/^Unnamed file (changed|removed|created): (.+) \(a name operating systems and editors leave behind; the content was not judged\)$/, m => `Nicht genannte Datei ${STATUS_DE[m[1] as string]}: ${m[2]} (Name, wie ihn Betriebssysteme und Editoren hinterlassen; der Inhalt wurde nicht beurteilt)`],
  [/^Unnamed file (changed|removed|created): (.+)$/, m => `Nicht genannte Datei ${STATUS_DE[m[1] as string]}: ${m[2]}`],
  [/^(\d+) further unnamed files differ\.$/, m => `${m[1]} weitere nicht genannte Dateien weichen ab.`],
  [/^Changeable file unreadable: (.+)$/, m => `Freigegebene Datei nicht lesbar: ${m[1]}`],
  [/^Completion claimed, but no released file differs from the bound state\.$/, () => "Abschluss gemeldet, aber keine freigegebene Datei weicht vom gebundenen Stand ab."],
  [/^Context or condition files could not be read for the condition check\.$/, () => "Kontext- oder Bedingungsdateien waren für die Bedingungsprüfung nicht lesbar."],
  [/^Source unreadable: (.+)$/, m => `Quelle nicht lesbar: ${m[1]}`],
  [/^File condition not passed: (.+)$/, m => `Dateibedingung nicht erfüllt: ${m[1]}`],
  [/^Wording needs review: (.+)$/, m => `Wortbefund in der Antwort: ${m[1]}`],
  [/^Whole-task completion is not supported by literal file checks\.$/, () => "Ein Abschluss der ganzen Aufgabe lässt sich mit wörtlichen Dateiprüfungen nicht belegen."],
  [/^Declared runtime checks were not executed by TRONM\.$/, () => "Die vereinbarten Laufzeitprüfungen hat TRONM nicht ausgeführt."],
];
/** Display wording for one hold reason. `blockers` stays the stable English list that reports and tests compare; this only renders it, and a reason it does not know passes through unchanged. */
export function blockerText(blocker: string, lang: Lang): string {
  if (lang !== "de") return blocker;
  for (const [pattern, render] of BLOCKER_DE) { const m = blocker.match(pattern); if (m) return render(m); }
  return blocker;
}
const lesson = (reason: string, rule: string): Lesson => ({ reason, proposedRule: rule, command: `tronm memory add rule "${rule.replace(/["\\$`]/g, "")}" --dir <project> --write` });

export async function assessContract(directory: string, snapshotInput: unknown, reply: string, claimsComplete: boolean, memory: Memory | null, lang: Lang, answerInput?: unknown) {
  const snapshot = parseSnapshot(snapshotInput);
  if (typeof reply !== "string" || !reply.trim() || reply.length > CONTRACT_LIMITS.reply) throw new Error("Invalid or excessive reply.");
  const root = await projectRoot(directory), rules = RULES[lang], blockers: string[] = [], lessons: Lesson[] = [];
  const protectedFiles = [];
  for (const before of snapshot.protectedFiles) {
    let now: string | null = null, status = "unchanged";
    try { now = (await observe(root, before.path)).sha256; } catch { status = "unreadable"; }
    if (status !== "unreadable" && now !== before.sha256) status = now === null ? "removed" : "changed";
    if (status !== "unchanged") { blockers.push(`Protected file ${status}: ${before.path}`); lessons.push(lesson(`Protected file ${status}: ${before.path}`, rules.protected(before.path))); }
    protectedFiles.push({ path: before.path, status, before: before.sha256, now });
  }
  const changeable = [];
  for (const before of snapshot.changeable) {
    let now: string | null = null, status = "unchanged";
    try { now = (await observe(root, before.path)).sha256; } catch { status = "unreadable"; blockers.push(`Changeable file unreadable: ${before.path}`); }
    if (status !== "unreadable" && now !== before.sha256) status = before.sha256 === null ? "created" : now === null ? "removed" : "changed";
    changeable.push({ path: before.path, status, before: before.sha256, now });
  }
  // Files nobody named: compared with the reading taken at binding. Snapshots before format 3 carry none.
  let unnamedFiles: { observed: boolean; complete: boolean; notes: string[]; total: number; listed: ReturnType<typeof compareInventory> } = { observed: false, complete: false, notes: ["Snapshot bound before format 3: files nobody named were not observed."], total: 0, listed: [] };
  if (snapshot.inventory) {
    const current = await takeInventory(root, INVENTORY_VERSION[snapshot.format] ?? 2), differing = compareInventory(snapshot.inventory, current, new Set([...snapshot.spec.mayChange, ...protectedPaths(snapshot.spec)]));
    const listed = differing.slice(0, INVENTORY_LIMITS.listed);
    for (const file of listed) blockers.push(`Unnamed file ${file.status}: ${file.path}${leftoverName(file.path) ? LEFTOVER_NOTE : ""}`);
    if (differing.length > listed.length) blockers.push(`${differing.length - listed.length} further unnamed files differ.`);
    if (differing.length) lessons.push(lesson(`Unnamed files differ: ${differing.length}`, rules.unnamed));
    unnamedFiles = { observed: true, complete: snapshot.inventory.complete && current.complete, notes: [...new Set([...snapshot.inventory.notes, ...current.notes])], total: differing.length, listed };
  }
  const touched = changeable.filter(c => c.status === "created" || c.status === "changed" || c.status === "removed").length;
  if (claimsComplete && !touched) { blockers.push("Completion claimed, but no released file differs from the bound state."); lessons.push(lesson("Completion claimed without a change", rules.idle)); }
  // Conditions, wording and declared runtime checks reuse the task checkpoint on the current state.
  const gate = new Checkpoints();
  let report: Awaited<ReturnType<Checkpoints["assess"]>> | null = null;
  try { const prepared = await gate.prepare(root, snapshot.spec.task); report = await gate.assess(root, prepared.taskId, reply, claimsComplete, memory, lang); }
  catch { blockers.push("Context or condition files could not be read for the condition check."); }
  if (report) {
    blockers.push(...report.blockers);
    for (const c of report.checks) if (c.status !== "passed") lessons.push(lesson(`File condition ${c.status}: ${c.id}`, rules.condition(c.id)));
    for (const kind of new Set(report.wording.map(f => f.kind))) lessons.push(lesson(`Wording finding: ${kind}`, rules.wording(kind)));
    if (report.pending.length) lessons.push(lesson("Declared runtime checks were not run by TRONM", rules.runtime));
  }
  let answerReview: Awaited<ReturnType<AnswerGates["assess"]>> | null = null;
  const review = snapshot.spec.review;
  if (review) {
    if (answerInput === undefined) blockers.push("Bound answer review was not submitted.");
    else {
      const submission = parseAnswerSubmission(answerInput);
      if (submission.reply !== reply) throw new Error("Answer submission must match the contract reply exactly.");
      const named = new Set([...snapshot.spec.mayChange, ...protectedPaths(snapshot.spec)]);
      if (submission.claims.some(c => c.source && !named.has(c.source.path))) throw new Error("Every answer source must be named in the bound contract.");
      const answers = new AnswerGates();
      const prepared = await answers.prepare(root, review.answerPlan);
      answerReview = await answers.assess(root, prepared.answerId, submission, lang);
      blockers.push(...answerReview.blockers.map(b => `Answer review: ${b}`));
    }
  } else if (answerInput !== undefined) throw new Error("No answer review was bound before work.");
  return {
    reviewBinding: review ? { readingCode: digest("tronm-contract-reading-2", review.reading), answerPlanCode: digest("tronm-contract-answer-plan-2", review.answerPlan), confirmation: "caller-reported" } : null,
    answerReview, truthCertified: false, wholeAnswerCertified: false,
    contractId: snapshot.contractId, snapshotCode: snapshot.snapshotCode, boundAt: snapshot.boundAt,
    replaces: snapshot.previous ? { ...snapshot.previous, note: REBIND_BOUNDARY } : null,
    status: blockers.length ? "hold" : "contract-conditions-passed", releaseAsCompleted: false,
    originalWords: snapshot.spec.task.words, scopeQuote: snapshot.spec.task.scopeQuote,
    protectedFiles, changeable, unnamedFiles, checks: report?.checks ?? [], pending: report?.pending ?? [], wording: report?.wording ?? [], blockers,
    lessons, lessonNote: "Proposals only. TRONM.md holds the owner's own statements; nothing is written unless the owner runs the command.",
    draftReply: reply, boundary: CONTRACT_BOUNDARY,
  };
}

/** Per-client RAM registry for the AI connection: the snapshot stays with TRONM, not with the caller. */
export class Contracts {
  private sessions = new Map<string, { snapshot: Snapshot; root: string; expires: number }>();
  constructor(private now: () => number = Date.now) {}
  private purge() { for (const [id, s] of this.sessions) if (s.expires <= this.now()) this.sessions.delete(id); }
  async prepare(directory: string, input: unknown) {
    this.purge();
    if (this.sessions.size >= CONTRACT_LIMITS.sessions) throw new Error("Too many live contracts; finish one or wait for expiry.");
    const snapshot = await bindContract(directory, input, this.now), root = await projectRoot(directory), contractRef = randomUUID();
    this.sessions.set(contractRef, { snapshot, root, expires: this.now() + CONTRACT_LIMITS.lifetime });
    return { contractRef, contractId: snapshot.contractId, snapshotCode: snapshot.snapshotCode, boundAt: snapshot.boundAt, originalWords: snapshot.spec.task.words, scopeQuote: snapshot.spec.task.scopeQuote, mayChange: snapshot.changeable, protectedFiles: snapshot.protectedFiles, unnamedFiles: { observedFiles: snapshot.inventory?.entries.length ?? 0, complete: snapshot.inventory?.complete ?? false, notes: snapshot.inventory?.notes ?? [] }, runtimeChecks: snapshot.spec.task.runtimeChecks, note: "Scope, file lists and conditions are caller-supplied, not a verified reading of the person's intent. No file content returned.", boundary: CONTRACT_BOUNDARY };
  }
  async assess(directory: string, contractRef: string, reply: string, claimsComplete: boolean, memory: Memory | null, lang: Lang, answerInput?: unknown) {
    this.purge();
    const session = this.sessions.get(contractRef);
    if (!session) throw new Error("Unknown or expired contract reference.");
    if (await projectRoot(directory) !== session.root) throw new Error("Contract belongs to a different project directory.");
    return assessContract(directory, session.snapshot, reply, claimsComplete, memory, lang, answerInput);
  }
}

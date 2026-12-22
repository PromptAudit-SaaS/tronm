/** Task-scoped, read-only evidence. Exact file conditions are measured here; neither their sufficiency nor a reply's meaning is certified. */
import { open, lstat, realpath } from "node:fs/promises";
import { constants } from "node:fs";
import { resolve, join, parse } from "node:path";
import { homedir } from "node:os";
import { createHash, randomUUID } from "node:crypto";
import type { Memory } from "./memory";
import { STEER_LIMITS, checkDrift, type Lang } from "./steer";
import { maskSource } from "./skeleton";

export const CHECKPOINT_LIMITS = { words: 12_000, paths: 12, conditions: 20, bytes: 131_072, sessions: 32, lifetime: 30 * 60_000 } as const;
export const CHECKPOINT_BOUNDARY = "Only declared literal file conditions were checked. No code, test script or browser was executed; no semantic correctness, security, whole-project completion or AI compliance is established.";
const SCRIPT = /\.(?:[cm]?[jt]s|[jt]sx)$/i;
/** The text with comments blanked, strings kept. Unchanged when the textual scan did not end cleanly, so that an odd file is never held for it. */
function withoutComments(text: string): string {
  const masked = maskSource(text);
  if (!masked.clean || masked.code.length !== text.length) return text;
  let out = "";
  for (let i = 0; i < text.length; i++) out += masked.code[i] === " " && !/\s/.test(text[i] as string) ? " " : text[i];
  return out;
}
export interface FileCondition { id: string; path: string; contains: string; present: boolean }
export interface TaskSpec { words: string; scopeQuote: string; contextFiles: string[]; conditions: FileCondition[]; runtimeChecks: string[] }
export interface FileReceipt { path: string; sha256: string; bytes: number }
export interface CheckpointSession { id: string; expires: number; spec: TaskSpec; root: string; before: FileReceipt[] }
const object = (v: unknown): v is Record<string, unknown> => v !== null && typeof v === "object" && !Array.isArray(v);
const text = (v: unknown, max: number): string => { if (typeof v !== "string" || !v.trim() || v.length > max) throw new Error("Invalid or excessive task text."); return v; };
const list = (v: unknown, max: number): unknown[] => { if (!Array.isArray(v) || v.length > max) throw new Error("Invalid or excessive task list."); return v; };
const keys = (v: Record<string, unknown>, allowed: string[]) => { if (Object.keys(v).some(k => !allowed.includes(k))) throw new Error("Unknown task field."); };

/** Reject traversal, linked parents, repositories and likely secret files before any content read. No directory listing. */
export function checkedPath(v: unknown): string {
  const path = text(v, 240);
  const parts = path.split("/");
  if (!/^[a-zA-Z0-9_./-]+$/.test(path) || parts.some(p => !p || p === "." || p === ".." || p.startsWith(".") || /^(?:node_modules|vendor|credentials|secrets)$/i.test(p)) || /(?:secret|credential|private[-_]?key|token|password)/i.test(path) || !/\.(?:ts|tsx|js|jsx|mjs|cjs|json|md|css|html|txt|ya?ml)$/.test(path)) throw new Error("File path is outside the supported source-file scope.");
  return path;
}
export function parseTask(v: unknown): TaskSpec {
  if (!object(v)) throw new Error("Task must be an object.");
  keys(v, ["words", "scopeQuote", "contextFiles", "conditions", "runtimeChecks"]);
  const words = text(v["words"], CHECKPOINT_LIMITS.words);
  const scopeQuote = text(v["scopeQuote"], 2_000);
  if (!words.includes(scopeQuote)) throw new Error("Scope quote is not in the original words.");
  const contextFiles = list(v["contextFiles"], CHECKPOINT_LIMITS.paths).map(checkedPath);
  if (!contextFiles.length || new Set(contextFiles).size !== contextFiles.length) throw new Error("Name distinct context files before work.");
  const conditions = list(v["conditions"], CHECKPOINT_LIMITS.conditions).map(value => {
    if (!object(value)) throw new Error("Invalid file condition.");
    keys(value, ["id", "path", "contains", "present"]);
    const id = text(value["id"], 64);
    if (!/^[a-zA-Z0-9_-]+$/.test(id) || typeof value["present"] !== "boolean") throw new Error("Invalid condition id or presence flag.");
    return { id, path: checkedPath(value["path"]), contains: text(value["contains"], 2_000), present: value["present"] };
  });
  if (!conditions.length || new Set(conditions.map(c => c.id)).size !== conditions.length) throw new Error("Name distinct file conditions.");
  const runtimeChecks = list(v["runtimeChecks"], 12).map(v => text(v, 500));
  return { words, scopeQuote, contextFiles, conditions, runtimeChecks };
}
export async function projectRoot(directory: string): Promise<string> {
  const root = resolve(directory);
  if (root === parse(root).root || root === resolve(homedir()) || (await realpath(root)) !== root || !(await lstat(root)).isDirectory()) throw new Error("Use an explicit, unlinked project directory, not home or filesystem root.");
  return root;
}
async function parents(root: string, path: string) {
  let current = root;
  for (const part of path.split("/").slice(0, -1)) {
    current = join(current, part);
    const stat = await lstat(current);
    if (!stat.isDirectory() || stat.isSymbolicLink()) throw new Error("Linked or invalid parent refused.");
  }
}
export async function readSource(root: string, path: string): Promise<{ receipt: FileReceipt; text: string }> {
  checkedPath(path);
  await parents(root, path);
  const filename = join(root, path);
  const before = await lstat(filename);
  if (before.isSymbolicLink() || !before.isFile() || before.size > CHECKPOINT_LIMITS.bytes) throw new Error("Linked, non-file or oversized source refused.");
  const handle = await open(filename, constants.O_RDONLY | (constants.O_NOFOLLOW ?? 0));
  try {
    const stat = await handle.stat();
    if (stat.ino !== before.ino || stat.dev !== before.dev || !stat.isFile()) throw new Error("Source changed before reading.");
    const buffer = Buffer.alloc(CHECKPOINT_LIMITS.bytes + 1);
    let length = 0;
    while (length < buffer.length) { const read = await handle.read(buffer, length, buffer.length - length, length); if (!read.bytesRead) break; length += read.bytesRead; }
    const after = await handle.stat();
    await parents(root, path);
    const named = await lstat(filename);
    if (length > CHECKPOINT_LIMITS.bytes || length !== stat.size || stat.size !== after.size || stat.mtimeMs !== after.mtimeMs || stat.ctimeMs !== after.ctimeMs || named.isSymbolicLink() || named.ino !== after.ino || named.dev !== after.dev || named.mtimeMs !== after.mtimeMs || named.size !== after.size) throw new Error("Source changed during reading.");
    const bytes = buffer.subarray(0, length);
    return { receipt: { path, bytes: length, sha256: createHash("sha256").update(bytes).digest("hex") }, text: new TextDecoder("utf-8", { fatal: true }).decode(bytes) };
  } finally { await handle.close(); }
}

/** Small per-client RAM registry. Nothing is persisted; expired references cannot be used. */
export class Checkpoints {
  private sessions = new Map<string, CheckpointSession>();
  constructor(private now: () => number = Date.now) {}
  private purge() { for (const [id, session] of this.sessions) if (session.expires <= this.now()) this.sessions.delete(id); }
  async prepare(directory: string, input: unknown) {
    this.purge();
    if (this.sessions.size >= CHECKPOINT_LIMITS.sessions) throw new Error("Too many live tasks; finish one or wait for expiry.");
    const spec = parseTask(input);
    const root = await projectRoot(directory);
    const before: FileReceipt[] = [];
    for (const path of spec.contextFiles) before.push((await readSource(root, path)).receipt);
    const id = randomUUID();
    if (this.sessions.size >= CHECKPOINT_LIMITS.sessions) throw new Error("Too many live tasks.");
    const session = { id, spec, root, before, expires: this.now() + CHECKPOINT_LIMITS.lifetime };
    this.sessions.set(id, session);
    return { taskId: id, originalWords: spec.words, scopeQuote: spec.scopeQuote, context: before, conditions: spec.conditions.map(c => ({ id: c.id, path: c.path, present: c.present })), runtimeChecks: spec.runtimeChecks, note: "Scope and conditions are caller-supplied, not a verified interpretation. Context receipts prove a file read, not that the AI understood it. No file content returned.", boundary: CHECKPOINT_BOUNDARY };
  }
  async assess(directory: string, taskId: string, reply: string, claimsComplete: boolean, memory: Memory | null, lang: Lang) {
    this.purge();
    const session = this.sessions.get(taskId);
    if (!session) throw new Error("Unknown or expired task reference.");
    text(reply, 48_000);
    const root = await projectRoot(directory);
    if (root !== session.root) throw new Error("Task belongs to a different project directory.");
    const sources = new Map<string, Awaited<ReturnType<typeof readSource>>>();
    const failures: string[] = [];
    for (const path of new Set([...session.spec.contextFiles, ...session.spec.conditions.map(c => c.path)])) {
      try { sources.set(path, await readSource(root, path)); } catch { failures.push(path); }
    }
    const checks = session.spec.conditions.map(c => {
      const source = sources.get(c.path);
      let status = source ? (source.text.includes(c.contains) === c.present ? "passed" : "failed") : "unreadable";
      // A required text that stands only inside a comment is not the code it was agreed to show. A condition that itself asks for a comment is left as it is.
      if (source && status === "passed" && c.present && SCRIPT.test(c.path) && withoutComments(c.contains) === c.contains && !withoutComments(source.text).includes(c.contains)) status = "comment-only";
      return { id: c.id, path: c.path, status, sha256: source?.receipt.sha256 ?? null };
    });
    // The bound original words also feed the name match against the person's limiting statement; words above its limit are not compared, and the report says so.
    const comparable = session.spec.words.length <= STEER_LIMITS.words;
    const drift = checkDrift(memory, reply, lang, comparable ? session.spec.words : undefined);
    const blockers = [...failures.map(p => `Source unreadable: ${p}`), ...checks.filter(c => c.status !== "passed").map(c => `File condition not passed: ${c.id}`), ...drift.findings.map(f => `Wording needs review: ${f.kind}`)];
    if (claimsComplete) blockers.push("Whole-task completion is not supported by literal file checks.");
    const pending = session.spec.runtimeChecks.map(check => ({ check, status: "not-run" }));
    if (pending.length) blockers.push("Declared runtime checks were not executed by TRONM.");
    return { taskId, status: blockers.length ? "hold" : "file-conditions-passed", releaseAsCompleted: false, originalWords: session.spec.words, scopeQuote: session.spec.scopeQuote, context: [...sources.values()].map(s => s.receipt), changedContext: session.before.filter(b => sources.get(b.path)?.receipt.sha256 !== b.sha256).map(b => b.path), checks, pending, blockers, wording: drift.findings, nameMatch: comparable ? drift.scope : "not-run-words-too-long", draftReply: reply, boundary: CHECKPOINT_BOUNDARY };
  }
}

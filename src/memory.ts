/** Project memory: one plain Markdown file (TRONM.md) holding the owner's own statements. Nothing here inspects the project. */
import { lstat, open, realpath, rename, unlink } from "node:fs/promises";
import { constants } from "node:fs";
import { homedir } from "node:os";
import { dirname, join, parse, resolve } from "node:path";
import { randomBytes } from "node:crypto";
import { readLocal } from "./ship";

export const MEMORY_FILE = "TRONM.md";
export const MEMORY_LIMITS = { file: 262_144, entry: 2_000, entries: 200 } as const;
const HEADER = "# TRONM project memory";
const MARKER = "<!-- tronm-memory v1 · These entries are the owner's own statements. No tool verified them. -->";

export const LIST_KINDS = ["rule", "decision", "rejected", "done", "open"] as const;
export type ListKind = (typeof LIST_KINDS)[number];
export type Kind = ListKind | "project" | "next";
export const KINDS: readonly Kind[] = ["project", ...LIST_KINDS, "next"];
const TITLE: Record<Kind, string> = {
  project: "Project",
  rule: "Rules (do not change)",
  decision: "Decisions",
  rejected: "Rejected ideas",
  done: "Done (owner's statement)",
  open: "Open",
  next: "Next step",
};
export interface Entry { date: string; text: string }
export interface Memory { project: string; next: string; lists: Record<ListKind, Entry[]> }
export const emptyMemory = (): Memory => ({ project: "", next: "", lists: { rule: [], decision: [], rejected: [], done: [], open: [] } });

const oneLine = (value: string) => value.replace(/\s+/g, " ").trim();
function entryText(value: string): string {
  const text = oneLine(value);
  if (!text) throw new Error("Entry is empty.");
  if (text.length > MEMORY_LIMITS.entry) throw new Error(`Entry exceeds ${MEMORY_LIMITS.entry} characters.`);
  return text;
}
const isDate = (value: string) => /^\d{4}-\d{2}-\d{2}$/.test(value);

export function serializeMemory(memory: Memory): string {
  const section = (kind: Kind) => {
    const body = kind === "project" ? memory.project : kind === "next" ? memory.next
      : memory.lists[kind].map(e => `- [${e.date}] ${e.text}`).join("\n");
    return `## ${TITLE[kind]}\n${body || "_none_"}`;
  };
  return `${[HEADER, MARKER, ...KINDS.map(section)].join("\n\n")}\n`;
}

/** Strict reader: a file with anything it does not recognise is refused rather than rewritten, so hand-written content is never dropped. */
export function parseMemory(source: string): Memory {
  if (new TextEncoder().encode(source).byteLength > MEMORY_LIMITS.file) throw new Error(`${MEMORY_FILE} exceeds ${MEMORY_LIMITS.file} bytes.`);
  const lines = source.replace(/\r\n/g, "\n").split("\n");
  if (lines[0]?.trim() !== HEADER) throw new Error(`${MEMORY_FILE} was not written by TRONM (heading missing). It was left untouched.`);
  const memory = emptyMemory();
  const byTitle = new Map(KINDS.map(kind => [TITLE[kind], kind] as const));
  let current: Kind | null = null;
  const refuse = (n: number) => new Error(`${MEMORY_FILE} line ${n} is not in TRONM's format. Edit that line by hand or move the file; it was left untouched.`);
  lines.slice(1).forEach((raw, index) => {
    const line = raw.trim();
    const n = index + 2;
    if (!line || line === "_none_" || line.startsWith("<!--")) return;
    if (line.startsWith("## ")) {
      const kind = byTitle.get(line.slice(3).trim());
      if (!kind) throw refuse(n);
      current = kind;
      return;
    }
    if (current === null) throw refuse(n);
    if (current === "project" || current === "next") {
      memory[current] = memory[current] ? `${memory[current]} ${oneLine(line)}` : oneLine(line);
      return;
    }
    const match = /^- \[(\d{4}-\d{2}-\d{2})\] (.+)$/.exec(line);
    if (!match) throw refuse(n);
    memory.lists[current].push({ date: match[1] ?? "", text: oneLine(match[2] ?? "") });
  });
  return memory;
}

/** Returns a changed copy. `project` and `next` are replaced; list kinds get a dated entry. */
export function addEntry(memory: Memory, kind: Kind, value: string, date: string): Memory {
  if (!isDate(date)) throw new Error("Date must be YYYY-MM-DD.");
  const text = entryText(value);
  if (kind === "project" || kind === "next") return { ...memory, [kind]: text };
  if (memory.lists[kind].length >= MEMORY_LIMITS.entries) throw new Error(`Too many entries under "${TITLE[kind]}"; tidy the file by hand first.`);
  return { ...memory, lists: { ...memory.lists, [kind]: [...memory.lists[kind], { date, text }] } };
}

/** Moves open entry `number` (1-based) to "done". It records the owner's statement; nothing is checked. */
export function closeOpen(memory: Memory, number: number, date: string): Memory {
  if (!isDate(date)) throw new Error("Date must be YYYY-MM-DD.");
  const entry = Number.isInteger(number) ? memory.lists.open[number - 1] : undefined;
  if (!entry) throw new Error(`There is no open entry number ${number}.`);
  return { ...memory, lists: { ...memory.lists, open: memory.lists.open.filter((_, i) => i !== number - 1), done: [...memory.lists.done, { date, text: entry.text }] } };
}

/** Re-entry text for a new AI session, so a project does not start from zero. */
export function memoryBrief(memory: Memory, date: string): string {
  const items = (kind: ListKind, empty: string) => memory.lists[kind].length ? memory.lists[kind].map(e => `- ${e.text} (${e.date})`).join("\n") : empty;
  return [
    `PROJECT RE-ENTRY · STATE OF ${date}`,
    "This state comes from my project memory. It repeats my own statements; no tool inspected the project for it, and things may have changed since.",
    `## 1. Project\n${memory.project || "Not stated."}`,
    `## 2. Rules – do not change\n${items("rule", "None stated. Ask before you rebuild existing parts.")}`,
    `## 3. Decisions made\n${items("decision", "None stated.")}`,
    `## 4. Rejected ideas – do not propose again\n${items("rejected", "None stated.")}`,
    `## 5. Done (my statement, not verified by you)\n${items("done", "Nothing stated as done.")}`,
    `## 6. Open\n${items("open", "Nothing stated as open.")}`,
    `## 7. Next step\n${memory.next || "Not stated. Ask me what the next step is."}`,
    `## 8. How you start
- Check the state first: read the current project as far as you have access and compare it with these statements. Name differences before you change anything. If you have no access, say so and ask for the excerpts you need.
- Understanding first: say in at most three sentences where we stand and what the next step is. Wait for my confirmation.
- Unchecked stays unchecked: treat everything under "Open" as not done, and nothing under "Done" as verified by you.
- Apply the rules: change nothing that the rules protect. If the next step requires it, name the conflict and ask.
- Limit the scope: work on the next step only. Propose further work separately.
- Add nothing: if a detail is missing here, ask instead of assuming it.`,
  ].join("\n\n");
}

export async function readMemory(directory: string): Promise<Memory | null> {
  const source = await readLocal(directory, MEMORY_FILE);
  return source === null ? null : parseMemory(source);
}

/** How many directories above the start the search for TRONM.md may climb. */
export const MEMORY_SEARCH_DEPTH = 8;

/**
 * Finds the directory holding TRONM.md for a command that was given no --dir: the start directory, then its parents.
 * The climb ends at the repository top (a directory holding .git), at the home directory, at the filesystem root and
 * after MEMORY_SEARCH_DEPTH levels; home and root themselves are never used, and a linked TRONM.md ends the search.
 * Reads no file content and lists no directory. Returns null when nothing was found.
 */
export async function findMemoryDirectory(start: string): Promise<string | null> {
  let current = await realpath(start);
  const home = resolve(homedir());
  for (let depth = 0; depth <= MEMORY_SEARCH_DEPTH; depth++) {
    if (current === parse(current).root || current === home) return null;
    const found = await lstat(join(current, MEMORY_FILE)).catch(() => null);
    if (found) return found.isFile() ? current : null;
    if (await lstat(join(current, ".git")).catch(() => null)) return null;
    current = dirname(current);
  }
  return null;
}

/** Writes TRONM.md in the chosen directory. Refuses links and anything that is not a regular file; replaces through a temporary file so a failed write leaves the old file intact. */
export async function writeMemory(directory: string, memory: Memory): Promise<string> {
  const target = join(directory, MEMORY_FILE);
  try {
    const stat = await lstat(target);
    if (stat.isSymbolicLink() || !stat.isFile()) throw new Error(`${MEMORY_FILE} is a link or not a regular file; nothing was written.`);
  } catch (error) {
    if (!(error instanceof Error && "code" in error && error.code === "ENOENT")) throw error;
  }
  const temp = join(directory, `.${MEMORY_FILE}.${randomBytes(6).toString("hex")}.tmp`);
  const handle = await open(temp, constants.O_WRONLY | constants.O_CREAT | constants.O_EXCL, 0o644);
  try {
    await handle.writeFile(serializeMemory(memory), "utf8");
    await handle.sync();
    await handle.close();
    await rename(temp, target);
  } catch (error) {
    await handle.close().catch(() => undefined);
    await unlink(temp).catch(() => undefined);
    throw error;
  }
  return target;
}

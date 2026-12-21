/** The saved closing of a working session: one file beside TRONM.md, so that the next session starts from it instead of from an old chat.
 * It holds the person's own statements as `handover.ts` arranged them. Nothing here inspects the project, calls a model or opens a network connection. */
import { lstat, open, rename, unlink } from "node:fs/promises";
import { constants } from "node:fs";
import { join } from "node:path";
import { randomBytes } from "node:crypto";
import { readLocal } from "./ship";
import { fingerprint } from "./handover";
import { LANGS, type Lang } from "./steer";

export const HANDOVER_FILE = "HANDOVER.md";
/** A closing that grows without limit would bring the long history back into the next session. */
export const HANDOVER_LIMITS = { file: 65_536 } as const;
const HEADER = "# TRONM handover";
const MARKER = /^<!-- tronm-handover v1 · (\d{4}-\d{2}-\d{2}) · (en|de) · sha256:([0-9a-f]{64}) · The owner's own statements\. No tool verified them\. -->$/;

export interface SavedHandover {
  date: string;
  lang: Lang;
  text: string;
  /** SHA-256 recorded when TRONM wrote the file. */
  recorded: string;
  /** False when the text no longer matches the recorded value. Someone who changes both is not noticed. */
  intact: boolean;
}
const body = (text: string) => text.replace(/\r\n/g, "\n").trim();
const bytes = (text: string) => new TextEncoder().encode(text).byteLength;

/** File content for one closing text. The recorded SHA-256 covers the text below the two head lines. */
export async function serializeHandover(prompt: string, date: string, lang: Lang): Promise<string> {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(date)) throw new Error("Date must be YYYY-MM-DD.");
  if (!(LANGS as readonly string[]).includes(lang)) throw new Error("Unknown language.");
  const text = body(prompt);
  if (!text) throw new Error("The closing is empty.");
  const content = `${HEADER}\n<!-- tronm-handover v1 · ${date} · ${lang} · sha256:${await fingerprint(text)} · The owner's own statements. No tool verified them. -->\n\n${text}\n`;
  if (bytes(content) > HANDOVER_LIMITS.file) throw new Error(`The closing exceeds ${HANDOVER_LIMITS.file} bytes. Shorten your statements; a closing is a summary, not the history.`);
  return content;
}

/** Strict reader: a file TRONM did not write is refused, never guessed at. */
export async function parseHandover(source: string): Promise<SavedHandover> {
  if (bytes(source) > HANDOVER_LIMITS.file) throw new Error(`${HANDOVER_FILE} exceeds ${HANDOVER_LIMITS.file} bytes.`);
  const lines = source.replace(/\r\n/g, "\n").split("\n");
  if (lines[0]?.trim() !== HEADER) throw new Error(`${HANDOVER_FILE} was not written by TRONM (heading missing). It was left untouched.`);
  const match = MARKER.exec(lines[1]?.trim() ?? "");
  if (!match) throw new Error(`${HANDOVER_FILE} line 2 is not in TRONM's format. It was left untouched.`);
  const text = body(lines.slice(2).join("\n"));
  if (!text) throw new Error(`${HANDOVER_FILE} holds no closing text.`);
  const recorded = match[3] ?? "";
  return { date: match[1] ?? "", lang: match[2] as Lang, text, recorded, intact: (await fingerprint(text)) === recorded };
}

/** The line of the re-entry text that makes the next AI wait, and the one automatic mode puts in its place. Every other line stays. */
export const WAIT_LINE: Record<Lang, string> = {
  de: "- Verständnis zuerst: Gib in höchstens drei Sätzen wieder, wo wir stehen und was der nächste Schritt ist. Warte auf meine Bestätigung.",
  en: "- Understanding first: say in at most three sentences where we stand and what the next step is. Wait for my confirmation.",
};
export const AUTO_LINE: Record<Lang, string> = {
  de: "- Verständnis zuerst: Gib in höchstens drei Sätzen wieder, wo wir stehen und was der nächste Schritt ist. Beginne danach ohne Rückfrage mit dem nächsten Schritt. Halte an und frage, sobald etwas diesen Angaben widerspricht oder eine Angabe fehlt.",
  en: "- Understanding first: say in at most three sentences where we stand and what the next step is. Then start on the next step without waiting for my confirmation. Stop and ask as soon as something contradicts these statements or a statement is missing.",
};
/** Automatic start: only the waiting line changes. The limits, the scope and "unchecked stays unchecked" are kept word for word.
 * It is an instruction in a text; TRONM cannot make a model follow it. */
export function automaticStart(saved: SavedHandover): string {
  if (!saved.intact) throw new Error("The saved closing was changed after it was written; automatic start is refused.");
  const at = saved.text.lastIndexOf(WAIT_LINE[saved.lang]);
  if (at < 0) throw new Error("The saved closing does not carry TRONM's start instructions; automatic start is refused.");
  return `${saved.text.slice(0, at)}${AUTO_LINE[saved.lang]}${saved.text.slice(at + WAIT_LINE[saved.lang].length)}`;
}

export async function readHandover(directory: string): Promise<SavedHandover | null> {
  const source = await readLocal(directory, HANDOVER_FILE);
  return source === null ? null : parseHandover(source);
}

/** Writes HANDOVER.md in the chosen directory. Refuses links, anything that is not a regular file and a file TRONM did not write;
 * replaces through a temporary file so a failed write leaves the earlier closing intact. */
export async function writeHandover(directory: string, content: string): Promise<string> {
  await parseHandover(content);
  const target = join(directory, HANDOVER_FILE);
  let exists = false;
  try {
    const stat = await lstat(target);
    if (stat.isSymbolicLink() || !stat.isFile()) throw new Error(`${HANDOVER_FILE} is a link or not a regular file; nothing was written.`);
    exists = true;
  } catch (error) {
    if (!(error instanceof Error && "code" in error && error.code === "ENOENT")) throw error;
  }
  if (exists) await readHandover(directory);
  const temp = join(directory, `.${HANDOVER_FILE}.${randomBytes(6).toString("hex")}.tmp`);
  const handle = await open(temp, constants.O_WRONLY | constants.O_CREAT | constants.O_EXCL, 0o644);
  try {
    await handle.writeFile(content, "utf8");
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

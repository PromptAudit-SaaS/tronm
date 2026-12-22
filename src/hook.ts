// Stop-hook adapter for AI tools that run a command when a reply ends (tried shape: Claude Code).
// The tool starts the command, not the AI: that is the whole point. Reads only, writes nothing, sends nothing.
import { open, lstat } from "node:fs/promises";
import { homedir } from "node:os";
import { isAbsolute, join } from "node:path";
import { STEER_LIMITS } from "./steer";

export const HOOK_LIMITS = { input: 1_048_576, transcriptTail: 1_048_576, words: STEER_LIMITS.words, reply: STEER_LIMITS.reply } as const;
export const HOOK_BOUNDARY = "The AI tool starts this check, not the AI. It is the same local word check as tronm witness: no fact check, no task understanding. One correction round per turn; a later finding is reported, not blocked. Whoever can edit the settings file can remove the hook.";

export interface StopEvent { reply: string; transcriptPath: string | null; continuing: boolean }

/** The fields TRONM uses from a Stop event. Anything else in the input is ignored and never printed. */
export function parseStopEvent(text: string): StopEvent {
  if (Buffer.byteLength(text, "utf8") > HOOK_LIMITS.input) throw new Error("Hook input exceeds 1 MiB.");
  let parsed: unknown;
  try { parsed = JSON.parse(text); } catch { throw new Error("Hook input is not JSON. tronm hook expects the Stop event an AI tool pipes in."); }
  if (parsed === null || typeof parsed !== "object" || Array.isArray(parsed)) throw new Error("Hook input must be a JSON object.");
  const event = parsed as Record<string, unknown>;
  if (event["hook_event_name"] !== "Stop") throw new Error("tronm hook handles the Stop event only.");
  const reply = typeof event["last_assistant_message"] === "string" ? event["last_assistant_message"] : "";
  const path = typeof event["transcript_path"] === "string" && event["transcript_path"] !== "" ? event["transcript_path"] : null;
  return { reply, transcriptPath: path, continuing: event["stop_hook_active"] === true };
}

const INJECTED = /^\s*(<[a-z-]+>|Stop hook feedback|\[Request interrupted)/i;

function humanText(entry: Record<string, unknown>): string | null {
  if (entry["type"] !== "user" || entry["isMeta"] === true || entry["isSidechain"] === true) return null;
  const message = entry["message"];
  if (message === null || typeof message !== "object") return null;
  const content = (message as Record<string, unknown>)["content"];
  let text: string;
  if (typeof content === "string") text = content;
  else if (Array.isArray(content)) {
    const parts: string[] = [];
    for (const block of content) {
      if (block === null || typeof block !== "object") return null;
      const b = block as Record<string, unknown>;
      // A tool result travels as a "user" entry; it is not something the person wrote.
      if (b["type"] !== "text" || typeof b["text"] !== "string") return null;
      parts.push(b["text"]);
    }
    text = parts.join("\n");
  } else return null;
  return text.trim() === "" || INJECTED.test(text) ? null : text;
}

/** The newest entry a person typed, from JSON-lines transcript text. Unreadable lines are skipped; null when none is found. */
export function lastHumanWords(transcript: string): string | null {
  const lines = transcript.split("\n");
  for (let i = lines.length - 1; i >= 0; i--) {
    const line = lines[i]?.trim();
    if (!line) continue;
    let entry: unknown;
    try { entry = JSON.parse(line); } catch { continue; }
    if (entry === null || typeof entry !== "object" || Array.isArray(entry)) continue;
    const text = humanText(entry as Record<string, unknown>);
    if (text !== null) return text;
  }
  return null;
}

/** Reads at most the last mebibyte of the transcript the tool named. Refuses links and anything but a regular .jsonl file. */
export async function readTranscriptTail(path: string): Promise<string | null> {
  const resolved = path.startsWith("~/") ? join(homedir(), path.slice(2)) : path;
  if (!isAbsolute(resolved) || !resolved.endsWith(".jsonl")) return null;
  try {
    const before = await lstat(resolved);
    if (before.isSymbolicLink() || !before.isFile()) return null;
    const handle = await open(resolved, "r");
    try {
      const stat = await handle.stat();
      if (!stat.isFile() || stat.ino !== before.ino || stat.dev !== before.dev) return null;
      const length = Math.min(stat.size, HOOK_LIMITS.transcriptTail);
      const start = stat.size - length;
      const buffer = Buffer.alloc(length);
      const { bytesRead } = await handle.read(buffer, 0, length, start);
      const text = buffer.subarray(0, bytesRead).toString("utf8");
      // A tail that starts mid-file starts mid-line: drop that first fragment.
      return start > 0 ? text.slice(text.indexOf("\n") + 1) : text;
    } finally { await handle.close(); }
  } catch { return null; }
}

/** The settings entry for the person to paste. Names one fixed release, never "latest". */
export function hookConfig(version: string, lang: string): string {
  return JSON.stringify({ hooks: { Stop: [{ hooks: [{ type: "command", command: `npx -y @promptaudit/tronm@${version} hook${lang === "de" ? " --lang de" : ""}`, timeout: 60 }] }] } }, null, 2);
}

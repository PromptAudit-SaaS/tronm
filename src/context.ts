/** Which files does this task name? A proposal for the context of one task, from the person's own words.
 * It lists no directory and searches nothing: only names written in the words (and the project memory when present) are looked up,
 * through the checkpoint reader with its path rules. It returns names, sizes and hashes, never file contents; nothing is sent or written. */
import { CHECKPOINT_LIMITS, checkedPath, projectRoot, readSource, type FileReceipt } from "./checkpoint";
import { MEMORY_FILE } from "./memory";
import type { Lang } from "./steer";

/** `total` bounds the sum of all proposed files: a context that grows without limit is what the proposal is meant to avoid. */
export const CONTEXT_LIMITS = { words: CHECKPOINT_LIMITS.words, files: CHECKPOINT_LIMITS.paths, total: CHECKPOINT_LIMITS.bytes, names: 64 } as const;
export const CONTEXT_BOUNDARY = "A name match against the person's words, not an understanding of the task: a file the words do not name by its project-relative path is not found, and a named file may be irrelevant. No directory was listed and no file content was returned.";
export type SkipReason = "outside-scope" | "not-found" | "over-budget" | "over-count";
export interface ContextProposal {
  files: FileReceipt[];
  skipped: Array<{ name: string; reason: SkipReason }>;
  totalBytes: number;
  /** Ready to use as `contextFiles` of a task or work contract. */
  contextFiles: string[];
  confirmed: false;
  boundary: string;
}
export const SKIP_TEXT: Record<SkipReason, string> = {
  "outside-scope": "outside the supported source-file scope (hidden, secret-like, dependency or unsupported file type)",
  "not-found": "not found at that path, or a link, not a regular file or above 128 KiB",
  "over-budget": `left out: the proposal would exceed ${CONTEXT_LIMITS.total} bytes in total`,
  "over-count": `left out: a proposal holds at most ${CONTEXT_LIMITS.files} files`,
};

const NAME = /[A-Za-z0-9_.][A-Za-z0-9_./-]*\.(?:tsx?|jsx?|mjs|cjs|json|md|css|html|txt|ya?ml)(?![A-Za-z0-9_])/g;
/** File names as written in the words, in order of first mention. A leading "./" is dropped; nothing else is corrected or guessed. */
export function namedFiles(wordsInput: string): string[] {
  if (typeof wordsInput !== "string" || !wordsInput.trim() || wordsInput.length > CONTEXT_LIMITS.words) throw new Error(`Give the person's words (up to ${CONTEXT_LIMITS.words} characters).`);
  const names: string[] = [];
  for (const match of wordsInput.matchAll(NAME)) {
    // A name inside a web address is not a project file.
    if (/[a-z][a-z0-9+.-]*:\/\/\S*$/i.test(wordsInput.slice(0, match.index))) continue;
    const name = match[0].replace(/^(?:\.\/)+/, "");
    if (!names.includes(name)) names.push(name);
    if (names.length >= CONTEXT_LIMITS.names) break;
  }
  return names;
}

/** The project memory first when it exists, then the named files in order of mention, within the count and the total size. */
export async function suggestContext(directory: string, words: string): Promise<ContextProposal> {
  const names = namedFiles(words);
  const root = await projectRoot(directory);
  const files: FileReceipt[] = [];
  const skipped: ContextProposal["skipped"] = [];
  let totalBytes = 0;
  for (const name of [MEMORY_FILE, ...names.filter(name => name !== MEMORY_FILE)]) {
    const optional = name === MEMORY_FILE && !names.includes(MEMORY_FILE);
    try { checkedPath(name); } catch { skipped.push({ name, reason: "outside-scope" }); continue; }
    let receipt: FileReceipt;
    try { receipt = (await readSource(root, name)).receipt; } catch { if (!optional) skipped.push({ name, reason: "not-found" }); continue; }
    if (files.length >= CONTEXT_LIMITS.files) { skipped.push({ name, reason: "over-count" }); continue; }
    if (totalBytes + receipt.bytes > CONTEXT_LIMITS.total) { skipped.push({ name, reason: "over-budget" }); continue; }
    files.push(receipt);
    totalBytes += receipt.bytes;
  }
  return { files, skipped, totalBytes, contextFiles: files.map(file => file.path), confirmed: false, boundary: CONTEXT_BOUNDARY };
}

/** The text the person gives their AI once they accepted the list. An instruction in a text; TRONM cannot make a model follow it. */
export function contextOrder(proposal: ContextProposal, lang: Lang = "en"): string {
  if (!proposal.files.length) throw new Error("The proposal holds no file.");
  const lines = proposal.files.map(file => `- ${file.path} (${file.bytes} bytes · sha256 ${file.sha256.slice(0, 12)})`);
  return lang === "de"
    ? `KONTEXT FÜR DIESE AUFGABE\n\nLies vor der Arbeit diese ${lines.length} Datei(en) vollständig, in dieser Reihenfolge:\n${lines.join("\n")}\n\nLies keine weiteren Dateien, ohne mir vorher zu sagen, welche und wozu. Die Liste stammt aus den Dateinamen in meinen eigenen Worten; sie sagt nicht, dass diese Dateien genügen.`
    : `CONTEXT FOR THIS TASK\n\nBefore you work, read these ${lines.length} file(s) completely, in this order:\n${lines.join("\n")}\n\nRead no further file without telling me first which one and what for. The list comes from the file names in my own words; it does not say that these files are enough.`;
}

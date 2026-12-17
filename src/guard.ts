/** Project mode: a short standing section for an AI tool's rule file that points to TRONM.md, and a read-only status. The section is guidance; nothing here makes a tool follow it. */
import { open, rename, unlink } from "node:fs/promises";
import { constants } from "node:fs";
import { join } from "node:path";
import { randomBytes } from "node:crypto";
import { MAX_BYTES } from "./core";
import { readLocal } from "./ship";
import { MEMORY_FILE, readMemory, type Memory } from "./memory";
import { LANGS, answerRules, type Lang } from "./steer";

/** The only files besides TRONM.md that TRONM ever writes, and only their own marked section. */
export const RULE_FILES = ["AGENTS.md", "CLAUDE.md", "GEMINI.md", ".cursorrules", ".windsurfrules"] as const;
export type RuleFile = (typeof RULE_FILES)[number];
export const isRuleFile = (name: string): name is RuleFile => (RULE_FILES as readonly string[]).includes(name);

const START = "<!-- tronm:guard:start · written by TRONM; change TRONM.md, not this section -->";
const START_RE = /<!-- tronm:guard:start\b[^>\n]*-->/g;
const END = "<!-- tronm:guard:end -->";

const HEAD = {
  en: {
    title: "## Working agreement (TRONM)",
    lines: [
      `Before every task, read \`${MEMORY_FILE}\` in the project root. It holds the owner's own statements: project, rules, decisions, rejected ideas, done, open and next step. No tool verified them.`,
      "What stands there under rules, decisions and done is settled: do not ask about it again and do not reopen it. If the owner repeats or quotes it, it is the existing state, not a new idea; do not offer to record it again.",
      "What stands there under rejected ideas: do not propose it again.",
      `Do not change \`${MEMORY_FILE}\` yourself. When the owner decides something new, name the entry in one line; the owner records it.`,
      `If \`${MEMORY_FILE}\` is missing or you cannot read it, say so before you start.`,
    ],
  },
  de: {
    title: "## Arbeitsvereinbarung (TRONM)",
    lines: [
      `Lies vor jeder Aufgabe \`${MEMORY_FILE}\` im Projektstamm. Dort stehen die eigenen Aussagen des Inhabers: Projekt, Regeln, Entscheide, verworfene Ideen, Erledigtes, Offenes und nächster Schritt. Kein Werkzeug hat sie geprüft.`,
      "Was dort unter Regeln, Entscheiden und Erledigtem steht, ist entschieden: nicht erneut fragen und nicht neu aufrollen. Wiederholt oder zitiert der Inhaber es, ist es der bestehende Stand und keine neue Idee; biete nicht an, es erneut festzuhalten.",
      "Was dort unter verworfenen Ideen steht: nicht erneut vorschlagen.",
      `Ändere \`${MEMORY_FILE}\` nicht selbst. Entscheidet der Inhaber etwas Neues, nenne den Eintrag in einer Zeile; der Inhaber hält ihn fest.`,
      `Fehlt \`${MEMORY_FILE}\` oder kannst du die Datei nicht lesen, sage das, bevor du beginnst.`,
    ],
  },
} as const;

/** The marked section. It points to TRONM.md instead of copying it, so it does not go stale when the memory changes. */
export function ruleBlock(lang: Lang = "en"): string {
  const head = HEAD[lang];
  return [START, head.title, ...[...head.lines, ...answerRules(lang)].map(line => `- ${line}`), END].join("\n");
}

export type RuleChange = "created" | "added" | "updated" | "current";
/** Adds the section to a rule file's text or replaces the one marked section. Everything outside the markers stays byte for byte; damaged markers are refused. */
export function applyRuleBlock(existing: string, block: string): { text: string; change: Exclude<RuleChange, "created"> } {
  const starts = [...existing.matchAll(START_RE)];
  const ends = existing.split(END).length - 1;
  if (starts.length === 0 && ends === 0) {
    const kept = existing.replace(/\s+$/, "");
    return { text: kept ? `${kept}\n\n${block}\n` : `${block}\n`, change: "added" };
  }
  const start = starts[0];
  const end = existing.indexOf(END);
  if (starts.length !== 1 || ends !== 1 || start?.index === undefined || end < start.index) throw new Error("The TRONM section markers in this file are damaged or doubled; nothing was changed. Repair or remove them by hand.");
  const text = existing.slice(0, start.index) + block + existing.slice(end + END.length);
  return { text, change: text === existing ? "current" : "updated" };
}

async function createExclusive(path: string, text: string): Promise<void> {
  const handle = await open(path, constants.O_WRONLY | constants.O_CREAT | constants.O_EXCL, 0o644);
  try { await handle.writeFile(text, "utf8"); await handle.sync(); } finally { await handle.close(); }
}

/** What writing would do, without touching anything. Links and oversized files are refused by the bounded reader. */
export async function planRuleFile(directory: string, name: string, lang: Lang): Promise<{ existing: string | null; text: string; change: RuleChange }> {
  if (!isRuleFile(name)) throw new Error(`TRONM writes its section only into one of: ${RULE_FILES.join(", ")}.`);
  const existing = await readLocal(directory, name);
  const planned = applyRuleBlock(existing ?? "", ruleBlock(lang));
  if (Buffer.byteLength(planned.text, "utf8") > MAX_BYTES) throw new Error(`${name} would exceed 1 MiB; nothing was changed.`);
  return { existing, text: planned.text, change: existing === null ? "created" : planned.change };
}

/** Writes the section. An existing file is first copied to a backup beside it, then replaced through a temporary file and read back. */
export async function writeRuleFile(directory: string, name: string, lang: Lang): Promise<{ file: string; change: RuleChange; backup: string | null }> {
  const plan = await planRuleFile(directory, name, lang);
  if (plan.change === "current") return { file: name, change: plan.change, backup: null };
  const id = randomBytes(6).toString("hex");
  const backup = plan.existing === null ? null : `${name}.tronm-${id}.bak`;
  if (backup !== null && plan.existing !== null) await createExclusive(join(directory, backup), plan.existing);
  const temp = join(directory, `.${name}.${id}.tmp`);
  await createExclusive(temp, plan.text);
  try {
    // The file must still be what was planned against; a link or a change in between is refused.
    if ((await readLocal(directory, name)) !== plan.existing) throw new Error(`${name} changed while TRONM was working; nothing was written.`);
    await rename(temp, join(directory, name));
  } catch (error) {
    await unlink(temp).catch(() => undefined);
    throw error;
  }
  if ((await readLocal(directory, name)) !== plan.text) throw new Error(`${name} did not read back as written.${backup ? ` The previous content is in ${backup}.` : ""}`);
  return { file: name, change: plan.change, backup };
}

export type SectionState = "current" | "outdated" | "no-section" | "unreadable";
export interface GuardStatus {
  memory: { project: boolean; settled: number; rejected: number; open: number; next: boolean } | null;
  /** Rule files that exist in the directory. A tool may also keep its standing rules elsewhere; that is not visible here. */
  files: Array<{ name: RuleFile; state: SectionState }>;
}
/** Read-only look at the chosen directory: the memory and whether known rule files carry the section. */
export async function inspect(directory: string): Promise<{ memory: Memory | null; status: GuardStatus }> {
  const memory = await readMemory(directory);
  const blocks = LANGS.map(lang => ruleBlock(lang));
  const files: GuardStatus["files"] = [];
  for (const name of RULE_FILES) {
    let text: string | null;
    try { text = await readLocal(directory, name); } catch { files.push({ name, state: "unreadable" }); continue; }
    if (text === null) continue;
    const source = text;
    files.push({ name, state: blocks.some(block => source.includes(block)) ? "current" : source.includes(END) || source.includes("<!-- tronm:guard:start") ? "outdated" : "no-section" });
  }
  return {
    memory,
    status: {
      memory: memory && {
        project: memory.project !== "",
        settled: memory.lists.rule.length + memory.lists.decision.length + memory.lists.done.length,
        rejected: memory.lists.rejected.length,
        open: memory.lists.open.length,
        next: memory.next !== "",
      },
      files,
    },
  };
}

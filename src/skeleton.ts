/** What does this file declare? A textual outline of one named TypeScript/JavaScript file: declaration lines without bodies,
 * initialisers, comments or the contents of string literals. Not a parser and not an understanding of the code.
 * The file is read through the checkpoint reader with its path rules; no directory is listed, nothing is sent or written. */
import { checkedPath, projectRoot, readSource, type FileReceipt } from "./checkpoint";

export const SKELETON_LIMITS = { entries: 200, entry: 400, total: 16_384 } as const;
export const SKELETON_BOUNDARY = "A textual outline of declaration lines, not a parser: bodies, initialisers, comments and the contents of string literals are left out, and a declaration can be missing or cut short, above all in JSX or unusual formatting. It shows what a file declares, not what the code does or whether it is correct; read the file itself before changing it.";
export interface SkeletonEntry { line: number; text: string }
export interface Skeleton {
  file: FileReceipt;
  lines: number;
  entries: SkeletonEntry[];
  /** Declarations found but left out because of the entry or size limit. */
  omitted: number;
  outlineBytes: number;
  /** False when the structure was not recognised to the end of the file or a limit cut the outline. */
  complete: boolean;
  notes: string[];
  boundary: string;
}

const HIDDEN = "\u0000";
const REGEX_AFTER = new Set(["return", "typeof", "case", "in", "of", "delete", "void", "throw", "new", "else", "do", "yield", "await"]);

/** Same length as the input: comments become spaces, the contents of strings, templates and regular expressions become a placeholder.
 * What remains are the braces and brackets of the code itself. `clean` is false when the text ends inside a string, comment or template. */
export function maskSource(source: string): { code: string; clean: boolean } {
  const out: string[] = [];
  const templates: number[] = [];
  let mode: "code" | "line" | "block" | "string" | "template" | "regex" = "code";
  let quote = "", inClass = false, last = "", word = "";
  const emit = (char: string, hide: boolean) => out.push(char === "\n" ? "\n" : hide ? HIDDEN : char);
  for (let i = 0; i < source.length; i++) {
    const char = source[i] as string, next = source[i + 1] ?? "", nested = templates.length > 0;
    if (mode === "line") { if (char === "\n") mode = "code"; emit(char === "\n" ? "\n" : " ", false); continue; }
    if (mode === "block") { if (char === "*" && next === "/") { out.push(" ", " "); i++; mode = "code"; } else emit(char === "\n" ? "\n" : " ", false); continue; }
    if (mode === "string") {
      if (char === "\\" && next !== "") { emit(char, true); emit(next, true); i++; continue; }
      // A quoted string does not run over a line end; stopping there keeps one stray apostrophe from hiding the rest of the file.
      if (char === quote || char === "\n") { mode = "code"; emit(char, nested); last = '"'; continue; }
      emit(char, true); continue;
    }
    if (mode === "template") {
      if (char === "\\" && next !== "") { emit(char, true); emit(next, true); i++; continue; }
      if (char === "`") { mode = "code"; emit(char, nested); last = '"'; continue; }
      if (char === "$" && next === "{") { out.push(HIDDEN, HIDDEN); i++; templates.push(0); mode = "code"; continue; }
      emit(char, true); continue;
    }
    if (mode === "regex") {
      if (char === "\n") { mode = "code"; emit(char, false); continue; }
      if (char === "\\" && next !== "" && next !== "\n") { emit(char, true); emit(next, true); i++; continue; }
      if (char === "[") inClass = true; else if (char === "]") inClass = false;
      if (char === "/" && !inClass) { mode = "code"; emit(char, nested); last = '"'; continue; }
      emit(char, true); continue;
    }
    if (char === "/" && next === "/") { mode = "line"; out.push(" "); continue; }
    if (char === "/" && next === "*") { mode = "block"; out.push(" ", " "); i++; continue; }
    if (char === '"' || char === "'") { mode = "string"; quote = char; emit(char, nested); continue; }
    if (char === "`") { mode = "template"; emit(char, nested); continue; }
    if (char === "/" && (last === "" || "(,=:[!&|?{;+-*%~^".includes(last) || (/[\w$]/.test(last) && REGEX_AFTER.has(word)))) { mode = "regex"; inClass = false; emit(char, nested); continue; }
    if (nested) {
      const top = templates.length - 1;
      if (char === "{") templates[top] = (templates[top] ?? 0) + 1;
      else if (char === "}") { if ((templates[top] ?? 0) === 0) { templates.pop(); mode = "template"; out.push(HIDDEN); continue; } templates[top] = (templates[top] ?? 0) - 1; }
    }
    emit(char, nested);
    if (/[\w$]/.test(char)) { word = /[\w$]/.test(last) ? word + char : char; last = char; }
    else if (!/\s/.test(char)) last = char;
  }
  return { code: out.join(""), clean: (mode === "code" || mode === "line") && templates.length === 0 };
}

type Kind = "function" | "class" | "interface" | "type" | "enum" | "namespace" | "variable" | "export" | "member" | "field";
const MODULE: Array<[RegExp, Kind]> = [
  [/^(?:export\s+)?(?:default\s+)?(?:declare\s+)?(?:async\s+)?function\b/, "function"],
  [/^(?:export\s+)?(?:default\s+)?(?:declare\s+)?(?:abstract\s+)?class\b/, "class"],
  [/^(?:export\s+)?(?:default\s+)?(?:declare\s+)?interface\s+[\w$]/, "interface"],
  [/^(?:export\s+)?(?:declare\s+)?type\s+[\w$]+\s*(?:<|=)/, "type"],
  [/^(?:export\s+)?(?:declare\s+)?(?:const\s+)?enum\s+[\w$]/, "enum"],
  [/^(?:export\s+)?(?:declare\s+)?(?:namespace|module)\s+[\w$."\u0000]/, "namespace"],
  [/^(?:export\s+)?(?:declare\s+)?(?:const|let|var)\s+[\w$[{]/, "variable"],
  [/^export\s+(?:default\b|\*|\{|type\s*\{)/, "export"],
];
const NAME = String.raw`(?:#?[\w$]+|\[[^\]\n]*\]|["']\u0000*["'])`;
const CLASS_MEMBER = new RegExp(String.raw`^(?:(?:public|private|protected|static|readonly|abstract|override|declare|async|accessor|get|set)\s+)*(?:\*\s*)?${NAME}\s*[?!]?\s*(?:[(<:=;]|$)`);
const TYPE_MEMBER = new RegExp(String.raw`^(?:(?:readonly|get|set)\s+)?(?:new\s*)?(?:${NAME}\s*[?]?\s*[(<:]|\(|<)`);
const CONTINUES_AFTER = /(?:[=|&,:<([]|=>|\bextends|\bimplements)$/;
const CONTINUES_WITH = /^(?:[|&:?.{=]|extends\b|implements\b)/;

/** One declaration from `start` to where its body, initialiser or statement ends. */
function signature(code: string, source: string, start: number, kind: Kind): { text: string; end: number } {
  let depth = 0, text = "", arrow = false, end = start;
  // Inside a type declaration a string literal is a name of the type; everywhere else its contents stay hidden.
  const literal = kind === "type" || kind === "member";
  const done = (suffix = "") => { const shown = text.replace(/\s+/g, " ").trim(); return { text: `${shown}${suffix && /[<(]$/.test(shown) ? suffix.trimStart() : suffix}`.replace(/\u0000+/g, "…"), end }; };
  for (let i = start; i < code.length; i++) {
    const char = code[i] as string, next = code[i + 1] ?? "", previous = code[i - 1] ?? "";
    end = i;
    if (text.length >= SKELETON_LIMITS.entry) return done(" …");
    if (char === "(" || char === "[") depth++;
    else if (char === ")" || char === "]") depth = Math.max(0, depth - 1);
    else if (depth === 0) {
      if (char === ";") return done();
      if (char === "," && (kind === "member" || kind === "field")) return done();
      if (char === "}" && kind !== "export") return done();
      if (char === "{" && kind !== "export") return done(" { … }");
      if (char === "=" && next === ">") { text += "=>"; i++; if (arrow) return done(" …"); continue; }
      if (char === "=" && (kind === "variable" || kind === "field") && !arrow && next !== "=" && !"=!<>".includes(previous)) {
        if (!/^\s*(?:async\s*)?(?:(?:<[^(\n]*>\s*)?\(|[\w$]+\s*=>)/.test(code.slice(i + 1, i + 200))) return done(" = …");
        arrow = true;
      }
      if (char === "\n") {
        const rest = code.slice(i + 1).trimStart();
        if (!CONTINUES_AFTER.test(text.trimEnd()) && !CONTINUES_WITH.test(rest)) return done();
      }
    }
    text += literal && char === HIDDEN ? source[i] ?? char : char;
  }
  return done();
}

/** The text of a body that opens and closes on one line, or null. */
function oneLineBody(code: string, source: string, open: number, literal: boolean): string | null {
  let depth = 0;
  for (let i = open; i < code.length && i - open <= SKELETON_LIMITS.entry; i++) {
    const char = code[i];
    if (char === "\n") return null;
    if (char === "{") depth++;
    else if (char === "}" && --depth === 0) return Array.from(code.slice(open, i + 1), (c, at) => (literal && c === HIDDEN ? source[open + at] ?? c : c)).join("").replace(/\s+/g, " ").replace(/\u0000+/g, "…");
  }
  return null;
}

/** Declarations at the top of the file and in namespaces, with the members of classes, interfaces and object types one level below. */
export function outline(source: string): { entries: SkeletonEntry[]; structureComplete: boolean } {
  const { code, clean } = maskSource(source);
  const entries: SkeletonEntry[] = [];
  const containers: Array<{ kind: "module" | "members" | "types"; body: number }> = [{ kind: "module", body: 0 }];
  let braces = 0, brackets = 0, line = 1, balanced = true;
  // Assigned inside `inspect`; the cast keeps the type from being narrowed to the initial null.
  let pending = null as { kind: "module" | "members" | "types"; brackets: number } | null;
  const inspect = (offset: number) => {
    const top = containers[containers.length - 1];
    if (!top || braces !== top.body || brackets !== 0) return;
    const end = code.indexOf("\n", offset), raw = code.slice(offset, end < 0 ? code.length : end), indent = raw.length - raw.trimStart().length, text = raw.trim();
    if (!text) return;
    let kind: Kind | undefined;
    if (top.kind === "module") kind = MODULE.find(([pattern]) => pattern.test(text))?.[1];
    else if (top.kind === "members") kind = CLASS_MEMBER.test(text) ? "field" : undefined;
    else kind = TYPE_MEMBER.test(text) ? "member" : undefined;
    if (!kind) return;
    const found = signature(code, source, offset + indent, kind);
    const opens = kind === "class" ? "members" : kind === "interface" || (kind === "type" && /^(?:export\s+)?(?:declare\s+)?type\s+[\w$]+\s*(?:<[^=]*>)?\s*=\s*\{/.test(code.slice(offset + indent, offset + indent + 400))) ? "types" : kind === "namespace" ? "module" : null;
    if (opens && found.text.endsWith("{ … }") && code[found.end] === "{") {
      const body = oneLineBody(code, source, found.end, opens === "types");
      found.text = `${found.text.slice(0, -5)}${body ?? "{"}`;
      if (!body) pending = { kind: opens, brackets };
    }
    entries.push({ line, text: `${"  ".repeat(containers.length - 1)}${found.text}` });
  };
  inspect(0);
  for (let i = 0; i < code.length; i++) {
    const char = code[i];
    if (char === "\n") { line++; inspect(i + 1); }
    else if (char === "(" || char === "[") brackets++;
    else if (char === ")" || char === "]") { if (brackets === 0) balanced = false; else brackets--; }
    else if (char === "{") {
      braces++;
      if (pending && brackets === pending.brackets) { containers.push({ kind: pending.kind, body: braces }); pending = null; }
    } else if (char === "}") {
      if (braces === 0) { balanced = false; continue; }
      braces--;
      const top = containers[containers.length - 1];
      if (top && containers.length > 1 && braces < top.body) containers.pop();
    }
  }
  return { entries, structureComplete: clean && balanced && braces === 0 && brackets === 0 };
}

const SCRIPT = /\.(?:tsx?|jsx?|mjs|cjs)$/;
/** Reads one named file below the project directory and returns its outline with the hash of the file it was drawn from. */
export async function readSkeleton(directory: string, path: string): Promise<Skeleton> {
  const name = checkedPath(path);
  if (!SCRIPT.test(name)) throw new Error("An outline exists for TypeScript and JavaScript files only (.ts, .tsx, .js, .jsx, .mjs, .cjs).");
  const { receipt, text } = await readSource(await projectRoot(directory), name);
  const found = outline(text), entries: SkeletonEntry[] = [], notes: string[] = [];
  let outlineBytes = 0;
  for (const entry of found.entries) {
    const bytes = Buffer.byteLength(entry.text, "utf8") + 1;
    if (entries.length >= SKELETON_LIMITS.entries || outlineBytes + bytes > SKELETON_LIMITS.total) break;
    entries.push(entry);
    outlineBytes += bytes;
  }
  const omitted = found.entries.length - entries.length;
  if (!found.structureComplete) notes.push("The structure of this file was not recognised to its end; declarations after the unclear place may be missing or wrong.");
  if (omitted) notes.push(`${omitted} declaration(s) left out: an outline holds at most ${SKELETON_LIMITS.entries} entries and ${SKELETON_LIMITS.total} bytes.`);
  if (entries.some(entry => entry.text.endsWith(" …") && entry.text.length >= SKELETON_LIMITS.entry)) notes.push(`A declaration longer than ${SKELETON_LIMITS.entry} characters was cut.`);
  if (!found.entries.length) notes.push("No declaration was recognised at the top of this file.");
  return { file: receipt, lines: text.split("\n").length, entries, omitted, outlineBytes, complete: notes.length === 0, notes, boundary: SKELETON_BOUNDARY };
}

/** The outline as text, one declaration per line with its line number in the file. */
export function skeletonText(skeleton: Skeleton): string {
  const width = String(skeleton.entries.reduce((max, entry) => Math.max(max, entry.line), 0)).length;
  return skeleton.entries.map(entry => `${String(entry.line).padStart(width)}  ${entry.text}`).join("\n");
}

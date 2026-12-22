/** Bounded, read-only inventory of one explicitly chosen project directory: names and content hashes, never contents. It notices files nobody named; it blocks no write. */
import { lstat, opendir, readFile, readlink, realpath } from "node:fs/promises";
import { createHash } from "node:crypto";
import { join } from "node:path";

export const INVENTORY_LIMITS = { files: 4_000, entries: 20_000, directories: 2_000, depth: 16, fileBytes: 1_048_576, totalBytes: 268_435_456, listed: 12 } as const;
export const INVENTORY_LIMITS_TREE = { entries: 200_000, depth: 32 } as const;
export const INVENTORY_BOUNDARY = "Files below the project directory are compared by name and SHA-256 of their content within fixed limits. Version-control and hidden cache directories are not entered. A dependency directory (node_modules) is compared as one entry by the names, sizes and times of what it holds, without reading contents, so an install during the work is reported like any other change. Secret-named files are compared by size, modification and change time without being read, files above the size limit the same way, and links by their target text. Files with the names operating systems and editors leave behind (.DS_Store, Thumbs.db, desktop.ini, swap and backup files) are compared like every other file; a difference is reported with a note on the name, and the name says nothing about the content. A file changed and restored between the two readings, a change inside a directory that is not entered, a change outside the project directory, or a change beyond a reached limit, stays unseen.";
/** `sha256:<hex>`, `link:<hex>`, `tree:<hex>` (dependency directory), `size:<bytes>[:<mtime>:<ctime>]` or `stat:<bytes>:<mtime>[:<ctime>]`: what was compared for this path. The short forms belong to snapshots of contract format 3. */
export type Mark = string;
export interface Inventory { complete: boolean; notes: string[]; entries: [string, Mark][] }
export interface Unnamed { path: string; status: "created" | "removed" | "changed" }

// Version control, dependencies and tool caches (hidden directories named *cache*): not project source, and they change on their own.
const SKIPPED_DIRECTORY = /^(?:\.git|\.hg|\.svn|\.jj|node_modules|__pycache__|\.[^/]*cache[^/]*)$/i;
const SECRET = /(?:secret|credential|private[-_]?key|token|password|^\.env(?:\.|$)|\.pem$|\.key$)/i;
/** Names operating systems and editors leave behind while a person works. Such a file is compared like any other; the name only adds a note to the hold reason, because a name nobody checks is a place to hide a file. */
const LEFTOVER = /^(?:\.DS_Store|Thumbs\.db|desktop\.ini|\..+\.sw[a-p]|.+~|\.#.+)$/;
export const leftoverName = (path: string): boolean => LEFTOVER.test(path.slice(path.lastIndexOf("/") + 1));
const DEPENDENCY = /^node_modules$/i;
const sha = (data: Buffer | string) => createHash("sha256").update(data).digest("hex");
const times = (s: { mtimeMs: number; ctimeMs: number }) => `${Math.trunc(s.mtimeMs)}:${Math.trunc(s.ctimeMs)}`;

/** One hash over names, kinds, sizes and times below a dependency directory. Nothing is read, no link is followed. */
async function treeMark(top: string): Promise<{ mark: Mark; complete: boolean }> {
  const hash = createHash("sha256");
  let entries = 0, complete = true;
  async function walk(absolute: string, relative: string, depth: number): Promise<void> {
    if (!complete) return;
    if (depth > INVENTORY_LIMITS_TREE.depth) { complete = false; return; }
    const names: string[] = [];
    try { for await (const entry of await opendir(absolute)) names.push(entry.name); } catch { complete = false; return; }
    names.sort((a, b) => (a < b ? -1 : a > b ? 1 : 0));
    for (const name of names) {
      if (++entries > INVENTORY_LIMITS_TREE.entries) { complete = false; return; }
      const full = join(absolute, name), path = relative ? `${relative}/${name}` : name;
      try {
        const stat = await lstat(full);
        if (stat.isSymbolicLink()) hash.update(`l\0${path}\0${await readlink(full)}\n`);
        else if (stat.isDirectory()) { hash.update(`d\0${path}\n`); await walk(full, path, depth + 1); }
        else hash.update(`f\0${path}\0${stat.size}\0${times(stat)}\n`);
      } catch { complete = false; return; }
    }
  }
  await walk(top, "", 0);
  return { mark: `tree:${hash.digest("hex")}`, complete };
}

/** `version` 1 reproduces the reading of contract format 3, so that its snapshots still compare like with like. */
export async function takeInventory(root: string, version: 1 | 2 = 2): Promise<Inventory> {
  const found = new Map<string, Mark>(), notes: string[] = [];
  let complete = true, stopped = false, entries = 0, directories = 0, bytes = 0;
  const partial = (note: string) => { complete = false; if (!notes.includes(note)) notes.push(note); };
  const stop = (note: string) => { partial(note); stopped = true; };
  async function walk(relative: string, depth: number): Promise<void> {
    if (stopped) return;
    if (depth > INVENTORY_LIMITS.depth || directories >= INVENTORY_LIMITS.directories) { stop("Directory or depth limit reached."); return; }
    const absolute = join(root, relative);
    try {
      const stat = await lstat(absolute);
      if (stat.isSymbolicLink() || !stat.isDirectory() || await realpath(absolute) !== absolute) { partial("Linked or changed directory skipped."); return; }
      directories++;
      const names: { name: string; link: boolean; directory: boolean; file: boolean }[] = [];
      for await (const entry of await opendir(absolute)) {
        if (++entries > INVENTORY_LIMITS.entries) { stop("Directory-entry limit reached."); break; }
        names.push({ name: entry.name, link: entry.isSymbolicLink(), directory: entry.isDirectory(), file: entry.isFile() });
      }
      // Sorted, so that a reached limit cuts the same part of the tree on both readings.
      names.sort((a, b) => (a.name < b.name ? -1 : a.name > b.name ? 1 : 0));
      for (const entry of names) {
        if (stopped) break;
        const path = relative ? `${relative}/${entry.name}` : entry.name;
        if (entry.directory) {
          if (version === 2 && DEPENDENCY.test(entry.name)) {
            const tree = await treeMark(join(root, path));
            if (!tree.complete) partial("Dependency directory read only in part.");
            found.set(path, tree.mark);
          } else if (!SKIPPED_DIRECTORY.test(entry.name)) await walk(path, depth + 1);
          continue;
        }
        if (!entry.link && !entry.file) continue;
        if (found.size >= INVENTORY_LIMITS.files) { stop("File limit reached."); break; }
        try {
          const full = join(root, path);
          if (entry.link) { found.set(path, `link:${sha(await readlink(full))}`); continue; }
          const before = await lstat(full);
          if (!before.isFile()) { partial("Entry changed during the reading."); continue; }
          if (SECRET.test(entry.name)) { found.set(path, version === 2 ? `stat:${before.size}:${times(before)}` : `stat:${before.size}:${Math.trunc(before.mtimeMs)}`); continue; }
          if (before.size > INVENTORY_LIMITS.fileBytes) { found.set(path, version === 2 ? `size:${before.size}:${times(before)}` : `size:${before.size}`); continue; }
          if (bytes + before.size > INVENTORY_LIMITS.totalBytes) { stop("Total byte limit reached."); break; }
          const data = await readFile(full);
          bytes += data.length;
          found.set(path, `sha256:${sha(data)}`);
        } catch { partial("Unreadable or changed entry skipped."); }
      }
    } catch { partial("Unreadable or changed directory skipped."); }
  }
  await walk("", 0);
  return { complete, notes, entries: [...found].sort((a, b) => (a[0] < b[0] ? -1 : a[0] > b[0] ? 1 : 0)) };
}

/** Differences between two inventories, leaving out the paths the contract already observes by name. */
export function compareInventory(before: Inventory, now: Inventory, named: ReadonlySet<string>): Unnamed[] {
  const earlier = new Map(before.entries), later = new Map(now.entries), out: Unnamed[] = [];
  for (const [path, mark] of earlier) {
    if (named.has(path)) continue;
    const current = later.get(path);
    if (current === undefined) out.push({ path, status: "removed" });
    else if (current !== mark) out.push({ path, status: "changed" });
  }
  for (const path of later.keys()) if (!named.has(path) && !earlier.has(path)) out.push({ path, status: "created" });
  return out.sort((a, b) => (a.path < b.path ? -1 : a.path > b.path ? 1 : 0));
}

export function parseInventory(input: unknown): Inventory {
  const bad = () => new Error("Invalid snapshot inventory.");
  if (!input || typeof input !== "object" || Array.isArray(input)) throw bad();
  const v = input as Record<string, unknown>;
  if (Object.keys(v).some(k => !["complete", "notes", "entries"].includes(k)) || typeof v["complete"] !== "boolean") throw bad();
  const notes = v["notes"], entries = v["entries"];
  if (!Array.isArray(notes) || notes.length > 8 || notes.some(n => typeof n !== "string" || n.length > 120)) throw bad();
  if (!Array.isArray(entries) || entries.length > INVENTORY_LIMITS.files) throw bad();
  const seen = new Set<string>();
  const out = entries.map((entry): [string, Mark] => {
    if (!Array.isArray(entry) || entry.length !== 2) throw bad();
    const [path, mark] = entry as unknown[];
    if (typeof path !== "string" || !path || path.length > 1_024 || seen.has(path) || typeof mark !== "string" || !/^(?:sha256:[0-9a-f]{64}|link:[0-9a-f]{64}|tree:[0-9a-f]{64}|size:\d{1,16}(?::\d{1,16}:\d{1,16})?|stat:\d{1,16}:\d{1,16}(?::\d{1,16})?)$/.test(mark)) throw bad();
    seen.add(path);
    return [path, mark];
  });
  return { complete: v["complete"], notes: notes as string[], entries: out };
}

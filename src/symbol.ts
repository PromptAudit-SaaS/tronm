/** Bounded, read-only symbol discovery in one explicitly chosen project. No full text leaves the reader. */
import { opendir, lstat, realpath } from "node:fs/promises";
import { join } from "node:path";
import { checkedPath, projectRoot, readSource, type FileReceipt } from "./checkpoint";
import { outline } from "./skeleton";

export const SYMBOL_LIMITS = { matches: 20, files: 256, bytes: 2_097_152, entries: 4096, directories: 64, depth: 12 } as const;
export const SYMBOL_BOUNDARY = "Exact case-insensitive name matching in a bounded textual scan, not a parser or relevance judgement. Results contain names, kinds, paths, lines and file hashes, never bodies or source text. A partial scan is not proof that a symbol is absent. No network call, model call, execution or write.";
export interface SymbolMatch extends FileReceipt { line: number; name: string; kind: string }
export interface SymbolSearch { query: string; matches: SymbolMatch[]; scannedFiles: number; scannedBytes: number; complete: boolean; notes: string[]; boundary: string }
const SCRIPT = /\.(?:tsx?|jsx?|mjs|cjs)$/;
const blocked = (name: string) => name.startsWith(".") || /^(?:node_modules|vendor|credentials|secrets)$/i.test(name) || /(?:secret|credential|private[-_]?key|token|password)/i.test(name);

export async function findSymbols(directory: string, query: string): Promise<SymbolSearch> {
  if (!/^[A-Za-z_$][A-Za-z0-9_$]{0,79}$/.test(query)) throw new Error("Use one symbol name of at most 80 ASCII identifier characters, not a path or expression.");
  const root = await projectRoot(directory);
  const result: SymbolSearch = { query, matches: [], scannedFiles: 0, scannedBytes: 0, complete: true, notes: [], boundary: SYMBOL_BOUNDARY };
  let entries = 0, directories = 0, stopped = false;
  const partial = (note: string) => { result.complete = false; if (!result.notes.includes(note)) result.notes.push(note); };
  const stop = (note: string) => { partial(note); stopped = true; };
  async function walk(relative: string, depth: number): Promise<void> {
    if (stopped) return;
    if (depth > SYMBOL_LIMITS.depth || directories >= SYMBOL_LIMITS.directories) { stop("Directory or depth limit reached."); return; }
    const absolute = join(root, relative);
    try {
      const stat = await lstat(absolute);
      if (stat.isSymbolicLink() || !stat.isDirectory() || await realpath(absolute) !== absolute) { partial("Linked or changed directory skipped."); return; }
      directories++;
      const dir = await opendir(absolute);
      try {
        for await (const entry of dir) {
          if (stopped) break;
          if (++entries > SYMBOL_LIMITS.entries) { stop("Directory-entry limit reached."); break; }
          if (blocked(entry.name)) continue;
          const path = relative ? `${relative}/${entry.name}` : entry.name;
          if (entry.isSymbolicLink()) { partial("Linked entry skipped."); continue; }
          if (entry.isDirectory()) { await walk(path, depth + 1); continue; }
          if (!entry.isFile() || !SCRIPT.test(path)) continue;
          try { checkedPath(path); } catch { partial("Unsupported source path skipped."); continue; }
          if (result.scannedFiles >= SYMBOL_LIMITS.files) { stop("Source-file limit reached."); break; }
          try {
            // Check before allocating/reading, then enforce again against the actual read receipt.
            const size = (await lstat(join(root, path))).size;
            if (result.scannedBytes + size > SYMBOL_LIMITS.bytes) { stop("Total source-byte limit reached."); break; }
            const source = await readSource(root, path);
            if (result.scannedBytes + source.receipt.bytes > SYMBOL_LIMITS.bytes) { stop("Total source-byte limit reached."); break; }
            result.scannedFiles++; result.scannedBytes += source.receipt.bytes;
            const found = outline(source.text);
            if (!found.structureComplete) partial("A source structure was not recognised to its end.");
            for (const declaration of found.entries) {
              const text = declaration.text.trim();
              const named = /^(?:export\s+)?(?:default\s+)?(?:declare\s+)?(?:abstract\s+)?(?:async\s+)?(function\s*\*?|class|interface|type)\s+([A-Za-z_$][\w$]*)/.exec(text);
              const arrow = /^(?:export\s+)?(?:declare\s+)?(?:const|let|var)\s+([A-Za-z_$][\w$]*)/.exec(text);
              const name = named?.[2] ?? (text.includes("=>") ? arrow?.[1] : undefined);
              if (!name || name.toLowerCase() !== query.toLowerCase()) continue;
              if (result.matches.length >= SYMBOL_LIMITS.matches) { stop("Match limit reached; additional matches omitted."); break; }
              result.matches.push({ ...source.receipt, line: declaration.line, name, kind: named?.[1]?.replace(/\s|\*/g, "") ?? "function" });
            }
          } catch { partial("Unreadable, oversized, invalid UTF-8 or changed source skipped."); }
        }
      } finally {
        // for-await closes its handle, including early breaks.
        const after = await lstat(absolute);
        if (after.isSymbolicLink() || after.ino !== stat.ino || after.dev !== stat.dev || after.mtimeMs !== stat.mtimeMs || await realpath(absolute) !== absolute) partial("Directory changed during discovery.");
      }
    } catch { partial("Unreadable or changed directory skipped."); }
  }
  await walk("", 0);
  result.matches.sort((a, b) => a.path.localeCompare(b.path) || a.line - b.line);
  return result;
}

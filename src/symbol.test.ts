import { expect, test } from "bun:test";
import { mkdtemp, mkdir, rm, symlink, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { findSymbols, SYMBOL_LIMITS } from "./symbol";
const project = async (run: (root: string) => Promise<void>) => { const root = await mkdtemp(join(tmpdir(), "tronm-symbol-")); try { await run(root); } finally { await rm(root, {recursive:true,force:true}); } };
test("exact case-insensitive names, kinds and hashes without source text", async () => project(async root => {
 await mkdir(join(root,"src")); await writeFile(join(root,"src/a.ts"), "export function Load(id: string) { return 'PRIVATE_BODY'; }\nclass Load {}\ninterface Load {}\ntype Load = 'PRIVATE_TYPE';\nconst Load = () => 42;\nfunction loadMore() {}\n");
 const f = await findSymbols(root,"load"); expect(f.matches.map(m=>m.kind)).toEqual(["function","class","interface","type","function"]); expect(f.matches.map(m=>m.line)).toEqual([1,2,3,4,5]); expect(f.matches.every(m=>m.path === "src/a.ts" && /^[a-f0-9]{64}$/.test(m.sha256))).toBe(true); expect(JSON.stringify(f)).not.toContain("PRIVATE"); expect(f.complete).toBe(true);
}));
test("strings, comments, nested bodies and partial names do not match", async () => project(async root => {
 await writeFile(join(root,"a.js"), "// function wanted() {}\nconst text = 'function wanted() {}';\nfunction other() { function wanted() {} }\nfunction wantedMore() {}\n"); expect((await findSymbols(root,"wanted")).matches).toEqual([]);
}));
test("hidden, secret and dependency paths are excluded", async () => project(async root => {
 for(const dir of [".git","node_modules","vendor","credentials","secrets","private-key"]) { await mkdir(join(root,dir)); await writeFile(join(root,dir,"a.ts"),"function wanted() {}"); }
 for(const file of [".env","password.ts","token.ts"]) await writeFile(join(root,file),"function wanted() {}");
 const f=await findSymbols(root,"wanted"); expect(f.scannedFiles).toBe(0); expect(f.matches).toEqual([]);
}));
test("links are not followed and coverage is partial", async () => project(async root => {
 const outside=await mkdtemp(join(tmpdir(),"tronm-outside-")); try { await writeFile(join(outside,"a.ts"),"function wanted() {}"); await symlink(outside,join(root,"linked")); await symlink(join(outside,"a.ts"),join(root,"a.ts")); const f=await findSymbols(root,"wanted"); expect(f.matches).toEqual([]); expect(f.complete).toBe(false); } finally { await rm(outside,{recursive:true,force:true}); }
}));
test("match cap exposes omissions", async () => project(async root => {
 await writeFile(join(root,"a.ts"),Array.from({length:21},()=>"function wanted() {}").join("\n")); const f=await findSymbols(root,"wanted"); expect(f.matches.length).toBe(20); expect(f.complete).toBe(false); expect(f.notes.join()).toContain("Match limit");
}));
test("oversized, invalid UTF-8 and broken sources cause partial results", async () => project(async root => {
 await writeFile(join(root,"a.ts"),"x".repeat(131073)); await writeFile(join(root,"b.ts"),"function other() {\n"); await writeFile(join(root,"c.ts"),Buffer.from([255])); const f=await findSymbols(root,"wanted"); expect(f.complete).toBe(false); expect(f.notes.length).toBe(2);
}));
test("file and byte budgets are enforced", async () => project(async root => {
 for(let i=0;i<257;i++) await writeFile(join(root,`f${i}.ts`),"function other() {}\n"); const f=await findSymbols(root,"wanted"); expect(f.scannedFiles).toBe(256); expect(f.complete).toBe(false);
 for(let i=0;i<257;i++) await rm(join(root,`f${i}.ts`)); for(let i=0;i<22;i++) await writeFile(join(root,`f${i}.ts`)," ".repeat(100000)); const b=await findSymbols(root,"wanted"); expect(b.scannedBytes).toBeLessThanOrEqual(SYMBOL_LIMITS.bytes); expect(b.complete).toBe(false); expect(b.notes.join()).toContain("byte limit");
}));
test("invalid names and roots are refused", async () => project(async root => {
 for(const name of ["","../a","a*","a.b","a".repeat(81)]) await expect(findSymbols(root,name)).rejects.toThrow(); await expect(findSymbols("/","wanted")).rejects.toThrow();
}));
test("depth, directory and entry caps stop excessive discovery", async () => project(async root => {
 let path=root; for(let i=0;i<14;i++) { path=join(path,"d"); await mkdir(path); } let f=await findSymbols(root,"wanted"); expect(f.complete).toBe(false); expect(f.notes.join()).toContain("depth limit");
 await rm(join(root,"d"),{recursive:true});
 for(let i=0;i<65;i++) await mkdir(join(root,`d${i}`)); f=await findSymbols(root,"wanted"); expect(f.complete).toBe(false); expect(f.notes.join()).toContain("Directory");
 for(let i=0;i<65;i++) await rm(join(root,`d${i}`),{recursive:true});
 for(let i=0;i<4097;i++) await writeFile(join(root,`f${i}.txt`),""); f=await findSymbols(root,"wanted"); expect(f.complete).toBe(false); expect(f.notes.join()).toContain("entry limit");
}));

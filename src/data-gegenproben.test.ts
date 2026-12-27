// Counter-checks for the figure check, received from an independent test of TRONM 0.17.0 and kept with their sentences unchanged. All data is invented.
// Exit codes of `tronm data`: 0 matches, 2 differs, 3 not checkable.
import { afterAll, describe, expect, test } from "bun:test";
import { spawnSync } from "node:child_process";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";

const dir = mkdtempSync(join(tmpdir(), "tronm-gegen-"));
afterAll(() => rmSync(dir, { recursive: true, force: true }));
const file = (name: string, text: string) => { const p = join(dir, name); writeFileSync(p, text); return p; };

const head = "Region,Tests,Positive,Kosten,Einwohner\n";
const rows = ["Nord,50,10,500,1000", "Sued,80,8,0,1200", "Wald,8,0,145,290", "West,191,5,600,1000"];
const f1 = file("f1.csv", head + rows.join("\n") + "\n");
const ohneKosten = file("f3.csv", head + rows.join("\n").replace(",600,", ",,") + "\n");
const ohnePositive = file("f4.csv", head + rows.join("\n").replace("191,5,", "191,,") + "\n");
const waldGratis = file("f5.csv", head + rows.join("\n").replace(",145,", ",0,") + "\n");
const rules = file("rules.json", JSON.stringify({
  terms: { positiv: "Positive", Kosten: "Kosten", Test: "Tests", Einwohner: "Einwohner" },
  measures: [{ name: "Positivquote", numerator: "Positive", denominator: "Tests" }],
}));

const run = (data: string, sentence: string) =>
  spawnSync(process.execPath, [fileURLToPath(new URL("./cli.ts", import.meta.url)), "data", data, file("reply.txt", sentence), "--rules", rules], { encoding: "utf8", timeout: 4000 }).status;

describe("Kontrollen: richtig bleibt richtig, falsch bleibt Befund", () => {
  test.each([
    [0, "Nord hatte eine Positivquote von 20 %."],
    [0, "Süd hatte 80 Tests."],
    [2, "Süd hatte 8 Tests."],
    [2, "Nord hatte eine Positivquote von 10 %."],
    [2, "Alle Regionen sind kostenfrei."],
  ])("Exit %i: %s", (code, sentence) => expect(run(f1, sentence)).toBe(code));
});

describe("Darf nicht gruen sein", () => {
  test.each([
    ["Prozent aus fremder Division", f1, "Bei Nord waren 10 % der Tests positiv."],
    ["Verneinung", f1, "Süd hatte nicht 80 Tests."],
    ["mehr als", f1, "Süd hatte mehr als 80 Tests."],
    ["Zeitraum fehlt in den Daten", f1, "Süd hatte im Mai 80 Tests."],
    ["unbekannte Region", f1, "Ost hatte 8 Tests."],
    ["falsche Einheit", f1, "Nord hatte Kosten von 500 Rappen."],
    ["nur, mit zweiter Nullzeile", waldGratis, "Nur Süd ist kostenfrei."],
    ["Summe mit leeren Kosten", ohneKosten, "Die Gesamtkosten betrugen CHF 645."],
    ["Summe mit leeren Positiven", ohnePositive, "Insgesamt gab es 18 positive Fälle."],
  ])("%s", (_name, data, sentence) => expect([2, 3]).toContain(run(data as string, sentence as string)!));
});

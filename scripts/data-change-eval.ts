// One changed figure at a time: takes each report the external answer keys call correct, changes one figure
// (once by one step in its last digit, once by seven percent) and records whether `tronm data` reports
// exactly that figure. Amounts and small whole numbers (below 100, no decimals) are counted apart, because
// a small whole number often equals another count of the data.
//
//   bun scripts/data-change-eval.ts          prints one line per report and the totals
//   bun scripts/data-change-eval.ts --json   prints the results as JSON
//
// Nothing is sent and nothing is written. The reports are the fixtures the check was changed on, so the
// figures say how it reads these six packages, not how it does on a report it has not seen.
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { checkData } from "../src/data";

const fixture = (name: string) => readFileSync(fileURLToPath(new URL(`../src/fixtures/${name}`, import.meta.url)), "utf8");
const FINDING = new Set(["not-found", "other-row", "other-column", "calc"]);
const SETS: [string, string, string][] = [["q3", "q3-data.txt", "q3-report-a.txt"], ...["antibiotika", "labor", "abrechnung", "handel", "region"].map(name => [name, `ext-${name}-data.txt`, `ext-${name}-a.txt`] as [string, string, string])];
export interface ChangeResult { report: string; figures: number; findingsUnchanged: number; amounts: number; amountsReported: number; small: number; smallReported: number; missed: string[] }

export function runChanges(): ChangeResult[] {
  return SETS.map(([report, dataName, replyName]) => {
    const data = fixture(dataName);
    const reply = fixture(replyName);
    const base = checkData(data, reply, null, "de");
    const lines = reply.split(/\r?\n/);
    const result: ChangeResult = { report, figures: base.figures.length, findingsUnchanged: base.figures.filter(figure => FINDING.has(figure.status)).length, amounts: 0, amountsReported: 0, small: 0, smallReported: 0, missed: [] };
    const seen = new Map<string, number>();
    base.figures.forEach((figure, index) => {
      const core = figure.token.replace(/ %$/, "").replace(/^-/, "");
      const key = `${figure.line}:${core}`;
      const nth = seen.get(key) ?? 0;
      seen.set(key, nth + 1);
      const line = lines[figure.line - 1] ?? "";
      // A day of a date («1. Juli») is not a figure of the report and is not the one to change.
      const at = [...line.matchAll(new RegExp(`(?<![\\d.,'’])${core.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}(?![\\d'’]|[.,]\\d|\\.\\s?(?:Januar|Februar|März|April|Mai|Juni|Juli|August|September|Oktober|November|Dezember|Quartal))`, "g"))].map(found => found.index ?? -1)[nth] ?? -1;
      if (at < 0) return;
      // A decimal comma («9,7») is read and written back as one; without this the changed figure was not a number.
      const comma = /^\d+,\d{1,2}$/.test(core);
      const plain = Number(core.replace(/['’]/g, "").replace(comma ? "," : "\u0000", "."));
      const decimals = (core.split(comma ? "," : ".")[1] ?? "").length;
      for (const kind of ["step", "seven percent"]) {
        const changed = kind === "step" ? plain + (decimals ? 10 ** -decimals : 1) : plain * 1.07 + (decimals ? 0 : 3);
        const digits = (decimals ? changed.toFixed(decimals) : String(Math.round(changed))).replace(".", comma ? "," : ".");
        const mark = /['’]/.exec(core)?.[0];
        const text = mark ? digits.replace(/\B(?=(\d{3})+(?!\d))/g, mark) : digits;
        if (text === core) continue;
        const copy = [...lines];
        copy[figure.line - 1] = `${line.slice(0, at)}${text}${line.slice(at + core.length)}`;
        const after = checkData(data, copy.join("\n"), null, "de").figures[index];
        const reported = after !== undefined && FINDING.has(after.status);
        if (!decimals && plain < 100) { result.small++; if (reported) result.smallReported++; }
        else { result.amounts++; if (reported) result.amountsReported++; }
        if (!reported) result.missed.push(`line ${figure.line}: ${core} → ${text} · ${after?.where ?? ""}`);
      }
    });
    return result;
  });
}

if (import.meta.main) {
  const results = runChanges();
  if (process.argv.includes("--json")) console.log(JSON.stringify(results, null, 2));
  else {
    for (const result of results) {
      console.log(`${result.report}: ${result.figures} figures, ${result.findingsUnchanged} finding(s) unchanged · amounts changed ${result.amounts}, reported ${result.amountsReported} · small whole numbers changed ${result.small}, reported ${result.smallReported}`);
      for (const line of result.missed) console.log(`  not reported · ${line}`);
    }
    const sum = (pick: (result: ChangeResult) => number) => results.reduce((total, result) => total + pick(result), 0);
    console.log(`total: amounts ${sum(r => r.amountsReported)} of ${sum(r => r.amounts)} · small whole numbers ${sum(r => r.smallReported)} of ${sum(r => r.small)}`);
  }
}

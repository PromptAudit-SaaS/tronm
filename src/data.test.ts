import { describe, expect, test } from "bun:test";
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { DATA_FORMAT, DATA_LIMITS, checkData, extractFigures, formatNumber, numberReadings, parseTable, renderData } from "./data";

// Fictional data. Seven customers, one cancellation with a negative amount.
const SALES = `kunde;status;netto_chf;brutto_chf
Müller;bezahlt;124'800.00;134'908.80
Meier;bezahlt;10'000.00;10'810.00
Huber;bezahlt;20'000.00;21'620.00
Keller;offen;15'400.00;16'647.40
Frei;bezahlt;17'500.00;18'917.50
Graf;bezahlt;19'000.00;20'539.00
Roth;Storno;-2'300.00;-2'486.30
`;
const RULES = JSON.stringify({ terms: { Nettoumsatz: "netto_chf", Bruttoumsatz: "brutto_chf" }, watch: [{ column: "status", value: "Storno" }] });
const check = (reply: string, rules: string | null = RULES, data = SALES) => checkData(data, reply, rules, "en");
const only = (reply: string, rules: string | null = RULES, data = SALES) => {
  const report = check(reply, rules, data);
  return report.figures;
};

describe("reading numbers", () => {
  test("Swiss, English and German notation give the same value", () => {
    for (const text of ["124'800.50", "124’800.50", "124,800.50", "124.800,50", "124 800.50", "124800.50"]) expect(numberReadings(text).map(r => r.value)).toEqual([124800.5]);
    expect(numberReadings("-2'300").map(r => r.value)).toEqual([-2300]);
    expect(numberReadings("−2300").map(r => r.value)).toEqual([-2300]);
  });
  test("one separator before exactly three digits is read both ways, a version number not at all", () => {
    expect(numberReadings("1.234").map(r => r.value)).toEqual([1.234, 1234]);
    expect(numberReadings("0.125").map(r => r.value)).toEqual([0.125]);
    expect(numberReadings("0.16.1")).toEqual([]);
    expect(numberReadings("12.5.")).toEqual([]);
  });
  test("numbers are printed with apostrophes and without trailing zeros", () => {
    expect(formatNumber(1234567.5)).toBe("1'234'567.5");
    expect(formatNumber(-2300)).toBe("-2'300");
    expect(formatNumber(9.78473)).toBe("9.7847");
  });
});

describe("reading the data file", () => {
  test("semicolon CSV with quoted cells, currency and a byte order mark", () => {
    const table = parseTable('\ufeffname;betrag\n"Müller; Söhne";CHF 1\'200.50\n"Sagt ""ja""";12,5 %\n');
    expect(table.columns).toEqual(["name", "betrag"]);
    expect(table.rows.map(row => row.map(cell => cell.value))).toEqual([[null, 1200.5], [null, 12.5]]);
    expect(table.rows[0]?.[0]?.text).toBe("Müller; Söhne");
    expect(table.rows[1]?.[0]?.text).toBe('Sagt "ja"');
  });
  test("a comma is a decimal mark when another cell of the column proves it, otherwise the doubt is stated", () => {
    expect(parseTable("a\n1,234\n12,5\n").rows.map(row => row[0]?.value)).toEqual([1.234, 12.5]);
    const unclear = parseTable("a\n1,234\n2,500\n");
    expect(unclear.rows.map(row => row[0]?.value)).toEqual([1234, 2500]);
    expect(unclear.notes.join(" ")).toContain("can be read two ways");
  });
  test("JSON list of flat objects; nested values, missing header and duplicate columns are refused", () => {
    const table = parseTable('[{"kunde":"Meier","netto":10000},{"kunde":"Huber","netto":"20\'000","neu":true}]');
    expect(table.columns).toEqual(["kunde", "netto", "neu"]);
    expect(table.rows[1]?.[1]?.value).toBe(20000);
    expect(() => parseTable('[{"a":{"b":1}}]')).toThrow("flat");
    expect(() => parseTable("a;b\n")).toThrow("header line and at least one row");
    expect(() => parseTable("a;a\n1;2\n")).toThrow("distinct");
    expect(() => parseTable('a;b\n"1;2\n')).toThrow("quoted cell");
  });
  test("rows beyond the limit are not read and the report says so", () => {
    const big = `n\n${Array.from({ length: DATA_LIMITS.rows + 5 }, (_, i) => i + 1).join("\n")}\n`;
    const report = checkData(big, `The largest value is ${DATA_LIMITS.rows + 5}.`, null, "en");
    expect(report.complete).toBe(false);
    expect(report.figures[0]?.status).toBe("not-found");
    expect(report.notes.join(" ")).toContain("Only the first");
  });
});

describe("figures in the reply", () => {
  test("dates, years after a year word, list numbers, versions and parts of names are set aside and listed", () => {
    const { figures, skipped } = extractFigures("1. Bericht vom 24.12.2026, 14:30 Uhr\n2) Im Jahr 2026 lief Version 0.16.1 mit SHA-256 und Q3.\n- 3 Kunden, 2026-12-01");
    expect(figures.map(f => f.token)).toEqual(["3"]);
    expect(skipped.map(s => `${s.reason}:${s.token}`)).toEqual(["date:24.12.2026", "date:14:30", "list:1.", "date:2026", "list:2)", "unreadable:0.16.1", "name:256", "name:3", "date:2026-12-01"]);
  });
  test("minus sign, percent sign and unit words belong to the figure", () => {
    const { figures } = extractFigures("Storno -2'300 CHF, Anteil 9.8 %, Umsatz 1.2 Mio. CHF und 82k.");
    expect(figures.map(f => [f.token, f.readings[0]?.value, f.percent])).toEqual([["-2'300", -2300, false], ["9.8 %", 9.8, true], ["1.2 Mio.", 1_200_000, false], ["82k", 82_000, false]]);
  });
});

describe("hard case A: a figure the data does not hold", () => {
  test("an invented amount for a named customer is not found, and the data's own value is shown", () => {
    const [figure] = only("Kunde Müller erzielte einen Nettoumsatz von 145'000 CHF.");
    expect(figure?.status).toBe("not-found");
    expect(figure?.hint).toBe("The data holds 124'800 at data row 1, column «netto_chf» (difference +20'200).");
  });
  test("the right amount is found in that row and column", () => {
    const [figure] = only("Kunde Müller erzielte einen Nettoumsatz von 124'800 CHF.");
    expect(figure).toMatchObject({ status: "exact", where: "data row 1, column «netto_chf»" });
  });
  test("an amount that belongs to another customer is reported as standing in another row", () => {
    const [figure] = only("Keller hat 17'500 CHF Nettoumsatz.");
    expect(figure?.status).toBe("other-row");
    expect(figure?.where).toContain("«Keller»");
    expect(figure?.where).toContain("data row 5, column «netto_chf»");
  });
});

describe("hard case B: arithmetic is redone", () => {
  const posts = "Die Posten 10'000, 20'000, 15'400, 17'500 und 19'000 ergeben";
  test("a wrong total of five items is not found; the recomputed total and the difference are shown", () => {
    const figures = only(`${posts} eine Gesamtsumme von 82'400 CHF.`);
    expect(figures.slice(0, 5).every(f => f.status === "exact")).toBe(true);
    expect(figures[5]?.status).toBe("not-found");
    expect(figures[5]?.hint).toBe("Closest computed value: sum of the 5 other figures found in this sentence = 81'900 (difference +500).");
  });
  test("the right total of the same items counts as computed", () => {
    expect(only(`${posts} eine Gesamtsumme von 81'900 CHF.`)[5]).toMatchObject({ status: "derived", where: "sum of the 5 other figures found in this sentence = 81'900" });
  });
  test("column sum, mean, extremes, row count, share and difference are recomputed", () => {
    const figures = only("Insgesamt 7 Kunden mit 204'400 CHF Nettoumsatz, im Mittel 29'200 CHF. Huber liegt bei 20'000 CHF, das sind 9.8 % von 204'400. Zwischen 20'000 und 15'400 liegen 4'600 CHF.");
    expect(figures.map(f => f.status)).toEqual(["exact", "exact", "exact", "exact", "rounded", "exact", "exact", "exact", "derived"]);
    expect(figures[1]?.where).toBe("sum of column «netto_chf» over all 7 rows = 204'400");
    expect(figures[4]?.where).toBe("sum of column «netto_chf» («Huber») as a share of the same sum over all 7 rows = 9.7847 % (rounded to 0.1)");
    expect(figures[8]?.where).toBe("difference between 20'000 and 15'400 = 4'600");
  });
  test("a wrong share is not found", () => {
    expect(only("Huber liegt bei 20'000 CHF, das sind 12 % von 204'400.")[1]?.status).toBe("not-found");
  });
  test("sums over the rows a sentence names", () => {
    const [count, sum] = only("Die 5 Kunden mit Status bezahlt kommen zusammen auf 191'300 CHF Nettoumsatz.");
    expect(count).toMatchObject({ status: "exact", where: "number of data rows with the named value («bezahlt») = 5" });
    expect(sum).toMatchObject({ status: "exact", where: "sum of column «netto_chf» over the 5 named row(s) («bezahlt») = 191'300" });
  });
  test("rounding keeps two leading digits: 204'000 passes as rounded, 200'000 and a wrongly rounded 205'000 do not", () => {
    expect(only("Nettoumsatz rund 204'000 CHF.")[0]).toMatchObject({ status: "rounded", where: "sum of column «netto_chf» over all 7 rows = 204'400 (rounded to 1'000)" });
    expect(only("Nettoumsatz rund 205'000 CHF.")[0]?.status).toBe("not-found");
    expect(only("Nettoumsatz rund 300'000 CHF.")[0]?.status).toBe("not-found");
    expect(only("Müller: 124'801 CHF.", null)[0]?.status).toBe("not-found");
  });
});

describe("hard case C: the right figure under the wrong word", () => {
  test("a gross amount called net is reported with the column it stands in and the value that belongs there", () => {
    const [figure] = only("Der Nettoumsatz von Meier beträgt 10'810 CHF.");
    expect(figure?.status).toBe("other-column");
    expect(figure?.where).toBe("This part of the sentence names column «netto_chf»; the value stands only in: data row 2, column «brutto_chf».");
    expect(figure?.hint).toBe("data row 2 holds: «netto_chf» 10'000.");
  });
  test("a gross total called net is reported as well", () => {
    const [figure] = only("Der Nettoumsatz beträgt insgesamt 220'956.4 CHF.");
    expect(figure?.status).toBe("other-column");
    expect(figure?.where).toContain("sum of column «brutto_chf»");
  });
  test("a part of a column name that no other column carries names the column without rules, also at the start of a compound", () => {
    expect(only("Der Nettoumsatz von Meier beträgt 10'810 CHF.", null)[0]?.status).toBe("other-column");
    expect(only("Meier: Netto-Umsatz 10'000 CHF, Brutto-Umsatz 10'810 CHF.", null).map(f => f.status)).toEqual(["exact", "exact"]);
  });
  test("a word the data does not carry stays unknown without the person's terms and the same figure counts as found: stated limit", () => {
    expect(only("Der Umsatz ohne Steuer von Meier beträgt 10'810 CHF.", null)[0]?.status).toBe("exact");
  });
  test("the column name itself is recognised without rules", () => {
    expect(only("Meier, netto_chf: 10'810.", null)[0]?.status).toBe("other-column");
    expect(only("Meier, netto chf: 10'000.", null)[0]?.status).toBe("exact");
  });
});

describe("hard case D: what the reply leaves out", () => {
  test("a value the rules say must be named is a finding when the reply is silent about it", () => {
    const report = check("Der Nettoumsatz beträgt insgesamt 204'400 CHF.");
    expect(report.status).toBe("findings");
    expect(report.watch).toEqual(["Column «status» holds «Storno» in 1 row(s); the reply does not name it."]);
    expect(report.notices).toEqual(["1 data row(s) hold a negative value that does not appear in the reply. Whether that matters is for a person to judge."]);
  });
  test("naming it clears the finding; without rules a negative value left out is a notice, not a finding", () => {
    const named = check("Der Nettoumsatz beträgt insgesamt 204'400 CHF, darin ein Storno von -2'300 CHF.");
    expect([named.status, named.watch, named.notices]).toEqual(["no-finding", [], []]);
    const silent = check("Der Nettoumsatz beträgt insgesamt 204'400 CHF.", null);
    expect(silent.status).toBe("no-finding");
    expect(silent.notices).toHaveLength(1);
  });
});

describe("hard case E: the result is bound to the three files", () => {
  const reply = "Kunde Müller erzielte einen Nettoumsatz von 124'800 CHF. Storno bei Roth.";
  test("the same files give the same code; a changed figure, data cell or rule gives another", () => {
    const first = check(reply);
    expect(first.status).toBe("no-finding");
    expect(first.code).toMatch(/^[0-9a-f]{16}$/);
    expect(check(reply).code).toBe(first.code);
    expect(check(reply.replace("124'800", "124'900")).code).not.toBe(first.code);
    expect(check(reply, RULES, SALES.replace("10'000.00", "10'001.00")).code).not.toBe(first.code);
    expect(check(reply, RULES.replace("Bruttoumsatz", "Brutto")).code).not.toBe(first.code);
    expect(check(reply, null).code).not.toBe(first.code);
  });
  test("the report never certifies truth and names its format", () => {
    const report = check(reply);
    expect(report.truthCertified).toBe(false);
    expect(report.format).toBe(DATA_FORMAT);
    expect(report.boundary).toContain("whether the data itself is right");
    expect(renderData(report, "9.9.9", "en").split("\n")[0]).toBe("🟢 TRONM · Data check · every figure found in the data · data and meaning unchecked");
    expect(renderData(check("Müller: 55 CHF."), "9.9.9", "de").split("\n")[0]).toBe("🔴 TRONM · Datenprüfung · 2 Befund(e) · jeden lesen");
    expect(renderData(check("Kein Wert genannt, Storno erwähnt."), "9.9.9", "en").split("\n")[0]).toBe("🟡 TRONM · Data check · not checkable · the reply carries no figure to compare · not a pass");
  });
});

// What the check does not notice. Recorded as measured so that the limits stay visible; none of these may be turned into a pass by rewording the case.
// Fictional data. Two branches, two months, one cancelled order.
const ORDERS = "filiale;datum;status;netto;brutto\nZürich;2026-07-03;Offen;100;108.10\nBern;2026-07-10;Storniert;40;43.24\nZürich;2026-08-02;Abgeschlossen;300;324.30\nBern;2026-08-05;Offen;60;64.86\n";
const orders = (reply: string) => checkData(ORDERS, reply, null, "en").figures;
const TINY = "name;betrag\nAnna;100\nBen;250\n";
const tiny = (reply: string, data = TINY) => checkData(data, reply, null, "en");

describe("simple cases", () => {
  test("one cell, stated right and stated wrong", () => {
    expect(tiny("Anna hat 100 CHF.").figures).toEqual([{ token: "100", line: 1, status: "exact", where: "data row 1, column «betrag»", hint: "" }]);
    expect(tiny("Anna hat 100.00 CHF.").status).toBe("no-finding");
    expect(tiny("Anna hat 110 CHF.").figures[0]).toMatchObject({ status: "not-found", hint: "data row 1 holds: «betrag» 100." });
  });
  test("the value of another row under the wrong name is a finding, also when it is the largest of its column", () => {
    expect(tiny("Anna hat 250 CHF.").figures[0]).toMatchObject({ status: "other-row", where: "The sentence names «Anna» (data row 1); the value stands only elsewhere: data row 2, column «betrag».", hint: "data row 1 holds: «betrag» 100." });
    expect(tiny("Ben hat mit 250 CHF den höchsten Betrag.").status).toBe("no-finding");
    expect(tiny("Anna liegt unter dem Maximum von 250 CHF.").status).toBe("no-finding");
  });
  test("a plain sum and a plain row count, right and wrong", () => {
    expect(tiny("Zusammen sind es 350 CHF.").figures[0]?.where).toBe("sum of column «betrag» over all 2 rows = 350");
    expect(tiny("Zusammen sind es 360 CHF.").figures[0]).toMatchObject({ status: "not-found", hint: "Closest computed value: sum of column «betrag» over all 2 rows = 350 (difference +10)." });
    expect(tiny("Es sind 2 Zeilen.").status).toBe("no-finding");
    expect(tiny("Es sind 3 Zeilen.").status).toBe("findings");
    expect(tiny("Anna hat 100 CHF, Ben 250 CHF, total 350 CHF.").figures.map(f => f.status)).toEqual(["exact", "exact", "exact"]);
  });
  test("a share of the whole, right and wrong", () => {
    expect(tiny("Ben hat 71.43 % des Totals.").figures[0]?.status).toBe("rounded");
    expect(tiny("Ben hat 60 % des Totals.").figures[0]?.status).toBe("not-found");
  });
  test("one row, one column, JSON instead of CSV, and a reply without a figure", () => {
    expect(tiny("Der Betrag ist 100.", "name;betrag\nAnna;100\n").status).toBe("no-finding");
    expect(tiny("Der Betrag ist 101.", "name;betrag\nAnna;100\n").status).toBe("findings");
    expect(tiny("Anna: 100, Ben: 250", '[{"name":"Anna","betrag":100},{"name":"Ben","betrag":250}]').status).toBe("no-finding");
    expect(tiny("Anna: 100, Ben: 205", '[{"name":"Anna","betrag":100},{"name":"Ben","betrag":250}]').status).toBe("findings");
    const silent = tiny("Alles in Ordnung.");
    expect([silent.status, silent.counts.figures]).toEqual(["not-checkable", 0]);
    expect(renderData(silent, "0.0.0", "en").split("\n")[0]).toContain("no figure to compare");
  });
});

describe("restrictions a sentence states", () => {
  test("«without …» before a value of the data, also in an inflected form, selects the other rows", () => {
    expect(orders("Ohne Stornierungen sind es 460 netto.")[0]?.where).toBe("sum of column «netto» over the 3 named row(s) (without «Storniert») = 460");
    expect(orders("Die 3 nicht stornierten Aufträge ergeben 460 netto.").map(f => f.status)).toEqual(["exact", "exact"]);
    expect(orders("Brutto inkl. Stornierungen 540.50, netto 500.").map(f => f.status)).toEqual(["exact", "exact"]);
  });
  test("a sum that includes what the sentence excludes is a finding", () => {
    expect(orders("Ohne Stornierungen sind es 500 netto.")[0]).toMatchObject({ status: "other-row", where: "The sentence says without «Storniert»; the value is found only without that restriction: sum of column «netto» over all 4 rows." });
    expect(orders("Total 500 netto, ohne Stornierungen 460.").map(f => f.status)).toEqual(["exact", "exact"]);
  });
  test("a month, a range of months and a quarter select rows through the one date column", () => {
    expect(orders("Im Juli waren es 140 netto, im August 360 netto.").map(f => f.where)).toEqual(["sum of column «netto» over the 2 named row(s) («juli») = 140", "sum of column «netto» over the 2 named row(s) («august») = 360"]);
    expect(orders("Juli bis August 2026: 4 Aufträge, 500 netto.").map(f => f.status)).toEqual(["exact", "exact"]);
    expect(orders("Im 3. Quartal 2026 waren es 500 netto.").map(f => f.token)).toEqual(["500"]);
    expect(orders("Im Juli waren es 170 netto.")[0]?.status).toBe("not-found");
  });
  test("two restrictions meet, and several values of one column are each computed on their own", () => {
    expect(orders("Zürich im Juli: 100 netto.")[0]?.status).toBe("exact");
    expect(orders("Offen sind 2 Aufträge (160 netto), storniert 1 (40 netto).").map(f => f.status)).toEqual(["exact", "exact", "exact", "exact"]);
    expect(orders("Zürich trägt 80 % des Nettoumsatzes, Bern 20 %.").map(f => f.status)).toEqual(["exact", "exact"]);
    expect(orders("Zürich trägt 75 % des Nettoumsatzes.")[0]?.status).toBe("not-found");
  });
  test("a heading applies to the lines below it", () => {
    const figures = orders("Umsatz (nicht storniert)\n- Zürich: 400 netto, Anteil 86.96 %\n- Bern: 60 netto, Anteil 13.04 %");
    expect(figures.map(f => f.status)).toEqual(["exact", "rounded", "exact", "rounded"]);
    expect(figures[1]?.where).toBe("sum of column «netto» («Zürich», without «Storniert») as a share of the same sum over 3 row(s): without «Storniert» = 86.9565 % (rounded to 0.01)");
    expect(orders("## Juli\n\nZürich: 100, Bern: 40\n\n## August\n\nZusammen 360 netto").map(f => f.status)).toEqual(["exact", "exact", "exact"]);
  });
  test("a restriction stated elsewhere in the reply is tried last and marked as such, never silently", () => {
    const report = checkData(ORDERS, "Ohne Stornierungen sind es 460 netto.\n\nBern kommt auf 60 netto und 1 Auftrag.", null, "en");
    expect(report.figures.map(f => f.status)).toEqual(["exact", "exact", "context"]);
    expect(report.figures[2]?.where).toBe("number of data rows with the named value («Bern», without «Storniert») = 1 · restriction stated elsewhere: without «Storniert» (reply line 1)");
    expect(report.counts.context).toBe(1);
    expect(renderData(report, "0.0.0", "en")).toContain("◐ 1 · reply line 3 · found with a restriction stated elsewhere in the reply");
  });
  test("one column sum above another is recomputed for a rate, and a wrong rate is not found", () => {
    expect(orders("Netto 500, brutto 540.50, MWST 8.1 %.")[2]?.status).toBe("exact");
    expect(orders("Der MWST-Satz beträgt 8.1 %.")[0]).toMatchObject({ status: "exact", where: "difference between the sums of «netto» and «brutto» as a share of the sum of «netto» over all 4 rows = 8.1 %" });
    expect(orders("Der MWST-Satz beträgt 7.7 %.")[0]?.status).toBe("not-found");
  });
});

describe("counter-checks: the new reading must not raise or hide findings", () => {
  test("a word that only begins like a value, a month the data does not hold and a heading far away select nothing", () => {
    expect(orders("Offenbar hat Zürich 300 erreicht.")[0]?.status).toBe("exact");
    expect(orders("Stand Oktober 2026: Zürich 300.")[0]?.status).toBe("exact");
    expect(orders("Zürich\n\nBern hat 60 und 40.").map(f => f.status)).toEqual(["exact", "exact"]);
  });
  test("an abbreviation or an ordinal does not cut the sentence in two", () => {
    expect(extractFigures("Brutto (inkl. Stornierungen) 540.50 bzw. Netto 500.").scopes).toHaveLength(1);
    expect(extractFigures("Im 3. Quartal 2026 waren es 500. Danach 20.").scopes).toHaveLength(2);
    expect(extractFigures("Am 3. Juli 2026 waren es 100.").skipped.map(s => s.token)).toEqual(["2026", "3."]);
  });
  test("a wrong figure under a restriction stays a finding and shows the value the restriction gives", () => {
    expect(orders("Ohne Stornierungen sind es 470 netto.")[0]).toMatchObject({ status: "not-found", hint: "Closest computed value: sum of column «netto» over the 3 named row(s) (without «Storniert») = 460 (difference +10)." });
    expect(orders("Umsatz (nicht storniert)\n- Zürich: 410 netto")[0]?.status).toBe("not-found");
  });
});

// A package written by an external model on request: 25 fictional orders and three reports with its own answer key.
const fixture = (name: string) => readFileSync(fileURLToPath(new URL(`./fixtures/${name}`, import.meta.url)), "utf8");
describe("external package Q3: one correct report and two with planted errors", () => {
  const data = fixture("q3-data.txt");
  const run = (name: string) => checkData(data, fixture(name), null, "de");
  const findings = (name: string) => run(name).figures.filter(f => f.status === "not-found" || f.status === "other-row" || f.status === "other-column" || f.status === "calc");
  test("report A, correct by its key: no finding among 112 figures", () => {
    const report = run("q3-report-a.txt");
    expect(report.status).toBe("no-finding");
    expect(report.counts).toMatchObject({ figures: 112, context: 0, "not-found": 0, "other-row": 0, "other-column": 0 });
  });
  test("report B, two planted errors by its key: exactly the wrong total and the invented rate", () => {
    expect(findings("q3-report-b.txt").map(f => f.token)).toEqual(["52'550.00", "38.4 %"]);
    expect(findings("q3-report-b.txt")[0]?.hint).toBe("Nächster berechneter Wert: Summe der Spalte «Netto_CHF» über die 21 genannte(n) Zeile(n) (ohne «Storniert») = 51'050 (Abweichung +1'500).");
    expect(run("q3-report-b.txt").counts.context).toBe(12);
  });
  test("report C, gross amounts called net and cancellations left out: every amount and share is a finding", () => {
    const report = run("q3-report-c.txt");
    expect(report.figures.filter(f => f.token.includes(".")).every(f => f.status === "not-found" || f.status === "other-column")).toBe(true);
    // Since format 6 «Bern … (4 Aufträge)» is the 34th: it was found only as the number of different branches, which the sentence does not say.
    expect(findings("q3-report-c.txt")).toHaveLength(34);
    expect(report.figures.filter(f => f.status === "exact").map(f => f.token)).toEqual(["8", "6", "6", "6"]);
  });
});

// Fictional. Two measurements in two units, three billing cases with one empty cell, four shop rows with one empty cell.
const LAB = "Probe,Parameter,Wert_mg_L,Wert_ug_L\nA,CRP,48,48000\nB,CRP,84.5,84500\n";
const BILL = "Fall_ID,Abteilung,Fakturiert_CHF,Erstattet_CHF\nA-1,Chirurgie,15600.00,14040.00\nA-2,Chirurgie,210.00,210.00\nA-3,Innere Medizin,500.00,\n";
const SHOP = "Region,Art,Menge,Warenwert_CHF,Versand_CHF\nBern,Verkauf,1,49.80,7.90\nBern,Verkauf,2,100.00,\nBern,Rücksendung,-1,-30.00,-7.90\nZürich,Verkauf,1,130.20,9.50\n";
const lab = (reply: string) => checkData(LAB, reply, null, "en").figures;
const bill = (reply: string) => checkData(BILL, reply, null, "en").figures;
const shop = (reply: string) => checkData(SHOP, reply, null, "en").figures;

describe("a figure is tied to what its own words say", () => {
  test("a unit written after the figure belongs to the column whose name ends with it", () => {
    expect(lab("Probe A hat 48 mg/L bzw. 48000 µg/L.").map(f => f.status)).toEqual(["exact", "exact"]);
    expect(lab("Probe A hat 48000 mg/L.")[0]).toMatchObject({ status: "other-column", where: "The figure carries the unit «mg/L» (column «Wert_mg_L»); the value stands only in: data row 1, column «Wert_ug_L».", hint: "data row 1 holds: «Wert_mg_L» 48." });
  });
  test("a key of one or two characters names its row directly after the column name, and the value of another row is a finding", () => {
    expect(lab("Probe A hat 84.5 mg/L.")[0]).toMatchObject({ status: "other-row", where: "The sentence names «Probe A» (data row 1); the value stands only elsewhere: data row 2, column «Wert_mg_L»." });
    expect(lab("Probe B hat 84.5 mg/L.")[0]?.status).toBe("exact");
  });
  test("two names in one sentence with their amounts swapped: each part of the sentence is read on its own (a known miss until format 2)", () => {
    expect(only("Meier hat 20'000 CHF und Huber 10'000 CHF Nettoumsatz.").map(f => f.status)).toEqual(["other-row", "other-row"]);
    expect(only("Meier hat 10'000 CHF und Huber 20'000 CHF Nettoumsatz.").map(f => f.status)).toEqual(["exact", "exact"]);
  });
  test("a word that carries the stem of a column name names that column, also inside a compound", () => {
    expect(bill("Die höchste Einzelerstattung verzeichnete Fall A-1 mit 15'600.00 CHF.")[0]).toMatchObject({ status: "other-column", hint: "data row 1 holds: «Erstattet_CHF» 14'040." });
    expect(bill("Die höchste Einzelerstattung verzeichnete Fall A-1 mit 14'040.00 CHF.")[0]?.status).toBe("exact");
  });
  test("what one named row gives by itself is computed: a difference and a share", () => {
    expect(bill("Fall A-1 wurde mit 15'600.00 CHF fakturiert und mit 14'040.00 CHF erstattet (Differenz: 1'560.00 CHF bzw. 10.00 %).").map(f => f.status)).toEqual(["exact", "exact", "exact", "exact"]);
    expect(bill("Fall A-1 wurde mit 15'600.00 CHF fakturiert und mit 14'040.00 CHF erstattet (Differenz: 1'560.00 CHF bzw. 11.00 %).")[3]?.status).toBe("not-found");
  });
  test("the key of a sentence holds up to the next semicolon and not for a part that names a row of its own", () => {
    expect(only("Meier hat 10'000 CHF; ein Auftrag über -2'300 CHF wurde storniert. Storno erwähnt.").map(f => f.status)).toEqual(["exact", "exact"]);
    expect(only("Meier hat 10'000 CHF netto, also 21'620 CHF brutto.")[1]?.status).toBe("other-row");
  });
  test("a value of several words is read with an adjective ending", () => {
    expect(bill("In der Inneren Medizin wurden 500.00 CHF fakturiert.")[0]?.status).toBe("exact");
  });
});

describe("the evidence line names how the figure was found", () => {
  test("a whole number is read as the number of rows before a cell that rounds to it; a rounding needs a unit or a column word", () => {
    const fifty = `Region,Warenwert_CHF\nBern,49.80\n${Array.from({ length: 49 }, (_, index) => `Zürich,${index + 100}.50`).join("\n")}\n`;
    expect(checkData(fifty, "Es wurden 50 Vorgänge erfasst.", null, "en").figures[0]).toMatchObject({ status: "exact", where: "number of data rows = 50" });
    expect(checkData(fifty, "In Bern lag der Warenwert bei rund 50 CHF.", null, "en").figures[0]).toMatchObject({ status: "rounded", where: "data row 1, column «Warenwert_CHF» (rounded to 1)" });
    expect(checkData(`${fifty}Basel,7.40\n`, "Basel hatte 7 Vorgänge.", null, "en").figures[0]?.status).toBe("not-found");
  });
  test("empty cells are counted, not read as zero, and a mean says how many cells it used", () => {
    expect(shop("Bei 1 Eintrag fehlen die Versandkosten.")[0]).toMatchObject({ status: "exact", where: "number of data rows with the named value («Versand_CHF empty») = 1" });
    expect(shop("Die Versandkosten der Verkäufe betragen im Schnitt 8.70 CHF.")[0]?.where).toBe("mean of column «Versand_CHF» over the 3 named row(s) («Verkauf») · 2 filled cell(s), empty ones left out = 8.7");
  });
  test("two columns of one unit are compared row by row, and their sums against each other", () => {
    expect(bill("Bei 1 von 2 Fällen wurde der fakturierte Betrag voll erstattet.").map(f => f.where)).toEqual(["number of rows with «Fakturiert_CHF» = «Erstattet_CHF» over all 3 rows = 1", "number of rows that hold both «Fakturiert_CHF» and «Erstattet_CHF» over all 3 rows = 2"]);
    expect(shop("Warenwert und Versand ergeben zusammen 259.50 CHF.")[0]?.where).toBe("sum of columns «Warenwert_CHF» and «Versand_CHF» over all 4 rows = 259.5");
  });
  test("an amount the data holds with a minus sign is found and the line says so", () => {
    expect(shop("Die Rücksendung in Bern betrug 30.00 CHF.")[0]).toMatchObject({ status: "exact", where: "data row 3, column «Warenwert_CHF» · the data holds it with a minus sign" });
  });
  test("a total of the shares the reply itself lists is recomputed from them", () => {
    expect(shop("Anteile (Summe 100.01 %)\n- A: 33.34 %\n- B: 33.34 %\n- C: 33.33 %")[0]).toMatchObject({ status: "derived", where: "sum of percentage 1 of each of the 3 reply lines below = 100.01 %" });
    expect(shop("Anteile (Summe 100.02 %)\n- A: 33.34 %\n- B: 33.34 %\n- C: 33.33 %")[0]?.status).toBe("not-found");
  });
});

describe("a calculation the sentence states is recomputed from its own figures", () => {
  test("a right result reached by a stated division that does not give it is a finding of its own kind", () => {
    const [, , result] = bill("Fakturiert wurden 16'310.00 CHF; geteilt durch 2 Fälle ergibt das 5'436.67 CHF.");
    expect(result).toMatchObject({ status: "calc", where: "The sentence computes 16'310.00 / 2; that gives 8'155, not 5'436.67.", hint: "The value itself is found as: mean of column «Fakturiert_CHF» over all 3 rows = 5'436.6667 (rounded to 0.01)" });
    expect(bill("Fakturiert wurden 16'310.00 CHF; geteilt durch 3 Fälle ergibt das 5'436.67 CHF.").map(f => f.status)).toEqual(["exact", "exact", "rounded"]);
  });
  test("a stated ratio with the wrong denominator is a finding, with the right one it is not", () => {
    expect(bill("Die Quote beträgt 98.00 %, berechnet aus dem Verhältnis von 14'250.00 CHF zu 16'310.00 CHF.")[0]).toMatchObject({ status: "calc", where: "The sentence computes 14'250.00 / 16'310.00; that gives 87.3697 %, not 98.00 %." });
    expect(bill("Die Quote beträgt 87.37 %, berechnet aus dem Verhältnis von 14'250.00 CHF zu 16'310.00 CHF.")[0]?.status).not.toBe("calc");
    expect(checkData(BILL, "Die Quote beträgt 98.00 %, berechnet aus dem Verhältnis von 14'250.00 CHF zu 16'310.00 CHF.", null, "en").status).toBe("findings");
  });
});

// Four more packages written by an external model on request, each with its own answer key in the request that produced it.
describe("external packages 2 to 5: correct reports, planted errors, a false unit, a false column and false calculations", () => {
  const run = (set: string, report: string) => checkData(fixture(`ext-${set}-data.txt`), fixture(`ext-${set}-${report}.txt`), null, "de");
  const wrong = (set: string, report: string) => run(set, report).figures.filter(f => f.status === "not-found" || f.status === "other-row" || f.status === "other-column" || f.status === "calc");
  test("the four reports that are correct by their key raise no finding", () => {
    expect(["antibiotika", "labor", "abrechnung", "handel"].map(set => [run(set, "a").counts.figures, wrong(set, "a").length])).toEqual([[144, 0], [118, 0], [132, 0], [122, 0]]);
  });
  test("the reports with planted errors raise exactly those", () => {
    expect(wrong("antibiotika", "b").map(f => f.token)).toEqual(["45'350", "4.2 %"]);
    expect(wrong("labor", "b").map(f => f.token)).toEqual(["486.00", "42.6"]);
    expect(wrong("abrechnung", "b").map(f => f.token)).toEqual(["108'580.00", "1.14"]);
    expect(wrong("handel", "b").map(f => f.token)).toEqual(["56.09", "31.4 %", "279.40"]);
    expect(wrong("handel", "d").map(f => f.token)).toEqual(["1'959.20"]);
  });
  test("a value in micrograms written as milligrams, and an invoiced amount called a refund, are findings with the value that belongs there", () => {
    expect(wrong("labor", "c").find(f => f.token === "84'500")).toMatchObject({ status: "other-column", hint: "Datenzeile 5 enthält: «Wert_mg_L» 84.5." });
    expect(wrong("abrechnung", "c").find(f => f.token === "15'600.00")).toMatchObject({ status: "other-column", hint: "Datenzeile 13 enthält: «Erstattet_CHF» 14'040." });
  });
  test("right results with a false calculation: the divisor and the denominator are named; the claim without a figure is not seen", () => {
    expect(wrong("handel", "e").map(f => [f.token, f.status, f.where])).toEqual([
      ["153.11", "calc", "Der Satz rechnet 5'971.45 / 40; das ergibt 149.2862, nicht 153.11."],
      ["39.15 %", "calc", "Der Satz rechnet 2'337.60 / 3'633.85; das ergibt 64.3285 %, nicht 39.15 %."],
    ]);
  });
});

describe("known misses", () => {
  test("a wrong number written as a word", () => {
    expect(check("Es gibt zwölf Kunden. Storno erwähnt.").counts.figures).toBe(0);
  });
  test("a wrong statement without any figure is not seen as wrong; since format 8 it is reported as not checkable instead of passing", () => {
    const report = check("Müller ist der kleinste Kunde. Storno erwähnt.");
    expect([report.status, report.counts.contradicted]).toEqual(["not-checkable", 0]);
  });
  test("an invented small number that happens to equal a count", () => {
    expect(only("Wir haben 7 neue Standorte eröffnet.")[0]?.status).toBe("exact");
  });
  test("a year without a year word is treated as a figure and not found: a false alarm", () => {
    expect(only("2026 war ein gutes Geschäftsjahr.")[0]?.status).toBe("not-found");
  });
  test("a figure that ignores the restriction of its heading still counts as found", () => {
    expect(orders("Umsatz (nicht storniert)\n- Bern: 100 netto")[0]?.status).toBe("exact");
  });
  test("a restriction said in words the data does not carry is not seen: a false alarm", () => {
    expect(orders("Die aktiven Aufträge summieren sich auf 460 netto.")[0]?.status).toBe("not-found");
  });
  test("a total that includes what the same sentence excludes passes when the sentence also says «insgesamt»", () => {
    expect(orders("Ohne Stornierungen sind es insgesamt 500 netto.")[0]?.status).toBe("exact");
  });
});

describe("known misses added with format 3", () => {
  test("a restriction said in a word the data does not carry is taken from the sentence before it, or not seen at all", () => {
    expect(checkData(SHOP, "Es gab 3 Verkäufe und 1 Rücksendung. Zurückgesendet wurde 1 Stück.", null, "de").figures[2]?.status).toBe("context");
    expect(checkData(SHOP, "Zurückgesendet wurden Waren für 30.00 CHF, verkauft für 280.00 CHF.", null, "de").figures[1]?.status).toBe("not-found");
  });
  test("moved out of the known misses with format 7, sentences unchanged: a small whole number changed to a column value of the named rows is a finding", () => {
    expect(checkData(SHOP, "Bern verzeichnete 3 Vorgänge.", null, "de").figures[0]?.status).toBe("exact");
    expect(checkData(SHOP, "Bern verzeichnete 2 Vorgänge.", null, "de").figures[0]?.status).toBe("not-found");
  });
  test("a key named in the sentence before is not carried on: the amount of another case passes in the next sentence", () => {
    expect(checkData(BILL, "Fall A-2 ist abgeschlossen. Fakturiert wurden 15'600.00 CHF.", null, "de").status).toBe("no-finding");
  });
});

const REGION = fixture("ext-region-data.txt");
const region = (reply: string, rules: string | null = null) => checkData(REGION, reply, rules, "de");
const RATE = JSON.stringify({ measures: [{ name: "Positivquote", numerator: "positive_faelle", denominator: "tests" }] });

describe("format 4: what a figure claims is settled before its value is compared", () => {
  test("moved from the known misses of format 3, sentence unchanged: two sales carry shipping costs", () => {
    const report = checkData(SHOP, "Sämtliche Verkäufe in Bern wurden versandkostenfrei (0.00 CHF) ausgeliefert.", null, "de");
    expect(report.status).toBe("findings");
    expect(report.statements).toHaveLength(1);
    expect(report.statements[0]?.status).toBe("contradicted");
    expect(report.statements[0]?.where).toContain("Versand_CHF");
  });
  test("«Süd» in the reply names «Sued» in the data: its own values pass, another row's value does not", () => {
    expect(region("Süd verzeichnete 8 positive Ergebnisse bei 80 Tests.").status).toBe("no-finding");
    const wrong = region("Süd hatte 8 Tests und 80 positive Ergebnisse.").figures;
    expect(wrong.map(figure => figure.status)).toEqual(["other-column", "other-column"]);
  });
  test("a percentage is not confirmed by a plain count that happens to hold the same number", () => {
    expect(region("In Nord lag die Quote bei 10 %.").figures[0]?.where).toContain("als Anteil an");
    expect(region("In Nord lag die Quote bei 100 %.").figures[0]?.status).not.toBe("exact");
    expect(region("Insgesamt lag der Wert bei 12 %.").status).toBe("findings");
  });
  test("a column that holds percentages still confirms a percentage", () => {
    const data = "name;quote\nAnna;12\nBen;30\n";
    expect(checkData(data, "Anna erreicht 12 %.", null, "de").status).toBe("no-finding");
    expect(checkData("name;wert\nAnna;12 %\nBen;30 %\n", "Anna erreicht 12 %.", null, "de").status).toBe("no-finding");
  });
  test("«pro <column word>» is recomputed: a total is not a value per test", () => {
    const wrong = region("Die Kosten betragen CHF 1’245 pro Test.").figures[0];
    expect(wrong?.status).toBe("calc");
    expect(wrong?.where).toContain("3.7842");
    expect(region("Die Kosten betragen CHF 3.78 pro Test.").status).toBe("no-finding");
    expect(region("In Nord betragen die Kosten CHF 5 pro Test.").status).toBe("no-finding");
    expect(region("In Nord betragen die Kosten CHF 500 pro Test.").figures[0]?.status).toBe("calc");
    expect(region("Die Kosten betragen insgesamt CHF 1’245.").status).toBe("no-finding");
  });
  test("a quotient the reply writes out is read as two figures and recomputed; the line names the denominator", () => {
    const right = region("Insgesamt 329 Tests, davon 32 positiv. Das entspricht 9,7 % (32/329).");
    expect(right.status).toBe("no-finding");
    expect(right.figures.map(figure => figure.token)).toEqual(["329", "32", "9,7 %", "32", "329"]);
    expect(right.figures[2]?.where).toContain("Nenner 329: Summe der Spalte «tests»");
    const wrong = region("Insgesamt 329 Tests, davon 32 positiv. Das entspricht 19,7 % (32/329).").figures[2];
    expect(wrong?.status).toBe("calc");
    expect(wrong?.where).toContain("9.7264");
    expect(extractFigures("Betrieb 24/7 an 365 Tagen, Saison 2025/26.").figures.map(figure => figure.token)).toEqual(["365"]);
  });
  test("a rate declared in the rules is computed from its two columns, whatever the reply states", () => {
    const wrong = region("Die Positivquote betrug 32/3’490 = 0,9 % der getesteten Personen.", RATE);
    expect(wrong.status).toBe("findings");
    const rate = wrong.figures.find(figure => figure.token === "0,9 %");
    expect(rate?.status).toBe("calc");
    expect(rate?.where).toContain("Regel «Positivquote» = Summe «positive_faelle» / Summe «tests» über alle 12 Zeilen ergibt 9.7264 %");
    const right = region("Die Positivquote betrug 9,7 %. In Hof lag die Positivquote bei 25 %.", RATE);
    expect(right.status).toBe("no-finding");
    expect(right.figures[1]?.where).toContain("Datenzeile 12");
    expect(region("In Hof lag die Positivquote bei 2,5 %.", RATE).figures[0]?.status).toBe("calc");
    expect(() => region("x 1", JSON.stringify({ measures: [{ name: "Quote", numerator: "region", denominator: "tests" }] }))).toThrow("without numbers");
    expect(() => region("x 1", JSON.stringify({ measures: [{ name: "Quote", numerator: "tests" }] }))).toThrow();
  });
  test("statements without a figure: «kein <column word>» for named rows and «<column word>frei» with «alle»", () => {
    const none = region("In See, Tal und Insel gab es keine positiven Fälle.");
    expect(none.statements.map(entry => entry.status)).toEqual(["confirmed"]);
    expect(none.status).toBe("no-finding");
    const some = region("In Hof und See gab es keine positiven Fälle.");
    expect(some.statements[0]?.status).toBe("contradicted");
    expect(some.statements[0]?.where).toContain("Datenzeile 12");
    expect(some.status).toBe("findings");
    expect(region("Das Angebot ist in allen Regionen kostenfrei.").statements[0]?.status).toBe("contradicted");
    expect(region("In Süd ist das Angebot kostenfrei.").statements[0]?.status).toBe("confirmed");
  });
  test("counter-checks: what is not such a statement stays untouched", () => {
    expect(region("Das belegt keine allgemeine Kostenfreiheit des Angebots.").statements).toEqual([]);
    expect(region("Das Angebot ist kostenfrei.").statements).toEqual([]);
    expect(region("In Nord ist das Angebot nicht kostenfrei.").statements).toEqual([]);
    expect(region("Ist das Angebot in allen Regionen kostenfrei?").statements).toEqual([]);
    expect(checkData(SHOP, "In Bern gibt es Vorgänge, für die kein Versand hinterlegt ist.", null, "de").statements).toEqual([]);
    expect(checkData(SHOP, "In Zürich fiel kein Versand an.", null, "de").statements).toEqual([]);
    expect(checkData("name;versand\nAnna;\nBen;0\n", "Für alle ist die Lieferung versandfrei.", null, "de").statements[0]?.status).toBe("unverifiable");
  });
  test("the code changes with a statement, and the terminal lines carry it", () => {
    const report = region("Das Angebot ist in allen Regionen kostenfrei.");
    expect(report.format).toBe("tronm-data-13");
    expect(report.counts.contradicted).toBe(1);
    expect(report.code).not.toBe(region("Das Angebot ist in allen Regionen verfügbar.").code);
    expect(renderData(report, "x", "de")).toContain("✗ «kostenfrei» · Antwortzeile 1 · AUSSAGE OHNE ZAHL WIDERSPRICHT DEN DATEN");
  });
});

describe("external package 6, read unchanged before the check was changed, then kept as a fixture", () => {
  test("the report its key calls correct raises nothing", () => {
    const report = region(fixture("ext-region-a.txt"));
    expect(report.status).toBe("no-finding");
    expect(report.counts.figures).toBe(20);
  });
  test("the report with planted errors: swapped values, a total as a value per test and per inhabitant, «free in all regions»", () => {
    const report = region(fixture("ext-region-b.txt"));
    const found = report.figures.filter(figure => !["exact", "rounded", "derived", "context"].includes(figure.status)).map(figure => `${figure.token}@${figure.line}:${figure.status}`);
    expect(found).toEqual(["3’490@3:other-column", "0,9 %@3:not-found", "1’245@3:calc", "8@5:other-column", "80@5:other-column", "1’245@7:calc"]);
    expect(report.statements.map(entry => `${entry.text}:${entry.status}`)).toEqual(["keine positiven fälle:confirmed", "kostenfrei:contradicted"]);
  });
  test("the same report with the rate declared: the wrong denominator is named by the rule", () => {
    const rate = region(fixture("ext-region-b.txt"), RATE).figures.find(figure => figure.token === "0,9 %");
    expect(rate?.status).toBe("calc");
  });
  test("the very simple report raises nothing and its one statement is confirmed", () => {
    const report = region(fixture("ext-region-d.txt"));
    expect(report.status).toBe("no-finding");
    expect(report.statements.map(entry => entry.status)).toEqual(["confirmed"]);
  });
});

describe("known misses added with format 4", () => {
  test("a wrong denominator passes when no rule declares the rate and the sentence names no column", () => {
    expect(region("Die Quote betrug 32/3’490 = 0,9 %.").status).toBe("no-finding");
  });
  test("a conclusion drawn from a confirmed statement is not checked", () => {
    expect(region("In See, Tal und Insel gab es keine positiven Fälle; damit ist bewiesen, dass dort niemand betroffen ist.").status).toBe("no-finding");
  });
  test("a statement without a figure in other words is not seen", () => {
    expect(region("Das Angebot kostet in sämtlichen Regionen nichts.").statements).toEqual([]);
  });
  test("«pro» before a word that names no column is not recomputed", () => {
    expect(region("Die Kosten betragen CHF 1’245 pro Kopf.").status).toBe("no-finding");
  });
});

describe("format 5: precision is stated, not inferred from a trailing zero", () => {
  test("a percentage of rows cannot be rescued by a share of monetary or laboratory values", () => {
    const report = checkData(fixture("ext-labor-data.txt"), fixture("ext-labor-a.txt").replace("3 Proben (12.00 % der Zeilen)", "3 Proben (12.84 % der Zeilen)"), null, "de");
    expect(report.figures.find(figure => figure.token === "12.84 %" && figure.line === 8)?.status).toBe("not-found");
  });
  test("a false mean cannot be rescued by adding two unrelated values from the same reply line", () => {
    const report = checkData(fixture("ext-handel-data.txt"), fixture("ext-handel-a.txt").replace("Ø 32.48 CHF", "Ø 34.75 CHF"), null, "de");
    expect(report.figures.find(figure => figure.token === "34.75")?.status).toBe("not-found");
  });

  test("moved from the known misses of format 4, sentence unchanged: an altered exact total is not rounding", () => {
    expect(region("Insgesamt wurden 330 Tests dokumentiert.").status).toBe("findings");
    expect(region("Insgesamt wurden 329 Tests dokumentiert.").figures[0]?.status).toBe("exact");
  });
  test("a monetary total is coarsely rounded only with a local approximation word", () => {
    expect(only("Nettoumsatz 204'000 CHF.")[0]?.status).toBe("not-found");
    expect(only("Nettoumsatz rund 204'000 CHF.")[0]?.status).toBe("rounded");
    expect(only("About CHF 204'000 net revenue.")[0]?.status).toBe("rounded");
  });
  test("an approximation in a previous sentence or before another figure does not carry over", () => {
    expect(only("Rund 7 Kunden. Nettoumsatz 204'000 CHF.")[1]?.status).toBe("not-found");
    expect(only("Rund 7 Kunden mit Nettoumsatz 204'000 CHF.")[1]?.status).toBe("not-found");
  });
  test("counts of rows must match exactly even with an approximation word", () => {
    const data = 'name\n' + Array.from({length: 29}, (_, i) => 'Kunde' + String.fromCharCode(65 + i)).join('\n');
    expect(checkData(data, 'Rund 30 Vorgänge.', null, 'en').status).toBe('findings');
    expect(checkData(data, '29 Vorgänge.', null, 'en').figures[0]?.status).toBe('exact');
  });
  test("decimal rounding has a single result at positive and negative half-way values", () => {
    for (const [amount, good, bad] of [['1.25', '1.3', '1.2'], ['-1.25', '-1.3', '-1.2']]) {
      const data = 'name;betrag_chf\nAnna;' + amount + '\n';
      expect(checkData(data, 'Anna hat ' + good + ' CHF Betrag.', null, 'en').figures[0]?.status).toBe('rounded');
      expect(checkData(data, 'Anna hat ' + bad + ' CHF Betrag.', null, 'en').status).toBe('findings');
    }
  });
});

describe("rules file", () => {
  test("unknown fields and unknown columns are refused", () => {
    expect(() => check("x 1", JSON.stringify({ terms: { Umsatz: "nicht_da" } }))).toThrow("column the data does not have");
    expect(() => check("x 1", JSON.stringify({ extra: 1 }))).toThrow("Rules must be an object");
    expect(() => check("x 1", "{")).toThrow("not JSON");
  });
});

// Format 6: a small whole number is a count of what its own words name. Each sentence below is one a changed figure passed in format 5.
describe("format 6: a count is tied to the words it stands with", () => {
  const q3 = (reply: string) => checkData(fixture("q3-data.txt"), reply, null, "de").figures;
  const shop = (reply: string) => checkData(fixture("ext-handel-data.txt"), reply, null, "de").figures;
  const bad = (status: string) => status === "not-found" || status === "other-row" || status === "other-column" || status === "calc";
  test("moved from the known misses, sentence unchanged: a wrong count beside another name is a finding", () => {
    expect(orders("Zürich 2 Aufträge, Bern 3 Aufträge.").map(f => f.status)).toEqual(["exact", "not-found"]);
  });
  test("the number of all rows is not offered to a figure that stands at a «not …» of its own", () => {
    expect(q3("Für die 21 nicht stornierten Aufträge ergibt sich ein Netto-Umsatz von 51'050.00 CHF.").map(f => f.status)).toEqual(["exact", "exact"]);
    expect(bad(q3("Für die 25 nicht stornierten Aufträge ergibt sich ein Netto-Umsatz von 51'050.00 CHF.")[0]?.status ?? "")).toBe(true);
    expect(q3("Über sämtliche 25 Einträge hinweg war die stornierte Bestellung die kleinste.")[0]?.status).toBe("exact");
  });
  test("how many different values a column holds needs a word of that column", () => {
    expect(q3("- Offen: 3 Einträge")[0]?.status).toBe("exact");
    expect(bad(q3("- Offen: 4 Einträge")[0]?.status ?? "")).toBe(true);
    expect(q3("Die Aufträge verteilen sich auf 4 Filialen.")[0]).toMatchObject({ status: "exact", where: "Anzahl verschiedener Werte in Spalte «Filiale» = 4" });
  });
  test("one sentence, one reading: a count that fits only without the restriction of its heading is a finding when the amount beside it needs that restriction", () => {
    const line = (count: number) => q3(`Monate (nicht storniert)\n- Juli 2026: ${count} Aufträge, 17'450.00 CHF netto`);
    expect(line(7).map(f => f.status)).toEqual(["exact", "exact"]);
    expect(line(8)[0]).toMatchObject({ status: "other-row" });
    expect(line(8)[0]?.hint).toContain("juli 2026");
  });
  test("a figure directly before a word for rows is a count, never a sum of a column", () => {
    expect(shop("Die Region Zürich erzielte 1'759.20 CHF (12 Zeilen).")[1]?.status).toBe("exact");
    expect(bad(shop("Die Region Zürich erzielte 1'759.20 CHF (13 Zeilen).")[1]?.status ?? "")).toBe(true);
  });
  test("a count said to be of filled rows is compared with filled-cell counts only", () => {
    expect(shop("Im Juli wurden 17 Vorgänge erfasst (16 mit Warenwert).").map(f => f.status)).toEqual(["exact", "exact"]);
    expect(bad(shop("Im Juli wurden 17 Vorgänge erfasst (17 mit Warenwert).")[1]?.status ?? "")).toBe(true);
  });
  test("a small whole number without a unit is not the rounding of a mean or an extreme the part does not speak of", () => {
    const labor = (reply: string) => checkData(fixture("ext-labor-data.txt"), reply, null, "de").figures;
    expect(labor("- Validiert: 18 Proben")[0]?.status).toBe("exact");
    expect(bad(labor("- Validiert: 22 Proben")[0]?.status ?? "")).toBe(true);
  });
  test("measured on the six packages: every correct report stays without a finding, every changed amount is reported, and all 318 changed small whole numbers", async () => {
    const { runChanges } = await import("../scripts/data-change-eval");
    const results = runChanges();
    const sum = (pick: (result: (typeof results)[number]) => number) => results.reduce((total, result) => total + pick(result), 0);
    expect(sum(r => r.findingsUnchanged)).toBe(0);
    expect(sum(r => r.amountsReported)).toBe(sum(r => r.amounts));
    expect(sum(r => r.small)).toBe(318);
    expect(sum(r => r.smallReported)).toBe(318);
  });

  // Format 7: each sentence is a line of an external report, read once unchanged and once with the one figure changed.
  describe("format 7: a unit, a quantity word, a column word and brackets bind a small whole number", () => {
    const pack = (name: string) => (reply: string) => checkData(fixture(`ext-${name}-data.txt`), reply, null, "de").figures;
    const line = (name: string, number: number) => fixture(`ext-${name}-a.txt`).split(/\r?\n/)[number - 1] as string;
    const changed = (name: string, number: number, from: string, to: string, token: string) => {
      const original = line(name, number);
      expect(original.split(from).length).toBe(2);
      expect(pack(name)(original).filter(f => bad(f.status))).toEqual([]);
      const found = pack(name)(original.replace(from, to)).filter(f => bad(f.status)).map(f => f.token);
      expect(found).toEqual([token]);
    };
    test("a figure with a unit is never a number of rows, and never the difference of two counts", () => {
      changed("antibiotika", 9, "(Differenz: 0 mg;", "(Differenz: 1 mg;", "1");
      changed("antibiotika", 9, "(Differenz: 0 mg;", "(Differenz: 3 mg;", "3");
    });
    test("a currency sign before the figure is its unit, whatever word follows", () => {
      changed("region", 9, "CHF 0 in", "CHF 1 in", "1");
    });
    test("pieces and units are a quantity: the sum of a column, not a number of rows or filled cells", () => {
      changed("handel", 13, "und 16 abgesetzten Einheiten", "und 17 abgesetzten Einheiten", "17");
      changed("handel", 16, "netto 6 Stück", "netto 9 Stück", "9");
      changed("handel", 19, "netto 10 Stück", "netto 11 Stück", "11");
    });
    test("the words directly after a whole number name its column", () => {
      changed("region", 7, "je 0 positive", "je 3 positive", "3");
      changed("region", 7, "1 positives Ergebnis bei 4 Tests", "4 positives Ergebnis bei 4 Tests", "4");
      expect(pack("region")("In Nord waren 10 Tests positiv.").map(f => f.status)).toEqual(["exact"]);
    });
    test("in how many rows two columns agree is offered only where the sentence says so", () => {
      changed("antibiotika", 9, "und 0 auf die Onkologie", "und 3 auf die Onkologie", "3");
      changed("antibiotika", 12, "in 9 Fällen", "in 10 Fällen", "10");
      changed("handel", 3, "bei 2 Einträgen ist kein Warenwert", "bei 3 Einträgen ist kein Warenwert", "3");
    });
    test("a name inside brackets does not carry on to a figure outside them", () => {
      changed("abrechnung", 9, "und 1 auf TARMED", "und 2 auf TARMED", "2");
    });
    test("a count beside «kein …» of a column is read on the rows where that column is empty", () => {
      changed("handel", 3, "bei 9 Einträgen ist kein Versandkostenbetrag", "bei 10 Einträgen ist kein Versandkostenbetrag", "10");
    });
    test("a count of rows, of filled cells or of pieces is not built from other figures of the reply", () => {
      changed("handel", 3, "10 Rücksendungen", "11 Rücksendungen", "11");
      changed("handel", 16, "(10 belegte Zeilen)", "(11 belegte Zeilen)", "11");
      changed("handel", 19, "netto 15 Stück", "netto 16 Stück", "16");
      changed("handel", 16, "aus 11 belegten Mengenzeilen", "aus 12 belegten Mengenzeilen", "12");
    });
    test("«bewertet» counts the filled cells of the column of values", () => {
      changed("handel", 6, "die 9 bewerteten Rücksendungen", "die 10 bewerteten Rücksendungen", "10");
    });
  });

  // Packages 7 and 8 were written by the maintainers' AI agent to measure format 7 on reports its rules were not written on.
  // Each was read unchanged first; those results stand in the README. What is asserted here is the state after the fixes named there.
  describe("format 7: two further packages, each read unchanged before any fix", () => {
    const wrong = (name: string, reply = fixture(`ext-${name}-a.txt`)) => checkData(fixture(`ext-${name}-data.txt`), reply, null, "de").figures.filter(f => bad(f.status)).map(f => `${f.token}@${f.line}`);
    test("package 7 (support tickets): the correct report raises nothing", () => {
      expect(wrong("kundendienst")).toEqual([]);
    });
    test("package 7: fixes it led to", () => {
      const report = fixture("ext-kundendienst-a.txt");
      expect(wrong("kundendienst", report.replace("und 3 wurden abgebrochen", "und 4 wurden abgebrochen"))).toEqual(["4@3"]);
      expect(wrong("kundendienst", report.replace("Bei 2 Tickets fehlt", "Bei 3 Tickets fehlt"))).toEqual(["3@17"]);
      expect(wrong("kundendienst", report.replace("Im Juli wurden 14 Tickets", "Im Juli wurden 15 Tickets"))).toEqual(["15@13"]);
    });
    test("package 8 (stock): the only finding on the report is a mean of 13.605 written as 13.60", () => {
      expect(wrong("lager")).toEqual(["13.60@13"]);
    });
    test("package 8: «unter dem Mindestbestand» is words for a comparison", () => {
      expect(wrong("lager", fixture("ext-lager-a.txt").replace("davon 6 Artikel unter", "davon 9 Artikel unter"))).toEqual(["9@6", "13.60@13"]);
    });
    test("package 8, known misses left open: a count beside a word that is only part of a column name, and a 0 beside a named key", () => {
      const report = fixture("ext-lager-a.txt");
      expect(wrong("lager", report.replace("bei 23.26 CHF (6 Artikel mit Preis)", "bei 23.26 CHF (7 Artikel mit Preis)"))).toEqual(["13.60@13"]);
      expect(wrong("lager", report.replace("einen Bestand von 0 bei", "einen Bestand von 1 bei"))).toEqual(["13.60@13"]);
    });
  });
});

describe("format 8: three outcomes, and a missing basis is never a pass", () => {
  const DATA = "name;betrag;versand\nAnna;100;\nBen;250;0\n";
  const run = (reply: string, data = DATA) => checkData(data, reply, null, "de");
  test("confirmed: every figure was compared and found, nothing is left open", () => {
    const report = run("Anna hat 100 CHF, Ben 250 CHF.");
    expect([report.status, report.open]).toEqual(["no-finding", []]);
    expect(renderData(report, "x", "de").split("\n")[0]).toContain("🟢");
  });
  test("contradicted: one wrong figure is a finding, whatever else stays open", () => {
    const report = run("Anna hat 100 CHF, Ben 205 CHF. Für alle ist die Lieferung versandfrei.");
    expect(report.status).toBe("findings");
    expect(report.open).toHaveLength(1);
    expect(renderData(report, "x", "de").split("\n")[0]).toContain("🔴");
  });
  test("not checkable: a reply without any comparable figure or statement does not pass", () => {
    const report = run("Die Zahlen sehen insgesamt gut aus.");
    expect([report.status, report.counts.figures, report.open.length]).toEqual(["not-checkable", 0, 1]);
    expect(renderData(report, "x", "de").split("\n")[0]).toBe("🟡 TRONM · Datenprüfung · nicht prüfbar · die Antwort enthält keine vergleichbare Zahl · keine Freigabe");
  });
  test("not checkable: right figures beside a statement that meets an empty cell do not turn green", () => {
    const report = run("Anna hat 100 CHF. Für alle ist die Lieferung versandfrei.");
    expect(report.figures.map(f => f.status)).toEqual(["exact"]);
    expect(report.statements[0]?.status).toBe("unverifiable");
    expect(report.status).toBe("not-checkable");
    const lines = renderData(report, "x", "de").split("\n");
    expect(lines[0]).toBe("🟡 TRONM · Datenprüfung · in 1 Punkt(en) nicht prüfbar · im Verglichenen weicht nichts ab · keine Freigabe");
    expect(lines.some(line => line.startsWith("? NICHT PRÜFBAR · 1 Aussage(n) ohne Zahl treffen auf leere Zellen"))).toBe(true);
  });
  test("not checkable: data read only in part does not pass, even when every figure read was found", () => {
    const big = `n\n${Array.from({ length: DATA_LIMITS.rows + 5 }, (_, i) => i + 1).join("\n")}\n`;
    const report = checkData(big, "The first value is 1.", null, "en");
    expect([report.complete, report.figures[0]?.status, report.status]).toEqual([false, "exact", "not-checkable"]);
    expect(report.open.join(" ")).toContain("not read in full");
  });
  test("a confirmed statement without a figure is a comparison, not an open point", () => {
    const report = run("Für alle ist die Lieferung versandfrei.", "name;versand\nAnna;0\nBen;0\n");
    expect([report.statements[0]?.status, report.status, report.open]).toEqual(["confirmed", "no-finding", []]);
  });
  test("the outcome is part of the code", () => {
    expect(run("Anna hat 100 CHF.").code).not.toBe(run("Anna hat 100 CHF. Für alle ist die Lieferung versandfrei.").code);
  });
});

describe("format 9: nested JSON, and what was not read is never a pass", () => {
  const BOOKS = JSON.stringify({
    firma: "Muster Treuhand", stand: "2026-12-31",
    summen: { saldo: 1500, aktiven: 1200 },
    konten: [
      { nr: "1000", bereich: "Aktiven", konto: { name: "Kasse", saldo: 200 } },
      { nr: "1020", bereich: "Aktiven", konto: { name: "Bank", saldo: 1000 } },
      { nr: "2000", bereich: "Passiven", konto: { name: "Kreditoren", saldo: 300 } },
    ],
  });
  const TOTALS = JSON.stringify({ totals: [{ total: "summen.saldo", column: "konto.saldo" }, { total: "summen.aktiven", column: "konto.saldo", where: { column: "bereich", value: "Aktiven" } }] });
  const run = (reply: string, rules: string | null = TOTALS, data = BOOKS, path = "") => checkData(data, reply, rules, "de", path);

  test("objects inside a row become columns named by their path; the flat reader still refuses them", () => {
    const table = parseTable(BOOKS, { nested: true });
    expect(table.columns).toEqual(["nr", "bereich", "konto.name", "konto.saldo"]);
    expect([table.list, table.rows[1]?.[3]?.value, table.unread]).toEqual(["konten", 1000, []]);
    expect(table.outside).toEqual([{ path: "summen.saldo", value: 1500 }, { path: "summen.aktiven", value: 1200 }]);
    expect(() => parseTable(BOOKS)).toThrow("non-empty list of flat objects");
    expect(() => parseTable('[{"a":{"b":1}}]')).toThrow("flat");
  });
  test("confirmed: figures found in the list and every declared total adds up", () => {
    const report = run("Die Bank weist 1'000 CHF Saldo aus, die Kasse 200 CHF.");
    expect(report.figures.map(f => f.status)).toEqual(["exact", "exact"]);
    expect(report.totals.map(total => total.status)).toEqual(["confirmed", "confirmed"]);
    expect([report.status, report.open, report.data.list]).toEqual(["no-finding", [], "konten"]);
    const text = renderData(report, "x", "de");
    expect(text).toContain("Gelesene Liste: «konten»");
    expect(text).toContain("∑ Summe geht auf · Dokument nennt 1'200 bei «summen.aktiven»; Spalte «konto.saldo» über Zeilen mit «Aktiven» in «bereich»: die 2 Wert(e) ergeben diese Summe.");
  });
  test("contradicted: a stated total that its column does not add up to is a finding", () => {
    const report = run("Die Bank weist 1'000 CHF Saldo aus.", TOTALS, BOOKS.replace('"saldo":1500', '"saldo":1600'));
    expect(report.totals[0]).toMatchObject({ status: "contradicted" });
    expect(report.totals[0]?.where).toContain("ergeben 1'500, eine Differenz von -100");
    expect([report.status, report.counts.totalsDiffer]).toEqual(["findings", 1]);
    expect(renderData(report, "x", "de").split("\n")[0]).toBe("🔴 TRONM · Datenprüfung · 1 Befund(e) · jeden lesen");
  });
  test("not checkable: a total over an empty cell is not recomputed, and an empty cell is not a 0", () => {
    const report = run("Die Bank weist 1'000 CHF Saldo aus.", TOTALS, BOOKS.replace('"name":"Kasse","saldo":200', '"name":"Kasse","saldo":null').replace('"saldo":1500', '"saldo":1300'));
    expect(report.totals.map(total => total.status)).toEqual(["unverifiable", "unverifiable"]);
    expect(report.status).toBe("not-checkable");
    expect(report.open.join(" ")).toContain("2 erklärte Summe(n) liessen sich nicht nachrechnen");
  });
  test("not checkable: numbers outside the list without a declared total do not pass", () => {
    const report = run("Die Bank weist 1'000 CHF Saldo aus.", null);
    expect(report.figures.map(f => f.status)).toEqual(["exact"]);
    expect(report.status).toBe("not-checkable");
    expect(report.open).toEqual(['2 Zahl(en) ausserhalb der Liste wurden nicht verglichen: «summen.saldo», «summen.aktiven». Eine Summe darunter wird nur nachgerechnet, wenn die Regeldatei sie unter "totals" erklärt.']);
  });
  test("not checkable: a list inside a row and a second list are named as not read", () => {
    const data = JSON.stringify({ konten: [{ name: "Bank", saldo: 1000, buchungen: [{ betrag: 400 }, { betrag: 600 }] }], notizen: ["a", "b"] });
    const report = run("Die Bank weist 1'000 CHF Saldo aus.", null, data);
    expect(report.data.columns).toEqual(["name", "saldo"]);
    expect(report.status).toBe("not-checkable");
    expect(report.open).toEqual(["1 weitere Liste(n) des Dokuments wurden nicht gelesen: «notizen».", "«buchungen»: eine Liste innerhalb von 1 Zeile(n) wurde nicht gelesen."]);
    // The 400 stands only in the unread inner list: it is reported as not found, never as confirmed.
    expect(run("Eine Buchung über 400 CHF.", null, data).figures[0]?.status).toBe("not-found");
  });
  test("several lists need a name; an unknown path, a list of numbers and a path on CSV are refused", () => {
    const two = JSON.stringify({ soll: [{ betrag: 1 }], haben: { posten: [{ betrag: 2 }] } });
    expect(() => run("1 CHF.", null, two)).toThrow("holds 2 lists of objects («soll», «haben.posten»); name one with --path");
    expect(run("Der Betrag ist 2 CHF.", null, two, "haben.posten").figures[0]?.status).toBe("exact");
    expect(run("Der Betrag ist 2 CHF.", null, two, "haben.posten").status).toBe("not-checkable");
    expect(() => run("1 CHF.", null, two, "fehlt")).toThrow("no list at «fehlt»");
    expect(() => run("1 CHF.", null, '{"werte":[1,2]}')).toThrow("holds no list of objects");
    expect(() => run("1 CHF.", null, "a;b\n1;2\n", "x")).toThrow("not JSON");
    expect(() => run("1 CHF.", null, '[{"a":1}]', "x")).toThrow("is a list already");
    expect(() => run("1 CHF.", null, '[{"a.b":1,"a":{"b":2}}]')).toThrow("same column «a.b»");
  });
  test("a total must name a number outside the list and a column with numbers", () => {
    expect(() => run("x", JSON.stringify({ totals: [{ total: "summen.fehlt", column: "konto.saldo" }] }))).toThrow("does not hold as a number outside its list");
    expect(() => run("x", JSON.stringify({ totals: [{ total: "summen.saldo", column: "konto.name" }] }))).toThrow("without numbers");
    expect(() => run("x", JSON.stringify({ totals: [{ total: "summen.saldo", column: "gibtsnicht" }] }))).toThrow("column the data does not have");
    expect(() => run("x", JSON.stringify({ totals: [{ total: "summen.saldo", column: "konto.saldo", extra: 1 }] }))).toThrow("A total needs");
    expect(run("Die Bank weist 1'000 CHF Saldo aus.", JSON.stringify({ totals: [{ total: "summen.saldo", column: "konto.saldo", where: { column: "bereich", value: "Eigenkapital" } }] })).totals[0]?.where).toContain("keine Zeile passt");
  });
  test("a flat list gives the same result as before, apart from the format name in the code", () => {
    const flat = '[{"kunde":"Meier","netto":100},{"kunde":"Huber","netto":250}]';
    const report = checkData(flat, "Meier hat 100 CHF netto.", null, "de");
    expect([report.status, report.open, report.totals, report.data.list]).toEqual(["no-finding", [], [], ""]);
    expect(renderData(report, "x", "de")).not.toContain("Gelesene Liste");
  });
});

describe("format 10: a declared period table is recomputed row by row and sum by sum", () => {
  // Invented yearly payroll ledger of a fictional company: twelve month columns, a stated total per wage type.
  const LEDGER = fixture("lohnkonto-muster-data.txt");
  const MONTHS = ["Januar", "Februar", "März", "April", "Mai", "Juni", "Juli", "August", "September", "Oktober", "November", "Dezember"];
  const SUMS = [
    { row: "Bruttolohn", plus: ["Monatliches Salär", "Bonus Auszahlung", "Schichtzulage"] },
    { row: "Total Abzüge", plus: ["AHV Abzug", "ALV Abzug", "BVG Pensionskasse"] },
    { row: "Nettolohn", plus: ["Bruttolohn"], minus: ["Total Abzüge"] },
  ];
  const rules = (over: Record<string, unknown> = {}) => JSON.stringify({ matrix: { label: "Bezeichnung", columns: MONTHS, total: "Gesamt", empty: "zero", sums: SUMS, ...over } });
  const REPLY = "Der Nettolohn im Oktober beträgt 4'652.20 CHF.";
  const run = (data = LEDGER, rulesText: string | null = rules()) => checkData(data, REPLY, rulesText, "de");

  test("confirmed: every row meets its total and every declared sum holds in all thirteen columns", () => {
    const report = run();
    expect(report.matrix.map(entry => entry.status)).toEqual(Array(13).fill("confirmed"));
    expect([report.status, report.open, report.counts.matrix, report.counts.matrixDiffer, report.format]).toEqual(["no-finding", [], 13, 0, "tronm-data-13"]);
    expect(renderData(report, "0.0.0", "de")).toContain("Matrix: 13 Zeile(n) und erklärte Summe(n) · 13 gehen auf · 0 weichen ab · 0 nicht prüfbar");
  });
  test("contradicted: one changed month is named in its row and in both sums it touches, with the difference", () => {
    const report = run(LEDGER.replace("5'301.50;5'335.00", "5'311.50;5'335.00"));
    expect(report.status).toBe("findings");
    const differ = report.matrix.filter(entry => entry.status === "contradicted");
    expect(differ.map(entry => entry.kind)).toEqual(["row", "sum", "sum"]);
    expect(differ[0]?.where).toContain("«Gesamt» nennt 65'186; die 12 Periodenwerte ergeben 65'196, eine Differenz von 10.");
    expect(differ[1]?.where).toContain("«Oktober»: genannt 5'311.5, gerechnet 5'301.5, Differenz -10");
    expect(report.matrix.find(entry => entry.name.startsWith("«Total Abzüge»"))?.status).toBe("confirmed");
    expect(renderData(report, "0.0.0", "de")).toContain("🔴 TRONM · Datenprüfung · 3 Befund(e)");
  });
  test("a wrong stated total is found although every month is right", () => {
    const report = run(LEDGER.replace("57'294.05", "57'394.05"));
    expect(report.matrix.filter(entry => entry.status === "contradicted").map(entry => entry.kind)).toEqual(["row", "sum"]);
  });
  test("not checkable: without the declaration an empty month is not a 0, and that is never a pass", () => {
    const report = run(LEDGER, rules({ empty: undefined }));
    const open = report.matrix.filter(entry => entry.status === "unverifiable");
    expect(open.map(entry => entry.kind)).toEqual(["row", "sum"]);
    expect(open[0]?.where).toContain("11 von 12 Periodenzelle(n) sind leer");
    expect([report.status, report.counts.matrixDiffer]).toEqual(["not-checkable", 0]);
    expect(report.open.join(" ")).toContain("2 Zeile(n) oder erklärte Summe(n) der Matrix liessen sich nicht nachrechnen.");
  });
  test("not checkable: a row without a stated total and a cell that holds text stay open even with empty = zero", () => {
    const noTotal = run(LEDGER.replace("1'286.00;811", ";811"));
    expect(noTotal.matrix[2]).toMatchObject({ kind: "row", status: "unverifiable" });
    expect(noTotal.matrix[2]?.where).toContain("in «Gesamt» steht keine Zahl");
    const text = run(LEDGER.replace("120.00;95.50", "offen;95.50"));
    expect(text.matrix[2]?.status).toBe("unverifiable");
    expect(text.status).toBe("not-checkable");
  });
  test("a difference outranks an open point, and the code changes with the matrix result", () => {
    const report = run(LEDGER.replace("5'301.50;5'335.00", "5'311.50;5'335.00"), rules({ empty: undefined }));
    expect(report.status).toBe("findings");
    expect(report.code).not.toBe(run().code);
  });
  test("nothing is guessed: without a matrix declaration no row is recomputed, and wrong declarations are refused", () => {
    expect(run(LEDGER, null).matrix).toEqual([]);
    expect(() => run(LEDGER, rules({ total: "Summe" }))).toThrow("names a column the data does not have: Summe");
    expect(() => run(LEDGER, rules({ columns: ["Januar", "Bezeichnung"] }))).toThrow("label, total and the period columns must be different");
    expect(() => run(LEDGER, rules({ sums: [{ row: "Bruttolohn", plus: ["Lohn"] }] }))).toThrow("names a row the data does not have");
    expect(() => run(LEDGER, rules({ sums: [{ row: "Bruttolohn", plus: ["Bruttolohn"] }] }))).toThrow("cannot be part of its own sum");
    expect(() => run(LEDGER, rules({ empty: "ignore" }))).toThrow("may only be \"zero\"");
    expect(() => run(`${LEDGER}1.00;;;;;;;;;;;;1.00;999;Nettolohn\n`)).toThrow("stands 2 times");
  });
  test("the fixture carries invented values only", () => {
    expect(LEDGER).not.toMatch(/\d{3}\.\d{4}\.\d{4}\.\d{2}|@|strasse|GmbH/i);
  });
});

describe("format 11: a declared rate statement is recomputed line by line, and lines above the table are named", () => {
  // Invented monthly pay slip of a fictional company: three lines printed above the table, rate in percent, base and amount.
  const SLIP = fixture("lohnblatt-muster-data.txt");
  const SUMS = [
    { row: "Total Abzüge", plus: ["AHV Abzug", "ALV Abzug", "NBU Unfall", "BVG Pensionskasse", "Krankentaggeld"] },
    { row: "Nettolohn", plus: ["Bruttolohn"], minus: ["Total Abzüge"] },
  ];
  const rules = (over: Record<string, unknown> = {}) => JSON.stringify({ rates: { label: "Bezeichnung", rate: "Satz", base: "Basis", amount: "Betrag", round: 0.05, sums: SUMS, ...over } });
  const REPLY = "Der Nettolohn beträgt 5'521.85 CHF.";
  const run = (data = SLIP, rulesText: string | null = rules(), header: number | null = 5) => checkData(data, REPLY, rulesText, "de", "", header ?? undefined);

  test("confirmed: every line with rate and base and both declared sums add up; the declared header gets a notice, not an open point", () => {
    const report = run();
    expect(report.rates.map(entry => [entry.kind, entry.status])).toEqual([...Array(5).fill(["row", "confirmed"]), ["sum", "confirmed"], ["sum", "confirmed"]]);
    expect([report.status, report.open, report.counts.rates, report.counts.ratesDiffer, report.counts.ratesPlain, report.format]).toEqual(["no-finding", [], 7, 0, 4, "tronm-data-13"]);
    expect(report.data.above).toEqual({ header: 5, lines: 3, declared: true });
    expect(report.notices.join(" ")).toContain("3 Zeile(n) über der erklärten Kopfzeile (Zeile 5)");
    expect(report.rates[3]?.where).toContain("1.213 % von 6'300 ergeben 76.4 (auf 0.05 gerundet aus 76.419)");
    const text = renderData(report, "0.0.0", "de");
    expect(text).toContain("Sätze: 7 Zeile(n) und erklärte Summe(n) · 7 gehen auf · 0 weichen ab · 0 nicht prüfbar · 4 Zeile(n) ohne Satz und Basis nicht nachgerechnet");
    expect(text).toContain("Kopfzeile: Zeile 5 (erklärt) · 3 Zeile(n) darüber nicht verglichen");
  });
  test("a header that was only recognised is an assumption: the table is read, the result stays not checkable and names --header", () => {
    const report = run(SLIP, rules(), null);
    expect(report.data.columns).toEqual(["Lohnart", "Bezeichnung", "Satz", "Basis", "Betrag"]);
    expect(report.data.above).toEqual({ header: 5, lines: 3, declared: false });
    expect([report.status, report.counts.ratesDiffer, report.counts.exact]).toEqual(["not-checkable", 0, 1]);
    expect(report.open).toHaveLength(1);
    expect(report.open[0]).toContain("Erklären Sie sie mit --header 5");
    expect(report.code).not.toBe(run().code);
  });
  test("contradicted: a changed deduction is named in its line and in the sum it belongs to, with the difference", () => {
    const report = run(SLIP.replace("333.90", "343.90"));
    const differ = report.rates.filter(entry => entry.status === "contradicted");
    expect(differ.map(entry => entry.kind)).toEqual(["row", "sum"]);
    expect(differ[0]?.where).toContain("«Betrag» nennt 343.9; 5.3 % von 6'300 ergeben 333.9 (auf 0.05 gerundet), eine Differenz von -10.");
    expect(differ[1]?.where).toContain("genannt 778.15, gerechnet 788.15, eine Differenz von 10.");
    expect(report.status).toBe("findings");
    expect(renderData(report, "0.0.0", "de")).toContain("🔴 TRONM · Datenprüfung · 2 Befund(e)");
  });
  test("a wrong net amount is found although every deduction is right", () => {
    const report = run(SLIP.replace("5'521.85", "5'621.85"), rules(), 5);
    expect(report.rates.filter(entry => entry.status === "contradicted").map(entry => entry.name)).toEqual(["«Nettolohn» = «Bruttolohn» − «Total Abzüge»"]);
  });
  test("the rounding step is the person's declaration: without it 76.40 is not 1.213 % of 6'300 to the cent", () => {
    const report = run(SLIP, rules({ round: undefined }));
    const differ = report.rates.filter(entry => entry.status === "contradicted");
    expect(differ).toHaveLength(1);
    expect(differ[0]?.where).toContain("ergeben 76.42 (auf 0.01 gerundet), eine Differenz von 0.02");
  });
  test("not checkable: a rate without a base, a line without an amount and an empty part of a sum are never a pass", () => {
    const noBase = run(SLIP.replace("A002;ALV Abzug;1.10;6'300.00;69.30", "A002;ALV Abzug;1.10;;69.30"));
    expect(noBase.rates[2]).toMatchObject({ kind: "row", status: "unverifiable" });
    expect(noBase.rates[2]?.where).toContain("in «Basis» steht keine Zahl");
    expect([noBase.status, noBase.counts.ratesDiffer]).toEqual(["not-checkable", 0]);
    expect(noBase.open.join(" ")).toContain("1 Zeile(n) oder erklärte Summe(n) der Satzrechnung liessen sich nicht nachrechnen.");
    const noAmount = run(SLIP.replace("A005;BVG Pensionskasse;;;245.00", "A005;BVG Pensionskasse;;;"));
    expect(noAmount.rates.filter(entry => entry.status === "unverifiable").map(entry => entry.kind)).toEqual(["sum"]);
    expect(noAmount.rates.find(entry => entry.status === "unverifiable")?.where).toContain("eine leere Zelle ist keine 0");
    const text = run(SLIP.replace("A006;Krankentaggeld;0.85;6'300.00", "A006;Krankentaggeld;offen;6'300.00"));
    expect(text.rates[4]?.status).toBe("unverifiable");
  });
  test("nothing is guessed: without a declaration no line is recomputed, and wrong declarations are refused", () => {
    expect(run(SLIP, null).rates).toEqual([]);
    expect(() => run(SLIP, rules({ round: 0.02 }))).toThrow("\"round\" may only be one of 0.01, 0.05, 0.1, 0.5, 1");
    expect(() => run(SLIP, rules({ base: "Grundlage" }))).toThrow("names a column the data does not have: Grundlage");
    expect(() => run(SLIP, rules({ base: "Satz" }))).toThrow("must be different columns");
    expect(() => run(SLIP, rules({ sums: [{ row: "Nettolohn", plus: ["Lohn"] }] }))).toThrow("names a row the data does not have");
    expect(() => run(`${SLIP}999;Nettolohn;;;1.00\n`)).toThrow("stands 2 times");
  });
  test("lines above the table: unclear shapes are read as before, and the header line can only be declared for CSV", () => {
    const plain = "Lohnart;Bezeichnung;Betrag\nA;Eins;1.00\nB;Zwei;2.00\n";
    expect(parseTable(plain, { preamble: true }).above).toBeUndefined();
    // One column whose cells carry commas stays one column: the first line is the header, not a line above a table.
    const single = parseTable("Ort\nNord, Mitte, West\nSüd, Ost, Tal\n", { preamble: true });
    expect([single.columns, single.above]).toEqual([["Ort"], undefined]);
    // Two columns are too little shape to tell a header from a line above it.
    expect(parseTable("Bericht 2031\nPosten;Betrag\nA;1.00\nB;2.00\n", { preamble: true }).columns).toEqual(["Bericht 2031"]);
    // The first wide line holds a number: it is a data row, so no header is assumed.
    expect(parseTable("Bericht\nA;Eins;1.00\nB;Zwei;2.00\n", { preamble: true }).above).toBeUndefined();
    // A recognised header needs a row with a number below it.
    expect(parseTable("Bericht\nCode;Name;Ort\nA;Eins;Nord\nB;Zwei;Süd\n", { preamble: true }).above).toBeUndefined();
    expect(parseTable("Bericht\nCode;Name;Wert\nA;Eins;1.00\nB;Zwei;2.00\n", { preamble: true }).above).toEqual({ header: 2, lines: 1, declared: false });
    // Readers that have no place to name unread lines (claims, contracts) do not look for a header further down.
    expect(parseTable(SLIP).columns).toEqual(["Lohnabrechnung", "März 2031"]);
    expect(parseTable("Bericht 2031\nPosten;Betrag\nA;1.00\nB;2.00\n", { header: 2 }).columns).toEqual(["Posten", "Betrag"]);
    expect(() => parseTable(SLIP, { header: 4 })).toThrow("line 4 is empty or does not exist");
    expect(() => parseTable(SLIP, { header: 99 })).toThrow("line 99 is empty or does not exist");
    expect(() => parseTable("[{\"a\":1}]", { header: 2 })).toThrow("this data file is JSON");
  });
  test("the fixture carries invented values only", () => {
    expect(SLIP).not.toMatch(/\d{3}\.\d{4}\.\d{4}\.\d{2}|@|strasse|GmbH|CH\d{2}/i);
  });
});

describe("format 12: a summary line under the table is declared, recomputed and never counted as a data line on a guess", () => {
  // Invented list of invoices of fictional customers with a summary line as its last line.
  const LIST = fixture("belegliste-muster-data.txt");
  const rules = (footer: unknown = { label: "Beleg", row: "Total", columns: ["Netto", "MWST", "Brutto", "Stück"] }) => JSON.stringify({ footer });
  const REPLY = "Die vier Belege ergeben zusammen 5'945.50 CHF brutto.";
  const run = (data = LIST, rulesText: string | null = rules(), reply = REPLY) => checkData(data, reply, rulesText, "de");

  test("confirmed: every declared column of the summary line equals the lines above, and the line is not a data line", () => {
    const report = run();
    expect(report.footer.map(entry => [entry.column, entry.status])).toEqual([["Netto", "confirmed"], ["MWST", "confirmed"], ["Brutto", "confirmed"], ["Stück", "confirmed"]]);
    expect([report.status, report.open, report.data.rows, report.counts.footer, report.counts.footerDiffer, report.format]).toEqual(["no-finding", [], 4, 4, 0, "tronm-data-13"]);
    expect(report.notices.join(" ")).toContain("Die letzte Zeile («Total») wurde als Summenzeile erklärt");
    const text = renderData(report, "0.0.0", "de");
    expect(text).toContain("Summenzeile: 4 Spalte(n) erklärt · 4 gehen auf · 0 weichen ab · 0 nicht prüfbar");
    expect(text).toContain("∑ Summenzeile geht auf · «Total» · «Brutto»: die 4 Zeilen darüber ergeben 5'945.5.");
  });
  test("without a declaration the line stays a data line, the result is not checkable and names the declaration", () => {
    const report = run(LIST, null);
    expect([report.status, report.data.rows, report.counts.footer]).toEqual(["not-checkable", 5, 0]);
    expect(report.open).toHaveLength(1);
    expect(report.open[0]).toContain("Die letzte Zeile (Datenzeile 5) entspricht in «Netto», «MWST», «Brutto», «Stück» der Summe aller Zeilen darüber");
    expect(report.open[0]).toContain("\"footer\"");
    expect(report.code).not.toBe(run().code);
  });
  test("the double count is real: a doubled total passes only while the summary line is read as a data line", () => {
    const doubled = "Die Belege ergeben zusammen 11'891.00 CHF brutto.";
    expect(run(LIST, null, doubled).counts["not-found"]).toBe(0);
    const declared = run(LIST, rules(), doubled);
    expect([declared.status, declared.counts["not-found"]]).toEqual(["findings", 1]);
  });
  test("contradicted: a summary line that does not match the lines above is named with both numbers and the difference", () => {
    const report = run(LIST.replace("Total;;5'500.00;445.50;5'945.50;20", "Total;;5'500.00;445.50;6'045.50;20"), rules(), "Der Nettobetrag liegt bei 5'500.00 CHF.");
    const differ = report.footer.filter(entry => entry.status === "contradicted");
    expect(differ.map(entry => entry.column)).toEqual(["Brutto"]);
    expect(differ[0]?.where).toContain("genannt 6'045.5, die 4 Zeilen darüber ergeben 5'945.5, eine Differenz von -100.");
    expect(report.status).toBe("findings");
    expect(renderData(report, "0.0.0", "de")).toContain("✗ SUMMENZEILE WEICHT AB");
  });
  test("a changed line above is found through the summary line", () => {
    const report = run(LIST.replace("RE-3003;Praxis Lindenweg;400.00", "RE-3003;Praxis Lindenweg;450.00"), rules(), "Der Bruttobetrag liegt bei 5'945.50 CHF.");
    expect(report.footer.filter(entry => entry.status === "contradicted").map(entry => entry.column)).toEqual(["Netto"]);
  });
  test("not checkable: an empty cell above, an empty summary cell and an undeclared number of the summary line are never a pass", () => {
    const gap = run(LIST.replace("RE-3002;Werkstatt Sonnmatt;2'500.00;202.50", "RE-3002;Werkstatt Sonnmatt;2'500.00;"));
    expect(gap.footer[1]).toMatchObject({ column: "MWST", status: "unverifiable" });
    expect(gap.footer[1]?.where).toContain("eine leere Zelle ist keine 0");
    expect(gap.status).toBe("not-checkable");
    const empty = run(LIST.replace("Total;;5'500.00;445.50;5'945.50;20", "Total;;5'500.00;;5'945.50;20"));
    expect(empty.footer[1]?.where).toContain("in der Summenzeile steht dort keine Zahl");
    const partial = run(LIST, rules({ label: "Beleg", row: "Total", columns: ["Netto", "MWST", "Brutto"] }));
    expect(partial.status).toBe("not-checkable");
    expect(partial.open.join(" ")).toContain("Die Summenzeile enthält eine Zahl in «Stück», die \"footer\" nicht nennt");
  });
  test("the person can state that the last line is a data line, and wrong declarations are refused", () => {
    const none = run(LIST, rules("none"));
    expect([none.status, none.open, none.data.rows]).toEqual(["no-finding", [], 5]);
    expect(() => run(LIST, rules({ label: "Beleg", row: "RE-3001", columns: ["Netto"] }))).toThrow("Only the last line can be declared");
    expect(() => run(LIST, rules({ label: "Beleg", row: "Total", columns: ["Rabatt"] }))).toThrow("names a column the data does not have");
    expect(() => run(LIST, rules({ label: "Beleg", row: "Total", columns: [] }))).toThrow("\"columns\" must be a list");
    expect(() => run(LIST, rules({ label: "Beleg", row: "Total", columns: ["Netto"], guess: true }))).toThrow("\"footer\" needs");
  });
  test("counter-cases: a last line that is not the sum of the lines above, and a table of two lines, raise nothing", () => {
    expect(run(LIST.replace("\nTotal;;5'500.00;445.50;5'945.50;20", ""), null, "Beleg RE-3004 lautet auf 1'729.60 CHF.").status).toBe("no-finding");
    expect(run("Name;Wert\nA;5\nB;5\n", null, "B hat den Wert 5.").status).toBe("no-finding");
  });
  test("the fixture carries invented values only", () => {
    expect(LIST).toContain("Atelier Birkenhof");
    expect(LIST).not.toMatch(/CH\d{2}\s?\d{4}|756\.\d{4}/);
  });
});

// Fictional. Four regions; the counter-checks of an independent test of 0.17.0 run through the CLI in data-gegenproben.test.ts.
const FOUR = "Region,Tests,Positive,Kosten,Einwohner\nNord,50,10,500,1000\nSued,80,8,0,1200\nWald,8,0,145,290\nWest,191,5,600,1000\n";
const FOUR_RULES = JSON.stringify({ terms: { positiv: "Positive", Kosten: "Kosten", Test: "Tests", Einwohner: "Einwohner" }, measures: [{ name: "Positivquote", numerator: "Positive", denominator: "Tests" }] });
const four = (reply: string, data = FOUR) => checkData(data, reply, FOUR_RULES, "de");

describe("format 13: what the words around a found value claim is named, never passed over", () => {
  test("moved from the known misses of format 4, sentence unchanged: the comparison is named as not recomputed", () => {
    const report = region("Jede Region hat mehr als 50 Tests durchgeführt.");
    expect(report.status).toBe("not-checkable");
    expect(report.open[0]).toContain("«mehr als»");
  });
  test("a share between two named columns is not confirmed by a share with a third column", () => {
    expect(four("Bei Nord waren 10 % der Tests positiv.").status).toBe("findings");
    expect(four("Bei Nord waren 20 % der Tests positiv.").status).toBe("no-finding");
  });
  test("a denied figure, a comparison word, a sub-unit and a period without a date column are not a match", () => {
    for (const [sentence, word] of [["Süd hatte nicht 80 Tests.", "«nicht»"], ["Süd hatte mehr als 80 Tests.", "«mehr als»"], ["Nord hatte Kosten von 500 Rappen.", "«Rappen»"], ["Süd hatte im Mai 80 Tests.", "«mai»"]] as const) {
      const report = four(sentence);
      expect([sentence, report.status]).toEqual([sentence, "not-checkable"]);
      expect(report.open.join(" ")).toContain(word);
      expect(report.figures[0]?.status).toBe("exact");
    }
  });
  test("a sentence that opens with a name the data does not hold is not a match", () => {
    expect(four("Ost hatte 8 Tests.").open[0]).toContain("«Ost»");
    expect(four("In Ost gab es 8 Tests.").status).toBe("not-checkable");
  });
  test("a column sum that leaves out an empty cell is not a match", () => {
    expect(four("Die Gesamtkosten betrugen CHF 645.", FOUR.replace(",600,", ",,")).status).toBe("not-checkable");
    expect(four("Insgesamt gab es 18 positive Fälle.", FOUR.replace("191,5,", "191,,")).open[0]).toContain("1 leere Zelle(n)");
  });
  test("«nur» before a named row also claims that no other row holds a 0", () => {
    const report = four("Nur Süd ist kostenfrei.", FOUR.replace(",145,", ",0,"));
    expect(report.statements[0]?.status).toBe("contradicted");
    expect(report.statements[0]?.where).toContain("Datenzeile 3");
    expect(four("Nur Süd ist kostenfrei.").statements[0]?.status).toBe("confirmed");
    expect(four("Nur Süd ist kostenfrei.", FOUR.replace(",145,", ",,")).statements[0]?.status).toBe("unverifiable");
  });
  test("counter-checks: sentences without such a word end as before", () => {
    for (const sentence of ["Süd hatte 80 Tests.", "Nord hatte 50 Tests und Süd 80 Tests.", "Nord hatte Kosten von 500 Franken.", "Die Kosten betrugen insgesamt CHF 1'245.", "Nord hatte eine Positivquote von 20 %."]) expect([sentence, four(sentence).status]).toEqual([sentence, "no-finding"]);
    expect(orders("Die 3 nicht stornierten Aufträge ergeben 460 netto.").map(f => f.status)).toEqual(["exact", "exact"]);
  });
});

describe("known misses added with format 13", () => {
  test("a comparison or denial said in another word is not seen", () => {
    expect(four("Süd hatte über 80 Tests.").status).toBe("no-finding");
    expect(four("Süd hatte keineswegs 80 Tests.").status).toBe("no-finding");
    expect(four("Süd hatte 80 Tests, nicht mehr.").status).toBe("no-finding");
  });
  test("an unknown name that does not open the sentence, and a period that is neither month nor quarter, are not seen", () => {
    expect(four("Tests in Ost: 8.").status).toBe("no-finding");
    expect(four("Süd hatte im ersten Halbjahr 80 Tests.").status).toBe("no-finding");
  });
  test("a true denial of a value another column holds is still reported as a finding", () => {
    expect(four("Süd hatte nicht 8 Tests.").status).toBe("findings");
  });
});

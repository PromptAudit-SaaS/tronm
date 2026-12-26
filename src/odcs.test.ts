import { describe, expect, test } from "bun:test";
import { readFileSync } from "node:fs";
import { claimsRequest } from "./claims";
import { parseTable } from "./data";
import { checkContract, contractDefinitions, parseYamlSubset, readContract, renderContract } from "./odcs";

const fixture = (name: string) => readFileSync(new URL(`./fixtures/${name}`, import.meta.url), "utf8");
const data = fixture("ext-kundendienst-data.txt");
const contract = fixture("odcs-kundendienst.yaml");
const small = (properties: string, rows: string) => ({
  contract: `apiVersion: v3.0.2\nkind: DataContract\nname: t\nversion: 1.0.0\nschema:\n  - name: t\n    properties:\n${properties}`,
  data: `id,amount,day,active\n${rows}`,
});

describe("YAML subset: read what is plain, refuse what would have to be guessed", () => {
  test("mappings, lists, quoted text, comments and text blocks", () => {
    const value = parseYamlSubset(`a: 1 # one\nb: "x: # y"\nc:\n  - k: v\n    n: -2.5\n  - plain\nd: |\n  line 1\n  line 2\ne: >-\n  folded\n  text\nf: [x, 2, true]\nq: ['a, b', "", null, "c"]\nz: [ ]\ng:\n- same\n- indent\nh: ~\n`);
    expect(value).toEqual({ a: 1, b: "x: # y", c: [{ k: "v", n: -2.5 }, "plain"], d: "line 1\nline 2\n", e: "folded text", f: ["x", 2, true], q: ["a, b", "", null, "c"], z: [], g: ["same", "indent"], h: null });
  });
  test.each([
    ["anchor", "a: &x 1"], ["alias", "a: *x"], ["tag", "a: !!str 1"], ["inline object", "a: {b: 1}"], ["nested list", "a: [[1], 2]"], ["text continued by a backslash", "a: \"one\\\n  two\""], ["tab", "a:\n\tb: 1"],
    ["second document", "a: 1\n---\nb: 2"], ["repeated key", "a: 1\na: 2"], ["continued plain text", "a: one\n  two"], ["stray indentation", "a: 1\n   b: 2"],
  ])("refuses %s", (_name, text) => { expect(() => parseYamlSubset(text)).toThrow(/Contract line/); });
});

describe("contract shape", () => {
  test("needs kind, a v3 apiVersion and a schema; several objects need a name", () => {
    expect(() => readContract("kind: Other\napiVersion: v3.0.0\nschema: []")).toThrow("kind: DataContract");
    expect(() => readContract("kind: DataContract\napiVersion: v2.2.2\nschema:\n  - name: a")).toThrow("v3.x");
    const two = "kind: DataContract\napiVersion: v3.0.2\nschema:\n  - name: a\n    properties:\n      - name: x\n  - name: b\n    properties:\n      - name: y\n";
    expect(() => readContract(two)).toThrow("--object");
    expect(readContract(two, "b").properties.map(p => p.name)).toEqual(["y"]);
    expect(readContract(two, "b").unchecked).toContain("1 other schema object(s)");
  });
  test("the same contract as JSON reads the same", () => {
    const asJson = JSON.stringify(parseYamlSubset(contract));
    expect(readContract(asJson)).toEqual(readContract(contract));
  });
});

describe("data file against contract", () => {
  test("the fixture conforms; the quality rule it names is listed as not checked, never passed over", () => {
    const report = checkContract(data, contract, "de");
    expect(report.findings).toEqual([]);
    expect(report.status).toBe("conforms-partly-unchecked");
    expect(report.unchecked).toEqual(["Kontakte: 1 quality rule(s)"]);
    expect(report.undeclared).toEqual([]);
    expect(report.truthCertified).toBe(false);
    expect(renderContract(report, "0", "de")).toContain("ein Teil wurde nicht geprüft");
  });
  test("each rule reports the rows that break it", () => {
    const { contract: c, data: d } = small(
      "      - name: id\n        logicalType: integer\n        primaryKey: true\n      - name: amount\n        logicalType: number\n        required: true\n        logicalTypeOptions:\n          minimum: 0\n          maximum: 100\n      - name: day\n        logicalType: date\n      - name: active\n        logicalType: boolean\n      - name: missing\n        logicalType: string\n",
      "1,10.5,2026-01-31,true\n1,abc,2026-02-30,yes\n3,,31.01.2026,false\n4,-2,2026-03-01,\n5,101,2026-01-31T25:00:00,true\n",
    );
    const report = checkContract(d, c, "en");
    const found = Object.fromEntries(report.findings.map(f => [`${f.column}/${f.rule}`, f.examples]));
    expect(found).toEqual({ "id/key": [1, 2], "amount/type": [2], "amount/required": [3], "amount/minimum": [4], "amount/maximum": [5], "day/type": [2, 3, 5], "active/type": [2], "missing/missing-column": [] });
    expect(report.status).toBe("differs");
  });
  test("an empty cell is not a type error and not a zero", () => {
    const { contract: c, data: d } = small("      - name: amount\n        logicalType: integer\n        logicalTypeOptions:\n          minimum: 1\n", "1,,,\n2,5,,\n");
    const report = checkContract(d, c, "en");
    expect(report.findings).toEqual([]);
    expect(report.undeclared).toEqual(["id", "day", "active"]);
  });
  test("a date format, a pattern and a nested type are named as not checked", () => {
    const { contract: c, data: d } = small("      - name: day\n        logicalType: date\n        logicalTypeOptions:\n          format: dd.MM.yyyy\n      - name: id\n        logicalType: string\n        logicalTypeOptions:\n          pattern: ^x\n      - name: active\n        logicalType: object\n", "1,1,31.01.2026,true\n");
    const report = checkContract(d, c, "en");
    expect(report.findings).toEqual([]);
    expect(report.unchecked).toEqual(["day: option «format»", "id: option «pattern»", "active: nested type «object»"]);
  });
  test("a declared constraint this reader does not know is listed, and an unread table note keeps conformity partial", () => {
    const { contract: c } = small("      - name: amount\n        logicalType: number\n        enum: [1, 2]\n", "");
    const report = checkContract("amount,other\n1,2,3\n", c, "en");
    expect(report.unchecked).toEqual(["amount: property «enum»"]);
    expect(report.notes.length).toBe(1);
    expect(report.status).toBe("conforms-partly-unchecked");
    const onlyType = c.replace("        enum: [1, 2]\n", "");
    expect(checkContract("amount,other\n1,2,3\n", onlyType, "en").status).toBe("conforms-partly-unchecked");
  });
  test("a malformed constraint is refused, not discarded", () => {
    const { contract: c } = small("      - name: amount\n        logicalType: number\n        required: 'false'\n", "");
    expect(() => readContract(c)).toThrow("must be true or false");
    expect(() => readContract(c.replace("        required: 'false'", "        logicalTypeOptions:\n          minimum: abc"))).toThrow("finite number");
  });
  test("the code changes with the data and with the contract", () => {
    const base = checkContract(data, contract, "de").code;
    expect(checkContract(data.replace("T-4111", "T-4199"), contract, "de").code).not.toBe(base);
    expect(checkContract(data, contract.replace("maximum: 120", "maximum: 121"), "de").code).not.toBe(base);
    expect(checkContract(data, contract, "en").code).toBe(base);
  });
});

describe("definitions for the claims request", () => {
  test("only names and descriptions of columns the file has; no data value is added", () => {
    const definitions = contractDefinitions(readContract(contract), parseTable(data));
    expect(definitions.map(d => d.column)).toEqual(["Ticket_ID", "Datum", "Dauer_min", "Kontakte", "Gutschrift_CHF"]);
    const withContract = claimsRequest(data, "Bericht.", definitions).user;
    const without = claimsRequest(data, "Bericht.").user;
    expect(withContract).toContain('"businessName":"Bearbeitungsdauer"');
    expect(withContract).toContain("Tag der Eröffnung: nicht der Abschluss");
    expect(without).not.toContain("businessName");
    for (const cell of ["310", "20.00", "35.00", "120"]) expect(withContract.includes(`"${cell}"`)).toBe(false);
  });
});

describe("tronm-odcs-2: a summary line under the table is named", () => {
  const CONTRACT = "apiVersion: v3.0.2\nkind: DataContract\nname: belege\nversion: 1.0.0\nschema:\n  - name: belege\n    properties:\n      - name: Beleg\n        logicalType: string\n        required: true\n      - name: Netto\n        logicalType: number\n      - name: Brutto\n        logicalType: number\n";
  const LIST = "Beleg;Netto;Brutto\nRE-3001;1'000.00;1'081.00\nRE-3002;2'500.00;2'702.50\nRE-3003;400.00;432.40\n";
  test("without a summary line the file conforms; with one the result is only partly checked and names the line", () => {
    expect(checkContract(LIST, CONTRACT, "de").status).toBe("conforms");
    const report = checkContract(`${LIST}Total;3'900.00;4'215.90\n`, CONTRACT, "de");
    expect([report.status, report.format]).toEqual(["conforms-partly-unchecked", "tronm-odcs-2"]);
    expect(report.notes.join(" ")).toContain("Die letzte Zeile (Datenzeile 4) entspricht in «Netto», «Brutto» der Summe aller Zeilen darüber");
  });
});

import { describe, expect, test } from "bun:test";
import { lawBrief, researchBrief } from "./briefs";

describe("research and legal-scope orders", () => {
  test("every depth keeps the topic unchanged and forbids absolute statements", () => {
    const topic = "A tool that helps an AI understand people. Not only for developers.";
    for (const depth of ["quick", "deep", "expert"] as const) {
      const brief = researchBrief(depth, topic);
      expect(brief).toContain(topic);
      expect(brief).toContain('No absolute statements such as "does not exist"');
      expect(brief).toContain("Not covered");
    }
    expect(researchBrief("quick", topic)).not.toContain("several technical terms");
    expect(researchBrief("expert", topic)).toContain("Never state that everything was covered");
    expect(() => researchBrief("quick", "  ")).toThrow();
  });
  test("the legal order uses only declared places, asks for missing ones and is never called advice", () => {
    const full = lawBrief({ project: "Shop for 20 T-shirts", operator: "Switzerland", markets: "Switzerland, Germany", users: "consumers" });
    expect(full).toContain("Operator established in: Switzerland");
    expect(full).not.toContain("Ask first");
    expect(full).toContain("not legal advice");
    expect(full).toContain("primary source");
    const partial = lawBrief({ project: "Shop for 20 T-shirts", operator: "", markets: "", users: "" });
    expect(partial).toContain("Ask first");
    expect(partial).toContain("Do not assume a country.");
    expect(partial).toContain("## 5. Report format");
    expect(() => lawBrief({ project: "x", operator: "y".repeat(301), markets: "", users: "" })).toThrow();
  });
});

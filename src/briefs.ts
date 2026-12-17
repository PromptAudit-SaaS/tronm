/** Research and legal-scope briefs: fixed, local text assembly. They instruct an AI how to work and report; they contain no research results and no legal content. */
import { bounded } from "./core";

export const DEPTHS = ["quick", "deep", "expert"] as const;
export type Depth = (typeof DEPTHS)[number];
const DEPTH: Record<Depth, { title: string; scope: string[] }> = {
  quick: {
    title: "Quick orientation",
    scope: [
      "Give the big picture first: what the field is, who the leading providers and standards are, and where the idea sits in it.",
      "Use a small number of primary sources (official documentation, publications, release notes). Say how many you read.",
      "Stop after the orientation. List what a deeper pass would have to cover.",
    ],
  },
  deep: {
    title: "In-depth collection",
    scope: [
      "Start from the big picture and the leading providers, then cover standards, direct alternatives, smaller tools and niches.",
      "Translate the idea into several technical terms and alternative descriptions and search for each; do not search only for one name or one narrow definition.",
      "Record existing partial solutions, integrations and counter-examples, not only complete products.",
      "State the time or source budget you worked within and what it left out.",
    ],
  },
  expert: {
    title: "Expert research",
    scope: [
      "Cover the relevant areas systematically: leading providers, official documentation and changes, standards, direct alternatives, smaller tools, niches, adjacent fields and how the parts work together.",
      "Translate the idea into several technical terms and alternative descriptions, list the terms you used, and search for each.",
      "Record existing partial solutions, integrations and counter-examples. Actively look for evidence against the idea being new or better.",
      "Map the remaining gaps in knowledge explicitly. Never state that everything was covered or that nothing exists; state what was searched and what was not.",
    ],
  },
};

export function researchBrief(depth: Depth, topicInput: string): string {
  bounded(topicInput);
  const d = DEPTH[depth];
  const list = (items: string[]) => items.map(item => `- ${item}`).join("\n");
  return [
    `RESEARCH ORDER · ${d.title.toUpperCase()}`,
    "Work as a careful researcher. The topic below is in my own words; do not replace it with a different one.",
    `## 1. Topic (my words, unchanged)\n${topicInput.trim()}`,
    `## 2. Scope of this pass\n${list(d.scope)}`,
    `## 3. Sources
- Prefer primary sources. For each source state: why it is relevant, how current it is, whether it is a primary source or someone's opinion, which statement it supports, and its limits.
- Big names are starting points, not proof. Stars, feedback, web presence and vendor names alone do not show quality; do not allege paid or fake presence without evidence either.
- Judge technical quality and reach separately. Screenshots and marketing figures are hints, not independent verification.
- If you cannot open or search something, say so. Do not cite a source you did not read.`,
    `## 4. Statements
- Separate in every part: read in a source (with the source), concluded by you, assumed, unchecked.
- No absolute statements such as "does not exist", "the only one", "gap open", "confirmed" or guaranteed market chances. Say instead what was searched, with which terms, and what was found.
- Keep numbers, names and conditions exactly as the source gives them.`,
    `## 5. Report format
1. Understanding: the topic in at most three sentences.
2. Big picture.
3. Findings: statement | source | kind of source | date | limit.
4. Alternatives, partial solutions and counter-examples.
5. Not covered: areas, terms and sources that this pass left out.
6. Open questions for me (at most three).`,
  ].join("\n\n");
}

export interface LawInput { project: string; operator: string; markets: string; users: string }
const short = (value: string, field: string) => {
  const text = value.replace(/\s+/g, " ").trim();
  if (text.length > 300) throw new Error(`${field} exceeds 300 characters.`);
  return text;
};

/** Assembles the order for a legal-scope check. The places are the user's own declaration; TRONM holds no legal rules and gives no legal advice. */
export function lawBrief(input: LawInput): string {
  bounded(input.project);
  const operator = short(input.operator, "Operator location");
  const markets = short(input.markets, "Target markets");
  const users = short(input.users, "Kind of users");
  const missing = [...(operator ? [] : ["where the operator is established"]), ...(markets ? [] : ["which countries or regions the offer targets"])];
  return [
    "LEGAL SCOPE ORDER",
    "Determine which legal requirements this project has to consider. This is preparation for a professional review, not legal advice, and you must say so in your answer.",
    `## 1. Project (my words, unchanged)\n${input.project.trim()}`,
    `## 2. My declarations\n- Operator established in: ${operator || "not stated"}\n- Offer targets: ${markets || "not stated"}\n- Kind of users: ${users || "not stated"}`,
    ...(missing.length ? [`## 3. Ask first\nBefore anything else, ask me ${missing.join(" and ")}. Do not assume a country.`] : []),
    `## ${missing.length ? 4 : 3}. How you work
- Derive the applicable rules from the operator's location, the target markets, the kind of users and the activity. Do not apply one country's template to another, and do not list laws of countries that are not involved.
- Consider from the start: provider identification or imprint, terms of use, consumer and distance-selling rules, price indication, data protection, cookies and tracking, sector rules for the activity, and rules for AI-generated content where relevant.
- Where several regimes apply, name each and say which requirement is the strictest for the point in question.
- Support every requirement with a current primary source from the competent authority or the legal text itself, with its scope and date. If you cannot open the source, say so and mark the point as unchecked.
- No statement that the project is compliant, legally safe or certified. State uncertainties and where a qualified professional must decide.`,
    `## ${missing.length ? 5 : 4}. Report format
1. Understanding: project, places and users in at most three sentences.
2. Requirements: topic | requirement | applies because | primary source and date | status (read in source / assumed / unchecked).
3. What has to be built or written for it (pages, notices, fields, processes).
4. Open points and questions for a qualified professional.`,
  ].join("\n\n");
}

export const MAX_BYTES = 1_048_576;
export function bounded(input: string): void {
  if (new TextEncoder().encode(input).byteLength > MAX_BYTES) throw new Error("Input exceeds 1 MiB.");
  if (!input.trim()) throw new Error("Input is empty.");
}
export function tune(input: string) {
  bounded(input);
  const original = input.trim();
  const hints = [
    "Specify the expected output format.",
    "Provide acceptance criteria and relevant constraints.",
    "Ask the model to identify missing information rather than invent it.",
  ];
  return { prompt: original, hints, note: "Task preserved. Review suggestions before adding them; no quality or token-saving guarantee." };
}
export function heal(input: string) {
  bounded(input);
  let text = input.trim();
  const repairs: string[] = [];
  const fenced = /^```(?:json)?\s*\n([\s\S]*?)\n```$/i.exec(text);
  if (fenced) { text = fenced[1] ?? ""; repairs.push("Removed one enclosing Markdown fence."); }
  let output = "";
  let inString = false;
  let escaped = false;
  let removed = false;
  for (let i = 0; i < text.length; i++) {
    const char = text[i] ?? "";
    if (inString) {
      output += char;
      if (escaped) escaped = false;
      else if (char === "\\") escaped = true;
      else if (char === '"') inString = false;
      continue;
    }
    if (char === '"') inString = true;
    if (char === "," && /^\s*[}\]]/.test(text.slice(i + 1))) { removed = true; continue; }
    output += char;
  }
  if (removed) repairs.push("Removed trailing commas outside string values.");
  try { JSON.parse(output); }
  catch { throw new Error("Cannot safely repair this input. No values or missing structure were invented."); }
  return { json: output, repairs, note: "JSON syntax validated; schema, business meaning and workflow execution were not checked." };
}

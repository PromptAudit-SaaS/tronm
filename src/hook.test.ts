import { describe, expect, test } from "bun:test";
import { mkdtemp, rm, symlink, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { HOOK_LIMITS, hookConfig, lastHumanWords, parseStopEvent, readTranscriptTail } from "./hook";

const line = (o: unknown) => JSON.stringify(o);
const user = (content: unknown, extra: Record<string, unknown> = {}) => line({ type: "user", message: { role: "user", content }, ...extra });

describe("stop-hook adapter", () => {
  test("takes reply, transcript path and the continuing flag from a Stop event and nothing else", () => {
    const event = parseStopEvent(line({ hook_event_name: "Stop", last_assistant_message: "Done.", transcript_path: "/x/t.jsonl", stop_hook_active: true, cwd: "/elsewhere" }));
    expect(event).toEqual({ reply: "Done.", transcriptPath: "/x/t.jsonl", continuing: true });
    expect(parseStopEvent(line({ hook_event_name: "Stop" }))).toEqual({ reply: "", transcriptPath: null, continuing: false });
  });
  test("refuses other events, non-JSON and oversized input", () => {
    expect(() => parseStopEvent(line({ hook_event_name: "PreToolUse" }))).toThrow("Stop event only");
    expect(() => parseStopEvent("not json")).toThrow("not JSON");
    expect(() => parseStopEvent("[]")).toThrow("JSON object");
    expect(() => parseStopEvent(" ".repeat(HOOK_LIMITS.input + 1))).toThrow("1 MiB");
  });
  test("finds the newest text a person typed and skips tool results, injected and side entries", () => {
    const transcript = [
      user("Change only webhook.js."),
      line({ type: "assistant", message: { role: "assistant", content: [{ type: "text", text: "On it." }] } }),
      user([{ type: "tool_result", tool_use_id: "1", content: "ok" }]),
      user("<command-name>/clear</command-name>"),
      user("Stop hook feedback: revise"),
      user("meta", { isMeta: true }),
      user("side", { isSidechain: true }),
      "{ broken",
      "",
    ].join("\n");
    expect(lastHumanWords(transcript)).toBe("Change only webhook.js.");
    expect(lastHumanWords(user([{ type: "text", text: "Leave billing.js." }]))).toBe("Leave billing.js.");
    expect(lastHumanWords("garbage\n[]\n" + user([{ type: "tool_result" }]))).toBeNull();
  });
  test("reads only the tail of a regular .jsonl file and refuses links, other names and relative paths", async () => {
    const root = await mkdtemp(join(tmpdir(), "tronm-hook-"));
    try {
      const file = join(root, "t.jsonl");
      const early = user("EARLY " + "x".repeat(HOOK_LIMITS.transcriptTail));
      await writeFile(file, `${early}\n${user("Newest words.")}\n`);
      const tail = await readTranscriptTail(file);
      expect(tail).not.toBeNull();
      expect(Buffer.byteLength(tail ?? "", "utf8")).toBeLessThanOrEqual(HOOK_LIMITS.transcriptTail);
      expect(lastHumanWords(tail ?? "")).toBe("Newest words.");
      await symlink(file, join(root, "link.jsonl"));
      expect(await readTranscriptTail(join(root, "link.jsonl"))).toBeNull();
      await writeFile(join(root, "t.txt"), user("x"));
      expect(await readTranscriptTail(join(root, "t.txt"))).toBeNull();
      expect(await readTranscriptTail("t.jsonl")).toBeNull();
      expect(await readTranscriptTail(join(root, "missing.jsonl"))).toBeNull();
    } finally { await rm(root, { recursive: true, force: true }); }
  });
  test("the settings entry names one fixed release", () => {
    const config = JSON.parse(hookConfig("9.9.9", "de")) as { hooks: { Stop: { hooks: { type: string; command: string }[] }[] } };
    expect(config.hooks.Stop[0]?.hooks[0]).toEqual({ type: "command", command: "npx -y @promptaudit/tronm@9.9.9 hook --lang de", timeout: 60 } as never);
    expect(hookConfig("9.9.9", "en")).not.toContain("latest");
  });
});

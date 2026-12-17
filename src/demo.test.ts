import { expect, test } from "bun:test";
import { readFile } from "node:fs/promises";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const pkg = join(dirname(fileURLToPath(import.meta.url)), "..");

// The recording and its text come from one run of scripts/render-demo.py. The README must print that same run.
test("README prints the complete output of the run the recording was drawn from", async () => {
  const transcript = (await readFile(join(pkg, "assets", "demo.txt"), "utf8")).trimEnd();
  const readme = await readFile(join(pkg, "README.md"), "utf8");
  const version = (JSON.parse(await readFile(join(pkg, "package.json"), "utf8")) as { version: string }).version;
  expect(readme).toContain(transcript);
  expect(transcript).toContain(`# TRONM ${version}, built from source.`);
  expect(transcript).toContain("Work contract holds: Protected file changed: billing.js");
  expect(transcript).toContain("(exit code 2)");
  expect(readme).toContain('src="assets/demo.gif"');
});

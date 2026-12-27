import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { copyFile, mkdir, mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test from "node:test";
import { fileURLToPath } from "node:url";

test("precache uses the canonical root and detects homepage changes", async (t) => {
  const cwd = await mkdtemp(join(tmpdir(), "cinema-precache-"));
  t.after(() => rm(cwd, { recursive: true, force: true }));
  await mkdir(join(cwd, "scripts"));
  await copyFile("scripts/worker.js", join(cwd, "scripts/worker.js"));
  await mkdir(join(cwd, "dist/ocr"), { recursive: true });
  await writeFile(join(cwd, "dist/ocr/eng.traineddata.gz"), "fixture");
  const script = fileURLToPath(new URL("../scripts/precache.mjs", import.meta.url));
  async function generate(html) {
    await writeFile(join(cwd, "dist/index.html"), html);
    execFileSync(process.execPath, [script], { cwd });
    const source = await readFile(join(cwd, "dist/sw.js"), "utf8");
    const [version, list] = source.split(/\r?\n/);
    assert.deepEqual(JSON.parse(list.slice("const files=".length, -1)), [
      "/",
      "/ocr/eng.traineddata.gz",
    ]);
    return version;
  }
  assert.notEqual(await generate("first"), await generate("second"));
});

import test from "node:test";
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import {
  mkdirSync,
  mkdtempSync,
  readFileSync,
  readdirSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";

const PUBLISH = fileURLToPath(
  new URL("../scripts/publish.mjs", import.meta.url),
);
const LOCAL = {
  unit: 1,
  commits: [
    [86400 * 5 + 7, 1, 3, 40],
    [86400 * 2 + 9, 0, 2, 10],
    [86400 * 2 + 3, 0, 1, 255],
  ],
  plans: [[86400 * 2, 86400 * 3, 1, -1]],
};

function run(...args) {
  return spawnSync(process.execPath, [PUBLISH, ...args], { encoding: "utf8" });
}

function fixture() {
  const dir = mkdtempSync(join(tmpdir(), "publish-test-"));
  const input = join(dir, "local.json");
  writeFileSync(input, JSON.stringify(LOCAL));
  return { dir, input, output: join(dir, "out.json") };
}

test("writes compact cells in time order, deterministically", () => {
  const { input, output } = fixture();
  assert.equal(run(input, output).status, 0);
  const first = readFileSync(output, "utf8");
  assert.equal(first, '{"cells":[[255,1],[10,1],[40,0]]}\n');
  assert.equal(run(input, output).status, 0);
  assert.equal(readFileSync(output, "utf8"), first);
});

test("usage error exits 2", () => {
  assert.equal(run().status, 2);
  assert.equal(run("only-one").status, 2);
});

test("unreadable or malformed input exits 1", () => {
  const { dir, output } = fixture();
  assert.equal(run(join(dir, "missing.json"), output).status, 1);
  const bad = join(dir, "bad.json");
  writeFileSync(bad, "nope");
  assert.equal(run(bad, output).status, 1);
});

test("a failed rename leaves no temp file behind", () => {
  const { dir, input } = fixture();
  const output = join(dir, "out.json");
  mkdirSync(output);
  writeFileSync(join(output, "keep"), "x");
  assert.equal(run(input, output).status, 1);
  assert.deepEqual(
    readdirSync(dir).filter((name) => name.includes(".tmp.")),
    [],
  );
});

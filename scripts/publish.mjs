import { readFileSync, renameSync, rmSync, writeFileSync } from "node:fs";
import { parityCells, parseOptions } from "../site/field.js";

const [input, output, ...extra] = process.argv.slice(2);
if (!input || !output || extra.length > 0) {
  console.error("usage: publish.mjs <history.local.json> <out.json>");
  process.exit(2);
}

const tmp = `${output}.tmp.${process.pid}`;
try {
  const history = JSON.parse(readFileSync(input, "utf8"));
  const cells = parityCells(history, parseOptions({}));
  writeFileSync(tmp, `${JSON.stringify({ cells })}\n`);
  renameSync(tmp, output);
} catch (error) {
  rmSync(tmp, { force: true });
  console.error(`publish.mjs: ${error.message}`);
  process.exit(1);
}

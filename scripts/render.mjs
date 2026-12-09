#!/usr/bin/env node
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { deflateSync } from "node:zlib";
import { parseOptions, render } from "../site/field.js";

const DEFAULT_INPUT = "history.local.json";
const OPTION_FLAGS = [
  "grain",
  "empty",
  "method",
  "palette",
  "colors",
  "modulus",
  "tile",
  "scale",
  "theme",
];
const ALL_GRAINS = ["day", "week", "month"];
const ALL_COLORS = [2, 25, 72, 256, 4096];
const ALL_PALETTES = ["two", "mono", "spectrum", "chart"];
const DARK_PALETTES = ["two", "mono"];
const USAGE = `usage: render.mjs [--grain G] [--empty E] [--method M] [--palette P] [--colors N]
                 [--modulus P] [--tile T] [--scale S] [--theme T] [--input FILE]
                 (--out FILE.png | --all DIR)`;

const CRC_TABLE = Array.from({ length: 256 }, (_, n) => {
  let c = n;
  for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
  return c >>> 0;
});

function crc32(bytes) {
  let c = 0xffffffff;
  for (const b of bytes) c = CRC_TABLE[(c ^ b) & 0xff] ^ (c >>> 8);
  return (c ^ 0xffffffff) >>> 0;
}

function chunk(type, data) {
  const body = Buffer.concat([Buffer.from(type, "ascii"), data]);
  const out = Buffer.alloc(body.length + 8);
  out.writeUInt32BE(data.length, 0);
  body.copy(out, 4);
  out.writeUInt32BE(crc32(body), body.length + 4);
  return out;
}

function encodePng({ width, height, rgba }) {
  const stride = width * 3;
  const raw = Buffer.alloc((stride + 1) * height);
  for (let y = 0; y < height; y++) {
    const row = y * (stride + 1);
    for (let x = 0; x < width; x++) {
      const src = (y * width + x) * 4;
      raw[row + 1 + x * 3] = rgba[src];
      raw[row + 2 + x * 3] = rgba[src + 1];
      raw[row + 3 + x * 3] = rgba[src + 2];
    }
  }
  const header = Buffer.alloc(13);
  header.writeUInt32BE(width, 0);
  header.writeUInt32BE(height, 4);
  header.set([8, 2, 0, 0, 0], 8);
  return Buffer.concat([
    Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
    chunk("IHDR", header),
    chunk("IDAT", deflateSync(raw, { level: 9 })),
    chunk("IEND", Buffer.alloc(0)),
  ]);
}

function parseArgs(argv) {
  const args = { options: {} };
  for (let i = 0; i < argv.length; i += 2) {
    const flag = argv[i];
    const value = argv[i + 1];
    if (!flag.startsWith("--") || value === undefined)
      throw new Error(`bad argument "${flag}"\n${USAGE}`);
    const name = flag.slice(2);
    if (OPTION_FLAGS.includes(name)) args.options[name] = value;
    else if (["input", "out", "all"].includes(name)) args[name] = value;
    else throw new Error(`unknown flag "${flag}"\n${USAGE}`);
  }
  if (!args.out && !args.all)
    throw new Error(`one of --out or --all is required\n${USAGE}`);
  if (args.out && args.all)
    throw new Error(`--out and --all are exclusive\n${USAGE}`);
  return args;
}

function combinations() {
  const sets = [];
  const paletteSets = (method, grains) => {
    for (const grain of grains) {
      for (const palette of ALL_PALETTES) {
        const colorsList = palette === "two" ? [2] : ALL_COLORS;
        const themes =
          DARK_PALETTES.includes(palette) && method === "conic"
            ? ["light", "dark"]
            : ["light"];
        for (const colors of colorsList) {
          for (const theme of themes) {
            const set = { method, palette, colors: String(colors), theme };
            if (method === "conic")
              Object.assign(set, { grain, empty: "keep" });
            sets.push(set);
          }
        }
      }
    }
  };
  paletteSets("conic", ALL_GRAINS);
  paletteSets("lattice", [null]);
  paletteSets("parity", [null]);
  return sets;
}

function nameOf(o) {
  const parts = [o.method];
  if (o.method === "conic") parts.push(o.grain, o.empty);
  parts.push(o.palette, `c${o.colors}`, o.theme);
  return parts.join("-");
}

function captionOf(o) {
  const keys = o.method === "conic" ? ["method", "grain", "empty"] : ["method"];
  return [...keys, "palette", "colors", "theme"]
    .map((k) => `${k}=${o[k]}`)
    .join(" ");
}

const escapeHtml = (s) =>
  s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/"/g, "&quot;");

function contactSheet(entries) {
  const figures = entries
    .map(
      ({ file, caption }) => `      <figure>
        <img src="${escapeHtml(file)}" alt="${escapeHtml(caption)}" loading="lazy">
        <figcaption>${escapeHtml(caption)}</figcaption>
      </figure>`,
    )
    .join("\n");
  return `<!doctype html>
<html lang="en">
  <head>
    <meta charset="utf-8">
    <meta name="viewport" content="width=device-width, initial-scale=1">
    <meta http-equiv="Content-Security-Policy" content="default-src 'none'; img-src 'self'; style-src 'unsafe-inline'">
    <title>Renderings</title>
    <style>
      :root {
        color-scheme: light dark;
        --gap: 1rem;
        --fg: CanvasText;
        --bg: Canvas;
        --cell: 16rem;
      }
      body {
        margin: var(--gap);
        font: 0.875rem/1.4 system-ui, sans-serif;
        color: var(--fg);
        background: var(--bg);
      }
      main {
        display: grid;
        grid-template-columns: repeat(auto-fill, minmax(min(var(--cell), 100%), 1fr));
        gap: var(--gap);
      }
      figure {
        margin: 0;
        min-width: 0;
      }
      img {
        display: block;
        width: 100%;
        height: auto;
        image-rendering: pixelated;
      }
      figcaption {
        margin-top: 0.25rem;
        overflow-wrap: anywhere;
      }
    </style>
  </head>
  <body>
    <h1>Renderings (${entries.length})</h1>
    <main>
${figures}
    </main>
  </body>
</html>
`;
}

function writeAll(history, dir, base) {
  mkdirSync(dir, { recursive: true });
  const entries = [];
  let bytes = 0;
  for (const set of combinations()) {
    const options = parseOptions({ ...base, ...set });
    const file = `${nameOf(options)}.png`;
    const png = encodePng(render(history, options));
    writeFileSync(join(dir, file), png);
    bytes += png.length;
    entries.push({ file, caption: captionOf(options) });
  }
  writeFileSync(join(dir, "index.html"), contactSheet(entries));
  console.log(
    `wrote ${entries.length} PNGs (${bytes} bytes) and index.html to ${dir}`,
  );
}

function main(argv) {
  let args;
  try {
    args = parseArgs(argv);
    const base = parseOptions(args.options);
    const history = JSON.parse(
      readFileSync(args.input ?? DEFAULT_INPUT, "utf8"),
    );
    if (args.all) {
      writeAll(history, args.all, args.options);
    } else {
      writeFileSync(args.out, encodePng(render(history, base)));
    }
  } catch (err) {
    console.error(err.message);
    process.exit(err.code === "ENOENT" ? 1 : 2);
  }
}

main(process.argv.slice(2));

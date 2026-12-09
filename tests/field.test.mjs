import test from "node:test";
import assert from "node:assert/strict";
import {
  aggregate,
  buildPalette,
  colorIndex,
  groundColor,
  isPerfectSquare,
  LATTICE_MIN_LIT,
  cellColorIndex,
  cellEdges,
  gridFor,
  WORDMARK,
  wordmarkCells,
  latticeCoefficients,
  parityCells,
  parseOptions,
  render,
  smallestPrimeAtLeast,
  tally,
  weekStart,
} from "../site/field.js";

const DAYS = {
  unit: 86400,
  commits: [
    [100, 0, 2, 10],
    [100, 0, 3, 200],
    [101, 1, 1, 33],
    [105, 0, 4, 90],
    [109, 1, 5, 250],
    [111, 0, 0, 7],
  ],
  plans: [
    [100, 103, 1, -1],
    [105, 106, 2, 0],
  ],
};

const SECONDS = {
  unit: 1,
  commits: [
    [86400 * 100 + 3600 * 2, 0, 2, 10],
    [86400 * 100 + 3600 * 2 + 5, 0, 3, 200],
    [86400 * 100 + 3600 * 5, 1, 1, 33],
  ],
  plans: [],
};

const rgbaAt = (img, x, y) => {
  const i = (y * img.width + x) * 4;
  return [...img.rgba.slice(i, i + 4)];
};

test("defaults", () => {
  const o = parseOptions({});
  assert.equal(o.grain, "day");
  assert.equal(o.empty, "keep");
  assert.equal(o.method, "conic");
  assert.equal(o.palette, "spectrum");
  assert.equal(o.colors, 25);
  assert.equal(o.tile, 8);
  assert.equal(o.modulus, 11);
  assert.equal(o.scale, 1);
  assert.equal(o.theme, "light");
});

test("invalid values throw naming the allowed set", () => {
  assert.throws(
    () => parseOptions({ grain: "minute" }),
    /hour, day, week, month, quarter, year/,
  );
  assert.throws(() => parseOptions({ empty: "x" }), /keep, skip/);
  assert.throws(() => parseOptions({ method: "x" }), /conic, lattice, parity/);
  assert.throws(
    () => parseOptions({ palette: "x" }),
    /two, mono, spectrum, chart/,
  );
  assert.throws(() => parseOptions({ theme: "x" }), /light, dark/);
  assert.throws(() => parseOptions({ colors: "1" }), /2\.\.4096/);
  assert.throws(() => parseOptions({ colors: "4097" }), /2\.\.4096/);
  assert.throws(() => parseOptions({ colors: "abc" }), /2\.\.4096/);
  assert.throws(() => parseOptions({ modulus: "9" }), /prime/);
  assert.throws(() => parseOptions({ tile: "0" }), /tile/);
  assert.throws(() => parseOptions({ scale: "1.5" }), /scale/);
  assert.throws(() => parseOptions({ bogus: "1" }), /bogus/);
});

test("two palette forces two colors; strings parse", () => {
  assert.equal(parseOptions({ palette: "two", colors: "72" }).colors, 2);
  const o = parseOptions({ colors: "72", tile: "10", scale: "2" });
  assert.equal(o.colors, 72);
  assert.equal(o.modulus, 11);
  assert.equal(o.scale, 2);
});

test("smallest prime >= n", () => {
  assert.equal(smallestPrimeAtLeast(8), 11);
  assert.equal(smallestPrimeAtLeast(11), 11);
  assert.equal(smallestPrimeAtLeast(2), 2);
  assert.equal(smallestPrimeAtLeast(1), 2);
  assert.equal(smallestPrimeAtLeast(90), 97);
});

test("residue to color index stays in bounds", () => {
  for (const [p, n] of [
    [11, 2],
    [11, 4096],
    [97, 25],
    [2, 72],
  ]) {
    for (let r = 0; r < p; r++) {
      const i = colorIndex(r, n, p);
      assert.ok(i >= 0 && i < n, `${r} ${n} ${p} -> ${i}`);
    }
    assert.equal(colorIndex(0, n, p), 0);
  }
  assert.equal(colorIndex(10, 2, 11), 1);
});

test("perfect-square predicate, small and large", () => {
  assert.ok(isPerfectSquare(0));
  assert.ok(isPerfectSquare(49));
  assert.ok(!isPerfectSquare(50));
  assert.ok(isPerfectSquare(2 ** 52));
  assert.ok(!isPerfectSquare(2 ** 52 + 1));
  const big = 123456789012345678901234567890n;
  assert.ok(isPerfectSquare(big * big));
  assert.ok(!isPerfectSquare(big * big + 1n));
  assert.ok(isPerfectSquare(9007199254740993n ** 2n));
});

test("week starts Monday", () => {
  // day 4 is 1970-01-05, a Monday
  assert.equal(weekStart(4), 4);
  assert.equal(weekStart(10), 4);
  assert.equal(weekStart(11), 11);
  assert.equal(weekStart(0), -3);
});

test("grain finer than the data unit throws", () => {
  assert.throws(() => render(DAYS, parseOptions({ grain: "hour" })), /grain/);
  assert.doesNotThrow(() => render(SECONDS, parseOptions({ grain: "hour" })));
});

test("aggregation by day, keep and skip", () => {
  const keep = aggregate(DAYS, parseOptions({}));
  assert.equal(keep.length, 12);
  assert.deepEqual(keep[0], { commits: 2, lines: 5, plans: 1 });
  assert.deepEqual(keep[1], { commits: 1, lines: 1, plans: 1 });
  assert.deepEqual(keep[2], { commits: 0, lines: 0, plans: 1 });
  const skip = aggregate(DAYS, parseOptions({ empty: "skip" }));
  assert.equal(skip.length, 5);
  assert.ok(skip.every((b) => b.commits > 0));
});

test("aggregation by hour on seconds data", () => {
  const b = aggregate(SECONDS, parseOptions({ grain: "hour", empty: "skip" }));
  assert.deepEqual(
    b.map((x) => x.commits),
    [2, 1],
  );
});

test("palette sizes equal colors; spectrum is distinct", () => {
  for (const palette of ["two", "mono", "spectrum", "chart"]) {
    for (const n of [2, 25, 72]) {
      const pal = buildPalette(palette, n);
      assert.equal(pal.length, palette === "two" ? 2 : n);
    }
  }
  for (const palette of ["spectrum", "chart"]) {
    const pal = buildPalette(palette, 72).map((c) => c.join(","));
    assert.equal(new Set(pal).size, 72);
  }
  assert.equal(
    new Set(buildPalette("mono", 25).map((c) => c.join(","))).size,
    25,
  );
  assert.notDeepEqual(buildPalette("chart", 25), buildPalette("spectrum", 25));
  assert.deepEqual(buildPalette("chart", 25), buildPalette("chart", 25));
});

test("no palette entry equals the ground", () => {
  for (const theme of ["light", "dark"]) {
    const g = groundColor(theme).join(",");
    for (const palette of ["two", "mono", "spectrum", "chart"]) {
      for (const n of [2, 25, 256]) {
        for (const c of buildPalette(palette, n))
          assert.notEqual(c.join(","), g);
      }
    }
  }
});

test("image dimensions per method", () => {
  const conic = render(DAYS, parseOptions({ tile: "8" }));
  assert.equal(conic.width, 4 * 8); // 12 buckets -> 4 columns x 3 rows
  assert.equal(conic.height, 3 * 8);
  assert.equal(conic.rgba.length, conic.width * conic.height * 4);
  const scaled = render(DAYS, parseOptions({ scale: "2" }));
  assert.equal(scaled.width, conic.width * 2);
  const lattice = render(DAYS, parseOptions({ method: "lattice" }));
  assert.equal(lattice.width, 512);
  assert.equal(lattice.height, 512);
  const parity = render(DAYS, parseOptions({ method: "parity", tile: "4" }));
  assert.equal(parity.width, 3 * 4); // 6 commits -> 3x3 field
  assert.equal(parity.height, 3 * 4);
});

test("rendering is deterministic", () => {
  for (const method of ["conic", "lattice", "parity"]) {
    const o = parseOptions({ method, palette: "chart", colors: "72" });
    const a = render(DAYS, o);
    const b = render(DAYS, o);
    assert.deepEqual(a.rgba, b.rgba);
  }
});

test("empty bucket is ground color; busy bucket is not all ground", () => {
  const o = parseOptions({ palette: "spectrum", theme: "dark" });
  const img = render(DAYS, o);
  const ground = [...groundColor("dark"), 255];
  // bucket 2 (day 102) is empty: column 2, row 0
  for (let y = 0; y < 8; y++) {
    for (let x = 16; x < 24; x++) assert.deepEqual(rgbaAt(img, x, y), ground);
  }
  let colored = 0;
  for (let y = 0; y < 8; y++) {
    for (let x = 0; x < 8; x++) {
      if (rgbaAt(img, x, y).join() !== ground.join()) colored++;
    }
  }
  assert.ok(colored > 0);
});

test("lattice coefficients leave a visible image for any totals", () => {
  for (const [commits, plans] of [
    [3916, 1154],
    [3, 5],
    [5, 3],
    [0, 0],
    [1, 1],
    [64, 5],
    [7919, 7],
  ]) {
    const { a, b, lit } = latticeCoefficients(commits, plans);
    assert.ok(
      lit >= LATTICE_MIN_LIT,
      `totals ${commits},${plans} gave ${a},${b} with ${lit} lit`,
    );
  }
});

test("lattice render of the real-size totals is not blank", () => {
  const history = {
    unit: 86400,
    commits: Array.from({ length: 3916 }, (_, i) => [i, 0, 1, 1]),
    plans: Array.from({ length: 1154 }, () => [0, 1, 2, -1]),
  };
  const img = render(history, parseOptions({ method: "lattice" }));
  const ground = img.rgba.slice(0, 4).join();
  let lit = 0;
  for (let i = 0; i < img.rgba.length; i += 4)
    if (img.rgba.slice(i, i + 4).join() !== ground) lit++;
  assert.ok(lit >= LATTICE_MIN_LIT);
});

function oldParity(history, options) {
  const o = parseOptions({ ...options, method: "parity" });
  const palette = buildPalette(o.palette, o.colors);
  const ground = groundColor(o.theme);
  const { first, buckets, bucketOf } = tally(history, o.grain);
  const commits = history.commits.slice().sort((p, q) => p[0] - q[0]);
  const side = Math.max(1, Math.ceil(Math.sqrt(commits.length)));
  const width = side * o.tile;
  const rgba = new Uint8Array(width * width * 4);
  for (let i = 0; i < width * width; i++)
    rgba.set([...ground, 255].slice(0, 4), i * 4);
  const offset = Math.floor(o.colors / 2);
  commits.forEach((c, i) => {
    const open = buckets[bucketOf(c[0]) - first].plans > 0;
    const index = (c[3] + (open ? offset : 0)) % o.colors;
    const ox = (i % side) * o.tile;
    const oy = Math.floor(i / side) * o.tile;
    for (let y = 0; y < o.tile; y++) {
      for (let x = 0; x < o.tile; x++)
        rgba.set(palette[index], ((oy + y) * width + ox + x) * 4);
    }
  });
  return { width, height: width, rgba };
}

test("parityCells: time order, stable on ties, open flag from plans in the bucket", () => {
  const history = {
    unit: 86400,
    commits: [
      [105, 0, 4, 90],
      [100, 0, 2, 10],
      [100, 0, 3, 200],
      [101, 1, 1, 33],
    ],
    plans: [[100, 100, 1, -1]],
  };
  assert.deepEqual(parityCells(history, parseOptions({})), [
    [10, 1],
    [200, 1],
    [33, 0],
    [90, 0],
  ]);
});

test("cellColorIndex offsets open cells by half the colors", () => {
  assert.equal(cellColorIndex([10, 0], 25), 10);
  assert.equal(cellColorIndex([10, 1], 25), 22);
  assert.equal(cellColorIndex([20, 1], 25), 7);
});

test("renderParity matches the previous inline logic", () => {
  for (const palette of ["chart", "mono", "two"]) {
    const options = { palette, colors: "25", tile: "3" };
    const got = render(DAYS, parseOptions({ ...options, method: "parity" }));
    const want = oldParity(DAYS, options);
    assert.equal(got.width, want.width);
    assert.deepEqual(Buffer.from(got.rgba), Buffer.from(want.rgba));
  }
});

test("renderParity from published cells equals the full history", () => {
  const options = parseOptions({ method: "parity", tile: "3" });
  const published = { cells: parityCells(DAYS, options) };
  assert.deepEqual(
    Buffer.from(render(published, options).rgba),
    Buffer.from(render(DAYS, options).rgba),
  );
});

const VIEWPORTS = [
  [320, 568],
  [393, 852],
  [768, 1024],
  [1280, 720],
  [1920, 1080],
  [2560, 1080],
];

test("gridFor: empty and single cell", () => {
  assert.deepEqual(gridFor(0, 100, 100), { cols: 0, rows: 0, extra: 0 });
  const one = gridFor(1, 393, 852);
  assert.equal(one.cols * one.rows - 1, one.extra);
  assert.ok(one.cols * one.rows >= 1);
});

test("gridFor: covers n, few extras, near-square cells on realistic viewports", () => {
  for (const [w, h] of VIEWPORTS) {
    const n = 3918;
    const { cols, rows, extra } = gridFor(n, w, h);
    assert.equal(cols * rows - n, extra);
    assert.ok(extra >= 0 && extra < cols, `${w}x${h} extra ${extra}`);
    const aspect = w / cols / (h / rows);
    assert.ok(aspect > 0.85 && aspect < 1.15, `${w}x${h} aspect ${aspect}`);
    console.log(
      `gridFor ${w}x${h}: ${cols}x${rows} extra ${extra} aspect ${aspect.toFixed(3)}`,
    );
  }
});

test("cellEdges tile the size exactly", () => {
  for (const [count, size] of [
    [1, 1],
    [40, 320],
    [97, 393],
    [60, 852],
    [83, 1920],
    [50, 1080],
    [7, 7],
  ]) {
    const e = cellEdges(count, size);
    assert.equal(e.length, count + 1);
    assert.equal(e[0], 0);
    assert.equal(e[count], size);
    for (let k = 1; k <= count; k++)
      assert.ok(e[k] > e[k - 1], `${count}/${size} at ${k}`);
  }
});

const GLYPH_PIXELS = (rows) => rows.join("").split("X").length - 1;

test("wordmark: lit count, centering, narrow grid, determinism", () => {
  const word = ["k", "j", "i", "w", "a"];
  const expected = word.reduce(
    (sum, ch) => sum + GLYPH_PIXELS(WORDMARK[ch]),
    0,
  );
  for (const ch of word) {
    assert.equal(WORDMARK[ch].length, 7);
    for (const row of WORDMARK[ch]) assert.match(row, /^[X.]{5}$/);
  }
  for (const [cols, rows] of [
    [31, 9],
    [40, 60],
    [97, 60],
    [83, 50],
  ]) {
    const cells = wordmarkCells(cols, rows);
    assert.equal(cells.size, expected);
    const xs = [...cells].map((i) => i % cols);
    const ys = [...cells].map((i) => Math.floor(i / cols));
    const left = Math.min(...xs);
    const right = cols - 1 - Math.max(...xs);
    const top = Math.min(...ys);
    const bottom = rows - 1 - Math.max(...ys);
    assert.ok(
      Math.abs(left - right) <= 1,
      `${cols}x${rows} h margins ${left} ${right}`,
    );
    assert.ok(
      Math.abs(top - bottom) <= 1,
      `${cols}x${rows} v margins ${top} ${bottom}`,
    );
    assert.deepEqual([...wordmarkCells(cols, rows)], [...cells]);
  }
  assert.equal(wordmarkCells(30, 60).size, 0);
  assert.equal(wordmarkCells(60, 8).size, 0);
  assert.equal(wordmarkCells(0, 0).size, 0);
});

test("gridFor: a canvas with no area has no grid", () => {
  for (const [w, h] of [
    [0, 100],
    [100, 0],
    [0, 0],
  ]) {
    assert.deepEqual(gridFor(10, w, h), { cols: 0, rows: 0, extra: 0 });
  }
});

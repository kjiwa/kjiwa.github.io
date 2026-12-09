export const GRAINS = ["hour", "day", "week", "month", "quarter", "year"];
export const EMPTIES = ["keep", "skip"];
export const METHODS = ["conic", "lattice", "parity"];
export const PALETTES = ["two", "mono", "spectrum", "chart"];
export const THEMES = ["light", "dark"];

const MIN_COLORS = 2;
const MAX_COLORS = 4096;
const LATTICE_SIDE = 512;
const LATTICE_MAX_A = 4096;
export const LATTICE_MIN_LIT = 200;
const GRAIN_SECONDS = {
  hour: 3600,
  day: 86400,
  week: 604800,
  month: 2419200,
  quarter: 7257600,
  year: 31536000,
};
const GROUNDS = { light: [246, 246, 243], dark: [14, 14, 16] };
const SPECTRUM = { lightness: 0.72, chroma: 0.12 };
const TWO = { lightness: 0.62, chroma: 0.19, hues: [27, 262] };
const MONO_RANGE = [0.25, 0.85];
const CHART_SEED = 4900;
const EPOCH_MONDAY = 4;

function oneOf(name, value, allowed) {
  if (!allowed.includes(value)) {
    throw new Error(
      `${name} must be one of ${allowed.join(", ")} (got "${value}")`,
    );
  }
  return value;
}

function integerIn(name, value, min, max) {
  const text = String(value);
  const n = Number(text);
  if (!/^\d+$/.test(text) || n < min || n > max) {
    throw new Error(
      `${name} must be an integer in ${min}..${max} (got "${value}")`,
    );
  }
  return n;
}

export function isPrime(n) {
  if (!Number.isInteger(n) || n < 2) return false;
  for (let d = 2; d * d <= n; d++) if (n % d === 0) return false;
  return true;
}

export function smallestPrimeAtLeast(n) {
  let p = Math.max(2, n);
  while (!isPrime(p)) p++;
  return p;
}

export function parseOptions(raw = {}) {
  const known = [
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
  for (const key of Object.keys(raw)) {
    if (!known.includes(key))
      throw new Error(`unknown option "${key}"; allowed: ${known.join(", ")}`);
  }
  const get = (key, fallback) =>
    raw[key] === undefined || raw[key] === "" ? fallback : raw[key];
  const palette = oneOf("palette", get("palette", "spectrum"), PALETTES);
  const tile = integerIn("tile", get("tile", 8), 1, 256);
  const modulusRaw = get("modulus", undefined);
  let modulus = smallestPrimeAtLeast(tile);
  if (modulusRaw !== undefined) {
    modulus = integerIn("modulus", modulusRaw, 2, 1000003);
    if (!isPrime(modulus))
      throw new Error(`modulus must be prime (got "${modulusRaw}")`);
  }
  return {
    grain: oneOf("grain", get("grain", "day"), GRAINS),
    empty: oneOf("empty", get("empty", "keep"), EMPTIES),
    method: oneOf("method", get("method", "conic"), METHODS),
    palette,
    colors:
      palette === "two"
        ? 2
        : integerIn("colors", get("colors", 25), MIN_COLORS, MAX_COLORS),
    modulus,
    tile,
    scale: integerIn("scale", get("scale", 1), 1, 64),
    theme: oneOf("theme", get("theme", "light"), THEMES),
  };
}

export function colorIndex(residue, colors, modulus) {
  return Math.floor((residue * colors) / modulus);
}

export function isPerfectSquare(n) {
  if (typeof n === "number" && n <= Number.MAX_SAFE_INTEGER) {
    const s = Math.round(Math.sqrt(n));
    return s * s === n;
  }
  const big = BigInt(n);
  if (big < 0n) return false;
  if (big < 2n) return true;
  let x = BigInt(Math.floor(Math.sqrt(Number(big))));
  for (;;) {
    const y = (x + big / x) >> 1n;
    if (y === x || y === x + 1n) {
      x = y === x + 1n && y * y > big ? x : y;
      break;
    }
    x = y;
  }
  return (
    x * x === big || (x + 1n) * (x + 1n) === big || (x - 1n) * (x - 1n) === big
  );
}

export function weekStart(day) {
  return EPOCH_MONDAY + 7 * Math.floor((day - EPOCH_MONDAY) / 7);
}

function civilFromDays(days) {
  const z = days + 719468;
  const era = Math.floor(z / 146097);
  const doe = z - era * 146097;
  const yoe = Math.floor(
    (doe -
      Math.floor(doe / 1460) +
      Math.floor(doe / 36524) -
      Math.floor(doe / 146096)) /
      365,
  );
  const doy = doe - (365 * yoe + Math.floor(yoe / 4) - Math.floor(yoe / 100));
  const mp = Math.floor((5 * doy + 2) / 153);
  const month = mp < 10 ? mp + 3 : mp - 9;
  const year = yoe + era * 400 + (month <= 2 ? 1 : 0);
  return { year, month };
}

function bucketFunction(grain, unit) {
  const seconds = (t) => t * unit;
  const day = (t) => Math.floor(seconds(t) / 86400);
  const month = (t) => {
    const { year, month: m } = civilFromDays(day(t));
    return (year - 1970) * 12 + (m - 1);
  };
  const byGrain = {
    hour: (t) => Math.floor(seconds(t) / 3600),
    day,
    week: (t) => Math.floor((day(t) - EPOCH_MONDAY) / 7),
    month,
    quarter: (t) => Math.floor(month(t) / 3),
    year: (t) => civilFromDays(day(t)).year - 1970,
  };
  return byGrain[grain];
}

function checkGrain(grain, unit) {
  if (GRAIN_SECONDS[grain] < unit) {
    throw new Error(
      `grain "${grain}" is finer than the data unit (${unit} s); use ${GRAINS.filter((g) => GRAIN_SECONDS[g] >= unit).join(", ")}`,
    );
  }
}

export function tally(history, grain) {
  checkGrain(grain, history.unit);
  const bucketOf = bucketFunction(grain, history.unit);
  if (history.commits.length === 0) return { first: 0, buckets: [], bucketOf };
  const indices = history.commits.map((c) => bucketOf(c[0]));
  const first = Math.min(...indices);
  const last = Math.max(...indices);
  const buckets = Array.from({ length: last - first + 1 }, () => ({
    commits: 0,
    lines: 0,
    plans: 0,
  }));
  history.commits.forEach((c, i) => {
    const b = buckets[indices[i] - first];
    b.commits += 1;
    b.lines += c[2];
  });
  const delta = new Array(buckets.length + 1).fill(0);
  for (const [created, modified] of history.plans) {
    const from = Math.max(bucketOf(created), first);
    const to = Math.min(bucketOf(modified), last);
    if (from > to) continue;
    delta[from - first] += 1;
    delta[to - first + 1] -= 1;
  }
  let open = 0;
  buckets.forEach((b, i) => {
    open += delta[i];
    b.plans = open;
    b.lines = Math.round(b.lines);
  });
  return { first, buckets, bucketOf };
}

export function aggregate(history, options) {
  const { buckets } = tally(history, options.grain);
  return options.empty === "skip"
    ? buckets.filter((b) => b.commits > 0)
    : buckets;
}

export function groundColor(theme) {
  return GROUNDS[theme].slice();
}

function oklchToSrgb(lightness, chroma, hue) {
  const toRgb = (c) => {
    const a = c * Math.cos((hue * Math.PI) / 180);
    const b = c * Math.sin((hue * Math.PI) / 180);
    const l = (lightness + 0.3963377774 * a + 0.2158037573 * b) ** 3;
    const m = (lightness - 0.1055613458 * a - 0.0638541728 * b) ** 3;
    const s = (lightness - 0.0894841775 * a - 1.291485548 * b) ** 3;
    return [
      4.0767416621 * l - 3.3077115913 * m + 0.2309699292 * s,
      -1.2684380046 * l + 2.6097574011 * m - 0.3413193965 * s,
      -0.0041960863 * l - 0.7034186147 * m + 1.707614701 * s,
    ];
  };
  const inGamut = (rgb) => rgb.every((v) => v >= -1e-6 && v <= 1 + 1e-6);
  let lo = 0;
  let hi = chroma;
  if (inGamut(toRgb(hi))) lo = hi;
  else
    for (let i = 0; i < 24; i++) {
      const mid = (lo + hi) / 2;
      if (inGamut(toRgb(mid))) lo = mid;
      else hi = mid;
    }
  return toRgb(lo).map((v) => {
    const c = Math.min(1, Math.max(0, v));
    const e = c <= 0.0031308 ? 12.92 * c : 1.055 * c ** (1 / 2.4) - 0.055;
    return Math.round(e * 255);
  });
}

function seededShuffle(items, seed) {
  let state = seed >>> 0;
  const next = () => {
    state = (state + 0x6d2b79f5) >>> 0;
    let t = state;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
  const out = items.slice();
  for (let i = out.length - 1; i > 0; i--) {
    const j = Math.floor(next() * (i + 1));
    [out[i], out[j]] = [out[j], out[i]];
  }
  return out;
}

const spectrum = (n) =>
  Array.from({ length: n }, (_, i) =>
    oklchToSrgb(SPECTRUM.lightness, SPECTRUM.chroma, (360 * i) / n + 15),
  );

const BUILDERS = {
  two: () => TWO.hues.map((h) => oklchToSrgb(TWO.lightness, TWO.chroma, h)),
  mono: (n) =>
    Array.from({ length: n }, (_, i) => {
      const l = MONO_RANGE[0] + ((MONO_RANGE[1] - MONO_RANGE[0]) * i) / (n - 1);
      return oklchToSrgb(l, 0, 0);
    }),
  spectrum,
  chart: (n) => seededShuffle(spectrum(n), CHART_SEED),
};

export function buildPalette(name, colors) {
  return BUILDERS[name](colors);
}

function newImage(width, height, ground) {
  const rgba = new Uint8Array(width * height * 4);
  for (let i = 0; i < rgba.length; i += 4) {
    rgba[i] = ground[0];
    rgba[i + 1] = ground[1];
    rgba[i + 2] = ground[2];
    rgba[i + 3] = 255;
  }
  return { width, height, rgba };
}

function put(img, x, y, color) {
  const i = (y * img.width + x) * 4;
  img.rgba[i] = color[0];
  img.rgba[i + 1] = color[1];
  img.rgba[i + 2] = color[2];
}

function renderConic(history, o, palette, ground) {
  const buckets = aggregate(history, o);
  const cols = Math.max(1, Math.ceil(Math.sqrt(buckets.length)));
  const rows = Math.max(1, Math.ceil(buckets.length / cols));
  const img = newImage(cols * o.tile, rows * o.tile, ground);
  const p = o.modulus;
  buckets.forEach((b, i) => {
    if (b.commits === 0) return;
    const ox = (i % cols) * o.tile;
    const oy = Math.floor(i / cols) * o.tile;
    for (let y = 0; y < o.tile; y++) {
      for (let x = 0; x < o.tile; x++) {
        const r = (b.commits * x * x + b.lines * x * y + b.plans * y * y) % p;
        put(img, ox + x, oy + y, palette[colorIndex(r, o.colors, p)]);
      }
    }
  });
  return img;
}

function isLit(a, b, x, y) {
  const n = a * x * x + b * y * y;
  return n <= Number.MAX_SAFE_INTEGER
    ? isPerfectSquare(n)
    : isPerfectSquare(BigInt(a) * BigInt(x * x) + BigInt(b) * BigInt(y * y));
}

function litCount(a, b) {
  let n = 0;
  for (let y = 1; y <= LATTICE_SIDE; y++) {
    for (let x = 1; x <= LATTICE_SIDE; x++) if (isLit(a, b, x, y)) n++;
  }
  return n;
}

// A x^2 + B y^2 = z^2 has small solutions only for some (A, B), so large totals
// can leave the picture blank. Start from the totals reduced mod 64 and raise A
// to the first value whose lattice is visible: still a pure function of the data.
export function latticeCoefficients(commits, plans) {
  const b = (plans % 64) + 1;
  for (let a = (commits % 64) + 1; a <= LATTICE_MAX_A; a++) {
    const lit = litCount(a, b);
    if (lit >= LATTICE_MIN_LIT) return { a, b, lit };
  }
  throw new Error(
    `no visible lattice for ${commits} commits and ${plans} plans`,
  );
}

function renderLattice(history, o, palette, ground) {
  const img = newImage(LATTICE_SIDE, LATTICE_SIDE, ground);
  const { a, b } = latticeCoefficients(
    history.commits.length,
    history.plans.length,
  );
  for (let y = 1; y <= LATTICE_SIDE; y++) {
    for (let x = 1; x <= LATTICE_SIDE; x++) {
      if (isLit(a, b, x, y))
        put(img, x - 1, y - 1, palette[(x + y) % o.colors]);
    }
  }
  return img;
}

export function parityCells(history, options) {
  const { first, buckets, bucketOf } = tally(history, options.grain);
  return history.commits
    .map((c, i) => [c, i])
    .sort((p, q) => p[0][0] - q[0][0] || p[1] - q[1])
    .map(([c]) => [c[3], buckets[bucketOf(c[0]) - first].plans > 0 ? 1 : 0]);
}

export function cellColorIndex([byte, open], colors) {
  return (byte + (open ? Math.floor(colors / 2) : 0)) % colors;
}

function renderParity(history, o, palette, ground) {
  const cells = history.cells ?? parityCells(history, o);
  const side = Math.max(1, Math.ceil(Math.sqrt(cells.length)));
  const img = newImage(side * o.tile, side * o.tile, ground);
  cells.forEach((cell, i) => {
    const color = palette[cellColorIndex(cell, o.colors)];
    const ox = (i % side) * o.tile;
    const oy = Math.floor(i / side) * o.tile;
    for (let y = 0; y < o.tile; y++) {
      for (let x = 0; x < o.tile; x++) put(img, ox + x, oy + y, color);
    }
  });
  return img;
}

function upscale(img, scale) {
  if (scale === 1) return img;
  const width = img.width * scale;
  const height = img.height * scale;
  const rgba = new Uint8Array(width * height * 4);
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      const src =
        (Math.floor(y / scale) * img.width + Math.floor(x / scale)) * 4;
      rgba.set(img.rgba.subarray(src, src + 4), (y * width + x) * 4);
    }
  }
  return { width, height, rgba };
}

const RENDERERS = {
  conic: renderConic,
  lattice: renderLattice,
  parity: renderParity,
};

export function render(history, options) {
  checkGrain(options.grain, history.unit);
  const palette = buildPalette(options.palette, options.colors);
  const ground = groundColor(options.theme);
  return upscale(
    RENDERERS[options.method](history, options, palette, ground),
    options.scale,
  );
}

const GRID_SLACK = 0.1;

export function gridFor(n, width, height) {
  if (n === 0 || width === 0 || height === 0)
    return { cols: 0, rows: 0, extra: 0 };
  const ideal = Math.sqrt((n * width) / height);
  let best = null;
  for (
    let cols = Math.max(1, Math.floor(ideal * (1 - GRID_SLACK)));
    cols <= Math.ceil(ideal * (1 + GRID_SLACK));
    cols++
  ) {
    const rows = Math.ceil(n / cols);
    const extra = cols * rows - n;
    const off = Math.abs(cols - ideal);
    if (!best || extra < best.extra || (extra === best.extra && off < best.off))
      best = { cols, rows, extra, off };
  }
  return { cols: best.cols, rows: best.rows, extra: best.extra };
}

export function cellEdges(count, size) {
  return Array.from({ length: count + 1 }, (_, k) =>
    Math.round((k * size) / count),
  );
}

export const WORDMARK = {
  k: ["X....", "X....", "X..X.", "X.X..", "XX...", "X.X..", "X..X."],
  j: ["..X..", ".....", ".XX..", "..X..", "..X..", "..X..", "XX..."],
  i: ["..X..", ".....", ".XX..", "..X..", "..X..", "..X..", ".XXX."],
  w: [".....", ".....", "X...X", "X...X", "X.X.X", "XX.XX", "X...X"],
  a: [".....", ".....", ".XXX.", "....X", ".XXXX", "X...X", ".XXXX"],
};

const WORD = "kjiwa";
const GLYPH_WIDTH = 5;
const GLYPH_HEIGHT = 7;
const WORD_WIDTH = WORD.length * GLYPH_WIDTH + (WORD.length - 1);
const WORD_MARGIN = 1;

export function wordmarkCells(cols, rows) {
  const lit = new Set();
  if (
    cols < WORD_WIDTH + 2 * WORD_MARGIN ||
    rows < GLYPH_HEIGHT + 2 * WORD_MARGIN
  )
    return lit;
  const left = Math.floor((cols - WORD_WIDTH) / 2);
  const top = Math.floor((rows - GLYPH_HEIGHT) / 2);
  [...WORD].forEach((ch, letter) => {
    WORDMARK[ch].forEach((line, y) => {
      [...line].forEach((pixel, x) => {
        if (pixel === "X")
          lit.add((top + y) * cols + left + letter * (GLYPH_WIDTH + 1) + x);
      });
    });
  });
  return lit;
}

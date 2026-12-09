import {
  buildPalette,
  cellColorIndex,
  cellEdges,
  gridFor,
  parseOptions,
  wordmarkCells,
} from "./field.js";

const HISTORY_URL = "./history.json";
const PAGE_OPTIONS = ["palette", "colors", "theme", "wordmark"];
const THEME_COLORS = { light: "#f6f6f3", dark: "#0e0e10" };
const LABEL = "Colored squares, one for each commit";
const LABEL_WORD = `${LABEL}, with the word kjiwa across the center`;

const root = document.getElementById("root");
const canvas = document.getElementById("canvas");
const notice = document.getElementById("notice");
const message = document.getElementById("message");
const retry = document.getElementById("retry");
const status = document.getElementById("status");

let current = null;
let pending = 0;
let lastKey = "";

function pageOptions() {
  const params = new URLSearchParams(location.search);
  const explicit = Object.fromEntries(
    PAGE_OPTIONS.filter((key) => params.has(key)).map((key) => [
      key,
      params.get(key),
    ]),
  );
  const { wordmark, ...rest } = { ...root.dataset, ...explicit };
  if (wordmark !== "0" && wordmark !== "1")
    throw new Error(`wordmark must be one of 0, 1 (got "${wordmark}")`);
  const options = parseOptions({ method: "parity", ...rest });
  return {
    palette: buildPalette(options.palette, options.colors),
    colors: options.colors,
    theme: options.theme,
    wordmark: wordmark === "1",
  };
}

function applyTheme(theme) {
  document.documentElement.dataset.theme = theme;
  document.querySelector('meta[name="theme-color"]').content =
    THEME_COLORS[theme];
  document.querySelector('meta[name="color-scheme"]').content = theme;
}

const rgb = ([r, g, b]) => `rgb(${r} ${g} ${b})`;

function show(kind) {
  canvas.hidden = kind !== "ready";
  notice.hidden = kind !== "error";
}

function announce(text) {
  status.textContent = text;
}

function paint({ cells, options }) {
  const dpr = window.devicePixelRatio || 1;
  const width = Math.round(canvas.clientWidth * dpr);
  const height = Math.round(canvas.clientHeight * dpr);
  canvas.width = width;
  canvas.height = height;
  const ctx = canvas.getContext("2d");
  const { cols, rows } = gridFor(cells.length, width, height);
  if (cols === 0) return false;
  const ink = rgb(
    getComputedStyle(root)
      .getPropertyValue("--color-cell-ink")
      .trim()
      .match(/[0-9a-f]{2}/gi)
      .map((h) => parseInt(h, 16)),
  );
  const lit = options.wordmark ? wordmarkCells(cols, rows) : new Set();
  const xs = cellEdges(cols, width);
  const ys = cellEdges(rows, height);
  for (let i = 0; i < cols * rows; i++) {
    const x = i % cols;
    const y = Math.floor(i / cols);
    ctx.fillStyle = lit.has(i)
      ? ink
      : rgb(
          options.palette[
            cellColorIndex(cells[i % cells.length], options.colors)
          ],
        );
    ctx.fillRect(xs[x], ys[y], xs[x + 1] - xs[x], ys[y + 1] - ys[y]);
  }
  canvas.setAttribute("aria-label", lit.size > 0 ? LABEL_WORD : LABEL);
  return true;
}

function showError(error, { retryable }) {
  show("error");
  retry.hidden = !retryable;
  message.textContent = error.message;
  announce(`Error: ${error.message}`);
  current = null;
  message.focus();
}

async function fetchHistory() {
  let response;
  try {
    response = await fetch(HISTORY_URL, { cache: "no-cache" });
  } catch {
    throw new Error("Could not reach the history file.");
  }
  if (!response.ok)
    throw new Error(`Could not load the history (HTTP ${response.status}).`);
  let history;
  try {
    history = await response.json();
  } catch {
    throw new Error("The history file is not valid JSON.");
  }
  if (!history || !Array.isArray(history.cells))
    throw new Error("The history file is missing its cells.");
  return history.cells;
}

function viewKey() {
  return `${canvas.clientWidth}x${canvas.clientHeight}@${window.devicePixelRatio}`;
}

async function load() {
  show("loading");
  announce("Loading.");
  let options;
  try {
    options = pageOptions();
  } catch (error) {
    showError(error, { retryable: false });
    return;
  }
  try {
    applyTheme(options.theme);
    const cells = await fetchHistory();
    current = { cells, options };
    if (cells.length === 0) {
      announce("The history has no commits, so there is nothing to draw.");
      return;
    }
    show("ready");
    lastKey = viewKey();
    paint(current);
    announce(`Showing ${cells.length.toLocaleString("en-US")} commits.`);
  } catch (error) {
    showError(error, { retryable: true });
  }
}

function redraw() {
  pending = 0;
  if (!current || current.cells.length === 0) return;
  lastKey = viewKey();
  paint(current);
}

function onResize() {
  if (!current || pending || viewKey() === lastKey) return;
  pending = requestAnimationFrame(redraw);
}

function watchPixelRatio() {
  const query = matchMedia(`(resolution: ${window.devicePixelRatio}dppx)`);
  query.addEventListener(
    "change",
    () => {
      onResize();
      watchPixelRatio();
    },
    { once: true },
  );
}

retry.addEventListener("click", load);
new ResizeObserver(onResize).observe(document.documentElement);
watchPixelRatio();
load();

import assert from "node:assert/strict";
import { test } from "node:test";
import { setImmediate } from "node:timers/promises";

let loads = 0;

async function loadPage(search, response) {
  const elements = {};
  const element = () => ({
    dataset: {},
    hidden: false,
    addEventListener() {},
    focus() {},
  });
  Object.assign(globalThis, {
    document: {
      documentElement: element(),
      getElementById: (id) => (elements[id] ??= element()),
      querySelector: () => element(),
    },
    location: { search },
    window: { devicePixelRatio: 1 },
    matchMedia: element,
    ResizeObserver: class {
      observe() {}
    },
    fetch: async () => response,
  });
  await import(`../site/page.js?load=${loads++}`);
  await setImmediate();
  return elements;
}

test("an invalid option offers no Retry, since reloading cannot fix it", async () => {
  const { notice, retry } = await loadPage("?wordmark=2", { ok: true });
  assert.equal(notice.hidden, false);
  assert.equal(retry.hidden, true);
});

test("a failed fetch offers Retry", async () => {
  const { notice, retry } = await loadPage("?wordmark=1", {
    ok: false,
    status: 404,
  });
  assert.equal(notice.hidden, false);
  assert.equal(retry.hidden, false);
});

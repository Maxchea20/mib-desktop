import test from "node:test";
import assert from "node:assert/strict";
import { pollDelayMs, FAST_POLL_MS, IDLE_POLL_MS, FAST_WINDOW_MS } from "./polling.mjs";

test("fast while busy and for 2 minutes after the last job", () => {
  const t0 = 1_000_000;
  assert.equal(pollDelayMs(t0, t0), FAST_POLL_MS);
  assert.equal(pollDelayMs(t0 + FAST_WINDOW_MS - 1, t0), FAST_POLL_MS);
});

test("slow once it has been quiet for the whole window", () => {
  const t0 = 1_000_000;
  assert.equal(pollDelayMs(t0 + FAST_WINDOW_MS, t0), IDLE_POLL_MS);
  assert.equal(pollDelayMs(t0 + 3_600_000, t0), IDLE_POLL_MS);
});

test("a bad or missing time falls back to the safe fast speed", () => {
  assert.equal(pollDelayMs(5, NaN), FAST_POLL_MS);
  assert.equal(pollDelayMs(5, undefined), FAST_POLL_MS);
});

test("the idle speed cuts requests by about two thirds, and a job still starts within 15 seconds", () => {
  assert.equal(IDLE_POLL_MS, 15_000);
  assert.ok(IDLE_POLL_MS / FAST_POLL_MS === 3);
});

import { shouldCloseBrowsers, idleCloseMs, DEFAULT_IDLE_CLOSE_MS } from "./polling.mjs";

test("closes the browsers only after the quiet time, and only once per quiet spell", () => {
  const t0 = 1_000_000;
  const base = { busy: false, lastActivityAt: t0, closedForActivityAt: null, idleMs: 90_000 };
  assert.equal(shouldCloseBrowsers({ ...base, now: t0 + 89_999 }), false);
  assert.equal(shouldCloseBrowsers({ ...base, now: t0 + 90_000 }), true);
  assert.equal(shouldCloseBrowsers({ ...base, now: t0 + 500_000, closedForActivityAt: t0 }), false);
  // a new job moved lastActivityAt on, so the next quiet spell closes again
  assert.equal(shouldCloseBrowsers({ ...base, now: t0 + 700_000, lastActivityAt: t0 + 200_000, closedForActivityAt: t0 }), true);
});

test("never closes while a job is running, or when switched off", () => {
  const t0 = 1_000_000;
  assert.equal(shouldCloseBrowsers({ busy: true, now: t0 + 1e9, lastActivityAt: t0, closedForActivityAt: null, idleMs: 90_000 }), false);
  assert.equal(shouldCloseBrowsers({ busy: false, now: t0 + 1e9, lastActivityAt: t0, closedForActivityAt: null, idleMs: 0 }), false);
});

test("idle-close setting: default, custom, off, and bad values", () => {
  assert.equal(idleCloseMs({}), DEFAULT_IDLE_CLOSE_MS);
  assert.equal(idleCloseMs({ MIB_BROWSER_IDLE_CLOSE_SECONDS: "30" }), 30_000);
  assert.equal(idleCloseMs({ MIB_BROWSER_IDLE_CLOSE_SECONDS: "0" }), 0);
  assert.equal(idleCloseMs({ MIB_BROWSER_IDLE_CLOSE_SECONDS: "abc" }), DEFAULT_IDLE_CLOSE_MS);
});

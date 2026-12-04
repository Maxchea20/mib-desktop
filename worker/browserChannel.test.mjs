import test from "node:test";
import assert from "node:assert/strict";
import { browserChannelOption } from "./browserChannel.mjs";

test("no setting keeps Playwright's default browser", () => {
  assert.deepEqual(browserChannelOption({}), {});
  assert.deepEqual(browserChannelOption({ MIB_BROWSER_CHANNEL: "  " }), {});
});

test("MIB_BROWSER_CHANNEL=chrome selects installed Chrome", () => {
  assert.deepEqual(browserChannelOption({ MIB_BROWSER_CHANNEL: "chrome" }), { channel: "chrome" });
});

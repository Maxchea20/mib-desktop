import test from "node:test";
import assert from "node:assert/strict";
import { openLink, sameSiteAddress } from "./openLink.mjs";

const HOME = "https://www.iproperty.com.my/pro/";

test("only an address on the same site is opened directly", () => {
  assert.equal(sameSiteAddress("/pro/v2/listings", HOME), "https://www.iproperty.com.my/pro/v2/listings");
  for (const href of [null, "", "#", "#top", "javascript:void(0)", "https://example.com/x"]) {
    assert.equal(sameSiteAddress(href, HOME), null);
  }
});

/** A page with no tip button to press, and a link that is always covered. */
function covered(href) {
  const opened = [];
  const buttons = { filter: () => buttons, count: async () => 0 };
  const page = { url: () => HOME, goto: async (url) => void opened.push(url), locator: () => ({ locator: () => buttons }) };
  const element = { click: async () => { throw new Error("intercepts pointer events"); }, evaluate: async () => href };
  return { page, element, opened };
}

test("a covered link is opened by its address", async () => {
  const { page, element, opened } = covered("/pro/v2/listings");
  assert.equal(await openLink(page, element, "Listings"), "opened");
  assert.deepEqual(opened, ["https://www.iproperty.com.my/pro/v2/listings"]);
});

test("a covered button without an address still reports the click error", async () => {
  const { page, element, opened } = covered(null);
  await assert.rejects(openLink(page, element, "Listings"), /intercepts pointer events/);
  assert.deepEqual(opened, []);
});

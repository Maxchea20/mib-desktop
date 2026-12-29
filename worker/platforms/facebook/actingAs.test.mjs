import test from "node:test";
import assert from "node:assert/strict";
import { chromium } from "playwright";
import { browserChannelOption } from "../../browserChannel.mjs";
import { assertActingAsPage, assertActingAsProfile, currentIdentity, switchToPage } from "./actingAs.mjs";

const PAGE = { id: "111", name: "Test Page", url: "https://www.facebook.com/testpage" };
const cookie = (name, value) => ({ name, value, domain: ".facebook.com", path: "/", secure: true });
const LOGIN = cookie("c_user", "1");

// A real browser with a pretend Facebook: every request is answered here, nothing reaches the internet.
let browser;
test.before(async () => { browser = await chromium.launch({ ...browserChannelOption(), headless: true }); });
test.after(async () => { await browser?.close(); });

async function open(cookies, html = "<p>Test Page</p>") {
  const context = await browser.newContext();
  await context.route("**/*", (route) => route.fulfill({ contentType: "text/html", body: html }));
  if (cookies.length) await context.addCookies(cookies);
  const page = await context.newPage();
  return { context, page };
}
const SWITCH = '<div role="button" onclick="setTimeout(()=>{document.cookie=\'i_user=111; domain=.facebook.com; path=/; secure\'},700)">Switch Now</div>';

test("Woody may post as the profile, never as a page", async () => {
  const a = await open([LOGIN]);
  await assertActingAsProfile(a.page);
  const b = await open([LOGIN, cookie("i_user", "111")]);
  await assert.rejects(assertActingAsProfile(b.page), /nothing was posted/);
});

test("Patty may post only as her own page", async () => {
  await assertActingAsPage((await open([LOGIN, cookie("i_user", "111")])).page, PAGE);
  await assert.rejects(assertActingAsPage((await open([LOGIN])).page, PAGE), /not acting as Test Page/);
  await assert.rejects(assertActingAsPage((await open([LOGIN, cookie("i_user", "222")])).page, PAGE), /not acting as Test Page/);
  await assert.rejects(assertActingAsPage((await open([])).page, PAGE), /not logged in/);
});

test("Patty presses Switch Now and waits until she really is the page", async () => {
  const { page } = await open([LOGIN], SWITCH);
  await switchToPage(page, PAGE, { waitMs: 8000 });
  assert.equal((await currentIdentity(page)).pageId, "111");
});

test("no switch button, or a switch that does nothing: stops with nothing posted", async () => {
  await assert.rejects(switchToPage((await open([LOGIN])).page, PAGE, { waitMs: 1000 }), /nothing was posted/);
  await assert.rejects(switchToPage((await open([LOGIN], '<div role="button">Switch Now</div>')).page, PAGE, { waitMs: 1000 }), /nothing was posted/);
});

test("switching Patty's browser does not change Woody's", async () => {
  const woody = await open([LOGIN]);
  const patty = await open([LOGIN], SWITCH);
  await switchToPage(patty.page, PAGE, { waitMs: 8000 });
  await assertActingAsProfile(woody.page);
});

import test from "node:test";
import assert from "node:assert/strict";
import { chromium } from "playwright";
import { cleanPostLink, findNewPostLink, isDeletablePostLink, linkFromCards, postIdOf, searchTextOf } from "./postLink.mjs";

test("cleans a group post link and drops tracking", () => {
  assert.equal(cleanPostLink("https://www.facebook.com/groups/123456/posts/987654321/?__cft__[0]=abc&__tn__=%2CO"), "https://www.facebook.com/groups/123456/posts/987654321/");
  assert.equal(cleanPostLink("https://m.facebook.com/groups/ipoh.property/permalink/55501/"), "https://www.facebook.com/groups/ipoh.property/posts/55501/");
});

test("things that are not a group post link are rejected", () => {
  for (const bad of [
    "https://www.facebook.com/groups/123456/",
    "https://www.facebook.com/groups/123456/user/100001/",
    "https://www.facebook.com/max.chea/posts/12345",
    "https://www.facebook.com/photo/?fbid=1",
    "https://example.com/groups/1/posts/2",
    "", null, undefined,
  ]) assert.equal(cleanPostLink(bad), null, String(bad));
  assert.equal(isDeletablePostLink("https://www.facebook.com/groups/1/"), false);
  assert.equal(isDeletablePostLink("https://www.facebook.com/groups/1/posts/2"), true);
});

test("reads the 'View in group' link and the post's number", () => {
  const link = "https://www.facebook.com/groups/123/posts/456/";
  assert.equal(cleanPostLink("https://web.facebook.com/groups/123/?multi_permalinks=456&__cft__[0]=abc"), link);
  assert.equal(cleanPostLink("https://web.facebook.com/groups/123/?a=b&multi_permalinks=456"), link);
  assert.equal(cleanPostLink("https://web.facebook.com/groups/123/?multi_permalinks=x"), null);
  assert.equal(postIdOf(link), "456");
  assert.equal(postIdOf("https://www.facebook.com/groups/123/"), null);
});

test("our text is recognised without emojis, spacing or 'See more'", () => {
  assert.equal(searchTextOf("🔥 For Sale: Factory, 2 acres"), "forsalefactory2acres");
  assert.equal(searchTextOf("A".repeat(100)).length, 30);
  assert.equal(searchTextOf(" !! "), null);
  const message = "🏭 怡保工业地出售\n\nFreehold industrial land in Pengkalan, near the main road. More text here.";
  const cards = [
    { href: "https://web.facebook.com/groups/1/?multi_permalinks=9", text: "Another listing entirely" },
    { href: "https://web.facebook.com/groups/1/?multi_permalinks=8", text: "Ck Max\n2m\n怡保工业地出售\nFreehold industrial land in Pengkalan, near the… See more" },
    { href: "https://web.facebook.com/groups/1/?multi_permalinks=7", text: "怡保工业地出售 Freehold industrial land in Pengkalan, near the… See more" },
  ];
  assert.equal(linkFromCards(cards, message), "https://www.facebook.com/groups/1/posts/8/"); // the newest one
  assert.equal(linkFromCards(cards.slice(0, 1), message), null);
});

test("recognises Facebook's 'gone' page", async () => {
  const { looksDeleted } = await import("./postLink.mjs");
  assert.ok(looksDeleted("This content isn't available right now. When this happens, it's usually because..."));
  assert.ok(looksDeleted("Sorry, this page isn't available"));
  assert.ok(!looksDeleted("For sale: Pengkalan factory. 12 comments"));
});

// A real browser with pretend Facebook pages: every request is answered here, nothing goes online.
let browser;
test.before(async () => { browser = await chromium.launch(); });
test.after(async () => { await browser?.close(); });

async function pretend(html) {
  const page = await browser.newPage();
  const visited = [];
  await page.route("**/*", (route) => { visited.push(route.request().url()); return route.fulfill({ contentType: "text/html; charset=utf-8", body: html }); });
  return { page, visited };
}
const card = (id, text) => `<div><p>${text}</p><a href="https://web.facebook.com/groups/77/?multi_permalinks=${id}&x=1">View in group</a></div>`;

test("finds our post on the Published page, among our other posts", async () => {
  const { page, visited } = await pretend(`<div><main>${card(5, "Shop lot for rent in Ipoh town, corner unit, ready")}${card(4, "Factory for sale in Pengkalan with a large yard… See more")}</main></div>`);
  const link = await findNewPostLink(page, "🏭 Factory for sale in Pengkalan with a large yard and office", "https://www.facebook.com/groups/ipoh.group/");
  assert.equal(link, "https://www.facebook.com/groups/77/posts/4/");
  assert.equal(visited[0], "https://www.facebook.com/groups/ipoh.group/my_posted_content");
});

test("not published (held for approval): no link, never someone else's", async () => {
  const { page } = await pretend(`<main>${card(5, "Shop lot for rent in Ipoh town, corner unit, ready")}</main>`);
  assert.equal(await findNewPostLink(page, "Factory for sale in Pengkalan with a large yard", "https://www.facebook.com/groups/77", { attempts: 1, waitMs: 5000 }), null);
});

import test from "node:test";
import assert from "node:assert/strict";
import { describeHrefs, cleanPostLink, pickPostLink, searchTextOf, isDeletablePostLink } from "./postLink.mjs";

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

test("picks the first post link, and only from the same group when known", () => {
  const hrefs = [
    "https://www.facebook.com/max.chea/",
    "https://www.facebook.com/groups/999/posts/1/",
    "https://www.facebook.com/groups/123/posts/2/",
  ];
  assert.equal(pickPostLink(hrefs, "https://www.facebook.com/groups/123/"), "https://www.facebook.com/groups/123/posts/2/");
  assert.equal(pickPostLink(hrefs, ""), "https://www.facebook.com/groups/999/posts/1/");
  assert.equal(pickPostLink(hrefs, "https://www.facebook.com/groups/777"), null);
  assert.equal(pickPostLink([], "x"), null);
});

test("accepts the newer pfbid post ids", () => {
  assert.equal(cleanPostLink("https://www.facebook.com/groups/123456/posts/pfbid02AbCdEf123xyz/?__cft__[0]=abc"), "https://www.facebook.com/groups/123456/posts/pfbid02AbCdEf123xyz/");
});

test("a group named in words still matches a post link that uses the group number", () => {
  const hrefs = ["https://www.facebook.com/groups/123456789/posts/pfbid02Abc/"];
  assert.equal(pickPostLink(hrefs, "https://www.facebook.com/groups/ipoh.property/"), "https://www.facebook.com/groups/123456789/posts/pfbid02Abc/");
  assert.equal(pickPostLink(hrefs, "https://www.facebook.com/groups/777/"), null);
});

test("the search text is the first line with real words, cut short", () => {
  assert.equal(searchTextOf("🔥🔥\n\nFor Sale: Pengkalan Factory, 2 acres\nmore"), "For Sale: Pengkalan Factory, 2 acres");
  assert.equal(searchTextOf("A".repeat(100)).length, 40);
  assert.equal(searchTextOf("  \n !! "), "");
});

test("recognises Facebook's 'gone' page", async () => {
  const { looksDeleted } = await import("./postLink.mjs");
  assert.ok(looksDeleted("This content isn't available right now. When this happens, it's usually because..."));
  assert.ok(looksDeleted("Sorry, this page isn't available"));
  assert.ok(!looksDeleted("For sale: Pengkalan factory. 12 comments"));
});

test("describeHrefs masks ids and keeps only the shape", () => {
  const out = describeHrefs([
    "https://www.facebook.com/groups/ipoh.property/posts/pfbid02AbCdEf123/?__cft__[0]=x&__tn__=y",
    "https://www.facebook.com/groups/123456789012/user/100001234567/",
    "https://example.com/a",
    "not a url",
  ]);
  assert.deepEqual(out, ["/groups/G/posts/pfbid#/?__cft__[0]&__tn__", "/groups/G/user/#/"]);
});

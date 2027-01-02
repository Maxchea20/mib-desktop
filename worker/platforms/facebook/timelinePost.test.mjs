import { test, before, after } from "node:test";
import assert from "node:assert/strict";
import { chromium } from "playwright";
import { findTimelineEditor, openTimelineComposer, prepareTimelinePost, problemBeforePosting, waitForComposerToClose } from "./timelinePost.mjs";

// Small stand-in pages with the same buttons and words as Facebook's "Create post" page. Nothing goes online.
let browser;
before(async () => { browser = await chromium.launch(); });
after(async () => { await browser?.close(); });

const CAPTION = "双层半独立 RM 800,000\n\n🏡 4 rooms\nMax Chea 016-5210993";
const WALL = `<div role="button" id="open" style="width:300px">What's on your mind?</div><div contenteditable="true" role="textbox" aria-label="Comment as Ck Max">x</div>`;
const COMPOSER = ({ audience = "Public", boost = "false" } = {}) => `<div role="dialog" aria-label="Create post">
  <div contenteditable="true" role="textbox" aria-label="What's on your mind?" style="width:300px;min-height:30px"></div>
  <div role="button">Post audience<br>${audience}</div>
  <div role="button" id="groups">Share to groups</div>
  <div role="switch" aria-checked="${boost}">Boost post<br>You'll choose settings after you click Post.</div>
  <div role="button" aria-label="Post" aria-disabled="true" id="post">Post</div></div>`;

async function open({ lostClicks = 0, ...composer } = {}) {
  const page = await browser.newPage();
  await page.route("**/*", (r) => r.fulfill({ contentType: "text/html", body: `<meta charset="utf-8"><body>${WALL}<div id="c"></div><script>
    window.clicks=0;window.posted=0;window.shared=0;
    document.getElementById("open").onclick=()=>{ if(++clicks<=${lostClicks}) return; document.getElementById("c").innerHTML=${JSON.stringify(COMPOSER(composer))};
      const box=document.querySelector("[role=dialog] [contenteditable]"), post=document.getElementById("post");
      box.oninput=()=>post.setAttribute("aria-disabled","false"); post.onclick=()=>{posted++;document.getElementById("c").innerHTML=""}; document.getElementById("groups").onclick=()=>shared++; };
  </script>` }));
  await page.goto("https://www.facebook.com/me");
  return page;
}

test("opens the post box even when the first click is lost, and never takes a comment box", async () => {
  const page = await open({ lostClicks: 1 });
  assert.equal(await findTimelineEditor(page), null);
  const editor = await openTimelineComposer(page, { timeoutMs: 5000, clickAgainMs: 400, pollMs: 50 });
  assert.equal(await editor.getAttribute("aria-label"), "What's on your mind?");
  assert.equal(await page.evaluate(() => window.clicks), 2);
  await page.close();
});

test("no post box: gives up with nothing", async () => {
  const page = await open({ lostClicks: 99 });
  assert.equal(await openTimelineComposer(page, { timeoutMs: 800, clickAgainMs: 200, pollMs: 50 }), null);
  await page.close();
});

const prepared = (page, assertIdentity = async () => {}) => prepareTimelinePost(page, { home: "https://www.facebook.com/me", message: CAPTION, files: [], assertIdentity, mustBePublic: true });

test("fills and checks the post, presses nothing until told, then sees the box close", async () => {
  const page = await open();
  const { button, seenBefore } = await prepared(page);
  assert.equal(seenBefore, false);
  assert.deepEqual(await page.evaluate(() => [window.posted, window.shared]), [0, 0]);
  await button.click();
  assert.equal(await waitForComposerToClose(page, CAPTION, { timeoutMs: 2000, pollMs: 50 }), "closed");
  assert.deepEqual(await page.evaluate(() => [window.posted, window.shared]), [1, 0]);
  await page.close();
});

test("not Public, or Boost switched on: stops with nothing posted", async () => {
  for (const [settings, words] of [[{ audience: "Friends" }, /not "Public"/], [{ boost: "true" }, /costs money/]]) {
    const page = await open(settings);
    await assert.rejects(prepared(page), words);
    assert.equal(await page.evaluate(() => window.posted), 0);
    await page.close();
  }
});

test("the wrong identity stops before anything is opened", async () => {
  const page = await open();
  await assert.rejects(prepared(page, async () => { throw new Error("wrong one"); }), /wrong one/);
  assert.equal(await page.evaluate(() => window.clicks), 0);
  await page.close();
});

test("a caption that did not go in completely is refused", async () => {
  const page = await open();
  const editor = await openTimelineComposer(page);
  await editor.fill("双层半独立");
  assert.match(await problemBeforePosting(page, CAPTION), /completely/);
  await page.close();
});

test("after Post: the limit, an error and a box that stays open are told apart", async () => {
  for (const [text, state] of [["We limit how often you can post, comment or do other things", "limited"], ["Something went wrong", "error"], ["", "open"]]) {
    const page = await open();
    await openTimelineComposer(page);
    await page.evaluate((t) => document.body.append(t), text);
    assert.equal(await waitForComposerToClose(page, CAPTION, { timeoutMs: 500, pollMs: 50 }), state);
    await page.close();
  }
});

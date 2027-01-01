import test from "node:test";
import assert from "node:assert/strict";
import { chromium } from "playwright";
import { confirmDelete, findPostMenu, openDeleteChoice } from "./deletePost.mjs";
import { readEngagement } from "./postEngagement.mjs";

// Pretend pages in a real browser. Nothing goes online and nothing real is deleted.
let browser;
test.before(async () => { browser = await chromium.launch(); });
test.after(async () => { await browser?.close(); });

async function open(html) {
  const page = await browser.newPage();
  await page.setContent(html);
  return page;
}
const button = (who) => `<div role="button" aria-label="Actions for this post by ${who}" data-who="${who}">...</div>`;
// As on Facebook: another post of yours is on the page underneath the opened one.
const under = `<div role="article"><a href="/photo/?set=pcb.111">p</a>${button("under")}</div>`;
const opened = (id) => `<div role="dialog"><a href="/photo/?set=pcb.${id}">p</a>${button("opened")}</div>`;

test("uses the menu of the opened post, never the post underneath", async () => {
  const page = await open(under + opened(222));
  assert.equal(await (await findPostMenu(page, "222", { timeoutMs: 2000 })).getAttribute("data-who"), "opened");
});

test("refuses when the opened post is a different one, or none opened", async () => {
  assert.equal(await findPostMenu(await open(under + opened(222)), "333", { timeoutMs: 800 }), null);
  assert.equal(await findPostMenu(await open(under + opened(2229)), "222", { timeoutMs: 800 }), null);
  assert.equal(await findPostMenu(await open(under), "111", { timeoutMs: 800 }), null);
});

test("first click ignored: clicks again; a menu without Delete gives nothing", async () => {
  const menu = (items) => `<div id="m"></div><script>let n=0;document.querySelector("[data-who=opened]").onclick=()=>{if(++n===2)document.getElementById("m").innerHTML='${items}'}</script>`;
  const a = await open(opened(222) + menu('<div role="menuitem">Edit post</div><div role="menuitem">Delete post</div>'));
  const item = await openDeleteChoice(a, await findPostMenu(a, "222", { timeoutMs: 2000 }), { clickAgainMs: 500 });
  assert.equal(await item.innerText(), "Delete post");
  const b = await open(opened(222) + menu('<div role="menuitem">Report post</div>'));
  assert.equal(await openDeleteChoice(b, await findPostMenu(b, "222", { timeoutMs: 2000 }), { clickAgainMs: 300, settleMs: 500 }), null);
});

test("a menu that is slow to fill is waited for: a second click would close it", async () => {
  const page = await open(opened(222) + `<div id="m"></div><script>
    let n=0; const b=document.querySelector("[data-who=opened]"), m=document.getElementById("m");
    b.onclick=()=>{ n++; const o=b.getAttribute("aria-expanded")!=="true"; b.setAttribute("aria-expanded",o); m.innerHTML=""; if(o) setTimeout(()=>{ if(b.getAttribute("aria-expanded")==="true") m.innerHTML='<div role="menuitem">Delete post</div>' },2000); }; window.clicks=()=>n;</script>`);
  assert.ok(await openDeleteChoice(page, await findPostMenu(page, "222", { timeoutMs: 2000 }), { clickAgainMs: 300 }));
  assert.equal(await page.evaluate(() => window.clicks()), 1);
});

test("reads the likes and comments from the page itself, and says nothing when they are not there", async () => {
  const data = (id, likes, comments) => `<script type="application/json">${JSON.stringify({ comet_ufi_summary_and_actions_renderer: { feedback: { subscription_target_id: id, adaptive_ufi_action_renderers: [{ feedback: { reaction_count: { count: likes } } }, { feedback: { comment_rendering_instance: { comments: { total_count: comments } } } }] } } })}</script>`;
  const page = await open(data("111", 9, 9) + data("222", 5, 0));
  assert.deepEqual(await readEngagement(page, "222", { timeoutMs: 2000 }), { likes: 5, comments: 0 });
  assert.equal(await readEngagement(page, "333", { timeoutMs: 800 }), null);
});

const ask = (text, ...names) => `<div role="dialog"><p>${text}</p>${names.map((n) => `<div role="button" onclick="window.hit='${n}'">${n}</div>`).join("")}</div>`;
const hit = (page) => page.evaluate(() => window.hit ?? null);

test("confirms the delete, also when the question is worded differently", async () => {
  for (const [html, want] of [
    [opened(222) + ask("Delete post?", "Cancel", "Delete"), "Delete"],
    [opened(222) + ask("Delete this pending post?", "Cancel", "Confirm"), "Confirm"],
    [opened(222) + ask("Are you sure?", "Cancel", "Delete post"), "Delete post"],
    [opened(222) + ask("Delete post?", "Cancel", "Delete").replace('role="dialog"', 'role="alertdialog"'), "Delete"],
  ]) {
    const page = await open(html);
    assert.equal((await confirmDelete(page, { timeoutMs: 2000 })).pressed, true);
    assert.equal(await hit(page), want);
  }
});

test("presses nothing in the post itself or in a question about something else, and says what it saw", async () => {
  const post = `<div role="dialog">${button("opened")}<div role="button" onclick="window.hit='bad'">Delete</div></div>`;
  const page = await open(post + ask("Leave this page?", "Cancel", "Confirm"));
  assert.deepEqual(await confirmDelete(page, { timeoutMs: 1000 }), { pressed: false, seen: ["Cancel", "Confirm"] });
  assert.equal(await hit(page), null);
});

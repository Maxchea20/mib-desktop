import { test, before, after } from "node:test";
import assert from "node:assert/strict";
import { chromium } from "playwright";
import { findWriteSomething, openGroupComposer } from "./groupComposer.mjs";

// Small stand-in pages in a real browser, with the same tabs and words Facebook uses. Nothing goes online.
let browser;
before(async () => { browser = await chromium.launch(); });
after(async () => { await browser?.close(); });

const TABS = (selected) => ["About", "Buy and Sell", "Discussion"]
  .map((t) => `<a role="tab" href="#" aria-selected="${t === selected}" data-t="${t}">${t}</a>`).join(" ");
const BOX = `<div role="button" id="w"><span>Write something...</span></div>`;
const SELL = `<div role="button" id="s"><span>Sell Something</span></div>`;

async function open(html, script = "") {
  const page = await browser.newPage();
  await page.setContent(`<body>${html}<script>window.sold=0;window.tabClicks=0;
    document.addEventListener("click",(e)=>{ if(e.target.closest("#s")) window.sold++; if(e.target.closest("[data-t=Discussion]")) window.tabClicks++; });
    ${script}</script></body>`);
  return page;
}
const fast = { timeoutMs: 3000, fallbackMs: 600, pollMs: 50 };

test("box already there: found at once, no tab clicked", async () => {
  const page = await open(TABS("Discussion") + BOX);
  const t = Date.now();
  assert.ok(await findWriteSomething(page)); // the real 45 s setting
  assert.ok(Date.now() - t < 3000);
  assert.equal(await page.evaluate(() => window.tabClicks), 0);
  await page.close();
});

test("slow page: goes on as soon as the box appears, not after the full wait", async () => {
  const page = await open(TABS("Discussion") + `<div id="m"></div>`, `setTimeout(()=>{document.getElementById("m").innerHTML=${JSON.stringify(BOX)}},4000)`);
  const t = Date.now();
  assert.ok(await findWriteSomething(page)); // the real 45 s setting
  const took = Date.now() - t;
  assert.ok(took >= 3000 && took < 8000, `took ${took} ms`);
  await page.close();
});

test("Buy and Sell group: opens Discussion once, never Sell Something", async () => {
  const page = await open(TABS("Buy and Sell") + `<div id="m">${SELL}</div>`,
    `document.querySelector("[data-t=Discussion]").onclick=(e)=>{e.preventDefault();e.target.setAttribute("aria-selected","true");setTimeout(()=>{document.getElementById("m").innerHTML=${JSON.stringify(BOX)}},700)}`);
  assert.ok(await findWriteSomething(page, { ...fast, fallbackMs: 60000 }));
  assert.deepEqual(await page.evaluate(() => [window.tabClicks, window.sold]), [1, 0]);
  await page.close();
});

test("a hidden box on the Buy and Sell tab is ignored", async () => {
  const page = await open(TABS("Buy and Sell") + SELL + `<div id="h" style="display:none">${BOX}</div>`,
    `document.querySelector("[data-t=Discussion]").onclick=(e)=>{e.preventDefault();document.getElementById("h").style.display="block"}`);
  assert.ok(await findWriteSomething(page, fast));
  assert.equal(await page.evaluate(() => window.tabClicks), 1);
  await page.close();
});

test("no box anywhere: gives up with nothing, and sells nothing", async () => {
  const page = await open(TABS("Buy and Sell") + SELL);
  assert.equal(await openGroupComposer(page, { ...fast, timeoutMs: 1000 }), null);
  assert.equal(await page.evaluate(() => window.sold), 0);
  await page.close();
});

test("Discussion already open without a box: the tab is not clicked again", async () => {
  const page = await open(TABS("Discussion"));
  assert.equal(await findWriteSomething(page, { ...fast, timeoutMs: 1500 }), null);
  assert.equal(await page.evaluate(() => window.tabClicks), 0);
  await page.close();
});

test("the whole step returns the post editor, not a comment box", async () => {
  const page = await open(TABS("Buy and Sell") + `<div id="m">${SELL}</div><div contenteditable="true" role="textbox" aria-label="Write a comment" style="height:20px"></div><div id="d"></div>`,
    `document.querySelector("[data-t=Discussion]").onclick=(e)=>{e.preventDefault();document.getElementById("m").innerHTML=${JSON.stringify(BOX)};document.getElementById("w").onclick=()=>{document.getElementById("d").innerHTML='<div role="dialog"><div contenteditable="true" role="textbox" id="post" style="height:20px"></div></div>'}}`);
  const editor = await openGroupComposer(page, fast);
  assert.equal(await editor.getAttribute("id"), "post");
  await page.close();
});

const DIALOG = '<div role="dialog"><div contenteditable="true" role="textbox" id="post" style="height:20px"></div></div>';

test("the first click is ignored (page not ready yet): clicks again and gets the post window", async () => {
  const page = await open(TABS("Discussion") + BOX + `<div id="d"></div>`,
    `window.n=0;document.getElementById("w").onclick=()=>{ if(++window.n===2) document.getElementById("d").innerHTML=${JSON.stringify(DIALOG)} }`);
  const editor = await openGroupComposer(page, { ...fast, openTimeoutMs: 8000, clickAgainMs: 500 });
  assert.equal(await editor.getAttribute("id"), "post");
  assert.equal(await page.evaluate(() => window.n), 2);
  await page.close();
});

test("a post window that is slow to load is waited for, not clicked again", async () => {
  const page = await open(TABS("Discussion") + BOX + `<div id="d"></div>`,
    `window.n=0;document.getElementById("w").onclick=()=>{ window.n++; const d=document.getElementById("d"); d.innerHTML='<div role="dialog">Loading</div>'; setTimeout(()=>{d.innerHTML=${JSON.stringify(DIALOG)}},3000) }`);
  const editor = await openGroupComposer(page, { ...fast, openTimeoutMs: 8000, clickAgainMs: 500 });
  assert.equal(await editor.getAttribute("id"), "post");
  assert.equal(await page.evaluate(() => window.n), 1);
  await page.close();
});

import { chromium } from "playwright";
import { launchPersistentContextSafe } from "../../profileLaunch.mjs";
import { browserChannelOption } from "../../browserChannel.mjs";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { isPostPhoto, photoKey, photoVerdict } from "./parse.mjs";

/*
|--------------------------------------------------------------------------
| LISTING INTAKE: opening the Facebook post (browser)
|--------------------------------------------------------------------------
|
| Becky has her OWN browser profile folder, separate from Woody's, so each stays logged in to Facebook
| by themselves. The first time, Becky's window may ask you to log in: do it in that window and she
| carries on by herself. Facebook changes its pages often, so this is written to fail with a clear
| message instead of guessing; the draft is then made from whatever was found.
|
*/

const NAV_TIMEOUT = 45_000;
const LOGIN_WAIT_MS = 180_000;
// Facebook is slow to draw a post and its photos, so Becky always lets the page load at least this long (INTAKE_LOAD_SECONDS in .env to change).
const LOAD_MIN_MS = Math.max(15, Number(process.env.INTAKE_LOAD_SECONDS) || 60) * 1000;
const SETTLE_MS = 8_000;
const MAX_PHOTOS = 20;
// How long Becky waits for a photo to appear in the viewer. The first one is the slowest: the whole page has to load.
const FIRST_PHOTO_MS = 45_000;
const NEXT_PHOTO_MS = 20_000;
const FULL_SIZE_MS = 12_000;
const VIEWER_TRIES = 4;
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

const ARTICLE = '[role="article"]';
const MAIN = '[role="main"]';
const DIALOG = '[role="dialog"]';
const SEE_MORE = /^(see more|lihat lagi|查看更多|展开|展開)$/i;

async function loginWallShowing(page) {
  if (/\/login|checkpoint/.test(page.url())) return true;
  return (await page.locator('input[name="pass"]').count()) > 0 && (await page.locator(ARTICLE).count()) === 0;
}

/** Open every "See more" button inside a region. */
async function openSeeMore(region) {
  for (const button of await region.getByRole("button").all()) {
    try {
      const label = ((await button.innerText({ timeout: 500 })) ?? "").trim();
      if (SEE_MORE.test(label)) await button.click({ timeout: 1500 });
    } catch {
      /* a button that cannot be clicked is not the one we want */
    }
  }
}

/**
 * The pop-up Facebook opens a post in ("Mr Chee Property Ipoh's Post"), when there is one. The page BEHIND it
 * is the home feed, which holds other people's posts, so the pop-up must be read first. If several dialogs are
 * open (chat, cookies), the one with the most text is the post.
 */
async function postDialog(page) {
  const dialogs = await page.locator(DIALOG).all();
  let best = null;
  let bestLength = 0;
  for (const d of dialogs) {
    const length = ((await d.innerText({ timeout: 3000 }).catch(() => "")) ?? "").trim().length;
    if (length > bestLength) {
      best = d;
      bestLength = length;
    }
  }
  return bestLength >= 60 ? best : null;
}

/** Words that show a piece of text is a property advertisement (in English or Malay). */
export const PROPERTY_WORDS = /(\brm\s?[\d,.]+|for rent|for sale|rental|selling price|asking|sq\.?\s?ft|sqft|bedrooms?|acres?|built[- ]?up|land size|freehold|leasehold|\b(di)?jual\b|\b(di)?sewa(kan)?\b|tanah)/i;

/**
 * Which part of the page is THE post. Facebook has many windows and panels (chat, notifications, the home feed behind
 * a pop-up). The part that looks like a post AND talks about property wins. Order:
 *   0 a post-like pop-up about property, 1 any pop-up about property, 2 an article about property, 3 the main
 *   part about property, 4 a post-like pop-up, 5 the pop-up with the most text, 6 the first article, 7 the main part.
 * Returns { region, label, tier, summary } or null. The summary lists every candidate, to understand a bad pick.
 */
/** Facebook's own panels (chat, notifications, contacts). They are never the post, whatever their length. */
export const PANEL_TEXT = /^\s*(chats?\b|notifications?\b|messenger\b|contacts\b|menu\b)|chat history is missing|enter your pin|restore chat history|active contacts|has new content|friend requests/i;

export function chooseCandidate(cands) {
  const all = cands.filter((c) => c.text.length >= 20);
  // chat and notification panels are left out whenever anything else is available
  const real = all.filter((c) => !PANEL_TEXT.test(c.text.slice(0, 400)));
  const usable = real.length > 0 ? real : all;
  const tierOf = (c) => {
    const prop = PROPERTY_WORDS.test(c.text);
    if (c.kind === "dialog") return c.postLike && prop ? 0 : prop ? 1 : c.postLike ? 4 : 5;
    if (c.kind === "article") return prop ? 2 : 6;
    return prop ? 3 : 7;
  };
  const ranked = usable
    .map((c, i) => ({ c, tier: tierOf(c), i }))
    .sort((x, y) => x.tier - y.tier || y.c.text.length - x.c.text.length || x.i - y.i);
  // a pop-up with only chatter (tier 5) is not worth choosing over an article or the main part
  const best = ranked.find((r) => r.tier !== 5) ?? ranked[0];
  return best ? { ...best.c, tier: best.tier } : null;
}

const PICKED = new WeakMap();

async function collectCandidates(page) {
  const out = [];
  for (const d of await page.locator(DIALOG).all()) {
    const text = ((await d.innerText({ timeout: 3000 }).catch(() => "")) ?? "").trim();
    const postLike = (await d.locator(ARTICLE).count().catch(() => 0)) > 0 || /'s Post\b/i.test(text) || /Comment as /i.test(text);
    out.push({ kind: "dialog", label: "a pop-up", region: d, text, postLike });
  }
  const articles = await page.locator(ARTICLE).all();
  for (const a of articles.slice(0, 8)) {
    const text = ((await a.innerText({ timeout: 3000 }).catch(() => "")) ?? "").trim();
    out.push({ kind: "article", label: "an article", region: a, text, postLike: false });
  }
  const main = page.locator(MAIN).first();
  if ((await main.count()) > 0) {
    const text = ((await main.innerText({ timeout: 3000 }).catch(() => "")) ?? "").trim();
    out.push({ kind: "main", label: "the main part", region: main, text, postLike: false });
  }
  return out;
}

/** A short list of what was on the page, for the notes and the debug file. */
function describeCandidates(cands, chosen) {
  return cands
    .map((c) => `[${c.kind}${c.postLike ? ", post-like" : ""}, ${c.text.length} chars${c === chosen ? ", CHOSEN" : ""}: "${c.text.replace(/\s+/g, " ").slice(0, 70)}"]`)
    .join(" ");
}

/** Chooses the part of the page that holds the post, once per page load. */
export async function pickPostRegion(page) {
  const cands = await collectCandidates(page);
  const chosen = chooseCandidate(cands);
  const picked = chosen ? { region: chosen.region, label: chosen.label, tier: chosen.tier, popup: chosen.kind === "dialog", summary: describeCandidates(cands, cands.find((c) => c.region === chosen.region)) } : { region: null, label: "", tier: -1, popup: false, summary: describeCandidates(cands, null) };
  PICKED.set(page, picked);
  return picked;
}

async function postRegion(page) {
  const picked = PICKED.get(page) ?? (await pickPostRegion(page));
  return picked.region ? { region: picked.region, popup: picked.popup, label: picked.label, summary: picked.summary } : null;
}

/** The text of the post: from the chosen part of the page, with every "See more" opened. */
async function readPostText(page) {
  const found = await postRegion(page);
  if (!found) return { text: "", from: "", summary: PICKED.get(page)?.summary ?? "" };
  await openSeeMore(found.region);
  await sleep(800);
  const text = ((await found.region.innerText({ timeout: 5000 }).catch(() => "")) ?? "").trim();
  return { text, from: found.popup ? "the post pop-up" : found.label, summary: found.summary };
}

/** Photo addresses visible in the post (big ones, from Facebook's image servers), from inside the post only. */
async function visiblePhotos(page) {
  const found = await postRegion(page);
  if (!found) return [];
  const imgs = await found.region
    .locator("img")
    .evaluateAll((list) => list.map((i) => ({ src: i.currentSrc || i.src, w: i.naturalWidth, h: i.naturalHeight })))
    .catch(() => []);
  return imgs.filter((p) => isPostPhoto(p.src, p.w, p.h));
}

/** The photo links inside the post, each with the name of the picture it shows, so a missed photo can be opened by itself. */
async function photoLinks(page) {
  const found = await postRegion(page);
  if (!found) return [];
  const links = await found.region
    .locator('a[href*="/photo"]')
    .evaluateAll((list) => list.map((a) => ({ href: a.href, src: a.querySelector("img")?.currentSrc || a.querySelector("img")?.src || "" })))
    .catch(() => []);
  return links.filter((l) => l.src).map((l) => ({ href: l.href, key: photoKey(l.src) }));
}

/**
 * The size of the picture Facebook is giving ("ctp=s590x590") and the biggest it has ("cstp=mx2048x1152"), read from
 * the address. Null for a part that is not in the address.
 */
export function facebookSizes(src) {
  try {
    const q = new URL(src).searchParams;
    const read = (v) => {
      const m = /(\d{2,5})x(\d{2,5})/.exec(v ?? "");
      return m ? Math.max(Number(m[1]), Number(m[2])) : null;
    };
    return { given: read(q.get("ctp")), max: read(q.get("cstp")) };
  } catch {
    return { given: null, max: null };
  }
}

/** True when Facebook has a clearly bigger copy than this one (the small preview shown inside a post). */
export function isSmallCopy(src, width = 0, height = 0) {
  const { given, max } = facebookSizes(src);
  const have = Math.max(width, height) || given;
  if (!max || !have) return false;
  return have < Math.min(max, 1600) * 0.9;
}

/** A photo so small it is only a preview (590 px in a post), while Facebook has a bigger one. 960 px is good enough. */
export const isPreview = (src) => isSmallCopy(src) && (facebookSizes(src).given ?? 0) < 900;

/** The photos on a sale page: the numbered row ("View photo 3"), or the one big picture. Never the ads and other listings, which are links. */
export function salePhotos(imgs) {
  const good = imgs.filter((i) => isPostPhoto(i.src, i.w, i.h) && !i.inLink);
  const numbered = good.filter((i) => /\d+\s*$/.test(i.label ?? ""));
  return mergePhotos((numbered.length > 0 ? numbered : good.slice(0, 1)).map((i) => i.src), []);
}

/**
 * A post in a Buy and Sell group is a sale post: its photos do not open in the photo viewer but on a sale page
 * (/commerce/listing/... or /marketplace/item/...), which shows all of them. Returns [] for a normal post.
 */
async function salePagePhotos(page, log) {
  const found = await postRegion(page);
  if (!found) return [];
  const href = await found.region
    .locator('a[href*="/commerce/listing/"], a[href*="/marketplace/item/"]')
    .evaluateAll((list) => list.find((a) => a.querySelector("img"))?.href ?? null)
    .catch(() => null);
  if (!href) return [];
  try {
    await page.goto(href, { waitUntil: "domcontentloaded" });
    let best = [];
    let since = Date.now();
    const deadline = Date.now() + FIRST_PHOTO_MS;
    // the row of photos fills in bit by bit: stop when it has not grown for a few seconds
    while (Date.now() < deadline && (best.length === 0 || Date.now() - since < 6000)) {
      await sleep(1000);
      const imgs = await page
        .locator("img")
        .evaluateAll((list) =>
          list.map((i) => ({ src: i.currentSrc || i.src, w: i.naturalWidth, h: i.naturalHeight, inLink: Boolean(i.closest("a")), label: i.closest('[role="button"]')?.getAttribute("aria-label") ?? "" })),
        )
        .catch(() => []);
      const now = salePhotos(imgs);
      if (now.length > best.length) {
        best = now;
        since = Date.now();
      }
    }
    log.log(`Becky: this is a sale post, its sale page gave ${best.length} photo(s).`);
    return best;
  } catch (e) {
    log.log("Becky: the sale page could not be opened:", e instanceof Error ? e.message.split("\n")[0] : e);
    return [];
  }
}

/** The address of the first photo of the post (never a photo from the page behind a pop-up). */
async function firstPhotoHref(page) {
  const found = await postRegion(page);
  if (!found) return null;
  return found.region
    .locator('a[href*="/photo"]')
    .first()
    .getAttribute("href", { timeout: 4000 })
    .catch(() => null);
}

/** What pictures are in the chosen part of the page, and why each was kept or not (to understand a run that found no photos). */
async function imageReport(page, wholePage = false) {
  const found = wholePage ? null : await postRegion(page);
  const scope = found ? found.region : page;
  const imgs = await scope
    .locator("img")
    .evaluateAll((list) => list.map((i) => ({ src: i.currentSrc || i.src || "", w: i.naturalWidth, h: i.naturalHeight })))
    .catch(() => []);
  if (imgs.length === 0) return "There are no pictures (img) in the post area.";
  const short = (src) => {
    try {
      const u = new URL(src);
      return `${u.hostname.split(".")[0]}/${(u.pathname.split("/").pop() || "").slice(0, 24)}`;
    } catch {
      return src.slice(0, 30) || "(no address)";
    }
  };
  const lines = imgs.slice(0, 8).map((p) => `${short(p.src)} ${p.w}x${p.h}: ${photoVerdict(p.src, p.w, p.h)}`);
  return `Pictures in the post area (${imgs.length}): ${lines.join("; ")}.`;
}

/** A few plain facts about the page, to understand a failure without seeing the screen. */
async function describePage(page) {
  try {
    const info = await page.evaluate(() => ({
      title: document.title,
      articles: document.querySelectorAll('[role="article"]').length,
      dialogs: document.querySelectorAll('[role="dialog"]').length,
      mains: document.querySelectorAll('[role="main"]').length,
      images: document.images.length,
      start: (document.body?.innerText ?? "").replace(/\s+/g, " ").trim().slice(0, 200),
    }));
    return `[page: "${info.title}", ${info.articles} article(s), ${info.dialogs} dialog(s), ${info.mains} main, ${info.images} image(s); text starts: "${info.start}"]`;
  } catch {
    return "";
  }
}

/** The biggest photo on the screen right now (the one the viewer is showing). */
async function currentBigPhoto(page) {
  const imgs = await page
    .locator("img")
    .evaluateAll((list) => list.map((i) => ({ src: i.currentSrc || i.src, w: i.naturalWidth, h: i.naturalHeight })))
    .catch(() => []);
  return imgs.filter((p) => isPostPhoto(p.src, p.w, p.h)).sort((a, b) => b.w * b.h - a.w * a.h)[0] ?? null;
}

/**
 * Opens the post's first photo in Facebook's viewer and steps through ALL of its photos with the right-arrow key.
 * It goes straight to the first photo's own page (clicking can be blocked by overlays), waits for each next photo
 * to really appear (they load slowly), and stops when the photos come back round to the first one, when no new
 * photo appears, or if the viewer ever leaves the post's photo set. Returns the photo addresses in order.
 */
async function walkPhotoViewer(page, log, startHref) {
  const out = [];
  const href = startHref ?? (await firstPhotoHref(page));
  if (!href) {
    log.log("Becky: no photo link found to open the viewer.");
    return out;
  }
  try {
    const first = new URL(href, page.url());
    // A photo address carries the id of its photo set ("set=..."). Stepping stops if the set ever changes,
    // so Becky can never wander into somebody's other photos.
    const photoSet = first.searchParams.get("set");
    await page.goto(first.toString(), { waitUntil: "domcontentloaded" });
    await sleep(4000);
    const seen = new Set();
    let previous = null;
    for (let step = 0; step < MAX_PHOTOS; step++) {
      const nowSet = new URL(page.url()).searchParams.get("set");
      if (photoSet && nowSet && nowSet !== photoSet) {
        log.log("Becky: the photo viewer left the post's photo set, so she stopped.");
        break;
      }
      // wait until a photo different from the last one is on screen (the next photo can take several seconds)
      let big = null;
      const deadline = Date.now() + (step === 0 ? FIRST_PHOTO_MS : NEXT_PHOTO_MS);
      while (Date.now() < deadline) {
        const now = await currentBigPhoto(page);
        if (now && photoKey(now.src) !== previous) {
          big = now;
          break;
        }
        await sleep(700);
      }
      if (!big) break; // no new photo appeared: that was the last one
      const key = photoKey(big.src);
      if (seen.has(key)) break; // back at the first photo: that was all of them
      // a small preview can show first, while the full photo is still loading: wait for the full one
      const fullBy = Date.now() + FULL_SIZE_MS;
      while (isSmallCopy(big.src, big.w, big.h) && Date.now() < fullBy) {
        await sleep(700);
        const now = await currentBigPhoto(page);
        if (now && photoKey(now.src) === key) big = now;
      }
      seen.add(key);
      out.push(big.src);
      previous = key;
      await page.keyboard.press("ArrowRight");
    }
    log.log(`Becky: the photo viewer gave ${out.length} photo(s).`);
  } catch (e) {
    log.log("Becky: the photo viewer stopped:", e instanceof Error ? e.message.split("\n")[0] : e);
  }
  return out;
}

/** "+6" on the last picture of the grid means 6 more photos that are not shown. Phone numbers (+6016...) are not mistaken for it. */
export function hiddenPhotoCount(text) {
  // the "+6" is a line of its own in the post's text; "+60 16 503 7588" in a sentence is a phone number
  const m = /^[ \t]*\+(\d{1,2})[ \t]*$/m.exec(String(text ?? ""));
  return m ? Number(m[1]) : 0;
}

/** Viewer photos first (full size, in order), then any grid photo the viewer did not give, each photo once. */
export function mergePhotos(viewer, grid, max = MAX_PHOTOS) {
  const seen = new Set();
  const out = [];
  for (const src of [...viewer, ...grid]) {
    const key = photoKey(src);
    if (seen.has(key)) continue;
    seen.add(key);
    out.push(src);
    if (out.length >= max) break;
  }
  return out;
}

/**
 * Every photo of the post in full size. The viewer is walked from the first photo; if any photo of the post was missed
 * (a slow connection), the viewer is opened again at that photo, up to VIEWER_TRIES times in all.
 */
export async function collectFullPhotos({ links, walk, tries = VIEWER_TRIES }) {
  const got = new Map();
  const opened = new Set();
  let start = links[0]?.href;
  for (let i = 0; i < tries; i++) {
    if (start) opened.add(start);
    for (const src of await walk(start)) {
      const key = photoKey(src);
      // a full-size copy replaces a small one of the same photo
      if (!got.has(key) || (isSmallCopy(got.get(key)) && !isSmallCopy(src))) got.set(key, src);
    }
    const missed = links.find((l) => !opened.has(l.href) && (!got.has(l.key) || isSmallCopy(got.get(l.key))));
    if (!missed) break;
    start = missed.href;
  }
  // the post's own order first, then the photos behind "+6"
  const ordered = [...new Set(links.map((l) => l.key))].filter((k) => got.has(k));
  const rest = [...got.keys()].filter((k) => !ordered.includes(k));
  return [...ordered, ...rest].map((k) => got.get(k));
}

/**
 * Waits for the post to appear, but never less than LOAD_MIN_MS in total, then a few seconds more so the
 * photos draw. A login page is left to the caller (it is waiting for you, not for the post).
 */
async function letPageLoad(page, log) {
  const started = Date.now();
  log.log(`Becky is letting the page load (at least ${Math.round(LOAD_MIN_MS / 1000)} seconds)...`);
  while (Date.now() - started < LOAD_MIN_MS) {
    await sleep(2000);
    if (await loginWallShowing(page)) return;
  }
  // still no post? give it one more minute, since Facebook can be very slow
  const extraUntil = Date.now() + 60_000;
  while (Date.now() < extraUntil && (await page.locator(ARTICLE).count()) === 0) {
    if (await loginWallShowing(page)) return;
    await sleep(2000);
  }
  await sleep(SETTLE_MS);
}

/** When nothing can be read, keep what Becky saw so the cause can be found. */
async function saveDebug(page, log) {
  try {
    const dir = path.join(os.homedir(), "MIB", "intake-debug");
    fs.mkdirSync(dir, { recursive: true });
    const file = path.join(dir, `post-${new Date().toISOString().replace(/[:.]/g, "-")}.png`);
    await page.screenshot({ path: file, fullPage: false });
    log.log("Screenshot of what Becky saw:", file);
    return file;
  } catch {
    return null;
  }
}

/**
 * Opens the post and returns its text and photo files.
 * Returns { text, photos: Buffer[], log: string[] }. Never throws for "nothing found": it returns what it has.
 */
export async function captureFacebookPost(url, { profileDir, log = console }) {
  fs.mkdirSync(profileDir, { recursive: true });
  const context = await launchPersistentContextSafe(profileDir, {
    ...browserChannelOption(),
        headless: false,
    viewport: { width: 1280, height: 900 },
    locale: "en-US",
    args: ["--disable-blink-features=AutomationControlled"],
  });
  context.setDefaultTimeout(15_000);
  context.setDefaultNavigationTimeout(NAV_TIMEOUT);
  const notes = [];
  try {
    const page = context.pages()[0] ?? (await context.newPage());
    await page.goto(url, { waitUntil: "domcontentloaded" });
    await letPageLoad(page, log);

    if (await loginWallShowing(page)) {
      log.log("Becky is not logged in to Facebook. Please log in in the browser window; she waits up to 3 minutes.");
      const until = Date.now() + LOGIN_WAIT_MS;
      while (Date.now() < until && (await loginWallShowing(page))) await sleep(3000);
      if (await loginWallShowing(page)) throw new Error("Becky is not logged in to Facebook. Run her again and log in in her browser window.");
      await page.goto(url, { waitUntil: "domcontentloaded" });
      await letPageLoad(page, log);
    }

    const picked = await pickPostRegion(page);
    log.log(`Becky chose ${picked.label || "nothing"} as the post (tier ${picked.tier}). On the page: ${picked.summary}`);
    const { text, from } = await readPostText(page);
    if (text) log.log(`Becky read ${text.length} characters of text from ${from}.`);
    const where = `${await describePage(page)} ${picked.summary}`;
    if (!text) {
      const shot = await saveDebug(page, log);
      notes.push(`The post text could not be read. ${where}${shot ? ` Screenshot: ${shot}` : ""}`);
    }

    // The photos shown in the post's grid (small), and ALL the photos from the viewer (full size, in order).
    const gridSeen = new Set();
    const grid = [];
    for (const p of await visiblePhotos(page)) {
      const key = photoKey(p.src);
      if (!gridSeen.has(key)) {
        gridSeen.add(key);
        grid.push(p.src);
      }
    }
    const postImages = await imageReport(page).catch(() => ""); // read before the viewer changes the page
    const links = await photoLinks(page); // read before the viewer changes the page
    const sale = links.length === 0 ? await salePagePhotos(page, log) : [];
    const viewer = sale.length > 0 ? sale : await collectFullPhotos({ links, walk: (href) => walkPhotoViewer(page, log, href) });
    const srcs = mergePhotos(viewer, grid);
    const expected = grid.length + hiddenPhotoCount(text);
    log.log(`Becky: the post grid shows ${grid.length} photo(s), the viewer gave ${viewer.length}, ${srcs.length} to download${expected > grid.length ? ` (the post has about ${expected})` : ""}.`);
    if (expected > srcs.length) notes.push(`The post has about ${expected} photos, but only ${srcs.length} could be found.`);
    const small = srcs.filter(isPreview).length;
    if (small > 0) notes.push(`${small} photo${small === 1 ? " is" : "s are"} only a small preview, because the full size did not load. Please run this link again or replace ${small === 1 ? "it" : "them"}.`);
    if (srcs.length === 0) {
      const viewerImages = await imageReport(page, true).catch(() => "");
      const report = `In the post: ${postImages} On the photo viewer page: ${viewerImages}`;
      log.log(`Becky: ${report}`);
      notes.push(report);
    }

    const photos = [];
    for (const src of srcs.slice(0, MAX_PHOTOS)) {
      try {
        const res = await context.request.get(src, { timeout: 20_000 });
        if (res.ok()) photos.push(Buffer.from(await res.body()));
      } catch {
        /* skip a photo that cannot be downloaded */
      }
    }
    if (photos.length === 0) notes.push(`No photos could be downloaded from the post${srcs.length ? ` (${srcs.length} found, none could be downloaded)` : " (none found on the page)"}.`);
    else log.log(`Becky downloaded ${photos.length} photo(s).`);
    return { text, photos, notes, where };
  } finally {
    await context.close().catch(() => {});
  }
}

// For tests of the page-reading steps only.
export const _internals = { readPostText, visiblePhotos, postDialog, describePage, firstPhotoHref, photoLinks, walkPhotoViewer, pickPostRegion, postRegion };

/*
|--------------------------------------------------------------------------
| POST ON MY OWN PROFILE (Woody) OR ON MY PAGE (Patty)
|--------------------------------------------------------------------------
|
| Not a group: the post goes on the profile's or the page's own wall. Facebook opens a full
| "Create post" page for this (facebook.com/post/create) with the same buttons for both.
|
| Before Post is pressed the worker checks, and stops with nothing posted when one is wrong:
|   - the browser is acting as the right one (profile or page)
|   - the whole caption is in the box
|   - "Post audience" says Public
|   - "Boost post" is off (it costs money). It is never clicked, and neither is "Share to groups".
|
*/

import { FACEBOOK_LIMIT_ERROR, isFacebookLimitText } from "../../dailyLimit.mjs";
import { assertActingAsPage, assertActingAsProfile, currentIdentity, pageSettings, switchToPage } from "./actingAs.mjs";
import { getFacebookBrowserPage, getPattyBrowserPage } from "./browser.mjs";
import { fillGroupComposer } from "./groupComposer.mjs";
import { cleanupTemporaryPhotos, downloadPropertyPhotos, normalizeImageUrls, waitForPhotoUploadReady } from "./groupPost.mjs";
import { plainText, searchTextOf } from "./postLink.mjs";

const PROFILE_URL = "https://www.facebook.com/me";
const OPEN_BOX = /^\s*what['’]s on your mind/i;
const ADD_PHOTOS = /^\s*(add photos or videos|add photos\/videos|photo\/video)/i;
const ERROR_TEXT = /(something went wrong|could(n['’]t| not) (be )?post(ed)?|post failed|can['’]t be posted|unable to post)/i;

async function firstVisible(locator) {
  const count = await locator.count().catch(() => 0);
  for (let i = 0; i < count; i++) {
    const element = locator.nth(i);
    if (await element.isVisible().catch(() => false)) return element;
  }
  return null;
}

async function waitFor(page, check, timeoutMs, pollMs = 500) {
  const deadline = Date.now() + timeoutMs;
  for (;;) {
    const found = await check();
    if (found || Date.now() >= deadline) return found || null;
    await page.waitForTimeout(pollMs);
  }
}

/** The open "What's on your mind?" text box (never a comment box), or null. */
export const findTimelineEditor = (page) =>
  firstVisible(page.locator('[contenteditable="true"][aria-label^="What\'s on your mind" i], [contenteditable="true"][aria-label^="What’s on your mind" i], [contenteditable="true"][aria-placeholder^="What\'s on your mind" i], [contenteditable="true"][aria-placeholder^="What’s on your mind" i]'));

/** Click "What's on your mind?" (again when the click is lost) until the text box is open. */
export async function openTimelineComposer(page, { timeoutMs = 45000, clickAgainMs = 7000, pollMs = 500 } = {}) {
  let lastClick = 0;
  return waitFor(
    page,
    async () => {
      const editor = await findTimelineEditor(page);
      if (editor) return editor;
      if (Date.now() - lastClick >= clickAgainMs && !page.url().includes("/post/create")) {
        const box = await firstVisible(page.getByRole("button", { name: OPEN_BOX }));
        if (box) {
          lastClick = Date.now();
          await box.click({ timeout: 5000 }).catch(() => {});
        }
      }
      return null;
    },
    timeoutMs,
    pollMs
  );
}

/** Put the photos in, in order. */
async function addPhotos(page, files) {
  const button = await waitFor(page, () => composerButton(page, ADD_PHOTOS), 15000);
  if (!button) throw new Error('Could not find "Add photos or videos". Nothing was posted.');
  const chooser = page.waitForEvent("filechooser", { timeout: 15000 });
  chooser.catch(() => {}); // a failed click is reported below
  await button.click();
  await (await chooser).setFiles(files);
  console.log(`${files.length} photo(s) chosen.`);
  await waitForPhotoUploadReady(page);
}

/** A button of the open "Create post" window (the page behind it has buttons with the same names). */
async function composerButton(page, name) {
  const dialogs = page.getByRole("dialog");
  for (let i = (await dialogs.count().catch(() => 0)) - 1; i >= 0; i--) {
    const dialog = dialogs.nth(i);
    if (!(await dialog.isVisible().catch(() => false))) continue;
    const found = await firstVisible(dialog.getByRole("button", { name }));
    if (found) return found;
  }
  return page.url().includes("/post/create") ? firstVisible(page.getByRole("button", { name })) : null;
}

/** What is wrong with the open post, in plain words, or null when it may go out. */
export async function problemBeforePosting(page, message, { mustBePublic = true } = {}) {
  const editor = await findTimelineEditor(page);
  const typed = editor ? plainText(await editor.innerText().catch(() => "")) : "";
  if (!typed || typed !== plainText(message)) return "The caption did not go into the post box completely.";

  const audience = await composerButton(page, /^\s*(post audience|edit privacy)/i);
  const audienceText = audience ? `${(await audience.getAttribute("aria-label")) ?? ""} ${await audience.innerText().catch(() => "")}` : "";
  if (audience ? !/\bpublic\b/i.test(audienceText) : mustBePublic) {
    return 'The post audience is not "Public". Open Create post on Facebook once, set Post audience to Public, then send it again.';
  }

  const boost = page.getByRole("switch", { name: /^\s*boost post/i });
  for (let i = 0; i < (await boost.count()); i++) {
    if ((await boost.nth(i).getAttribute("aria-checked")) === "true") return '"Boost post" is switched on, and that costs money. Switch it off on Facebook, then send it again.';
  }
  return null;
}

/** The ready Post button, going through "Next" when Facebook shows that first. */
async function readyPostButton(page, timeoutMs = 60000) {
  return waitFor(
    page,
    async () => {
      const post = await composerButton(page, /^\s*post\s*$/i);
      if (post) return (await post.getAttribute("aria-disabled")) === "true" || (await post.isDisabled().catch(() => false)) ? null : post;
      const next = await composerButton(page, /^\s*next\s*$/i);
      if (next && (await next.getAttribute("aria-disabled")) !== "true") await next.click({ timeout: 5000 }).catch(() => {});
      return null;
    },
    timeoutMs
  );
}

/** After Post: "closed" (Facebook took it), "limited", "error", or "open" (the box never closed). */
export async function waitForComposerToClose(page, message, { timeoutMs = 90000, pollMs = 1000 } = {}) {
  const ownWords = ERROR_TEXT.test(message); // the caption itself holds such words: do not read them as an error
  const state = await waitFor(
    page,
    async () => {
      const text = await page.locator("body").innerText().catch(() => "");
      if (isFacebookLimitText(text)) return "limited";
      if (!ownWords && ERROR_TEXT.test(text)) return "error";
      return !page.url().includes("/post/create") && !(await findTimelineEditor(page)) ? "closed" : null;
    },
    timeoutMs,
    pollMs
  );
  return state ?? "open";
}

/** Is our caption showing on this wall? { seen, link } (the link is a bonus and often missing). */
async function lookForPost(page, message) {
  const needle = searchTextOf(message);
  if (!needle) return { seen: false, link: null };
  return page
    .evaluate((wanted) => {
      const plain = (t) => String(t ?? "").normalize("NFKC").toLowerCase().replace(/[^\p{L}\p{N}]/gu, "");
      if (!plain(document.body.innerText).includes(wanted)) return { seen: false, link: null };
      const isPost = (a) => /\/posts\/|story_fbid=|\/permalink\.php/.test(a.href) && !/comment_id=/.test(a.href);
      for (const a of [...document.querySelectorAll("a[href]")].filter(isPost)) {
        let card = a;
        for (let i = 0; i < 20 && card && card !== document.body; i++, card = card.parentElement) {
          const text = card.innerText || "";
          if (text.length > 6000) break;
          if (plain(text).includes(wanted)) return { seen: true, link: a.href.split("&__")[0].split("?__")[0] };
        }
      }
      return { seen: true, link: null };
    }, needle)
    .catch(() => ({ seen: false, link: null }));
}

/** Woody: signed in, and as the profile. */
async function assertSignedInAsProfile(page) {
  if (!(await currentIdentity(page)).loggedIn) throw new Error("Woody is not logged in to Facebook, so nothing was posted. Sign in to Facebook in his browser, then send it again.");
  await assertActingAsProfile(page);
}

/** Fill the post completely and check it, without pressing Post. Returns the ready Post button. */
export async function prepareTimelinePost(page, { home, message, files, assertIdentity, mustBePublic }) {
  await page.goto(home, { waitUntil: "domcontentloaded", timeout: 45000 });
  await page.waitForTimeout(3000);
  if (/\/(login|checkpoint)/.test(page.url())) throw new Error("Facebook asks for a login in the worker's browser. Sign in there, then send it again. Nothing was posted.");
  await assertIdentity(page);

  const before = await lookForPost(page, message);

  const editor = await openTimelineComposer(page);
  if (!editor) throw new Error('"What\'s on your mind?" did not open (waited up to 45 seconds). Nothing was posted.');
  console.log("Create post is open.");

  if (files.length > 0) await addPhotos(page, files);
  await fillGroupComposer((await findTimelineEditor(page)) ?? editor, message);
  await page.waitForTimeout(1500);
  // Facebook offers "Add link to WhatsApp" under the phone number: a click on the heading closes that.
  await (await firstVisible(page.getByText("Create post", { exact: true })))?.click({ timeout: 3000 }).catch(() => {});
  await page.waitForTimeout(500);

  const problem = await problemBeforePosting(page, message, { mustBePublic });
  if (problem) throw new Error(`${problem} Nothing was posted.`);

  const button = await readyPostButton(page);
  if (!button) throw new Error("The Post button did not become ready (the photos may still be uploading). Nothing was posted.");
  await assertIdentity(page); // last look: never press Post as the wrong one
  return { button, seenBefore: before.seen };
}

export async function handleTimelinePost(job, { asPage = false } = {}) {
  const payload = job?.payload ?? {};
  const message = String(payload.message ?? "").trim();
  const imageUrls = normalizeImageUrls(payload);
  if (!message) throw new Error("This post has no caption. Nothing was posted.");

  const where = asPage ? pageSettings().name : "your profile";
  console.log(`POST ON ${where.toUpperCase()} (job ${job.id}, ${imageUrls.length} photo(s))`);

  let directory = null;
  try {
    const downloaded = await downloadPropertyPhotos(imageUrls, job.id);
    directory = downloaded.directory;

    const page = asPage ? await getPattyBrowserPage() : await getFacebookBrowserPage();
    if (asPage) await switchToPage(page);
    const home = asPage ? pageSettings().url : PROFILE_URL;

    const { button, seenBefore } = await prepareTimelinePost(page, {
      home,
      message,
      files: downloaded.files,
      assertIdentity: asPage ? assertActingAsPage : assertSignedInAsProfile,
      mustBePublic: !asPage,
    });

    await button.click();
    console.log("Post pressed. Waiting for Facebook...");

    const state = await waitForComposerToClose(page, message);
    if (state === "limited") throw new Error(FACEBOOK_LIMIT_ERROR);

    // The real proof: the caption is on the wall now and was not there before.
    await page.goto(home, { waitUntil: "domcontentloaded", timeout: 45000 }).catch(() => {});
    let found = { seen: false, link: null };
    await waitFor(
      page,
      async () => {
        found = await lookForPost(page, message);
        if (!found.seen) await page.mouse.wheel(0, 700).catch(() => {});
        return found.seen;
      },
      25000,
      2000
    );

    const posted = found.seen && !seenBefore;
    if (!posted && state !== "closed") {
      throw new Error(`Facebook did not confirm the post on ${where}. Look there first before sending it again, so it does not go out twice.`);
    }
    console.log(posted ? `✅ Posted on ${where}.` : `⚠ Post pressed, but it could not be seen on ${where} yet.`);

    return {
      success: true,
      status: posted ? "posted" : "review",
      message: posted ? `Posted on ${where}.` : `Facebook took the post, but it could not be seen on ${where} yet. Please look there.`,
      post_url: posted ? found.link : null,
      photoCount: imageUrls.length,
    };
  } finally {
    await cleanupTemporaryPhotos(directory);
  }
}

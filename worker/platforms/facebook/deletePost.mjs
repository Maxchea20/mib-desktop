import { getFacebookBrowserPage, getPattyBrowserPage } from "./browser.mjs";
import { assertActingAsPage, assertActingAsProfile, switchToPage } from "./actingAs.mjs";
import { waitForFacebookLogin } from "./login.mjs";
import { keepReason, readEngagement } from "./postEngagement.mjs";
import { isDeletablePostLink, looksDeleted, postIdOf } from "./postLink.mjs";

/*
|--------------------------------------------------------------------------
| DELETE ONE OLD FACEBOOK GROUP POST
|--------------------------------------------------------------------------
|
| MIB sends this job (facebook_delete_post) only after you tick the post and press Delete.
| It opens the saved post link and reads its likes and comments: a post with any is kept. Then it opens the post's "..." menu, chooses Delete (or Move to
| trash), confirms, then checks the post is really gone. If any step cannot be done, the job
| fails with a plain message and nothing else is touched. It only ever opens a group post link.
|
*/

const NAV_TIMEOUT = 45000;

const POST_MENU = '[aria-label*="ctions for this post" i]';
const DELETE_ITEM = /^(delete post|move to trash|delete)$/i;

/**
 * The "..." button of exactly this post, or null. Facebook opens a post in a window ON TOP of
 * other posts, which can be yours too, so a button only counts when the window it is in carries this post's number.
 */
export async function findPostMenu(page, postId, { timeoutMs = 45000 } = {}) {
  const deadline = Date.now() + timeoutMs;
  while (Date.now() < deadline) {
    const buttons = page.locator(`[role="dialog"] ${POST_MENU}`);
    const count = await buttons.count().catch(() => 0);
    for (let i = 0; i < count; i++) {
      const button = buttons.nth(i);
      const right = await button
        .evaluate((el, id) => new RegExp(`(^|\\D)${id}(\\D|$)`).test(el.closest('[role="dialog"]').innerHTML), postId)
        .catch(() => false);
      if (right && (await button.isVisible().catch(() => false))) return button;
    }
    await page.waitForTimeout(500);
  }
  return null;
}

/**
 * Open the menu and return its Delete choice, or null.
 * The menu can take several seconds to fill, and a second click would close it again. So it clicks
 * again only while the button itself says the menu is closed (a too early click is ignored by Facebook).
 */
export async function openDeleteChoice(page, menuButton, { timeoutMs = 45000, clickAgainMs = 3000, settleMs = 3000 } = {}) {
  const items = page.locator('[role="menuitem"]:visible');
  const item = page.getByRole("menuitem", { name: DELETE_ITEM }).first();
  const deadline = Date.now() + timeoutMs;
  let lastClick = 0;
  let filledAt = 0;

  while (Date.now() < deadline) {
    if (await item.isVisible().catch(() => false)) return item;

    if ((await items.count().catch(() => 0)) > 0) {
      // The menu is showing its choices and Delete is not one of them.
      filledAt ||= Date.now();
      if (Date.now() - filledAt >= settleMs) return null;
    } else {
      filledAt = 0;
      const open = (await menuButton.getAttribute("aria-expanded", { timeout: 2000 }).catch(() => null)) === "true";
      if (!open && Date.now() - lastClick >= clickAgainMs) {
        await menuButton.click({ timeout: 5000 }).catch(() => {});
        lastClick = Date.now();
      }
    }
    await page.waitForTimeout(300);
  }
  return null;
}

const CONFIRM_BUTTON = /^(delete|delete post|move to trash|remove)$/i;
/** Plain words that only mean "yes, delete" when the window itself asks about deleting. */
const CONFIRM_PLAIN = /^(confirm|yes|ok|continue)$/i;
const ASKS_DELETE = /delet|trash|remov/i;

/**
 * Press the button that confirms the delete. Returns { pressed, seen }: seen is the buttons of the small windows, for the error message.
 * A window that holds a post's own "..." button is the post itself, not the question, so nothing is pressed there.
 * A post still waiting for approval may have a differently worded question, or none at all.
 */
export async function confirmDelete(page, { timeoutMs = 24000 } = {}) {
  const windows = page.locator('[role="dialog"]:visible, [role="alertdialog"]:visible');
  const deadline = Date.now() + timeoutMs;
  let seen = [];
  while (Date.now() < deadline) {
    const now = [];
    const count = await windows.count().catch(() => 0);
    for (let i = count - 1; i >= 0; i--) {
      const box = windows.nth(i);
      if ((await box.locator(POST_MENU).count().catch(() => 1)) > 0) continue;
      const asksDelete = ASKS_DELETE.test(await box.innerText({ timeout: 2000 }).catch(() => ""));
      const buttons = box.locator('[role="button"]:visible, button:visible');
      const total = Math.min(await buttons.count().catch(() => 0), 20);
      for (let b = 0; b < total; b++) {
        const button = buttons.nth(b);
        const name = await button.evaluate((el) => (el.getAttribute("aria-label") || el.innerText || "").trim(), null, { timeout: 2000 }).catch(() => "");
        if (!name) continue;
        now.push(name.slice(0, 40));
        if (CONFIRM_BUTTON.test(name) || (asksDelete && CONFIRM_PLAIN.test(name))) {
          if (await button.click({ timeout: 5000 }).then(() => true, () => false)) return { pressed: true, seen: now };
        }
      }
    }
    if (now.length) seen = now;
    await page.waitForTimeout(500);
  }
  return { pressed: false, seen };
}

export async function handleFacebookDeletePost(job, { asPage = false } = {}) {
  const payload = job?.payload ?? {};
  const postUrl = String(payload.post_url ?? "").trim();

  if (!isDeletablePostLink(postUrl)) {
    throw new Error("Delete job has no valid Facebook group post link, so nothing was touched.");
  }

  console.log("");
  console.log("=================================");
  console.log("FACEBOOK DELETE OLD POST");
  console.log("=================================");
  console.log("Post:", postUrl);

  const page = asPage ? await getPattyBrowserPage() : await getFacebookBrowserPage();
  if (asPage) await switchToPage(page);

  await page.goto(postUrl, { waitUntil: "domcontentloaded", timeout: NAV_TIMEOUT });
  await page.waitForTimeout(3500);
  await waitForFacebookLogin(page);
  await (asPage ? assertActingAsPage : assertActingAsProfile)(page);

  const before = await page.locator("body").innerText().catch(() => "");
  if (looksDeleted(before)) {
    console.log("Post is already gone on Facebook.");
    return { success: true, status: "removed", message: "The post was already gone from Facebook.", post_url: postUrl, already_gone: true };
  }

  // Only a post with no comments and no likes from other people is deleted. When the numbers cannot be read, it stays.
  const engagement = await readEngagement(page, postIdOf(postUrl));
  if (!engagement) {
    throw new Error("Could not read this post's likes and comments, so it was not deleted.");
  }
  if (engagement.pending) console.log("This post is still waiting for the group admin's approval, so nobody else has seen it.");
  const kept = keepReason(engagement);
  if (kept) {
    console.log(kept);
    return { success: true, status: "kept", message: kept, post_url: postUrl, ...engagement };
  }

  const menuButton = await findPostMenu(page, postIdOf(postUrl));
  if (!menuButton) {
    throw new Error("Could not open this exact post, so nothing was deleted. The post may not be yours, or Facebook changed the page layout.");
  }

  const deleteChoice = await openDeleteChoice(page, menuButton);
  if (!deleteChoice) {
    throw new Error("The post menu has no Delete option for this post, so it was not deleted.");
  }
  await deleteChoice.click({ timeout: 5000 });

  const confirm = await confirmDelete(page);
  if (!confirm.pressed) console.log("No confirm button found. Checking whether the post is gone anyway. Buttons seen:", confirm.seen.join(" | ") || "none");

  // Verify: load the link again; a deleted post says its content is not available.
  await page.waitForTimeout(4000);
  let gone = false;
  for (let attempt = 0; attempt < 3 && !gone; attempt++) {
    try {
      await page.goto(postUrl, { waitUntil: "domcontentloaded", timeout: NAV_TIMEOUT });
      await page.waitForTimeout(3000);
      gone = looksDeleted(await page.locator("body").innerText().catch(() => ""));
    } catch {
      // try again
    }
  }

  if (!gone && !confirm.pressed) {
    const seen = confirm.seen.length ? ` Buttons shown: ${confirm.seen.slice(0, 8).join(", ")}.` : " No question was shown.";
    throw new Error(`Chose Delete but could not press the confirm button, so the post is still there.${seen}`);
  }
  if (!gone) {
    throw new Error("Pressed Delete, but the post link still opens. Check the post on Facebook by hand.");
  }

  console.log("✅ Post deleted on Facebook.");
  return { success: true, status: "removed", message: "Post deleted from Facebook.", post_url: postUrl };
}

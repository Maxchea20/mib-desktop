import { getFacebookBrowserPage, getPattyBrowserPage } from "./browser.mjs";
import { assertActingAsPage, assertActingAsProfile, switchToPage } from "./actingAs.mjs";
import { waitForFacebookLogin } from "./login.mjs";
import { isDeletablePostLink, looksDeleted } from "./postLink.mjs";

/*
|--------------------------------------------------------------------------
| DELETE ONE OLD FACEBOOK GROUP POST
|--------------------------------------------------------------------------
|
| MIB sends this job (facebook_delete_post) only after you tick the post and press Delete.
| It opens the saved post link, opens the post's "..." menu, chooses Delete (or Move to
| trash), confirms, then checks the post is really gone. If any step cannot be done, the job
| fails with a plain message and nothing else is touched. It only ever opens a group post link.
|
*/

const NAV_TIMEOUT = 30000;

async function clickFirst(locators, timeout = 8000) {
  for (const locator of locators) {
    try {
      const target = locator.first();
      await target.waitFor({ state: "visible", timeout });
      await target.click({ timeout: 5000 });
      return true;
    } catch {
      // try the next way of finding it
    }
  }
  return false;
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

  const article = page.locator('[role="article"]').first();

  const menuOpened = await clickFirst([
    article.locator('[aria-label="Actions for this post"]'),
    article.locator('[aria-label="More"]'),
    page.locator('[aria-label="Actions for this post"]'),
    page.locator('div[role="button"][aria-label*="ctions for this post" i]'),
  ]);
  if (!menuOpened) {
    throw new Error("Could not find the post's ... menu. The post may not be yours, or Facebook changed the page layout.");
  }

  const deleteChosen = await clickFirst([
    page.getByRole("menuitem", { name: /^(delete post|move to trash|delete)$/i }),
    page.locator('[role="menuitem"]', { hasText: /^(delete post|move to trash|delete)$/i }),
  ]);
  if (!deleteChosen) {
    throw new Error("The post menu has no Delete option for this post, so it was not deleted.");
  }

  const confirmed = await clickFirst([
    page.locator('[role="dialog"]').getByRole("button", { name: /^(delete|move to trash|remove)$/i }),
    page.locator('[role="dialog"] [aria-label="Delete"]'),
    page.locator('[role="dialog"] [aria-label="Move to trash"]'),
  ]);
  if (!confirmed) {
    throw new Error("Chose Delete but could not press the confirm button, so the post may still be there.");
  }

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

  if (!gone) {
    throw new Error("Pressed Delete, but the post link still opens. Check the post on Facebook by hand.");
  }

  console.log("✅ Post deleted on Facebook.");
  return { success: true, status: "removed", message: "Post deleted from Facebook.", post_url: postUrl };
}

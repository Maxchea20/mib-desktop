/*
|--------------------------------------------------------------------------
| WHO IS THIS BROWSER ACTING AS? (Woody = the profile, Patty = the page)
|--------------------------------------------------------------------------
|
| Facebook keeps "acting as" separately in each browser, in a cookie called i_user:
|   no i_user            -> the browser acts as the personal profile
|   i_user = a page's id -> the browser acts as that page
|
| So Woody and Patty, with a browser folder each, never change each other. These checks run
| before every post and again just before Post is pressed: a wrong identity stops the job
| and nothing is posted. Cookie values are only compared, never logged.
|
*/

import fs from "node:fs";
import path from "node:path";
import os from "node:os";

/** The page Patty posts as. Can be changed in .env. */
export function pageSettings(env = process.env) {
  return {
    id: String(env.MIB_PAGE_ID || "100063525612128").trim(),
    name: String(env.MIB_PAGE_NAME || "Maxchea Property").trim(),
    url: String(env.MIB_PAGE_URL || "https://www.facebook.com/maxcheapropertyiph").trim(),
  };
}

export const PATTY_LOGIN_HELP = 'Run "npm run patty:login" in the mib-desktop folder.';

/** { loggedIn, pageId } from Facebook's cookies. pageId is null when acting as the profile. */
export function identityFromCookies(cookies) {
  const value = (name) => (cookies ?? []).find((c) => c.name === name)?.value || null;
  return { loggedIn: Boolean(value("c_user")), pageId: value("i_user") };
}

export async function currentIdentity(page) {
  return identityFromCookies(await page.context().cookies("https://www.facebook.com"));
}

/** Woody: must be the personal profile. */
export async function assertActingAsProfile(page) {
  const { pageId } = await currentIdentity(page);
  if (pageId) {
    throw new Error("Woody's browser is switched to a page, so nothing was posted. Woody only posts as your profile: switch his browser back to your profile.");
  }
}

/** Patty: must be the page. */
export async function assertActingAsPage(page, settings = pageSettings()) {
  const { loggedIn, pageId } = await currentIdentity(page);
  if (!loggedIn) throw new Error(`Patty is not logged in to Facebook, so nothing was posted. ${PATTY_LOGIN_HELP}`);
  if (pageId !== settings.id) throw new Error(`Patty is not acting as ${settings.name}, so nothing was posted. ${PATTY_LOGIN_HELP}`);
}

/** Switch Patty's browser to the page when it is not on it yet. Throws when it cannot. */
export async function switchToPage(page, settings = pageSettings(), { waitMs = 45000 } = {}) {
  const before = await currentIdentity(page);
  if (before.loggedIn && before.pageId === settings.id) return;
  if (!before.loggedIn) throw new Error(`Patty is not logged in to Facebook, so nothing was posted. ${PATTY_LOGIN_HELP}`);

  console.log(`Switching Patty to the page ${settings.name}...`);
  await page.goto(settings.url, { waitUntil: "domcontentloaded", timeout: 45000 });

  const button = page.getByRole("button", { name: /^switch( now)?$/i }).first();
  const seen = await button.waitFor({ state: "visible", timeout: waitMs }).then(() => true, () => false);
  if (seen) {
    await button.click();
    const deadline = Date.now() + waitMs;
    while (Date.now() < deadline) {
      if ((await currentIdentity(page)).pageId === settings.id) break;
      await page.waitForTimeout(500);
    }
    await page.waitForTimeout(3000); // Facebook reloads the page after switching
  }

  await assertActingAsPage(page, settings);
  console.log(`✅ Patty is acting as ${settings.name}.`);
}

/* ------------------------------------------------ has Patty been set up? */

export const pattyReadyFile = (home = os.homedir()) => path.join(home, "MIB", "patty-ready.json");

/** True once "npm run patty:login" has finished. Until then the app does not start Patty. */
export function pattyIsReady(file = pattyReadyFile()) {
  return fs.existsSync(file);
}

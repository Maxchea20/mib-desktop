import { launchPersistentContextSafe } from "../../profileLaunch.mjs";
import { browserChannelOption } from "../../browserChannel.mjs";
import { PAGE_WORKER, profileDirFor } from "../../identity.mjs";
import path from "node:path";
import os from "node:os";
import fs from "node:fs";

const DEFAULT_PROFILE_DIR = path.join(
  os.homedir(),
  "MIB",
  "facebook-profile"
);

const FACEBOOK_PROFILE_DIR =
  process.env.FACEBOOK_PROFILE_DIR ||
  DEFAULT_PROFILE_DIR;

const NAVIGATION_TIMEOUT = Number(
  process.env.FACEBOOK_NAVIGATION_TIMEOUT ||
    30000
);

const ACTION_TIMEOUT = Number(
  process.env.FACEBOOK_ACTION_TIMEOUT ||
    15000
);

/**
 * One Facebook browser with its own folder, so its own login and its own "acting as" choice.
 * Woody and Patty each have one, and both can be open at the same time.
 */
export function createFacebookBrowser(profileDir) {
  let browserContext = null;
  let browserPage = null;

  async function getPage() {
    fs.mkdirSync(profileDir, { recursive: true });

    if (browserContext && browserPage && !browserPage.isClosed()) {
      return browserPage;
    }

    console.log("");
    console.log("=================================");
    console.log("STARTING FACEBOOK BROWSER");
    console.log("=================================");
    console.log("Profile:", profileDir);

    browserContext = await launchPersistentContextSafe(profileDir, {
      ...browserChannelOption(),
      headless: false,
      viewport: { width: 1440, height: 900 },
      locale: "en-US",
      args: ["--disable-blink-features=AutomationControlled"],
    });

    browserContext.setDefaultTimeout(ACTION_TIMEOUT);
    browserContext.setDefaultNavigationTimeout(NAVIGATION_TIMEOUT);

    browserPage = browserContext.pages()[0] ?? (await browserContext.newPage());

    return browserPage;
  }

  async function close() {
    if (browserContext) {
      try {
        await browserContext.close();
      } catch (error) {
        console.error("Facebook browser close error:", error);
      }
    }

    browserContext = null;
    browserPage = null;
  }

  return { getPage, close, profileDir };
}

/** Woody's browser: your personal profile. */
const profileBrowser = createFacebookBrowser(FACEBOOK_PROFILE_DIR);
/** Patty's browser: your page. Never Woody's folder, whatever .env says. */
const pageBrowser = createFacebookBrowser(profileDirFor(PAGE_WORKER));

export const getFacebookBrowserPage = () => profileBrowser.getPage();
export const closeFacebookBrowser = () => profileBrowser.close();
export const getPattyBrowserPage = () => pageBrowser.getPage();
export const closePattyBrowser = () => pageBrowser.close();

export function getFacebookProfileDir() {
  return FACEBOOK_PROFILE_DIR;
}

export function getFacebookTimeouts() {
  return {
    navigation: NAVIGATION_TIMEOUT,
    action: ACTION_TIMEOUT,
  };
}

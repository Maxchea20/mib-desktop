// Teach Patty to log in. Run once:   npm run patty:login
//
// Opens Patty's own browser. YOU log in there (this script never sees or types your password).
// Then it switches that browser to your page, checks it, and marks Patty as ready.
// Woody's browser is a different folder and is not touched.
import "dotenv/config";
import fs from "node:fs";
import { profileDirFor, PAGE_WORKER } from "./identity.mjs";
import { createFacebookBrowser } from "./platforms/facebook/browser.mjs";
import { currentIdentity, pageSettings, pattyReadyFile, switchToPage } from "./platforms/facebook/actingAs.mjs";

const LOGIN_WAIT_MS = 10 * 60_000;
const settings = pageSettings();
const browser = createFacebookBrowser(profileDirFor(PAGE_WORKER));

try {
  const page = await browser.getPage();
  await page.goto("https://www.facebook.com/", { waitUntil: "domcontentloaded", timeout: 45000 });

  if (!(await currentIdentity(page)).loggedIn) {
    console.log("\nPlease log in to Facebook in the window that opened (your own account, not the page).");
    console.log("You have 10 minutes. Enter any code Facebook asks for there too.\n");
    const deadline = Date.now() + LOGIN_WAIT_MS;
    while (!(await currentIdentity(page)).loggedIn) {
      if (Date.now() > deadline) throw new Error("Nobody logged in within 10 minutes. Run it again when you are ready.");
      await page.waitForTimeout(2000);
    }
    // Let Facebook finish any "trust this browser" step before moving on.
    const settle = Date.now() + LOGIN_WAIT_MS;
    while (/checkpoint|two_step|two_factor|login/i.test(new URL(page.url()).pathname) && Date.now() < settle) {
      await page.waitForTimeout(2000);
    }
    await page.waitForTimeout(4000);
  }

  await switchToPage(page, settings);
  fs.writeFileSync(pattyReadyFile(), JSON.stringify({ page: settings.name, readyAt: new Date().toISOString() }, null, 2));
  console.log(`\n✅ Patty is ready. She will post only as ${settings.name}. Close MIB Desktop and open it again to start her.\n`);
} catch (error) {
  console.error(`\n❌ ${error instanceof Error ? error.message : error}\n`);
  process.exitCode = 1;
} finally {
  await browser.close();
}

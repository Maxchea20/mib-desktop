/*
| iProperty shows new users tips ("StaticTooltip") whose see-through cover lies over the menu, so a click on
| a link never lands. Only the tip's own closing button is pressed; then the link's own address is opened.
*/
const TIP = '[class*="StaticTooltip"]';
const CLOSE_WORDS = /^(got it!?|ok(ay)?|close|dismiss|skip|×|x)$/i;

/** The link's full address, only when it stays on the same site as the page. Otherwise null. */
export function sameSiteAddress(href, pageUrl) {
  if (!href || href.startsWith("#")) return null;
  try {
    const target = new URL(href, pageUrl);
    return target.protocol.startsWith("http") && target.origin === new URL(pageUrl).origin ? target.href : null;
  } catch {
    return null;
  }
}

async function closeTip(page) {
  const buttons = page.locator(TIP).locator('button, [role="button"]').filter({ hasText: CLOSE_WORDS });
  const count = await buttons.count().catch(() => 0);
  for (let i = 0; i < count; i++) {
    const button = buttons.nth(i);
    if (!(await button.isVisible().catch(() => false))) continue;
    if (await button.click({ timeout: 3000 }).then(() => true, () => false)) {
      console.log("Closed an iProperty tip.");
      return true;
    }
  }
  return false;
}

/** Click a link or button. When something covers it: close the tip and click again, or open the link's address. */
export async function openLink(page, element, name, { clickTimeout = 6000 } = {}) {
  let failure;
  for (let attempt = 0; attempt < 2; attempt++) {
    try {
      await element.click({ timeout: clickTimeout });
      return "clicked";
    } catch (error) {
      failure = error;
      if (attempt > 0 || !(await closeTip(page))) break;
    }
  }

  const href = await element
    .evaluate((el) => el.closest("a")?.getAttribute("href") ?? el.querySelector("a")?.getAttribute("href") ?? null, null, { timeout: 3000 })
    .catch(() => null);
  const address = sameSiteAddress(href, page.url());
  if (!address) throw failure;

  console.log(`${name} is covered by something. Opening its page directly: ${address}`);
  await page.goto(address, { waitUntil: "domcontentloaded" });
  return "opened";
}

/*
|--------------------------------------------------------------------------
| FACEBOOK POST LINKS (pure helpers are unit-tested; the page reading is not)
|--------------------------------------------------------------------------
|
| After a post goes out, the worker looks for the post's own link so MIB can open it
| again later (to delete it after two weeks). The link is optional: if it cannot be
| found (for example the group holds the post for admin approval), the post is still
| recorded, just without a link, and MIB will never try to delete it.
|
*/

/** A real post link: facebook.com/groups/<group>/posts/<id> or /permalink/<id>. */
// The post id is digits (older links) or "pfbid..." letters+digits (what Facebook uses now).
const POST_LINK = /^https?:\/\/(?:www\.|m\.|web\.)?facebook\.com\/groups\/([^/?#]+)\/(?:posts|permalink)\/(\d+|pfbid[A-Za-z0-9]+)/i;

/** The clean, canonical link for a post href, or null when it is not a group post link. */
export function cleanPostLink(href) {
  const m = POST_LINK.exec(String(href ?? "").trim());
  return m ? `https://www.facebook.com/groups/${m[1]}/posts/${m[2]}/` : null;
}

/** The group name/id in a group link (facebook.com/groups/<this>), or "". */
function groupKey(groupUrl) {
  const m = /facebook\.com\/groups\/([^/?#\s]+)/i.exec(String(groupUrl ?? ""));
  return m ? decodeURIComponent(m[1]).toLowerCase() : "";
}

/**
 * The first usable post link in these hrefs. When the group link is known, a link into
 * another group is ignored (it could belong to a shared post inside the feed).
 */
export function pickPostLink(hrefs, groupUrl = "") {
  const want = groupKey(groupUrl);
  let fallback = null;
  for (const href of hrefs ?? []) {
    const link = cleanPostLink(href);
    if (!link) continue;
    const got = decodeURIComponent(/groups\/([^/]+)/.exec(link)[1]).toLowerCase();
    if (!want || got === want) return link;
    // The group link may use its name (facebook.com/groups/ipoh.property) while the post link uses
    // the group's number. They cannot be compared then, so keep the link as a second choice.
    if (!/^\d+$/.test(want) && /^\d+$/.test(got) && !fallback) fallback = link;
  }
  return fallback;
}

/** The first line of the message that has real words in it: used to find our own post on the page. */
export function searchTextOf(message, maxLength = 40) {
  const line = String(message ?? "")
    .split(/\r?\n/)
    .map((l) => l.trim())
    .find((l) => l.replace(/[^\p{L}\p{N}]/gu, "").length >= 6);
  return (line ?? "").slice(0, maxLength).trim();
}

/** True for a link the worker may delete: a group post link only (never a profile, page or group home). */
export function isDeletablePostLink(url) {
  return cleanPostLink(url) !== null;
}

/** What the links on the page look like, with ids masked, so a failure can be diagnosed from the log. */
export function describeHrefs(hrefs, max = 6) {
  const shapes = new Set();
  for (const href of hrefs ?? []) {
    let u;
    try { u = new URL(String(href)); } catch { continue; }
    if (!/facebook\.com$/i.test(u.hostname)) continue;
    const path = u.pathname
      .replace(/pfbid[A-Za-z0-9]+/g, "pfbid#")
      .replace(/\d{5,}/g, "#")
      .replace(/^\/groups\/[^/]+/, "/groups/G");
    shapes.add(path + (u.search ? "?" + [...u.searchParams.keys()].slice(0, 3).join("&") : ""));
    if (shapes.size >= max) break;
  }
  return [...shapes];
}

/** A short "time ago" link text such as "Just now", "2m", "1 hr", "Yesterday". */
const TIME_TEXT = /^(just now|now|\d+\s?(s|sec|secs|m|min|mins|h|hr|hrs|d|w)\b|yesterday)/i;

/**
 * Look for our own just-made post on the open group page and return its link, or null.
 * Facebook only fills in a post's link when the mouse is over its time stamp, so the time
 * stamp is hovered first. Tries the page as it is, then once more after a reload. Never throws.
 */
export async function findNewPostLink(page, message, groupUrl) {
  const needle = searchTextOf(message);
  if (!needle) return null;

  let lastHrefs = [];
  let articleCount = 0;

  const read = async () => {
    try {
      const mine = page.locator('[role="article"]').filter({ hasText: needle });
      articleCount = await mine.count();
      if (articleCount === 0) return [];
      const article = mine.first();
      // Hover each time-looking link so Facebook writes the real address into it.
      const links = article.locator("a[href]");
      const total = Math.min(await links.count(), 40);
      for (let i = 0; i < total; i++) {
        const link = links.nth(i);
        const text = ((await link.innerText({ timeout: 500 }).catch(() => "")) || "").trim();
        if (text && text.length <= 14 && TIME_TEXT.test(text)) {
          await link.hover({ timeout: 1500 }).catch(() => {});
          await page.waitForTimeout(250).catch(() => {});
        }
      }
      const hrefs = await article.locator("a[href]").evaluateAll((els) => els.map((e) => e.href));
      lastHrefs = hrefs;
      return hrefs;
    } catch {
      return [];
    }
  };

  const log = () => {
    try {
      console.log(`Post link search: ${articleCount} matching post(s) on the page; link shapes seen: ${JSON.stringify(describeHrefs(lastHrefs))}`);
    } catch { /* logging only */ }
  };

  for (let attempt = 0; attempt < 6; attempt++) {
    const link = pickPostLink(await read(), groupUrl);
    if (link) return link;
    await page.waitForTimeout(1500).catch(() => {});
  }

  try {
    await page.reload({ waitUntil: "domcontentloaded", timeout: 30000 });
    await page.waitForTimeout(4000);
    const link = pickPostLink(await read(), groupUrl);
    if (!link) log();
    return link;
  } catch {
    log();
    return null;
  }
}

const GONE_TEXT = /(this content isn't available|this content is no longer available|this page isn't available|content isn't available right now|post (has been|was) (deleted|removed))/i;

/** True when a page's text says the post is gone (used to check a delete worked). */
export function looksDeleted(bodyText) {
  return GONE_TEXT.test(String(bodyText ?? ""));
}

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
const POST_LINK = /^https?:\/\/(?:www\.|m\.|web\.)?facebook\.com\/groups\/([^/?#]+)\/(?:posts|permalink)\/(\d+)/i;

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
  for (const href of hrefs ?? []) {
    const link = cleanPostLink(href);
    if (!link) continue;
    const got = decodeURIComponent(/groups\/([^/]+)/.exec(link)[1]).toLowerCase();
    if (want && got !== want) continue;
    return link;
  }
  return null;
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

/**
 * Look for our own just-made post on the open group page and return its link, or null.
 * Tries the page as it is, then once more after a reload. Never throws.
 */
export async function findNewPostLink(page, message, groupUrl) {
  const needle = searchTextOf(message);
  if (!needle) return null;

  const read = async () => {
    try {
      return await page.evaluate((text) => {
        const articles = Array.from(document.querySelectorAll('[role="article"]'));
        const mine = articles.filter((a) => (a.innerText || "").includes(text));
        const hrefs = [];
        for (const a of mine) for (const link of a.querySelectorAll("a[href]")) hrefs.push(link.href);
        return hrefs;
      }, needle);
    } catch {
      return [];
    }
  };

  for (let attempt = 0; attempt < 6; attempt++) {
    const link = pickPostLink(await read(), groupUrl);
    if (link) return link;
    await page.waitForTimeout(1500).catch(() => {});
  }

  try {
    await page.reload({ waitUntil: "domcontentloaded", timeout: 30000 });
    await page.waitForTimeout(4000);
    return pickPostLink(await read(), groupUrl);
  } catch {
    return null;
  }
}

const GONE_TEXT = /(this content isn't available|this content is no longer available|this page isn't available|content isn't available right now|post (has been|was) (deleted|removed))/i;

/** True when a page's text says the post is gone (used to check a delete worked). */
export function looksDeleted(bodyText) {
  return GONE_TEXT.test(String(bodyText ?? ""));
}

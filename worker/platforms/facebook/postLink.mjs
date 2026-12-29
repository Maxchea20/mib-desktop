/*
|--------------------------------------------------------------------------
| FACEBOOK POST LINKS (unit-tested, the page reading against pretend pages)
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
/** The form Facebook uses in "View in group": facebook.com/groups/<group>/?multi_permalinks=<id>. */
const MULTI_LINK = /^https?:\/\/(?:www\.|m\.|web\.)?facebook\.com\/groups\/([^/?#]+)\/?\?(?:[^#]*&)?multi_permalinks=(\d+)(?:&|#|$)/i;

/** The clean, canonical link for a post href, or null when it is not a group post link. */
export function cleanPostLink(href) {
  const text = String(href ?? "").trim();
  const m = POST_LINK.exec(text) ?? MULTI_LINK.exec(text);
  return m ? `https://www.facebook.com/groups/${m[1]}/posts/${m[2]}/` : null;
}

/** The group name/id in a group link (facebook.com/groups/<this>), or "". */
function groupKey(groupUrl) {
  const m = /facebook\.com\/groups\/([^/?#\s]+)/i.exec(String(groupUrl ?? ""));
  return m ? decodeURIComponent(m[1]).toLowerCase() : "";
}

/** The post's number inside its link, or null. */
export function postIdOf(url) {
  return /\/posts\/(\d+)\//.exec(cleanPostLink(url) ?? "")?.[1] ?? null;
}

/**
 * Only the letters and digits, so the message and what Facebook shows can be compared:
 * Facebook turns emojis into pictures, changes spacing and cuts long posts with "See more".
 */
export const plainText = (text) => String(text ?? "").normalize("NFKC").toLowerCase().replace(/[^\p{L}\p{N}]/gu, "");

/** The start of the message, used to recognise our own post. Null when there is too little to be sure. */
export function searchTextOf(message, maxLength = 30) {
  const text = Array.from(plainText(message)).slice(0, maxLength).join("");
  return text.length >= 6 ? text : null;
}

/** True for a link the worker may delete: a group post link only (never a profile, page or group home). */
export function isDeletablePostLink(url) {
  return cleanPostLink(url) !== null;
}

/** The link of the first (newest) card that shows our message, or null. */
export function linkFromCards(cards, message) {
  const needle = searchTextOf(message);
  if (!needle) return null;
  const mine = (cards ?? []).find((card) => plainText(card.text).includes(needle));
  return mine ? cleanPostLink(mine.href) : null;
}

/**
 * Find our own just-made post and return its link, or null. Never throws.
 * Reads the group's "Your content > Published" page: only this account's posts, newest first,
 * each with a "View in group" link. A post held for approval is not there, so it gets no link.
 */
export async function findNewPostLink(page, message, groupUrl, { attempts = 3, waitMs = 20000 } = {}) {
  const group = groupKey(groupUrl);
  if (!group || !searchTextOf(message)) return null;

  const read = () =>
    page.evaluate(() => {
      const idOf = (a) => new URL(a.href, location.href).searchParams.get("multi_permalinks");
      const links = [...document.querySelectorAll('a[href*="multi_permalinks="]')];
      return links.map((a) => {
        // The card is the largest box around this link that holds no other post's link.
        let card = a;
        while (
          card.parentElement &&
          card.parentElement !== document.body &&
          [...card.parentElement.querySelectorAll('a[href*="multi_permalinks="]')].every((x) => idOf(x) === idOf(a))
        ) {
          card = card.parentElement;
        }
        return { href: a.href, text: card.innerText || "" };
      });
    });

  for (let attempt = 0; attempt < attempts; attempt++) {
    try {
      await page.goto(`https://www.facebook.com/groups/${encodeURIComponent(group)}/my_posted_content`, { waitUntil: "domcontentloaded", timeout: 45000 });
      const deadline = Date.now() + waitMs;
      while (Date.now() < deadline) {
        const cards = await read().catch(() => []);
        const link = linkFromCards(cards, message);
        if (link) return link;
        if (cards.length > 0 && deadline - Date.now() > 4000) {
          // Posts are showing but ours is not among them yet: a short last wait, then reload.
          await page.waitForTimeout(3000);
          const again = linkFromCards(await read().catch(() => []), message);
          if (again) return again;
          break;
        }
        await page.waitForTimeout(1000);
      }
    } catch {
      // try again
    }
  }
  return null;
}

const GONE_TEXT = /(this content isn't available|this content is no longer available|this page isn't available|content isn't available right now|post (has been|was) (deleted|removed))/i;

/** True when a page's text says the post is gone (used to check a delete worked). */
export function looksDeleted(bodyText) {
  return GONE_TEXT.test(String(bodyText ?? ""));
}

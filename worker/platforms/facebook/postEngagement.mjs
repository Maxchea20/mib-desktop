/*
|--------------------------------------------------------------------------
| LIKES AND COMMENTS OF ONE POST (unit-tested)
|--------------------------------------------------------------------------
|
| An old post is only deleted when it is empty: no likes (or other reactions) from other people, and no comments.
| Your own like is not counted: beside the count, Facebook says whether the account that is looking reacted to the post.
| Facebook puts the exact numbers in the page's own data, together with the post's number, so the numbers of
| other posts on the same page are never mistaken for this one's. When they cannot be read, the post is kept.
|
*/

/** { likes, comments } of this post, without your own like, from the page's data (JSON texts), or null when either number is missing. */
export function engagementIn(texts, postId) {
  let likes = null;
  let comments = null;
  const most = (known, value) => (Number.isFinite(value) ? Math.max(known ?? 0, value) : known);

  const walk = (node) => {
    if (!node || typeof node !== "object") return;
    const feedback = node.comet_ufi_summary_and_actions_renderer?.feedback;
    if (feedback && String(feedback.subscription_target_id) === String(postId)) {
      for (const action of feedback.adaptive_ufi_action_renderers ?? []) {
        const own = action?.feedback?.viewer_feedback_reaction_info ? 1 : 0;
        const count = action?.feedback?.reaction_count?.count;
        likes = most(likes, Number.isFinite(count) ? Math.max(0, count - own) : null);
        comments = most(comments, action?.feedback?.comment_rendering_instance?.comments?.total_count);
      }
    }
    for (const child of Object.values(node)) walk(child);
  };

  for (const text of texts ?? []) {
    try {
      walk(JSON.parse(text));
    } catch {
      // not data we can read
    }
  }
  return likes === null || comments === null ? null : { likes, comments };
}

/**
 * True when Facebook marks this post as waiting for the group admin's approval. Nobody else can see such a post,
 * so it has no like or comment buttons and no numbers. The mark must sit inside this post's own data.
 */
export function isPendingIn(texts, postId) {
  let pending = false;
  const walk = (node, owner) => {
    if (pending || !node || typeof node !== "object") return;
    const mine = node.post_id ? String(node.post_id) : owner;
    if (mine === String(postId) && /^Comet\w*Story\w*PendingParticipation/.test(node.__typename ?? "")) pending = true;
    for (const child of Object.values(node)) walk(child, mine);
  };
  for (const text of texts ?? []) {
    try {
      walk(JSON.parse(text), null);
    } catch {
      // not data we can read
    }
  }
  return pending;
}

/** Waits for the numbers of this post on the open page. Null when they do not come. A post still waiting for approval is { likes: 0, comments: 0, pending: true }. */
export async function readEngagement(page, postId, { timeoutMs = 30000 } = {}) {
  if (!postId) return null;
  const deadline = Date.now() + timeoutMs;
  while (Date.now() < deadline) {
    const texts = await page
      .evaluate(() => [...document.querySelectorAll('script[type="application/json"]')].map((s) => s.textContent ?? "").filter((t) => t.includes("reaction_count") || t.includes("PendingParticipation")))
      .catch(() => []);
    const found = engagementIn(texts, postId);
    if (found) return found;
    if (isPendingIn(texts, postId)) return { likes: 0, comments: 0, pending: true };
    await page.waitForTimeout(1000);
  }
  return null;
}

const many = (n, word) => `${n} ${word}${n === 1 ? "" : "s"}`;

/** Why the post stays up, or null when it is empty. MIB recognises the "Kept:" at the start (mib-v1/src/lib/oldPosts.ts). */
export function keepReason({ likes, comments }) {
  if (likes === 0 && comments === 0) return null;
  const parts = [likes > 0 && many(likes, "like"), comments > 0 && many(comments, "comment")].filter(Boolean);
  return `Kept: it has ${parts.join(" and ")}, so it was not deleted.`;
}

/*
|--------------------------------------------------------------------------
| FACEBOOK POST RECORDS (pure, unit-tested)
|--------------------------------------------------------------------------
|
| Every Facebook group post that goes out is written to MIB's facebook_posts table (which
| listing, which group, the post's link, when). MIB later shows the posts older than two weeks
| so you can tick them and send a delete job (facebook_delete_post) back to Woody.
|
*/

/** After each delete, Woody waits this long before the next job, so deletions are not a burst. */
export const FB_REMOVE_PAUSE_MS = 30_000;

/** The facebook_posts row for a finished post job, or null when nothing should be recorded. */
export function postRowFor(job, result, now = new Date()) {
  if (!result || result.success !== true) return null;
  if (result.status !== "posted" && result.status !== "review") return null;

  const payload = job?.payload ?? {};
  const listing = Number(payload.listing_id ?? payload.listingId);
  const postUrl = typeof result.post_url === "string" && result.post_url.trim() ? result.post_url.trim() : null;

  return {
    listing_id: Number.isSafeInteger(listing) && listing > 0 ? listing : null,
    group_url: String(result.group_url ?? payload.group_url ?? payload.groupUrl ?? "").trim(),
    post_url: postUrl,
    // "pending" = Facebook did not clearly confirm (for example held for admin approval).
    status: result.status === "posted" ? "posted" : "pending",
    job_id: job?.id ?? null,
    posted_at: now.toISOString(),
    // Only page posts name who posted: the column's own default is 'profile'.
    ...(job?.job_type === "facebook_page_group_post" ? { posted_as: "page" } : {}),
  };
}

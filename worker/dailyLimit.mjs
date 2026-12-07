/*
|--------------------------------------------------------------------------
| DAILY FACEBOOK POSTING LIMIT (pure, unit-tested)
|--------------------------------------------------------------------------
|
| Facebook restricts accounts that post too much ("We limit how often you can post...").
| So the worker counts today's finished Facebook group posts and, once a day's posts reach
| the limit (250 by default), says so clearly. It only WARNS: the post still goes ahead.
|
|   MIB_DAILY_POST_LIMIT=250   the number (0 turns the stop off)
|
| "Today" is the Malaysian day (UTC+8), so it resets at midnight in Ipoh.
|
*/

export const DEFAULT_DAILY_POST_LIMIT = 250;
export const MALAYSIA_OFFSET_MINUTES = 8 * 60;

export function dailyPostLimit(env = process.env) {
  const raw = env.MIB_DAILY_POST_LIMIT;
  if (raw === undefined || String(raw).trim() === "") return DEFAULT_DAILY_POST_LIMIT;
  const n = Number(raw);
  return Number.isFinite(n) && n >= 0 ? Math.floor(n) : DEFAULT_DAILY_POST_LIMIT;
}

/** The start of the current Malaysian day, as a UTC ISO time (for "completed_at >= ..."). */
export function startOfDayIso(now = new Date(), offsetMinutes = MALAYSIA_OFFSET_MINUTES) {
  const shift = offsetMinutes * 60_000;
  const day = 86_400_000;
  return new Date(Math.floor((now.getTime() + shift) / day) * day - shift).toISOString();
}

export const LIMIT_HIT_MESSAGE = "Facebook Limit Hit, Try Tomorrow.";

/** True once today's finished posts have reached the limit: no further Facebook group post is started. */
export function limitReached(postsToday, limit) {
  return limit > 0 && Number.isFinite(postsToday) && postsToday >= limit;
}

/* ----------------------------------------------- Facebook's own limit message */

// Facebook's wording: "We limit how often you can post, comment or do other things in a given amount of time..."
const FACEBOOK_LIMIT = /we limit how often you can (post|comment|do other things)/i;

export const FACEBOOK_LIMIT_ERROR =
  'Facebook has limited how often this account can post ("We limit how often you can post, comment or do other ' +
  'things in a given amount of time"). The post was NOT published. Stop posting for now and try again later.';

export function isFacebookLimitText(text) {
  return FACEBOOK_LIMIT.test(String(text ?? ""));
}

/*
|--------------------------------------------------------------------------
| THE NIGHTLY READING: when to run, and saving the numbers (see postStats.mjs)
|--------------------------------------------------------------------------
*/

import { getFacebookBrowserPage, getPattyBrowserPage } from "./browser.mjs";
import { assertActingAsProfile, currentIdentity, switchToPage } from "./actingAs.mjs";
import { daysToRead, FIRST_READ_AGES, groupNameMap, matchPosts, READ_AGES, readingDayDue, statRows, statsHour, APPROVAL_MS } from "./postStats.mjs";
import { readCalendar, readLibrary } from "./postStatsReader.mjs";

export { readingDayDue, statsHour };

/** Posting comes first: the reading starts only after 5 quiet minutes. */
export const QUIET_MS = 5 * 60_000;
export const RETRY_MS = 30 * 60_000;
export const MAX_TRIES = 3;

/** Pure: is it time to read? state = { doneFor, triedFor, tries, lastTryAt }. */
export function statsAreDue({ now, lastActivityAt, state, hour }) {
  if (hour === null) return false;
  if (now - lastActivityAt < QUIET_MS) return false;
  const day = readingDayDue(now, hour);
  if (state.doneFor === day) return false;
  if (state.triedFor === day && (state.tries >= MAX_TRIES || now - state.lastTryAt < RETRY_MS)) return false;
  return true;
}

function check({ data, error }, what) {
  if (error) throw new Error(`${what}: ${error.message}`);
  return data;
}

/** All rows of a query, 1,000 at a time (Supabase returns at most 1,000). */
async function allRows(query, what) {
  const rows = [];
  for (let from = 0; ; from += 1000) {
    const part = check(await query().range(from, from + 999), what) ?? [];
    rows.push(...part);
    if (part.length < 1000) return rows;
  }
}

export async function runNightlyStats({ supabase, readingDay, asPage, refresh = async () => {} }) {
  const postedAs = asPage ? "page" : "profile";
  const saved = () => supabase.from("facebook_post_stats").select("id").eq("posted_as", postedAs);

  if (check(await saved().eq("read_on", readingDay).limit(1), "Has 20_post_stats.sql been run? Could not read facebook_post_stats")?.length) {
    return { already: true };
  }
  const first = !check(await saved().limit(1), "Could not read facebook_post_stats")?.length;
  const days = daysToRead(readingDay, first ? FIRST_READ_AGES : READ_AGES);

  console.log("");
  console.log(`📊 Reading the views of ${asPage ? "the page's" : "your"} group posts for ${readingDay}${first ? " (the first time goes back 35 days, about 15 minutes)" : ""}...`);

  const page = await (asPage ? getPattyBrowserPage() : getFacebookBrowserPage());
  if (asPage) await switchToPage(page);
  else {
    await assertActingAsProfile(page);
    if (!(await currentIdentity(page)).loggedIn) throw new Error("Woody is not logged in to Facebook.");
  }

  const { posts, problems } = await (asPage ? readLibrary(page, days) : readCalendar(page, days));
  if (problems.length) console.warn(`⚠️ ${problems.length} hour(s) could not be read in full: ${problems.join(", ")}`);

  await refresh(); // a long reading can outlast the login
  const from = new Date(Date.parse(`${days.at(-1)}T00:00:00Z`) - APPROVAL_MS - 86_400_000).toISOString();
  const rows = await allRows(
    () => supabase.from("facebook_posts").select("id, listing_id, group_url, post_url, posted_at").eq("posted_as", postedAs).gte("posted_at", from).order("id"),
    "Could not read the post records"
  );
  const groups = await allRows(() => supabase.from("facebook_groups").select("group_url, name").order("id"), "Could not read the groups");
  const matches = matchPosts(posts, rows, groupNameMap(groups));

  const stats = statRows(posts, matches, { readingDay, postedAs });
  for (let i = 0; i < stats.length; i += 200) {
    check(await supabase.from("facebook_post_stats").upsert(stats.slice(i, i + 200), { onConflict: "post_key,read_on" }), "Could not save the numbers");
  }

  // Older post records have no link; Facebook has just told us what it is.
  let links = 0;
  for (const post of posts) {
    const row = matches.get(post.key);
    if (!row || row.post_url) continue;
    const { error } = await supabase.from("facebook_posts").update({ post_url: post.url }).eq("id", row.id).is("post_url", null);
    if (!error) links += 1;
  }

  console.log(`✅ Saved the views of ${stats.length} posts (${matches.size} matched to a listing, ${links} missing links filled in).`);
  return { saved: stats.length, matched: matches.size, links, problems: problems.length };
}

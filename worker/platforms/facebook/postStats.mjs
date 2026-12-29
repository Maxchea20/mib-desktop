/*
|--------------------------------------------------------------------------
| NIGHTLY POST STATS: views and comments of every group post (pure, unit-tested)
|--------------------------------------------------------------------------
|
| Facebook's own calendar (Professional dashboard > Content > Planner) lists every group post
| with its views. Once a day the worker looks at it (see postStatsReader.mjs) and saves the
| numbers to facebook_post_stats, so groups and listing types can be compared later.
| It only reads: nothing is posted, liked, answered or deleted.
|
| Views keep growing after posting, so a post is read on the day it was posted and again
| 1, 3 and 7 days later. That lets posts be compared at the same age.
|
*/

import { MALAYSIA_OFFSET_MINUTES } from "../../dailyLimit.mjs";

const DAY = 86_400_000;
const OFFSET = MALAYSIA_OFFSET_MINUTES * 60_000;

/** The reading starts at 11 pm Malaysian time. MIB_STATS_HOUR changes it; "off" stops the nightly reading. */
export function statsHour(env = process.env) {
  const raw = String(env.MIB_STATS_HOUR ?? "").trim().toLowerCase();
  if (raw === "off") return null;
  const n = Number(raw);
  return raw !== "" && Number.isInteger(n) && n >= 0 && n <= 23 ? n : 23;
}

/** Ages, in days, at which a post is read. */
export const READ_AGES = [0, 1, 3, 7];

/** 2026-12-30 for a time, in Malaysia. */
export const malaysiaDay = (ms) => new Date(ms + OFFSET).toISOString().slice(0, 10);

/**
 * The day whose nightly reading should exist by now. Before 11 pm that is yesterday, so a night
 * with the computer off is caught up the next time MIB Desktop is open.
 */
export function readingDayDue(now, hour = 23) {
  return malaysiaDay(now - hour * 3_600_000);
}

/** The very first reading goes back this many days, so there is something to compare from the start. */
export const FIRST_READ_AGES = Array.from({ length: 35 }, (_, i) => i);

/** The posting days to read for a reading day. */
export function daysToRead(readingDay, ages = READ_AGES) {
  const base = Date.parse(`${readingDay}T00:00:00Z`);
  return ages.map((age) => new Date(base - age * DAY).toISOString().slice(0, 10));
}

/* ------------------------------------------------------- Facebook's answers */

/** Facebook answers with one or more JSON texts, one per line. */
export function parseAnswer(text) {
  return String(text ?? "")
    .replace(/^for \(;;\);/, "")
    .split("\n")
    .flatMap((line) => {
      if (!line.trim()) return [];
      try {
        return [JSON.parse(line)];
      } catch {
        return [];
      }
    });
}

function walk(value, visit) {
  if (!value || typeof value !== "object") return;
  if (visit(value) === false) return;
  for (const child of Object.values(value)) walk(child, visit);
}

/** "groupId/postId" from a group post's link, or null. */
export function postKey(url) {
  const m = /\/groups\/([^/?#]+)\/(?:permalink|posts|pending_posts)\/(\d+)/.exec(String(url ?? ""));
  return m ? `${m[1]}/${m[2]}` : null;
}

/** Every group post in an answer: { key, url, groupId, groupName, postedAt, views, comments }. Views is null when not shown. */
export function groupPostsIn(answer) {
  const found = new Map();
  walk(answer, (node) => {
    if (!node.prodash_tofu_entity || !node.creation_time) return true;
    const story = node.prodash_calendar_story?.story ?? {};
    const group = story.target_group ?? node.target_group;
    const key = postKey(node.url ?? story.url);
    if (group?.id && key) {
      const views = node.prodash_tofu_entity.entity_insights?.totalViews?.value;
      const comments = story.feedback?.comment_count;
      found.set(key, {
        key,
        url: `https://www.facebook.com/groups/${key.split("/")[0]}/posts/${key.split("/")[1]}/`,
        groupId: String(group.id),
        groupName: group.name ?? null,
        postedAt: new Date(node.creation_time * 1000).toISOString(),
        views: Number.isFinite(views) ? views : null,
        comments: Number.isFinite(comments) ? comments : null,
        text: node.message?.text ?? story.message?.text ?? "",
      });
    }
    return false;
  });
  return [...found.values()];
}

/**
 * The page's group posts are in the Content Library instead of the calendar. There the post and its numbers come in
 * separate parts, joined by Facebook's post id. Takes all answers read so far; same result as groupPostsIn.
 */
export function libraryPostsIn(answers) {
  const stories = new Map();
  const numbers = new Map();
  walk(answers, (node) => {
    const id = node.tofu_entity?.entity_id;
    if (id && node.story?.creation_time) stories.set(String(id), { ...node.story, title: node.title });
    if (typeof node.id === "string" && node.id.startsWith("TofuEntity:") && node.entity_insights) {
      const known = numbers.get(node.id.slice(11)) ?? {};
      const views = node.entity_insights.views?.value;
      const comments = node.entity_insights.comment?.value;
      numbers.set(node.id.slice(11), {
        views: Number.isFinite(views) ? views : (known.views ?? null),
        comments: Number.isFinite(comments) ? comments : (known.comments ?? null),
      });
    }
    return true;
  });
  const posts = [];
  for (const [id, story] of stories) {
    const key = postKey(story.url);
    if (!story.target_group?.id || !key) continue;
    posts.push({
      key,
      url: `https://www.facebook.com/groups/${key.split("/")[0]}/posts/${key.split("/")[1]}/`,
      groupId: String(story.target_group.id),
      groupName: story.target_group.name ?? null,
      postedAt: new Date(story.creation_time * 1000).toISOString(),
      views: numbers.get(id)?.views ?? null,
      comments: numbers.get(id)?.comments ?? null,
      text: story.title ?? "",
    });
  }
  return posts;
}

/** The hours of a week that hold posts: [{ start, day, many }], in the order the calendar shows them. */
export function hoursIn(answer) {
  const hours = [];
  walk(answer, (node) => {
    if (!Array.isArray(node.posts_by_hour_v2)) return true;
    for (const h of node.posts_by_hour_v2) {
      const count = h.multiPostsInfo?.count_up_to ?? 0;
      const preview = h.previewPost?.edges?.length ?? 0;
      if (count > 0 || preview > 0) {
        hours.push({ start: h.hour_start_timestamp, day: malaysiaDay(h.hour_start_timestamp * 1000), many: count > 1 });
      }
    }
    return false;
  });
  return hours;
}

/** True when the list for an hour has more pages. */
export function hasMore(answer) {
  let more = false;
  walk(answer, (node) => {
    if (node.postsInStack?.page_info) more = Boolean(node.postsInStack.page_info.has_next_page);
    return true;
  });
  return more;
}

/* ------------------------------------------- which CRM post is this one? */

const plain = (s) => String(s ?? "").normalize("NFKC").toLowerCase().replace(/[^\p{L}\p{N}]+/gu, "");
const groupPart = (url) => /\/groups\/([^/?#]+)/.exec(String(url ?? ""))?.[1]?.toLowerCase() ?? "";

/** The worker saves its record a little after Facebook publishes the post. */
export const MATCH_BEFORE_MS = 60_000;
export const MATCH_AFTER_MS = 8 * 60_000;
/** A post an admin approves by hand carries the time of the approval, which can be days later. */
export const APPROVAL_MS = 3 * DAY;

function sameGroup(post, row, groupNames) {
  const part = groupPart(row.group_url);
  if (part === post.groupId || part === post.key.split("/")[0].toLowerCase()) return true;
  return !/^\d+$/.test(part) && plain(post.groupName) !== "" && plain(groupNames.get(part)) === plain(post.groupName);
}

/**
 * Pairs Facebook's posts with facebook_posts rows. First: the same group (by its number, or by name when the CRM
 * keeps the group's short address) at about the same time. Then posts that waited for an admin: the same group,
 * saved earlier, and the same listing as other posts with this text. Each row is used once. Returns Map(key -> row).
 */
export function matchPosts(posts, rows, groupNames = new Map()) {
  const byKey = new Map();
  const used = new Set();
  const take = (post, row) => {
    byKey.set(post.key, row);
    used.add(row.id);
  };

  const pairs = [];
  for (const post of posts) {
    const at = Date.parse(post.postedAt);
    for (const row of rows) {
      const gap = Date.parse(row.posted_at) - at;
      if (gap >= -MATCH_BEFORE_MS && gap <= MATCH_AFTER_MS && sameGroup(post, row, groupNames)) pairs.push({ post, row, gap: Math.abs(gap) });
    }
  }
  pairs.sort((a, b) => a.gap - b.gap);
  for (const { post, row } of pairs) if (!byKey.has(post.key) && !used.has(row.id)) take(post, row);

  const listingOfText = new Map();
  for (const post of posts) {
    const text = plain(post.text);
    const listing = byKey.get(post.key)?.listing_id;
    if (text && listing != null) {
      if (listingOfText.has(text) && listingOfText.get(text) !== listing) listingOfText.set(text, null); // two listings, same text: no guess
      else listingOfText.set(text, listing);
    }
  }
  for (const post of posts) {
    if (byKey.has(post.key)) continue;
    const listing = listingOfText.get(plain(post.text));
    if (listing == null) continue;
    const at = Date.parse(post.postedAt);
    const row = rows
      .filter((r) => !used.has(r.id) && r.listing_id === listing && sameGroup(post, r, groupNames))
      .filter((r) => at - Date.parse(r.posted_at) > 0 && at - Date.parse(r.posted_at) <= APPROVAL_MS)
      .sort((x, y) => Date.parse(y.posted_at) - Date.parse(x.posted_at))[0];
    if (row) take(post, row);
  }
  return byKey;
}

/** Map(short address or number -> group name) from the CRM's facebook_groups rows. */
export const groupNameMap = (groups) => new Map((groups ?? []).map((g) => [groupPart(g.group_url), g.name]));

/** The rows to save for one reading. Posts whose views Facebook does not show are left out. */
export function statRows(posts, matches, { readingDay, postedAs }) {
  return posts
    .filter((p) => p.views !== null)
    .map((p) => {
      const row = matches.get(p.key);
      return {
        post_key: p.key,
        post_url: p.url,
        group_id: p.groupId,
        group_name: p.groupName,
        posted_as: postedAs,
        posted_at: p.postedAt,
        facebook_post_id: row?.id ?? null,
        listing_id: row?.listing_id ?? null,
        read_on: readingDay,
        views: p.views,
        comments: p.comments,
      };
    });
}

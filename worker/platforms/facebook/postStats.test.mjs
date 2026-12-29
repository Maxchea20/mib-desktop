import test from "node:test";
import assert from "node:assert/strict";
import { daysToRead, groupNameMap, groupPostsIn, hasMore, hoursIn, libraryPostsIn, matchPosts, parseAnswer, postKey, readingDayDue, statRows, statsHour } from "./postStats.mjs";
import { MAX_TRIES, QUIET_MS, RETRY_MS, runNightlyStats, statsAreDue } from "./nightlyStats.mjs";

const at = (iso) => Date.parse(iso);

test("the hour: 11 pm unless changed, and it can be turned off", () => {
  assert.equal(statsHour({}), 23);
  assert.equal(statsHour({ MIB_STATS_HOUR: "0" }), 0);
  assert.equal(statsHour({ MIB_STATS_HOUR: "25" }), 23);
  assert.equal(statsHour({ MIB_STATS_HOUR: "off" }), null);
});

test("a reading belongs to today from 11 pm Malaysian time, and to yesterday before that", () => {
  assert.equal(readingDayDue(at("2026-12-30T14:59:00Z")), "2026-12-29"); // 10:59 pm
  assert.equal(readingDayDue(at("2026-12-30T15:00:00Z")), "2026-12-30"); // 11:00 pm
  assert.equal(readingDayDue(at("2026-12-31T01:00:00Z")), "2026-12-30"); // 9 am the next day: catch up
});

test("posts are read at 0, 1, 3 and 7 days old, across a year end", () => {
  assert.deepEqual(daysToRead("2027-01-02"), ["2027-01-02", "2027-01-01", "2026-12-30", "2026-12-26"]);
});

test("due: only when quiet, once a day, with a few spaced tries", () => {
  const now = at("2026-12-30T16:00:00Z");
  const fresh = { doneFor: null, triedFor: null, tries: 0, lastTryAt: 0 };
  const due = (state, quiet = QUIET_MS, hour = 23) => statsAreDue({ now, lastActivityAt: now - quiet, state, hour });
  assert.equal(due(fresh), true);
  assert.equal(due(fresh, QUIET_MS - 1), false);
  assert.equal(due(fresh, QUIET_MS, null), false);
  assert.equal(due({ ...fresh, doneFor: "2026-12-30" }), false);
  assert.equal(due({ ...fresh, doneFor: "2026-12-29" }), true);
  const tried = { doneFor: null, triedFor: "2026-12-30", tries: 1, lastTryAt: now - RETRY_MS + 1 };
  assert.equal(due(tried), false);
  assert.equal(due({ ...tried, lastTryAt: now - RETRY_MS }), true);
  assert.equal(due({ ...tried, tries: MAX_TRIES, lastTryAt: 0 }), false);
});

test("links give the post's key", () => {
  assert.equal(postKey("https://web.facebook.com/groups/11/permalink/22/"), "11/22");
  assert.equal(postKey("https://www.facebook.com/groups/some.name/posts/22/?x=1"), "some.name/22");
  assert.equal(postKey("https://www.facebook.com/photo/?fbid=22"), null);
});

const calendarNode = (over = {}) => ({
  message: { text: "House for sale" },
  target_group: { id: "11" },
  url: "https://web.facebook.com/groups/11/permalink/22/",
  creation_time: 1798529946,
  prodash_tofu_entity: { entity_insights: { totalViews: { value: 10328 } } },
  prodash_calendar_story: { story: { target_group: { name: "怡保情报站", id: "11" }, feedback: { comment_count: 5 } } },
  ...over,
});

test("the calendar's answer gives exact views and comments; posts outside groups are left out", () => {
  const text = JSON.stringify({ data: { postsInStack: { edges: [{ node: calendarNode() }, { node: calendarNode({ target_group: null, prodash_calendar_story: { story: {} }, url: "https://www.facebook.com/reel/9" }) }], page_info: { has_next_page: true } } } });
  const answer = parseAnswer(`for (;;);${text}\n{"broken`);
  assert.deepEqual(groupPostsIn(answer), [{
    key: "11/22", url: "https://www.facebook.com/groups/11/posts/22/", groupId: "11", groupName: "怡保情报站",
    postedAt: "2026-12-29T07:39:06.000Z", views: 10328, comments: 5, text: "House for sale",
  }]);
  assert.equal(hasMore(answer), true);
  assert.equal(hasMore([]), false);
});

test("hours: one post, many posts, and empty hours", () => {
  const h = (start, count, preview) => ({ hour_start_timestamp: start, multiPostsInfo: { count_up_to: count }, previewPost: { edges: Array(preview).fill({}) } });
  const week = [{ data: { days: [{ posts_by_hour_v2: [h(1798300800, 0, 0), h(1798336800, 30, 1), h(1798340400, 1, 1)] }] } }];
  assert.deepEqual(hoursIn(week), [
    { start: 1798336800, day: "2026-12-27", many: true },
    { start: 1798340400, day: "2026-12-27", many: false },
  ]);
});

test("the page's library: the post and its numbers are joined by Facebook's id", () => {
  const story = { url: "https://web.facebook.com/groups/15/permalink/44/", creation_time: 1798559419, target_group: { name: "G", id: "15" } };
  const answers = [
    [{ data: { edges: [{ node: { title: "Factory", story, tofu_entity: { entity_id: "44", id: "TofuEntity:44" } } }] } }, { data: { tofu_entity: { id: "TofuEntity:44", entity_insights: { views: { value: 15 } } } } }],
    [{ data: { edges: [{ node: { title: "Factory", story, tofu_entity: { entity_id: "44", id: "TofuEntity:44", entity_insights: { comment: { value: 2 } } } } }] } }],
  ];
  const [post] = libraryPostsIn(answers);
  assert.equal(post.key, "15/44");
  assert.equal(post.views, 15);
  assert.equal(post.comments, 2);
});

const post = (key, postedAt, over = {}) => ({ key, groupId: key.split("/")[0], groupName: "", postedAt, views: 1, comments: 0, text: "A", url: `u${key}`, ...over });
const row = (id, group, posted_at, listing_id) => ({ id, group_url: `https://www.facebook.com/groups/${group}/`, posted_at, listing_id });

test("matching: same group and time, a short address by name, and each record once", () => {
  const posts = [post("11/1", "2026-12-29T07:00:00Z"), post("11/2", "2026-12-29T11:00:00Z"), post("99/3", "2026-12-29T07:02:00Z", { groupName: "怡保大新闻（Ipoh News Group）" })];
  const rows = [row(1, "11", "2026-12-29T07:00:10Z", 43), row(2, "11", "2026-12-29T11:00:20Z", 62), row(3, "IpohNewsGroup", "2026-12-29T07:02:15Z", 43), row(4, "12", "2026-12-29T07:00:05Z", 43)];
  const m = matchPosts(posts, rows, groupNameMap([{ group_url: "https://www.facebook.com/groups/IpohNewsGroup/", name: "怡保大新闻 (Ipoh News Group)" }]));
  assert.deepEqual([...m].map(([k, r]) => [k, r.id]).sort(), [["11/1", 1], ["11/2", 2], ["99/3", 3]]);
});

test("a post approved hours later is matched by its text, never by a guess", () => {
  const known = post("11/1", "2026-12-29T07:00:00Z", { text: "Sunway" });
  const late = post("12/5", "2026-12-29T11:15:00Z", { text: "Sunway" });
  const rows = [row(1, "11", "2026-12-29T07:00:10Z", 43), row(2, "12", "2026-12-29T02:00:00Z", 14), row(3, "12", "2026-12-29T07:01:00Z", 43)];
  assert.equal(matchPosts([known, late], rows).get("12/5").id, 3);
  assert.equal(matchPosts([known, { ...late, text: "Other" }], rows).has("12/5"), false);
  // the same text used for two listings is not used
  const twin = post("13/9", "2026-12-29T08:00:00Z", { text: "Sunway" });
  assert.equal(matchPosts([known, twin, late], [...rows, row(4, "13", "2026-12-29T08:00:05Z", 99)]).has("12/5"), false);
});

test("rows to save: unmatched posts keep no listing, unknown views are left out", () => {
  const posts = [post("11/1", "2026-12-29T07:00:00Z"), post("11/2", "2026-12-29T07:00:00Z", { views: null }), post("11/3", "2026-12-29T07:00:00Z", { views: 0 })];
  const saved = statRows(posts, new Map([["11/1", { id: 7, listing_id: 43 }]]), { readingDay: "2026-12-30", postedAs: "profile" });
  assert.deepEqual(saved.map((r) => [r.post_key, r.facebook_post_id, r.listing_id, r.views]), [["11/1", 7, 43, 1], ["11/3", null, null, 0]]);
});

test("a day already saved is not read again, and a missing table is explained", async () => {
  const fake = (result) => {
    const q = { select: () => q, eq: () => q, limit: () => q, then: (ok) => ok(result) };
    return { from: () => q };
  };
  assert.deepEqual(await runNightlyStats({ supabase: fake({ data: [{ id: 1 }], error: null }), readingDay: "2026-12-30", asPage: false }), { already: true });
  await assert.rejects(runNightlyStats({ supabase: fake({ data: null, error: { message: "no table" } }), readingDay: "2026-12-30", asPage: false }), /20_post_stats\.sql/);
});

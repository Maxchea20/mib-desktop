import test from "node:test";
import assert from "node:assert/strict";
import {
  dailyPostLimit, startOfDayIso, limitReached, LIMIT_HIT_MESSAGE, isFacebookLimitText, DEFAULT_DAILY_POST_LIMIT, FACEBOOK_LIMIT_ERROR, pageDailyPostLimit,
} from "./dailyLimit.mjs";
import { verifyFacebookGroupPost } from "./platforms/facebook/verification.mjs";

test("the limit is 250 unless MIB_DAILY_POST_LIMIT says otherwise (0 = off)", () => {
  assert.equal(DEFAULT_DAILY_POST_LIMIT, 250);
  assert.equal(dailyPostLimit({}), 250);
  assert.equal(dailyPostLimit({ MIB_DAILY_POST_LIMIT: "150" }), 150);
  assert.equal(dailyPostLimit({ MIB_DAILY_POST_LIMIT: "0" }), 0);
  assert.equal(dailyPostLimit({ MIB_DAILY_POST_LIMIT: "lots" }), 250);
  assert.equal(dailyPostLimit({ MIB_DAILY_POST_LIMIT: "-5" }), 250);
});

test("posting stops once today's posts reach the limit", () => {
  assert.equal(LIMIT_HIT_MESSAGE, "Facebook Limit Hit, Try Tomorrow.");
  assert.equal(limitReached(0, 250), false);
  assert.equal(limitReached(249, 250), false);   // post number 250 is still allowed
  assert.equal(limitReached(250, 250), true);    // number 251 is not
  assert.equal(limitReached(342, 250), true);
  assert.equal(limitReached(500, 0), false);     // switched off
  assert.equal(limitReached(NaN, 250), false);
});

test("'today' is the Malaysian day: it starts at 16:00 UTC the evening before", () => {
  // 10:00 in Ipoh on 8 Dec = 02:00 UTC on 8 Dec -> the day began at 00:00 Ipoh = 16:00 UTC on 7 Dec
  assert.equal(startOfDayIso(new Date("2026-12-08T02:00:00Z")), "2026-12-07T16:00:00.000Z");
  // 23:30 in Ipoh on 8 Dec = 15:30 UTC on 8 Dec -> still the same day
  assert.equal(startOfDayIso(new Date("2026-12-08T15:30:00Z")), "2026-12-07T16:00:00.000Z");
  // 00:10 in Ipoh on 9 Dec = 16:10 UTC on 8 Dec -> a new day
  assert.equal(startOfDayIso(new Date("2026-12-08T16:10:00Z")), "2026-12-08T16:00:00.000Z");
});

test("recognises Facebook's own 'we limit how often you can post' message", () => {
  assert.ok(isFacebookLimitText("We limit how often you can post, comment or do other things in a given amount of time in order to help protect the community from spam."));
  assert.ok(isFacebookLimitText("WE LIMIT HOW OFTEN YOU CAN COMMENT"));
  assert.ok(!isFacebookLimitText("Your post has been published"));
  assert.ok(!isFacebookLimitText(null));
  assert.match(FACEBOOK_LIMIT_ERROR, /NOT published/);
});

// A fake page: the composer is still open (it still shows the post text) and Facebook refuses with its limit message.
const fakePage = (text) => ({ locator: () => ({ innerText: async () => text }) });

test("a post blocked by Facebook's limit is NOT reported as posted, even though the text is still on screen", async () => {
  const message = "Freehold Semi-D in Taman Ipoh Baru - RM738,000";
  const screen = `Create post  ${message}  Post  We limit how often you can post, comment or do other things in a given amount of time.`;
  const r = await verifyFacebookGroupPost(fakePage(screen), message);
  assert.equal(r.status, "limited");
  assert.equal(r.verified, false);
});

test("a normal confirmed post is still reported as posted", async () => {
  const r = await verifyFacebookGroupPost(fakePage("Your post has been published"), "anything");
  assert.equal(r.status, "posted");
});

test("Patty has no daily limit unless one is set, separate from Woody's", () => {
  assert.equal(pageDailyPostLimit({}), 0);
  assert.equal(limitReached(500, pageDailyPostLimit({})), false);
  assert.equal(pageDailyPostLimit({ MIB_DAILY_POST_LIMIT: "250" }), 0);
  assert.equal(pageDailyPostLimit({ MIB_PAGE_DAILY_POST_LIMIT: "25" }), 25);
  assert.equal(dailyPostLimit({ MIB_PAGE_DAILY_POST_LIMIT: "25" }), 250);
});

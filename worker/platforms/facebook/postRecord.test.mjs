import test from "node:test";
import assert from "node:assert/strict";
import { postRowFor } from "./postRecord.mjs";

const now = new Date("2026-12-07T04:00:00Z");
const job = { id: "j1", payload: { listing_id: 157, group_url: "https://www.facebook.com/groups/123/" } };

test("a posted job becomes a row with its link", () => {
  const row = postRowFor(job, { success: true, status: "posted", group_url: "https://www.facebook.com/groups/123/", post_url: "https://www.facebook.com/groups/123/posts/9/" }, now);
  assert.deepEqual(row, {
    listing_id: 157, group_url: "https://www.facebook.com/groups/123/", post_url: "https://www.facebook.com/groups/123/posts/9/",
    status: "posted", job_id: "j1", posted_at: "2026-12-07T04:00:00.000Z",
  });
});

test("no link found: still recorded, without a link; 'review' is kept as pending", () => {
  const row = postRowFor(job, { success: true, status: "review", post_url: null }, now);
  assert.equal(row.post_url, null);
  assert.equal(row.status, "pending");
  assert.equal(row.group_url, "https://www.facebook.com/groups/123/");
});

test("nothing is recorded for failed or other results", () => {
  assert.equal(postRowFor(job, null, now), null);
  assert.equal(postRowFor(job, { success: false, status: "posted" }, now), null);
  assert.equal(postRowFor(job, { success: true, status: "removed" }, now), null);
});

test("a missing listing id is kept as null", () => {
  assert.equal(postRowFor({ id: "x", payload: {} }, { success: true, status: "posted", group_url: "g" }, now).listing_id, null);
});

test("a post by Patty is recorded as the page; Woody's rows are unchanged", () => {
  const done = { success: true, status: "posted" };
  assert.equal(postRowFor({ ...job, job_type: "facebook_page_group_post" }, done, now).posted_as, "page");
  assert.equal("posted_as" in postRowFor({ ...job, job_type: "facebook_group_post" }, done, now), false);
});

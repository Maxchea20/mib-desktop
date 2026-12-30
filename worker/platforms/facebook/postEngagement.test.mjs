import test from "node:test";
import assert from "node:assert/strict";
import { engagementIn, isPendingIn, keepReason, readEngagement } from "./postEngagement.mjs";

// The same shape as Facebook's page data (30 Dec 2026).
const story = (id, likes, comments, mine = null) => ({
  post_id: id,
  feedback_target_with_context: {
    comet_ufi_summary_and_actions_renderer: {
      feedback: {
        subscription_target_id: id,
        adaptive_ufi_action_renderers: [
          { __typename: "UFIStoryReactActionRenderer", feedback: { viewer_feedback_reaction_info: mine, reaction_count: { count: likes } } },
          { __typename: "UFICommentActionRenderer", feedback: { comment_rendering_instance: { comments: { total_count: comments } } } },
        ],
      },
    },
  },
});
const page = (...stories) => [JSON.stringify({ require: [[{ data: stories }]] })];

test("reads this post's own numbers, never another post's", () => {
  const texts = page(story("111", 3, 2), story("222", 0, 0), story("333", 4200, 170));
  assert.deepEqual(engagementIn(texts, "111"), { likes: 3, comments: 2 });
  assert.deepEqual(engagementIn(texts, "222"), { likes: 0, comments: 0 });
  assert.equal(engagementIn(texts, "444"), null);
});

test("your own like is not counted, other people's likes are", () => {
  const like = { id: "1635855486666999" };
  assert.deepEqual(engagementIn(page(story("1", 1, 0, like)), "1"), { likes: 0, comments: 0 });
  assert.deepEqual(engagementIn(page(story("1", 2, 0, like)), "1"), { likes: 1, comments: 0 });
  assert.deepEqual(engagementIn(page(story("1", 1, 3, like)), "1"), { likes: 0, comments: 3 });
  assert.deepEqual(engagementIn(page(story("1", 1, 0)), "1"), { likes: 1, comments: 0 });
  for (const none of [undefined, null]) assert.equal(engagementIn(page(story("1", none, 0, like)), "1"), null);
  // your like on another post on the page changes nothing here
  assert.deepEqual(engagementIn(page(story("1", 1, 0), story("2", 1, 0, like)), "1"), { likes: 1, comments: 0 });
});

test("a missing number is unknown, never zero", () => {
  assert.equal(engagementIn(page(story("1", undefined, 0)), "1"), null);
  assert.equal(engagementIn(page(story("1", 0, undefined)), "1"), null);
  assert.equal(engagementIn(["not json", "{}"], "1"), null);
  assert.equal(engagementIn([], "1"), null);
});

test("when the page has the post twice, the higher number counts", () => {
  assert.deepEqual(engagementIn([...page(story("1", 0, 0)), ...page(story("1", 1, 0))], "1"), { likes: 1, comments: 0 });
});

test("only a completely empty post may go", () => {
  assert.equal(keepReason({ likes: 0, comments: 0 }), null);
  assert.equal(keepReason({ likes: 1, comments: 0 }), "Kept: it has 1 like, so it was not deleted.");
  assert.equal(keepReason({ likes: 0, comments: 2 }), "Kept: it has 2 comments, so it was not deleted.");
  assert.equal(keepReason({ likes: 3, comments: 1 }), "Kept: it has 3 likes and 1 comment, so it was not deleted.");
});

// A post the admin has not approved yet (31 Dec 2026): only a Send button, and this mark in its own data.
const pendingStory = (id) => ({
  post_id: id,
  comet_sections: { outer_footer: { __typename: "CometFeedStoryPendingParticipationPostOuterFooterStrategy" } },
  feedback_target_with_context: {
    comet_ufi_summary_and_actions_renderer: { feedback: { subscription_target_id: id, adaptive_ufi_action_renderers: [{ __typename: "XFBUFIAdaptiveSendActionRenderer", feedback: {} }] } },
  },
});

test("a post waiting for approval is recognised, only by its own mark", async () => {
  assert.equal(isPendingIn(page(pendingStory("1")), "1"), true);
  assert.equal(isPendingIn(page(pendingStory("1"), story("2", 0, 0)), "2"), false);
  assert.equal(isPendingIn(page(story("1", 0, 0)), "1"), false);
  assert.equal(isPendingIn([JSON.stringify({ __typename: "CometFeedStoryPendingParticipationPostOuterFooterStrategy" })], "1"), false);
  assert.equal(isPendingIn(["not json"], "1"), false);

  const open = (...stories) => ({ evaluate: async () => page(...stories), waitForTimeout: () => new Promise((r) => setTimeout(r, 5)) });
  assert.deepEqual(await readEngagement(open(pendingStory("1")), "1"), { likes: 0, comments: 0, pending: true });
  assert.equal(await readEngagement(open(pendingStory("2")), "1", { timeoutMs: 20 }), null);
  // real numbers always win over the mark
  assert.deepEqual(await readEngagement(open(pendingStory("1"), story("1", 2, 0)), "1"), { likes: 2, comments: 0 });
});

test("waits for the numbers, and gives null when they never come", async () => {
  let calls = 0;
  const slow = { evaluate: async () => (++calls < 3 ? [] : page(story("1", 0, 0))), waitForTimeout: async () => {} };
  assert.deepEqual(await readEngagement(slow, "1", { timeoutMs: 1000 }), { likes: 0, comments: 0 });
  const never = { evaluate: async () => { throw new Error("closed"); }, waitForTimeout: () => new Promise((r) => setTimeout(r, 5)) };
  assert.equal(await readEngagement(never, "1", { timeoutMs: 20 }), null);
});

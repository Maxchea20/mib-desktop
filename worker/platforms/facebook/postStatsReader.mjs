/*
|--------------------------------------------------------------------------
| READS THE CALENDAR (used by the nightly post stats, see postStats.mjs)
|--------------------------------------------------------------------------
|
| Opens Facebook's calendar in the week view, opens each hour's list and scrolls it to the end.
| The numbers come from the answers Facebook sends to its own page, so they are exact
| (10,328 and not "10K"). Nothing on Facebook is changed.
|
*/

import { groupPostsIn, hasMore, hoursIn, libraryPostsIn, malaysiaDay, parseAnswer } from "./postStats.mjs";

const WEEK_QUERY = "CometProfessionalDashboardContentCalendarQuery";
const calendarUrl = (offset) => `https://www.facebook.com/professional_dashboard/content_calendar/?time_offset=${offset}&view=WEEK_SCHEDULE`;
const MAX_WEEKS_BACK = 8;

/**
 * All group posts made on the given days (["2026-12-29", ...], Malaysian days).
 * Returns { posts, hoursRead, problems }; problems lists hours that could not be read in full.
 */
export async function readCalendar(page, days, { waitMs = 45_000 } = {}) {
  const wanted = new Set(days);
  const oldest = [...wanted].sort()[0];
  const posts = new Map();
  const problems = [];
  let hoursRead = 0;

  let week = null;
  let lists = [];
  const onResponse = async (response) => {
    if (!response.url().includes("/api/graphql")) return;
    try {
      const form = new URLSearchParams(response.request().postData() ?? "");
      const name = form.get("fb_api_req_friendly_name") ?? "";
      if (!name.startsWith("CometProfessionalDashboardContentCalendar")) return;
      const answer = parseAnswer(await response.text());
      if (name === WEEK_QUERY) week = answer;
      else lists.push({ answer, start: JSON.parse(form.get("variables") ?? "{}").postsInStackInput?.start_unix_time ?? null });
    } catch {
      // an answer that cannot be read shows up below as an unread hour
    }
  };

  const waitFor = async (ready, ms) => {
    const end = Date.now() + ms;
    while (Date.now() < end) {
      if (ready()) return true;
      await page.waitForTimeout(200);
    }
    return Boolean(ready());
  };
  const keep = (answer) => groupPostsIn(answer).forEach((p) => posts.set(p.key, p));

  page.on("response", onResponse);
  try {
    for (let offset = 0; offset >= -MAX_WEEKS_BACK; offset--) {
      week = null;
      await page.goto(calendarUrl(offset), { waitUntil: "domcontentloaded", timeout: waitMs });
      if (!(await waitFor(() => week, waitMs))) throw new Error("Facebook's calendar did not load, so no post numbers were read.");

      const hours = hoursIn(week);
      const buttons = page.getByRole("button").filter({ hasText: /^\+\d+ more$/ });
      const many = hours.filter((h) => h.many);
      if (many.length) await buttons.first().waitFor({ state: "visible", timeout: waitMs });
      await page.waitForTimeout(1500);
      const aligned = (await buttons.count()) === many.length;
      keep(week); // hours with a single post are complete here

      for (let i = 0; i < many.length; i++) {
        const hour = many[i];
        if (!wanted.has(hour.day)) continue;
        if (!aligned || !(await readHour(hour, buttons.nth(i)))) problems.push(new Date(hour.start * 1000).toISOString());
        else hoursRead++;
      }

      let weekStart = null;
      JSON.stringify(week, (key, value) => {
        if (key === "start_date_timestamp" && weekStart === null) weekStart = value;
        return value;
      });
      if (weekStart === null || malaysiaDay(weekStart * 1000) <= oldest) break;
    }
  } finally {
    page.off("response", onResponse);
  }

  const inDays = [...posts.values()].filter((p) => wanted.has(malaysiaDay(Date.parse(p.postedAt))));
  return { posts: inDays, hoursRead, problems };

  async function readHour(hour, button) {
    for (let attempt = 0; attempt < 2; attempt++) {
      lists = [];
      const mine = () => lists.filter((l) => l.start === hour.start || l.start === null);
      await button.scrollIntoViewIfNeeded().catch(() => {});
      await button.click({ timeout: 10_000 }).catch(() => {});
      let complete = await waitFor(() => mine().length > 0, 12_000);

      const cards = page.locator('[role="dialog"] [role="button"][aria-haspopup="menu"]');
      while (complete && hasMore(mine().at(-1).answer)) {
        const before = mine().length;
        complete = false;
        for (let nudge = 0; nudge < 6 && !complete; nudge++) {
          await cards.last().scrollIntoViewIfNeeded({ timeout: 3000 }).catch(() => {});
          await cards.last().hover({ timeout: 3000 }).catch(() => {});
          await page.mouse.wheel(0, 900);
          complete = await waitFor(() => mine().length > before, 2500);
        }
      }

      mine().forEach((l) => keep(l.answer));
      await page.keyboard.press("Escape");
      await page.waitForTimeout(500);
      if (complete) return true;
    }
    return false;
  }
}

/**
 * The page's group posts on the given days, from the Content Library (newest first).
 * Same result as readCalendar.
 */
export async function readLibrary(page, days, { waitMs = 45_000, maxMs = 180_000 } = {}) {
  const wanted = new Set(days);
  const oldest = [...wanted].sort()[0];
  const answers = [];
  const onResponse = async (response) => {
    if (!response.url().includes("/api/graphql")) return;
    try {
      const form = new URLSearchParams(response.request().postData() ?? "");
      if (/ContentLibrary/.test(form.get("fb_api_req_friendly_name") ?? "")) answers.push(parseAnswer(await response.text()));
    } catch {
      // an answer that cannot be read is simply not counted
    }
  };

  page.on("response", onResponse);
  try {
    await page.goto("https://www.facebook.com/professional_dashboard/content/content_library/", { waitUntil: "domcontentloaded", timeout: waitMs });
    const rows = page.locator('[role="main"] [role="row"], [role="main"] tr');
    const end = Date.now() + maxMs;
    let quietSince = Date.now();
    let seen = 0;
    // Scroll until posts older than needed show, or nothing new comes for 15 seconds.
    while (Date.now() < end) {
      await page.waitForTimeout(1500);
      if (answers.length !== seen) {
        seen = answers.length;
        quietSince = Date.now();
      }
      const posts = libraryPostsIn(answers);
      if (posts.some((p) => malaysiaDay(Date.parse(p.postedAt)) < oldest)) break;
      if (Date.now() - quietSince > (seen ? 15_000 : waitMs)) break;
      await rows.last().scrollIntoViewIfNeeded({ timeout: 2000 }).catch(() => {});
      await rows.last().hover({ timeout: 2000 }).catch(() => {});
      await page.mouse.wheel(0, 1200);
    }
    await page.waitForTimeout(2500); // the numbers arrive just after the posts
  } finally {
    page.off("response", onResponse);
  }
  if (!answers.length) throw new Error("Facebook's Content Library did not load, so no page post numbers were read.");

  const posts = libraryPostsIn(answers).filter((p) => wanted.has(malaysiaDay(Date.parse(p.postedAt))));
  return { posts, hoursRead: 0, problems: [] };
}

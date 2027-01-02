import { pollDelayMs, shouldCloseBrowsers, idleCloseMs } from "./polling.mjs";
import { dailyPostLimit, pageDailyPostLimit, limitReached, startOfDayIso, LIMIT_HIT_MESSAGE, PAGE_LIMIT_HIT_MESSAGE, PAGE_POST_PAUSE_MS } from "./dailyLimit.mjs";
import { closeFacebookBrowser, closePattyBrowser } from "./platforms/facebook/browser.mjs";
import { statsAreDue, runNightlyStats, statsHour, readingDayDue } from "./platforms/facebook/nightlyStats.mjs";
import { pattyIsReady } from "./platforms/facebook/actingAs.mjs";
import { closeIpropertyBrowser } from "./platforms/iproperty/browser.mjs";
import { closeGoogleBrowser } from "./platforms/google/browser.mjs";
import "dotenv/config";
import "./nameSetup.mjs";
import { canRun, pickWorkerRow, workerNamesFrom, DEFAULT_WORKER_NAME, INTAKE_WORKER, PAGE_WORKER, PAGE_POST_JOB, PAGE_DELETE_JOB, PAGE_WALL_JOB, PROFILE_WALL_JOB } from "./identity.mjs";

import { createClient } from "@supabase/supabase-js";

import {
  handleTestJob,
} from "./handlers/testJob.mjs";

import {
  handleFacebookGroupPost,
} from "./platforms/facebook/groupPost.mjs";
import { handleTimelinePost } from "./platforms/facebook/timelinePost.mjs";
import { handleFacebookDeletePost } from "./platforms/facebook/deletePost.mjs";
import { postRowFor, FB_REMOVE_PAUSE_MS } from "./platforms/facebook/postRecord.mjs";

import {
  handleIpropertyCreateListing,
} from "./platforms/iproperty/createListing.mjs";
import { checkListing, preflightMessage } from "./platforms/iproperty/preflight.mjs";

import {
  handleGoogleBusinessPost,
} from "./platforms/google/post.mjs";

import {
  handleListingIntake,
} from "./platforms/intake/handler.mjs";

import {
  createAuthManager,
} from "./auth.mjs";

const SUPABASE_URL =
  process.env.VITE_SUPABASE_URL;

const SUPABASE_ANON_KEY =
  process.env.VITE_SUPABASE_ANON_KEY;

const ACCESS_TOKEN =
  process.env.MIB_WORKER_ACCESS_TOKEN;

const REFRESH_TOKEN =
  process.env.MIB_WORKER_REFRESH_TOKEN;

if (
  !SUPABASE_URL ||
  !SUPABASE_ANON_KEY
) {
  console.error(
    "Missing VITE_SUPABASE_URL or VITE_SUPABASE_ANON_KEY."
  );

  process.exit(1);
}

if (
  !ACCESS_TOKEN ||
  !REFRESH_TOKEN
) {
  console.error(
    "Missing MIB worker authentication tokens."
  );

  console.error(
    "The worker must be started by MIB Desktop."
  );

  process.exit(1);
}

/*
|--------------------------------------------------------------------------
| SUPABASE CLIENT (WORKER)
|--------------------------------------------------------------------------
|
| Session handling is done only by ./auth.mjs (one refresh at a time,
| fatal errors stop the worker). The client's own auto-refresh is off so
| it cannot race with it.
|
*/

const supabase =
  createClient(
    SUPABASE_URL,
    SUPABASE_ANON_KEY,
    {
      auth: {
        autoRefreshToken: false,
        persistSession: false,
        detectSessionInUrl: false,
      },
    }
  );

// One app runs Woody (posting) and Becky (listing intake, iProperty) together; each only takes its own kind of job.
// Started with --name, it runs just that one. See identity.mjs.
// Patty (posting as the page) joins them once "npm run patty:login" has been done.
const WORKER_NAMES = workerNamesFrom(process.argv.slice(2), process.env, { pageReady: pattyIsReady() });

const lanes = [];

let authFailed = false;

const allIdle = () => lanes.every((lane) => !lane.isBusy());

function shutdownAfterAuthFailure() {
  authFailed = true;

  lanes.forEach((lane) => lane.stopTimers());

  // A running job is allowed to finish; the last worker to finish exits (see the end of its job).
  if (allIdle()) {
    process.exit(2);
  }
}

const auth =
  createAuthManager({
    supabase,
    accessToken: ACCESS_TOKEN,
    refreshToken: REFRESH_TOKEN,
    onFatal: shutdownAfterAuthFailure,
  });

const ensureFreshSession =
  auth.ensureFreshSession;

// Log the same transient auth problem at most once a minute.
const lastAuthLog = new Map();

function logAuthProblem(label, error) {
  const message =
    error instanceof Error
      ? error.message
      : String(error);

  if (error?.name === "AuthFatalError") {
    return; // already reported once by auth.mjs
  }

  const key = `${label}:${message}`;
  const last = lastAuthLog.get(key) || 0;

  if (Date.now() - last < 60000) {
    return;
  }

  lastAuthLog.set(key, Date.now());

  console.error(`${label}:`, message);
}

function createLane(WORKER_NAME, { exitOnStartFail }) {
let workerId = null;

let currentJobId = null;

let skipClaimsUntil = 0;

let heartbeatTimer = null;

let pollTimer = null;

// When the worker last started or finished a job. Polling is fast near this time, slower when quiet.
let lastActivityAt = Date.now();

// A worker's browsers are closed once the queue has been quiet for a while (see polling.mjs).
let browsersClosedForActivityAt = null;

async function closePostingBrowsersWhenQuiet() {
  if (!shouldCloseBrowsers({
    busy: currentJobId !== null,
    now: Date.now(),
    lastActivityAt,
    closedForActivityAt: browsersClosedForActivityAt,
    idleMs: idleCloseMs(),
  })) return;
  browsersClosedForActivityAt = lastActivityAt;
  console.log(`[${WORKER_NAME}] Queue is quiet: closing the posting browsers`);
  if (WORKER_NAME === PAGE_WORKER) {
    await closePattyBrowser(); // only her own: Woody may be in the middle of a post
    return;
  }
  if (WORKER_NAME === INTAKE_WORKER) {
    await closeIpropertyBrowser(); // her Facebook browser is closed after every link
    return;
  }
  await closeFacebookBrowser(); // never iProperty's: Becky may be in the middle of a listing
  await closeGoogleBrowser();
}

// Once a night, when the queue is quiet: save how many views each group post has (see postStats.mjs).
const statsState = { doneFor: null, triedFor: null, tries: 0, lastTryAt: 0 };

async function nightlyStatsWhenQuiet() {
  if (WORKER_NAME !== DEFAULT_WORKER_NAME && WORKER_NAME !== PAGE_WORKER) return;
  if (!workerId || auth.isFatal() || currentJobId) return;
  if (!statsAreDue({ now: Date.now(), lastActivityAt, state: statsState, hour: statsHour() })) return;

  const readingDay = readingDayDue(Date.now(), statsHour());
  if (statsState.triedFor !== readingDay) Object.assign(statsState, { triedFor: readingDay, tries: 0 });
  statsState.tries += 1;
  statsState.lastTryAt = Date.now();

  currentJobId = "post-stats"; // a new posting job waits until the reading is finished
  try {
    await ensureFreshSession();
    await runNightlyStats({ supabase, readingDay, asPage: WORKER_NAME === PAGE_WORKER, refresh: ensureFreshSession });
    statsState.doneFor = readingDay;
  } catch (statsError) {
    console.error(`[${WORKER_NAME}] Post numbers were not saved:`, statsError instanceof Error ? statsError.message : statsError);
  } finally {
    currentJobId = null;
    lastActivityAt = Date.now(); // the browser then closes as usual
    if (authFailed && allIdle()) process.exit(2);
  }
}

function stopTimers() {
  if (heartbeatTimer) {
    clearInterval(heartbeatTimer);
    heartbeatTimer = null;
  }

  if (pollTimer) {
    clearTimeout(pollTimer);
    pollTimer = null;
  }
}

async function registerWorker() {
  const session =
    await ensureFreshSession();

  const userId =
    session.user.id;

  console.log(
    "Worker user:",
    userId
  );

  // One row per worker name. Woody takes over the old "MIB Desktop" row, so his earlier jobs still belong to him.
  const { data: existing, error: readError } =
    await supabase
      .from("desktop_workers")
      .select("id, worker_name")
      .eq("user_id", userId);

  if (readError) {
    throw readError;
  }

  const row = pickWorkerRow(existing, WORKER_NAME);
  const nowIso = new Date().toISOString();
  let data = null;
  let error = null;

  if (row) {
    ({ data, error } =
      await supabase
        .from("desktop_workers")
        .update({ worker_name: WORKER_NAME, status: "online", last_seen: nowIso })
        .eq("id", row.id)
        .select("id")
        .single());
  } else {
    ({ data, error } =
      await supabase
        .from("desktop_workers")
        .insert({ user_id: userId, worker_name: WORKER_NAME, status: "online", last_seen: nowIso })
        .select("id")
        .single());

    if (error?.code === "23505") {
      throw new Error(
        `Could not register ${WORKER_NAME}: the database still allows only one worker per user. ` +
          "Run supabase/audit/12_named_workers.sql in Supabase, then start this worker again."
      );
    }
  }

  if (error) {
    throw error;
  }

  if (!data?.id) {
    throw new Error(
      "Worker registration returned no worker ID."
    );
  }

  workerId =
    data.id;

  console.log(
    `Registered worker ${WORKER_NAME}:`,
    workerId
  );
}

async function heartbeat() {
  if (!workerId || auth.isFatal()) {
    return;
  }

  try {
    await ensureFreshSession();
  } catch (authError) {
    logAuthProblem(
      "Heartbeat authentication error",
      authError
    );
    return;
  }

  const {
    error,
  } =
    await supabase
      .from(
        "desktop_workers"
      )
      .update({
        status:
          "online",

        last_seen:
          new Date().toISOString(),
      })
      .eq(
        "id",
        workerId
      );

  if (error) {
    console.error(
      "Heartbeat error:",
      error.message
    );

    return;
  }

  console.log(
    `[${new Date().toLocaleTimeString()}] ${WORKER_NAME} online`
  );
}

// True when today's finished Facebook group posts (Malaysian day, all computers) have reached the limit.
// If the count cannot be read, this says false: posting is never stopped by a failed lookup.
// Woody (profile) and Patty (page) are counted separately, each with its own limit.
async function facebookLimitReached(jobType) {
  const limit = jobType === PAGE_POST_JOB ? pageDailyPostLimit() : dailyPostLimit();
  if (limit <= 0) return false;

  try {
    const { count, error } = await supabase
      .from("desktop_jobs")
      .select("id", { count: "exact", head: true })
      .eq("job_type", jobType)
      .eq("status", "completed")
      .gte("completed_at", startOfDayIso());

    if (error || typeof count !== "number") return false;

    if (limitReached(count, limit)) {
      console.warn("");
      console.warn("=================================");
      console.warn(`⛔ ${jobType === PAGE_POST_JOB ? PAGE_LIMIT_HIT_MESSAGE : LIMIT_HIT_MESSAGE} (${count} posts today, limit ${limit})`);
      console.warn("=================================");
      console.warn("");
      return true;
    }
  } catch {
    // fall through
  }

  return false;
}

// Saves each finished Facebook group post (with its link) to MIB's facebook_posts table, and marks a
// deleted post as removed. Best effort: a problem here is logged and never fails the job itself.
async function recordFinishedPost(job, result) {
  try {
    if (job.job_type === "facebook_group_post" || job.job_type === PAGE_POST_JOB) {
      const row = postRowFor(job, result);
      if (!row) return;
      if (row.post_url) {
        // A link already saved for an earlier post is not this one's (the new post is not showing yet).
        const { data: known } = await supabase.from("facebook_posts").select("id").eq("post_url", row.post_url).limit(1);
        if (known?.length) row.post_url = null;
      }
      const { error } = await supabase.from("facebook_posts").insert(row);
      if (error) console.error("Could not save the post record (has 14_facebook_posts.sql been run?):", error.message);
    } else if (job.job_type === "facebook_delete_post" || job.job_type === PAGE_DELETE_JOB) {
      const rowId = job.payload?.post_row_id;
      if (!rowId) return;
      const { error } = await supabase
        .from("facebook_posts")
        .update(
          result?.status === "kept"
            ? { status: "posted", error: result.message } // it has likes or comments: still up
            : { status: "removed", removed_at: new Date().toISOString(), error: null }
        )
        .eq("id", rowId);
      if (error) console.error("Could not update the old post's record:", error.message);
      skipClaimsUntil = Date.now() + FB_REMOVE_PAUSE_MS;
    }
  } catch (recordError) {
    console.error("Post record error:", recordError instanceof Error ? recordError.message : recordError);
  }
}

async function recordFailedRemoval(job, message) {
  if ((job.job_type !== "facebook_delete_post" && job.job_type !== PAGE_DELETE_JOB) || !job.payload?.post_row_id) return;
  try {
    await supabase
      .from("facebook_posts")
      .update({ status: "remove_failed", error: String(message).slice(0, 500) })
      .eq("id", job.payload.post_row_id);
  } catch {
    // the job itself is already reported as failed
  }
  skipClaimsUntil = Date.now() + FB_REMOVE_PAUSE_MS;
}

async function completeJob(
  jobId,
  result,
  note = null
) {
  const {
    error,
  } =
    await supabase
      .from(
        "desktop_jobs"
      )
      .update({
        status:
          "completed",

        completed_at:
          new Date().toISOString(),

        // A finished job normally has no error (this clears the daily-limit note a waiting job carried). Any note is shown in the MIB
        // queue under this job.
        error:
          note,
      })
      .eq(
        "id",
        jobId
      )
      .eq(
        "worker_id",
        workerId
      );

  if (error) {
    throw error;
  }

  console.log(
    "✅ Job completed:",
    jobId
  );

  console.log(
    "Result:",
    JSON.stringify(
      result,
      null,
      2
    )
  );
}

async function failJob(
  jobId,
  errorMessage
) {
  const {
    error,
  } =
    await supabase
      .from(
        "desktop_jobs"
      )
      .update({
        status:
          "failed",

        completed_at:
          new Date().toISOString(),

        error:
          errorMessage,
      })
      .eq(
        "id",
        jobId
      )
      .eq(
        "worker_id",
        workerId
      );

  if (error) {
    console.error(
      "Failed to update failed job:",
      error.message
    );

    return;
  }

  console.error(
    "❌ Job failed:",
    jobId
  );

  console.error(
    "Reason:",
    errorMessage
  );
}

async function executeJob(
  job
) {
  /*
  |--------------------------------------------------------------------------
  | LOAD MIB LISTING DATA
  |--------------------------------------------------------------------------
  |
  | iProperty jobs carry the MIB listing ID inside:
  |
  | job.payload.listing_id
  |
  | Load the complete property record from Supabase once here
  | and pass it through the existing job object as job.listing.
  |
  |--------------------------------------------------------------------------
  */

  if (
    job.job_type ===
      "iproperty_create_listing"
  ) {
    const listingId =
      job.payload?.listing_id;

    if (
      listingId === undefined ||
      listingId === null ||
      listingId === ""
    ) {
      throw new Error(
        "iProperty job is missing payload.listing_id."
      );
    }

    console.log("");

    console.log(
      "Loading MIB listing from Supabase..."
    );

    console.log(
      "Listing ID:",
      listingId
    );

    const {
      data: listing,
      error,
    } =
      await supabase
        .from(
          "properties"
        )
        .select("*")
        .eq(
          "id",
          listingId
        )
        .single();

    if (error) {
      throw new Error(
        `Could not load MIB listing #${listingId}: ${error.message}`
      );
    }

    if (!listing) {
      throw new Error(
        `MIB listing #${listingId} was not found.`
      );
    }

    // Stop at once, in plain words, when the listing's own data cannot work on iProperty.
    const { count: photoCount } = await supabase
      .from("property_photos")
      .select("id", { count: "exact", head: true })
      .eq("property_id", listingId);
    const check = checkListing(listing, { photoCount: typeof photoCount === "number" ? photoCount : null });
    check.warnings.forEach((w) => console.log("⚠️ iProperty check:", w));
    if (!check.ok) throw new Error(preflightMessage(listingId, check.problems));

    job.listing =
      listing;

    console.log(
      "✅ MIB listing loaded."
    );

    console.log(
      "Title:",
      listing.title
    );

    console.log(
      "Category:",
      listing.category
    );

    console.log(
      "Purpose:",
      listing.purpose
    );

    console.log(
      "Property Type:",
      listing.property_type
    );

    console.log(
      "Property Sub Type:",
      listing.property_sub_type
    );

    console.log(
      "Unit Type:",
      listing.unit_type
    );

    console.log(
      "Area:",
      listing.area
    );

    console.log(
      "City:",
      listing.city
    );

    console.log(
      "State:",
      listing.state
    );

    console.log(
      "Bedrooms:",
      listing.bedrooms
    );

    console.log(
      "Bathrooms:",
      listing.bathrooms
    );

    console.log(
      "Built-up:",
      listing.built_up
    );

    console.log(
      "Land size:",
      listing.land_size
    );

    console.log(
      "Parking:",
      listing.parking_spaces
    );

    console.log(
      "Furnishing:",
      listing.furnishing
    );

    console.log("");
  }

  switch (
    job.job_type
  ) {
    case "test_job":
    case "background_test":
      return await handleTestJob(
        job
      );

    case "facebook_group_post":
      return await handleFacebookGroupPost(
        job
      );

    // On the profile's own wall (Woody) or the page's own wall (Patty), not in a group.
    case PROFILE_WALL_JOB:
      return await handleTimelinePost(job);

    case PAGE_WALL_JOB:
      return await handleTimelinePost(job, { asPage: true });

    case "facebook_delete_post":
      return await handleFacebookDeletePost(
        job
      );

    // Patty only (see identity.mjs): the same steps, in her own browser, as the page.
    case PAGE_POST_JOB:
      return await handleFacebookGroupPost(job, { asPage: true });

    case PAGE_DELETE_JOB:
      return await handleFacebookDeletePost(job, { asPage: true });

    case "iproperty_create_listing": {
      const session =
        await ensureFreshSession();

      return await handleIpropertyCreateListing(
        job,
        session.access_token
      );
    }

    case "generate_property_video": {
      const session =
        await ensureFreshSession();

      // Loaded on demand so the worker still starts when the optional
      // video module is not installed on this machine.
      const {
        handleGeneratePropertyVideo,
      } = await import(
        "./handlers/videoGeneration.mjs"
      );

      return await handleGeneratePropertyVideo(
        job,
        session.access_token,
        supabase
      );
    }

    case "google_business_post":
      return await handleGoogleBusinessPost(
        job
      );

    case "listing_intake":
      // Becky only (see identity.mjs). Reads a co-broke agent's Facebook post into a draft listing.
      return await handleListingIntake(
        job,
        {
          supabase,
          workerName: WORKER_NAME,
        }
      );

    default:
      throw new Error(
        `No handler registered for job type: ${job.job_type}`
      );
  }
}

async function checkForJobs() {
  if (!workerId || auth.isFatal()) {
    return;
  }

  if (currentJobId) {
    return;
  }

  if (Date.now() < skipClaimsUntil) {
    return;
  }

  // No valid session -> no job is claimed or run.
  try {
    await ensureFreshSession();
  } catch (authError) {
    logAuthProblem(
      "Job polling authentication error",
      authError
    );
    return;
  }

  const {
    data,
    error,
  } =
    await supabase.rpc(
      "claim_next_desktop_job",
      {
        p_worker_id:
          workerId,
      }
    );

  if (error) {
    console.error(
      "Job check error:",
      error.message
    );

    return;
  }

  if (
    !data ||
    data.length === 0
  ) {
    return;
  }

  const job =
    data[0];

  // Safety net: this worker only runs its own kind of job. A job of another kind
  // is put back in the queue for whichever worker can run it (and not looked at again here for a minute).
  if (!canRun(WORKER_NAME, job.job_type)) {
    console.log(
      `${WORKER_NAME} does not run "${job.job_type}" jobs. Putting job ${job.id} back in the queue.`
    );

    await supabase
      .from("desktop_jobs")
      .update({ status: "queued", worker_id: null })
      .eq("id", job.id);

    skipClaimsUntil = Date.now() + 60000;
    return;
  }

  // Daily limit reached: this post is cancelled with the limit message. Other kinds of job carry on as normal.
  if ((job.job_type === "facebook_group_post" || job.job_type === PAGE_POST_JOB) && (await facebookLimitReached(job.job_type))) {
    await failJob(job.id, job.job_type === PAGE_POST_JOB ? PAGE_LIMIT_HIT_MESSAGE : LIMIT_HIT_MESSAGE);
    return;
  }

  lastActivityAt = Date.now();

  currentJobId =
    job.id;

  console.log("");

  console.log(
    "================================="
  );

  console.log(
    "NEW MIB JOB"
  );

  console.log(
    "================================="
  );

  console.log(
    "Job ID:",
    job.id
  );

  console.log(
    "Job Type:",
    job.job_type
  );

  console.log(
    "Payload:",
    JSON.stringify(
      job.payload,
      null,
      2
    )
  );

  console.log(
    "================================="
  );

  console.log("");

  try {
    const result =
      await executeJob(
        job
      );

    await completeJob(
      job.id,
      result
    );

    await recordFinishedPost(job, result);
  } catch (error) {
    const message =
      error instanceof Error
        ? error.message
        : "Unknown job error.";

    await recordFailedRemoval(job, message);

    await failJob(
      job.id,
      message
    );
  } finally {
    currentJobId =
      null;

    lastActivityAt = Date.now();

    // Becky waits a little between links, so Facebook does not see a burst of activity.
    if (job.job_type === "listing_intake") {
      skipClaimsUntil = Date.now() + 45000;
    }

    if (job.job_type === PAGE_POST_JOB || job.job_type === PAGE_WALL_JOB) {
      skipClaimsUntil = Date.now() + PAGE_POST_PAUSE_MS;
    }

    if (authFailed && allIdle()) {
      process.exit(2);
    }
  }
}

async function startWorker() {
  try {
    console.log("");

    console.log(
      "================================="
    );

    console.log(
      `MIB DESKTOP WORKER: ${WORKER_NAME}`
    );

    console.log(
      "================================="
    );

    console.log("");

    await registerWorker();

    console.log(
      "Worker ID:",
      workerId
    );

    console.log("");

    console.log(
      `🟢 ${WORKER_NAME} ONLINE`
    );

    console.log("");

    await heartbeat();

    heartbeatTimer =
      setInterval(
        heartbeat,
        30000
      );

    // One check at a time, then wait (5 s while busy, 15 s when quiet).
    const schedulePoll = () => {
      pollTimer = setTimeout(async () => {
        try {
          await checkForJobs();
          await nightlyStatsWhenQuiet();
          await closePostingBrowsersWhenQuiet();
        } catch (pollError) {
          console.error("Job polling error:", pollError instanceof Error ? pollError.message : pollError);
        } finally {
          // stopTimers() sets pollTimer to null: then no further check is scheduled.
          if (pollTimer !== null) schedulePoll();
        }
      }, pollDelayMs(Date.now(), lastActivityAt));
    };

    schedulePoll();
    await checkForJobs();
  } catch (error) {
    console.error("");

    console.error(
      `🔴 ${WORKER_NAME} startup failed:`
    );

    console.error(
      error
    );

    console.error("");

    // Alone, a failed start ends the process, as before. With another worker running, the others carry on.
    if (exitOnStartFail) {
      process.exit(1);
    }

    stopTimers();
  }
}

return {
  name: WORKER_NAME,
  start: startWorker,
  stopTimers,
  isBusy: () => currentJobId !== null,
};
}

for (const name of WORKER_NAMES) {
  // Woody failing to start ends the app, as it always did. Becky failing (for example before the database
  // change for named workers has been run) never takes Woody down, and neither does Patty.
  lanes.push(createLane(name, { exitOnStartFail: WORKER_NAMES.length === 1 || (name !== INTAKE_WORKER && name !== PAGE_WORKER) }));
}

for (const lane of lanes) {
  lane.start();
}

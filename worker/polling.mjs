/*
|--------------------------------------------------------------------------
| JOB POLLING SPEED (pure, unit-tested)
|--------------------------------------------------------------------------
|
| Every check for a job is one request to Supabase, and every request is written
| to Supabase's logs (which have a free monthly allowance). Checking every 5
| seconds around the clock is about 17,000 requests a day, almost all of them
| "no job yet".
|
| So the worker checks fast (every 5 s) only while jobs are being worked on, and
| for 2 minutes after the last one (jobs often come in a batch, such as several
| Facebook groups). When it has been quiet longer than that it checks every
| 15 s. A new job therefore waits at most about 15 seconds to start.
|
*/

export const FAST_POLL_MS = 5_000;
export const IDLE_POLL_MS = 15_000;
/** How long after the last job (or start-up) the worker keeps checking fast. */
export const FAST_WINDOW_MS = 2 * 60_000;

/** Milliseconds to wait before the next check for a job. */
export function pollDelayMs(now, lastActivityAt) {
  if (!Number.isFinite(lastActivityAt)) return FAST_POLL_MS;
  const quiet = now - lastActivityAt;
  return quiet < FAST_WINDOW_MS ? FAST_POLL_MS : IDLE_POLL_MS;
}

/*
|--------------------------------------------------------------------------
| CLOSE THE POSTING BROWSERS WHEN THE QUEUE IS QUIET (pure, unit-tested)
|--------------------------------------------------------------------------
|
| The workers keep one Chrome open per site (Woody: Facebook, Google; Becky: iProperty) so a batch
| of jobs does not reopen it every time. Once no job has run for a while, close
| them: it frees memory, and a closed Chrome never keeps the profile locked.
| The next job simply opens it again (the logins are kept in the profile).
|
*/

/** Default: close after 90 seconds with no job. MIB_BROWSER_IDLE_CLOSE_SECONDS=0 turns it off. */
export const DEFAULT_IDLE_CLOSE_MS = 90_000;

export function idleCloseMs(env = process.env) {
  const raw = env.MIB_BROWSER_IDLE_CLOSE_SECONDS;
  if (raw === undefined || String(raw).trim() === "") return DEFAULT_IDLE_CLOSE_MS;
  const seconds = Number(raw);
  if (!Number.isFinite(seconds) || seconds < 0) return DEFAULT_IDLE_CLOSE_MS;
  return seconds * 1000;
}

/** True when it is time to close the browsers: idle long enough, and not already closed for this quiet spell. */
export function shouldCloseBrowsers({ busy, now, lastActivityAt, closedForActivityAt, idleMs }) {
  if (busy || !(idleMs > 0) || !Number.isFinite(lastActivityAt)) return false;
  if (closedForActivityAt === lastActivityAt) return false;
  return now - lastActivityAt >= idleMs;
}

import { execFile } from "node:child_process";
import { promisify } from "node:util";

const run = promisify(execFile);

// Chrome says one of these when the profile folder is already held by another Chrome
// (for example a window that was "closed" but Chrome kept running on a Mac).
export function isProfileLockError(error) {
  const text = String(error?.message || error || "");
  return /Opening in existing browser session|profile is already in use|ProcessSingleton|SingletonLock/i.test(text);
}

// From `ps -axo pid=,command=` output: the pids of Chrome processes using EXACTLY this profile folder.
// Other profiles, the normal Chrome and this process itself are never matched.
export function findProfilePids(psOutput, profileDir, selfPid = process.pid) {
  const marker = `--user-data-dir=${profileDir}`;
  const pids = [];
  for (const line of String(psOutput || "").split("\n")) {
    const m = line.match(/^\s*(\d+)\s+(.*)$/);
    if (!m) continue;
    const pid = Number(m[1]);
    if (pid === selfPid) continue;
    const cmd = m[2];
    const at = cmd.indexOf(marker);
    if (at === -1) continue;
    const after = cmd[at + marker.length];
    if (after !== undefined && after !== " ") continue; // a longer folder name that merely starts the same
    pids.push(pid);
  }
  return pids;
}

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

// Close any leftover Chrome holding this profile. Mac and Linux only; on Windows it does nothing.
export async function closeLeftoverProfileBrowser(profileDir, log = console) {
  if (process.platform === "win32") return false;
  let out = "";
  try {
    out = (await run("ps", ["-axo", "pid=,command="], { maxBuffer: 20 * 1024 * 1024 })).stdout;
  } catch {
    return false;
  }
  const pids = findProfilePids(out, profileDir);
  if (pids.length === 0) return false;
  log.log?.(`Closing a leftover browser that is holding the profile (${pids.length} process(es))`);
  for (const pid of pids) {
    try { process.kill(pid, "SIGTERM"); } catch { /* already gone */ }
  }
  await sleep(2500);
  for (const pid of pids) {
    try { process.kill(pid, 0); process.kill(pid, "SIGKILL"); } catch { /* gone */ }
  }
  await sleep(500);
  return true;
}

// Same as chromium.launchPersistentContext, but if the profile is locked by a leftover Chrome
// it closes that one and tries once more.
export async function launchPersistentContextSafe(profileDir, options) {
  const { chromium } = await import("playwright"); // loaded here so the helper's logic can be tested without a browser
  try {
    return await chromium.launchPersistentContext(profileDir, options);
  } catch (error) {
    if (!isProfileLockError(error)) throw error;
    const closed = await closeLeftoverProfileBrowser(profileDir);
    if (!closed) throw error;
    return await chromium.launchPersistentContext(profileDir, options);
  }
}

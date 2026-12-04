import test from "node:test";
import assert from "node:assert/strict";
import { isProfileLockError, findProfilePids } from "./profileLaunch.mjs";

const DIR = "/Users/max/MIB/facebook-profile";
const ps = [
  `  101 /Applications/Google Chrome.app/Contents/MacOS/Google Chrome --user-data-dir=${DIR} --remote-debugging-pipe about:blank`,
  `  102 /Applications/Google Chrome.app/Contents/Frameworks/Helper --type=renderer --user-data-dir=${DIR}`,
  `  103 /Applications/Google Chrome.app/Contents/MacOS/Google Chrome --user-data-dir=${DIR}-becky --x`,
  `  104 /Applications/Google Chrome.app/Contents/MacOS/Google Chrome --user-data-dir=/Users/max/MIB/iproperty-profile`,
  `  105 /Applications/Google Chrome.app/Contents/MacOS/Google Chrome`,
  `  106 node worker/worker.mjs`,
].join("\n");

test("detects the locked-profile errors", () => {
  assert.ok(isProfileLockError(new Error("Opening in existing browser session. This usually means that the profile is already in use")));
  assert.ok(isProfileLockError("ProcessSingleton failed"));
  assert.ok(!isProfileLockError(new Error("Timeout 30000ms exceeded")));
});

test("only the exact profile's processes are matched", () => {
  assert.deepEqual(findProfilePids(ps, DIR, 999), [101, 102]);
});

test("never matches this process, other profiles or the normal Chrome", () => {
  assert.deepEqual(findProfilePids(ps, DIR, 101), [102]);
  assert.deepEqual(findProfilePids(ps, "/Users/max/MIB/other", 999), []);
  assert.deepEqual(findProfilePids("", DIR), []);
});

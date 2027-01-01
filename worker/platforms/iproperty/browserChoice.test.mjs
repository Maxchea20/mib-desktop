import test from "node:test";
import assert from "node:assert/strict";
import path from "node:path";
import { bravePaths, ipropertyBrowser } from "./browserChoice.mjs";

const env = { ProgramFiles: "PF" };
const home = "HOME";
const brave = bravePaths(env, home)[0];
const installed = { exists: (file) => file === brave, home };

test("Brave is used when it is installed, with its own profile folder", () => {
  assert.deepEqual(ipropertyBrowser(env, installed), {
    name: "Brave",
    profileDir: path.join(home, "MIB", "iproperty-brave-profile"),
    launch: { executablePath: brave },
  });
});

test("without Brave, the old browser and the old profile are used", () => {
  const choice = ipropertyBrowser(env, { exists: () => false, home });
  assert.deepEqual(choice, { name: "Chrome", profileDir: path.join(home, "MIB", "iproperty-profile"), launch: {} });
});

test("IPROPERTY_BROWSER=chrome goes back to the old browser", () => {
  const choice = ipropertyBrowser({ ...env, IPROPERTY_BROWSER: "chrome", MIB_BROWSER_CHANNEL: "chrome" }, installed);
  assert.equal(choice.name, "Chrome");
  assert.deepEqual(choice.launch, { channel: "chrome" });
});

test("a profile folder set in .env is kept", () => {
  assert.equal(ipropertyBrowser({ ...env, IPROPERTY_PROFILE_DIR: "X" }, installed).profileDir, "X");
});

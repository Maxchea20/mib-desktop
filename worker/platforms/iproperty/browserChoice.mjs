import fs from "node:fs";
import os from "node:os";
import path from "node:path";

import { browserChannelOption } from "../../browserChannel.mjs";

/** Where Brave is normally installed on Windows, Mac and Linux. */
export function bravePaths(env = process.env, home = os.homedir()) {
  const windows = [env.ProgramFiles, env["ProgramFiles(x86)"], env.LOCALAPPDATA]
    .filter(Boolean)
    .map((dir) => path.join(dir, "BraveSoftware", "Brave-Browser", "Application", "brave.exe"));
  return [
    ...windows,
    "/Applications/Brave Browser.app/Contents/MacOS/Brave Browser",
    path.join(home, "Applications", "Brave Browser.app", "Contents", "MacOS", "Brave Browser"),
    "/usr/bin/brave-browser",
  ];
}

/**
 * Becky opens iProperty in Brave. Without Brave on the computer, or with IPROPERTY_BROWSER=chrome in .env,
 * she uses the same browser as before. Each browser keeps its own profile folder: one folder must not be
 * opened by two different browsers. This is never the owner's own Brave profile, which is locked while it is open.
 */
export function ipropertyBrowser(env = process.env, { exists = fs.existsSync, home = os.homedir() } = {}) {
  const wanted = String(env.IPROPERTY_BROWSER || "brave").trim().toLowerCase();
  const brave = wanted === "brave" ? bravePaths(env, home).find((file) => exists(file)) : undefined;
  const folder = brave ? "iproperty-brave-profile" : "iproperty-profile";
  return {
    name: brave ? "Brave" : "Chrome",
    profileDir: env.IPROPERTY_PROFILE_DIR || path.join(home, "MIB", folder),
    launch: brave ? { executablePath: brave } : browserChannelOption(env),
  };
}

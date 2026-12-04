// Optional: use the Chrome installed on this computer instead of Playwright's
// own Chromium. Needed on older Macs (macOS 13) where Playwright no longer
// ships a Chromium build. Set MIB_BROWSER_CHANNEL=chrome in .env to turn it on.
// Unset (the default, e.g. on Windows) = exactly the old behaviour.
export function browserChannelOption(env = process.env) {
  const channel = String(env.MIB_BROWSER_CHANNEL || "").trim();
  return channel ? { channel } : {};
}

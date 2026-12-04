import fs from "node:fs";
import os from "node:os";
import path from "node:path";

/*
| Runs one step of the iProperty form. When it fails, a screenshot, the address and the words on the page are
| kept on this PC (~/MIB/iproperty-debug), and the error names the step, so the exact screen can be seen
| and fixed instead of guessed at.
*/

export const debugDir = () => process.env.MIB_IPROPERTY_DEBUG_DIR || path.join(os.homedir(), "MIB", "iproperty-debug");
const safe = (s) => String(s).toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "");

export async function saveFailure(page, jobId, step, error) {
  let where = "";
  try {
    const dir = debugDir();
    fs.mkdirSync(dir, { recursive: true });
    const base = path.join(dir, `job-${String(jobId).slice(0, 8)}-${safe(step)}`);
    let body = "";
    try {
      body = (await page.evaluate(() => document.body?.innerText ?? "")).slice(0, 6000);
    } catch {
      /* the page may be gone */
    }
    fs.writeFileSync(`${base}.txt`, [`STEP: ${step}`, `URL: ${(() => { try { return page.url(); } catch { return "?"; } })()}`, `ERROR: ${error instanceof Error ? error.message : error}`, "", "PAGE TEXT:", body || "(none)"].join("\n"));
    try {
      await page.screenshot({ path: `${base}.png`, fullPage: true, timeout: 8000 });
    } catch {
      /* no screenshot */
    }
    where = dir;
  } catch {
    /* the debug copy is only a help */
  }
  return where;
}

export async function runStep(page, jobId, name, fn) {
  try {
    return await fn();
  } catch (e) {
    const message = e instanceof Error ? e.message : String(e);
    const dir = await saveFailure(page, jobId, name, e);
    const err = new Error(`iProperty step "${name}" failed: ${message}${dir ? ` (screenshot and page text saved in ${dir})` : ""}`);
    err.cause = e;
    throw err;
  }
}

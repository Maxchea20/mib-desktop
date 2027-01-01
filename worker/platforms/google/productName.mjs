/*
| Google allows 58 for a product name, but counts bytes: "…", "–" and Chinese characters take 3 each.
| The box itself still shows 58/58, and Publish only flashes "Product name too long".
*/
export const NAME_MAX_BYTES = 58;
const bytes = (text) => Buffer.byteLength(text, "utf8");

/** The listing's title, cut at a whole word so that Google accepts it. */
export function productName(title, max = NAME_MAX_BYTES) {
  const clean = String(title ?? "").replace(/\s+/g, " ").trim();
  if (bytes(clean) <= max) return clean;

  let cut = "";
  for (const char of clean) {
    if (bytes(cut + char) > max) break;
    cut += char;
  }
  // Not in the middle of a word, unless that would lose more than half (Chinese has no spaces).
  const space = cut.lastIndexOf(" ");
  if (clean[cut.length] !== " " && space > cut.length / 2) cut = cut.slice(0, space);
  return cut.replace(/[\s|,;:@&(\[/\-–—]+$/u, "");
}

/** Google's own complaint after pressing Publish. */
export const PUBLISH_COMPLAINT = /too long|try a shorter|something went wrong|try again|couldn.t (?:be )?(?:add|save|publish)/i;

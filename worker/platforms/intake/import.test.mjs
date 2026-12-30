import test from "node:test";
import assert from "node:assert/strict";
import sharp from "sharp";
import { mainPicture } from "./import.mjs";

const make = (width, height) => sharp({ create: { width, height, channels: 3, background: "#88aa66" } });

test("a JPEG that already fits is kept exactly as it came", async () => {
  const buf = await make(1200, 900).jpeg().toBuffer();
  assert.ok((await mainPicture(buf)) === buf);
});

test("a big photo is shrunk to 1600 px", async () => {
  const m = await sharp(await mainPicture(await make(2048, 1152).jpeg().toBuffer())).metadata();
  assert.deepEqual([m.format, m.width, m.height], ["jpeg", 1600, 900]);
});

test("hidden details such as the location are never kept, and another format becomes a JPEG", async () => {
  const withExif = await make(800, 600).withExif({ IFD0: { Copyright: "x" } }).jpeg().toBuffer();
  const m = await sharp(await mainPicture(withExif)).metadata();
  assert.equal(m.exif, undefined);
  assert.equal((await sharp(await mainPicture(await make(800, 600).png().toBuffer())).metadata()).format, "jpeg");
});

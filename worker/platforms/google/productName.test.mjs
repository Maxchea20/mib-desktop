import test from "node:test";
import assert from "node:assert/strict";
import { NAME_MAX_BYTES, productName, PUBLISH_COMPLAINT } from "./productName.mjs";

const size = (s) => Buffer.byteLength(s, "utf8");

test("a short title is not changed", () => {
  assert.equal(productName("  Villa D'Polo  @ Tiger Lane, Ipoh "), "Villa D'Polo @ Tiger Lane, Ipoh");
  assert.equal(productName("a".repeat(58)), "a".repeat(58));
});

test("the title Google refused is cut at a whole word, with no dots", () => {
  assert.equal(productName("Lapangan Perdana, Ipoh | Freehold Corner Semi-Detached House"), "Lapangan Perdana, Ipoh | Freehold Corner Semi-Detached");
});

test("no loose sign is left at the end", () => {
  assert.equal(productName("Double Storey Semi-Detached House in Bandar Seri Botani | Ipoh Perak"), "Double Storey Semi-Detached House in Bandar Seri Botani");
});

test("Chinese and emoji titles stay inside the limit and are never split", () => {
  for (const t of ["怡保永久地契双层半独立式洋房出售五房三浴屋外还有宽敞的空地", "🏡".repeat(30)]) {
    const n = productName(t);
    assert.ok(size(n) <= NAME_MAX_BYTES && size(n) > 50);
    assert.ok(t.startsWith(n) && !n.includes("\uFFFD"));
  }
});

test("knows Google's complaint from its success screen", () => {
  assert.match("Product name too long. Try a shorter name.", PUBLISH_COMPLAINT);
  assert.doesNotMatch("Your product is being added. This may take a few or up to 30 minutes to appear in your store", PUBLISH_COMPLAINT);
});

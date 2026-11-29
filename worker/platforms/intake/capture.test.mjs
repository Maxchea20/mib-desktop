import test from "node:test";
import assert from "node:assert/strict";
import { hiddenPhotoCount, mergePhotos } from "./capture.mjs";

test("'+6' on the last picture of the grid is read as 6 hidden photos, a phone number is not", () => {
  assert.equal(hiddenPhotoCount("Selling price RM350k\n+6\n#OwnerWelcomeToList"), 6);
  assert.equal(hiddenPhotoCount("Contact Valrine at +60165037588 for viewing"), 0);
  assert.equal(hiddenPhotoCount("call +60 16 503 7588"), 0);
  assert.equal(hiddenPhotoCount("+10"), 10);
  assert.equal(hiddenPhotoCount(""), 0);
  assert.equal(hiddenPhotoCount(undefined), 0);
});

const U = (path) => `https://scontent.fkul6-4.fna.fbcdn.net/v/t39/${path}`;

test("viewer photos come first, grid photos the viewer missed come after, each photo once", () => {
  const viewer = [U("1_n.jpg?stp=large"), U("2_n.jpg?stp=large")];
  const grid = [U("2_n.jpg?stp=small"), U("3_n.jpg?stp=small")];
  assert.deepEqual(mergePhotos(viewer, grid), [U("1_n.jpg?stp=large"), U("2_n.jpg?stp=large"), U("3_n.jpg?stp=small")]);
  assert.deepEqual(mergePhotos([], grid), grid);
  assert.deepEqual(mergePhotos(viewer, []), viewer);
});

test("there is a limit on how many photos are kept", () => {
  const many = Array.from({ length: 40 }, (_, i) => U(`${i}_n.jpg`));
  assert.equal(mergePhotos(many, []).length, 20);
  assert.equal(mergePhotos(many, [], 5).length, 5);
});

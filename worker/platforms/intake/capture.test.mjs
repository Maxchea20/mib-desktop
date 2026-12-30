import test from "node:test";
import assert from "node:assert/strict";
import { hiddenPhotoCount, mergePhotos, chooseCandidate, collectFullPhotos, facebookSizes, isPreview, isSmallCopy, salePhotos, PROPERTY_WORDS, PANEL_TEXT } from "./capture.mjs";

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

const C = (kind, text, postLike = false) => ({ kind, label: kind, region: { id: kind + text.length }, text, postLike });
const POST = "FOR RENT - WAREHOUSE @ BERCHAM, IPOH. Land Size: 22,655 sqft. Asking Rental: RM13,000/month (Nego). Contact for viewing.";
const CHAT = "Active contacts: Ah Seng, Mary Tan, Kumar, Siti, and many other friends and groups you follow on Facebook, birthdays today and more";

test("property words are recognised", () => {
  for (const t of ["RM13,000/month", "FOR SALE double storey", "Land Size 22,655 sqft", "9 acres leasehold", "Harga jual RM350k", "disewa kedai"]) assert.ok(PROPERTY_WORDS.test(t), t);
  assert.ok(!PROPERTY_WORDS.test("Active contacts: Ah Seng, Mary Tan, birthdays today"));
});

test("the post pop-up about property beats a longer chat panel and the feed behind", () => {
  const picked = chooseCandidate([C("main", "Home feed. " + CHAT + CHAT), C("dialog", CHAT + CHAT + CHAT), C("dialog", "Valrine's Post " + POST + " Comment as Ck Max", true)]);
  assert.match(picked.text, /WAREHOUSE/);
  assert.equal(picked.tier, 0);
});

test("with no pop-up, an article about property is used, not a chat panel", () => {
  const picked = chooseCandidate([C("dialog", CHAT + CHAT + CHAT), C("article", "Some other post about cats and dogs, nothing to see here at all"), C("article", POST), C("main", CHAT)]);
  assert.match(picked.text, /WAREHOUSE/);
  assert.equal(picked.kind, "article");
});

test("when no part talks about property, a post-like pop-up is the best guess, and a chat panel is the last choice", () => {
  const a = chooseCandidate([C("dialog", CHAT), C("dialog", "Someone's Post with only a photo and a long caption about nothing in particular here", true)]);
  assert.equal(a.postLike, true);
  const b = chooseCandidate([C("dialog", CHAT), C("main", "The page has little text but it is the main part of the page")]);
  assert.equal(b.kind, "main");
  const c = chooseCandidate([C("dialog", CHAT)]);
  assert.equal(c.kind, "dialog");
  assert.equal(chooseCandidate([C("main", "short")]), null);
});

const CHAT_REAL = "ChatsAllHas new contentUnreadGroupsCommunitiesMoreAllHas new contentUnreadGroupsCommunitiesChat history is missingEnter your PIN to restore chat history. Ah Seng, Mary Tan, Kumar, Siti and many more";

test("the Messenger chat panel Becky once read as the post is recognised as a panel", () => {
  assert.ok(PANEL_TEXT.test(CHAT_REAL));
  assert.ok(PANEL_TEXT.test("Notifications\nNew\nEarlier"));
  assert.ok(!PANEL_TEXT.test("Valrine's Post Selling price : RM350k. Peaceful environment, chats welcome"));
});

test("a long chat panel is never chosen over the real post, even when it has more text", () => {
  const post = "Valrine Ipoh Perak Property's Post Selling price : RM350k. Peaceful environment. Comment as Ck Max";
  const picked = chooseCandidate([C("dialog", CHAT_REAL + CHAT_REAL + CHAT_REAL), C("dialog", post, true), C("main", "Home")]);
  assert.match(picked.text, /RM350k/);
  // if the post is a plain article on the page, it is still found
  const article = chooseCandidate([C("dialog", CHAT_REAL), C("article", "FOR SALE terrace house RM430,000 Taman Canning 3 bedrooms")]);
  assert.equal(article.kind, "article");
});

test("if only a panel exists, it is returned so the failure can say what was on the page", () => {
  assert.equal(chooseCandidate([C("dialog", CHAT_REAL)]).kind, "dialog");
});

const FB = (name, given, max = "2048x1152") => U(`${name}_n.jpg?stp=dst-jpg_tt6&cstp=mx${max}&ctp=s${given}`);

test("a small preview is told apart from the full photo", () => {
  assert.deepEqual(facebookSizes(FB("1", "590x590")), { given: 590, max: 2048 });
  assert.ok(isSmallCopy(FB("1", "590x590"), 590, 332));
  assert.ok(isSmallCopy(FB("1", "590x590")));
  assert.ok(!isSmallCopy(FB("1", "2048x1152"), 2048, 1152));
  // the biggest Facebook has is itself small: nothing better exists
  assert.ok(!isSmallCopy(FB("1", "1080x810", "1080x810"), 1080, 810));
  // an address without sizes is not called small
  assert.ok(!isSmallCopy(U("1_n.jpg"), 500, 400));
  assert.ok(!isSmallCopy("not an address"));
});

test("960 px is good enough, 590 px is called a preview", () => {
  assert.ok(isPreview(FB("1", "590x590")));
  assert.ok(!isPreview(FB("1", "960x960", "1280x960")));
  assert.ok(!isPreview(FB("1", "590x443", "590x443")));
});

test("a sale page gives its own numbered photos once each, not the other listings", () => {
  const img = (n, label, inLink = false) => ({ src: FB(n, "960x960"), w: 960, h: 720, label, inLink });
  assert.deepEqual(salePhotos([img("1", ""), img("1", "View photo 1"), img("2", "View photo 2"), img("9", "", true)]), [FB("1", "960x960"), FB("2", "960x960")]);
  assert.deepEqual(salePhotos([img("9", "", true), img("1", "")]), [FB("1", "960x960")]);
  assert.deepEqual(salePhotos([]), []);
});

test("a photo the viewer missed is opened by itself, and the full copy wins", async () => {
  const links = ["1", "2", "3"].map((n) => ({ href: `h${n}`, key: `${n}_n.jpg` }));
  const asked = [];
  const pages = { h1: [], h2: [FB("2", "2048x1152"), FB("3", "590x590"), FB("4", "2048x1152")], h3: [FB("3", "2048x1152")] };
  const got = await collectFullPhotos({ links, tries: 4, walk: async (h) => (asked.push(h), pages[h]) });
  assert.deepEqual(asked, ["h1", "h2", "h3"]);
  assert.deepEqual(got, [FB("2", "2048x1152"), FB("3", "2048x1152"), FB("4", "2048x1152")]);
});

test("when the first walk gives everything the viewer is opened once", async () => {
  let n = 0;
  const got = await collectFullPhotos({ links: [{ href: "h1", key: "1_n.jpg" }], walk: async () => (n++, [FB("1", "2048x1152"), FB("2", "2048x1152")]) });
  assert.equal(n, 1);
  assert.equal(got.length, 2);
  assert.deepEqual(await collectFullPhotos({ links: [], walk: async () => [] }), []);
});

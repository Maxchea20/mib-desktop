import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { checkListing, preflightMessage } from "./preflight.mjs";
import { normalizeCategory } from "./listingType.mjs";
import { exactOption } from "./location.mjs";
import { runStep } from "./steps.mjs";

const good = { id: 5, category: "Residential", purpose: "For Sale", price: 650000, area: "Taman Canning", city: "Ipoh", state: "Perak", property_type: "Semi-Detached House", property_sub_type: "Semi-Detached House", postal_code: "31400", tenure: "Freehold", title_type: "Individual", unit_type: "Intermediate", headline: "Semi-D in Ipoh Garden South", description: "A semi-detached house.", bedrooms: 3, built_up: "1300" };

test("a complete listing passes", () => {
  const r = checkListing(good, { photoCount: 5 });
  assert.equal(r.ok, true);
  assert.deepEqual(r.problems, []);
});
test("missing basics stop the job, in plain words", () => {
  const r = checkListing({ id: 1, category: "", purpose: "", price: 0, area: "", city: "", state: "" });
  assert.equal(r.ok, false);
  assert.ok(r.problems.length >= 5);
  assert.match(preflightMessage(1, r.problems), /^Listing #1 is not ready for iProperty: .*no category.*no purpose.*no price/);
});
test("an unknown category is rejected, Land is accepted", () => {
  assert.equal(checkListing({ ...good, category: "Villa" }).ok, false);
  assert.equal(checkListing({ ...good, category: "Land", property_type: null, property_sub_type: null, unit_type: null, land_type: "Agricultural Land", built_up: null, land_size: "2 acres" }).ok, true);
});
test("optional details only warn", () => {
  const r = checkListing({ ...good, bedrooms: null, built_up: "" }, { photoCount: 0 });
  assert.equal(r.ok, true);
  assert.ok(r.warnings.length >= 3);
});
test("iProperty files Industrial and Land under Commercial", () => {
  assert.equal(normalizeCategory("Residential"), "Residential");
  assert.equal(normalizeCategory("Commercial"), "Commercial");
  assert.equal(normalizeCategory("Industrial"), "Commercial");
  assert.equal(normalizeCategory("Land"), "Commercial");
  assert.equal(normalizeCategory("Land", "Residential Land"), "Residential");
  assert.throws(() => normalizeCategory("Villa"), /Unsupported/);
});
test("a failed step names itself and keeps a copy of the screen", async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "ipdebug-"));
  process.env.MIB_IPROPERTY_DEBUG_DIR = dir;
  const page = { url: () => "https://x/y", evaluate: async () => "Some words on the page", screenshot: async ({ path: p }) => fs.writeFileSync(p, "png") };
  await assert.rejects(() => runStep(page, "abcdef12-3456", "Unit details", async () => { throw new Error("Could not find Bedrooms"); }), /iProperty step "Unit details" failed: Could not find Bedrooms/);
  const files = fs.readdirSync(dir).sort();
  assert.deepEqual(files, ["job-abcdef12-unit-details.png", "job-abcdef12-unit-details.txt"]);
  assert.match(fs.readFileSync(path.join(dir, files[1]), "utf8"), /Some words on the page/);
  assert.equal(await runStep(page, "x", "Fine", async () => 7), 7);
  delete process.env.MIB_IPROPERTY_DEBUG_DIR;
});

test("everything iProperty's form needs is named at once, with the form's own labels", () => {
  const r = checkListing({ ...good, postal_code: "", title_type: null, unit_type: "", headline: "", description: "" }, { photoCount: 3 });
  assert.equal(r.ok, false);
  assert.equal(r.problems.length, 1);
  assert.match(r.problems[0], /Fill in Unit type, Postal code, Title type, Headline, Description on the listing's Edit page/);
});
test("industrial land needs no unit type", () => {
  const r = checkListing({ ...good, category: "Industrial", property_type: "Industrial", property_sub_type: "Industrial Land", unit_type: null, land_size: "2 acres" });
  assert.equal(r.ok, true);
});

test("a place or a word iProperty does not have stops the job before the browser opens", () => {
  const stop = (x, re) => {
    const r = checkListing({ ...good, ...x }, { photoCount: 5 });
    assert.equal(r.ok, false);
    assert.match(r.problems.join(" "), re);
  };
  stop({ area: "Sunway City Ipoh" }, /It is under Ulu Kinta/);
  stop({ area: "TigerLane" }, /not a township in Ipoh/);
  stop({ city: "Nowhere" }, /not a city in Perak/);
  stop({ state: "Singapore" }, /not a state/);
  stop({ title_type: "Master Title" }, /Title type "Master Title"/);
  stop({ postal_code: "3140" }, /5 digits/);
  stop({ property_type: "Condominium", property_sub_type: null }, /by hand/);
  stop({ category: "Land", land_type: "Agricultural Land", land_size: "148.8" }, /no unit/);
});
test("the option must be exactly the word", () => {
  assert.equal(exactOption(["Ipoh Garden South", "Ipoh Garden"], "ipoh garden"), 1);
  assert.equal(exactOption(["Ipoh Garden South"], "Ipoh Garden"), -1);
  assert.equal(exactOption([], "Ipoh"), -1);
});

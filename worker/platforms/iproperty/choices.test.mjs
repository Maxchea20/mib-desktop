import test from "node:test";
import assert from "node:assert/strict";
import { CITIES_BY_STATE, TOWNSHIPS } from "./locations.mjs";
import { STATES, SUB_TYPES, TENURES, TITLE_TYPES, UNIT_TYPES, LAND_TYPES, checkLocation, checkType, hasUnitType, landArea, landTypeName, townshipsOf, typeOnIproperty } from "./choices.mjs";

test("the lists are complete and clean", () => {
  assert.equal(STATES.length, 16);
  assert.equal(CITIES_BY_STATE.Perak.length, 134);
  assert.deepEqual(Object.keys(TOWNSHIPS.Perak).sort(), [...CITIES_BY_STATE.Perak].sort());
  assert.equal(TOWNSHIPS.Perak.Ipoh.length, 499);
  for (const list of [...Object.values(CITIES_BY_STATE), ...Object.values(TOWNSHIPS.Perak)]) {
    assert.equal(new Set(list).size, list.length);
    assert.ok(list.every((x) => x && x === x.trim() && x !== "Other" && !/[#%|>]/.test(x)));
  }
});
test("a right place passes, a wrong city is corrected only when it is certain", () => {
  assert.equal(checkLocation({ state: "Perak", city: "Ipoh", area: "Tiger Lane" }).ok, true);
  assert.equal(checkLocation({ state: "Perak", city: "Ipoh", area: "" }).ok, true);
  const r = checkLocation({ state: "Perak", city: "Ipoh", area: "Sunway City Ipoh" });
  assert.equal(r.ok, false);
  assert.deepEqual(r.fix, { city: "Ulu Kinta" });
  const two = checkLocation({ state: "Perak", city: "Ipoh", area: "Taman Cicely" });
  assert.deepEqual(two.fix, { city: "Teluk Intan" });
  const unknown = checkLocation({ state: "Perak", city: "Ipoh", area: "TigerLane" });
  assert.equal(unknown.ok, false);
  assert.equal(unknown.fix, null);
  assert.equal(checkLocation({ state: "Perak", city: "Tronoh", area: "Taman X" }).ok, false);
  assert.equal(checkLocation({ state: "Perak", city: "", area: "" }).ok, false);
  assert.equal(checkLocation({ state: "Selangor", city: "Ipoh", area: "" }).ok, false);
});
test("a city typed as the township is recognised", () => {
  const r = checkLocation({ state: "Perak", city: "", area: "Gopeng" });
  assert.deepEqual(r.fix, { city: "Gopeng", area: "" });
  assert.match(checkLocation({ state: "Perak", city: "Ipoh", area: "Tambun" }).problems[0], /a city on iProperty/);
});
test("Ipoh Garden is offered under iProperty's name", () => {
  for (const [said, name] of [["Ipoh Garden", "Taman Ipoh Baru"], ["Ipoh Garden East", "Taman Ipoh Timur"], ["ipoh garden south", "Taman Ipoh Selatan"]]) {
    const r = checkLocation({ state: "Perak", city: "Ipoh", area: said });
    assert.equal(r.ok, false);
    assert.deepEqual(r.fix, { city: "Ipoh", area: name });
    assert.equal(checkLocation({ state: "Perak", ...r.fix }).ok, true);
  }
});
test("only capitals differ: accepted, with iProperty's spelling offered", () => {
  const r = checkLocation({ state: "Perak", city: "Ipoh", area: "tiger lane" });
  assert.equal(r.ok, true);
  assert.deepEqual(r.fix, { area: "Tiger Lane" });
});
test("other states say their townships are not read yet", () => {
  assert.equal(townshipsOf("Selangor", "Kota Damansara"), null);
  assert.equal(checkLocation({ state: "Selangor", city: "Kota Damansara", area: "Anything" }).unread, true);
});
test("land is filed where iProperty files it", () => {
  const on = (land_type) => typeOnIproperty({ category: "Land", land_type });
  assert.deepEqual(on("Residential Land"), { group: "Residential", type: "Residential Land", sub: "Residential Land", landTitle: "Residential", unit: "" });
  assert.equal(on("Agriculture Land").type, "Agricultural");
  assert.equal(on("Industrial Land").type, "Industrial");
  assert.equal(on("").group, "");
  assert.equal(landTypeName("Agriculture Land"), "Agricultural Land");
});
test("land and hotels have no unit type", () => {
  for (const s of [...LAND_TYPES, "Bungalow Land", "Hotel / Resort"]) assert.equal(hasUnitType(s), false, s);
  assert.equal(hasUnitType("Bungalow"), true);
  const on = typeOnIproperty({ category: "Industrial", property_type: "Industrial", property_sub_type: "Industrial Land", unit_type: "Intermediate", land_type: "Agricultural" });
  assert.equal(on.unit, "");
  assert.equal(on.landTitle, "Agricultural");
});
test("words iProperty does not have are named", () => {
  const p = checkType({ category: "Residential", property_type: "Terrace / Link House", property_sub_type: "2-storey Terraced House", tenure: "Freehold", title_type: "Master Title" });
  assert.equal(p.length, 2);
  assert.deepEqual(checkType({ category: "Residential", property_type: "Terrace / Link House", property_sub_type: "2-storey Terrace House", unit_type: "Corner Lot", tenure: "Freehold", title_type: "Master" }), []);
});
test("land sizes", () => {
  assert.deepEqual(landArea("2 acres"), { value: "2", unit: "acre" });
  assert.deepEqual(landArea("8,000 sqft"), { value: "8000", unit: "sqft" });
  assert.deepEqual(landArea("43560"), { value: "43560", unit: "sqft" });
  assert.deepEqual(landArea("20 x 65 ft"), { value: "1300", unit: "sqft" });
  assert.match(landArea("148.8").problem, /no unit/);
  assert.ok(landArea("about 2 acres or so").problem);
  assert.equal(landArea(""), null);
});
test("the listing intake uses the same words", async () => {
  const f = await import("../intakeParse/fields.mjs").catch(() => import("../intake/fields.mjs"));
  assert.deepEqual([...f.STATES].sort(), [...STATES].sort());
  assert.deepEqual(f.TENURES, TENURES);
  assert.deepEqual(f.TITLE_TYPES, TITLE_TYPES);
  assert.deepEqual(f.LAND_TYPES, LAND_TYPES);
  assert.deepEqual(f.COMMERCIAL_SUB, SUB_TYPES.Commercial.Commercial);
  assert.deepEqual(f.INDUSTRIAL_SUB, SUB_TYPES.Industrial.Industrial);
  assert.deepEqual({ ...f.RESIDENTIAL_SUB }, { ...SUB_TYPES.Residential });
  assert.ok(f.UNIT_TYPES.every((u) => UNIT_TYPES.includes(u)));
});

import test from "node:test";
import assert from "node:assert/strict";
import { normalizeFields, buildPropertyRow } from "./parse.mjs";
import { extraRow, enrichFromText, pick, pickState, inferSubType, subTypesFor, propertyTypeOf } from "./fields.mjs";

const run = (ai, text, agent = "Mr Chee") => {
  const { fields } = normalizeFields(ai);
  const e = enrichFromText(fields, text);
  return { row: buildPropertyRow(e.fields, agent), note: e.note, fields: e.fields };
};

const WAREHOUSE = "FOR RENT - WAREHOUSE @ BERCHAM, IPOH\nProperty Details\nLand Size: 22,655 sqft\nWarehouse Built-up: 110' x 120'\nBuilding Height: 40FT\nElectricity Supply: 3-Phase, 60 Amps\nLand Title: Commercial\nAsking Rental: RM13,000/month (Nego)\n#IpohCommercialProperty";

test("INDUSTRIAL: a warehouse post fills the industrial details", () => {
  const { row, note } = run({ title: "Warehouse for rent, Bercham", category: "Industrial", purpose: "For Rent", price: 13000, area: "Bercham", city: "Ipoh", state: "Perak", built_up: "110' x 120'", land_size: "22,655 sqft" }, WAREHOUSE);
  assert.equal(row.category, "Industrial");
  assert.equal(row.property_type, "Industrial");
  assert.equal(row.property_sub_type, "Warehouse");
  assert.equal(row.electricity_phase, "3 Phase");
  assert.equal(row.industrial_power_supply, "60 Amps");
  assert.equal(row.industrial_ceiling_height, "40 ft");
  assert.equal(row.land_size, "22,655 sqft");
  assert.equal(row.bedrooms, null);
  assert.equal(row.furnishing, null);
  assert.equal(row.land_type, null);
  for (const w of ["sub type", "electricity phase", "power supply", "ceiling height"]) assert.ok(note.includes(w), w);
});

test("INDUSTRIAL: factory kinds map to the form's own words", () => {
  assert.equal(run({ category: "Industrial", price: 1, area: "A", property_sub_type: "Semi-D factory" }, "").row.industrial_property_type, "Semi-Detached Factory");
  assert.equal(run({ category: "Industrial", price: 1, area: "A", property_sub_type: "detached factory" }, "").row.industrial_property_type, "Detached Factory");
  assert.equal(run({ category: "Industrial", price: 1, area: "A" }, "For sale: Cluster factory with 2 storey office, heavy industry zone").row.property_sub_type, "Cluster factory");
  assert.equal(run({ category: "Industrial", price: 1, area: "A" }, "Detached factory, heavy industry").row.industrial_zoning, "Heavy Industrial");
});

test("RESIDENTIAL: a terrace house fills bedrooms, type, furnishing and more", () => {
  const text = "FOR SALE double storey terrace house, Taman Canning, corner lot, fully furnished, freehold, facing north east, 2 car parks";
  const { row } = run({ title: "T", category: "Residential", purpose: "For Sale", price: 430000, area: "Taman Canning", city: "Ipoh", state: "Perak", bedrooms: 4, bathrooms: 3, built_up: "1,800 sqft", land_size: "22x75", tenure: "Freehold", property_type: "Terrace / Link House", property_sub_type: "2-storey Terrace House", unit_type: "corner lot", furnishing: "Partially Furnished", facing: "north east", parking_spaces: 2, postal_code: "31400", title_type: "Individual" }, text);
  assert.equal(row.property_type, "Terrace / Link House");
  assert.equal(row.property_sub_type, "2-storey Terrace House");
  assert.equal(row.residential_type, "Terrace");
  assert.equal(row.unit_type, "Corner Lot");
  assert.equal(row.furnishing, "partially_furnished"); // the AI's value is kept, in the spelling the database accepts
  assert.equal(row.facing, "North East");
  assert.equal(row.bedrooms, 4);
  assert.equal(row.bathrooms, 3);
  assert.equal(row.parking_spaces, 2);
  assert.equal(row.postal_code, "31400");
  assert.equal(row.title_type, "Individual");
  assert.equal(row.condition, null);
  assert.equal(row.industrial_property_type, null);
});

test("RESIDENTIAL: type and sub type come from the words when the AI gives none", () => {
  const a = run({ category: "Residential", price: 1, area: "A", bedrooms: 3 }, "Double storey terrace house for sale, fully furnished, corner lot").row;
  assert.equal(a.property_type, "Terrace / Link House");
  assert.equal(a.property_sub_type, "2-storey Terrace House");
  assert.equal(a.furnishing, "fully_furnished");
  assert.equal(a.unit_type, "Corner Lot");
  assert.equal(run({ category: "Residential", price: 1, area: "A" }, "Condominium unit, partially furnished, penthouse").row.property_type, "Condominium");
  assert.equal(run({ category: "Residential", price: 1, area: "A" }, "Bungalow, 3 storey, zero-lot").row.property_sub_type, "Zero-Lot Bungalow");
  assert.equal(run({ category: "Residential", price: 1, area: "A" }, "Semi-D house for sale").row.property_type, "Semi-Detached House");
});

test("COMMERCIAL: a shop gets its type, condition and power, and no land size or bedrooms", () => {
  const { row } = run({ title: "S", category: "Commercial", purpose: "For Rent", price: 4500, area: "Greentown", land_size: "22 x 80", built_up: "3,520 sqft", bathrooms: 2, bedrooms: 3, property_sub_type: "Shop / Office", condition: "bare", electricity_phase: "3 phase" }, "Shoplot for rent, 3 phase electricity 60 amps");
  assert.equal(row.property_type, "Commercial");
  assert.equal(row.property_sub_type, "Shop / Office");
  assert.equal(row.commercial_type, "Shoplot");
  assert.equal(row.condition, "Bare");
  assert.equal(row.electricity_phase, "3 Phase");
  assert.equal(row.industrial_power_supply, "60 Amps");
  assert.equal(row.land_size, null, "commercial does not use land size");
  assert.equal(row.bedrooms, null);
  assert.equal(row.bathrooms, 2);
  assert.equal(row.industrial_zoning, null);
});

test("LAND: only the land details are kept", () => {
  const { row } = run({ title: "L", category: "Land", purpose: "For Sale", price: 5000000, area: "Bercham", land_size: "9.32 acres", built_up: "100 sqft", bedrooms: 3, bathrooms: 2, tenure: "Freehold", property_sub_type: "Warehouse", unit_type: "Corner Lot", title_type: "Individual" }, "Agricultural land with oil palm trees, freehold");
  assert.equal(row.land_type, "Agricultural Land");
  assert.equal(row.land_size, "9.32 acres");
  assert.equal(row.built_up, null);
  assert.equal(row.bedrooms, null);
  assert.equal(row.bathrooms, null);
  assert.equal(row.property_type, null);
  assert.equal(row.property_sub_type, null);
  assert.equal(row.unit_type, null);
  assert.equal(row.title_type, "Individual");
  assert.equal(run({ category: "Land", price: 1, area: "A" }, "9 acres industrial land at Pengkalan").row.land_type, "Industrial Land");
});

test("only the form's own choices are accepted", () => {
  const { fields } = normalizeFields({ category: "Industrial", price: 1, area: "A", facing: "Northish", tenure: "Strata", title_type: "Freehold", unit_type: "Penthouse suite", property_sub_type: "Shop", condition: "Messy", electricity_phase: "2 Phase", zoning: "Whatever", state: "Atlantis", postal_code: "123", highlights: "not a list" });
  assert.equal(fields.facing, null);
  assert.equal(fields.tenure, null);
  assert.equal(fields.title_type, null);
  assert.equal(fields.unit_type, null);
  assert.equal(fields.property_sub_type, null, "Shop is not an industrial sub type");
  assert.equal(fields.condition, null);
  assert.equal(fields.electricity_phase, null);
  assert.equal(fields.zoning, null);
  assert.equal(fields.state, "Perak");
  assert.equal(fields.postal_code, null);
  assert.deepEqual(fields.highlights, []);
});

test("states: aliases, case and the default", () => {
  assert.equal(pickState("KL"), "Kuala Lumpur");
  assert.equal(pickState("perak"), "Perak");
  assert.equal(pickState("Pulau Pinang"), "Penang");
  assert.equal(pickState("Negri Sembilan"), "Negeri Sembilan");
  assert.equal(pickState("Mars"), null);
  assert.equal(pick("north east", ["North East"]), "North East");
});

test("highlights are cleaned and limited to six", () => {
  const { fields } = normalizeFields({ category: "Residential", price: 1, area: "A", highlights: ["Freehold", " Corner lot ", "", 5, "x".repeat(200), "a", "b", "c", "d"] });
  assert.equal(fields.highlights.length, 6);
  assert.equal(fields.highlights[1], "Corner lot");
  assert.ok(fields.highlights.every((h) => h.length <= 90));
});

test("the words never change what the AI gave, and fill only what is clear", () => {
  const { fields } = normalizeFields({ category: "Residential", price: 1, area: "A", tenure: "Leasehold", furnishing: "Unfurnished" });
  const e = enrichFromText(fields, "Freehold, fully furnished house");
  assert.equal(e.fields.tenure, "Leasehold");
  assert.equal(e.fields.furnishing, "Unfurnished");
  assert.equal(enrichFromText(fields, "Nice house in Ipoh, call now").note, null);
});

test("sub types follow the category", () => {
  assert.ok(subTypesFor("Industrial").includes("Warehouse"));
  assert.ok(subTypesFor("Commercial").includes("Sofo"));
  assert.deepEqual(subTypesFor("Land"), []);
  assert.equal(propertyTypeOf("Residential", "Twin Villas"), "Bungalow / Villa");
  assert.equal(propertyTypeOf("Residential", "Townhouse"), "Terrace / Link House");
  assert.equal(inferSubType("Commercial", "ground floor shoplot with office upstairs"), "Shop / Office");
});

test("furnishing is saved in the spelling the database accepts", () => {
  const save = (furnishing) => extraRow({ category: "Residential", furnishing }).furnishing;
  assert.equal(save("Fully Furnished"), "fully_furnished");
  assert.equal(save("Partially Furnished"), "partially_furnished");
  assert.equal(save("Unfurnished"), "unfurnished");
  assert.equal(save(null), null);
});

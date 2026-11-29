import test from "node:test";
import assert from "node:assert/strict";
import { buildTitle } from "./title.mjs";

test("terrace for sale: area, city | tenure kind", () => {
  assert.equal(buildTitle({ category: "Residential", purpose: "For Sale", area: "Taman Canning", city: "Ipoh", tenure: "Freehold", property_sub_type: "1-storey Terraced House" }), "Taman Canning, Ipoh | Freehold 1-storey Terraced House");
});
test("corner lot is added", () => {
  assert.equal(buildTitle({ category: "Residential", purpose: "For Sale", area: "Taman Hock Aun", city: "Ipoh", tenure: "Freehold", unit_type: "Corner Lot", property_sub_type: "Terrace House" }), "Taman Hock Aun, Ipoh | Freehold Corner Terrace House");
});
test("factory for rent, no tenure", () => {
  assert.equal(buildTitle({ category: "Industrial", purpose: "For Rent", area: "Menglembu i-Park", city: "Ipoh", property_sub_type: "Semi-D factory" }), "Menglembu i-Park, Ipoh | Semi-D factory For Rent");
});
test("city same as area is not repeated", () => {
  assert.equal(buildTitle({ category: "Residential", purpose: "For Sale", area: "Ipoh", city: "Ipoh", property_sub_type: "Bungalow" }), "Ipoh | Bungalow");
});
test("unknown kind keeps the AI title without sales words", () => {
  assert.equal(buildTitle({ category: "Residential", purpose: "For Sale", title: "Best house in Ipoh" }), "house in Ipoh");
});
test("land uses the land type", () => {
  assert.equal(buildTitle({ category: "Land", purpose: "For Sale", area: "Lahat", city: "Ipoh", tenure: "Freehold", land_type: "Industrial Land" }), "Lahat, Ipoh | Freehold Industrial Land");
});

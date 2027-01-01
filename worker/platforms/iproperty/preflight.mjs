/*
|--------------------------------------------------------------------------
| iPROPERTY: CHECK THE LISTING BEFORE THE BROWSER OPENS (pure, unit-tested)
|--------------------------------------------------------------------------
|
| A problem that can be seen in the listing's own data should stop the job at once, in plain words, and not
| half way through iProperty's form. "problems" stop the job; "warnings" are only written to the log.
|
*/

import { checkLocation, checkType, hasLandTitle, hasUnitType, landArea, typeOnIproperty } from "./choices.mjs";

const CATEGORIES = ["residential", "commercial", "industrial", "land"];
const PURPOSES = ["for sale", "sale", "for rent", "rent"];

const text = (v) => (v === null || v === undefined ? "" : String(v).trim());

export function checkListing(listing, { photoCount = null } = {}) {
  const problems = [];
  const warnings = [];
  if (!listing) return { ok: false, problems: ["The listing was not found."], warnings };

  const category = text(listing.category).toLowerCase();
  if (!category) problems.push("The listing has no category (Residential, Commercial, Industrial or Land).");
  else if (!CATEGORIES.includes(category)) problems.push(`The category "${listing.category}" is not one iProperty can take. Use Residential, Commercial, Industrial or Land.`);

  const purpose = text(listing.purpose).toLowerCase();
  if (!purpose) problems.push("The listing has no purpose (For Sale or For Rent).");
  else if (!PURPOSES.includes(purpose)) problems.push(`The purpose "${listing.purpose}" is not For Sale or For Rent.`);

  const price = Number(listing.price);
  if (!(price > 0)) problems.push("The listing has no price. iProperty needs one.");

  if (!text(listing.area) && !text(listing.city)) problems.push("The listing has no area or town. iProperty needs a location.");
  if (!text(listing.state)) problems.push("The listing has no state.");

  // What iProperty's own form makes the worker type or pick (location.mjs and description.mjs stop on each of these).
  const missing = [];
  const need = (label, value) => {
    if (!text(value)) missing.push(label);
  };
  const on = typeOnIproperty(listing);
  if (category === "land") {
    need("Land type", listing.land_type);
  } else if (category) {
    need("Property type", listing.property_type);
    if (text(listing.property_type) !== "Condominium") need("Property sub type", listing.property_sub_type);
    if (!on.sub || hasUnitType(on.sub)) need("Unit type", listing.unit_type);
  }
  if (category === "land" || hasLandTitle(on.sub)) {
    need("Land size", listing.land_size);
    const size = landArea(listing.land_size);
    if (size?.problem) problems.push(size.problem);
  }
  if (category) {
    need("Postal code", listing.postal_code);
    need("Tenure", listing.tenure);
    need("Title type", listing.title_type);
  }
  if (category) {
    need("City", listing.city);
    need("Headline", listing.headline);
    need("Description", listing.description);
  }
  if (missing.length) problems.push(`Fill in ${missing.join(", ")} on the listing's Edit page first (the AI button can write the description; type the headline yourself).`);

  // iProperty's own words, exactly: the location and the kind of property cannot be changed after publishing.
  if (text(listing.property_type) === "Condominium") problems.push("iProperty takes a condominium from its building name, which Becky cannot pick yet. Create this one on iProperty by hand.");
  problems.push(...checkType(listing));
  if (text(listing.state) && text(listing.city)) {
    const place = checkLocation(listing);
    problems.push(...place.problems);
    if (place.unread) warnings.push(`The township "${text(listing.area)}" has not been checked against iProperty's list; the job stops if iProperty does not have it.`);
    else if (place.ok && !text(listing.area)) warnings.push('No township is set, so "My listing is not in any township" will be ticked.');
  }
  if (text(listing.postal_code) && !/^\d{5}$/.test(text(listing.postal_code))) problems.push("The postal code must be 5 digits.");

  if (category === "residential") {
    if (listing.bedrooms === null || listing.bedrooms === undefined) warnings.push("No bedroom count is set.");
  }
  if (category === "industrial" && !text(listing.property_sub_type) && !text(listing.industrial_property_type)) warnings.push("No industrial type is set (Factory, Warehouse...).");
  if (category !== "land" && !text(listing.built_up)) warnings.push("No built-up size is set.");
  if (photoCount !== null && photoCount === 0) warnings.push("The listing has no photos.");

  return { ok: problems.length === 0, problems, warnings };
}

/** The one plain-words message for a failed check. */
export function preflightMessage(listingId, problems) {
  return `Listing #${listingId} is not ready for iProperty: ${problems.join(" ")}`;
}

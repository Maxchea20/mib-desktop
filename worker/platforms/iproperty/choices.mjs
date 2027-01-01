/*
|--------------------------------------------------------------------------
| iPROPERTY'S OWN CHOICES (pure, unit-tested)
|--------------------------------------------------------------------------
|
| iProperty is the master. Every word below was read from iProperty PRO's Create Listing form on 1 Jan 2027, and
| the listing form, the listing intake and Becky all use it. iProperty does not allow the location or the
| property type to be changed after a listing is published, so a near match is never good enough.
|
| The same two files live in mib-v1 (src/lib/iproperty) and mib-desktop (worker/platforms/iproperty):
| choices.mjs and locations.mjs. Change both together.
|
*/

import { CITIES_BY_STATE, NO_TOWNSHIPS_READ, TOWNSHIPS } from "./locations.mjs";

export const STATES = Object.keys(CITIES_BY_STATE);

/** What the CRM calls each kind of listing, and the sub types iProperty offers for it. */
export const SUB_TYPES = {
  Residential: {
    "Bungalow / Villa": ["Bungalow", "Zero-Lot Bungalow", "Link Bungalow", "Bungalow Land", "Twin Villas"],
    "Semi-Detached House": ["Semi-Detached House", "Cluster House"],
    "Terrace / Link House": ["Terraced House", "1-storey Terraced House", "1.5-storey Terraced House", "2-storey Terrace House", "2.5-storey Terraced House", "3-storey Terraced House", "3.5-storey Terraced House", "4-storey Terraced House", "4.5-storey Terraced House", "Townhouse"],
    // Not in the list when the address is typed by hand: iProperty takes a condominium from its building name.
    Condominium: [],
  },
  Commercial: {
    Commercial: ["Office", "Shop", "Shop / Office", "Retail Space", "Retail Office", "Sofo", "Soho", "Sovo", "Commercial bungalow", "Commercial semi-D", "Hotel / Resort", "Commercial Land"],
  },
  Industrial: {
    Industrial: ["Factory", "Industrial Land", "Warehouse", "Cluster factory", "Semi-D factory", "Detached factory", "Terrace factory"],
  },
};

export const UNIT_TYPES = ["Intermediate", "Corner Lot", "End Lot", "Duplex", "Triplex", "Penthouse", "Studio", "Soho", "Loft", "Dual Key", "Ground Floor Unit", "Garden Unit", "Prefer not to say"];
export const TENURES = ["Freehold", "Leasehold", "Malay Reserve Land", "Private Lease Scheme"];
export const TITLE_TYPES = ["Individual", "Strata", "Master"];
export const LAND_TITLE_TYPES = ["Residential", "Commercial", "Industrial", "Agricultural"];

/** The CRM's Land category: where iProperty files each kind of land. */
export const LAND = {
  "Residential Land": { group: "Residential", type: "Residential Land", sub: "Residential Land", landTitle: "Residential" },
  "Commercial Land": { group: "Commercial", type: "Commercial", sub: "Commercial Land", landTitle: "Commercial" },
  "Industrial Land": { group: "Commercial", type: "Industrial", sub: "Industrial Land", landTitle: "Industrial" },
  "Agricultural Land": { group: "Commercial", type: "Agricultural", sub: "Agricultural Land", landTitle: "Agricultural" },
};
export const LAND_TYPES = Object.keys(LAND);

const clean = (v) => (v === null || v === undefined ? "" : String(v).trim());
const same = (a, b) => clean(a).toLowerCase() === clean(b).toLowerCase();

/** The CRM saved "Agriculture Land" before; iProperty's word is "Agricultural Land". */
export const landTypeName = (v) => (same(v, "Agriculture Land") ? "Agricultural Land" : clean(v));

const NO_UNIT_TYPE = ["Bungalow Land", "Residential Land", "Commercial Land", "Industrial Land", "Agricultural Land", "Hotel / Resort"];
/** Land and hotels have no "Property unit type" box on iProperty. */
export const hasUnitType = (subType) => !NO_UNIT_TYPE.some((x) => same(x, subType));

const WITH_LAND_TITLE = ["Bungalow Land", "Residential Land", "Commercial Land", "Industrial Land", "Agricultural Land"];
export const hasLandTitle = (subType) => WITH_LAND_TITLE.some((x) => same(x, subType));

/**
 * The exact boxes to choose on iProperty for a CRM listing.
 * { group, type, sub, unit, landTitle }; a value that is missing or that iProperty does not have is "".
 */
export function typeOnIproperty(listing) {
  const category = clean(listing?.category);
  if (category === "Land") {
    const land = LAND[landTypeName(listing?.land_type)];
    return land ? { ...land, unit: "" } : { group: "", type: "", sub: "", unit: "", landTitle: "" };
  }
  const group = category === "Residential" ? "Residential" : category === "Commercial" || category === "Industrial" ? "Commercial" : "";
  const types = SUB_TYPES[category] ?? {};
  const type = Object.keys(types).find((t) => t === clean(listing?.property_type)) ?? "";
  const sub = (types[type] ?? []).find((s) => s === clean(listing?.property_sub_type)) ?? "";
  const unit = sub && hasUnitType(sub) ? UNIT_TYPES.find((u) => u === clean(listing?.unit_type)) ?? "" : "";
  let landTitle = "";
  if (hasLandTitle(sub)) {
    const saved = clean(listing?.land_type).replace(/\s*land$/i, "").replace(/^agriculture$/i, "Agricultural");
    landTitle = LAND_TITLE_TYPES.find((x) => same(x, saved)) ?? (sub === "Commercial Land" ? "Commercial" : sub === "Bungalow Land" ? "Residential" : "Industrial");
  }
  return { group, type, sub, unit, landTitle };
}

export const citiesOf = (state) => CITIES_BY_STATE[state] ?? [];

/**
 * The townships iProperty offers for a city, or null when they have not been read yet
 * (only Perak's have; elsewhere the CRM takes the typed name and Becky checks it on the form).
 */
export function townshipsOf(state, city) {
  if (NO_TOWNSHIPS_READ.includes(state)) return null;
  return TOWNSHIPS[state]?.[city] ?? [];
}

/** Names people say, and iProperty's name for the same place in Ipoh (as Max files them). */
const LOCAL_NAMES = {
  "ipoh garden": "Taman Ipoh Baru",
  "ipoh garden east": "Taman Ipoh Timur",
  "ipoh garden south": "Taman Ipoh Selatan",
};

/** Every city of the state that has this township, exactly. */
export function citiesWithTownship(state, township) {
  return Object.entries(TOWNSHIPS[state] ?? {}).filter(([, list]) => list.some((t) => same(t, township))).map(([city]) => city);
}

/**
 * @param {{ state?: string | null, city?: string | null, area?: string | null }} place
 * @returns {{ ok: boolean, problems: string[], fix: { city?: string, area?: string } | null, unread: boolean }}
 * Checks state, city and township against iProperty.
 * { ok, problems: [plain words], fix: { city?, area? } | null, unread } where fix is a correction that is certain.
 * An empty township is allowed: it means "My listing is not in any township".
 */
export function checkLocation({ state, city, area }) {
  const s = clean(state), c = clean(city), t = clean(area);
  const out = { ok: true, problems: [], fix: null, unread: false };
  const bad = (text, fix = null) => {
    out.ok = false;
    out.problems.push(text);
    if (fix) out.fix = fix;
    return out;
  };
  if (!s) return bad("Choose a state.");
  if (!STATES.includes(s)) return bad(`"${s}" is not a state on iProperty.`);
  const local = s === "Perak" && (!c || c === "Ipoh") ? LOCAL_NAMES[t.toLowerCase()] : undefined;
  if (local) return bad(`iProperty calls "${t}" ${local}.`, { city: "Ipoh", area: local });
  const homes = t ? citiesWithTownship(s, t) : [];
  const only = homes.length === 1 ? homes[0] : null;
  // "Gopeng" or "Tambun" typed as the township: on iProperty it is a city of its own
  const town = t ? citiesOf(s).find((x) => same(x, t)) : undefined;
  const isTown = (lead) => bad(`${lead}"${town}" is a city on iProperty, not a township.`, { city: town, area: "" });
  if (!c && town) return isTown("Choose a city. ");
  if (!c) return bad("Choose a city.", only ? { city: only } : null);
  if (!citiesOf(s).includes(c)) return bad(`"${c}" is not a city in ${s} on iProperty.`, only ? { city: only } : null);
  if (!t) return out;
  const list = townshipsOf(s, c);
  if (list === null) return { ...out, unread: true };
  const exact = list.find((x) => same(x, t));
  if (exact) return exact === t ? out : { ...out, fix: { area: exact } }; // only capitals differ
  if (town && town !== c) return isTown("");
  if (homes.length > 0) return bad(`"${t}" is not under ${c} on iProperty. It is under ${homes.join(" or ")}.`, only ? { city: only } : null);
  if (list.length === 0) return bad(`iProperty has no townships for ${c}. Leave the township empty.`);
  return bad(`"${t}" is not a township in ${c} on iProperty. Pick one from the list, or leave it empty if the property is not in any township.`);
}

/** Checks the kind of property, tenure and title against iProperty. Returns the problems in plain words. */
export function checkType(listing) {
  const problems = [];
  const category = clean(listing?.category);
  const on = typeOnIproperty(listing);
  const wrong = (label, value) => problems.push(`${label} "${clean(value)}" is not a choice on iProperty.`);
  if (category === "Land") {
    if (clean(listing?.land_type) && !on.type) wrong("Land type", listing.land_type);
  } else {
    if (clean(listing?.property_type) && !on.type) wrong("Property type", listing.property_type);
    else if (on.type && on.type !== "Condominium" && clean(listing?.property_sub_type) && !on.sub) wrong("Property sub type", listing.property_sub_type);
    if (on.sub && hasUnitType(on.sub) && clean(listing?.unit_type) && !on.unit) wrong("Unit type", listing.unit_type);
  }
  if (clean(listing?.tenure) && !TENURES.includes(clean(listing.tenure))) wrong("Tenure", listing.tenure);
  if (clean(listing?.title_type) && !TITLE_TYPES.includes(clean(listing.title_type))) wrong("Title type", listing.title_type);
  return problems;
}

/**
 * @param {string | null | undefined} size
 * @returns {{ value?: string, unit?: string, problem?: string } | null}
 * A land size as iProperty takes it: a number with its unit (sqft or acre). null when empty.
 * { value, unit } or { problem } when it cannot be read with certainty.
 */
export function landArea(size) {
  const t = clean(size).toLowerCase().replace(/,/g, "");
  if (!t) return null;
  const n = "(\\d+(?:\\.\\d+)?)";
  const acre = new RegExp(`^${n}\\s*(?:acres?|ac|ekar)$`).exec(t);
  if (acre && Number(acre[1]) > 0) return { value: acre[1], unit: "acre" };
  const sqft = new RegExp(`^${n}\\s*(sq\\.?\\s*ft\\.?|sqft|sf|square feet)?$`).exec(t);
  if (sqft && Number(sqft[1]) > 0) {
    // "25.5" on its own is acres nobody wrote down, not a plot of 25.5 sqft
    if (!sqft[2] && Number(sqft[1]) < 400) return { problem: `The land size "${clean(size)}" has no unit. Write "${clean(size)} acres" or the size in sqft.` };
    return { value: sqft[1], unit: "sqft" };
  }
  const sides = new RegExp(`^${n}\\s*(?:'|ft|feet)?\\s*[x×]\\s*${n}\\s*(?:'|ft|feet)?$`).exec(t);
  if (sides && Number(sides[1]) * Number(sides[2]) > 0) return { value: String(Math.round(Number(sides[1]) * Number(sides[2]))), unit: "sqft" };
  return { problem: `The land size "${clean(size)}" cannot be read. Write it like "2 acres" or "8,000 sqft".` };
}

/*
|--------------------------------------------------------------------------
| LISTING INTAKE: ALL THE DETAILS OF A LISTING (pure, unit-tested)
|--------------------------------------------------------------------------
|
| The MIB listing form has fixed choices (property type, sub type, tenure, furnishing, power phase ...) and a few
| fields that differ per category (Residential, Commercial, Industrial, Land). This file knows them, so Becky can
| fill in as much as the post really says, and ONLY with values the form accepts. Anything else is thrown away.
|
| The lists below are iProperty's own words (iproperty/choices.mjs, which a test compares them with). Keep both in step.
|
*/

export const STATES = ["Perak", "Selangor", "Kuala Lumpur", "Penang", "Johor", "Kedah", "Kelantan", "Melaka", "Negeri Sembilan", "Pahang", "Perlis", "Sabah", "Sarawak", "Terengganu", "Labuan", "Putrajaya"];
const STATE_ALIASES = { kl: "Kuala Lumpur", "wp kuala lumpur": "Kuala Lumpur", "pulau pinang": "Penang", "negri sembilan": "Negeri Sembilan", malacca: "Melaka", "ns": "Negeri Sembilan" };

export const RESIDENTIAL_TYPES = ["Bungalow / Villa", "Semi-Detached House", "Terrace / Link House", "Condominium"];
export const RESIDENTIAL_SUB = {
  "Semi-Detached House": ["Semi-Detached House", "Cluster House"],
  "Bungalow / Villa": ["Bungalow", "Zero-Lot Bungalow", "Link Bungalow", "Bungalow Land", "Twin Villas"],
  "Terrace / Link House": ["Terraced House", "1-storey Terraced House", "1.5-storey Terraced House", "2-storey Terrace House", "2.5-storey Terraced House", "3-storey Terraced House", "3.5-storey Terraced House", "4-storey Terraced House", "4.5-storey Terraced House", "Townhouse"],
  Condominium: [],
};
export const COMMERCIAL_SUB = ["Office", "Shop", "Shop / Office", "Retail Space", "Retail Office", "Sofo", "Soho", "Sovo", "Commercial bungalow", "Commercial semi-D", "Hotel / Resort", "Commercial Land"];
export const INDUSTRIAL_SUB = ["Factory", "Industrial Land", "Warehouse", "Cluster factory", "Semi-D factory", "Detached factory", "Terrace factory"];
export const UNIT_TYPES = ["Intermediate", "Corner Lot", "End Lot", "Duplex", "Triplex", "Penthouse", "Studio", "Soho", "Loft", "Dual Key", "Ground Floor Unit", "Garden Unit"];
export const FURNISHING = ["Fully Furnished", "Partially Furnished", "Unfurnished"];
// The database only accepts these spellings (properties_furnishing_check); any other text stops the whole draft from saving.
const FURNISHING_DB = { "Fully Furnished": "fully_furnished", "Partially Furnished": "partially_furnished", Unfurnished: "unfurnished" };
export const CONDITIONS = ["Bare", "Partially fitted", "Fully fitted"];
export const PHASES = ["1 Phase", "3 Phase"];
export const FACING = ["North", "South", "East", "West", "North East", "North West", "South East", "South West"];
export const TENURES = ["Freehold", "Leasehold", "Malay Reserve Land", "Private Lease Scheme"];
export const TITLE_TYPES = ["Individual", "Strata", "Master"];
export const ZONING = ["Light Industrial", "Medium Industrial", "Heavy Industrial", "Other"];
export const LAND_TYPES = ["Residential Land", "Commercial Land", "Industrial Land", "Agricultural Land"];

/** The value from the list that matches (ignoring case, spaces and dashes), or null. */
export function pick(value, list) {
  if (typeof value !== "string") return null;
  const norm = (x) => x.toLowerCase().replace(/[\s_-]+/g, " ").trim();
  const v = norm(value);
  if (!v) return null;
  return list.find((x) => norm(x) === v) ?? null;
}

export function pickState(value) {
  if (typeof value !== "string") return null;
  const v = value.toLowerCase().replace(/[.,]/g, "").trim();
  return STATE_ALIASES[v] ?? pick(value, STATES);
}

const text = (v, max = 80) => {
  if (typeof v !== "string") return null;
  const t = v.replace(/[\u0000-\u001f\u007f<>]/g, " ").replace(/\s+/g, " ").trim();
  return t ? Array.from(t).slice(0, max).join("") : null;
};
const whole = (v, max) => {
  const n = typeof v === "string" ? Number(v.replace(/[^\d.]/g, "")) : v;
  return Number.isInteger(n) && n >= 0 && n <= max ? n : null;
};

/** The sub types the form offers for this category (and, for Residential, this property type). */
export function subTypesFor(category, propertyType) {
  if (category === "Commercial") return COMMERCIAL_SUB;
  if (category === "Industrial") return INDUSTRIAL_SUB;
  if (category === "Residential") return propertyType ? RESIDENTIAL_SUB[propertyType] ?? [] : Object.values(RESIDENTIAL_SUB).flat();
  return [];
}

/** The property type a sub type belongs to (Residential has four types, Commercial and Industrial one each). */
export function propertyTypeOf(category, subType) {
  if (category === "Commercial") return "Commercial";
  if (category === "Industrial") return "Industrial";
  if (category === "Residential" && subType) return RESIDENTIAL_TYPES.find((t) => RESIDENTIAL_SUB[t].includes(subType)) ?? null;
  return null;
}

/**
 * The extra details from the AI's answer, checked against the form's choices. Returns every key (null when unknown),
 * and only keeps what applies to the category.
 */
export function normalizeExtra(raw, category) {
  const res = category === "Residential", com = category === "Commercial", ind = category === "Industrial", land = category === "Land";
  let propertyType = res ? pick(raw.property_type, RESIDENTIAL_TYPES) : com ? "Commercial" : ind ? "Industrial" : null;
  let sub = null;
  if (!land) {
    const candidate = text(raw.property_sub_type, 40);
    const allowed = subTypesFor(category, propertyType);
    sub = pick(candidate, allowed);
    // a Residential sub type with no property type: take the type it belongs to
    if (res && sub && !propertyType) propertyType = propertyTypeOf(category, sub);
  }
  const highlights = Array.isArray(raw.highlights)
    ? raw.highlights.map((h) => text(h, 90)).filter(Boolean).slice(0, 6)
    : [];
  const postal = typeof raw.postal_code === "string" || typeof raw.postal_code === "number" ? String(raw.postal_code).trim() : "";
  return {
    address: text(raw.address, 120),
    postal_code: /^\d{5}$/.test(postal) ? postal : null,
    title_type: pick(raw.title_type, TITLE_TYPES),
    facing: pick(raw.facing, FACING),
    unit_type: land ? null : pick(raw.unit_type, UNIT_TYPES),
    parking_spaces: res || ind ? whole(raw.parking_spaces, 500) : null,
    furnishing: res ? pick(raw.furnishing, FURNISHING) : null,
    property_type: propertyType,
    property_sub_type: sub,
    condition: com || ind ? pick(raw.condition, CONDITIONS) : null,
    electricity_phase: com || ind ? pick(raw.electricity_phase, PHASES) : null,
    power_supply: com || ind ? text(raw.power_supply, 30) : null,
    ceiling_height: ind ? text(raw.ceiling_height, 30) : null,
    zoning: ind ? pick(raw.zoning, ZONING) : null,
    land_type: land ? pick(raw.land_type, LAND_TYPES) : null,
    highlights,
  };
}

/* ---------------------------------------------------------------- the words of the post */

const has = (t, re) => re.test(t);

/** A sub type from the words of the post, for when the AI did not give one the form accepts. */
export function inferSubType(category, t) {
  if (category === "Industrial") {
    if (has(t, /\bsemi[- ]?d(etached)?\b[^.\n]{0,20}\b(factory|kilang)\b|\b(factory|kilang)\b[^.\n]{0,20}\bsemi[- ]?d/i)) return "Semi-D factory";
    if (has(t, /\bdetached\b[^.\n]{0,20}\b(factory|kilang)\b|\bbungalow factory\b/i)) return "Detached factory";
    if (has(t, /\bcluster\b[^.\n]{0,20}\b(factory|kilang)\b/i)) return "Cluster factory";
    if (has(t, /\bterrace\b[^.\n]{0,20}\b(factory|kilang)\b/i)) return "Terrace factory";
    if (has(t, /\b(warehouse|gudang)\b/i)) return "Warehouse";
    if (has(t, /\b(factory|kilang)\b/i)) return "Factory";
    if (has(t, /\bindustrial land\b/i)) return "Industrial Land";
  }
  if (category === "Commercial") {
    if (has(t, /\bshop ?lots?\b[^.\n]{0,15}\boffice\b|\bshop ?office\b|\bshop ?\/ ?office\b/i)) return "Shop / Office";
    if (has(t, /\b(shop ?lots?|shop ?houses?|kedai)\b/i)) return "Shop";
    if (has(t, /\bsofo\b/i)) return "Sofo";
    if (has(t, /\bsovo\b/i)) return "Sovo";
    if (has(t, /\bsoho\b/i)) return "Soho";
    if (has(t, /\bretail office\b/i)) return "Retail Office";
    if (has(t, /\bretail\b/i)) return "Retail Space";
    if (has(t, /\boffice\b/i)) return "Office";
    if (has(t, /\b(hotel|resort)\b/i)) return "Hotel / Resort";
  }
  if (category === "Residential") {
    if (has(t, /\bcondo(minium)?\b|\bapartment\b|\bservice(d)? residence\b/i)) return "Condominium";
    if (has(t, /\bcluster house\b/i)) return "Cluster House";
    if (has(t, /\bsemi[- ]?d(etached)?\b/i)) return "Semi-Detached House";
    if (has(t, /\bzero[- ]lot\b/i)) return "Zero-Lot Bungalow";
    if (has(t, /\blink bungalow\b/i)) return "Link Bungalow";
    if (has(t, /\bbungalow\b/i)) return "Bungalow";
    if (has(t, /\btownhouse\b/i)) return "Townhouse";
    if (has(t, /\b(terrace|terraced|link house)\b/i)) {
      const storey = /\b(single|1)[- ]?(storey|story|tingkat)\b/i.test(t) ? "1" : /\b(double|2)[- ]?(storey|story|tingkat)\b/i.test(t) ? "2" : /\b2\.5[- ]?(storey|story)\b/i.test(t) ? "2.5" : /\b(triple|3)[- ]?(storey|story|tingkat)\b/i.test(t) ? "3" : null;
      if (storey === "1") return "1-storey Terraced House";
      if (storey === "2") return "2-storey Terrace House";
      if (storey === "2.5") return "2.5-storey Terraced House";
      if (storey === "3") return "3-storey Terraced House";
      return "Terraced House";
    }
  }
  return null;
}

/**
 * Fills the details the AI left empty, from clear words in the post. It never changes a value the AI gave.
 * Returns the fields and a note naming what was filled this way.
 */
export function enrichFromText(fields, raw) {
  const t = String(raw ?? "");
  const cat = fields.category;
  const out = { ...fields };
  const filled = [];
  const set = (key, value, label) => {
    if (value !== null && value !== undefined && out[key] === null) {
      out[key] = value;
      filled.push(label ?? key.replace(/_/g, " "));
    }
  };

  if (out.tenure === null) set("tenure", has(t, /\bfreehold\b/i) ? "Freehold" : has(t, /\bleasehold\b/i) ? "Leasehold" : null);
  if (out.title_type === null) set("title_type", has(t, /\bstrata\b/i) ? "Strata" : has(t, /\bmaster title\b/i) ? "Master" : has(t, /\b(individual|own) title\b/i) ? "Individual" : null, "title type");
  const facing = /\bfacing\s*[:\-]?\s*(north[- ]?east|north[- ]?west|south[- ]?east|south[- ]?west|north|south|east|west)\b/i.exec(t);
  if (facing) set("facing", pick(facing[1].replace(/[- ]+/, " "), FACING));
  if (cat !== "Land") {
    set("unit_type", has(t, /\bcorner (lot|unit)\b/i) ? "Corner Lot" : has(t, /\bend lot\b/i) ? "End Lot" : has(t, /\bpenthouse\b/i) ? "Penthouse" : has(t, /\bintermediate\b/i) ? "Intermediate" : null, "unit type");
  }
  if (cat === "Residential") {
    set("furnishing", has(t, /\bfully furnished\b/i) ? "Fully Furnished" : has(t, /\b(partially|partly|semi)[- ]furnished\b/i) ? "Partially Furnished" : has(t, /\b(unfurnished|not furnished)\b/i) ? "Unfurnished" : null);
  }
  if (cat === "Commercial" || cat === "Industrial") {
    set("electricity_phase", has(t, /\b3[- ]?phase\b|\bthree[- ]phase\b/i) ? "3 Phase" : has(t, /\b(1|single)[- ]?phase\b/i) ? "1 Phase" : null, "electricity phase");
    const amps = /(\d{2,4})\s*(?:amps?|amperes?)\b/i.exec(t);
    if (amps) set("power_supply", `${amps[1]} Amps`, "power supply");
    set("condition", has(t, /\bfully fitted\b/i) ? "Fully fitted" : has(t, /\bpartially fitted\b/i) ? "Partially fitted" : has(t, /\bbare (unit|shell)?\b/i) ? "Bare" : null);
  }
  if (cat === "Industrial") {
    const h = /\b(?:building|eaves|ceiling|clear|roof)\s*height\s*[:\-]?\s*(\d{1,3}(?:\.\d+)?)\s*('|ft|feet|foot|m|meters?|metres?)/i.exec(t);
    if (h) set("ceiling_height", `${h[1]} ${/^m/i.test(h[2]) ? "m" : "ft"}`, "ceiling height");
    set("zoning", has(t, /\bheavy industr/i) ? "Heavy Industrial" : has(t, /\bmedium industr/i) ? "Medium Industrial" : has(t, /\blight industr/i) ? "Light Industrial" : null);
  }
  if (cat === "Residential" || cat === "Industrial") {
    const p = /(\d{1,3})\s*(?:car ?parks?|parking (?:lots?|bays?|spaces?))/i.exec(t);
    if (p) set("parking_spaces", whole(p[1], 500), "parking spaces");
  }
  if (cat === "Land") {
    set("land_type", has(t, /\b(agricultur\w*|ladang|plantation|kebun|oil palm|durian)\b/i) ? "Agricultural Land" : has(t, /\bindustrial land\b|\btanah perindustrian\b/i) ? "Industrial Land" : has(t, /\bcommercial land\b/i) ? "Commercial Land" : has(t, /\b(residential land|bungalow land|tanah kediaman)\b/i) ? "Residential Land" : null, "land type");
  } else {
    // a condominium or apartment has a property type but no sub type in the form
    if (cat === "Residential" && out.property_type === null && has(t, /\bcondo(minium)?\b|\bapartment\b|\bservice(d)? residence\b/i)) {
      out.property_type = "Condominium";
      filled.push("property type");
    }
    if (out.property_sub_type === null && !(cat === "Residential" && out.property_type === "Condominium")) {
      const sub = inferSubType(cat, t);
      if (sub && subTypesFor(cat, out.property_type).includes(sub)) {
        out.property_sub_type = sub;
        filled.push("sub type");
      } else if (sub && cat === "Residential" && propertyTypeOf(cat, sub)) {
        out.property_sub_type = sub;
        out.property_type = propertyTypeOf(cat, sub);
        filled.push("property type and sub type");
      }
    }
    if (cat === "Residential" && out.property_type === null && out.property_sub_type) out.property_type = propertyTypeOf(cat, out.property_sub_type);
  }
  const note = filled.length > 0 ? `Filled from the words of the post: ${filled.join(", ")}.` : null;
  return { fields: out, note };
}

/** The "properties" columns for these details, following the same rules as the listing form. */
export function extraRow(f) {
  const res = f.category === "Residential", com = f.category === "Commercial", ind = f.category === "Industrial", land = f.category === "Land";
  const sub = f.property_sub_type;
  return {
    address: f.address,
    postal_code: f.postal_code,
    title_type: f.title_type,
    facing: f.facing,
    unit_type: land ? null : f.unit_type,
    furnishing: res ? FURNISHING_DB[f.furnishing] ?? null : null,
    parking_spaces: res || ind ? f.parking_spaces : null,
    bedrooms: res ? f.bedrooms : null,
    bathrooms: land ? null : f.bathrooms,
    condition: com || ind ? f.condition : null,
    electricity_phase: com || ind ? f.electricity_phase : null,
    industrial_power_supply: com || ind ? f.power_supply : null,
    industrial_ceiling_height: ind ? f.ceiling_height : null,
    industrial_zoning: ind ? f.zoning : null,
    property_type: land ? null : f.property_type,
    property_sub_type: land ? null : sub,
    residential_type: res ? ({ "Bungalow / Villa": "Bungalow", "Semi-Detached House": "Semi-D", "Terrace / Link House": "Terrace", Condominium: "Condominium" }[f.property_type] ?? null) : null,
    commercial_type: com ? (sub === "Shop" || sub === "Shop / Office" ? "Shoplot" : sub === "Office" ? "Office" : sub === "Retail Space" || sub === "Retail Office" ? "Retail" : null) : null,
    industrial_property_type: ind ? ({ "Semi-D factory": "Semi-Detached Factory", "Cluster factory": "Cluster Factory", "Detached factory": "Detached Factory", "Terrace factory": "Terrace Factory" }[sub] ?? null) : null,
    land_type: land ? f.land_type : ind && sub === "Industrial Land" ? "Industrial" : null,
    highlights: Array.isArray(f.highlights) ? f.highlights : [],
  };
}

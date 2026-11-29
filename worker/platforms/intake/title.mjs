/*
| Listing title in our style, built from the facts:
|   Taman Canning, Ipoh | Freehold 1-storey Terraced House
|   Menglembu i-Park, Ipoh | Semi-D Factory For Rent
| Pattern: "Area, City | [Tenure] [Corner/End Lot] Kind [For Rent]". Parts that are not known are left out.
| If the kind of property is not known, the AI's own short title is kept.
*/

const SALES_WORDS = /\b(best|rare|must see|hot|cheap|urgent|bargain)\b/gi;

function kindOf(f) {
  const sub = f.property_sub_type;
  const type = f.property_type;
  if (f.category === "Land") return f.land_type || "Land";
  if (sub) return sub;
  if (type) return type;
  return null;
}

export function buildTitle(f) {
  const kind = kindOf(f);
  const place = [f.area, f.city && f.city !== f.area ? f.city : null].filter(Boolean).join(", ");
  if (!kind) return (f.title || "Imported listing: please check").replace(SALES_WORDS, "").replace(/\s+/g, " ").trim();
  const unit = f.unit_type === "Corner Lot" || f.unit_type === "End Lot" ? f.unit_type.replace(" Lot", "") : null;
  const rent = f.purpose === "For Rent" ? "For Rent" : null;
  const left = place || null;
  const right = [f.tenure, unit, kind, rent].filter(Boolean).join(" ");
  return (left ? `${left} | ${right}` : right).slice(0, 100);
}

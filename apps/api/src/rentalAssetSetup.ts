// Adds the standard equipment list to the rental sample organisation. Existing records are never changed.
// Without RENTAL_ASSETS_CONFIRM=caseflow-rental it only reports what it would add.
import mongoose from "mongoose";
import { connectDatabase } from "./db.js";
import { Organization } from "./models.js";
import { RentalAsset, RentalUnit } from "./models/rental.js";
import { standardAssets } from "./sampleData/rentalAssets.js";

const slug = "caseflow-rental";

await connectDatabase();
try {
  const organization = await Organization.findOne({ slug });
  if (!organization) throw new Error(`Organization ${slug} does not exist. Run rentalSetup.ts first.`);
  const organizationId = organization._id;
  // Only the two sample buildings; units added elsewhere keep their own equipment list.
  const units = await RentalUnit.find({ organizationId, propertyCode: { $in: ["TOWER-A", "TOWER-B"] } })
    .select("propertyCode code").sort({ propertyCode: 1, code: 1 }).lean<Array<{ propertyCode: string; code: string }>>();
  const existing = new Set((await RentalAsset.find({ organizationId }).select("code").lean<Array<{ code: string }>>()).map(item => item.code));
  // Optional: a comma list of unit codes (their equipment) and property codes (what that building shares).
  const only = (process.env.RENTAL_ASSETS_ONLY || "").split(",").map(item => item.trim()).filter(Boolean);
  const missing = standardAssets(units).filter(([code, propertyCode, unitCode]) =>
    !existing.has(code) && (!only.length || only.includes(unitCode || propertyCode)));
  const apply = process.env.RENTAL_ASSETS_CONFIRM === slug;
  // The catalog endpoint returns at most 2000 assets to a manager; anything past that disappears from their lists.
  if (apply && existing.size + missing.length > 2000) {
    throw new Error(`Refusing to add ${missing.length} assets: ${existing.size + missing.length} would exceed the 2000 the catalog lists. Narrow RENTAL_ASSETS_ONLY.`);
  }
  if (apply && missing.length) {
    await RentalAsset.bulkWrite(missing.map(([code, propertyCode, unitCode, name, category]) => ({ updateOne: {
      filter: { organizationId, code }, update: { $setOnInsert: { organizationId, code, propertyCode, unitCode, name, category } }, upsert: true
    } })));
  }
  console.log(JSON.stringify({ mode: apply ? "applied" : "dry-run", target: slug, units: units.map(unit => unit.code),
    existingAssets: existing.size, added: apply ? missing.length : 0, toAdd: apply ? 0 : missing.length,
    totalAfter: existing.size + missing.length, overCatalogLimit: existing.size + missing.length > 2000 }));
} finally {
  await mongoose.disconnect();
}

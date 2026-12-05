// What the intake assistant may choose from: this organisation's services and the assets of the stated location.
import { ServiceDefinition } from "../models.js";
import { RentalAsset, RentalUnit } from "../models/rental.js";
import type { IntakeOptions } from "./intakeAssistant.js";

export async function intakeOptions(auth: { id: string; organizationId: string; role: string }, propertyCode?: string, unitCode?: string): Promise<IntakeOptions> {
  const services = await ServiceDefinition.find({ organizationId: auth.organizationId, active: true })
    .select("key name description").sort({ sortOrder: 1 }).limit(30).lean<IntakeOptions["services"]>();
  // A resident only gets the assets of a unit they live in.
  const allowed = propertyCode && (auth.role !== "requester" || (unitCode && await RentalUnit.exists({
    organizationId: auth.organizationId, propertyCode, code: unitCode, residentIds: auth.id })));
  const assets = allowed ? await RentalAsset.find({ organizationId: auth.organizationId, propertyCode, active: true,
    $or: [{ unitCode: "" }, { unitCode: unitCode || "" }] }).select("code name").limit(100).lean<IntakeOptions["assets"]>() : [];
  const units = await RentalUnit.find({ organizationId: auth.organizationId,
    ...(auth.role === "requester" ? { residentIds: auth.id } : {}),
    ...(propertyCode ? { propertyCode } : {}), ...(unitCode ? { code: unitCode } : {})
  }).select("propertyCode code -_id").sort({ propertyCode: 1, code: 1 }).limit(50).lean<{ propertyCode: string; code: string }[]>();
  return { services, assets, locations: units.map(unit => ({ propertyCode: unit.propertyCode, unitCode: unit.code })) };
}

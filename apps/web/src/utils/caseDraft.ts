/** Draft of the new-request form, kept in this tab's sessionStorage. Stored values are re-validated on read. */
export type CaseDraft = { title: string; description: string; serviceKey: string; customFields: Record<string, string>; propertyCode: string;
  unitCode: string; assetCode: string; priority: string; channel: string; requesterId: string; savedAt: string };

export function readDraft(key: string): CaseDraft | null {
  try {
    const value = JSON.parse(sessionStorage.getItem(key) || "null") as Partial<CaseDraft> | null;
    if (!value || typeof value !== "object") return null;
    const str = (input: unknown) => (typeof input === "string" ? input : "");
    const fields = value.customFields && typeof value.customFields === "object"
      ? Object.fromEntries(Object.entries(value.customFields).filter(([, item]) => typeof item === "string")) as Record<string, string> : {};
    return { title: str(value.title).slice(0, 200), description: str(value.description).slice(0, 5000), serviceKey: str(value.serviceKey), customFields: fields,
      propertyCode: str(value.propertyCode), unitCode: str(value.unitCode), assetCode: str(value.assetCode), priority: str(value.priority) || "normal",
      channel: str(value.channel) || "portal", requesterId: str(value.requesterId), savedAt: str(value.savedAt) };
  } catch {
    return null;
  }
}

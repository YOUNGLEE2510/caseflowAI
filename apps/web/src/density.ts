import { useSyncExternalStore } from "react";

export type DensityPreference = "comfortable" | "compact";

const STORAGE_KEY = "caseflow.density";
const listeners = new Set<() => void>();

function readPreference(): DensityPreference {
  try {
    return localStorage.getItem(STORAGE_KEY) === "compact" ? "compact" : "comfortable";
  } catch {
    return "comfortable";
  }
}

let preference: DensityPreference = readPreference();

function apply() {
  if (typeof document === "undefined") return;
  const root = document.documentElement;
  if (preference === "compact") root.setAttribute("data-density", "compact");
  else root.removeAttribute("data-density");
}

apply();

export function setDensityPreference(next: DensityPreference) {
  preference = next;
  try {
    if (next === "compact") localStorage.setItem(STORAGE_KEY, next);
    else localStorage.removeItem(STORAGE_KEY);
  } catch { /* The choice still applies for this visit when storage is unavailable. */ }
  apply();
  listeners.forEach(listener => listener());
}

function subscribe(listener: () => void) {
  listeners.add(listener);
  return () => { listeners.delete(listener); };
}

/** Row and spacing density for data-heavy pages; compact fits more rows per screen. */
export function useDensity() {
  const current = useSyncExternalStore(subscribe, () => preference, () => "comfortable" as DensityPreference);
  return { preference: current, setPreference: setDensityPreference };
}

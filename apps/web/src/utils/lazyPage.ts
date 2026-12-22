import { lazy, type ComponentType } from "react";

const RELOAD_KEY = "caseflow:page-reload-at";
const RELOAD_WINDOW_MS = 30_000;

function claimReload() {
  if (!navigator.onLine) return false;
  try {
    const last = Number(sessionStorage.getItem(RELOAD_KEY));
    if (last && Date.now() - last < RELOAD_WINDOW_MS) return false;
    sessionStorage.setItem(RELOAD_KEY, String(Date.now()));
    return true;
  } catch {
    return false;
  }
}

export function lazyPage(load: () => Promise<ComponentType>) {
  return lazy(async () => {
    try {
      return { default: await load() };
    } catch (error) {
      if (!claimReload()) throw error;
      console.warn("A page file failed to load; reloading once.", error);
      window.location.reload();
      return new Promise<never>(() => undefined);
    }
  });
}

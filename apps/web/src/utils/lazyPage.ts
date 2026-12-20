import { lazy, type ComponentType } from "react";

const RELOAD_KEY = "caseflow:page-reload-at";
const RELOAD_WINDOW_MS = 30_000;

// True when this tab may reload now. Remembering the time stops a page that is really broken from reloading forever.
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

/**
 * Loads a page on demand. A dropped connection, or a file replaced by a new deployment, makes the import fail,
 * and the browser can keep that failure until the document reloads. So reload once, then show the error screen.
 */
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

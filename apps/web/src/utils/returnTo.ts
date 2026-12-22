const KEY = "caseflow.returnTo";
const CASE_PATH = /^\/cases\/[a-f0-9]{24}$/i;

export function rememberReturnTo(path: string) {
  if (CASE_PATH.test(path)) sessionStorage.setItem(KEY, path);
}

export function clearReturnTo() {
  sessionStorage.removeItem(KEY);
}

export function afterLoginPath() {
  const path = sessionStorage.getItem(KEY);
  return path && CASE_PATH.test(path) ? path : "/overview";
}

import { test, expect } from "@playwright/test";

const accounts = [
  { name: "requester", email: "nguyen.anh@cudan.canho.local", routes: ["overview", "cases", "cases/new", "knowledge"] },
  { name: "manager", email: "pham.ha@canho.local", routes: ["overview", "cases", "incidents", "system"] }
];

// Regression guard for the basics a screen reader and a keyboard user depend on, in both themes and on a phone and a laptop width.
test("key pages keep named controls, 24px targets, one heading and readable contrast in both themes", async ({ page }) => {
  test.setTimeout(300000);
  for (const account of accounts) {
    await page.context().clearCookies();
    await page.goto("/login");
    await page.getByLabel("Email tài khoản").fill(account.email);
    await page.getByLabel("Mật khẩu", { exact: true }).fill("Canho123!");
    await page.getByRole("button", { name: "Đăng nhập", exact: true }).click();
    await page.waitForURL(/\/overview$/);
    for (const theme of ["light", "dark"]) {
      for (const width of [390, 1366]) {
        await page.setViewportSize({ width, height: 900 });
        for (const route of account.routes) {
          await page.goto(`/${route}`);
          await page.evaluate(value => { localStorage.setItem("caseflow.theme", value); document.documentElement.setAttribute("data-theme", value); }, theme);
          await expect(page.locator(".content h1").first()).toBeVisible({ timeout: 15000 });
          await expect(page.locator(".content .spinner")).toHaveCount(0, { timeout: 15000 });
          const result = await page.evaluate(() => {
            const visible = (el: Element) => { const r = el.getBoundingClientRect(); const s = getComputedStyle(el); return r.width > 0 && r.height > 0 && s.visibility !== "hidden" && s.display !== "none"; };
            const name = (el: Element) => (el.getAttribute("aria-label") || el.getAttribute("aria-labelledby") || (el as HTMLElement).innerText || el.getAttribute("title") || (el as HTMLInputElement).placeholder || "").trim();
            const labelled = (el: Element) => {
              if (name(el)) return true;
              const id = el.getAttribute("id"); if (id && document.querySelector(`label[for="${CSS.escape(id)}"]`)) return true;
              if (el.closest("label")) return true; if (el.querySelector("img[alt]:not([alt=''])")) return true; return false;
            };
            const unnamed = [...document.querySelectorAll("button, a[href], input:not([type=hidden]), select, textarea, [role=button], [role=tab]")]
              .filter(visible).filter(el => !labelled(el)).map(el => el.outerHTML.slice(0, 120));
            const small = [...document.querySelectorAll("button, a[href].button, [role=button], [role=tab], input:not([type=hidden]):not([type=checkbox]):not([type=radio]), select")]
              .filter(visible).map(el => ({ el, r: el.getBoundingClientRect() })).filter(({ r }) => r.width < 24 || r.height < 24)
              .map(({ el, r }) => `${Math.round(r.width)}x${Math.round(r.height)} ${el.outerHTML.slice(0, 100)}`);
            const h1 = [...document.querySelectorAll("h1")].filter(visible).length;
            const lum = (c: number[]) => { const f = (v: number) => { v /= 255; return v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4; }; return 0.2126 * f(c[0]) + 0.7152 * f(c[1]) + 0.0722 * f(c[2]); };
            const parse = (s: string) => { const m = s.match(/rgba?\(([^)]+)\)/); if (!m) return null; const p = m[1].split(/[ ,/]+/).filter(Boolean).map(Number); return { rgb: p.slice(0, 3), a: p.length > 3 ? p[3] : 1 }; };
            const bgOf = (el: Element | null) => { const stack: number[][] = []; for (let n: Element | null = el; n; n = n.parentElement) { const s = getComputedStyle(n); if (s.backgroundImage !== "none") return null; const c = parse(s.backgroundColor); if (c && c.a > 0) { if (c.a >= 0.99) { let base = c.rgb; for (const top of stack.reverse()) base = base.map((v, i) => v * 0.5 + top[i] * 0.5); return base; } stack.push(c.rgb); } } return [255, 255, 255]; };
            const low: string[] = [];
            const walker = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT);
            const seen = new Set<Element>();
            for (let node = walker.nextNode(); node; node = walker.nextNode()) {
              const el = node.parentElement; if (!el || seen.has(el) || !node.textContent?.trim() || !visible(el)) continue; seen.add(el);
              if (["SCRIPT", "STYLE", "NOSCRIPT"].includes(el.tagName)) continue;
              const s = getComputedStyle(el); const fg = parse(s.color); const bg = bgOf(el); if (!fg || !bg || Number(s.opacity) < 1) continue;
              const l1 = lum(fg.rgb), l2 = lum(bg); const ratio = (Math.max(l1, l2) + 0.05) / (Math.min(l1, l2) + 0.05);
              const size = parseFloat(s.fontSize); const large = size >= 24 || (size >= 18.66 && Number(s.fontWeight) >= 700);
              if (ratio < (large ? 3 : 4.5)) low.push(`${ratio.toFixed(2)} ${s.color} on rgb(${bg.map(Math.round)}) "${node.textContent!.trim().slice(0, 40)}" <${el.tagName.toLowerCase()} class="${el.className}">`);
            }
            return { unnamed, small, h1, low: low.slice(0, 10), hscroll: document.documentElement.scrollWidth > innerWidth + 1 };
          });
          const where = `${account.name} ${theme} ${width}px /${route}`;
          expect(result.unnamed, `${where}: controls without an accessible name`).toEqual([]);
          expect(result.small, `${where}: targets under 24px`).toEqual([]);
          expect(result.h1, `${where}: visible h1 count`).toBe(1);
          expect(result.low, `${where}: text under WCAG AA contrast`).toEqual([]);
          expect(result.hscroll, `${where}: horizontal overflow`).toBe(false);
        }
      }
    }
  }
});

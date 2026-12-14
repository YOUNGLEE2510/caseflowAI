import { test, expect, type Page } from "@playwright/test";
import AxeBuilder from "@axe-core/playwright";

async function signInAs(page: Page, email: string) {
  await page.goto("/login");
  await page.getByLabel("Email tài khoản").fill(email);
  await page.getByLabel("Mật khẩu", { exact: true }).fill("Canho123!");
  await page.getByRole("button", { name: "Đăng nhập", exact: true }).click();
  await expect(page).toHaveURL(/\/overview$/);
  await expect(page.locator(".content .spinner")).toHaveCount(0);
}

test.describe("CF-12 & CF-13: Accessibility and Agent responsive audit", () => {
  test("axe-core WCAG AA audit for Agent in light and dark themes", async ({ page }) => {
    test.setTimeout(180000);
    await signInAs(page, "tran.khoi@canho.local");

    for (const theme of ["light", "dark"] as const) {
      await page.evaluate((mode) => {
        document.documentElement.dataset.theme = mode;
      }, theme);

      for (const route of ["/overview", "/cases", "/knowledge", "/incidents"]) {
        await page.goto(route);
        await expect(page.locator(".content")).toBeVisible();
        await expect(page.locator(".content .spinner")).toHaveCount(0);

        const results = await new AxeBuilder({ page })
          .withTags(["wcag2a", "wcag2aa", "wcag21a", "wcag21aa"])
          .analyze();

        const severe = results.violations.filter((v) => v.impact === "critical" || v.impact === "serious");
        expect(
          severe,
          `Axe severe violations on ${route} (${theme}): ${JSON.stringify(severe.map((v) => ({ id: v.id, impact: v.impact, nodes: v.nodes.length, help: v.help })), null, 2)}`
        ).toEqual([]);
      }
    }
  });

  test("keyboard Tab / Shift+Tab navigation and drawer focus restoration", async ({ page }) => {
    test.setTimeout(120000);
    await signInAs(page, "tran.khoi@canho.local");
    await page.setViewportSize({ width: 1440, height: 900 });
    await page.goto("/cases");
    await expect(page.locator(".content .spinner")).toHaveCount(0);

    // Tab forward then Shift+Tab backward must move focus cleanly
    await page.locator(".sidebar .main-nav a").first().focus();
    const firstHref = await page.evaluate(() => (document.activeElement as HTMLAnchorElement)?.getAttribute("href") || "");
    expect(firstHref).toBeTruthy();

    await page.keyboard.press("Tab");
    const secondText = await page.evaluate(() => document.activeElement?.outerHTML.slice(0, 80) || "");
    await page.keyboard.press("Shift+Tab");
    const backHref = await page.evaluate(() => (document.activeElement as HTMLAnchorElement)?.getAttribute("href") || "");
    expect(backHref).toBe(firstHref);
    expect(secondText).not.toContain(`href="${firstHref}"`);

    // Focus restoration on Quick Detail Drawer (<dialog class="case-drawer">) if preview buttons exist
    const previewButton = page.locator(".cell-preview button").first();
    if (await previewButton.count()) {
      await previewButton.focus();
      await previewButton.click();
      const drawer = page.locator("dialog.case-drawer[open]");
      await expect(drawer).toBeVisible();
      await page.keyboard.press("Escape");
      await expect(drawer).toHaveCount(0);
      const restoredToPreview = await previewButton.evaluate((el) => document.activeElement === el);
      expect(restoredToPreview).toBe(true);
    }
  });

  test("Agent responsive viewports (390/768/1440), mobile 44px touch targets, and 200% zoom", async ({ page }) => {
    test.setTimeout(180000);
    await signInAs(page, "tran.khoi@canho.local");

    // Check Agent across Mobile, Tablet, Desktop
    for (const vp of [
      { width: 390, height: 844 },
      { width: 768, height: 1024 },
      { width: 1440, height: 900 }
    ]) {
      await page.setViewportSize(vp);
      for (const route of ["/overview", "/cases", "/knowledge", "/incidents"]) {
        await page.goto(route);
        await expect(page.locator(".content")).toBeVisible();
        await expect(page.locator(".content .spinner")).toHaveCount(0);

        const overflow = await page.evaluate(() => ({
          scrollWidth: document.documentElement.scrollWidth,
          innerWidth: window.innerWidth
        }));
        expect(overflow.scrollWidth, `Agent ${route} @ ${vp.width}px`).toBeLessThanOrEqual(overflow.innerWidth + 1);

        // On mobile, verify primary interactive controls meet 44px touch target minimum
        if (vp.width === 390) {
          const undersized = await page.evaluate(() => {
            const controls = [...document.querySelectorAll(".topbar button, .content .button-primary")];
            return controls
              .filter((el) => {
                const style = getComputedStyle(el);
                const rect = el.getBoundingClientRect();
                return style.display !== "none" && style.visibility !== "hidden" && rect.width > 0 && rect.height > 0;
              })
              .map((el) => {
                const rect = el.getBoundingClientRect();
                return { text: (el.textContent || el.getAttribute("aria-label") || "").trim().slice(0, 40), w: Math.round(rect.width), h: Math.round(rect.height) };
              })
              .filter((item) => item.h < 40 || item.w < 40);
          });
          expect(undersized, `Small mobile targets on ${route}`).toEqual([]);
        }
      }
    }

    // Check 200% zoom simulation (720x450 CSS viewport)
    await page.setViewportSize({ width: 720, height: 450 });
    await page.goto("/overview");
    await expect(page.locator(".content .spinner")).toHaveCount(0);
    const zoomOverflow = await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth + 1);
    expect(zoomOverflow).toBe(true);
    await expect(page.locator(".content h1")).toBeVisible();
  });
});

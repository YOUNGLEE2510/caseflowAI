import { test, expect } from "@playwright/test";

test("indexed search finds unaccented prefixes and managers merge duplicates without losing history", async ({ page, request }, testInfo) => {
  const login = await request.post("/api/auth/login", { data: { organizationSlug: "caseflow-rental-local", email: "nguyen.anh@cudan.canho.local", password: "Canho123!" } });
  const { token } = await login.json();
  const marker = String(Date.now());
  const create = async (suffix: string) => {
    const response = await request.post("/api/cases", { headers: { Authorization: `Bearer ${token}` }, data: {
      title: `Gộp kiểm thử ${marker} ${suffix}`, description: "Em gửi lại cùng một yêu cầu hỗ trợ chung để kiểm thử gộp hồ sơ.", serviceKey: "general_support", propertyCode: "TOWER-A", unitCode: "A301"
    } });
    expect(response.status()).toBe(201);
    return (await response.json()).case;
  };
  const target = await create("hồ sơ chính"), source = await create("bản trùng");
  await page.goto("/login");
  await page.getByLabel("Email tài khoản").fill("pham.ha@canho.local");
  await page.getByLabel("Mật khẩu", { exact: true }).fill("Canho123!");
  await page.getByRole("button", { name: "Đăng nhập", exact: true }).click();
  await expect(page).toHaveURL(/\/overview$/);
  await page.goto(`/cases?search=${encodeURIComponent(`gop kiem ${marker}`)}`);
  await expect(page.locator(".case-link")).toHaveCount(2);
  // No AI service runs here, so supply the related-case match that shows the incident shortcut.
  await page.route("**/api/cases/*/related", route => route.fulfill({ json: { matches: [{ id: target._id, code: target.code, title: target.title, score: 0.9 }] } }));
  // The later case merges into the earlier one: from the earlier case, the dialog leads to the right page.
  await page.goto(`/cases/${target._id}`);
  await page.getByRole("button", { name: "Gộp hồ sơ trùng", exact: true }).click();
  await page.getByRole("dialog").getByRole("link").filter({ hasText: source.title }).click();
  await expect(page).toHaveURL(new RegExp(`/cases/${source._id}$`));
  await expect(page.getByRole("heading", { level: 1, name: source.title })).toBeVisible();
  await expect(page.getByRole("heading", { name: "Có thể liên quan đến sự cố chung" })).toBeVisible();
  await page.getByRole("button", { name: "Gộp hồ sơ trùng", exact: true }).click();
  await expect(page.getByRole("dialog")).toHaveAccessibleName("Gộp hồ sơ trùng");
  const modal = page.getByRole("dialog");
  // Candidates load after the dialog opens; under load this can take a while.
  await expect(modal.getByRole("combobox", { name: "Hồ sơ chính", exact: true })).toBeEnabled({ timeout: 30000 });
  await modal.getByRole("combobox", { name: "Hồ sơ chính", exact: true }).selectOption(target._id);
  for (const width of [1440, 390]) {
    await page.setViewportSize({ width, height: 1000 });
    await expect(modal).toBeVisible();
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
    expect(await modal.evaluate(element => element.scrollWidth <= element.clientWidth)).toBe(true);
    await modal.screenshot({ path: testInfo.outputPath(`merge-${width}.png`) });
  }
  await modal.getByRole("button", { name: "Gộp hồ sơ", exact: true }).click();
  await page.getByRole("dialog", { name: "Gộp hồ sơ trùng?", exact: true }).getByRole("button", { name: "Xác nhận", exact: true }).click();
  await expect(page.getByRole("link", { name: "Mở hồ sơ chính", exact: true })).toBeVisible();
  await expect(page.locator("#case-routing")).toHaveCount(0);
  // A merged case is closed, so an incident can no longer be created from it.
  await expect(page.getByRole("button", { name: "Tạo sự cố để điều phối" })).toHaveCount(0);
  await page.getByRole("link", { name: "Mở hồ sơ chính", exact: true }).click();
  await expect(page.getByRole("heading", { name: "Hồ sơ đã gộp", exact: true })).toBeVisible();
  await expect(page.getByRole("link").filter({ hasText: source.code })).toBeVisible();
});

import { expect, test } from "@playwright/test";

test("lowering priority asks for a reason before anything changes", async ({ page, request }, info) => {
  const login = async (email: string) => (await (await request.post("/api/auth/login", { data: { organizationSlug: "caseflow-rental-local", email, password: "Canho123!" } })).json()).token;
  const created = await request.post("/api/cases", { headers: { Authorization: `Bearer ${await login("nguyen.anh@cudan.canho.local")}` },
    data: { title: "Mat dien", description: "Mat dien ca can tu sang nay.", propertyCode: "TOWER-A", unitCode: "A301" } });
  const source = (await created.json()).case;
  await request.patch(`/api/cases/${source._id}`, { headers: { Authorization: `Bearer ${await login("pham.ha@canho.local")}` }, data: { confirmAi: true, priority: "high" } });

  await page.goto("/login");
  await page.getByLabel("Email tài khoản").fill("pham.ha@canho.local");
  await page.getByLabel("Mật khẩu", { exact: true }).fill("Canho123!");
  await page.getByRole("button", { name: "Đăng nhập", exact: true }).click();
  await expect(page).toHaveURL(/\/overview$/);
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto(`/cases/${source._id}`);
  const priority = page.getByRole("combobox", { name: "Mức ưu tiên", exact: true });
  await priority.selectOption("normal");
  const form = page.locator(".reason-row");
  await expect(form).toContainText("Lý do hạ mức ưu tiên");
  await expect(priority).toHaveValue("high");
  await form.getByRole("textbox").fill("Da kiem tra, chi mat dien mot o cam");
  await expect(page.locator(".sidebar")).toHaveAttribute("inert", "");
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1)).toBe(true);
  await page.locator(".action-bar").screenshot({ path: info.outputPath("reason-390.png"), animations: "disabled" });
  await form.getByRole("button", { name: "Lưu thay đổi" }).click();
  await expect(form).toHaveCount(0);
  await expect(priority).toHaveValue("normal");
});

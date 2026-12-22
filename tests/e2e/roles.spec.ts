import { test, expect } from "@playwright/test";

for (const [role, email, routes, denied] of [
  ["requester", "nguyen.anh@cudan.canho.local", ["/overview", "/cases", "/cases/new", "/knowledge", "/profile"], ["/api/users", "/api/incidents", "/api/rental/units"]],
  ["agent", "tran.khoi@canho.local", ["/overview", "/cases", "/incidents", "/units", "/rental", "/profile"], []],
  ["manager", "pham.ha@canho.local", ["/overview", "/cases", "/incidents", "/units", "/rental", "/users", "/services", "/system", "/profile"], []],
  ["manager", "nguyen.trang@canho.local", ["/overview", "/cases", "/incidents", "/units", "/rental", "/users", "/services", "/system", "/profile"], []],
  ["org_admin", "tran.khoa@canho.local", ["/overview", "/cases", "/incidents", "/units", "/rental", "/users", "/services", "/system", "/profile"], []],
  ["platform_admin", "platform@caseflow.local", ["/overview", "/cases", "/incidents", "/units", "/rental", "/users", "/services", "/system", "/profile"], []]
] as const) {
  test(`${role} ${email} navigates allowed screens and respects API restrictions`, async ({ page, request }, info) => {
    const errors: string[] = [];
    page.on("pageerror", error => errors.push(error.message));
    page.on("response", response => { if (response.url().includes("/api/") && response.status() >= 500) errors.push(`HTTP ${response.status()}`); });
    const login = await request.post("/api/auth/login", { data: { organizationSlug: "caseflow-rental-local", email, password: "Canho123!" } });
    expect(login.ok()).toBe(true);
    const { token } = await login.json();
    const profileSecurity = await request.get("/api/profile/security", { headers: { Authorization: `Bearer ${token}` } });
    expect(profileSecurity.ok()).toBe(true);
    const { mfaAvailable } = await profileSecurity.json();
    expect(mfaAvailable).toBe(role !== "requester");
    for (const path of denied) expect((await request.get(path, { headers: { Authorization: `Bearer ${token}` } })).status()).toBe(403);
    if (role === "agent") {
      const directory = await request.get("/api/users", { headers: { Authorization: `Bearer ${token}` } });
      expect(directory.ok()).toBe(true);
      const { users } = await directory.json();
      expect(users.length).toBeGreaterThan(0);
      expect(users.every((user: { role: string; team: string; passwordHash?: string }) => user.role === "agent" && user.team === users[0].team && !user.passwordHash)).toBe(true);
      expect((await request.post("/api/users", { headers: { Authorization: `Bearer ${token}` }, data: {} })).status()).toBe(403);
    }
    await page.goto("/login");
    await page.getByLabel("Email tài khoản", { exact: true }).fill(email);
    await page.getByLabel("Mật khẩu", { exact: true }).fill("Canho123!");
    await page.getByRole("button", { name: "Đăng nhập", exact: true }).click();
    await expect(page).toHaveURL(/\/overview$/);
    for (const route of routes) {
      await page.goto(route);
      await expect(page.locator(".app-frame main h1").first()).toBeVisible();
      await expect(page.locator("main .spinner").first()).toBeHidden();
      expect(await page.locator("main [role=alert]").count()).toBe(0);
      expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1)).toBe(true);
    }
    await page.setViewportSize({ width: 375, height: 900 });
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1)).toBe(true);
    await page.screenshot({ path: info.outputPath(`${role}-mobile.png`), fullPage: true, animations: "disabled" });
    expect(errors).toEqual([]);
  });
}

test("an agent sees a colleague's case as read-only and can only take unassigned ones", async ({ page, request }) => {
  const signIn = async (email: string) => (await (await request.post("/api/auth/login", { data: { organizationSlug: "caseflow-rental-local", email, password: "Canho123!" } })).json()).token as string;
  const manager = { Authorization: `Bearer ${await signIn("pham.ha@canho.local")}` };
  const { cases } = await (await request.get("/api/cases?limit=100", { headers: manager })).json();
  const { users } = await (await request.get("/api/users", { headers: manager })).json();
  const colleague = users.find((user: { name: string }) => user.name === "Bùi Quốc Huy");
  const water = cases.filter((item: { category: string; status: string; mergedIntoId?: string | null }) => item.category === "water" && !item.mergedIntoId && !["resolved", "closed"].includes(item.status));
  expect(colleague).toBeTruthy();
  expect(water.length).toBeGreaterThanOrEqual(2);
  const open = water.find((item: { assigneeId?: string | null }) => !item.assigneeId);
  const owned = water.find((item: { _id: string }) => item._id !== open?._id);
  expect(open && owned).toBeTruthy();
  for (const item of [owned, open]) if (item.ai?.reviewStatus === "pending") expect((await request.patch(`/api/cases/${item._id}`, { headers: manager, data: { confirmAi: true } })).ok()).toBe(true);
  expect((await request.patch(`/api/cases/${owned._id}`, { headers: manager, data: { assigneeId: colleague.id } })).ok()).toBe(true);

  await page.goto("/login");
  await page.getByLabel("Email tài khoản", { exact: true }).fill("nguyen.nam@canho.local");
  await page.getByLabel("Mật khẩu", { exact: true }).fill("Canho123!");
  await page.getByRole("button", { name: "Đăng nhập", exact: true }).click();
  await expect(page).toHaveURL(/\/overview$/);

  await page.goto(`/cases/${owned._id}`);
  const bar = page.locator("#case-routing");
  await expect(bar.getByText("Hồ sơ do Bùi Quốc Huy phụ trách")).toBeVisible();
  for (const label of ["Trạng thái", "Mức ưu tiên", "Dịch vụ"]) await expect(bar.getByLabel(label, { exact: true })).toBeDisabled();
  await expect(bar.getByRole("button", { name: /Người xử lý/ })).toBeDisabled();

  await page.goto(`/cases/${open._id}`);
  await bar.getByRole("button", { name: /Người xử lý/ }).click();
  const choices = page.getByRole("listbox").getByRole("option");
  await expect(choices.filter({ hasText: "Nguyễn Văn Nam" })).toHaveCount(1);
  await expect(choices.filter({ hasText: "Bùi Quốc Huy" })).toHaveCount(0);
});

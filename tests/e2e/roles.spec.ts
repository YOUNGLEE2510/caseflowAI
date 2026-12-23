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
    await expect(page.locator(".sidebar")).toHaveCSS("box-shadow", "none");
    await expect.poll(() => page.locator(".sidebar").evaluate(node => node.getBoundingClientRect().right)).toBeLessThanOrEqual(-1);
    await page.route(/\/api\/cases\?/, async route => {
      const response = await route.fetch();
      const body = await response.json();
      const updatedAt = new Date(Date.now() - 59 * 60_000).toISOString();
      await route.fulfill({ response, json: { ...body, cases: body.cases.map((item: object) => ({ ...item, code: "CF-2026-4DFCEBB1DEB3", updatedAt })) } });
    });
    await page.goto("/cases");
    const rows = page.locator(".cases-table tbody tr");
    await expect(rows.first()).toBeVisible();
    const collisions = await rows.evaluateAll(items => items.filter(item => {
      const range = document.createRange();
      range.selectNodeContents(item.querySelector(".cell-updated")!);
      const time = range.getBoundingClientRect();
      return [".case-link", ".badge-status"].some(selector => {
        const box = item.querySelector(selector)!.getBoundingClientRect();
        return box.right > time.left && box.left < time.right && box.bottom > time.top && box.top < time.bottom;
      });
    }).length);
    expect(collisions).toBe(0);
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
  await expect(page.locator(".risk-badge")).toBeVisible();
  for (const label of ["Trạng thái", "Mức ưu tiên", "Dịch vụ"]) await expect(bar.getByLabel(label, { exact: true })).toBeDisabled();
  await expect(bar.getByRole("button", { name: /Người xử lý/ })).toBeDisabled();
  // Shortcuts elsewhere on the page follow the same rule, and the workload list stays readable.
  await expect(page.getByRole("heading", { name: "Gợi ý phân công" })).toBeVisible();
  await expect(page.getByRole("button", { name: /^Giao cho / })).toHaveCount(0);
  await expect(page.getByRole("button", { name: "Áp dụng mức ưu tiên gợi ý" })).toHaveCount(0);
  const reply = page.getByLabel("Nội dung phản hồi", { exact: true });
  await reply.fill("Nội dung chỉ dành cho hồ sơ này");

  // Moving to another case without a page load must not carry the unsent reply along.
  await page.evaluate(path => { history.pushState({}, "", path); dispatchEvent(new PopStateEvent("popstate", { state: {} })); }, `/cases/${open._id}`);
  await expect(page.getByRole("heading", { level: 1, name: open.title })).toBeVisible();
  await expect(reply).toHaveValue("");
  const services = bar.getByLabel("Dịch vụ", { exact: true }).locator("option");
  await expect(services.filter({ hasText: "Kỹ thuật điện nước" })).not.toHaveCount(0);
  await expect(services.filter({ hasNotText: "Kỹ thuật điện nước" })).toHaveCount(0);
  await bar.getByRole("button", { name: /Người xử lý/ }).click();
  const choices = page.getByRole("listbox").getByRole("option");
  await expect(choices.filter({ hasText: "Nguyễn Văn Nam" })).toHaveCount(1);
  await expect(choices.filter({ hasText: "Bùi Quốc Huy" })).toHaveCount(0);
});

test("the board and closed cases offer only actions the API accepts", async ({ page, request }) => {
  const signIn = async (email: string) => (await (await request.post("/api/auth/login", { data: { organizationSlug: "caseflow-rental-local", email, password: "Canho123!" } })).json()).token as string;
  const manager = { Authorization: `Bearer ${await signIn("pham.ha@canho.local")}` };
  const list = async (query: string) => (await (await request.get(`/api/cases?limit=50&${query}`, { headers: manager })).json()).cases;
  await page.goto("/login");
  await page.getByLabel("Email tài khoản", { exact: true }).fill("nguyen.nam@canho.local");
  await page.getByLabel("Mật khẩu", { exact: true }).fill("Canho123!");
  await page.getByRole("button", { name: "Đăng nhập", exact: true }).click();
  await expect(page).toHaveURL(/\/overview$/);

  const others = (await list("status=open")).filter((item: { team: string; assigneeName?: string }) => item.team === "Kỹ thuật điện nước" && item.assigneeName && item.assigneeName !== "Nguyễn Văn Nam");
  expect(others.length).toBeGreaterThan(0);
  await page.goto("/cases?queue=all&status=open");
  await page.getByRole("button", { name: "Dạng Kanban" }).click();
  await expect(page.locator(".case-board-card").first()).toBeVisible();
  // Waiting needs a reason, which only the case page asks for.
  await expect(page.locator(".case-board").getByRole("button", { name: /Chuyển chờ phản hồi/ })).toHaveCount(0);
  for (const item of others) await expect(page.locator(".case-board-card").filter({ hasText: item.code }).getByRole("button")).toHaveCount(0);

  // Close a case the way it really happens: staff resolve it, then the resident confirms.
  const resident = { Authorization: `Bearer ${await signIn("nguyen.anh@cudan.canho.local")}` };
  const closed = others.find((item: { requesterName: string }) => item.requesterName === "Nguyễn Minh Anh");
  expect(closed).toBeTruthy();
  if (closed.status === "triaged") expect((await request.patch(`/api/cases/${closed._id}`, { headers: manager, data: { status: "in_progress" } })).ok()).toBe(true);
  const resolved = await request.patch(`/api/cases/${closed._id}`, { headers: manager, data: { status: "resolved", resolutionNote: "Đã kiểm tra và khắc phục xong." } });
  expect(resolved.ok(), await resolved.text()).toBe(true);
  const confirmed = await request.post(`/api/cases/${closed._id}/close`, { headers: resident });
  expect(confirmed.ok(), await confirmed.text()).toBe(true);
  await page.goto(`/cases/${closed._id}`);
  await expect(page.getByRole("heading", { name: "Phản hồi và ghi chú" })).toBeVisible();
  await expect(page.getByText("Hồ sơ đã đóng. Mở lại hồ sơ để tiếp tục trao đổi.")).toBeVisible();
  await expect(page.locator(".risk-badge")).toHaveCount(0);
  await expect(page.getByLabel("Nội dung phản hồi", { exact: true })).toHaveCount(0);
});

test("a case link from an email opens that case after signing in", async ({ page, request }) => {
  const email = "nguyen.anh@cudan.canho.local";
  const { token } = await (await request.post("/api/auth/login", { data: { organizationSlug: "caseflow-rental-local", email, password: "Canho123!" } })).json();
  const { cases } = await (await request.get("/api/cases?limit=1", { headers: { Authorization: `Bearer ${token}` } })).json();
  const path = `/cases/${cases[0]._id}`;
  const signIn = async () => {
    await page.getByLabel("Email tài khoản", { exact: true }).fill(email);
    await page.getByLabel("Mật khẩu", { exact: true }).fill("Canho123!");
    await page.getByRole("button", { name: "Đăng nhập", exact: true }).click();
  };
  await page.goto(path);
  await expect(page).toHaveURL(/\/login$/);
  await signIn();
  await expect(page).toHaveURL(new RegExp(`${path}$`));
  await expect.poll(() => page.evaluate(() => sessionStorage.getItem("caseflow.returnTo"))).toBeNull();
});

test("switching to English translates the resident title and the relative times at once", async ({ page }) => {
  await page.goto("/login");
  await page.getByLabel("Email tài khoản", { exact: true }).fill("nguyen.anh@cudan.canho.local");
  await page.getByLabel("Mật khẩu", { exact: true }).fill("Canho123!");
  await page.getByRole("button", { name: "Đăng nhập", exact: true }).click();
  await expect(page).toHaveURL(/\/overview$/);
  await expect(page.locator(".user-summary small")).toHaveText("Người thuê căn A301");
  await page.getByRole("button", { name: /Ngôn ngữ/ }).first().click();
  await page.getByRole("option", { name: /English/ }).click();
  await expect(page.locator(".user-summary small")).toHaveText("Resident, unit A301");
});

import { expect, test } from "@playwright/test";

// No model is called: the browser gets a fixed capability and draft; sending goes to the real API.
test("staff draft a reply, check it, and send it to the resident", async ({ page, request }, info) => {
  const resident = await request.post("/api/auth/login", { data: { organizationSlug: "caseflow-rental-local", email: "nguyen.anh@cudan.canho.local", password: "Canho123!" } });
  const created = await request.post("/api/cases", { headers: { Authorization: `Bearer ${(await resident.json()).token}` },
    data: { title: "Ro ri nuoc", description: "Ro ri nuoc duoi bon rua tu sang nay.", propertyCode: "TOWER-A", unitCode: "A301" } });
  const source = (await created.json()).case;

  await page.route("**/api/knowledge/capabilities", route => route.fulfill({ json: { generation: true } }));
  await page.route("**/api/recommendations", route => route.fulfill({ json: { recommendation: { _id: "r1", citations: [{ id: "k1", title: "Xử lý rò rỉ nước", excerpt: "", sourceLabel: "", version: "1" }],
    items: [{ _id: "i1", action: "draft_reply", reason: "", content: "Anh chị khóa van nước tổng và chờ kỹ thuật [S1].", decision: "pending" }] } } }));
  await page.route("**/api/recommendations/r1/items/i1", route => route.fulfill({ json: { recommendation: null } }));

  await page.goto("/login");
  await page.getByLabel("Email tài khoản").fill("pham.ha@canho.local");
  await page.getByLabel("Mật khẩu", { exact: true }).fill("Canho123!");
  await page.getByRole("button", { name: "Đăng nhập", exact: true }).click();
  await expect(page).toHaveURL(/\/overview$/);
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto(`/cases/${source._id}`);

  await page.getByRole("button", { name: "Soạn trả lời từ kho tri thức" }).click();
  const box = page.getByLabel("Nội dung phản hồi");
  await expect(box).toHaveValue("Anh chị khóa van nước tổng và chờ kỹ thuật.");
  await expect(page.getByRole("checkbox", { name: "Ghi chú nội bộ" })).not.toBeChecked();
  await expect(page.locator(".reply-draft")).toContainText("Xử lý rò rỉ nước");
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1)).toBe(true);
  await page.locator("#case-conversation").screenshot({ path: info.outputPath("draft-390.png"), animations: "disabled" });

  await page.locator(".comment-form").getByRole("button", { name: "Gửi" }).click();
  await expect(page.locator("#case-conversation article")).toContainText("Anh chị khóa van nước tổng");
});

import { expect, test } from "@playwright/test";

// No model is called: the browser gets a fixed proposal, and approving it goes to the real API.
const proposal = {
  title: "Ổ điện phòng khách bốc khói tại căn A301", serviceKey: "electrical", modelServiceKey: "electrical", needsServiceChoice: false,
  assetCode: null, propertyCode: "TOWER-A", unitCode: "A301", priority: "urgent", priorityReasons: ["Có dấu hiệu nguy hiểm cháy nổ hoặc điện"], priorityDisagreement: true,
  questions: ["Cầu dao đã được ngắt chưa?", "Trong phòng còn mùi khét không?"]
};

test("manager checks the prepared case and approves it once", async ({ page, request }, info) => {
  const resident = await request.post("/api/auth/login", { data: { organizationSlug: "caseflow-rental-local", email: "nguyen.anh@cudan.canho.local", password: "Canho123!" } });
  expect(resident.ok()).toBe(true);
  const created = await request.post("/api/cases", { headers: { Authorization: `Bearer ${(await resident.json()).token}` },
    data: { title: "Bao khoi", description: "O dien phong khach boc khoi, co mui khet tu sang nay.", propertyCode: "TOWER-A", unitCode: "A301" } });
  expect(created.ok()).toBe(true);
  const source = (await created.json()).case;

  await page.route("**/api/cases/*/assistant", route => route.fulfill({ json: { assistant: proposal, assistantReason: null } }));
  await page.goto("/login");
  await page.getByLabel("Email tài khoản").fill("pham.ha@canho.local");
  await page.getByLabel("Mật khẩu", { exact: true }).fill("Canho123!");
  await page.getByRole("button", { name: "Đăng nhập", exact: true }).click();
  await expect(page).toHaveURL(/\/overview$/);
  await page.goto(`/cases/${source._id}`);

  const panel = page.locator(".intake-assistant");
  await expect(panel.getByLabel("Tiêu đề")).toHaveValue(proposal.title);
  await expect(panel.getByLabel("Dịch vụ tiếp nhận")).toHaveValue("electrical");
  await expect(panel.getByLabel("Mức ưu tiên đề xuất")).toHaveValue("urgent");
  await expect(panel).toContainText("Cầu dao đã được ngắt chưa?");
  await expect(panel).toContainText("Luật và mô hình đề xuất mức ưu tiên khác nhau");
  await expect(panel).toContainText("TOWER-A · A301");
  // The assignee is recommended for the proposed team, not for the team that holds the case now.
  await expect(panel).toContainText(/và giao cho /);
  for (const width of [1440, 390]) {
    await page.setViewportSize({ width, height: 950 });
    if (width < 600) await expect(page.locator(".sidebar")).toHaveAttribute("inert", "");
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1)).toBe(true);
    expect(await panel.evaluate(element => element.scrollWidth <= element.clientWidth + 1)).toBe(true);
    await page.waitForTimeout(400);
    await panel.screenshot({ path: info.outputPath(`assistant-${width}.png`), animations: "disabled" });
  }

  await panel.getByRole("button", { name: "Duyệt phân luồng" }).click();
  await expect(panel).toHaveCount(0);
  await expect(page.getByRole("heading", { name: proposal.title })).toBeVisible();
  await expect(page.getByRole("combobox", { name: "Dịch vụ", exact: true })).toHaveValue("electrical");
  await expect(page.getByRole("combobox", { name: "Mức ưu tiên", exact: true })).toHaveValue("urgent");
});

test("staff taking a request see the proposed title and questions", async ({ page }, info) => {
  await page.route("**/api/ai/analyze-intake", route => route.fulfill({ json: { source: "hybrid", similar: [], needsReview: true,
    classification: { label: "electrical", confidence: 0.84, summary: "", extracted: {}, topCandidates: [], provider: "ml-service" }, assistant: proposal } }));
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto("/login");
  await page.getByLabel("Email tài khoản").fill("pham.ha@canho.local");
  await page.getByLabel("Mật khẩu", { exact: true }).fill("Canho123!");
  await page.getByRole("button", { name: "Đăng nhập", exact: true }).click();
  await expect(page).toHaveURL(/\/overview$/);
  await page.goto("/cases/new");
  await page.getByLabel("Mô tả chi tiết").fill("Ổ điện phòng khách bốc khói, có mùi khét từ sáng nay.");
  await page.getByRole("button", { name: "Phân tích bằng AI" }).click();
  const preview = page.locator(".ai-preview");
  await expect(preview).toContainText(proposal.questions[0]);
  await expect(preview).toContainText("TOWER-A · A301");
  await preview.getByRole("button", { name: "Dùng tiêu đề này" }).click();
  await expect(page.getByLabel("Tiêu đề")).toHaveValue(proposal.title);
  // Taking the title keeps the panel that proposed it.
  await expect(preview).toContainText(proposal.questions[1]);
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1)).toBe(true);
  await preview.screenshot({ path: info.outputPath("new-case-390.png"), animations: "disabled" });
  await preview.getByRole("button", { name: "Chọn căn đề xuất" }).click();
  await expect(page.getByRole("main").getByLabel("Căn hộ", { exact: true })).toHaveValue("A301");
  await expect(preview).toHaveCount(0);
});

test("changing the apartment context discards analysis from the previous location", async ({ page }) => {
  await page.route("**/api/ai/analyze-intake", route => route.fulfill({ json: { source: "hybrid", similar: [], needsReview: true,
    classification: { label: "electrical", confidence: 0.84, summary: "", extracted: {}, topCandidates: [], provider: "ml-service" }, assistant: proposal } }));
  await page.goto("/login");
  await page.getByLabel("Email tài khoản").fill("pham.ha@canho.local");
  await page.getByLabel("Mật khẩu", { exact: true }).fill("Canho123!");
  await page.getByRole("button", { name: "Đăng nhập", exact: true }).click();
  await expect(page).toHaveURL(/\/overview$/);
  await page.goto("/cases/new");
  // Rental metadata loads asynchronously; wait for the selector, not the temporary text fallback.
  await page.getByRole("combobox", { name: "Cơ sở", exact: true }).selectOption("TOWER-A");
  await page.getByRole("main").getByLabel("Căn hộ", { exact: true }).selectOption("A301");
  await page.getByLabel("Mô tả chi tiết").fill("Ổ điện phòng khách bốc khói, có mùi khét từ sáng nay.");
  await page.getByRole("button", { name: "Phân tích bằng AI" }).click();
  await expect(page.locator(".ai-preview")).toContainText(proposal.title);
  await page.getByRole("main").getByLabel("Căn hộ", { exact: true }).selectOption("A302");
  await expect(page.locator(".ai-preview")).toHaveCount(0);
});

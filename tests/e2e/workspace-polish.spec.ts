import { test, expect, type Page } from "@playwright/test";

async function login(page: Page, email: string) {
  await page.goto("/login");
  await expect(page.locator(".segment-switcher")).toHaveCount(0);
  await page.getByLabel("Email tài khoản").fill(email);
  await page.getByLabel("Mật khẩu", { exact: true }).fill("Canho123!");
  await page.getByRole("button", { name: "Đăng nhập", exact: true }).click();
  await expect(page).toHaveURL(/\/overview$/);
}

test("queue pagination changes records, filters reset pages, sidebar collapse persists", async ({ page }) => {
  await login(page, "pham.ha@canho.local");
  const brand = page.locator(".sidebar .brand");
  const collapse = page.getByRole("button", { name: "Thu gọn sidebar", exact: true });
  const brandBox = await brand.boundingBox();
  const buttonBox = await collapse.boundingBox();
  expect(buttonBox!.y).toBeGreaterThanOrEqual(brandBox!.y);
  expect(buttonBox!.y + buttonBox!.height).toBeLessThanOrEqual(brandBox!.y + brandBox!.height + 1);
  await page.getByRole("button", { name: "Thu gọn sidebar", exact: true }).click();
  await expect(page.locator(".app-frame")).toHaveClass(/sidebar-collapsed/);
  const expand = page.getByRole("button", { name: "Mở rộng sidebar", exact: true });
  await expect(expand).toBeVisible();
  await expect(expand.locator(":scope > svg")).toBeVisible();
  await page.screenshot({ path: "artifacts/ui-review/sidebar-logo-expand.png" });
  await page.reload();
  await expect(page.locator(".app-frame")).toHaveClass(/sidebar-collapsed/);
  await page.getByRole("button", { name: "Mở rộng sidebar", exact: true }).click();
  await expect(page.locator(".organization-summary")).toHaveCount(0);
  // Every manager's plain queue starts on all work; "My team" stays available.
  await page.goto("/cases");
  await expect(page.getByRole("combobox", { name: "Hàng đợi công việc" })).toHaveValue("all");
  await expect(page.locator(".cases-table tbody tr")).toHaveCount(8);
  const first = await page.locator(".case-link").first().innerText();
  await page.getByRole("button", { name: "Trang sau", exact: true }).click();
  await expect(page).toHaveURL(/page=2/);
  await expect(page.locator('.pagination [aria-current="page"]')).toHaveText("2");
  await expect(page.locator(".case-link").first()).not.toHaveText(first);
  await page.getByLabel("Lọc trạng thái").selectOption("waiting");
  await expect(page).not.toHaveURL(/page=2/);
  await expect(page.locator(".status-tabs")).toHaveCount(0);
  await page.getByRole("button", { name: "Xóa bộ lọc", exact: true }).click();
  await expect(page.getByLabel("Lọc trạng thái")).toHaveValue("all");
  await page.getByRole("button", { name: "Đăng xuất", exact: true }).click();
  await page.getByRole("dialog", { name: "Đăng xuất?", exact: true }).getByRole("button", { name: "Hủy", exact: true }).click();
  await expect(page).toHaveURL(/\/cases$/);
});

test("resident sees relevant controls and live unaccented knowledge matches", async ({ page }) => {
  await login(page, "nguyen.anh@cudan.canho.local");
  await expect(page.locator(".requester-home")).toBeVisible();
  await expect(page.locator(".requester-summary-grid article").first()).toHaveCSS("border-top-width", "1px");
  const widths = await page.evaluate(() => ({ home: document.querySelector(".requester-home")!.getBoundingClientRect().width, content: document.querySelector(".content")!.clientWidth }));
  expect(widths.home).toBeGreaterThan(widths.content * 0.8);
  await page.goto("/cases");
  await expect(page.getByRole("columnheader", { name: "Ưu tiên", exact: true })).toHaveCount(0);
  await expect(page.getByLabel("Lọc ưu tiên")).toHaveCount(0);
  await page.goto("/cases/new");
  await expect(page.getByLabel("Mức ưu tiên", { exact: true })).toHaveCount(0);
  await expect(page.getByLabel("Kênh tiếp nhận", { exact: true })).toHaveCount(0);
  await page.goto("/knowledge");
  await page.getByRole("tab", { name: "Tài liệu", exact: true }).click();
  await page.getByLabel("Tìm trong danh mục").fill("MAT KHAU");
  await expect(page.locator(".article-list article").first()).toBeVisible();
  await expect(page.locator(".article-list article")).not.toHaveCount(0);
  await page.getByLabel("Tìm trong danh mục").fill("zzunrelatedzz");
  await expect(page.locator(".article-list article")).toHaveCount(0);
  await expect(page.getByText("Không có tài liệu khớp từ khóa", { exact: true })).toBeVisible();
});

test("mobile administration has explicit navigation, account access and training export", async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await login(page, "tran.khoa@canho.local");
  await page.getByRole("button", { name: "Mở menu", exact: true }).filter({ visible: true }).click();
  await page.locator(".sidebar").getByRole("link", { name: "Vận hành", exact: true }).click();
  await expect(page).toHaveURL(/\/system$/);
  await expect(page.getByRole("button", { name: "Tải dữ liệu huấn luyện CSV" })).toBeVisible();
  await page.getByRole("button", { name: "Tải dữ liệu huấn luyện CSV" }).click();
  const download = page.waitForEvent("download");
  await page.getByRole("dialog", { name: "Xuất dữ liệu huấn luyện?" }).getByRole("button", { name: "Xác nhận", exact: true }).click();
  expect((await download).suggestedFilename()).toBe("caseflow-reviewed-training.csv");
  await page.getByTitle("Menu tài khoản", { exact: true }).click();
  await page.getByRole("menuitem", { name: "Hồ sơ cá nhân", exact: true }).click();
  await expect(page).toHaveURL(/\/profile$/);
  await page.screenshot({ path: "artifacts/ui-review/mobile-account-profile.png" });
});

test("cancelled create has no side effects and confirmation supports keyboard", async ({ page }) => {
  await login(page, "nguyen.anh@cudan.canho.local");
  await page.goto("/cases/new");
  let writes = 0;
  page.on("request", request => { if (request.method() === "POST" && /\/api\/cases$/.test(request.url())) writes++; });
  await page.getByLabel("Tiêu đề", { exact: true }).fill("Yêu cầu cần xác nhận");
  await page.getByRole("combobox", { name: "Cơ sở", exact: true }).selectOption("TOWER-A");
  await page.getByRole("combobox", { name: "Căn hộ", exact: true }).selectOption("A301");
  await page.getByLabel("Mô tả chi tiết").fill("Tôi cần được hỗ trợ về thủ tục học vụ.");
  await page.getByRole("button", { name: "Tạo hồ sơ", exact: true }).click();
  await expect(page.getByRole("dialog", { name: "Gửi yêu cầu?", exact: true })).toBeVisible();
  await page.keyboard.press("Escape");
  await expect(page.getByRole("dialog")).toHaveCount(0);
  expect(writes).toBe(0);
  await expect(page.getByLabel("Tiêu đề", { exact: true })).toHaveValue("Yêu cầu cần xác nhận");
});

test("failed attachment upload retains file for retry and successful retry survives reload", async ({ page }) => {
  const session = await page.request.post("/api/auth/login", { data: {
    organizationSlug: "caseflow-rental-local", email: "nguyen.anh@cudan.canho.local", password: "Canho123!",
  } });
  expect(session.ok()).toBeTruthy();
  const created = await page.request.post("/api/cases", {
    headers: { Authorization: `Bearer ${(await session.json()).token}` },
    data: { title: "Kiểm tra thử lại tệp đính kèm", description: "Tay nắm cửa phòng ngủ cần được kiểm tra.",
      propertyCode: "TOWER-A", unitCode: "A301" },
  });
  expect(created.ok()).toBeTruthy();
  const caseId = (await created.json()).case._id;
  await page.context().clearCookies();
  await login(page, "nguyen.anh@cudan.canho.local");
  await page.goto(`/cases/${caseId}`);
  const endpoint = "**/api/cases/*/attachments";
  await page.route(endpoint, route => route.request().method() === "POST" ? route.fulfill({ status: 503, json: { message: "Temporary storage failure" } }) : route.continue());
  await page.locator('input[type="file"]').setInputFiles({ name: "retry.pdf", mimeType: "application/pdf", buffer: Buffer.from("%PDF-1.4\nRetry test\n%%EOF") });
  await page.getByRole("button", { name: "Tải tệp lên", exact: true }).click();
  await expect(page.locator(".file-upload-item").filter({ hasText: "retry.pdf" })).toBeVisible();
  await expect(page.getByText(/^Không thể tải lên: retry\.pdf\./)).toBeVisible();
  await page.unroute(endpoint);
  await page.getByRole("button", { name: "Tải tệp lên", exact: true }).click();
  await expect(page.locator(".attachment-list").getByText("retry.pdf", { exact: true })).toBeVisible();
  await page.reload();
  await expect(page.locator(".attachment-list").getByText("retry.pdf", { exact: true })).toBeVisible();
});

test("a large photo is resized before upload and an oversized document is refused with the limit", async ({ page }) => {
  await login(page, "nguyen.anh@cudan.canho.local");
  await page.goto("/cases/new");
  const input = page.locator('input[type="file"]');
  // Random pixels do not compress, so this PNG is larger than the hosted request limit.
  const bytes = await input.evaluate(async element => {
    const canvas = document.createElement("canvas"); canvas.width = 3000; canvas.height = 1000;
    const context = canvas.getContext("2d")!, image = context.createImageData(3000, 1000);
    for (let index = 0; index < image.data.length; index += 65536) crypto.getRandomValues(new Uint8Array(image.data.buffer, index, Math.min(65536, image.data.length - index)));
    for (let index = 3; index < image.data.length; index += 4) image.data[index] = 255;
    context.putImageData(image, 0, 0);
    const blob = await new Promise<Blob>(resolve => canvas.toBlob(value => resolve(value!), "image/png"));
    const transfer = new DataTransfer(); transfer.items.add(new File([blob], "anh-dien-thoai.png", { type: "image/png" }));
    (element as HTMLInputElement).files = transfer.files;
    element.dispatchEvent(new Event("change", { bubbles: true }));
    return blob.size;
  });
  expect(bytes).toBeGreaterThan(5 * 1024 * 1024);
  const remove = page.getByRole("button", { name: /anh-dien-thoai\.jpg/ });
  await expect(remove).toBeVisible();
  const label = await remove.locator("xpath=..").innerText();
  expect(Number(/([\d.]+) MB/.exec(label)?.[1] ?? 0)).toBeLessThan(4);
  await input.setInputFiles({ name: "bao-cao.pdf", mimeType: "application/pdf", buffer: Buffer.alloc(5 * 1024 * 1024, "a") });
  await expect(page.getByText("Một số tệp rỗng, vượt quá 4 MB hoặc không đúng định dạng.")).toBeVisible();
  await expect(remove).toBeVisible();
});

import { expect, test } from "@playwright/test";
import { readFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import mongoose from "mongoose";

test("resident sees the public handover while MongoDB retains both staff messages", async ({ page, request }) => {
  const email = "nguyen.anh@cudan.canho.local";
  async function headers(account: string) {
    const response = await request.post("/api/auth/login", { data: {
      organizationSlug: "caseflow-rental-local", email: account, password: "Canho123!",
    } });
    expect(response.ok()).toBeTruthy();
    return { Authorization: `Bearer ${(await response.json()).token}` };
  }
  const resident = await headers(email);
  const manager = await headers("pham.ha@canho.local");
  const response = await request.post("/api/cases", { headers: resident, data: {
    title: "Bàn giao kiểm tra tay nắm cửa", description: "Tay nắm cửa phòng ngủ bị lỏng khi mở.",
    propertyCode: "TOWER-A", unitCode: "A301",
  } });
  expect(response.ok(), await response.text()).toBeTruthy();
  const id = (await response.json()).case._id;
  const endpoint = `/api/cases/${id}`;
  const messages = [
    { body: "Ca chiều mang theo tay nắm dự phòng.", internal: true },
    { body: "Kỹ thuật sẽ ghé căn hộ sau 14 giờ.", internal: false },
  ];
  for (const data of messages) {
    expect((await request.post(endpoint + "/comments", { headers: manager, data })).ok()).toBeTruthy();
  }
  const dbUri = await readFile(join(tmpdir(), `caseflow-e2e-${process.env.CASEFLOW_E2E_CONTROL_TOKEN}.uri`), "utf8");
  expect(dbUri).toMatch(/^mongodb:\/\/127\.0\.0\.1:\d+\/caseflow_e2e_isolated(\?replicaSet=testset)?$/);
  const db = await mongoose.createConnection(dbUri).asPromise();
  try {
    const stored = await db.collection("caserecords").findOne({ _id: new mongoose.Types.ObjectId(id) });
    expect(stored?.comments).toEqual(messages.map(message => expect.objectContaining(message)));
  } finally {
    await db.close();
  }
  const visible = await request.get(endpoint, { headers: resident });
  expect(visible.ok()).toBeTruthy();
  expect((await visible.json()).case.comments).toEqual([expect.objectContaining(messages[1])]);
  await page.goto("/login");
  await page.getByLabel("Email tài khoản").fill(email);
  await page.getByLabel("Mật khẩu", { exact: true }).fill("Canho123!");
  await page.getByRole("button", { name: "Đăng nhập", exact: true }).click();
  await expect(page).toHaveURL(/\/overview$/);
  await page.goto("/cases/" + id);
  await expect(page.getByText(messages[1].body, { exact: true })).toBeVisible();
  await expect(page.getByText(messages[0].body, { exact: true })).toHaveCount(0);
});

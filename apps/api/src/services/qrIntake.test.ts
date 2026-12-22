import { expect, it, vi } from "vitest";
vi.mock("../config.js", () => ({ config: {} }));
import { normalizePhone, VIETNAM_PHONE } from "./qrIntake.js";

it.each(["0901 234 567", "+84 912.345.678", "0355555555", "024 3825 1234"])("accepts %s", value => {
  expect(VIETNAM_PHONE.test(normalizePhone(value))).toBe(true);
});
it.each(["0000000000", "0123456789", "1234567890", "090123456", "09012345678"])("rejects %s", value => {
  expect(VIETNAM_PHONE.test(normalizePhone(value))).toBe(false);
});

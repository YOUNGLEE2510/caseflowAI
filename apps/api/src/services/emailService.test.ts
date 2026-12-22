import { expect, it, vi } from "vitest";
vi.mock("../config.js", () => ({ config: {} }));
import { describeCaseEvent, emailCaseUpdate } from "./emailService.js";

const base = { code: "CF-1", title: "Mất nước <b>A301</b>", status: "in_progress", url: "https://app.example.test/cases/1" };

it("names the case, its status and what changed, with user text escaped", () => {
  const mail = emailCaseUpdate({ ...base, summary: "Nhân viên đã phản hồi:", description: "Vòi nước <i>không chảy</i>", reply: "Kỹ thuật viên đến lúc 14h <script>" });
  expect(mail.html).toContain("Vòi nước &lt;i&gt;không chảy&lt;/i&gt;");
  expect(mail.text).toContain("Nội dung yêu cầu: Vòi nước");
  expect(mail.subject).toBe("[CaseFlow] Hồ sơ CF-1: có phản hồi mới");
  expect(mail.html).toContain("Đang xử lý");
  expect(mail.html).toContain("Mất nước &lt;b&gt;A301&lt;/b&gt;");
  expect(mail.html).not.toContain("<script>");
  expect(mail.text).toContain("14h");
});

it("keeps the title out of the subject, which is written to server logs, and shortens long replies", () => {
  const mail = emailCaseUpdate({ ...base, status: "resolved", summary: describeCaseEvent("status_changed", undefined, "resolved") });
  expect(mail.subject).toBe("[CaseFlow] Hồ sơ CF-1: đã giải quyết");
  expect(mail.subject).not.toContain("Mất nước");
  const long = emailCaseUpdate({ ...base, summary: "Phản hồi:", reply: "a".repeat(2000) });
  expect(long.text).toContain(`${"a".repeat(300)}…`);
  expect(long.text).not.toContain("a".repeat(301));
});

it("uses the timeline wording only for kinds that read clearly", () => {
  expect(describeCaseEvent("assigned", "Đã giao cho Nam", "triaged")).toBe("Đã giao cho Nam.");
  expect(describeCaseEvent("status_changed", "Chuyển trạng thái từ triaged sang waiting", "waiting")).toBe("Nhân viên đang chờ bạn bổ sung thông tin.");
});

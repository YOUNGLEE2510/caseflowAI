import { expect, it } from "vitest";
import { defaultCaseTitle } from "./caseTitle";

it("uses the first sentence the resident wrote, as the server does", () => {
  const long = "Nước chảy rất yếu ở tất cả các vòi trong căn hộ từ sáng đến giờ ".repeat(4).trim();
  expect(defaultCaseTitle("Vòi nước trong bếp rò liên tục. Nước đã tràn ra sàn.", "")).toBe("Vòi nước trong bếp rò liên tục");
  expect(defaultCaseTitle("Bồn rửa bị nghẹt\nnước không thoát", "")).toBe("Bồn rửa bị nghẹt");
  expect(defaultCaseTitle("Nước rò... rất mạnh ngoài hành lang", "")).toBe("Nước rò");
  expect(defaultCaseTitle("Tính 3.500.000 đồng tiền nước là sai", "")).toBe("Tính 3.500.000 đồng tiền nước là sai");
  expect(defaultCaseTitle(long, "")).toBe(long.slice(0, 120).trim());
  expect(defaultCaseTitle(" ... ", "Yêu cầu hỗ trợ mới")).toBe("Yêu cầu hỗ trợ mới");
});

import { afterEach, describe, expect, it, vi } from "vitest";
import { formatRelative } from "./formatters";

afterEach(() => { vi.useRealTimers(); });

describe("formatRelative", () => {
  it("names the day by the calendar once the gap reaches a full day", () => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date(2026, 11, 24, 1, 54));
    const at = (day: number, hour: number) => formatRelative(new Date(2026, 11, day, hour));
    expect(at(24, 17)).toBe("sau 15 giờ nữa");
    expect(at(25, 17)).toBe("Ngày mai");
    expect(at(26, 20)).toBe("Ngày kia");
    expect(at(27, 1)).toBe("sau 3 ngày nữa");
    vi.setSystemTime(new Date(2026, 11, 24, 22, 0));
    expect(at(24, 5)).toBe("17 giờ trước");
    expect(at(23, 5)).toBe("Hôm qua");
    expect(at(22, 5)).toBe("Hôm kia");
  });
});

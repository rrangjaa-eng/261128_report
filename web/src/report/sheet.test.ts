import { describe, expect, it } from "vitest";
import { day } from "./sheet";

describe("표 칸의 날짜(day)", () => {
  it("보는 해와 같으면 월/일, 다르면 해까지, 없으면 —", () => {
    expect(day("2026-12-05", "2026-12-29")).toBe("12/05");
    expect(day("2027-01-11", "2026-12-29")).toBe("2027/01/11");
    expect(day("20270111", "2026-12-29")).toBe("2027/01/11");
    expect(day(undefined, "2026-12-29")).toBe("—");
    expect(day(null, "2026-12-29")).toBe("—");
  });
});

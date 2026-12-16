import { describe, it, expect } from "vitest";
import { addDays, endOfMonth, daysBetween, monthOf, addMonths, lineId, seoulYmd, seoulIso } from "./util";
import { line } from "./testdata";

describe("날짜 도우미", () => {
  it("날 더하기·달 끝·날 수", () => {
    expect(addDays("20261130", 1)).toBe("20261201");
    expect(addDays("20260301", -1)).toBe("20260228");
    expect(endOfMonth("202802")).toBe("20280229");
    expect(daysBetween("20261101", "20261130")).toBe(29);
    expect(monthOf("20261130")).toBe("202611");
    expect(addMonths("202611", 3)).toBe("202702");
    expect(addMonths("202601", -1)).toBe("202512");
  });
  it("줄 id: seq 가 있으면 seq, 없으면 날짜·전표·계정·금액", () => {
    expect(lineId({ ...line("20260101", "7", "10100", 5, 0), seq: "99" })).toBe("jl:99");
    expect(lineId(line("20260101", "7", "10100", 5, 0))).toBe("jl:20260101-7-10100-5-0");
  });
});

describe("서울 날짜(한 곳)", () => {
  it("UTC 15시는 서울 다음 날", () => {
    expect(seoulYmd("2026-12-15T15:00:00Z")).toBe("20261216");
    expect(seoulIso(Date.parse("2026-12-15T14:59:59Z"))).toBe("2026-12-15");
    expect(seoulIso(new Date("2026-12-31T15:00:00Z"))).toBe("2027-01-01");
  });
});

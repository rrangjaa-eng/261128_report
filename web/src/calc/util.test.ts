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
    expect(addMonths("2026-12", 1)).toBe("2027-01");
    expect(addMonths("2027-01-15", -1)).toBe("2026-12");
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

describe("날짜 한 곳(연도 넘어갈 때 점검 다)", () => {
  it("두 꼴(YYYYMMDD·YYYY-MM-DD)을 서로 바꾼다", async () => {
    const u = await import("./util");
    expect(u.toIso("20270104")).toBe("2027-01-04");
    expect(u.toIso("2027-01-04")).toBe("2027-01-04");
    expect(u.toIso("2027-01-04T10:00:00Z")).toBe("2027-01-04");
    expect(u.toYmd("2027-01-04")).toBe("20270104");
    expect(u.toYmd("20270104")).toBe("20270104");
  });
  it("ISO 날 더하기·달 끝·요일·월요일은 해를 넘어도 맞다", async () => {
    const u = await import("./util");
    expect(u.isoAddDays("2026-12-31", 1)).toBe("2027-01-01");
    expect(u.isoAddDays("20270101", -1)).toBe("2026-12-31");
    expect(u.isoMonthEnd("2028-02")).toBe("2028-02-29");
    expect(u.isoMonthEnd("202612")).toBe("2026-12-31");
    expect(u.weekdayOf("20270101")).toBe(5);
    expect(u.weekdayOf("2027-01-03")).toBe(0);
    expect(u.mondayOf("20270101")).toBe("20261228");
    expect(u.mondayOf("20270103")).toBe("20261228");
  });
  it("서울 해·시각: UTC 12/31 15:00 이 넘으면 서울은 새해", async () => {
    const u = await import("./util");
    expect(u.seoulYear("2026-12-31T14:59:00Z")).toBe(2026);
    expect(u.seoulYear("2026-12-31T15:00:00Z")).toBe(2027);
    expect(u.seoulStamp(new Date("2026-12-31T15:05:00Z"))).toBe("20270101-0005");
  });
  it("짧은 날짜는 기준 해와 다를 때만 해를 붙인다", async () => {
    const u = await import("./util");
    expect(u.shortDate("20270104", 2027)).toBe("01/04");
    expect(u.shortDate("20261228", 2027)).toBe("2026/12/28");
    expect(u.shortDate("2026-12-28", 2026)).toBe("12/28");
  });
});

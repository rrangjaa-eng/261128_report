import { describe, it, expect } from "vitest";
import { addDays, endOfMonth, daysBetween, monthOf, addMonths, lineId, normName } from "./util";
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
  it("이름 비교: 공백·(주)·㈜ 무시", () => {
    expect(normName(" (주) 가나 다 ")).toBe("가나다");
    expect(normName("㈜가나다")).toBe("가나다");
  });
});

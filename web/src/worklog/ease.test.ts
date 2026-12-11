// 제안서 2차 6-2 업무일지 작은 것(2026-12-11).
import { describe, it, expect } from "vitest";
import { dueOf } from "./uiParts";
import { wrapUp, askKindChange } from "./measures";
import { emptyWorklog, type Worklog } from "./model";

describe("기한 칩이 공휴일을 피함(4번)", () => {
  it("내일이 공휴일·주말이면 다음 영업일", () => {
    expect(dueOf("1", "2026-12-24")).toBe("2026-12-28");   // 12/25 성탄절 → 12/26·27 주말 → 12/28
    expect(dueOf("1", "2026-12-04")).toBe("2026-12-07");   // 금 → 월
  });
  it("이번 주·다음 주 금요일이 공휴일이면 그 전 영업일", () => {
    expect(dueOf("week", "2026-12-21")).toBe("2026-12-24");   // 12/25(금) 성탄절
    expect(dueOf("next", "2026-12-14")).toBe("2026-12-24");
  });
  it("오늘이 공휴일인 금요일이면 「이번 주」는 다음 영업일", () => {
    expect(dueOf("week", "2026-12-25")).toBe("2026-12-28");
  });
  it("평소는 그대로", () => {
    expect(dueOf("week", "2026-12-01")).toBe("2026-12-04");
    expect(dueOf("next", "2026-12-01")).toBe("2026-12-11");
  });
});

describe("기록 없는 날에서 공휴일은 뺌(4번)", () => {
  it("성탄절은 빠진 날로 세지 않는다", () => {
    const w = wrapUp(emptyWorklog(), "2026-12-21", "2026-12-25");
    expect(w.empty).toEqual(["2026-12-21", "2026-12-22", "2026-12-23", "2026-12-24"]);
  });
});

describe("반복 업무를 끝낼 때는 「구분을 바꿀까요?」를 묻지 않음(1번)", () => {
  const wl: Worklog = { ...emptyWorklog(), todos: [
    { id: "r", title: "부가세", kind: "정기", fromRoutine: "rt1|2026-12-25", createdAt: "", updatedAt: "" },
    { id: "n", title: "그냥", kind: "정기", createdAt: "", updatedAt: "" },
  ] };
  const e = { kind: "정기" as const, detail: { result: "냄" } };
  it("반복 업무 할 일이면 묻지 않는다", () => { expect(askKindChange(wl, e, "r")).toBe(false); });
  it("그 밖의 정기 일지에 결과를 적으면 묻는다", () => { expect(askKindChange(wl, e, "n")).toBe(true); expect(askKindChange(wl, e, "")).toBe(true); });
  it("결과·성과 유형이 없으면 묻지 않는다", () => { expect(askKindChange(wl, { kind: "정기", detail: {} }, "")).toBe(false); });
});

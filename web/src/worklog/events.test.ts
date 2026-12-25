import { describe, expect, it } from "vitest";
import { emptyWorklog } from "./model";
import { addEvents, candidates, checkSpan, deadlineRows, madeTransfer, entryFromEvent, recordChecks, reportPrintEvent, transferEvent } from "./events";

const T = "2099-01-05T01:00:00Z"; // 테스트용 가상 날짜
describe("사이트 기록 잇기(테스트 자료)", () => {
  const tr = transferEvent({ madeAt: T, payDate: "20990106", file: "x", items: [{ sig: "a", amount: 100 }, { sig: "b", amount: 50 }] });
  it("이체 파일: 금액은 원자료 합, 기한=지급일", () => {
    expect(tr.amount).toBe(150); expect(tr.due).toBe("2099-01-06"); expect(tr.qty).toEqual({ item: "지급", amount: 2, unit: "건" });
  });
  it("같은 기록은 한 번만, 바뀐 게 없으면 같은 객체", () => {
    const a = addEvents(emptyWorklog(), [tr], T);
    expect(addEvents(a, [tr], T)).toBe(a);
  });
  it("후보: 일지로 만들면 빠지고, 누르기 전엔 일지 0건", () => {
    let wl = addEvents(emptyWorklog(), [tr], T);
    expect(wl.entries.length).toBe(0);
    expect(candidates(wl, "2099-01-05").map((e) => e.id)).toEqual([tr.id]);
    wl = { ...wl, entries: [entryFromEvent(tr, "e1", T)] };
    expect(wl.entries[0]!.kind).toBe("정기");
    expect(candidates(wl, "2099-01-05")).toEqual([]);
    expect(candidates({ ...addEvents(emptyWorklog(), [tr], T), dismissed: [tr.id] }, "2099-01-05").map((e) => e.id)).toEqual([tr.id]);   // 안 씀도 목록엔 남음(사용자 2026-12-08)
  });
  it("기한표: 지급일 넘긴 날 작성은 늦음, 같은 기한은 처음 한 것", () => {
    const late = reportPrintEvent({ at: "2099-01-07T01:00:00Z", screen: "week", payDate: "2099-01-06" });
    const again = reportPrintEvent({ at: "2099-01-08T01:00:00Z", screen: "week", payDate: "2099-01-06" });
    const wl = addEvents(emptyWorklog(), [tr, late, again], T);
    const rows = deadlineRows(wl, "2099-01-01", "2099-01-31");
    expect(rows.map((r) => [r.type, r.onTime])).toEqual([["이체 파일", true], ["대표 보고 인쇄", false]]);
  });
  it("점검 이력: 바뀐 날만 남기고 발견일·해소일 후보", () => {
    let wl = recordChecks(emptyWorklog(), "2099-01-01", [{ id: "k", title: "잔액 대조", status: "ok" }]);
    wl = recordChecks(wl, "2099-01-02", [{ id: "k", title: "잔액 대조", status: "fail" }]);
    const same = recordChecks(wl, "2099-01-03", [{ id: "k", title: "잔액 대조", status: "fail" }]);
    expect(same).toBe(wl);
    wl = recordChecks(wl, "2099-01-05", [{ id: "k", title: "잔액 대조", status: "ok" }]);
    expect(checkSpan(wl, "k")).toEqual({ title: "잔액 대조", found: "2099-01-02", resolved: "2099-01-05" });
  });
});

import { draftItems, lint, newReport } from "./draft";
import { keptRows } from "./measures";
describe("대표가 알아보는 업무 줄(테스트 자료)", () => {
  it("문제→조치→결과→금액(근거) 순서, 정기 기한 줄", () => {
    const t = "2099-01-05T01:00:00Z";
    let wl = addEvents(emptyWorklog(), [transferEvent({ madeAt: t, payDate: "20990106", file: "x", items: [{ sig: "a", amount: 1 }] })], t);
    wl = { ...wl, entries: [{ id: "e1", kind: "이슈", date: "2099-01-05", area: "자금·지급", text: "중복 지급 요청 발견", qty: [], caseId: null, createdAt: t, updatedAt: t,
      detail: { problem: "같은 계산서로 요청 2건", action: "한 건 반려 요청", result: "1건 지급 전 취소", resultDate: "2099-01-05", impact: { type: "돈을 지킴", amount: 3300000, basis: "요청 R-1" } } }] };
    const items = draftItems(wl, "week", "2099-01-05", "2099-01-11");
    expect(items.find((x) => x.key === "w:e:e1")!.text).toBe("1. 5. [자금·지급] 중복 지급 요청 발견 — 문제: 같은 계산서로 요청 2건 — 계기: 자체 수행 — 조치: 한 건 반려 요청 — 결과: 1건 지급 전 취소 (1. 5. 확인) — 금액: 오지급 방지 3,300,000원(요청 R-1)");
    expect(keptRows(wl, "2099-01-05", "2099-01-11", "2099-01-07")).toMatchObject([{ task: "대량이체 파일 작성", due: "2099-01-06", done: "2099-01-05", kept: true }]);
    expect(lint(newReport(wl, "week", "2099-01-05", "r1", t), wl)).toEqual([]);
  });
});

describe("연간 대표 보고 인쇄의 해는 서울 날짜로", () => {
  it.each([2027, 2030])("%i-01-01 서울 오전(UTC 전날)에 인쇄하면 새해", (y) => {
    const e = reportPrintEvent({ at: `${y - 1}-12-31T16:30:00Z`, screen: "year" });
    expect(e.keys).toEqual([`보고:year:${y}`]);
    expect(e.date).toBe(`${y}-01-01`);
  });
  // 연도 넘어갈 때 점검 #33: 1월에 인쇄한 작년 연간 보고는 보고의 해(인쇄본 보관과 같은 해) 열쇠로.
  it.each([2027, 2028, 2030])("%i년 1월에 인쇄한 작년 연간 보고는 작년 열쇠", (y) => {
    const e = reportPrintEvent({ at: `${y}-01-10T01:00:00Z`, screen: "year", year: String(y - 1) });
    expect(e.keys).toEqual([`보고:year:${y - 1}`]);
    expect(e.label).toContain(`${y - 1}년`);
    expect(e.date).toBe(`${y}-01-10`);
  });
});

describe("「이체 파일 만듦」 = 기한표와 같은 판정(사용자 카드 2026-12-17: 「안 씀」은 뺌)", () => {
  it("안 씀으로 뺀 이체 파일 기록은 만든 것으로 보지 않는다", () => {
    const T = "2099-01-05T01:00:00.000Z";
    const tr = transferEvent({ madeAt: T, payDate: "20990106", file: "x", items: [{ sig: "a", amount: 1 }] });
    const wl = addEvents(emptyWorklog(), [tr], T);
    expect(madeTransfer(wl, tr.due!)).toBe(true);
    expect(madeTransfer({ ...wl, dismissed: [tr.id] }, tr.due!)).toBe(false);
    expect(deadlineRows({ ...wl, dismissed: [tr.id] }, tr.due!, tr.due!)).toEqual([]);
  });
});

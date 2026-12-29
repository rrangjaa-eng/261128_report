// 자료 수집이 끝난 뒤 화면에 남기는 것(문제 분석 2026-12-29 8-1·8-10): 못 받은 자료, 끊긴 수집, 새로고침 뒤에도 견줄 직전 자료.
import { describe, expect, it } from "vitest";
import { afterRun, baselineOf, groupMiss, idleRun, readBaseline, sameParts, wasCut } from "./collectRun";
import type { RunStatus } from "./view";

const T1 = "2026-12-29T00:30:00.000Z", T2 = "2026-12-29T01:00:00.000Z";
const st = (x: Partial<RunStatus> = {}): RunStatus => ({ running: false, finishedAt: T2, steps: [], ...x });

describe("묶음마다 마지막에 받지 못한 단계", () => {
  const last = { journal: { at: T1, state: "끝", note: "" }, trial_balance: { at: T1, state: "못 함", note: "로그인이 풀렸습니다", label: "합계잔액시산표" } };
  it("못 받은 단계와 까닭을 적는다", () => expect(groupMiss(["journal", "trial_balance"], last, "2026-12-28T00:00:00Z")).toEqual([{ label: "합계잔액시산표", at: T1, state: "못 함", note: "로그인이 풀렸습니다" }]));
  it("그 뒤에 받은 자료가 있으면(다른 PC에서 받음) 빠진다", () => expect(groupMiss(["journal", "trial_balance"], last, T2)).toEqual([]));
  it("기록이 없는 예전 확장이면 아무것도 적지 않는다", () => expect(groupMiss(["journal"], undefined, "")).toEqual([]));
});

describe("멈춰 있을 때 위에 남길 단계", () => {
  const steps = [{ label: "분개장", state: "끝", note: "" }, { label: "신용카드", state: "못 함", note: "x" }];
  it("방금 끝난 수집은 못 한 단계만", () => expect(idleRun(st({ steps, last: {} }), true).steps.map((s) => s.label)).toEqual(["신용카드"]));
  it("전에 끝난 것은 표의 그 줄에 적히므로 위에는 남기지 않는다", () => expect(idleRun(st({ steps, last: {} }), false).steps).toEqual([]));
  it("결과를 남기지 않는 예전 확장이면 위에 남긴다", () => expect(idleRun(st({ steps }), false).steps).toHaveLength(1));
});

describe("모으던 중 확장이 다시 시작됨", () => {
  it("모으는 중이었는데 끝난 때도 단계도 없으면 끊긴 것", () => { expect(wasCut(true, st({ finishedAt: "" }))).toBe(true); expect(wasCut(true, st())).toBe(false); expect(wasCut(false, st({ finishedAt: "" }))).toBe(false); });
});

describe("모으기 직전 자료", () => {
  const b = baselineOf(T1, {}, new Set(["전표 차변·대변 합"]));
  it("저장했다가 그대로 읽는다. 모양이 다르면 없음", () => { expect(readBaseline(JSON.parse(JSON.stringify(b)))).toEqual(b); expect(readBaseline(null)).toBeNull(); expect(readBaseline({ startedAt: 1 })).toBeNull(); });
  it("그 뒤에 끝난 수집이 있을 때만 견준다", () => {
    expect(afterRun(b, st())).toBe(true);
    expect(afterRun(b, st({ running: true }))).toBe(false);
    expect(afterRun(b, st({ finishedAt: "2026-12-29T00:00:00.000Z" }))).toBe(false);
    expect(afterRun(b, st({ finishedAt: "" }))).toBe(false);
    expect(afterRun(null, st())).toBe(false);
  });
});

describe("직전 자료를 새로 둘 때(매시간 자동 수집: 사이트를 열지 않은 동안 받은 것도 견주게 늘 둔다)", () => {
  const cap = (at: string, k = "2026") => ({ label: "분개장", parts: { [k]: { at, rows: [] } } });
  it("조각마다 받은 때가 모두 같으면 같은 자료", () => expect(sameParts({ a: cap(T1) }, { a: cap(T1) })).toBe(true));
  it("늦게 받은 조각, 새 조각, 새 자료가 있으면 다른 자료", () => {
    expect(sameParts({ a: cap(T1) }, { a: cap(T2) })).toBe(false);
    expect(sameParts({ a: cap(T1) }, { a: cap(T1, "2025") })).toBe(false);
    expect(sameParts({ a: cap(T1) }, { a: cap(T1), b: cap(T1) })).toBe(false);
    expect(sameParts({ a: cap(T1), b: cap(T1) }, { a: cap(T1) })).toBe(false);
  });
});

import { describe, it, expect } from "vitest";
import { withHistory, weekSnap, monthSnap, forecastCheck, type History } from "./reportPage";
import { makeSample } from "../mock/sample";
import { renderCeoWeek, renderCeoMonth, renderCeoYear, renderTeam } from "./docs";

describe("대표 보고: 지난 보고 숫자와 비교", () => {
  it("지금보다 앞선 것 중 가장 늦은 주·달을 붙인다(같은 주는 쓰지 않음)", () => {
    const m = makeSample();
    const st = { added: new Set<string>() };
    const now = weekSnap(m, st);
    const h: History = {
      weeks: { "2000-01-07": { ...now, payDate: "2000-01-07", payTotal: 1 }, "2000-01-14": { ...now, payDate: "2000-01-14", payTotal: 2 }, [now.payDate]: { ...now, payTotal: 99 } },
      months: { "1999-12": { ...monthSnap(m), month: "1999-12", profit: 5 } },
    };
    const r = withHistory({ ...m, prevMonth: null }, h);
    expect(r.lastWeek?.payTotal).toBe(2);
    expect(r.prevMonth?.profit).toBe(5);   // 자료로 계산한 지난달이 없을 때만 인쇄 기록을 쓴다
    expect(withHistory(m, { weeks: {}, months: {} }).lastWeek).toBeNull();
  });
});

describe("대표 보고: 목표·최소 보유현금이 없을 때 0%·0원을 보이지 않음", () => {
  it("목표 0이면 '목표 없음', 최소 보유현금 0이면 '늘 남겨 둘 돈 0원' 없음", () => {
    const m = makeSample();
    m.minCash = 0; m.monthSales.target = 0;
    m.teams = m.teams.map((t) => ({ ...t, targetYtd: 0, targetMonth: 0 }));
    const st = { added: new Set<string>() };
    const all = [renderCeoWeek(m, st), renderCeoMonth(m, st), renderCeoYear(m, st), renderTeam(m, m.teams[0]!.id)].join("");
    expect(all).not.toMatch(/늘 남겨 둘 돈 0원/);
    expect(all).not.toMatch(/의 0%/);
    expect(all).toMatch(/목표 없음/);
  });
});

describe("대표 보고: 지난달은 자료 계산값이 기본", () => {
  it("계산한 지난달 숫자는 인쇄 기록으로 덮지 않고, 밀린 돈만 그 달 기록에서 채운다", () => {
    const m = makeSample();
    m.prevMonth = { month: "2026-10", in: 1, out: 2, sales: 3, profit: 4, end: 5, overdue: null };
    const h: History = { weeks: {}, months: { "2026-10": { month: "2026-10", in: 9, out: 9, sales: 9, profit: 9, end: 9, overdue: 77 } } };
    const r = withHistory(m, h);
    expect(r.prevMonth).toEqual({ month: "2026-10", in: 1, out: 2, sales: 3, profit: 4, end: 5, overdue: 77 });
    expect(withHistory(m, { weeks: {}, months: {} }).prevMonth?.overdue).toBeNull();
  });
});

describe("대표 보고: 예상과 실제", () => {
  it("오늘보다 앞선 가장 늦은 보고가 예상한 오늘 잔액과 실제 잔액을 견준다", () => {
    const m = makeSample();
    const st = { added: new Set<string>() };
    const snap = weekSnap(m, st);
    expect(snap.fc && Object.keys(snap.fc).length).toBeGreaterThan(0);
    const h: History = { weeks: {
      a: { ...snap, payDate: "a", asOf: "2000-01-01", fc: { [m.asOf]: 100 } },
      b: { ...snap, payDate: "b", asOf: "2000-01-08", fc: { [m.asOf]: 200 } },
      c: { ...snap, payDate: "c", asOf: m.asOf, fc: { [m.asOf]: 300 } },   // 오늘 것은 쓰지 않음
    }, months: {} };
    expect(forecastCheck(m, h)).toEqual({ made: "2000-01-08", on: m.asOf, predicted: 200, actual: m.fourWeeks.opening });
    expect(forecastCheck(m, { weeks: {}, months: {} })).toBeNull();
  });
});

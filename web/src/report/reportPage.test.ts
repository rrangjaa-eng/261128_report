import { describe, it, expect } from "vitest";
import { withHistory, weekSnap, monthSnap, type History } from "./reportPage";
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
    const r = withHistory(m, h);
    expect(r.lastWeek?.payTotal).toBe(2);
    expect(r.prevMonth?.profit).toBe(5);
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

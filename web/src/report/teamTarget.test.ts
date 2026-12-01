import { describe, it, expect } from "vitest";
import { makeSample } from "../mock/sample";
import { renderCeoMonth, renderCeoYear, renderTeam } from "./docs";

const st = { added: new Set<string>() };

describe("대표 보고: 팀 목표는 연 목표 대비만", () => {
  it("목표가 있으면 연 목표와 올해 누계 달성률만 보이고, 1/12 목표·판단은 없다", () => {
    const m = makeSample();
    m.teams = m.teams.map((t, i) => ({ ...t, targetYear: i === 0 ? 1000 : 0, actualYtd: i === 0 ? 100 : t.actualYtd }));
    const month = renderCeoMonth(m, st), year = renderCeoYear(m, st), team = renderTeam(m, m.teams[0]!.id);
    for (const h of [month, year, team]) expect(h).not.toMatch(/조금 부족|목표 넘음|÷ 12|목표\(누계\)/);
    expect(month).toContain("연 목표");
    expect(month).toContain("10%");
    expect(year).toMatch(/연 목표\(.*\)의 /);
    expect(team).toContain("연 목표");
  });

  it("목표가 없으면 목표 이야기를 하지 않는다", () => {
    const m = makeSample();
    m.teams = m.teams.map((t) => ({ ...t, targetYear: 0, targetRate: null }));
    for (const h of [renderCeoMonth(m, st), renderCeoYear(m, st), renderTeam(m, m.teams[0]!.id)]) {
      expect(h).not.toMatch(/목표 없음|목표를 넣지|목표 자료가 없|연 목표/);
    }
  });
});

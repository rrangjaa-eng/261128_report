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
    expect(year).toContain("목표의 "); expect(year).toContain("10%");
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

// 땜빵 조사 묶음 5: 고른 팀이 없으면 첫 팀 보고를 대신 보이던 것 — 팀을 고르지 않았을 때만 첫 팀.
describe("팀장 보고: 고른 팀이 없으면 다른 팀으로 바꿔 보이지 않는다", () => {
  it("없는 팀은 다시 고르라 하고, 팀을 안 골랐으면 첫 팀", async () => {
    const { renderMgmtTeam } = await import("./mgmtDocs");
    const m = makeSample();
    const first = m.teams[0]!;
    const gone = renderTeam(m, "없는팀");
    expect(gone).toContain("고른 팀(없는팀)이 이번 자료에 없습니다");
    expect(gone).toContain('<option value="" selected disabled>팀 고르기</option>');
    expect(gone).not.toContain(`${first.name} `);
    expect(renderMgmtTeam(m, "없는팀", { ceo: [], edits: [], missing: [] } as never).html).toContain("이번 자료에 없습니다");
    expect(renderTeam(m, "")).toBe(renderTeam(m, first.id));
  });
});

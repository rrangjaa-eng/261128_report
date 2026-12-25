// 올해 전망(제안서 2차 3장, 사용자 카드 2026-12-11 「B 맨 앞 그림」): 대표 월간·연간 본문 1번 + 요약 첫 줄 + 붙임 읽는 법, 팀 연말 예상 수익률.
import { describe, it, expect } from "vitest";
import { makeSample } from "../mock/sample";
import { renderCeoMonth, renderCeoYear, renderTeam } from "./docs";
import type { ReportModel } from "./model";

const st = { added: new Set<string>() };
const E = 1e8;
function withOutlook(m: ReportModel): ReportModel {
  const year = +m.asOf.slice(0, 4);
  const team = m.teams[0]!;
  m.teams = m.teams.map((t, i) => (i === 0 ? { ...t, targetRate: 30, profitYtd: 3.5 * E } : t));
  m.deptPL = [{ id: team.id, name: team.name, team: true, month: { revenue: 1 * E, cost: 0.6 * E, sga: 0.1 * E, salary: 0.05 * E, heads: 3 }, ytd: { revenue: 10 * E, cost: 6 * E, sga: 1 * E, sgaProject: 0.5 * E, salary: 0.5 * E, heads: 3 } }];
  m.outlook = {
    year, basis: m.asOf.replace(/-/g, ""), method: "예상", target: 76 * E,
    ytd: { revenue: 65 * E, operating: 6.4 * E }, end: { revenue: 71.2 * E, operating: 6.9 * E },
    toTarget: 4.8 * E, projects: [], prev: { month: `${year}10`, revenue: 70 * E, payable: null },
    teams: [{ id: team.id, revenue: 11 * E, gp: 3.1 * E, rate: 28.2 }],
  };
  m.breakeven = { amount: 5.3 * E, reason: null, used: [], sgaAvg: 1.6 * E, grossMargin: 0.3, rateYear: "2026", ytd: { revenue: 65 * E, cost: 45 * E, months: 11 }, avgRevenue: 5.9 * E, gap: 0.6 * E, how: "", brief: "한 달 고정비 = 9~11월 판관비 평균. 손익분기 매출 = 매출총이익(매출 − 원가)으로 한 달 고정비를 메우는 데 필요한 매출(고정비 ÷ 올해 매출총이익률 30.0%).", plain: "" };
  return m;
}

describe("대표 월간·연간: 올해 전망", () => {
  it("본문 1번이 올해 전망(막대·확정과 연말 전망·목표·손익분기·지난달), 요약 첫 줄, 붙임 읽는 법 — 새 일감·세 안 없음", () => {
    const m = withOutlook(makeSample());
    for (const h of [renderCeoMonth(m, st), renderCeoYear(m, st)]) {
      expect(h).toMatch(/<h2>1\. 올해 전망<\/h2>/);
      expect(h).toContain("확정");
      expect(h).toContain("확보");
      expect(h).not.toContain("새 일감(보통)");
      expect(h).not.toMatch(/낮게|높게/);
      expect(h).toContain("등록되지 않은 새 일감은 넣지 않음");
      expect(h).toContain("연말 전망");
      expect(h).toContain("71억 2,000만");
      expect(h).toContain("목표까지 더 따야 할 매출");
      expect(h).toContain("올해 전망 읽는 법");
      const gist = h.slice(0, h.indexOf("1. 올해 전망"));
      expect(gist).toContain("올해 연말 전망");
      expect(gist).toContain("6억 9,000만");
    }
    const month = renderCeoMonth(m, st);
    expect(month).toMatch(/<h2>2\. 자금<\/h2>/);
    expect(month).toContain("손익분기");
    expect(month).toContain("지난달 전망과 견줌");
    // 손익분기 줄 아래 한 줄 설명(사용자 2026-12-17 요청, 보고서 설명 금지의 예외): 월간에만
    expect(month).toContain("※ 한 달 고정비 = 9~11월 판관비 평균. 손익분기 매출 = 매출총이익(매출 − 원가)으로 한 달 고정비를 메우는 데 필요한 매출");
    expect(renderCeoYear(m, st)).not.toContain("한 달 고정비 = ");
  });

  it("전망이 없으면(지난 보고 등) 지금과 같다", () => {
    const m = makeSample();
    m.outlook = null;
    const month = renderCeoMonth(m, st);
    expect(month).not.toContain("올해 전망");
    expect(month).toMatch(/<h2>1\. 자금<\/h2>/);
  });

  it("팀 목표 수익률이 있으면 연말 예상 수익률과 연말 차이", () => {
    const m = withOutlook(makeSample());
    const h = renderCeoMonth(m, st);
    expect(h).toContain("연말 예상 수익률");
    expect(h).toContain("28.2%");
    expect(h).toMatch(/−1\.8% 미달/);
  });
});

describe("팀장 보고: 수익률 달성", () => {
  it("팀 목표 수익률이 있으면 목표·지금·연말 예상 수익률과 달성 여부", () => {
    const m = withOutlook(makeSample());
    const h = renderTeam(m, m.teams[0]!.id);
    expect(h).toContain("목표 수익률");
    expect(h).toContain("연말 예상 수익률");
  });
});

describe("손익·프로젝트 팀별 실적: 수익률 달성", () => {
  it("목표 수익률이 있으면 목표·지금·연말 예상·달성 칸", async () => {
    const { renderOwn } = await import("./views");
    const m = withOutlook(makeSample());
    const h = renderOwn(m, st, "pl");
    expect(h).toContain("목표 수익률");
    expect(h).toContain("연말 예상 수익률");
    expect(h).not.toContain("(보통)");
    expect(h).toMatch(/−1\.8% 미달/);
  });
});

describe("목표를 이미 넘었을 때", () => {
  it("「목표까지 더 따야 할 매출 0」 대신 목표 넘음 줄, 막대 범례에 0원 칸 없음", () => {
    const m = withOutlook(makeSample());
    m.outlook = { ...m.outlook!, target: 70 * E, toTarget: 0 };
    const h = renderCeoMonth(m, st);
    expect(h).not.toContain("목표까지 더 따야 할 매출");
    expect(h).toContain("목표 넘음");
    expect(h).not.toContain("목표까지 나머지");
  });
});

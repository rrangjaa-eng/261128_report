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
  m.breakeven = { amount: 5.3 * E, reason: null, used: [], sgaAvg: 1.6 * E, grossMargin: 0.3, rateYear: "2026", ytd: { revenue: 65 * E, cost: 45 * E, months: 11 }, avgRevenue: 5.9 * E, gap: 0.6 * E, how: [], brief: "손익분기 매출 5억 3,000만원 = 월 고정비 1억 6,000만원(9~11월 판관비 평균) ÷ 매출총이익률 30.0%.", plain: "" };
  return m;
}

describe("대표 월간·연간: 올해 전망", () => {
  it("연말 전망 항목(확정 + 확보 = 연말 전망, 끝 줄은 목표 대비 막대), 총괄 끝 줄, 붙임 산출 기준 — 새 일감·세 안 없음", () => {
    const m = withOutlook(makeSample());
    for (const h of [renderCeoMonth(m, st), renderCeoYear(m, st)]) {
      expect(h).toMatch(/<h2>3\. 연말 전망<\/h2>/);
      expect(h).toContain("확정");
      expect(h).toContain("확보");
      expect(h).not.toContain("새 일감(보통)");
      expect(h).not.toMatch(/낮게|높게/);
      expect(h).toContain("미등록 수주는 제외");
      expect(h).toContain("연말 전망");
      expect(h).toContain("71억 2,000만");
      expect(h).toContain("목표 대비 −4억 8,000만, 전월 전망 70억");
      expect(h).toContain("연말 전망 산출 기준</h2>");
      expect(h).toMatch(/팀별 매출 목표 달성률<\/p>[\s\S]*연말 전망 산출 기준<\/p>/);
      const gist = h.slice(0, h.indexOf("<h2>2. "));
      expect(gist).toContain("연말 매출");
      expect(gist).toContain("연간 목표 76억, 4억 8,000만 미달");
      expect(h).toContain("6억 9,000만");
    }
    const month = renderCeoMonth(m, st);
    // 손익분기는 뜻과 계산을 한 줄로(사용자 2026-12-17 요청, 보고서 설명 금지의 예외): 월간에만
    expect(month).toMatch(/※ \d+월 매출 손익분기 (초과|<b>미달<\/b>)\. 손익분기 매출 5억 3,000만원 = /);
    expect(renderCeoYear(m, st)).not.toContain("손익분기");
  });

  it("붙임 산출 기준: 보고 기준일보다 뒤 날짜로 미리 넣은 전표를 셌으면 그렇다고 적는다(문제 분석 5-14)", () => {
    const m = withOutlook(makeSample());
    m.outlook!.basis = m.asOf.replace(/-/g, "");
    expect(renderCeoYear(m, st)).not.toContain("미리 넣은 전표 포함");
    m.outlook!.basis = `${m.asOf.slice(0, 4)}1231`; if (m.asOf.endsWith("12-31")) m.asOf = `${m.asOf.slice(0, 4)}-12-20`;
    expect(renderCeoYear(m, st)).toMatch(/12\. 31\. 전표 기준, 미리 넣은 전표 포함/);
  });

  it("전망이 없으면(지난 보고 등) 지금과 같다", () => {
    const m = makeSample();
    m.outlook = null;
    const month = renderCeoMonth(m, st);
    expect(month).not.toContain("연말 전망");
    expect(month).toMatch(/<h2>3\. 외상매출금 현황<\/h2>/);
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
  it("미달 0 대신 「달성」, 막대에 목표까지 나머지 칸 없음", () => {
    const m = withOutlook(makeSample());
    m.outlook = { ...m.outlook!, target: 70 * E, toTarget: 0 };
    const h = renderCeoMonth(m, st);
    expect(h).toContain("연간 목표 70억, 달성");
    expect(h).toContain("목표 대비 +1억 2,000만");
    expect(h).not.toMatch(/미달 [\d억]/);
  });
});

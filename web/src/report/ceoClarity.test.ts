// 대표 보고를 읽기 쉽게(사용자 2026-12-04 「전부 고쳐」): 숫자 하나로·줄 이름과 금액 맞추기·출금 표 한 줄·낯선 표시.
import { describe, it, expect } from "vitest";
import { makeSample } from "../mock/sample";
import { renderCeoMonth, renderCeoWeek, projection } from "./views";
import { eok } from "../calc/money";

const st = () => ({ added: new Set<string>() });
const text = (h: string) => h.replace(/<[^>]+>/g, " ").replace(/\s+/g, " ");

describe("대표 보고: 이해하기 쉽게(2026-12-04)", () => {
  it("주간 「4주 안에 자금이 부족한가?」는 그래프·표와 같은 확정 값(어림 예상을 넣지 않음)", () => {
    const m = makeSample();
    const pj = projection(m, st());
    const t = text(renderCeoWeek(m, st()));
    const row = t.match(/4주 안에 자금이 부족한가\? (.*?) 연체 외상매출금/)![1]!;
    expect(row).toContain(`가장 적은 날(`);
    expect(row).toContain(`${eok(pj.low.balance)}원 남음`);
    expect(row.trim().endsWith(eok(pj.low.balance))).toBe(true);
  });
  it("통장 잔액을 모르면 부족 여부도 알 수 없다고 적는다(0원으로 치지 않음)", () => {
    const m = makeSample(); m.minCash = 1e12; m.fourWeeks = { ...m.fourWeeks, opening: 0, noBalance: true };
    const row = text(renderCeoWeek(m, st())).match(/4주 안에 자금이 부족한가\? (.*?) 연체 외상매출금/)![1]!;
    expect(row.trim()).toBe("통장 잔액을 몰라 알 수 없음 —");
  });
  it("월간: 금액 칸이 월말 잔액인 줄은 「N월 말 잔액」, 팀 줄은 「팀별 매출 목표 달성률」과 매출 누계", () => {
    const m = makeSample();
    m.teams[0]!.targetYear = 1_000_000_000;
    const t = text(renderCeoMonth(m, st()));
    expect(t).not.toContain("자금이 늘었나");
    expect(t).toMatch(/\d+월 말 잔액\*? (늘었음|줄었음) 월초보다 /);
    expect(t).toContain("팀별 매출 목표 달성률");
    expect(t).not.toContain("연 목표 대비");
    const goal = m.teams.filter((x) => x.targetYear);
    expect(t).toMatch(new RegExp(`팀별 매출 목표 달성률\\([^)]*\\) .*? ${eok(goal.reduce((a, x) => a + x.actualYtd, 0))}`));
  });
  it("주간 출금 표: 금액 큰 순, 내용은 요청 항목 한 줄, 요청서 없는 줄은 「자금계획(요청서 없음)」", () => {
    const m = makeSample();
    const h = renderCeoWeek(m, st());
    const amounts = [...h.matchAll(/href="#own\/pay-[^"]+">([^<]+)<\/a><\/td><\/tr>/g)].map((x) => x[1]!);
    const val = (s: string) => (+(s.match(/(\d+)억/)?.[1] ?? 0)) * 1e4 + +(s.match(/([\d,]+)만/)?.[1]?.replace(/,/g, "") ?? 0);
    expect(amounts.length).toBeGreaterThan(2);
    expect(amounts.map(val)).toEqual([...amounts.map(val)].sort((a, b) => b - a));
    expect(h).toContain(`<span class="pj-t">자금계획(요청서 없음)</span>`);
  });
  it("붙임 카드 이름은 「카드 대금(카드사 끝번호)」", () => {
    const m = makeSample();
    m.lastMonth.outItems = [...m.lastMonth.outItems, { id: "out9", label: "비씨_1234", amount: 1_000_000 }];
    const t = text(renderCeoMonth(m, st()));
    expect(t).toContain("카드 대금(비씨 1234)");
    expect(t).not.toContain("비씨_1234");
  });
  it("월간 자금 수지: 정기예금 예치가 있으면 표에 칸이 생겨 가로 합이 맞고, 요약은 실제 잔액 차이(2026-12-07 제안서 17번)", () => {
    const m = makeSample(), lm = m.lastMonth, net = lm.inTotal - lm.outTotal;
    expect(text(renderCeoMonth(m, st()))).not.toContain("예금 예치");
    lm.deposit = net + 30_000_000;   // 입금−출금은 늘었지만 예치가 더 커서 잔액은 3,000만 줄어듦
    lm.start = lm.end - lm.inTotal + lm.outTotal + lm.deposit;   // 모델(fromCalc)이 월말에서 거꾸로 셈한 월초
    const t = text(renderCeoMonth(m, st()));
    expect(t).toMatch(/\d+월 말 잔액\*? 줄었음 월초보다 3,000만 적음/);
    expect(t).toMatch(/월초 잔액 입금 출금 예금 예치 월말 잔액/);
    expect(t).toContain(eok(lm.deposit));
    lm.deposit = -5_000_000;
    lm.start = lm.end - lm.inTotal + lm.outTotal + lm.deposit;
    const off = text(renderCeoMonth(m, st()));
    expect(off).toMatch(/월초 잔액 입금 출금 예금 해지 월말 잔액/);
    expect(off).toContain(`월초보다 ${eok(net + 5_000_000)} 많음`);   // 해지한 만큼 잔액이 더 늘어남
    expect(off).toContain("예금 해지 500만");
  });
});

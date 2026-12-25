// 대표 보고를 읽기 쉽게(사용자 2026-12-04 「전부 고쳐」): 숫자 하나로·줄 이름과 금액 맞추기·출금 표 한 줄·낯선 표시.
import { describe, it, expect } from "vitest";
import { makeSample } from "../mock/sample";
import { renderCeoMonth, renderCeoWeek, projection } from "./views";
import { eok, pct, signedEok } from "../calc/money";
import { md } from "./format";

const st = () => ({ added: new Set<string>() });
const text = (h: string) => h.replace(/<[^>]+>/g, " ").replace(/\s+/g, " ");

describe("대표 보고: 이해하기 쉽게(2026-12-04)", () => {
  it("주간 총괄의 「4주 최저 잔액」은 막대·표와 같은 확정 값(어림 예상을 넣지 않음)", () => {
    const m = makeSample();
    const pj = projection(m, st());
    const t = text(renderCeoWeek(m, st()));
    const row = t.match(/4주 최저 잔액 (.*?) 연체 외상매출금/)![1]!;
    expect(row.startsWith(`${eok(pj.low.balance)} `)).toBe(true);
    expect(row).toContain(`${md(pj.low.date)}, 최소 보유현금(${eok(m.minCash!)}) 충족`);
  });
  it("통장 잔액을 모르면 부족 여부도 알 수 없다고 적는다(0원으로 치지 않음)", () => {
    const m = makeSample(); m.minCash = 1e12; m.fourWeeks = { ...m.fourWeeks, opening: 0, noBalance: true };
    const row = text(renderCeoWeek(m, st())).match(/4주 최저 잔액 (.*?) 채권 연체 외상매출금/)![1]!;
    expect(row.trim()).toBe("— — 통장 잔액 미확인");
  });
  it("월간: 월말 잔액 줄은 「N월 말 잔액」과 전월 대비 증감, 팀 표는 매출 누계·연 목표·달성률", () => {
    const m = makeSample();
    m.teams[0]!.targetYear = 1_000_000_000;
    const t = text(renderCeoMonth(m, st()));
    const lm = m.lastMonth;
    expect(t).toMatch(new RegExp(`\\d+월 말 잔액\\*? ${eok(lm.end)} \\${signedEok(lm.end - lm.start)} 장부 기준`));
    const x = m.teams[0]!;
    expect(t).toContain(`${eok(x.actualYtd)} ${eok(x.targetYear)} ${pct(x.actualYtd / x.targetYear, 0)}`);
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
  it("월간 자금 수지: 정기예금 예치가 있으면 표에 줄이 생겨 세로 합이 맞고, 총괄은 실제 잔액 차이(2026-12-07 제안서 17번)", () => {
    const m = makeSample(), lm = m.lastMonth, net = lm.inTotal - lm.outTotal;
    expect(text(renderCeoMonth(m, st()))).not.toContain("예금 예치");
    lm.deposit = net + 30_000_000;   // 입금−출금은 늘었지만 예치가 더 커서 잔액은 3,000만 줄어듦
    lm.start = lm.end - lm.inTotal + lm.outTotal + lm.deposit;   // 모델(fromCalc)이 월말에서 거꾸로 셈한 월초
    const t = text(renderCeoMonth(m, st()));
    expect(t).toMatch(/\d+월 말 잔액\*? \S+ \S+ −3,000만 장부 기준/);
    expect(t).toMatch(/전월 이월 .*입금 .*출금 .*입출금 차액 .*예금 예치 .*차월 이월/);
    expect(t).toContain(`예금 예치 ${eok(lm.deposit)}`);
    lm.deposit = -5_000_000;
    lm.start = lm.end - lm.inTotal + lm.outTotal + lm.deposit;
    const off = text(renderCeoMonth(m, st()));
    expect(off).toContain(`${eok(lm.end)} +${eok(net + 5_000_000)} 장부 기준`);   // 해지한 만큼 잔액이 더 늘어남
    expect(off).toContain("예금 해지 500만");
  });
});

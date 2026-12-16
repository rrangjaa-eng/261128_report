import { describe, it, expect } from "vitest";
import { collectSurplus, dividendLimit, surplusBook } from "./surplusbook";
import type { JournalLine } from "../calc/journal";

// 손숫자: 실제 회사 금액 아님
const l = (date: string, voucher: string, account: string, debit: number, credit: number): JournalLine =>
  ({ date, voucher, seq: null, account, accountName: "", debit, credit, tradeCode: "", tradeName: "", remark: "", project: "", projectCode: null }) as unknown as JournalLine;

// 2025: 결산 전표(손익 400 → 377)로 순이익 100. 2026-03-20 주총: 배당 30(265), 이익준비금 3(351), 임의적립금 7(356).
const y2025 = [
  l("20251231", "90", "40000", 100, 0), l("20251231", "90", "37700", 0, 100),
  l("20251231", "91", "37700", 100, 0), l("20251231", "91", "37500", 0, 100), // 계정만 옮김(손익 줄 없음)
];
const y2026 = [
  l("20260320", "5", "37500", 40, 0), l("20260320", "5", "26500", 0, 30), l("20260320", "5", "35100", 0, 3), l("20260320", "5", "35600", 0, 7),
  l("20260420", "9", "26500", 30, 0), l("20260420", "9", "10300", 0, 30), // 배당 지급(미지급배당금 차변)은 처분이 아니다
];
const est = { amount: 50, why: "연말 어림" };

describe("분개장에서 결산 이익·처분 모으기", () => {
  it("손익(400) 줄이 있는 전표의 이익잉여금 금액만 당기순이익, 계정 옮김 전표는 세지 않는다", () => {
    const r = collectSurplus(y2025).get(2025)!;
    expect(r).toMatchObject({ closing: 100, closed: true, reserve: 0, dividend: 0 });
  });
  it("처분 전표: 배당·이익준비금·임의적립금, 배당 지급 줄은 빼고", () => {
    expect(collectSurplus(y2026).get(2026)!).toMatchObject({ closed: false, dividend: 30, reserve: 3, voluntary: 7, transfer: 0 });
  });
  it("임의적립금을 되돌리면 이입, 중간배당(372)은 차변 금액", () => {
    const r = collectSurplus([l("20260701", "1", "35600", 5, 0), l("20260801", "2", "37200", 8, 0)]).get(2026)!;
    expect(r).toMatchObject({ transfer: 5, interim: 8 });
  });
});

describe("해마다 처분계산서", () => {
  const b = surplusBook({ lines: y2026, prevLines: y2025, opening: [{ account: "37500", name: "이월이익잉여금", amount: 100 }], year: 2026, foundedYear: 2025, estimate: est });
  it("작년: 첫 사업연도라 전기이월 0, 결산 전표로 확정, 올해 주총 전표가 처분", () => {
    expect(b.years[0]).toMatchObject({ year: 2025, carried: 0, netIncome: 100, state: "확정", unappropriated: 100, dividend: 30, reserve: 3, voluntary: 7, appropriated: 40, next: 60, decided: true });
  });
  it("올해: 전기이월 = 작년 차기이월, 결산 전표가 없으면 연말 어림 「예상」, 처분 전표 없으면 전액 이월", () => {
    expect(b.cur).toMatchObject({ year: 2026, carried: 60, netIncome: 50, state: "예상", unappropriated: 110, appropriated: 0, next: 110, decided: false });
    expect(b.cur.netWhy).toBe("연말 어림");
  });
  it("장부 대조: 작년 차기이월 = 올해 초기이월 − 올해 적힌 처분", () => {
    expect(b.checks[0]).toMatchObject({ ours: 60, ledger: 60, same: true });
  });
  it("초기이월과 어긋나면 same = false", () => {
    const x = surplusBook({ lines: y2026, prevLines: y2025, opening: [{ account: "37500", name: "", amount: 90 }], year: 2026, foundedYear: 2025, estimate: est });
    expect(x.checks[0]).toMatchObject({ ours: 60, ledger: 50, same: false });
  });
  it("올해 결산 전표가 들어오면 「확정」", () => {
    const closed = [...y2026, l("20261231", "99", "40000", 70, 0), l("20261231", "99", "37700", 0, 70)];
    const x = surplusBook({ lines: closed, prevLines: y2025, opening: [], year: 2026, foundedYear: 2025, estimate: est });
    expect(x.cur).toMatchObject({ netIncome: 70, state: "확정", unappropriated: 130 });
  });
  it("작년 분개장이 없으면 초기이월 − 올해 처분, 대조는 하지 않는다", () => {
    const x = surplusBook({ lines: y2026, prevLines: null, opening: [{ account: "37500", name: "", amount: 100 }], year: 2026, foundedYear: null, estimate: est });
    expect(x.cur.carried).toBe(60);
    expect(x.checks).toHaveLength(0);
  });
  it("초기이월도 설립 연도도 없으면 모름(지어내지 않음)", () => {
    const x = surplusBook({ lines: [], prevLines: null, opening: [], year: 2026, foundedYear: null, estimate: est });
    expect(x.cur).toMatchObject({ carried: null, unappropriated: null, next: null });
  });
  it("작년 결산 전표가 없으면 작년 순이익은 모름이고 올해는 초기이월로 잇는다", () => {
    const x = surplusBook({ lines: [], prevLines: [l("20250301", "1", "10300", 1, 0)], opening: [{ account: "37500", name: "", amount: 100 }], year: 2026, foundedYear: 2025, estimate: est });
    expect(x.years[0]).toMatchObject({ netIncome: null, state: "모름", next: null });
    expect(x.cur.carried).toBe(100);
    expect(x.checks[0]!.same).toBeNull();
  });
});

describe("배당 한도", () => {
  it("배당과 그 10% 이익준비금이 미처분이익잉여금 안에", () => { expect(dividendLimit(110, null, null, 2026)).toBe(100); });
  it("이익준비금을 더 쌓을 자리가 작으면 그만큼만 빼고 배당", () => {
    expect(dividendLimit(1_100, 100, 40, 2026)).toBe(1_090);   // 자본금 절반 50 − 40 = 10
    expect(dividendLimit(1_100, 100, 50, 2026)).toBe(1_100);   // 이미 다 참
    expect(dividendLimit(1_100, 10_000, 0, 2026)).toBe(1_000); // 자리 넉넉
  });
  it("0 이하면 0, 모르면 모름", () => { expect(dividendLimit(-5, 1, 1, 2026)).toBe(0); expect(dividendLimit(null, 1, 1, 2026)).toBeNull(); });
});

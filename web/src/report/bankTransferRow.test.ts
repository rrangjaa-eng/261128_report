// 금요일 출금 표의 통장 간 이체 줄(사용자 2026-12-17 「출금 목록에서 같이」, 카드: 줄만 보이고 합계엔 안 더함, 요약 줄 지움).
import { describe, expect, it } from "vitest";
import { makeSample } from "../mock/sample";
import { renderCeoWeek } from "./docs";
import { projectFourWeeks } from "./derive";

const st = () => ({ added: new Set<string>() });
const text = (h: string) => h.replace(/<svg[\s\S]*?<\/svg>/g, "").replace(/<[^>]+>/g, " ").replace(/\s+/g, " ");

describe("금요일 출금 표 · 통장 간 이체", () => {
  it("그 금요일 예정 이체는 표에 한 줄, 출금 합계·건수·잔액에는 넣지 않는다", () => {
    const m = makeSample();
    const before = text(renderCeoWeek(m, st()));
    const pay = projectFourWeeks(m.fourWeeks, m.payouts).payTotal;
    m.plannedTransfers = [
      { id: "t1", date: m.fourWeeks.payDate, from: "가은행", to: "나은행", amount: 12_000_000, state: "todo" },
      { id: "t2", date: m.fourWeeks.payDate, from: "나은행", to: "가은행", amount: 5_000_000, state: "done" },   // 장부에 들어옴 → 안 보임
      { id: "t3", date: "2026-12-31", from: "가은행", to: "나은행", amount: 7_000_000, state: "todo" },          // 다른 날 → 안 보임
    ];
    const t = text(renderCeoWeek(m, st()));
    expect(t).toContain("통장 간 이체 가은행 → 나은행 1,200만");
    expect(t).not.toContain("나은행 → 가은행");
    expect(t).not.toContain("700만");
    expect(projectFourWeeks(m.fourWeeks, m.payouts).payTotal).toBe(pay);
    // 합계 줄 그대로(건수·금액)
    const tot = (s: string) => s.match(/출금 예정 계 \(\d+건\) [^ ]+( [^ ]+)?/)?.[0];
    expect(tot(t)).toBe(tot(before));
  });
  it("요약에는 통장 간 이체 줄이 없다", () => {
    expect(text(renderCeoWeek(makeSample(), st()))).not.toContain("통장 간 이체(");
  });
  it("직접 넣은 금요일 출금은 표에 줄로, 합계·건수에 더한다", () => {
    const m = makeSample();
    const pay = projectFourWeeks(m.fourWeeks, m.payouts).payTotal, n0 = m.payouts.length;
    m.payouts.push({ id: "manual-a", client: "행사장 계약금", amount: 9_000_000, key: null, pick: "manual:a", request: null, checked: true, project: null, what: "직접 넣은 예정 출금", manual: true });
    const t = text(renderCeoWeek(m, st()));
    expect(t).toContain("행사장 계약금 직접 넣은 예정 출금 900만");
    expect(t).toContain(`출금 예정 계 (${n0 + 1}건)`);
    expect(projectFourWeeks(m.fourWeeks, m.payouts).payTotal).toBe(pay + 9_000_000);
  });
});

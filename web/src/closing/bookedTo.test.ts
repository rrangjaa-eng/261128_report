// 결산·세금 「지금까지」는 장부에 넣은 올해 전표 전부(기준일 뒤 날짜로 미리 넣은 것도, 사용자 카드 2026-12-17).
// 위하고 결산자료입력 당기순이익과 같게. 연말 추정(마감 월 장부 + 남은 달 예상)은 그대로.
import { describe, it, expect } from "vitest";
import { buildClosing } from "./build";
import type { Captures } from "../localstore";

const j = (da_date: string, no_acct: string, cd_acctit: string, nm_acctit: string, mn_bungae1: number, mn_bungae2: number) =>
  ({ da_date, no_acct, cd_acctit, nm_acctit, mn_bungae1, mn_bungae2, nm_remark: "", nm_project: "" });
const rows = (y: number, future: boolean) => [
  j(`${y}1105`, "1", "10800", "외상매출금", 100_000_000, 0), j(`${y}1105`, "1", "40100", "용역매출", 0, 100_000_000),
  j(`${y}1110`, "2", "80200", "직원급여", 10_000_000, 0), j(`${y}1110`, "2", "10300", "보통예금", 0, 10_000_000),
  j(`${y}1210`, "3", "83100", "지급수수료", 1_000_000, 0), j(`${y}1210`, "3", "10300", "보통예금", 0, 1_000_000),
  ...(future ? [
    j(`${y}1218`, "1", "80600", "퇴직급여", 5_000_000, 0), j(`${y}1218`, "1", "26200", "미지급비용", 0, 5_000_000),
    j(`${y}1221`, "1", "93100", "이자비용", 300_000, 0), j(`${y}1221`, "1", "10300", "보통예금", 0, 300_000),
  ] : []),
];
const cap = (y: number, future: boolean): Captures => ({ wehago_journal: { label: "분개장", parts: { a: { at: "x", rows: rows(y, future) as never[] } } } });

describe("결산 「지금까지」 = 넣은 올해 전표 전부", () => {
  for (const y of [2026, 2027, 2028, 2029, 2030]) {
    const m = buildClosing(cap(y, true), {}, `${y}1217`)!;
    const base = buildClosing(cap(y, false), {}, `${y}1217`)!;
    it(`${y}: 12/18·12/21 날짜 전표도 지금까지 손익에 든다`, () => {
      expect(m.st.pretax).toBe(100_000_000 - 10_000_000 - 1_000_000 - 5_000_000 - 300_000);
      expect(m.now.pretax).toBe(m.st.pretax);
    });
    it(`${y}: 기준일(지난 기간)은 오늘까지 마지막 전표 날 그대로`, () => {
      expect(m.asOf).toBe(`${y}1210`);
      expect(m.st.asOf).toBe(`${y}1210`);
      expect(m.st.to).toBe(`${y}1221`);
      expect(m.st.months).toBe(12);
      expect(m.st.elapsed).toBeCloseTo(11 + 21 / 31, 6);   // 지난 기간도 센 마지막 날(12/21)까지(한도 나누기와 센 전표 기간이 같게)
    });
    it(`${y}: 재무상태도 넣은 전표 전부(미지급비용)`, () => {
      expect(m.st.balances.get("26200")?.balance).toBe(5_000_000);
    });
    it(`${y}: 연말 추정은 마감 월 장부 + 남은 달 예상 그대로(12월 뒤 날짜 전표에 흔들리지 않음)`, () => {
      expect(m.yearEnd.pretax).toBe(base.yearEnd.pretax);
    });
  }
});

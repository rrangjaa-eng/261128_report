// 올해 전망(제안서 2차 3장, 사용자 카드 2026-12-11): 확정(장부) + 확보(남은 달 예상) + 가정(아직 따지 않은 일감) → 낮게·보통·높게.
import { describe, it, expect } from "vitest";
import { newWorkShare, yearOutlook, prevEstimate, teamYearEnd } from "./outlook";
import type { JournalLine } from "./journal";

const L = (date: string, account: string, credit: number, projectCode: string | null, debit = 0): JournalLine =>
  ({ date, voucher: "1", seq: null, account, accountName: "수입수수료", debit, credit, tradeCode: "", tradeName: "", remark: "", project: "", projectCode, wehagoProject: null, dept: "", deptCode: null, deptName: "" });

describe("아직 따지 않은 일감 비율(작년 장부)", () => {
  it("그날 뒤 매출 중 그날까지 장부에 한 줄도 없던 프로젝트 몫 ÷ 작년 매출", () => {
    const prev = [
      L("20250301", "41200", 600, "A"),
      L("20250920", "45200", 0, "B", 10),   // B 는 9/20 원가 줄로 이미 장부에 있음
      L("20251215", "41200", 300, "B"),     // 그날 뒤 매출이지만 새 일감 아님
      L("20251220", "41200", 100, "C"),     // 새 일감
    ];
    const s = newWorkShare(prev, "1211");
    expect(s).toMatchObject({ share: 0.1, newRevenue: 100, yearRevenue: 1000, cutoff: "20251211" });
  });
  it("작년 장부가 없거나 매출이 0이면 null", () => {
    expect(newWorkShare([], "1211").share).toBeNull();
  });
});

describe("올해 전망 세 안", () => {
  const base = { ytd: { revenue: 800, operating: 80 }, remain: { revenue: 100, cogs: 60, sga: 20 }, grossMargin: 0.3 };
  it("낮게 = 확정 + 확보, 보통 = 작년 비율만큼 새 일감, 높게 = 팀 목표까지", () => {
    const o = yearOutlook({ ...base, share: 0.1, target: 1200 });
    expect(o.low).toEqual({ revenue: 900, operating: 100 });
    // 보통: 새 일감 = 900 × 0.1 ÷ 0.9 = 100, 이익 = 100 × 0.3
    expect(o.mid.revenue).toBeCloseTo(1000);
    expect(o.mid.operating).toBeCloseTo(130);
    expect(o.high).toEqual({ revenue: 1200, operating: 100 + 300 * 0.3 });
    expect(o.toTarget).toBe(300);
  });
  it("목표가 없거나 이미 넘었으면 높게 = 보통, 더 따야 할 매출 0 또는 null", () => {
    expect(yearOutlook({ ...base, share: 0.1, target: null }).toTarget).toBeNull();
    const o = yearOutlook({ ...base, share: 0.1, target: 500 });
    expect(o.toTarget).toBe(0);
    expect(o.high).toEqual(o.mid);
  });
  it("작년 비율을 모르면 보통 = 낮게", () => {
    const o = yearOutlook({ ...base, share: null, target: null });
    expect(o.mid).toEqual(o.low);
  });
});

describe("확정 값과 지난달 전망", () => {
  it("결과에 확정(ytd)도 들어 있다(막대의 첫 칸)", () => {
    const o = yearOutlook({ ytd: { revenue: 800, operating: 80 }, remain: { revenue: 100, cogs: 60, sga: 20 }, grossMargin: 0.3, share: null, target: null });
    expect(o.ytd).toEqual({ revenue: 800, operating: 80 });
  });
  it("지난달 전망 = 같은 해, 이번 달 앞의 마지막 기록(결산 연말 어림 기록)", () => {
    const log = [
      { year: 2026, month: "202609", revenue: 700 }, { year: 2026, month: "202610", revenue: 880 },
      { year: 2026, month: "202612", revenue: 910 }, { year: 2025, month: "202511", revenue: 1 },
    ];
    expect(prevEstimate(log, 2026, "202612")).toEqual({ month: "202610", revenue: 880 });
    expect(prevEstimate(log, 2026, "202609")).toBeNull();
  });
});

describe("팀 연말 예상 수익률(보통)", () => {
  it("확정 + 그 팀 프로젝트 확보 + 새 일감(회사 보통의 팀 몫, 올해 매출총이익률)", () => {
    // 회사 낮게 매출 1000, 새 일감 100. 팀 낮게 매출 = 300 + 100 = 400 → 새 일감 40, 이익 40 × 0.3 = 12
    const t = teamYearEnd({ revenue: 300, gp: 90 }, { revenue: 100, cost: 70 }, { lowRevenue: 1000, newMid: 100, grossMargin: 0.3 });
    expect(t.revenue).toBeCloseTo(440, 6);
    expect(t.gp).toBeCloseTo(90 + 30 + 12, 6);
    expect(t.rate).toBeCloseTo((132 / 440) * 100, 6);
  });
  it("매출이 없으면 수익률 null", () => {
    expect(teamYearEnd({ revenue: 0, gp: 0 }, { revenue: 0, cost: 0 }, { lowRevenue: 0, newMid: 0, grossMargin: null }).rate).toBeNull();
  });
});

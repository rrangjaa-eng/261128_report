// 팀 연말 예상 수익률은 전망 기준일(끝난 달 말일)까지의 팀 장부 + 확보로 센다(검토 2026-12-11: 기준일 뒤 줄을 두 번 세던 것).
import { describe, it, expect } from "vitest";
import { buildOwn } from "./fromCalc";
import type { Captures } from "../localstore";
import type { ReportOutlook } from "../calc/outlook";

const at = "2026-12-11T00:00:00Z";
const j = (d: string, no: string, seq: string, acct: string, nm: string, dr: number, cr: number, pj = "") =>
  ({ da_date: d, no_acct: no, sq_acttax2: seq, cd_acctit: acct, nm_acctit: nm, mn_bungae1: dr, mn_bungae2: cr, nm_project: pj, nm_dept: "[0002] 기획1팀", nm_remark: "" });
const caps = {
  wehago_journal: { label: "분개장", parts: { a: { at, rows: [
    j("20261110", "1", "1", "10800", "외상매출금", 1000, 0, "[W1][P1] 행사"), j("20261110", "1", "2", "40100", "용역매출", 0, 1000, "[W1][P1] 행사"),
    j("20261120", "2", "3", "45500", "외주용역비", 600, 0, "[W1][P1] 행사"), j("20261120", "2", "4", "10300", "보통예금", 0, 600, "[W1][P1] 행사"),
    // 기준일(11/30) 뒤 줄: 확보에 이미 들어 있으므로 팀 확정에 넣지 않아야 한다.
    j("20261205", "3", "5", "10800", "외상매출금", 500, 0, "[W1][P1] 행사"), j("20261205", "3", "6", "40100", "용역매출", 0, 500, "[W1][P1] 행사"),
  ] } } },
} as unknown as Captures;

describe("팀 연말 예상 수익률", () => {
  it("팀 확정 값은 전망 기준일까지", () => {
    const o: ReportOutlook = {
      year: 2026, basis: "20261130", method: "예상", target: null, grossMargin: 0.4, pattern: { share: null, cutoff: "20251130" },
      ytd: { revenue: 1000, operating: 400 }, low: { revenue: 1500, operating: 600 }, mid: { revenue: 1500, operating: 600 }, high: { revenue: 1500, operating: 600 },
      toTarget: null, newMid: 0, projects: [{ code: "P1", revenue: 500, cost: 0 }], prev: null,
    };
    // 다른 해 전망이 함께 와도(1월: 작년·올해) 보고하는 해의 것만 쓴다.
    const d = buildOwn(caps, "20261211", { minCash: null, outlooks: [{ ...o, year: 2027 }, o] })!;
    const t = d.model.outlook!.teams[0]!;
    // 11월까지 매출 1,000 − 원가 600 + 확보 500 = 총이익 900, 매출 1,500(12/5 줄 500을 또 세면 2,000)
    expect(t.revenue).toBe(1500);
    expect(t.gp).toBe(900);
  });
});

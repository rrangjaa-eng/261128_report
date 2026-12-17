// 모든 점검에 근거가 있는지(2026-12-08 사용자: 점검은 전부 근거를 누르면 화면에서 보이게).
// 새 점검을 만들 때 checkEvidence.ts 규칙(견준 것·쓴 자료)을 더하지 않으면 여기서 막힌다.
import { describe, it, expect } from "vitest";
import { buildOwn } from "./fromCalc";
import { ruleOf, sourceLine } from "./checkEvidence";
import type { Captures } from "../localstore";

const at = "2026-11-30T00:00:00Z";
const j = (d: string, no: string, seq: string, acct: string, nm: string, dr: number, cr: number, t = "", tn = "", pj = "") =>
  ({ da_date: d, no_acct: no, sq_acttax2: seq, cd_acctit: acct, nm_acctit: nm, mn_bungae1: dr, mn_bungae2: cr, cd_trade: t, nm_trade: tn, nm_project: pj, nm_remark: "", nm_dept: "[0001]1팀" });
const caps = {
  wehago_journal: { label: "분개장", parts: { a: { at, rows: [
    j("20261110", "1", "1", "10800", "외상매출금", 500, 0, "1", "A", "[P1] 행사"), j("20261110", "1", "2", "40100", "용역매출", 0, 500, "1", "A", "[P1] 행사"),
    j("20261120", "2", "3", "45500", "외주용역비", 200, 0, "2", "B", "[P1] 행사"), j("20261120", "2", "4", "10300", "보통예금", 0, 200, "2", "B"),
  ] } } },
  wehago_trial_balance: { label: "시산표", parts: { t: { at, rows: [
    { cd_acctit: "10300", nm_acctit: "보통예금", llp: 800, rrp: 0 }, { cd_acctit: "10800", nm_acctit: "외상매출금", llp: 500, rrp: 0 },
    { cd_acctit: "40100", nm_acctit: "용역매출", llp: 0, rrp: 500 }, { cd_acctit: "45500", nm_acctit: "외주용역비", llp: 200, rrp: 0 }, { cd_acctit: "33100", nm_acctit: "자본금", llp: 0, rrp: 1000 },
  ], info: { 기준일: "2026-11-30" } } } },
  wehago_opening: { label: "초기이월", parts: { bsflist_01: { at, rows: [{ cd_acctit: "10300", nm_acctit: "보통예금", mn_amt: 1000 }, { cd_acctit: "33100", nm_acctit: "자본금", mn_amt: 1000 }] } } },
  wehago_plan: { label: "자금계획 요약", parts: { "gisu=2&date=202612": { at, rows: [{ cd_fitem: "1" }] } } },
  wehago_plan_detail: { label: "자금계획", parts: { "gisu=2&date=202612&cd_fitem=1": { at, rows: [
    { date: "20261204", yn_inout: "지급", nm_fitem: "외주비", cd_trade: "2", nm_trade: "B", mn_fplan: "300" },
    { date: "20261210", yn_inout: "입금", nm_fitem: "매출", cd_trade: "1", nm_trade: "A", mn_fplan: "500" },
  ] } } },
  intranet_payments: { label: "지급 요청", parts: { q: { at, rows: [{ 번호: "7", 파트너: "B", 행사명: "[P1] 행사", 금액: "300", 지급요청일: "2026-12-04", 등록일: "2026-11-25", 관리팀승인: "승인", 사장님승인: "미승인" }] } } },
  intranet_projects: { label: "프로젝트", parts: { p: { at, rows: [{ 번호: "1", 행사명: "[P1] 행사", 클라이언트: "A", 팀: "1팀", 행사일: "2026-11-10", 계산서: "발행", 견적금액: "500", 실행가: "300" }] } } },
} as unknown as Captures;

describe("점검 근거", () => {
  const checks = buildOwn(caps, "20261130")!.model.checks;
  it("점검이 여럿 만들어진다", () => { expect(checks.length).toBeGreaterThan(20); });
  it.each(checks.map((k) => [k.title, k] as const))("%s: 견준 것·쓴 자료가 있다", (_t, k) => {
    expect(ruleOf(k.title), "checkEvidence.ts 규칙에 이 점검을 더하세요").toBeTruthy();
    expect(k.evidence?.facts.find(([h]) => h === "견준 것")?.[1]).toBeTruthy();
    expect(Array.isArray(k.sources)).toBe(true);
  });
  it("쓴 자료 줄: 이름·행 수·받은 때, 없으면 받은 자료 없음", () => {
    expect(sourceLine(caps, "wehago_journal")).toMatch(/^분개장 · 4행 · .+ 받음$/);
    expect(sourceLine(caps, "wehago_loans")).toBe("위하고 차입금현황 · 받은 자료 없음");
  });
  it("「진단」 조각(못 받은 까닭)은 받은 때·행 수에 넣지 않고, 그것뿐이면 받은 자료 없음", () => {
    const c = { intranet_payments_next: { label: "내년 지급요청", parts: { "page=1&gyear=2027": { at: "2026-12-01T00:00:00Z", rows: [{ a: 1 }] }, 진단: { at: "2026-12-09T03:00:00Z", rows: [{ b: 1 }] } } } };
    expect(sourceLine(c, "intranet_payments_next")).toMatch(/^내년 지급요청 · 1행 · 12월 1일/);
    expect(sourceLine({ x: { label: "엑스", parts: { 진단: { at: "2026-12-09T03:00:00Z", rows: [] } } } }, "x")).toBe("엑스 · 받은 자료 없음");
  });
});

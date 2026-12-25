// 같은 견적 번호(quo_num) 지급요청 두 줄(사용자 카드 2026-12-23): 내용이 다르면 「확인 필요」 점검, 같으면 한 건만 금요일 출금·계획에 없는 요청에.
import { describe, it, expect } from "vitest";
import { buildOwn } from "./fromCalc";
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


const withPays = (rows: Record<string, string>[]) => ({ ...caps, intranet_payments: { label: "지급 요청", parts: { q: { at, rows } } } }) as unknown as Captures;
const req = (번호: string, o: Record<string, string> = {}) => ({ 번호, quo_num: "5108", pro_num: "", 파트너: "B", 행사명: "[P1] 행사", 금액: "300", 지급요청일: "2026-12-04", 등록일: "2026-11-25", 관리팀승인: "승인", 사장님승인: "미승인", ...o });
const check = (c: Captures) => buildOwn(c, "20261130")!.model.checks.find((k) => k.title === "지급 요청 · 같은 견적 번호 두 줄");

/** 금요일 출금 표와 「계획에 없는 지급 요청」에 이 견적 번호 요청이 몇 번 나오나(처음 증상: 두 곳에 한 번씩, 2026-12-17). */
const shown = (c: Captures) => { const m = buildOwn(c, "20261130")!.model; return [...m.payouts.map((p) => p.request), ...m.unplannedRequests].filter((q) => q && /q5108/.test(q.id)).length; };

describe("같은 견적 번호 지급요청 두 줄", () => {
  it("내용이 같으면 금요일 출금·계획에 없는 요청을 통틀어 한 번만 나온다", () => {
    expect(shown(withPays([req("1"), req("2", { 관리팀승인: "반려" })]))).toBe(1);
  });
  it("내용이 다르면 「확인 필요」로 두 줄을 보인다", () => {
    const k = check(withPays([req("1"), req("2", { 금액: "500" })]))!;
    expect(k.status).toBe("fail");
    expect(k.rows?.map((r) => r["번호"])).toEqual(["1 · 2"]);
    expect(k.rows?.[0]["다른 칸"]).toBe("금액");
  });
  it("내용이 같으면 한 건만 세고 점검은 통과", () => {
    const own = buildOwn(withPays([req("1"), req("2", { 관리팀승인: "반려" })]), "20261130")!;
    expect(own.model.checks.find((k) => k.title === "지급 요청 · 같은 견적 번호 두 줄")!.status).toBe("ok");
  });
});

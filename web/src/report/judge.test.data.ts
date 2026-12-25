// 판단 시험용 가짜 자료(이름·금액은 지어낸 값): 장부·시산표·초기이월·자금계획·프로젝트·지급 요청 한 벌.
import type { Captures } from "../localstore";

const at = "2026-12-01T00:00:00Z";
export const j = (d: string, no: string, seq: string, acct: string, nm: string, dr: number, cr: number, t = "", tn = "", pj = "") =>
  ({ da_date: d, no_acct: no, sq_acttax2: d + no + seq, cd_acctit: acct, nm_acctit: nm, mn_bungae1: dr, mn_bungae2: cr, cd_trade: t, nm_trade: tn, nm_project: pj, nm_remark: "" });
const pay = (no: string, who: string, amt: string, more: Record<string, string> = {}) =>
  ({ 번호: no, 파트너: who, 금액: amt, 지급요청일: "2026.12.04", 등록일: "2026-11-25 10:00:00", 행사명: "[P1] 행사", pro_num: "77", quo_num: no, 사장님승인: "미승인", ...more });
export const caps = (): Captures => ({
  wehago_journal: { label: "분개장", parts: { a: { at, rows: [
    j("20261110", "1", "1", "10800", "외상매출금", 500, 0, "1", "A", "[W1][P1] 행사"), j("20261110", "1", "2", "40100", "용역매출", 0, 500, "1", "A", "[W1][P1] 행사"),
    j("20261115", "3", "1", "45500", "외주용역비", 200, 0, "2", "B", "[W1][P1] 행사"), j("20261115", "3", "2", "25300", "미지급금", 0, 200, "2", "B"),
    j("20261115", "4", "1", "45500", "외주용역비", 200, 0, "2", "B", "[W1][P1] 행사"), j("20261115", "4", "2", "25300", "미지급금", 0, 200, "2", "B"),
    j("20261116", "5", "1", "45500", "외주용역비", 90, 0, "3", "C", "[W1][P1] 행사"), j("20261116", "5", "2", "25300", "미지급금", 0, 90, "3", "C"),
    j("20261130", "6", "1", "83100", "지급수수료", 1, 0), j("20261130", "6", "2", "10300", "보통예금", 0, 1),
  ] } } },
  wehago_trial_balance: { label: "시산표", parts: { t: { at, rows: [{ cd_acctit: "10300", nm_acctit: "보통예금", llp: 999, rrp: 0 }], info: { 기준일: "20261130" } } } },
  wehago_opening: { label: "초기이월", parts: { bsflist_01: { at, rows: [{ cd_acctit: "10300", nm_acctit: "보통예금", mn_amt: 1000 }] } } },
  wehago_plan_detail: { label: "자금계획", parts: { "date=202612&cd_fitem=1": { at, rows: [{ date: "20261211", yn_inout: "입금", nm_fitem: "매출", nm_trade: "A", cd_trade: "1", mn_fplan: "500" }] } } },
  intranet_projects: { label: "프로젝트", parts: { p: { at, rows: [{ 행사명: "[P1] 행사", 클라이언트: "A", 팀: "1팀", 행사일: "2026-11-10", 견적금액: "500", 실행가: "300", pro_num: "77" }] } } },
  intranet_payments: { label: "지급", parts: { p: { at, rows: [pay("1", "Z", "110"), pay("2", "Y", "70"), pay("3", "X", "55", { 등록일: "2026-11-20 10:00:00", 지급요청일: "2026.11.20", 사장님승인: "수락완료" })] } } },
} as Captures);

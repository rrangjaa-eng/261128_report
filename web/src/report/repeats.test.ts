import { describe, it, expect } from "vitest";
import { repeatedKeys } from "./repeats";
import { buildOwn } from "./fromCalc";
import { makeSample } from "../mock/sample";
import { renderCeoWeek, renderCeoMonth, renderCeoYear, renderTeam } from "./docs";
import { renderOwn } from "./views";
import type { ReportModel } from "./model";
import type { Captures } from "../localstore";

const st = { added: new Set<string>() };
const text = (h: string) => h.replace(/<[^>]+>/g, " ").replace(/\s+/g, " ").trim();
/** 모든 보고 화면의 표마다 글자가 똑같은 줄(같은 건이 두 번 보이는 줄). */
function sameRows(m: ReportModel): string[] {
  const docs = [renderCeoWeek(m, st), renderCeoMonth(m, st), renderCeoYear(m, st), renderOwn(m, st), ...m.teams.map((t) => renderTeam(m, t.id))];
  const out: string[] = [];
  for (const d of docs) for (const body of d.match(/<tbody>[\s\S]*?<\/tbody>/g) ?? []) {
    // 안쪽 표(근거 전표 펼침)는 따로 본다: 바깥 줄만
    const rows = (body.replace(/<table class="ev">[\s\S]*?<\/table>/g, "").match(/<tr[^>]*>[\s\S]*?<\/tr>/g) ?? []).map(text).filter(Boolean);
    const seen = new Set<string>();
    for (const r of rows) { if (seen.has(r)) out.push(r); seen.add(r); }
  }
  return out;
}

const at = "2026-11-30T00:00:00Z";
const j = (d: string, no: string, seq: string, acct: string, nm: string, dr: number, cr: number, t = "", tn = "", pj = "") =>
  ({ da_date: d, no_acct: no, sq_acttax2: seq, cd_acctit: acct, nm_acctit: nm, mn_bungae1: dr, mn_bungae2: cr, cd_trade: t, nm_trade: tn, nm_project: pj, nm_remark: "" });
const prj = (i: number) => ({ 행사명: `[P${i}] 행사${i}`, 클라이언트: "A", 팀: i % 2 ? "1팀" : "2팀", 행사일: `2026-11-${String(i + 1).padStart(2, "0")}`, 계산서: "", 견적금액: String(i * 1_000_000), 실행가: String(i * 50), pro_num: String(70 + i) });
const pay = (i: number) => ({ 번호: String(i), 파트너: "B", 금액: String(i * 10), 지급예정일: "2026-12-04", 행사명: `[P${i}] 행사${i}`, pro_num: String(70 + i), quo_num: String(i) });
/** 2026-11-30 실제 모양: page=1,2,3…이 한 줄씩 밀린 쪽(쪽마다 3줄)이라 같은 줄이 여러 쪽에 걸림. */
const sliding = <T,>(xs: T[], size = 3) => Object.fromEntries(xs.map((_, i) => [`page=${i + 1}`, { at, rows: xs.slice(i, i + size) }]));
const caps: Captures = {
  wehago_journal: { label: "분개장", parts: { a: { at, rows: [
    j("20261110", "1", "1", "10800", "외상매출금", 500, 0, "1", "A", "[P1] 행사1"), j("20261110", "1", "2", "40100", "용역매출", 0, 500, "1", "A", "[P1] 행사1"),
    j("20261120", "2", "3", "45500", "외주용역비", 200, 0, "2", "B", "[P1] 행사1"), j("20261120", "2", "4", "10300", "보통예금", 0, 200, "2", "B"),
    j("20261121", "3", "5", "10300", "보통예금", 0, 50, "0003", "B"), j("20261121", "3", "6", "25300", "미지급금", 50, 0, "3", "B"),
  ] } } },
  wehago_trial_balance: { label: "시산표", parts: { t: { at, rows: [{ cd_acctit: "10300", nm_acctit: "보통예금", llp: 750, rrp: 0 }], info: { 기준일: "20261130" } } } },
  wehago_opening: { label: "초기이월", parts: { bsflist_01: { at, rows: [{ cd_acctit: "10300", nm_acctit: "보통예금", mn_amt: 1000 }] } } },
  wehago_plan_detail: { label: "자금계획", parts: {
    "date=202611&cd_fitem=1": { at, rows: [{ date: "20261204", yn_inout: "지급", nm_fitem: "외주비", cd_trade: "2", nm_trade: "B", mn_fplan: "300" }] },
    "date=202612&cd_fitem=1": { at, rows: [{ date: "20261204", yn_inout: "지급", nm_fitem: "외주비", cd_trade: "2", nm_trade: "B", mn_fplan: "300" }, { date: "20261211", yn_inout: "지급", nm_fitem: "외주비", cd_trade: "2", nm_trade: "B", mn_fplan: "0" }] },
  } },
  intranet_projects: { label: "프로젝트", parts: sliding([1, 2, 3, 4, 5].map(prj)) },
  intranet_payments: { label: "지급", parts: sliding([1, 2, 3, 4, 5].map(pay)) },
} as Captures;

describe("같은 건이 한 표에 두 번 나오지 않는다", () => {
  it("시안 숫자: 열쇠도 보이는 줄도 겹치지 않음", () => {
    const m = makeSample();
    expect(repeatedKeys(m)).toEqual([]);
    expect(sameRows(m)).toEqual([]);
  });

  it("겹쳐 받은 자료(한 줄씩 밀린 쪽, 두 달 조각에 같은 계획 줄)로 만든 모든 보고: 한 건 한 줄", () => {
    const { model: m } = buildOwn(caps, "20261130")!;
    expect(repeatedKeys(m)).toEqual([]);
    expect(sameRows(m)).toEqual([]);
    expect(m.monthSales.invoicesDue).toHaveLength(5);
    expect(m.payouts.map((p) => p.amount)).toEqual([300]);   // 0원 계획 줄은 없음
    expect(m.checks.find((c) => c.title === "같은 건 두 번 · 표마다")?.status).toBe("ok");
    expect(m.checks.find((c) => c.title.startsWith("0원 자금계획"))?.detail).toBe("1행(입금·출금 금액 없음)");
  });

  it("지난달 출금: 거래처코드로 묶음(앞 0만 다른 코드는 같은 거래처, 이름이 같은 다른 거래처는 코드를 붙여 나눔)", () => {
    const { model: m } = buildOwn(caps, "20261130", { minCash: null, focus: "month" })!;
    expect(m.lastMonth.outItems.map((x) => [x.label, x.amount])).toEqual([["B (2)", 200], ["B (3)", 50]]);
  });

  it("겹친 줄이 있으면 점검에서 어긋남으로 잡는다", () => {
    const m = makeSample();
    m.monthSales.invoicesDue = [...m.monthSales.invoicesDue, m.monthSales.invoicesDue[0]!];
    expect(repeatedKeys(m)).toEqual([{ table: "계산서 낼 것", keys: [m.monthSales.invoicesDue[0]!.id] }]);
  });
});

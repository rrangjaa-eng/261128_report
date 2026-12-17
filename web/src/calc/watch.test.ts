import { describe, expect, it } from "vitest";
import { normalizeJournal, type RawRow } from "./journal";
import { buildWatch } from "./watch";

let sq = 0;
const r = (date: string, code: string, name: string, debit: number, credit = 0, trade = "1"): RawRow =>
  ({ da_date: date, no_acct: "1", sq_acttax2: ++sq, cd_acctit: code, nm_acctit: name, mn_bungae1: debit, mn_bungae2: credit, nm_dept: "[0002]기획1팀", cd_trade: trade, nm_trade: `거래처${trade}`, nm_project: "" });
const now = normalizeJournal([r("20260110", "83100", "지급수수료(판)", 900), r("20260110", "81100", "복리후생비(판)", 100), r("20260120", "41200", "용역매출", 0, 5000)]).lines;
const prev = normalizeJournal([r("20250110", "83100", "지급수수료(판)", 200), r("20250110", "81100", "복리후생비(판)", 150), r("20250120", "41200", "용역매출", 0, 5000)]).lines;

describe("경영 살핌 입구 buildWatch: 목록 줄 + 고른 줄 자세히(WatchRow·WatchDetail)", () => {
  const w = buildWatch({ lines: now, prevLines: prev, year: "2026", from: 1, to: 1, remain: null });
  it("비용 줄: 아낄 곳(올해·작년 같은 기간 비용 합, 주의 계정이 있으면 주의), 계정별 추이·연말 예상", () => {
    expect(w.rows).toEqual([
      { key: "cost-save", group: "비용", label: "아낄 곳(작년 같은 기간 대비)", now: 1000, prev: 350, unit: "원", flag: "주의" },
      { key: "cost-trend", group: "비용", label: "계정별 추이·연말 예상", now: 1000, prev: 350, unit: "원", flag: null },
      { key: "cost-team", group: "비용", label: "팀별 비용(원가 + 판관비)", now: 1000, prev: 350, unit: "원", flag: null },
    ]);
  });
  it("팀별 자세히: 팀 × 인건비·행사 원가·팀 경비, 매출 대비·평균 인원·1인당·팀 총이익(teamProfit 한 규칙)", () => {
    const d = w.detail("cost-team")!;
    expect(d.cols.map((c) => c.label)).toEqual(["팀", "매출", "인건비", "행사 원가", "팀 경비", "합계", "매출 대비", "평균 인원", "1인당", "팀 총이익"]);
    expect(d.rows.map((x) => x.cells)).toEqual([["기획1팀", 5000, 0, 0, 1000, 1000, 0.2, 0, null, 5000]]);
    expect(d.how).toContain("801~806");
  });
  it("계정별 추이 자세히: 계정·달별·올해·작년 같은 기간·작년 한 해·연말 예상, 결산 남은 달 예상이 없으면 연말 예상 비움", () => {
    const d = w.detail("cost-trend")!;
    expect(d.cols.map((c) => c.label)).toEqual(["계정", "1월", "올해", "작년 같은 기간", "작년 한 해", "연말 예상"]);
    expect(d.rows.map((x) => x.cells)).toEqual([["지급수수료", 900, 900, 200, null, null], ["복리후생비", 100, 100, 150, null, null]]);
    expect(d.how).toContain("연말 예상");
  });
  it("자세히: 계정 줄(늘어난 순)·칸 단위, 고른 계정은 거래처·팀·프로젝트별 원인 표, 계산식 설명", () => {
    const d = w.detail("cost-save", "83100")!;
    expect(d.cols.map((c) => [c.label, c.unit])).toEqual([["계정", null], ["올해", "원"], ["작년 같은 기간", "원"], ["늘어난 금액", "원"], ["늘어난 비율", "%"], ["매출 대비(올해)", "%"], ["매출 대비(작년)", "%"]]);
    expect(d.rows.map((x) => [x.key, x.cells[0], x.cells[3], x.flag])).toEqual([["83100", "지급수수료", 700, "주의"], ["81100", "복리후생비", -50, null]]);
    expect(d.why!.map((t) => t.by)).toEqual(["거래처", "팀", "프로젝트"]);
    expect(d.why![0]!.rows.map((x) => x.cells)).toEqual([["거래처1", 900, 200, 700]]);
    expect(d.how).toContain("1월");
    expect(w.detail("cost-save")!.why).toBeUndefined();   // 계정을 고르기 전엔 원인 표 없음
    expect(w.detail("없는 줄")).toBeNull();
  });
});

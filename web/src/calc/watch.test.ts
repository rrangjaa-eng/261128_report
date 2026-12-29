import { describe, expect, it } from "vitest";
import { howText, type How } from "./how";
import { normalizeJournal, type RawRow } from "./journal";
import { emptyWorklog } from "../worklog/model";
import { ledgerFrom } from "../worklog/ledger";
import { bigChange, monthCols, buildWatch as build, NOTE_SPECS, readWatchNotes, type Watch, type WatchInput, type WatchRow } from "./watch";
import { breakeven } from "./breakeven";
import { ITEMS, type CashKey, type CashStatement } from "../closing/cashstmt";

/** 「주의」 줄이 있는 표에는 설명이 꼭 있고, 설명과 목록 까닭은 짧다(긴 문장으로 되돌아가지 않게, 사용자 2026-12-28). */
function shortAlerts(w: Watch): void {
  for (const q of w.rows) {
    const d = w.detail(q.key), ts = d ? [d, ...(d.extra ?? [])] : [];
    if (q.flag) { expect(q.why.length, q.key).toBeLessThanOrEqual(70); expect(ts.some((t) => t.alert), q.key).toBe(true); }
    for (const t of ts) { expect(!!t.alert, q.key).toBe(t.rows.some((l) => l.flag) || !!t.alert?.table); if (t.alert) expect(t.alert.note.length, q.key).toBeLessThanOrEqual(90); }
  }
}
/** 이 파일의 모든 시험 자료가 위 규칙을 지키는지 함께 본다(항목을 새로 더해도 걸리게). */
const buildWatch: typeof build = (i) => { const w = build(i); shortAlerts(w); return w; };

let sq = 0;
const r = (date: string, code: string, name: string, debit: number, credit = 0, trade = "1"): RawRow =>
  ({ da_date: date, no_acct: "1", sq_acttax2: ++sq, cd_acctit: code, nm_acctit: name, mn_bungae1: debit, mn_bungae2: credit, nm_dept: "[0002]기획1팀", cd_trade: trade, nm_trade: `거래처${trade}`, nm_project: "" });
const now = normalizeJournal([r("20260110", "83100", "지급수수료(판)", 900), r("20260110", "81100", "복리후생비(판)", 100), r("20260120", "41200", "용역매출", 0, 5000)]).lines;
const prev = normalizeJournal([r("20250110", "83100", "지급수수료(판)", 200), r("20250110", "81100", "복리후생비(판)", 150), r("20250120", "41200", "용역매출", 0, 5000)]).lines;

describe("경영 살핌 입구 buildWatch: 목록 줄 + 고른 줄 자세히(WatchRow·WatchDetail)", () => {
  const w = buildWatch({ founded: null, lines: now, prevLines: prev, year: "2026", from: 1, to: 1, remain: null, breakeven: null, scorecard: null, cash: null, today: "20261217", notes: readWatchNotes(null), projects: null, teams: null, worklog: null, ledger: null, requests: null, loans: null, minCash: null, cards: null });
  it("비용 줄: 아낄 곳(올해·작년 같은 기간 비용 합, 주의 계정이 있으면 주의), 계정별 추이·연말 예상", () => {
    expect(w.rows.map(({ why, say, ...x }) => x)).toEqual([
      { key: "sales-conc", group: "매출과 입금", label: "가장 큰 거래처의 매출 비율", now: 1, prev: 1, unit: "%", flag: "주의" },
      { key: "event-gap", group: "매출과 입금", label: "업체 지급이 고객 입금보다 많은 달", now: null, prev: null, unit: "달", flag: null },
      { key: "sales-days", group: "매출과 입금", label: "입금까지 걸린 날", now: null, prev: null, unit: "일", flag: null },
      { key: "labor", group: "사람", label: "인건비", now: 0, prev: 0, unit: "원", flag: null },
      { key: "subsidy", group: "사람", label: "정부지원금", now: 0, prev: 0, unit: "원", flag: null },
      { key: "dc", group: "사람", label: "퇴직연금(DC) 부담금", now: 0, prev: 0, unit: "원", flag: null },
      { key: "leave", group: "사람", label: "남은 연차 수당(어림)", now: null, prev: null, unit: "원", flag: null },
      { key: "proj-size", group: "일하는 방식", label: "작은 프로젝트의 수익률", now: null, prev: null, unit: "%", flag: null },
      { key: "team-gp-head", group: "일하는 방식", label: "팀 1인당 매출총이익", now: null, prev: null, unit: "원", flag: null },
      { key: "proj-costrate", group: "일하는 방식", label: "끝난 프로젝트의 장부 원가율", now: null, prev: null, unit: "%", flag: null },
      { key: "vendor-compare", group: "일하는 방식", label: "여러 거래처에 맡긴 계정", now: 0, prev: null, unit: "개", flag: null },
      { key: "work-kind", group: "일하는 방식", label: "요청·이슈 대응 비율", now: null, prev: null, unit: "%", flag: null },
      { key: "ledger-speed", group: "일하는 방식", label: "계산서를 장부에 넣기까지 걸린 날", now: null, prev: null, unit: "일", flag: null },
      { key: "pay-late", group: "일하는 방식", label: "행사 뒤에 등록한 지급 요청 비율", now: null, prev: null, unit: "%", flag: null },
      { key: "interest", group: "일하는 방식", label: "순이자(이자비용 − 이자수익)", now: 0, prev: 0, unit: "원", flag: null },
      { key: "card-repeat", group: "일하는 방식", label: "매달 결제한 카드 가맹점", now: null, prev: null, unit: "곳", flag: null },
      { key: "cost-save", group: "비용", label: "비용 합계와 늘어난 계정", now: 1000, prev: 350, unit: "원", flag: "주의" },
      { key: "cost-trend", group: "비용", label: "계정별 추이와 연말 예상", now: 1000, prev: 350, unit: "원", flag: null },
      { key: "cost-team", group: "비용", label: "팀별 비용(원가 + 판관비)", now: 1000, prev: 350, unit: "원", flag: null },
      { key: "cost-trade", group: "비용", label: "비용이 나간 거래처", now: 1, prev: 1, unit: "곳", flag: null },
      { key: "cost-monthly", group: "비용", label: "매달 비용이 나간 거래처", now: 1, prev: null, unit: "곳", flag: null },
      { key: "cost-fixed", group: "비용", label: "고정비(판관비)", now: 1000, prev: 350, unit: "원", flag: null },
      { key: "cost-breakeven", group: "비용", label: "한 달 손익분기 매출", now: null, prev: null, unit: "원", flag: null },
      { key: "gift", group: "비용", label: "경품·상품권 비용", now: null, prev: null, unit: "원", flag: null },
    ]);
  });
  it("매출 거래처 쏠림 자세히: 거래처·올해 매출·몫·누적 몫·작년 같은 기간(salesConcentration 한 값, 등급은 신용평가 집중도 기준)", () => {
    const d = w.detail("sales-conc")!;
    expect(d.cols.map((c) => c.label)).toEqual(["거래처", "올해 매출", "몫", "누적 몫", "작년 같은 기간"]);
    expect(d.rows.map((x) => x.cells)).toEqual([["거래처1", 5000, 1, 1, 5000]]);
    expect(howText(d.how)).toContain("20%");
  });
  it("쏠림 작년 칸은 거래처 코드 앞 0을 무시하고 잇는다(keys.ts tradeKey)", () => {
    const p0 = normalizeJournal([r("20250110", "83100", "지급수수료(판)", 200), r("20250120", "41200", "용역매출", 0, 4000, "001")]).lines;
    const x = buildWatch({ founded: null, lines: now, prevLines: p0, year: "2026", from: 1, to: 1, remain: null, breakeven: null, scorecard: null, cash: null, today: "20261217", notes: readWatchNotes(null), projects: null, teams: null, worklog: null, ledger: null, requests: null, loans: null, minCash: null, cards: null });
    expect(x.detail("sales-conc")!.rows[0]!.cells[4]).toBe(4000);
  });
  it("행사 대금 시차: 달별 장부 매출·원가와 현금흐름표(통장)의 고객 입금·업체 지급·본업 증감·달 말 잔액, 업체 지급이 더 많은 달 수", () => {
    const zero = () => Object.fromEntries(ITEMS.map(([k]) => [k, 0])) as Record<CashKey, number>;
    const m1 = { month: 1, op: -300, inv: 0, fin: 0, total: -300, end: 700, cash: { ...zero(), 고객: 200, 업체: -500 } };
    const cf = { year: 2026, months: [m1] } as unknown as CashStatement;
    const x = buildWatch({ founded: null, lines: now, prevLines: prev, year: "2026", from: 1, to: 1, remain: null, breakeven: null, scorecard: null, cash: cf, today: "20261217", notes: readWatchNotes(null), projects: null, teams: null, worklog: null, ledger: null, requests: null, loans: null, minCash: null, cards: null });
    expect(x.rows.find((q) => q.key === "event-gap")!.now).toBe(1);
    const d = x.detail("event-gap")!;
    expect(d.cols.map((c) => c.label)).toEqual(["달", "장부 매출", "장부 원가", "고객 입금", "업체 지급(외주·매입·경비)", "입금 − 지급", "본업 현금 증감", "달 말 통장 잔액"]);
    expect(d.rows).toEqual([{ key: "1", cells: ["1월", 5000, 0, 200, 500, -300, -300, 700], flag: "주의" }]);
    expect(d.alert!.note).toContain("업체 지급이 고객 입금보다 많은 달");
    // 다른 해의 현금흐름표는 붙이지 않는다
    const y = buildWatch({ founded: null, lines: now, prevLines: prev, year: "2026", from: 1, to: 1, remain: null, breakeven: null, scorecard: null, cash: { ...cf, year: 2025 } as CashStatement, today: "20261217", notes: readWatchNotes(null), projects: null, teams: null, worklog: null, ledger: null, requests: null, loans: null, minCash: null, cards: null });
    expect(y.rows.find((q) => q.key === "event-gap")!.now).toBeNull();
    expect(y.detail("event-gap")!.rows).toEqual([]);
  });
  it("인건비 추세: 달별 인건비(비용표 801~806)·작년 같은 달·직원 수(직원급여 받은 사원, 사원 코드 없는 급여가 있으면 모름)·1인당·매출 대비", () => {
    const e = (date: string, code: string, name: string, debit: number, credit = 0, emp = ""): RawRow => ({ ...r(date, code, name, debit, credit, "9"), nm_emp: emp });
    const a = normalizeJournal([
      e("20260125", "80200", "직원급여(판)", 600, 0, "[0001]가"), e("20260125", "80200", "직원급여(판)", 400, 0, "[0002]나"),
      e("20260225", "80200", "직원급여(판)", 900, 0, "[0001]가"), e("20260225", "80200", "직원급여(판)", 300),
      e("20260120", "41200", "용역매출", 0, 4000), e("20260220", "41200", "용역매출", 0, 6000),
    ]).lines;
    const b = normalizeJournal([e("20250125", "80200", "직원급여(판)", 500, 0, "[0001]가"), e("20250225", "80200", "직원급여(판)", 500, 0, "[0001]가"),
      e("20250120", "41200", "용역매출", 0, 5000), e("20250220", "41200", "용역매출", 0, 5000)]).lines;
    const x = buildWatch({ founded: null, lines: a, prevLines: b, year: "2026", from: 1, to: 2, remain: null, breakeven: null, scorecard: null, cash: null, today: "20261217", notes: readWatchNotes(null), projects: null, teams: null, worklog: null, ledger: null, requests: null, loans: null, minCash: null, cards: null });
    expect(x.rows.find((q) => q.key === "labor")).toMatchObject({ now: 2200, prev: 1000, flag: "주의" });
    const d = x.detail("labor")!;
    expect(d.cols.map((c) => c.label)).toEqual(["달", "인건비", "작년 같은 달", "직원 수", "작년 직원 수", "직원 1인당 급여", "매출", "매출 대비"]);
    expect(d.rows.map((q) => q.cells)).toEqual([["1월", 1000, 500, 2, 1, 500, 4000, 0.25], ["2월", 1200, 500, null, 1, null, 6000, 0.2]]);
    expect(howText(d.how)).toContain("801~806");
  });
  it("직접 넣는 칸 읽기: 꼴이 틀린 줄은 버리고 빈 값은 빈 목록", () => {
    const E = { subsidy: [], leave: [], giftAcct: [], giftStock: [] };
    expect(readWatchNotes(undefined)).toEqual(E);
    expect(readWatchNotes({ subsidy: [{ name: "고용지원", start: "202603", until: "20270228", terms: "1년 고용 유지" }, { name: 3 }, "x"] }))
      .toEqual({ ...E, subsidy: [{ name: "고용지원", start: "202603", until: "20270228", terms: "1년 고용 유지" }] });
    expect(readWatchNotes({ subsidy: [{ name: "가", start: "2026-3", until: "", terms: "" }] })).toEqual({ ...E, subsidy: [{ name: "가", start: "", until: "", terms: "" }] });
    expect(readWatchNotes({ subsidy: [{ name: "가", start: "202613", until: "20261399", terms: "" }, { name: "  ", start: "", until: "", terms: "" }] }))
      .toEqual({ ...E, subsidy: [{ name: "가", start: "", until: "", terms: "" }] });
  });
  it("직접 넣는 칸 종류마다 같은 읽기(NOTE_SPECS 한 곳): 첫 칸이 빈 줄은 버리고, 숫자는 0 이상만(아니면 null), 날은 달력에 있는 날만", () => {
    const n = readWatchNotes({
      leave: [{ dept: " 행사1팀 ", days: 12.5, asOf: "20261201" }, { dept: "관리", days: -1, asOf: "20261399" }, { dept: "", days: 3, asOf: "" }],
      giftAcct: [{ code: "84801" }, { code: " " }],
      giftStock: [{ asOf: "20261210", amount: 500000, memo: "문화상품권" }, { asOf: "x", amount: 1, memo: "" }],
    });
    expect(n.leave).toEqual([{ dept: "행사1팀", days: 12.5, asOf: "20261201" }, { dept: "관리", days: null, asOf: "" }]);
    expect(n.giftAcct).toEqual([{ code: "84801" }]);
    expect(n.giftStock).toEqual([{ asOf: "20261210", amount: 500000, memo: "문화상품권" }]);
    expect(Object.keys(NOTE_SPECS)).toEqual(["subsidy", "leave", "giftAcct", "giftStock"]);
  });
  it("정부지원금: 장부 정부지원금수익(922) 달별·작년 같은 달, 직접 넣은 조건 표(남은 날·시작 달과 지금 직원 수, 기한 안에 직원이 줄면 주의)", () => {
    const e = (date: string, code: string, name: string, debit: number, credit = 0, emp = ""): RawRow => ({ ...r(date, code, name, debit, credit, "7"), nm_emp: emp });
    const a = normalizeJournal([
      e("20260125", "80200", "직원급여(판)", 600, 0, "[0001]가"), e("20260125", "80200", "직원급여(판)", 400, 0, "[0002]나"),
      e("20260225", "80200", "직원급여(판)", 900, 0, "[0001]가"),
      e("20260130", "92200", "정부지원금수익", 0, 300), e("20260227", "92200", "정부지원금수익", 0, 200),
    ]).lines;
    const notes = readWatchNotes({ subsidy: [{ name: "고용지원", start: "202601", until: "20261231", terms: "1년 고용 유지" }, { name: "끝난 것", start: "202601", until: "20260131", terms: "" }] });
    const x = buildWatch({ founded: null, lines: a, prevLines: null, year: "2026", from: 1, to: 2, remain: null, breakeven: null, scorecard: null, cash: null, today: "20260301", notes, projects: null, teams: null, worklog: null, ledger: null, requests: null, loans: null, minCash: null, cards: null });
    expect(x.rows.find((q) => q.key === "subsidy")).toMatchObject({ now: 500, prev: null, flag: "주의" });
    const d = x.detail("subsidy")!;
    expect(d.cols.map((c) => c.label)).toEqual(["달", "받은 금액", "작년 같은 달", "직원 수"]);
    expect(d.rows.map((q) => q.cells)).toEqual([["1월", 300, null, 2], ["2월", 200, null, 1]]);
    const t = d.extra![0]!;
    expect(t.title).toBe("직접 넣은 지원금 조건");
    expect(t.cols.map((c) => c.label)).toEqual(["지원금", "받기 시작", "유지 기한", "남은 날", "조건", "시작 달 직원 수", "지금 직원 수"]);
    expect(t.rows.map((q) => [q.cells, q.flag])).toEqual([
      [["고용지원", "2026-01", "2026-12-31", 305, "1년 고용 유지", 2, 1], "주의"],
      [["끝난 것", "2026-01", "2026-01-31", -29, "", 2, 1], null],
    ]);
    // 받기 시작한 달이 장부가 덮지 않는 달이면 시작 달 직원 수는 모름(0명이 아님)·주의 없음
    const y = buildWatch({ founded: null, lines: a, prevLines: null, year: "2026", from: 1, to: 2, remain: null, breakeven: null, scorecard: null, cash: null, today: "20260301",
      notes: readWatchNotes({ subsidy: [{ name: "옛것", start: "202406", until: "20261231", terms: "" }] }), projects: null, teams: null, worklog: null, ledger: null, requests: null, loans: null, minCash: null, cards: null });
    expect(y.detail("subsidy")!.extra![0]!.rows.map((q) => [q.cells[5], q.cells[6], q.flag])).toEqual([[null, 1, null]]);
    // 작년 장부가 그 달들을 덮으면 작년 같은 달 받은 금액
    const b = normalizeJournal([e("20250130", "92200", "정부지원금수익", 0, 100), e("20250228", "10300", "보통예금", 1)]).lines;
    const z = buildWatch({ founded: null, lines: a, prevLines: b, year: "2026", from: 1, to: 2, remain: null, breakeven: null, scorecard: null, cash: null, today: "20260301", notes: readWatchNotes(null), projects: null, teams: null, worklog: null, ledger: null, requests: null, loans: null, minCash: null, cards: null });
    expect(z.rows.find((q) => q.key === "subsidy")).toMatchObject({ now: 500, prev: 100 });
    expect(z.detail("subsidy")!.rows.map((q) => q.cells[2])).toEqual([100, 0]);
  });
  it("프로젝트 규모별 수익률: 끝난 프로젝트를 매출 크기로 넷으로(projectSizeBands 한 값), 작은 묶음이 전체보다 낮으면 주의", () => {
    const pj = (id: string, rev: number, cost: number) => ({ id, name: id, teamId: "t", client: "", planRevenue: 0, planCost: 0, actualRevenue: rev, actualCost: cost, requested: 0, done: true });
    const x = buildWatch({ founded: null, lines: now, prevLines: prev, year: "2026", from: 1, to: 1, remain: null, breakeven: null, scorecard: null, cash: null, today: "20261217", notes: readWatchNotes(null),
      projects: [pj("a", 100, 90), pj("b", 200, 150), pj("c", 300, 100), pj("d", 400, 100)], teams: null, worklog: null, ledger: null, requests: null, loans: null, minCash: null, cards: null });
    expect(x.rows.find((q) => q.key === "proj-size")).toMatchObject({ now: 0.1, flag: "주의" });
    const d = x.detail("proj-size")!;
    expect(d.cols.map((c) => c.label)).toEqual(["묶음", "가장 작은 매출", "가장 큰 매출", "건수", "매출 합", "이익 합", "수익률", "적자 건수"]);
    expect(d.rows.map((q) => q.cells.slice(0, 6))).toEqual([["1(작은 쪽)", 100, 100, 1, 100, 10], ["2", 200, 200, 1, 200, 50], ["3", 300, 300, 1, 300, 200], ["4(큰 쪽)", 400, 400, 1, 400, 300], ["전체", 100, 400, 4, 1000, 560]]);
  });
  it("팀별 실행가율·장부 원가율: teamCostRates 한 값, 팀 이름은 보고 모델 팀 목록, 전체 줄", () => {
    const pj = (id: string, team: string, quote: number, exec: number, rev: number, cost: number) => ({ id, name: id, teamId: team, client: "", planRevenue: quote, planCost: exec, actualRevenue: rev, actualCost: cost, requested: 0, done: true });
    const x = buildWatch({ founded: null, lines: now, prevLines: prev, year: "2026", from: 1, to: 1, remain: null, breakeven: null, scorecard: null, cash: null, today: "20261217", notes: readWatchNotes(null),
      projects: [pj("a", "d0002", 1000, 700, 1000, 600), pj("b", "d0003", 2000, 1000, 2000, 1500), pj("c", "unknown", 0, 0, 500, 0)], teams: [{ id: "d0002", name: "기획1팀" }], worklog: null, ledger: null, requests: null, loans: null, minCash: null, cards: null });
    expect(x.rows.find((q) => q.key === "proj-costrate")).toMatchObject({ now: 2100 / 3000, flag: null });
    const d = x.detail("proj-costrate")!;
    expect(d.cols.map((c) => c.label)).toEqual(["팀", "견적 건수", "사전견적 합", "실행가 합", "실행가율", "장부 건수", "장부 매출 합", "장부 원가 합", "장부 원가율"]);
    expect(d.rows.map((q) => q.cells)).toEqual([["기획1팀", 1, 1000, 700, 0.7, 1, 1000, 600, 0.6], ["d0003", 1, 2000, 1000, 0.5, 1, 2000, 1500, 0.75], ["전체", 2, 3000, 1700, 1700 / 3000, 2, 3000, 2100, 0.7]]);
    expect(howText(d.how)).toContain("잇지 않");
    expect(howText(d.how)).toContain("1건은 제외");   // 장부 원가 없는 c
    expect(howText(d.how)).toContain("관리팀·대표 승인");
  });
  it("같은 계정 여러 거래처: 거래처 코드 있는 곳이 둘 이상인 계정, 고르면 거래처별 금액·건수·1건당·몫·작년(costWhy 한 셈)", () => {
    const more = normalizeJournal([r("20260112", "83100", "지급수수료(판)", 300, 0, "2"), r("20260113", "83100", "지급수수료(판)", 100, 0, "2"), r("20260114", "83100", "지급수수료(판)", 50, 0, "")]).lines;
    const x = buildWatch({ founded: null, lines: [...now, ...more], prevLines: prev, year: "2026", from: 1, to: 1, remain: null, breakeven: null, scorecard: null, cash: null, today: "20261217", notes: readWatchNotes(null), projects: null, teams: null, worklog: null, ledger: null, requests: null, loans: null, minCash: null, cards: null });
    expect(x.rows.find((q) => q.key === "vendor-compare")).toMatchObject({ now: 1, unit: "개" });
    const d = x.detail("vendor-compare")!;
    expect(d.cols.map((c) => c.label)).toEqual(["계정", "거래처 수", "올해", "가장 큰 거래처", "가장 큰 거래처 몫"]);
    expect(d.rows.map((q) => [q.key, q.cells])).toEqual([["83100", ["지급수수료", 2, 1300, "거래처1", 900 / 1300]]]);   // 코드 없는 50원은 견주기에서 뺌
    expect(d.pickWhy).toEqual({ hint: "계정을 누르면 거래처별 금액·건수를 봅니다.", title: "거래처별" });
    const w2 = x.detail("vendor-compare", "83100")!;
    expect(w2.why![0]!.cols.map((c) => c.label)).toEqual(["거래처", "올해", "건수", "1건당", "몫", "작년 같은 기간"]);
    expect(w2.why![0]!.rows.map((q) => q.cells)).toEqual([["거래처1", 900, 1, 900, 900 / 1300, 200], ["거래처2", 400, 2, 200, 400 / 1300, 0]]);
  });
  it("입금까지 걸린 날: 회수 성적표(scorecard) 값을 그대로, 최근 느려진 거래처는 주의", () => {
    const sc = { rows: [
      { tradeCode: "1", tradeName: "거래처1", sales: 5000, settledCount: 6, settledAmount: 5500, avgDays: 40, maxDays: 90, overRatio: 0.2, openBalance: 1000, oldestAge: 30, recentAvg: 70, slowing: true },
    ], total: { sales: 5000, settledCount: 6, settledAmount: 5500, avgDays: 40, maxDays: 90, overRatio: 0.2, openBalance: 1000, oldestAge: 30 }, noCode: 0, how: [["설명", "성적표 설명"]] as How };
    const x = buildWatch({ founded: null, lines: now, prevLines: prev, year: "2026", from: 1, to: 1, remain: null, breakeven: null, scorecard: sc, cash: null, today: "20261217", notes: readWatchNotes(null), projects: null, teams: null, worklog: null, ledger: null, requests: null, loans: null, minCash: null, cards: null });
    expect(x.rows.find((q) => q.key === "sales-days")).toEqual({ key: "sales-days", group: "매출과 입금", label: "입금까지 걸린 날", now: 40, prev: null, unit: "일", flag: "주의", say: "최근 입금이 느려진 거래처가 1곳 있습니다.", why: "거래처1입니다." });
    const d = x.detail("sales-days")!;
    expect(d.cols.map((c) => c.label)).toEqual(["거래처", "올해 매출", "다 받은 건", "평균 회수일", "가장 오래 걸린 날", "60일 넘김 비율", "남은 외상매출금", "가장 오래된 경과일", "최근 3건 평균", "최근 더 걸린 날"]);
    expect(d.rows).toEqual([{ key: "1", cells: ["거래처1", 5000, 6, 40, 90, 0.2, 1000, 30, 70, 30], flag: "주의" }]);
    expect(d.alert!.note).toContain("더 오래 걸린 거래처");
    expect(howText(d.how)).toContain("성적표 설명");
    expect(howText(d.how)).toContain("1월 1일 ~ 기준일");
  });
  it("거래처별 자세히: 거래처·올해·작년 같은 기간·늘어난 금액·쓴 달·달 평균, 매달 나간 거래처는 기간 모든 달에 비용이 있는 곳", () => {
    const d = w.detail("cost-trade")!;
    expect(d.cols.map((c) => c.label)).toEqual(["거래처", "올해", "작년 같은 기간", "늘어난 금액", "쓴 달", "달 평균"]);
    expect(d.rows.map((x) => x.cells)).toEqual([["거래처1", 1000, 350, 650, 1, 1000]]);
    // 거래처 코드 없는 줄은 표에 한 줄로 두지만 「곳」 수·매달 목록에서는 뺀다
    const nt = normalizeJournal([r("20260110", "80200", "직원급여(판)", 500, 0, "")]).lines;
    const x = buildWatch({ founded: null, lines: [...now, ...nt], prevLines: prev, year: "2026", from: 1, to: 1, remain: null, breakeven: null, scorecard: null, cash: null, today: "20261217", notes: readWatchNotes(null), projects: null, teams: null, worklog: null, ledger: null, requests: null, loans: null, minCash: null, cards: null });
    expect(x.rows.find((q) => q.key === "cost-trade")!.now).toBe(1);
    expect(x.detail("cost-trade")!.rows.map((q) => q.cells[0])).toEqual(["거래처1", "거래처 코드 없음"]);
    expect(x.detail("cost-monthly")!.rows.map((q) => q.cells[0])).toEqual(["거래처1"]);
    const m = w.detail("cost-monthly")!;
    expect(m.cols.map((c) => c.label)).toEqual(["거래처", ...["1월"], "올해", "달 평균", "작년 같은 기간"]);
    expect(m.rows.map((x) => x.cells)).toEqual([["거래처1", 1000, 1000, 1000, 350]]);
  });
  it("급여만 나간 거래처(직원 급여 묶음)는 거래처 수와 순위에서 빼고 표 아래쪽에 급여로 적는다(2026-12-29 E-43)", () => {
    // 퇴직급여는 계정이 둘(806·808)이고 직원 급여와 같은 거래처 코드로 적히기도 한다
    const pay = normalizeJournal([r("20260110", "80200", "직원급여(판)", 9000, 0, "77"), r("20260112", "80600", "퇴직급여(판)", 300, 0, "77"), r("20260112", "80800", "퇴직급여(판)", 200, 0, "77")]).lines;
    const x = buildWatch({ founded: null, lines: [...now, ...pay], prevLines: prev, year: "2026", from: 1, to: 1, remain: null, breakeven: null, scorecard: null, cash: null, today: "20261217", notes: readWatchNotes(null), projects: null, teams: null, worklog: null, ledger: null, requests: null, loans: null, minCash: null, cards: null });
    const q = (k: string) => x.rows.find((y) => y.key === k)!;
    expect(q("cost-trade")).toMatchObject({ now: 1, why: "가장 큰 곳은 거래처1, 1,000원입니다." });
    expect(q("cost-monthly").why).toBe("이 거래처들에 나간 금액은 모두 1,000원입니다.");   // 위 줄과 같은 숫자를 되풀이하지 않는다
    expect(x.detail("cost-trade")!.rows.map((y) => y.cells[0])).toEqual(["거래처1", { t: "거래처77", sub: "급여" }]);
    expect(x.detail("cost-monthly")!.rows).toHaveLength(1);
    expect(q("labor").now).toBe(9500);
    const fund = normalizeJournal([r("20260112", "80800", "퇴직급여(판)", 5000, 0, "88")]).lines;   // 퇴직급여만 나간 곳은 퇴직연금 회사라 거래처다
    expect(buildWatch({ founded: null, lines: [...now, ...fund], prevLines: prev, year: "2026", from: 1, to: 1, remain: null, breakeven: null, scorecard: null, cash: null, today: "20261217", notes: readWatchNotes(null), projects: null, teams: null, worklog: null, ledger: null, requests: null, loans: null, minCash: null, cards: null }).rows.find((y) => y.key === "cost-trade")!.now).toBe(2);
  });
  it("되돌려 받기만 한 거래처(비용이 0보다 큰 달 없음)는 쓴 달 0·달 평균 비움", () => {
    const rf = normalizeJournal([r("20260115", "83100", "지급수수료(판)", 0, 300, "9")]).lines;
    const x = buildWatch({ founded: null, lines: [...now, ...rf], prevLines: prev, year: "2026", from: 1, to: 1, remain: null, breakeven: null, scorecard: null, cash: null, today: "20261217", notes: readWatchNotes(null), projects: null, teams: null, worklog: null, ledger: null, requests: null, loans: null, minCash: null, cards: null });
    expect(x.detail("cost-trade")!.rows.find((q) => q.cells[0] === "거래처9")!.cells.slice(4)).toEqual([0, null]);
  });
  it("팀별 자세히: 팀 × 인건비·행사 원가·팀 경비, 매출 대비·평균 인원·1인당·팀 총이익(teamProfit 한 규칙)", () => {
    const d = w.detail("cost-team")!;
    expect(d.cols.map((c) => c.label)).toEqual(["팀", "매출", "인건비", "행사 원가", "팀 경비", "합계", "매출 대비", "평균 인원", "1인당", "팀 총이익"]);
    expect(d.rows.map((x) => x.cells)).toEqual([["기획1팀", 5000, 0, 0, 1000, 1000, 0.2, 0, null, 5000]]);
    expect(howText(d.how)).toContain("801~806");
  });
  it("팀별 1인당 매출총이익 자세히: 팀 × 달(그 달 팀 총이익 ÷ 그 달 직원급여 받은 사원 수), 기간·작년 같은 기간(teamProfit 한 규칙)", () => {
    const e = (date: string, code: string, name: string, debit: number, credit = 0, emp = ""): RawRow => ({ ...r(date, code, name, debit, credit, "5"), nm_emp: emp });
    const cur = normalizeJournal([
      e("20260110", "41200", "용역매출", 0, 6000), e("20260125", "80200", "직원급여(판)", 300, 0, "[0001]가"), e("20260125", "80200", "직원급여(판)", 300, 0, "[0002]나"),
      e("20260210", "41200", "용역매출", 0, 3000), e("20260210", "45100", "용역원가", 1000), e("20260225", "80200", "직원급여(판)", 300, 0, "[0001]가"),
    ]).lines;
    const old = normalizeJournal([e("20250110", "41200", "용역매출", 0, 2000), e("20250125", "80200", "직원급여(판)", 300, 0, "[0001]가"),
      e("20250210", "41200", "용역매출", 0, 2000), e("20250225", "80200", "직원급여(판)", 300, 0, "[0001]가")]).lines;
    const x = buildWatch({ founded: null, lines: cur, prevLines: old, year: "2026", from: 1, to: 2, remain: null, breakeven: null, scorecard: null, cash: null, today: "20261217", notes: readWatchNotes(null), projects: null, teams: null, worklog: null, ledger: null, requests: null, loans: null, minCash: null, cards: null });
    // 기간: 팀 총이익 8000 ÷ 평균 인원 1.5 ; 작년 4000 ÷ 1
    expect(x.rows.find((q) => q.key === "team-gp-head")).toMatchObject({ now: 8000 / 1.5, prev: 4000, unit: "원", flag: null });
    const d = x.detail("team-gp-head")!;
    expect(d.cols.map((c) => c.label)).toEqual(["팀", "1월", "2월", "기간", "평균 인원", "작년 같은 기간"]);
    expect(d.rows.map((q) => q.cells)).toEqual([["기획1팀", 3000, 2000, 8000 / 1.5, 1.5, 4000]]);
    expect(howText(d.how)).toContain("802");
  });
  it("팀별 1인당 매출총이익: 인원 0명인 팀이 있으면 그 줄은 비우고 합계도 모름(줄과 합계가 같은 규칙)", () => {
    const e = (date: string, code: string, name: string, debit: number, credit = 0, emp = "", dept = "[0002]기획1팀"): RawRow => ({ ...r(date, code, name, debit, credit, "5"), nm_emp: emp, nm_dept: dept });
    const cur = normalizeJournal([e("20260110", "41200", "용역매출", 0, 6000), e("20260125", "80200", "직원급여(판)", 300, 0, "[0001]가"),
      e("20260110", "41200", "용역매출", 0, 1000, "", "[0003]기획2팀")]).lines;
    const x = buildWatch({ founded: null, lines: cur, prevLines: null, year: "2026", from: 1, to: 1, remain: null, breakeven: null, scorecard: null, cash: null, today: "20261217", notes: readWatchNotes(null), projects: null, teams: null, worklog: null, ledger: null, requests: null, loans: null, minCash: null, cards: null });
    expect(x.rows.find((q) => q.key === "team-gp-head")!.now).toBeNull();
    expect(x.detail("team-gp-head")!.rows.map((q) => [q.cells[0], q.cells[2]])).toEqual([["기획1팀", 6000], ["기획2팀", null]]);
  });
  it("계정별 추이 자세히: 계정·달별·올해·작년 같은 기간·작년 한 해·연말 예상, 결산 남은 달 예상이 없으면 연말 예상 비움", () => {
    const d = w.detail("cost-trend")!;
    // 달 칸은 묶음 이름(part)을 가진다: 칸이 좁으면 화면이 묶음마다 탭으로 나눈다. 이름·합계 칸은 묶음이 없다.
    expect(d.cols.map((c) => c.part)).toEqual([undefined, "달마다", undefined, undefined, undefined, undefined]);
    expect(d.cols.map((c) => c.label)).toEqual(["계정", "1월", "올해", "작년 같은 기간", "작년 한 해", "연말 예상"]);
    expect(d.rows.map((x) => x.cells)).toEqual([["지급수수료", 900, 900, 200, null, null], ["복리후생비", 100, 100, 150, null, null]]);
    expect(howText(d.how)).toContain("연말 예상");
  });
  it("자세히: 계정 줄(늘어난 순)·칸 단위, 고른 계정은 거래처·팀·프로젝트별 원인 표, 계산식 설명", () => {
    const d = w.detail("cost-save", "83100")!;
    expect(d.cols.map((c) => [c.label, c.unit])).toEqual([["계정", null], ["올해", "원"], ["작년 같은 기간", "원"], ["늘어난 금액", "원"], ["늘어난 비율", "%"], ["매출 대비(올해)", "%"], ["매출 대비(작년)", "%"]]);
    expect(d.rows.map((x) => [x.key, x.cells[0], x.cells[3], x.flag])).toEqual([["83100", "지급수수료", 700, "주의"], ["81100", "복리후생비", -50, null]]);
    expect(d.why!.map((t) => t.by)).toEqual(["거래처", "팀", "프로젝트"]);
    expect(d.why![0]!.rows.map((x) => x.cells)).toEqual([["거래처1", 900, 200, 700]]);
    expect(howText(d.how)).toContain("1월");
    expect(w.detail("cost-save")!.why).toBeUndefined();   // 계정을 고르기 전엔 원인 표 없음
    expect(w.detail("없는 줄")).toBeNull();
  });
  // ⑤ 고정·변동: 손익분기와 같은 규칙(고정비 = 판관비 전부, 변동비 = 원가). 손익분기는 대표 월간·본인 확인표가 낸 값(breakeven)을 그대로 받는다.
  it("고정·변동 자세히: 고정비·변동비·영업외비용 달별(비용표 묶음 값), 올해·작년 같은 기간·매출 대비", () => {
    const d = w.detail("cost-fixed")!;
    expect(d.cols.map((c) => c.label)).toEqual(["구분", "1월", "올해", "작년 같은 기간", "매출 대비(올해)"]);
    expect(d.rows.map((x) => x.cells)).toEqual([["고정비(판관비)", 1000, 1000, 350, 0.2], ["변동비(원가)", 0, 0, 0, 0], ["영업외비용", 0, 0, 0, 0]]);
    expect(howText(d.how)).toContain("손익분기");
  });
  it("손익분기: 계산한 값을 그대로(한 달 고정비·매출총이익률·손익분기 매출·올해 달 평균 매출·차이), 못 내면 까닭", () => {
    const M = (mo: number) => ({ month: `2026-0${mo}`, revenue: 1000, cost: 600, sga: 300, complete: true });
    const be = breakeven([M(1), M(2), M(3)], "2026");
    const x = buildWatch({ founded: null, lines: now, prevLines: prev, year: "2026", from: 1, to: 1, remain: null, breakeven: be, scorecard: null, cash: null, today: "20261217", notes: readWatchNotes(null), projects: null, teams: null, worklog: null, ledger: null, requests: null, loans: null, minCash: null, cards: null });
    expect(x.rows.find((r) => r.key === "cost-breakeven")!.now).toBe(750);
    const d = x.detail("cost-breakeven")!;
    expect(d.cols.map((c) => [c.label, c.unit])).toEqual([["한 달 고정비", "원"], ["매출총이익률", "%"], ["손익분기 매출", "원"], ["올해 달 평균 매출", "원"], ["차이", "원"]]);
    expect(d.rows.map((r) => r.cells)).toEqual([[300, be.grossMargin, 750, 1000, 250]]);
    expect(d.how).toEqual(be.how);
    expect(w.detail("cost-breakeven")!.rows).toEqual([]);
    // 올해 다 들어온 달이 없어 작년 이익률을 쓰면(1·2월) 칸 이름에 그 해를 적는다
    const last = breakeven([M(1), M(2), M(3)], "2027");
    const y = buildWatch({ founded: null, lines: now, prevLines: prev, year: "2027", from: 1, to: 1, remain: null, breakeven: last, scorecard: null, cash: null, today: "20270117", notes: readWatchNotes(null), projects: null, teams: null, worklog: null, ledger: null, requests: null, loans: null, minCash: null, cards: null });
    expect(y.detail("cost-breakeven")!.cols[1]!.label).toBe("매출총이익률(2026년)");
  });
  it("업무일지 구분별 몫(운영 효율 마): 올해·작년 같은 달, 달별 표", () => {
    const E = (id: string, date: string, kind?: "이슈" | "개선") => ({ id, date, area: "자금·지급" as const, text: id, qty: [], createdAt: "2026-01-01T00:00:00Z", updatedAt: "2026-01-01T00:00:00Z", ...(kind ? { kind } : {}) });
    const wl = { ...emptyWorklog(), entries: [E("a", "2026-01-05"), E("b", "2026-01-06", "이슈"), E("c", "2026-01-07", "개선"), E("d", "2026-01-08", "이슈"), E("p", "2025-01-08", "이슈"), E("q", "2025-01-09")] };
    const x = buildWatch({ founded: null, lines: now, prevLines: prev, year: "2026", from: 1, to: 1, remain: null, breakeven: null, scorecard: null, cash: null, today: "20261217", notes: readWatchNotes(null), projects: null, teams: null, worklog: wl, ledger: null, requests: null, loans: null, minCash: null, cards: null });
    expect(x.rows.find((q) => q.key === "work-kind")).toMatchObject({ now: 0.5, prev: 0.5, unit: "%" });
    const d = x.detail("work-kind")!;
    expect(d.cols.map((c) => c.label)).toEqual(["달", "정기 업무", "요청·이슈 대응", "개선", "계", "요청·이슈 몫", "재작업", "할 일 처리 소요일(중앙값)"]);
    expect(d.rows[0]!.cells).toEqual(["1월", 1, 2, 1, 4, 0.5, 0, null]);
  });
  it("업무일지 작년 칸: 작년 첫 달부터 일지를 쓰지 않았으면 비움(그 달들을 다 덮을 때만)", () => {
    const E = (id: string, date: string, kind?: "이슈") => ({ id, date, area: "자금·지급" as const, text: id, qty: [], createdAt: "2026-01-01T00:00:00Z", updatedAt: "2026-01-01T00:00:00Z", ...(kind ? { kind } : {}) });
    const wl = { ...emptyWorklog(), entries: [E("a", "2026-01-05", "이슈"), E("p", "2025-02-08", "이슈")] };
    const x = buildWatch({ founded: null, lines: now, prevLines: prev, year: "2026", from: 1, to: 2, remain: null, breakeven: null, scorecard: null, cash: null, today: "20261217", notes: readWatchNotes(null), projects: null, teams: null, worklog: wl, ledger: null, requests: null, loans: null, minCash: null, cards: null });
    expect(x.rows.find((q) => q.key === "work-kind")).toMatchObject({ now: 1, prev: null });
    expect(howText(x.detail("work-kind")!.how)).toContain("작년 칸 비움");
  });
  it("장부 정리 속도(운영 효율 바): 업무 보고와 같은 입력 소요일(inputLag)·카드 사용 달 안 입력·고친·지운 전표", () => {
    const row = (date: string, no: string, ins: string, ex: string) => ({ da_date: date, no_acct: no, dt_insert: ins, nm_yuh: "매입전표", no_exter2: ex });
    const lg = ledgerFrom([row("20260105", "1", "2026-01-08T09:00:00", "86"), row("20260110", "2", "2026-01-20T09:00:00", "88"), row("20260111", "3", "2026-02-15T09:00:00", "88"),
      row("20250105", "9", "2025-01-15T09:00:00", "86")] as never, "2026-03-05T01:00:00Z");
    const wl = { ...emptyWorklog(), ledgerEdits: [{ at: "2026-01-20T01:00:00Z", changed: [{ key: "k", was: "a", now: "b" }], removed: [{ key: "r", was: "c" }] }, { at: "2026-01-31T16:00:00Z", changed: [{ key: "k2", was: "a", now: "b" }], removed: [] }] };   // 둘째는 서울 2월 1일
    const x = buildWatch({ founded: null, lines: now, prevLines: prev, year: "2026", from: 1, to: 2, remain: null, breakeven: null, scorecard: null, cash: null, today: "20261217", notes: readWatchNotes(null), projects: null, teams: null, worklog: wl, ledger: lg, requests: null, loans: null, minCash: null, cards: null });
    expect(x.rows.find((q) => q.key === "ledger-speed")).toMatchObject({ now: 3, prev: 10, unit: "일" });
    const d = x.detail("ledger-speed")!;
    expect(d.cols.map((c) => c.label)).toEqual(["달", "계산서 입력 소요일", "카드 입력 소요일", "카드 전표", "그 달 안에 넣은 카드", "고친 전표", "지운 전표"]);
    expect(d.rows.map((q) => q.cells)).toEqual([["1월", 3, 23, 2, 1, 1, 1], ["2월", null, null, 0, 0, 1, 0]]);
    // 오늘(12월)이 아니라 장부 받은 날 기준: 2월 말에 받은 장부로는 1월 전표가 다 들어왔는지 모름 → 비움(사용자 카드 2026-12-23).
    const y = buildWatch({ founded: null, lines: now, prevLines: prev, year: "2026", from: 1, to: 2, remain: null, breakeven: null, scorecard: null, cash: null, today: "20261217", notes: readWatchNotes(null), projects: null, teams: null, worklog: wl, ledger: { ...lg, asOf: "2026-02-28" }, requests: null, loans: null, minCash: null, cards: null });
    expect(y.detail("ledger-speed")!.rows.map((q) => q.cells.slice(1, 3))).toEqual([[null, null], [null, null]]);
  });
  it("지급 요청 늦게 들어옴(운영 효율 사): 등록 달별 행사일 아는 요청·행사 뒤 등록·몫·가장 늦은 날수, 달을 고르면 그 달 행사 뒤 요청", () => {
    const R = (id: string, code: string, reg: string, event: string, days: number, amount: number | null = 100) => ({ id, code, amount, reg, event, days });
    const reqs = [R("pay:n1", "A", "20260110", "20260101", 9), R("pay:n2", "B", "20260115", "20260120", -5), R("pay:n3", "C", "20260203", "20260101", 33, null),
      R("pay:n4", "A", "20250110", "20250101", 9), R("pay:n6", "A", "20260120", "20260120", 0), R("pay:n5", "A", "20260301", "20260101", 59)];
    const x = buildWatch({ founded: null, lines: now, prevLines: prev, year: "2026", from: 1, to: 2, remain: null, breakeven: null, scorecard: null, cash: null, today: "20261217", notes: readWatchNotes(null), projects: null, teams: null, worklog: null, ledger: null, requests: reqs, loans: null, minCash: null, cards: null });
    expect(x.rows.find((q) => q.key === "pay-late")).toMatchObject({ now: 2 / 4, prev: null, unit: "%" });
    const d = x.detail("pay-late")!;
    expect(d.cols.map((c) => c.label)).toEqual(["등록한 달", "행사일 아는 요청", "행사 뒤 등록", "몫", "행사 뒤 가장 늦은 날수"]);
    expect(d.rows.map((q) => q.cells)).toEqual([["1월", 3, 1, 1 / 3, 9], ["2월", 1, 1, 1, 33]]);
    const p = x.detail("pay-late", "2")!;
    expect(p.why![0]!.rows.map((q) => q.cells)).toEqual([["#n3", "C", "2026-01-01", "2026-02-03", 33, null]]);
  });
  it("쉬고 있는 현금과 이자(운영 효율 아): 달별 이자비용·이자수익(장부 손익 합 한 곳)·달 말 통장 잔액·최소 보유현금 넘는 잔액, 차입금 표", () => {
    const a = normalizeJournal([...["20260110", "20260210"].map((d) => r(d, "93100", "이자비용", 300)), r("20260215", "90100", "이자수익", 0, 50), r("20260110", "83100", "지급수수료(판)", 900)]).lines;
    const b = normalizeJournal([r("20250110", "93100", "이자비용", 100), r("20250210", "83100", "지급수수료(판)", 10)]).lines;
    const months = [1, 2].map((m) => ({ month: m, op: 0, inv: 0, fin: 0, total: 0, end: m * 1000, cash: Object.fromEntries(ITEMS.map((k) => [k, 0])) as Record<CashKey, number> }));
    const cf = { year: 2026, months } as unknown as CashStatement;
    const loans = [{ key: "7", name: "은행가", balance: 5000, due: "2027-03-01", expired: false, kind: "", interest: 600 }];
    const x = buildWatch({ founded: null, lines: a, prevLines: b, year: "2026", from: 1, to: 2, remain: null, breakeven: null, scorecard: null, cash: cf, today: "20261217", notes: readWatchNotes(null), projects: null, teams: null, worklog: null, ledger: null, requests: null, loans, minCash: 1500, cards: null });
    expect(x.rows.find((q) => q.key === "interest")).toMatchObject({ now: 550, prev: 100, unit: "원" });
    const d = x.detail("interest")!;
    expect(d.cols.map((c) => c.label)).toEqual(["달", "이자비용", "이자수익", "순이자", "작년 같은 달 순이자", "달 말 통장 잔액", "최소 보유현금 넘는 잔액"]);
    expect(d.rows.map((q) => q.cells)).toEqual([["1월", 300, 0, 300, 100, 1000, 0], ["2월", 300, 50, 250, 0, 2000, 500]]);
    expect(d.extra![0]!.title).toBe("차입금(차입처별)");
    expect(d.extra![0]!.rows.map((q) => q.cells)).toEqual([["은행가", 5000, 600, "2027-03-01"]]);
    const y = buildWatch({ founded: null, lines: a, prevLines: b, year: "2026", from: 1, to: 2, remain: null, breakeven: null, scorecard: null, cash: cf, today: "20261217", notes: readWatchNotes(null), projects: null, teams: null, worklog: null, ledger: null, requests: null, loans: null, minCash: null, cards: null });
    expect(y.detail("interest")!.rows[1]!.cells[6]).toBeNull();
  });
  it("반복 카드 결제(운영 효율 자): 고른 달마다 쓴 가맹점(가맹점 거래처코드) 수, 자세히는 가맹점별 합·한 달 평균, 고르면 달별", () => {
    const U = (date: string, shop: string, amount: number, acctName = "지급수수료") => ({ date, card: "9", shop, shopName: `가맹${shop}`, acct: "83100", acctName, state: "2", amount, cost: false });
    const cards = [U("20260105", "1", 100), U("20260203", "1", 100), U("20260210", "1", 20, "소모품비"), U("20260107", "2", 50), U("20260115", "", 70), U("20260215", "", 70), U("20251205", "2", 50), U("20260301", "2", 50)];
    const x = buildWatch({ founded: null, lines: now, prevLines: prev, year: "2026", from: 1, to: 2, remain: null, breakeven: null, scorecard: null, cash: null, today: "20261217", notes: readWatchNotes(null), projects: null, teams: null, worklog: null, ledger: null, requests: null, loans: null, minCash: null, cards });
    expect(x.rows.find((q) => q.key === "card-repeat")).toMatchObject({ now: 1, unit: "곳" });
    const d = x.detail("card-repeat")!;
    expect(d.cols.map((c) => c.label)).toEqual(["가맹점", "최근 계정", "쓴 달", "건수", "기간 합", "한 달 평균"]);
    expect(d.rows.map((q) => q.cells)).toEqual([["가맹1", "소모품비", 2, 3, 220, 110]]);
    expect(x.detail("card-repeat", "1")!.why![0]!.rows.map((q) => q.cells)).toEqual([["1월", 1, 100], ["2월", 2, 120]]);
  });
  it("반복 카드 결제 「매달」은 「매달 나간 거래처」와 같은 뜻: 그 달 결제 합이 0보다 큰 달만(취소만 있거나 결제+취소로 0인 달은 안 씀)", () => {
    const U = (date: string, shop: string, amount: number) => ({ date, card: "9", shop, shopName: `가맹${shop}`, acct: "83100", acctName: "지급수수료", state: "2", amount, cost: false });
    const cards = [U("20260105", "1", 100), U("20260203", "1", -100), U("20260106", "2", 50), U("20260207", "2", 30), U("20260208", "2", -30), U("20260109", "3", 10), U("20260209", "3", 10)];
    const x = buildWatch({ founded: null, lines: now, prevLines: prev, year: "2026", from: 1, to: 2, remain: null, breakeven: null, scorecard: null, cash: null, today: "20261217", notes: readWatchNotes(null), projects: null, teams: null, worklog: null, ledger: null, requests: null, loans: null, minCash: null, cards });
    expect(x.detail("card-repeat")!.rows.map((q) => q.key)).toEqual(["3"]);
    expect(buildWatch({ founded: null, lines: now, prevLines: prev, year: "2026", from: 1, to: 2, remain: null, breakeven: null, scorecard: null, cash: null, today: "20261217", notes: readWatchNotes(null), projects: null, teams: null, worklog: null, ledger: null, requests: null, loans: null, minCash: null, cards: [] }).rows.find((q) => q.key === "card-repeat")!.now).toBe(0);
  });
  describe("퇴직연금(DC)·연차·경품 상품권(살필 항목 5·10, 사용자 카드 2026-12-17)", () => {
    const base = { breakeven: null, scorecard: null, cash: null, projects: null, teams: null, worklog: null, ledger: null, requests: null, loans: null, minCash: null, cards: null, remain: null };
    const e = (date: string, code: string, name: string, debit: number, emp = ""): RawRow => ({ ...r(date, code, name, debit, 0, "9"), nm_emp: emp });
    const a = normalizeJournal([
      e("20260125", "80200", "직원급여(판)", 600, "[0001]가"), e("20260125", "80200", "직원급여(판)", 400, "[0002]나"),
      e("20261225", "80200", "직원급여(판)", 200, "[0001]가"), e("20261231", "80600", "퇴직급여(판)", 50),
      e("20260310", "84801", "행사진행비_상품권", 300), e("20260410", "84802", "행사진행비_경품", 70),
    ]).lines;
    // 작년 장부가 1~12월을 다 덮어야 작년 칸을 낸다(coversMonths) — 달마다 한 줄씩.
    const b = normalizeJournal([e("20251231", "80600", "퇴직급여(판)", 90), e("20250310", "84801", "행사진행비_상품권", 100),
      ...Array.from({ length: 12 }, (_, k) => e(`2025${String(k + 1).padStart(2, "0")}05`, "81100", "복리후생비(판)", 1))]).lines;
    it("DC 부담금: 한 해에 한 번 — 1~12월을 보고 그 해가 끝났을 때만 퇴직급여(806)가 직원 급여(802~805)의 12분의 1보다 적으면 주의", () => {
      const x = buildWatch({ founded: null, ...base, lines: a, prevLines: b, year: "2026", from: 1, to: 12, today: "20270105", notes: readWatchNotes(null) });
      expect(x.rows.find((q) => q.key === "dc")).toMatchObject({ now: 50, prev: 90, flag: "주의" });
      const d = x.detail("dc")!;
      expect(d.cols.map((c) => c.label)).toEqual(["달", "직원 급여(802~805)", "퇴직급여(806·808)", "급여의 12분의 1", "작년 같은 달 퇴직급여"]);
      expect(d.rows[0]!.cells).toEqual(["1월", 1000, 0, Math.round(1000 / 12), 0]);
      expect(d.rows.at(-1)).toEqual({ key: "total", cells: ["기간", 1200, 50, 100, 90], flag: "주의" });
      expect(d.alert!.note).toContain("12분의 1보다 적습니다"); expect(x.rows.find((q) => q.key === "dc")!.why).toBe("50원 모자랍니다.");
      // 아직 해가 안 끝났거나 1~12월을 다 보지 않으면 주의 없음(연말에 내므로)
      expect(buildWatch({ founded: null, ...base, lines: a, prevLines: b, year: "2026", from: 1, to: 12, today: "20261217", notes: readWatchNotes(null) }).rows.find((q) => q.key === "dc")!.flag).toBeNull();
      expect(buildWatch({ founded: null, ...base, lines: a, prevLines: b, year: "2026", from: 2, to: 12, today: "20270105", notes: readWatchNotes(null) }).rows.find((q) => q.key === "dc")!.flag).toBeNull();
    });
    it("연차: 직접 넣은 부서별 남은 일수 × 1일 임금 어림(기간 끝 달 직원 1인당 급여 ÷ 209시간 × 8시간), 1인당 급여를 모르면 비움", () => {
      const notes = readWatchNotes({ leave: [{ dept: "행사1팀", days: 10, asOf: "20260131" }, { dept: "관리", days: null, asOf: "" }] });
      const x = buildWatch({ founded: null, ...base, lines: a, prevLines: b, year: "2026", from: 1, to: 1, today: "20260205", notes });
      const day = 500 / 209 * 8;
      expect(x.rows.find((q) => q.key === "leave")).toMatchObject({ now: Math.round(10 * day), unit: "원", flag: null });
      const d = x.detail("leave")!;
      expect(d.cols.map((c) => c.label)).toEqual(["부서", "남은 연차", "기준일", "1일 임금(어림)", "미사용 수당(어림)"]);
      expect(d.rows.map((q) => q.cells)).toEqual([["행사1팀", 10, "2026-01-31", Math.round(day), Math.round(10 * day)], ["관리", null, null, Math.round(day), null]]);
      expect(d.notes).toEqual([{ kind: "leave" }]);
      expect(buildWatch({ founded: null, ...base, lines: a, prevLines: b, year: "2026", from: 2, to: 2, today: "20260305", notes }).rows.find((q) => q.key === "leave")!.now).toBeNull();
    });
    it("경품·상품권: 고른 계정(비용표 세목 코드)만 달별·작년 같은 기간, 보기는 장부 비용 세목, 남은 상품권은 직접 넣은 표", () => {
      const notes = readWatchNotes({ giftAcct: [{ code: "84801" }], giftStock: [{ asOf: "20260430", amount: 500, memo: "문화상품권" }] });
      const x = buildWatch({ founded: null, ...base, lines: a, prevLines: b, year: "2026", from: 3, to: 4, today: "20260505", notes });
      expect(x.rows.find((q) => q.key === "gift")).toMatchObject({ now: 300, prev: 100 });
      const d = x.detail("gift")!;
      expect(d.cols.map((c) => c.label)).toEqual(["계정", "3월", "4월", "기간", "작년 같은 기간"]);
      expect(d.rows.map((q) => q.cells)).toEqual([["행사진행비 · 상품권", 300, 0, 300, 100]]);
      expect(d.notes![0]!.kind).toBe("giftAcct");
      expect(d.notes![0]!.options!.map((o) => o.value)).toEqual(expect.arrayContaining(["84801", "84802"]));
      expect(d.notes![1]).toEqual({ kind: "giftStock" });
      expect(d.extra![0]!.rows.map((q) => q.cells)).toEqual([["2026-04-30", 500, "문화상품권"]]);
      // 고른 계정이 없으면 비움
      expect(buildWatch({ founded: null, ...base, lines: a, prevLines: b, year: "2026", from: 3, to: 4, today: "20260505", notes: readWatchNotes(null) }).rows.find((q) => q.key === "gift")!.now).toBeNull();
    });
  });
});

describe("경영 살핌 기준 월과 전년 거래처", () => {
  const input = { prevLines: null, year: "2026", from: 1, to: 1, remain: null, breakeven: null, scorecard: null, cash: null, today: "20260301", notes: readWatchNotes(null), projects: null, teams: null, worklog: null, ledger: null, requests: null, loans: null, minCash: null, cards: null };
  it("급여 입력 전이나 과거 달로 조회해도 마지막 급여 월과 감소 경고가 유지된다", () => {
    const pay = (date: string, code: string) => ({ ...r(date, "80200", "직원급여", 100), nm_emp: "[" + code + "]가상" });
    const lines = normalizeJournal([pay("20260125", "1"), pay("20260125", "2"), pay("20260225", "1")]).lines;
    const notes = readWatchNotes({ subsidy: [{ name: "고용지원", start: "202601", until: "20261231", terms: "" }] });
    for (const to of [1, 2, 3]) {
      const x = buildWatch({ founded: null, ...input, lines, notes, to });
      expect(x.rows.find((q) => q.key === "subsidy")!.flag).toBe("주의");
      expect(x.detail("subsidy")!.extra![0]!.rows[0]!.cells[6]).toBe(1);
      expect(howText(x.detail("subsidy")!.how)).toContain("2026-02");
    }
  });
  it("작년에만 비용이 있는 거래처도 상세에 남겨 올해와 작년 증감을 대조한다", () => {
    const fee = (y: string, c: string) => normalizeJournal([r(y + "0110", "83100", "수수료", 100, 0, c)]).lines;
    const x = buildWatch({ founded: null, ...input, lines: fee("2026", "1"), prevLines: fee("2025", "2") });
    expect(x.rows.find((q) => q.key === "cost-trade")).toMatchObject({ now: 1, prev: 1 });
    expect(x.detail("cost-trade")!.rows.map((q) => q.cells)).toEqual([["거래처1", 100, 0, 100, 1, 100], ["거래처2", 0, 100, -100, 0, null]]);
    expect(x.detail("cost-monthly")!.rows.map((q) => q.cells[0])).toEqual(["거래처1"]);
  });
});

describe("작년 중간에 세운 회사(2025-02-01 설립, 1월 전표 없음)", () => {
  const books = (y: string, from: number, v: number) => normalizeJournal(Array.from({ length: 13 - from }, (_, k) => String(from + k).padStart(2, "0")).flatMap((m) => [
    r(`${y}${m}10`, "83100", "지급수수료(판)", v), r(`${y}${m}15`, "80200", "직원급여(판)", v), r(`${y}${m}20`, "41200", "용역매출", 0, v * 10)])).lines;
  const input = { lines: books("2026", 1, 200), prevLines: books("2025", 2, 100), year: "2026", from: 1, to: 11, remain: null, breakeven: null, scorecard: null, cash: null, today: "20261217", notes: readWatchNotes(null), projects: null, teams: null, worklog: null, ledger: null, requests: null, loans: null, minCash: null, cards: null };
  const prevOfRow = (w: ReturnType<typeof buildWatch>, key: string) => w.rows.find((x) => x.key === key)!.prev;
  it("설립일을 알면 작년 칸이 나온다: 아낄 곳·계정별 추이(작년 같은 기간·작년 한 해)·원인 표", () => {
    const w = buildWatch({ ...input, founded: "20250201" });
    expect(prevOfRow(w, "cost-save")).toBe(2000);   // 두 계정 × 2~11월
    const t = w.detail("cost-trend", "83100")!, row = t.rows.find((x) => x.key === "83100")!;
    const at = (label: string) => row.cells[t.cols.findIndex((c) => c.label === label)];
    expect([at("작년 같은 기간"), at("작년 한 해")]).toEqual([1000, 1100]);
    expect(w.detail("cost-save", "83100")!.why![0]!.rows[0]!.cells).toEqual(["거래처1", 2200, 1000, 1200]);
  });
  it("작년 칸이 있는 표는 작년이 몇 월부터의 금액인지 표 바로 위에 알린다(설립 전 달이 기간에 들 때만)", () => {
    const w = buildWatch({ ...input, founded: "20250201" }), note = "회사를 2025년 2월에 세워 작년 금액은 2월부터입니다.";
    for (const k of ["cost-save", "cost-trend", "cost-trade", "cost-monthly", "cost-fixed", "labor"]) expect(w.detail(k)!.caution, k).toBe(note);
    expect(w.detail("cost-breakeven")!.caution).toBeUndefined();   // 작년 칸 없는 표
    expect(buildWatch({ ...input, from: 2, founded: "20250201" }).detail("cost-save")!.caution).toBeUndefined();
    expect(buildWatch({ ...input, founded: null }).detail("cost-save")!.caution).toBeUndefined();
  });
  it("「주의」는 두 해에 다 있는 달끼리 견줘 붙인다: 매달 똑같이 쓴 비용은 작년이 한 달 짧아도 주의 아님", () => {
    const flat = (y: string, from: number, sales: (m: number) => number, v = 100) => normalizeJournal(Array.from({ length: 12 - from }, (_, k) => from + k).flatMap((m) => ((mm) => [
      r(`${y}${mm}10`, "83100", "지급수수료(판)", v), r(`${y}${mm}15`, "80200", "직원급여(판)", v), r(`${y}${mm}20`, "41200", "용역매출", 0, sales(m))])(String(m).padStart(2, "0")))).lines;
    const flags = (v: number) => { const w = buildWatch({ ...input, lines: flat("2026", 1, (m) => (m === 1 ? 200 : 1000), v), prevLines: flat("2025", 2, () => 1000), founded: "20250201" });
      return ["cost-save", "labor"].map((k) => w.rows.find((x) => x.key === k)!.flag); };
    expect(flags(100)).toEqual([null, null]);
    expect(flags(110)).toEqual(["주의", "주의"]);
  });
  it("업무일지 작년 칸도 설립한 달부터 일지가 있으면 나온다", () => {
    const e = (date: string) => ({ id: date, date, kind: "이슈" as const, area: "자금·지급" as const, text: date, qty: [], createdAt: "2026-01-01T00:00:00Z", updatedAt: "2026-01-01T00:00:00Z" });
    const worklog = { ...emptyWorklog(), entries: [e("2025-02-03"), e("2026-03-03")] };
    expect(prevOfRow(buildWatch({ ...input, worklog, founded: "20250201" }), "work-kind")).not.toBeNull();
    expect(prevOfRow(buildWatch({ ...input, worklog, founded: null }), "work-kind")).toBeNull();
  });
  it("설립일을 몰라 비운 때는 어디에 답하면 채워지는지 알린다", () => {
    expect(howText(buildWatch({ ...input, founded: null }).detail("cost-save")!.how)).toContain("결산·세금의 설립일");
    expect(howText(buildWatch({ ...input, prevLines: null, founded: "20250201" }).detail("cost-save")!.how)).not.toContain("설립일");
  });
  it("팀 1인당 매출총이익의 작년 인원은 회사가 있던 달로만 평균 낸다", () => {
    const team = (ls: typeof input.lines) => ls.map((l) => ({ ...l, deptCode: "0001", deptName: "행사1팀", ...(l.account === "80200" ? { empCode: "1", empName: "가" } : {}) }));
    const w = buildWatch({ ...input, lines: team(input.lines), prevLines: team(input.prevLines), founded: "20250201" });
    expect(prevOfRow(w, "team-gp-head")).toBe(10000);   // 매출 1,000 × 10달 ÷ 1명
  });
  it("설립일을 모르면 예전처럼 비운다(빠진 자료와 가를 수 없음)", () => {
    expect(prevOfRow(buildWatch({ ...input, founded: null }), "cost-save")).toBeNull();
  });
});

describe("재작년 같은 기간(사용자 카드 2026-12-27: 칸을 하나 더, 「주의」는 작년 기준 그대로)", () => {
  // 해마다 금액이 다른 같은 꼴의 장부. k = 배율.
  const book = (y: string, k: number, from = 1) => normalizeJournal(Array.from({ length: 13 - from }, (_, x) => String(from + x).padStart(2, "0")).flatMap((m) => [
    { ...r(`${y}${m}05`, "80200", "직원급여(판)", 100 * k, 0, "9"), nm_emp: "[0001]가" }, r(`${y}${m}06`, "80600", "퇴직급여(판)", 9 * k, 0, "9"), r(`${y}${m}07`, "84801", "행사진행비_상품권", 7 * k, 0, "2"),
    r(`${y}${m}08`, "45500", "외주용역비(도)", 300 * k, 0, "3"), r(`${y}${m}09`, "83100", "지급수수료(판)", 20 * k), r(`${y}${m}10`, "83100", "지급수수료(판)", 30, 0, `${14 + k}`),
    r(`${y}${m}11`, "93100", "이자비용", 3 * k), r(`${y}${m}12`, "92200", "정부지원금수익", 0, 11 * k), r(`${y}${m}20`, "41200", "용역매출", 0, 1000 * k, "8"), r(`${y}${m}21`, "41200", "용역매출", 0, 400, "7")])).lines;
  const Y = { a: book("2027", 5), b: book("2026", 3), c: book("2025", 2) };
  const lag = (y: string, days: number, at: string) => ({ at, rows: [{ da_date: `${y}0301`, no_acct: "1", dt_insert: `${y}-03-${String(1 + days).padStart(2, "0")} 10:00:00`, no_exter2: "86", nm_yuh: "매입매출전표", nm_gubun_bungae: "차변", nm_acctit: "지급수수료", mn_bungae1: 1, mn_bungae2: 0 }] });
  const L7 = lag("2027", 2, "2027-05-02T00:00:00Z"), L6 = lag("2026", 4, "2027-01-20T00:00:00Z"), L5 = lag("2025", 9, "2027-01-20T00:00:00Z");
  const e = (date: string, kind: "이슈" | "정기" = "이슈") => ({ id: date, date, kind, area: "자금·지급" as const, text: date, qty: [], createdAt: "2026-01-01T00:00:00Z", updatedAt: "2026-01-01T00:00:00Z" });
  const worklog = { ...emptyWorklog(), entries: [e("2025-01-03"), e("2025-03-03", "정기"), e("2026-03-03", "정기"), e("2027-03-03")] };
  const input = { from: 1, to: 11, founded: null, remain: null, breakeven: null, scorecard: null, cash: null, notes: readWatchNotes({ giftAcct: [{ code: "84801" }] }), projects: null, teams: null, requests: null, loans: null, minCash: null, cards: null, worklog };
  const w = buildWatch({ ...input, year: "2027", today: "20271215", lines: Y.a, prevLines: Y.b, prev2Lines: Y.c, ledger: ledgerFrom(L7.rows, L7.at, L6, L5) });
  const past = buildWatch({ ...input, year: "2026", today: "20271215", lines: Y.b, prevLines: Y.c, ledger: ledgerFrom(L6.rows, L6.at, L5) });
  const WITH = ["sales-conc", "labor", "subsidy", "dc", "team-gp-head", "work-kind", "ledger-speed", "interest", "cost-save", "cost-trend", "cost-team", "cost-trade", "cost-fixed", "gift"];
  it("작년과 견주는 항목마다 재작년 값이 있고, 한 해 앞서 본 화면의 작년 값과 같다", () => {
    expect(w.rows.filter((x) => x.prev !== null).map((x) => x.key)).toEqual(WITH);
    expect(w.rows.filter((x) => x.prev2 != null).map((x) => x.key)).toEqual(WITH);
    for (const k of WITH) expect(w.rows.find((x) => x.key === k)!.prev2, k).toBe(past.rows.find((x) => x.key === k)!.prev);
  });
  it("자세히 표도 작년 칸마다 재작년 칸이 바로 뒤에 있고, 줄마다 칸 수가 머리글과 같고, 값은 한 해 앞서 본 작년 칸과 같다", () => {
    for (const k of w.rows.map((x) => x.key)) for (const pick of [undefined, "83100"]) {
      const d = w.detail(k, pick), q = past.detail(k, pick);
      if (!d) continue;
      for (const [n, t] of [d, ...(d.why ?? []), ...(d.extra ?? [])].entries()) {
        const old = [q!, ...(q!.why ?? []), ...(q!.extra ?? [])][n]!, last = t.cols.map((c) => c.label).filter((l) => /작년/.test(l) && !/재작년/.test(l));
        expect(t.cols.map((c) => c.label).filter((l) => /재작년/.test(l)), k).toEqual(last.map((l) => l.replace("작년", "재작년")));
        for (const x of t.rows) expect(x.cells.length, k).toBe(t.cols.length);
        for (const l of last) {
          const at = t.cols.findIndex((c) => c.label === l), was = old.cols.findIndex((c) => c.label === l);
          expect(t.cols[at + 1]!.label, k).toBe(l.replace("작년", "재작년"));
          for (const x of t.rows) { const o = old.rows.find((y) => y.key.slice(-2) === x.key.slice(-2) && y.cells[0] === x.cells[0]); if (o) expect(x.cells[at + 1], `${k} ${l}`).toBe(o.cells[was]); }
        }
      }
    }
  });
  it("「주의」·까닭·지금·작년은 재작년 장부가 있든 없든 같다", () => {
    const no = buildWatch({ ...input, year: "2027", today: "20271215", lines: Y.a, prevLines: Y.b, ledger: ledgerFrom(L7.rows, L7.at, L6) });
    expect(w.rows.map(({ prev2, ...x }) => x)).toEqual(no.rows);
    expect(no.rows.every((x) => x.prev2 === undefined)).toBe(true);
    expect(no.rows.some((x) => no.detail(x.key)!.cols.some((c) => c.label.includes("재작년")))).toBe(false);
  });
  it("작년 장부를 못 쓰거나 재작년 장부가 그 달들을 다 덮지 않으면 재작년 칸을 만들지 않는다", () => {
    for (const x of [{ prevLines: null, prev2Lines: Y.c }, { prevLines: Y.b, prev2Lines: book("2025", 2, 2) }])
      expect(buildWatch({ ...input, year: "2027", today: "20271215", lines: Y.a, ledger: null, ...x }).rows.every((q) => q.prev2 === undefined)).toBe(true);
  });
  it("재작년 중간에 세운 회사면 세운 달부터 보이고 그렇다고 알린다", () => {
    const x = buildWatch({ ...input, founded: "20250201", year: "2027", today: "20271215", lines: Y.a, prevLines: Y.b, prev2Lines: book("2025", 2, 2), ledger: null });
    expect(x.rows.find((q) => q.key === "cost-fixed")!.prev2).toBe((100 + 9 + 7 + 20) * 2 * 10 + 30 * 10);
    expect(x.detail("cost-save")!.caution).toBe("회사를 2025년 2월에 세워 재작년 금액은 2월부터입니다.");
    expect(x.rows.find((q) => q.key === "team-gp-head")!.prev2).toBe(((1000 - 300) * 2 + 400) * 10 );
    expect(howText(x.detail("cost-save")!.how)).toContain("재작년 칸 재작년 분개장");
  });
});

describe("달 칸 묶음(monthCols, 2026-12-26)", () => {
  const parts = (yms: string[]) => monthCols(yms, "원").map((c) => c.part);
  const year = (n: number) => Array.from({ length: n }, (_, k) => `2026${String(k + 1).padStart(2, "0")}`);
  it("여섯 달까지는 한 묶음, 넘으면 여섯 달씩", () => {
    expect(new Set(parts(year(6)))).toEqual(new Set(["달마다"]));
    expect([...new Set(parts(year(11)))]).toEqual(["1~6월", "7~11월"]);
    expect([...new Set(parts(year(7)))]).toEqual(["1~6월", "7월"]);
    expect([...new Set(parts(year(12)))]).toEqual(["1~6월", "7~12월"]);
    expect(monthCols(["202603"], "명")).toEqual([{ label: "3월", unit: "명", part: "달마다" }]);
    expect(monthCols([], "원")).toEqual([]);
  });
});

describe("확인할 것과 까닭: 주의 줄은 무엇을 확인할지 말하고, 나머지는 까닭이나 빈 까닭을 적는다(자세히 표와 같은 값)", () => {
  const E: WatchInput = { founded: null, lines: now, prevLines: prev, year: "2026", from: 1, to: 1, remain: null, breakeven: null, scorecard: null, cash: null, today: "20261217", notes: readWatchNotes(null), projects: null, teams: null, worklog: null, ledger: null, requests: null, loans: null, minCash: null, cards: null };
  const of = (o: Partial<WatchInput> = {}) => new Map(buildWatch({ ...E, ...o }).rows.map((x) => [x.key, x]));
  it("주의 줄에만 확인할 말이 있다", () => {
    for (const x of of().values()) expect([!!x.say, !x.flag || !!x.why], x.key).toEqual([x.flag === "주의", true]);
    expect(of().get("sales-conc")).toMatchObject({ say: "매출의 100.0%가 한 거래처에서 나옵니다.", why: "거래처1입니다.\n이 거래처는 작년 같은 기간에 100.0%였습니다." });
    expect(of().get("cost-save")).toMatchObject({ say: "매출보다 빨리 늘어난 계정이 1개 있습니다.", why: "지급수수료입니다." });
  });
  it("숫자가 비면 까닭을 적는다", () => {
    const m = of();
    for (const x of m.values()) if (x.now === null) expect(x.why, x.key).not.toBe("");
    expect(m.get("leave")!.why).toBe("남은 연차를 적으면 계산합니다.");
    expect(m.get("gift")!.why).toBe("경품·상품권으로 볼 계정을 고르면 나옵니다.");
  });
  it("적은 값이 있으면 까닭도 바뀐다", () => {
    const m = of({ notes: readWatchNotes({ giftAcct: [{ code: "83100" }], leave: [{ dept: "가", days: 2, asOf: "" }] }) });
    expect(m.get("gift")!.why).toBe("지급수수료 · (세목 없음) 계정입니다.");
    expect(m.get("leave")!.why).toBe("1월 직원 급여를 몰라 계산하지 못했습니다.");
  });
});

describe("눈에 띄게 달라진 것(bigChange)", () => {
  const x = (now: number | null, prev: number | null, unit: WatchRow["unit"], flag: WatchRow["flag"] = null) => bigChange({ now, prev, unit, flag });
  it("비율은 3%p, 나머지는 10% 넘게 달라지면", () => {
    expect([x(0.33, 0.3, "%"), x(0.329, 0.3, "%"), x(0.27, 0.3, "%")]).toEqual([true, false, true]);
    expect([x(110, 100, "원"), x(109, 100, "원"), x(90, 100, "원"), x(4, 2, "달")]).toEqual([true, false, true, true]);
  });
  it("작년이 0이었는데 생겼으면 달라진 것, 둘 다 0이면 아님", () => { expect([x(5, 0, "원"), x(0, 0, "원"), x(-5, 0, "원")]).toEqual([true, false, true]); });
  it("주의 줄은 늘, 작년 값을 모르면 견줄 수 없음(null)", () => { expect([x(1, null, "원", "주의"), x(1, 1, "원", "주의"), x(1, null, "원"), x(null, 1, "원")]).toEqual([true, true, null, null]); });
});

describe("「주의」의 까닭은 문장이 아니라 칸에 나눠 담은 값(사용자 2026-12-28: 긴 문장은 읽을 수 없음)", () => {
  const N = { remain: null, breakeven: null, scorecard: null, cash: null, projects: null, teams: null, worklog: null, ledger: null, requests: null, loans: null, minCash: null, cards: null, today: "20261217", notes: readWatchNotes(null) };
  const P = (date: string, code: string, name: string, v: number, trade: string, project: string, dept = "[0002]기획1팀", credit = 0): RawRow => ({ ...r(date, code, name, v, credit, trade), nm_project: project, nm_dept: dept });
  const book = (y: string, from: number, rows: RawRow[], sale = y === "2026" ? 1500 : 1000) => normalizeJournal([...Array.from({ length: 4 - from }, (_, k) => P(`${y}0${from + k}20`, "41200", "용역매출", 0, "9", "", "[0002]기획1팀", sale)), ...rows]).lines;
  const make = (cur: RawRow[], old: RawRow[], sale?: number) => buildWatch({ ...N, founded: "20250201", lines: book("2026", 1, cur, sale), prevLines: book("2025", 2, old), year: "2026", from: 1, to: 3 });
  const alertOf = (cur: RawRow[], old: RawRow[], sale?: number) => make(cur, old, sale).detail("cost-save")!.alert!;
  const F = (d: string, v: number, trade = "1", project = "", dept?: string, credit = 0) => P(d, "83100", "지급수수료(판)", v, trade, project, dept, credit);
  it("비용 계정: 계정마다 한 줄, 작년·올해·늘어난 금액과 비율·매출 증가보다 더 쓴 금액·가장 많이 늘어난 곳이 칸마다", () => {
    const a = alertOf([F("20260110", 900), F("20260210", 100), F("20260310", 200, "2", "[W1][P1] 가을 행사", "[0003]기획2팀")], [F("20250210", 100)]);
    expect(a.note).toBe("작년과 올해 2~3월끼리 견준 금액입니다. 매출은 50.0% 늘었는데 아래 비용은 그보다 더 늘었습니다.");
    expect(a.table!.cols.map((c) => c.label)).toEqual(["계정", "작년 2~3월", "올해 2~3월", "늘어난 금액", "늘어난 비율", "매출 증가보다 더 쓴 금액", "가장 많이 늘어난 거래처", "가장 많이 늘어난 팀", "가장 많이 늘어난 프로젝트"]);
    expect(a.table!.rows).toEqual([{ key: "83100", flag: "주의", cells: ["지급수수료", 100, 300, 200, 2, 150, { t: "거래처2", up: 200 }, { t: "기획2팀", up: 200 }, { t: "[W1][P1] 가을 행사", up: 200 }] }]);
  });
  it("매출이 줄거나 그대로면 비교 문장과 칸 이름이 그에 맞는다", () => {
    const less = alertOf([F("20260210", 300)], [F("20250210", 100)], 500), same = alertOf([F("20260210", 300)], [F("20250210", 100)], 1000);
    expect(less.note).toContain("매출은 50.0% 줄었는데 아래 비용은 늘었습니다.");
    expect(less.table!.cols[5]!.label).toBe("매출만큼 줄었을 때보다 더 쓴 금액"); expect(same.table!.cols[5]!.label).toBe("매출에 견줘 더 쓴 금액");
    expect(less.table!.rows[0]!.cells[5]).toBe(250);
    expect(same.note).toContain("매출은 작년과 비슷한데 아래 비용은 늘었습니다.");
    expect(same.table!.rows[0]!.cells[5]).toBe(200);
  });
  it("작년에 없던 계정은 비율을 비우고 올해 금액 전부가 더 쓴 금액, 한 달에만 나갔으면 이름 아래 작은 글자", () => {
    expect(alertOf([F("20260310", 200, "2")], []).table!.rows[0]!.cells).toEqual([{ t: "지급수수료", sub: "3월 한 달에만" }, 0, 200, 200, null, 200, { t: "거래처2", up: 200 }, { t: "기획1팀", up: 200 }, null]);
  });
  it("작년이 마이너스면 비율과 더 쓴 금액은 뜻이 없어 비운다", () => {
    const at = (v: number) => alertOf(v > 0 ? [F("20260310", v)] : [F("20260310", 0, "1", "", undefined, -v)], [F("20250210", 0, "1", "", undefined, 500)]).table!.rows[0]!.cells;
    expect(at(300)).toEqual([{ t: "지급수수료", sub: "3월 한 달에만" }, -500, 300, 800, null, null, { t: "거래처1", up: 800 }, { t: "기획1팀", up: 800 }, null]);
    expect(at(-100).slice(0, 6)).toEqual(["지급수수료", -500, -100, 400, null, null]);
  });
  it("이름이 같은 다른 계정이 있으면 바로 아래에 「주의」를 정한 합계 줄, 순서와 목록의 이름도 합계로", () => {
    const x = make([P("20260310", "82400", "운반비(판)", 2000, "1", ""), F("20260310", 1500, "2")], [P("20250210", "62300", "운반비(도)", 900, "1", "")]);
    const rows = x.detail("cost-save")!.alert!.table!.rows;
    expect(rows.map((q) => [q.key, q.flag])).toEqual([["83100", "주의"], ["82400", "주의"], ["82400+", null]]);
    expect(rows[2]!.cells.slice(0, 6)).toEqual(["이름이 같은 계정과 합계", 900, 2000, 1100, 1100 / 900, 650]);
    expect(x.rows.find((q) => q.key === "cost-save")!.why).toBe("지급수수료, 운반비(판관비)입니다.");
    const two = make([P("20260310", "82400", "운반비(판)", 900, "1", ""), P("20260310", "62300", "운반비(도)", 800, "1", "")], [P("20250210", "62300", "운반비(도)", 100, "1", "")]).detail("cost-save")!.alert!.table!.rows;
    expect(two.map((q) => q.key)).toEqual([expect.any(String), expect.any(String), expect.stringMatching(/\+$/)]);   // 둘 다 「주의」면 합계는 한 번만
    expect(two[2]!.cells.slice(1, 4)).toEqual([100, 1700, 1600]);
    // 이름이 다른 두 묶음의 합계 금액이 똑같아도 묶음마다 합계 줄이 하나씩, 그 이름 줄들 바로 아래
    const g = (sga: string, cost: string, n: string) => [[P("20260310", sga, `${n}(판)`, 900, "1", ""), P("20260310", cost, `${n}(도)`, 800, "1", "")], [P("20250210", cost, `${n}(도)`, 100, "1", "")]] as const;
    const a = g("82400", "62300", "운반비"), b = g("81100", "61100", "복리후생비");
    const both = make([...a[0], ...b[0]], [...a[1], ...b[1]]).detail("cost-save")!.alert!.table!.rows;
    expect(both.map((q) => q.key.endsWith("+"))).toEqual([false, false, true, false, false, true]);
    const nm = (k: number) => { const c = both[k]!.cells[0]; return (typeof c === "object" ? c!.t : String(c)).replace(/\(.*/, ""); };
    expect([nm(0) === nm(1), nm(3) === nm(4), nm(0) === nm(3)]).toEqual([true, true, false]);
  });
  it("계정이 많으면 목록 줄에는 셋까지만 이름을 적는다", () => {
    const x = make(["83100", "82400", "81200", "82600", "81100"].map((c, k) => P("20260310", c, `계정${k}(판)`, 900 - k * 100, "1", "")), []);
    expect(x.rows.find((q) => q.key === "cost-save")).toMatchObject({ say: "매출보다 빨리 늘어난 계정이 5개 있습니다.", why: "계정0, 계정1, 계정2 외 2개입니다." });
  });
  it("인건비: 같은 꼴에 팀과 직원 수", () => {
    const pay = (d: string, v: number, emp: string) => ({ ...P(d, "80200", "직원급여(판)", v, "9", ""), nm_emp: `[${emp}]가` });
    const x = make([pay("20260225", 200, "1"), pay("20260325", 200, "1"), pay("20260325", 100, "2")], [pay("20250225", 100, "1"), pay("20250325", 100, "1")]);
    expect(x.rows.find((q) => q.key === "labor")).toMatchObject({ flag: "주의", why: "매출 증가보다 200원 더 썼습니다." });
    const t = x.detail("labor")!.alert!.table!;
    expect(t.cols.slice(6).map((c) => [c.label, c.unit])).toEqual([["가장 많이 늘어난 팀", null], ["작년 3월 직원 수", "명"], ["올해 3월 직원 수", "명"]]);
    expect(t.rows[0]!.cells).toEqual(["인건비", 200, 500, 300, 1.5, 200, { t: "기획1팀", up: 300 }, 1, 2]);
  });
  const pj = (id: string, rev: number, cost: number) => ({ id, name: id, teamId: "t", client: "", planRevenue: 0, planCost: 0, actualRevenue: rev, actualCost: cost, requested: 0, done: true });
  const J = { ...N, founded: null, lines: now, prevLines: prev, year: "2026", from: 1, to: 1 };
  it("작은 프로젝트: 목록에는 차이와 적자 건수만, 나머지 숫자는 표의 노란 줄에", () => {
    const x = buildWatch({ ...J, projects: [pj("a", 100, 110), pj("b", 200, 150), pj("c", 300, 100), pj("d", 400, 100)] });
    expect(x.rows.find((q) => q.key === "proj-size")!.why).toBe("전체 수익률보다 64.0%p 낮고, 1건 가운데 1건이 적자입니다.");
    expect(x.detail("proj-size")).toMatchObject({ alert: { note: "노란 줄은 매출이 가장 작은 묶음입니다. 전체 수익률보다 64.0%p 낮습니다." }, rows: [{ flag: "주의" }, { flag: null }, { flag: null }, { flag: null }, { flag: null }] });
  });
  it("작은 프로젝트: 차이가 반올림하면 0이면 「0.0%p 낮습니다」라고 적지 않는다", () => {
    expect(buildWatch({ ...J, projects: [pj("a", 10000, 5001), pj("b", 20000, 10000)] }).rows.find((q) => q.key === "proj-size")!.why).toBe("전체 수익률보다 조금 낮고, 적자는 없습니다.");
  });
  it("지원금: 목록에는 이름, 숫자는 조건 표의 노란 줄에", () => {
    const pay = (d: string, emp: string) => ({ ...r(d, "80200", "직원급여(판)", 100), nm_emp: `[${emp}]가` });
    const x = buildWatch({ ...N, founded: null, today: "20260301", lines: normalizeJournal([pay("20260125", "1"), pay("20260125", "2"), pay("20260225", "1")]).lines, prevLines: null, year: "2026", from: 1, to: 2, notes: readWatchNotes({ subsidy: [{ name: "고용지원", start: "202601", until: "20261231", terms: "1년 고용 유지" }] }) });
    expect(x.rows.find((q) => q.key === "subsidy")!.why).toBe("고용지원입니다.");
    expect(x.detail("subsidy")!.extra![0]).toMatchObject({ alert: { note: expect.stringContaining("노란 줄") }, rows: [{ flag: "주의", cells: ["고용지원", "2026-01", "2026-12-31", 305, "1년 고용 유지", 2, 1] }] });
  });
  it("가장 큰 거래처가 작년과 다르면 까닭의 작년 비율이 이 거래처 것임을 적는다(작년 칸은 작년에 가장 컸던 곳)", () => {
    const sale = (d: string, v: number, t: string) => r(d, "41200", "용역매출", 0, v, t);
    const q = buildWatch({ ...N, founded: null, lines: normalizeJournal([sale("20260110", 800, "1"), sale("20260110", 200, "2")]).lines, prevLines: normalizeJournal([sale("20250110", 100, "1"), sale("20250110", 900, "2")]).lines, year: "2026", from: 1, to: 1 }).rows.find((x) => x.key === "sales-conc")!;
    expect([q.prev, q.why]).toEqual([0.9, "거래처1입니다.\n이 거래처는 작년 같은 기간에 10.0%였습니다."]);
  });
  it("작년 인건비가 마이너스면 없었다고 적지 않는다", () => {
    const x = make([P("20260210", "80200", "직원급여(판)", 1000, "", "")], [P("20250210", "80200", "직원급여(판)", -500, "", "")]);
    expect(x.rows.find((q) => q.key === "labor")).toMatchObject({ flag: "주의", why: "작년 같은 달 인건비가 마이너스라 견줄 금액이 없습니다." });
  });
});

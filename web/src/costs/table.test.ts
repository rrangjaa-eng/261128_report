import { describe, expect, it } from "vitest";
import { normalizeJournal, type RawRow } from "../calc/journal";
import type { Captures } from "../localstore";
import { accountList, buildCostTable, costLabor, costLines, costPair, costSavings, costTrend, costWhy, monthSales, outpaces, deptsOf, evidenceOf, hasSubs, subName, trialCheck } from "./table";
import { costSheet } from "./xlsx";
import { defaultPeriod } from "./ui";
import { remainingForecast } from "../closing/remaining";

let sq = 0;
const row = (date: string, code: string, name: string, debit: number, credit = 0, dept = "[0002]기획1팀"): RawRow =>
  ({ da_date: date, no_acct: "1", sq_acttax2: ++sq, cd_acctit: code, nm_acctit: name, mn_bungae1: debit, mn_bungae2: credit, nm_dept: dept, nm_trade: "거래처", nm_remark: "적요" });

const lines = normalizeJournal([
  row("20260105", "64301", "행사진행비_현장F&B(도)", 1000),
  row("20260210", "64302", "행사진행비_스탭식대간식비(도)", 300),
  row("20260215", "64300", "행사진행비(도)", 50),
  row("20260301", "63300", "행사외주비(도)", 5000, 0, "[0003]기획2팀"),
  row("20260301", "63300", "행사외주비(도)", 0, 200, "[0003]기획2팀"),       // 대변(취소)은 뺌
  row("20260120", "80200", "직원급여(판)", 3000, 0, "[0001]기획본부"),
  row("20260120", "93100", "이자비용", 70, 0, "[9999]플랜트8"),
  row("20260120", "96200", "임차보증금", 999, 0, "[9999]플랜트8"),          // 자산(962): 비용 아님
  row("20260120", "41200", "수입수수료", 0, 9000),                            // 매출: 비용 아님
  row("20260420", "64301", "행사진행비_현장F&B(도)", 777),                    // 기간 밖
  row("20251231", "64301", "행사진행비_현장F&B(도)", 888),                    // 다른 해
]).lines;

describe("계정과목별 비용표", () => {
  const t = buildCostTable(lines, { year: "2026", from: 1, to: 3 });
  it("장부 차변−대변 그대로, 비용 계정만, 기간·연도 안만", () => {
    expect(t.months).toEqual(["202601", "202602", "202603"]);
    expect(t.total).toBe(1000 + 300 + 50 + 4800 + 3000 + 70);
    const cost = t.groups.find((g) => g.key === "cost")!, exp = t.groups.find((g) => g.key === "exp")!;
    expect(cost.total).toBe(6150);
    expect(exp.total).toBe(3070);
    expect(t.monthsTotal).toEqual([1000 + 3000 + 70, 350, 4800]);
  });
  it("세목은 앞 세 자리 묶음 아래 세부로", () => {
    const p = t.groups[0]!.parents.find((x) => x.code === "64300")!;
    expect(p.name).toBe("행사진행비");
    expect(p.total).toBe(1350);
    expect(p.subs.map((s) => [s.code, s.name, s.total])).toEqual([["64300", "(세목 없음)", 50], ["64301", "현장F&B", 1000], ["64302", "스탭식대간식비", 300]]);
    expect(hasSubs(p)).toBe(true);
    expect(hasSubs(t.groups[0]!.parents.find((x) => x.code === "63300")!)).toBe(false);
    expect(subName("81201", "여비교통비_택시(판)")).toBe("택시");
  });
  it("부서는 부서 코드로 거름", () => {
    const d = buildCostTable(lines, { year: "2026", from: 1, to: 3, dept: "0003" });
    expect(d.total).toBe(4800);
    expect(deptsOf(lines, "2026").map((x) => [x.code, x.name])).toEqual([["0001", "기획본부"], ["0002", "기획1팀"], ["0003", "기획2팀"], ["9999", "플랜트8"]]);
  });
  it("근거 전표 줄 합 = 그 칸 숫자", () => {
    const ev = evidenceOf(lines, t, "64300", ["202602"], true);
    expect(ev.reduce((a, l) => a + l.debit - l.credit, 0)).toBe(t.groups[0]!.parents.find((x) => x.code === "64300")!.months[1]);
    expect(evidenceOf(lines, t, "63300", null, false).reduce((a, l) => a + l.debit - l.credit, 0)).toBe(4800);
  });
  it("시산표와 묶음별 원 단위 대조", () => {
    const ok = trialCheck(lines, { asOf: "20260331", rows: [
      { cd_acctit: "64300", llp: 1350, rrp: 0, nm_acctitpr: "행사진행비" }, { cd_acctit: "63300", llp: 4800, rrp: 0 },
      { cd_acctit: "80200", llp: 3000, rrp: 0 }, { cd_acctit: "93100", llp: 70, rrp: 0 }, { cd_acctit: "96200", llp: 999, rrp: 0 },
    ] })!;
    expect(ok.status).toBe("ok");
    const bad = trialCheck(lines, { asOf: "20260331", rows: [{ cd_acctit: "64300", llp: 1351, rrp: 0, nm_acctitpr: "행사진행비" }] })!;
    expect(bad.status).toBe("fail");
    expect(bad.diffs[0]).toMatchObject({ code: "63300", journal: 4800, trial: 0 });
    expect(bad.diffs.find((d) => d.code === "64300")).toMatchObject({ journal: 1350, trial: 1351 });
  });
  it("기본 기간: 1월~지난달", () => {
    expect(defaultPeriod("2026", "20261201")).toEqual({ from: 1, to: 11 });
    expect(defaultPeriod("2026", "20260115")).toEqual({ from: 1, to: 1 });
    expect(defaultPeriod("2025", "20261201")).toEqual({ from: 1, to: 12 });
  });
});

describe("대표 보고 비용 계정별도 같은 표에서(2026-12-17, 옛 costAccountsOf 지움)", () => {
  it("이익 표 비용(원가·판관비)만, 그 달·누계, 많은 순, 세목은 세목이 있을 때만", () => {
    const t = buildCostTable(lines, { year: "2026", from: 1, to: 3, secs: ["원가", "판관비"] });
    expect(t.total).toBe(1000 + 300 + 50 + 4800 + 3000);      // 이자비용(영업외) 뺌
    const a = accountList(t, "202602");
    expect(a.map((x) => [x.code, x.month, x.ytd])).toEqual([["63300", 0, 4800], ["80200", 0, 3000], ["64300", 350, 1350]]);
    expect(a[2]!.subs.map((x) => [x.code, x.name, x.month, x.ytd])).toEqual([["64301", "현장F&B", 0, 1000], ["64302", "스탭식대간식비", 300, 300], ["64300", "(세목 없음)", 50, 50]]);
    expect(a[0]!.subs).toEqual([]);
  });
});

describe("비용 계정별: 원가·판관비에 같은 이름 계정이 있으면 구분을 붙임(한 줄 목록이라 묶음 제목이 없음)", () => {
  it("행사진행비(도) 64300 과 행사진행비(판) 85200", () => {
    const ls = normalizeJournal([row("20260105", "64300", "행사진행비(도)", 10), row("20260105", "85200", "행사진행비(판)", 5), row("20260105", "80200", "직원급여(판)", 1)]).lines;
    const a = accountList(buildCostTable(ls, { year: "2026", from: 1, to: 1, secs: ["원가", "판관비"] }), "202601");
    expect(a.map((x) => x.name)).toEqual(["행사진행비(원가)", "행사진행비(판관비)", "직원급여"]);
  });
  it("구분까지 같으면 계정 코드도 붙임(두 줄이 한 이름으로 보이지 않게)", () => {
    const ls = normalizeJournal([row("20260105", "81100", "기타경비", 10), row("20260105", "83100", "기타경비", 5)]).lines;
    const a = accountList(buildCostTable(ls, { year: "2026", from: 1, to: 1, secs: ["원가", "판관비"] }), "202601");
    expect(a.map((x) => x.name)).toEqual(["기타경비(판관비 81100)", "기타경비(판관비 83100)"]);
  });
});

describe("엑셀(첨부 양식)", () => {
  const t = buildCostTable(lines, { year: "2026", from: 1, to: 3 });
  it("묶음마다 기간 줄·머리칸, 세부는 항목 칸 세로 합침, 급여 달별 숨김", () => {
    const { rows, merges } = costSheet(t, { deptLabel: "전체", hideSalary: true });
    expect(rows[0]![0]!.v).toBe(" 기간 : 2026-01 ~ 2026-03 / 부서 : 전체 / 단위 “원”");
    expect(rows[1]!.map((c) => c.v)).toEqual(["항목", "", "합계", "비중", "1월", "2월", "3월"]);
    const vals = rows.map((r) => r.map((c) => c.v));
    const firstSub = vals.findIndex((r) => r[1] === "(세목 없음)");
    expect(vals[firstSub]![0]).toBe("행사진행비");
    expect(merges).toContain(`A${firstSub + 1}:A${firstSub + 3}`);
    expect(vals.find((r) => r[0] === "직원급여")!.slice(2, 5)).toEqual([3000, 3000 / 9220 > 0 ? Math.round(3000 / 9220 * 10000) / 10000 : 0, "개별내역 공개 불가"]);
    expect(vals.find((r) => r[0] === "행사비용(원가) 합계")![2]).toBe(6150);
    expect(vals.at(-1)!.slice(0, 3)).toEqual(["비용 합계", null, 9220]);
    const open = costSheet(t, { deptLabel: "전체", hideSalary: false }).rows.map((r) => r.map((c) => c.v));
    expect(open.find((r) => r[0] === "직원급여")![4]).toBe(3000);
  });
});

describe("경영 살핌 ① 아낄 곳: 작년 같은 기간과 견줌(같은 비용표·plSum 만 씀)", () => {
  const tr = (date: string, code: string, name: string, debit: number, trade: string, credit = 0, dept = "[0002]기획1팀", pj = ""): RawRow =>
    ({ ...row(date, code, name, debit, credit, dept), cd_trade: trade, nm_trade: `거래처${trade}`, nm_project: pj });
  const now = normalizeJournal([
    tr("20260110", "83100", "지급수수료(판)", 900, "1"), tr("20260210", "83100", "지급수수료(판)", 300, "2"),
    tr("20260115", "81100", "복리후생비(판)", 100, "1"),
    tr("20260120", "45500", "외주용역비(도)", 2000, "3", 0, "[0003]기획2팀", "[W1][P1] 행사"),
    tr("20260120", "41200", "용역매출", 0, "9", 5000),
    tr("20260120", "99800", "법인세등", 50, "9"),                     // 법인세: 아낄 곳에서 뺌
    tr("20260410", "83100", "지급수수료(판)", 5000, "1"),               // 기간 밖
  ]).lines;
  const prev = normalizeJournal([
    tr("20250110", "83100", "지급수수료(판)", 200, "1"),
    tr("20250115", "81100", "복리후생비(판)", 150, "1"),
    tr("20250120", "45500", "외주용역비(도)", 1500, "3", 0, "[0003]기획2팀", "[W1][P0] 옛 행사"),
    tr("20250120", "41200", "용역매출", 0, "9", 5000),
    // 2·3월은 손익 아닌 줄만(작년 장부가 1~3월을 다 덮어야 「작년 같은 기간」을 셈, calc/prev.ts coversMonths)
    tr("20250210", "10300", "보통예금", 1, "9"), tr("20250310", "10300", "보통예금", 1, "9"),
  ]).lines;

  it("계정마다 올해·작년·늘어난 금액·비율·매출 대비, 늘어난 금액 큰 순", () => {
    const s = costSavings(costPair(now, prev, { year: "2026", from: 1, to: 3 }));
    expect([s.salesNow, s.salesPrev, s.now, s.prev]).toEqual([5000, 5000, 3300, 1850]);
    expect(s.rows.map((r) => [r.code, r.now, r.prev, r.diff])).toEqual([["83100", 1200, 200, 1000], ["45500", 2000, 1500, 500], ["81100", 100, 150, -50]]);
    const f = s.rows[0]!;
    expect([f.rate, f.shareNow, f.sharePrev]).toEqual([5, 0.24, 0.04]);
  });
  it("「주의」는 늘었고 매출 대비 비율도 오른 계정만(매출이 늘어 같이 는 것은 아님)", () => {
    const more = normalizeJournal([...[
      tr("20260110", "83100", "지급수수료(판)", 400, "1"), tr("20260120", "41200", "용역매출", 0, "9", 10000)]]).lines;
    const s = costSavings(costPair(more, prev, { year: "2026", from: 1, to: 3 }));
    expect(s.rows.find((r) => r.code === "83100")!.flag).toBe(null);   // 200/5000 = 4% → 400/10000 = 4%
    expect(costSavings(costPair(now, prev, { year: "2026", from: 1, to: 3 })).rows.map((r) => r.flag)).toEqual(["주의", "주의", null]);
  });
  it("원가에 넣던 것을 판관비에 넣기 시작한 계정(이름이 같은 다른 계정)은 합쳐서도 빨리 늘었을 때만 「주의」", () => {
    const at = (y: string, code: string, v: number) => normalizeJournal([tr(`${y}0110`, code, code === "62300" ? "운반비(도)" : "운반비(판)", v, "1"), tr(`${y}0120`, "41200", "용역매출", 0, "9", 5000),
      tr(`${y}0210`, "10300", "보통예금", 1, "9"), tr(`${y}0310`, "10300", "보통예금", 1, "9")]).lines;
    const flags = (v: number) => costSavings(costPair(at("2026", "82400", v), at("2025", "62300", 200), { year: "2026", from: 1, to: 3 })).rows.map((r) => [r.code, r.flag]);
    expect(flags(200)).toEqual([["82400", null], ["62300", null]]);
    expect(flags(400)).toEqual([["82400", "주의"], ["62300", null]]);
  });
  it("재작년 같은 기간은 숫자만 더한다: 달라진 폭·차례·「주의」는 작년과만, 작년을 모르면 재작년도 비움", () => {
    const old = normalizeJournal([tr("20240110", "83100", "지급수수료(판)", 5000, "1"), tr("20240110", "82500", "교육훈련비(판)", 40, "7"), tr("20240120", "41200", "용역매출", 0, "9", 9000),
      tr("20240210", "10300", "보통예금", 1, "9"), tr("20240310", "10300", "보통예금", 1, "9")]).lines;
    const o = { year: "2026", from: 1, to: 3 }, a = costSavings(costPair(now, prev, o)), b = costSavings(costPair(now, prev, o, old));
    expect(b.rows.map((r) => [r.code, r.prev2])).toEqual([["83100", 5000], ["45500", 0], ["82500", 40], ["81100", 0]]);   // 재작년에만 있던 계정도 줄로 남아 합계가 맞음
    expect([b.prev2, b.salesPrev2, b.rows[0]!.sharePrev2]).toEqual([5040, 9000, 5000 / 9000]);
    const plain = (s: typeof a) => s.rows.filter((r) => r.code !== "82500").map((r) => [r.code, r.name, r.now, r.prev, r.diff, r.rate, r.flag, r.joint]);
    expect(plain(b)).toEqual(plain(a)); expect(a.prev2).toBeNull();
    expect(costSavings(costPair(now, null, o, old)).prev2).toBeNull();
    expect(costSavings(costPair(now, prev, o, old.filter((l) => l.date < "20240301"))).prev2).toBeNull();   // 재작년 장부가 그 달들을 다 덮지 않음
    expect(costWhy(now, prev, { ...o, code: "83100" }, "trade", old).map((r) => [r.key, r.prev, r.prev2, r.diff])).toEqual([["1", 200, 5000, 700], ["2", 0, 0, 300]]);
    expect(costWhy(now, prev, { ...o, code: "83100" }, "trade").map((r) => r.prev2)).toEqual([null, null]);
  });
  it("이름이 같은 계정이 재작년에만 있었으면 합쳐 견줄 계정이 아니다(「주의」 까닭이 바뀌지 않음)", () => {
    const at = (y: string, code: string, name: string, v: number) => normalizeJournal([tr(`${y}0110`, code, name, v, "1"), tr(`${y}0120`, "41200", "용역매출", 0, "9", 5000)]).lines;
    const s = costSavings(costPair(at("2026", "82400", "운반비(판)", 400), at("2025", "82400", "운반비(판)", 200), { year: "2026", from: 1, to: 1 }, at("2024", "62300", "운반비(도)", 90)));
    expect(s.rows.map((r) => [r.code, r.prev2, r.flag, r.joint])).toEqual([["82400", 0, "주의", null], ["62300", 90, null, null]]);
    expect(s.rows.map((r) => r.name)).toEqual(["운반비", "운반비(원가)"]);
  });
  it("작년 장부가 없으면 작년 칸은 모름(null, 0원으로 보이지 않음)·주의 없음", () => {
    const s = costSavings(costPair(now, null, { year: "2026", from: 1, to: 3 }));
    expect([s.prev, s.salesPrev]).toEqual([null, null]);
    expect(s.rows.map((r) => [r.code, r.prev, r.diff, r.flag])).toEqual([["45500", null, null, null], ["83100", null, null, null], ["81100", null, null, null]]);
  });
  it("작년 장부가 그 달들을 다 덮지 않으면 작년 칸은 모름(12월만 있는 작년 장부로 1~3월을 0원이라 하지 않음)", () => {
    const decOnly = normalizeJournal([tr("20251210", "83100", "지급수수료(판)", 200, "1")]).lines;
    expect(costSavings(costPair(now, decOnly, { year: "2026", from: 1, to: 3 })).prev).toBeNull();
  });
  it("원인 표 거래처는 코드 앞 0을 뗀 열쇠로, 코드 없으면 「거래처 코드 없음」; 프로젝트는 인트라넷 코드 없으면 위하고 코드로", () => {
    const a = normalizeJournal([tr("20260110", "83100", "지급수수료(판)", 10, "00012"), tr("20260111", "83100", "지급수수료(판)", 5, "12"),
      tr("20260112", "83100", "지급수수료(판)", 3, ""),
      tr("20260113", "45500", "외주용역비(도)", 7, "3", 0, "[0003]기획2팀", "[25998]옛 행사")]).lines;
    const o = { year: "2026", from: 1, to: 1, code: "83100" };
    expect(costWhy(a, null, o, "trade").map((r) => [r.key, r.name, r.now])).toEqual([["12", "거래처00012", 15], ["", "거래처 코드 없음", 3]]);
    expect(costWhy(a, null, { ...o, code: "45500" }, "project").map((r) => [r.key, r.now])).toEqual([["위하고 25998", 7]]);
  });
  it("왜 늘었나: 고른 계정을 거래처·팀·프로젝트별로(코드로 묶음), 늘어난 금액 큰 순", () => {
    const o = { year: "2026", from: 1, to: 3, code: "83100" };
    expect(costWhy(now, prev, o, "trade").map((r) => [r.key, r.name, r.now, r.prev, r.diff])).toEqual([["1", "거래처1", 900, 200, 700], ["2", "거래처2", 300, 0, 300]]);
    expect(costWhy(now, prev, { ...o, code: "45500" }, "project").map((r) => [r.key, r.now, r.prev])).toEqual([["P1", 2000, 0], ["P0", 0, 1500]]);
    expect(costWhy(now, prev, { ...o, code: "45500" }, "dept").map((r) => [r.key, r.name, r.diff])).toEqual([["0003", "기획2팀", 500]]);
  });
  // 경영 살핌 ④ 거래처별(사용자 2026-12-17): 같은 「왜 늘었나」 셈을 계정을 고르지 않고(code null) 모든 비용으로. 달별 금액으로 쓴 달 수를 본다.
  it("거래처별: 계정을 고르지 않으면 원가·판관비·영업외비용 모두를 거래처로, 달별 금액(기간 달 순)", () => {
    const o = { year: "2026", from: 1, to: 3, code: null };
    expect(costWhy(now, null, o, "trade").map((r) => [r.key, r.now, r.months])).toEqual([["3", 2000, [2000, 0, 0]], ["1", 1000, [1000, 0, 0]], ["2", 300, [0, 300, 0]]]);
    expect(costWhy(now, null, { ...o, code: "83100" }, "trade").map((r) => [r.key, r.months])).toEqual([["1", [900, 0, 0]], ["2", [0, 300, 0]]]);
  });
  // 운영 효율 라(사용자 2026-12-17): 같은 계정을 여러 거래처에 맡길 때 견주기. 계정 묶음 × 거래처를 한 번의 셈으로, 건수 = 올해 기간 전표 수.
  it("계정 × 거래처: 열쇠 = 계정 묶음 코드 + 거래처 열쇠, 이름은 거래처, 건수(n) = 올해 기간 서로 다른 전표 수", () => {
    const o = { year: "2026", from: 1, to: 3, code: null };
    const two = normalizeJournal([...[tr("20260111", "83100", "지급수수료(판)", 50, "1"), tr("20260111", "83100", "지급수수료(판)", 0, "1", 20)]]).lines;
    expect(costWhy([...now, ...two], null, o, "account-trade")[1]).toMatchObject({ account: "83100", trade: "1" });
    expect(costWhy([...now, ...two], null, o, "account-trade").map((r) => [r.key, r.name, r.now, r.n])).toEqual([
      ["45500\u00013", "거래처3", 2000, 1], ["83100\u00011", "거래처1", 930, 2], ["83100\u00012", "거래처2", 300, 1], ["81100\u00011", "거래처1", 100, 1]]);
    expect(costWhy(now, null, o, "trade").map((r) => [r.key, r.n])).toEqual([["3", 1], ["1", 2], ["2", 1]]);   // 거래처1: 지급수수료·복리후생비 두 전표
  });
});

describe("비용을 셀 장부 줄 한 곳(costLines): 비용표 메뉴·경영 살핌이 같이 씀", () => {
  const at = "2026-12-17T00:00:00Z";
  const j = (d: string, no: string, acct: string, nm: string, dr: number, cr: number) =>
    ({ da_date: d, no_acct: no, sq_acttax2: `${no}${acct}`, cd_acctit: acct, nm_acctit: nm, mn_bungae1: dr, mn_bungae2: cr });
  it("작년 분개장 12/31 마감 대체 전표는 빼고(비용이 0 으로 지워지지 않게), 작년 분개장이 없으면 null", () => {
    const cap = (prev: boolean) => ({
      wehago_journal: { label: "분개장", parts: { a: { at, rows: [j("20260110", "1", "83100", "지급수수료(판)", 100, 0), j("20260110", "1", "10300", "보통예금", 0, 100)] } } },
      ...(prev ? { wehago_journal_prev: { label: "작년", parts: { a: { at, rows: [
        j("20250110", "1", "83100", "지급수수료(판)", 70, 0), j("20250110", "1", "10300", "보통예금", 0, 70),
        j("20251231", "9", "40000", "손익", 70, 0), j("20251231", "9", "83100", "지급수수료(판)", 0, 70),
      ] } } } } : {}),
    }) as unknown as Captures;
    const c = costLines(cap(true), null);
    expect(c.lines.length).toBe(2);
    expect(costSavings(costPair(c.lines, c.prevLines, { year: "2026", from: 1, to: 1 })).prev).toBe(70);
    expect(costLines(cap(false), null).prevLines).toBeNull();
    const old = { wehago_journal_prev2: { label: "재작년", parts: { a: { at, rows: [j("20240110", "1", "83100", "지급수수료(판)", 30, 0), j("20240110", "1", "10300", "보통예금", 0, 30)] } } } };
    expect(costLines({ ...cap(true), ...old } as unknown as Captures, null).prev2Lines?.length).toBe(2);
    expect([costLines({ ...cap(false), ...old } as unknown as Captures, null).prev2Lines, c.prev2Lines]).toEqual([null, null]);
  });
  it("시산표와는 마감·원가 대체 전표까지 든 장부 그대로(raw)로 견준다: 시산표에도 그 전표가 들어 있다", () => {
    const cap = { wehago_journal: { label: "분개장", parts: { a: { at, rows: [
      j("20260510", "1", "63300", "행사외주비", 1000, 0), j("20260510", "1", "10300", "보통예금", 0, 1000),
      j("20261231", "8", "17000", "진행중행사", 1000, 0), j("20261231", "8", "63300", "행사외주비", 0, 1000),
      j("20261231", "9", "45200", "행사매출원가", 1000, 0), j("20261231", "9", "17000", "진행중행사", 0, 1000),
    ] } } } } as unknown as Captures;
    const c = costLines(cap, null), trial = { asOf: "20261231", rows: [{ cd_acctit: "45200", nm_acctitpr: "행사매출원가", llp: 1000, rrp: 0 }] };
    expect(c.lines.length).toBe(2);   // 비용표 금액은 계정별 원가 그대로
    expect(trialCheck(c.raw, trial)!.status).toBe("ok");
  });
});

describe("경영 살핌 ② 계정별 추이·연말 예상(costTrend)", () => {
  const tr = (date: string, code: string, name: string, debit: number, credit = 0): RawRow => ({ ...row(date, code, name, debit, credit, "[0002]기획1팀") });
  const now = normalizeJournal([
    tr("20260110", "80100", "급여", 2000), tr("20260210", "80100", "급여", 3000), tr("20260215", "81100", "복리후생비(판)", 1000),
    tr("20260220", "81800", "감가상각비", 400), tr("20260120", "45500", "외주용역비(도)", 7000), tr("20260125", "93100", "이자비용", 50),
  ]).lines;
  const prev = normalizeJournal([
    tr("20250110", "80100", "급여", 1500), tr("20250210", "80100", "급여", 1500), tr("20251210", "80100", "급여", 9),
    ...[3, 4, 5, 6, 7, 8, 9, 10, 11].map((m) => tr(`2025${String(m).padStart(2, "0")}05`, "10300", "보통예금", 1)),
  ]).lines;
  const o = { year: "2026", from: 1, to: 2 };
  const remain = remainingForecast({ year: 2026, basis: "20260228", lines: now, projects: [], res: null, budget: [], costBasis: "요청" });
  const t = costTrend(costPair(now, prev, o), { ...remain, noIntranet: false, cogs: 12_345 });
  it("계정 × 달(올해), 작년 같은 기간·작년 한 해, 비용표와 같은 묶음", () => {
    expect(t.months).toEqual(["202601", "202602"]);
    const g = t.rows.find((r) => r.code === "80100")!;
    expect([g.months, g.now, g.prev, g.prevYear]).toEqual([[2000, 3000], 5000, 3000, 3009]);
  });
  it("연말 예상: 판관비(감가상각비 뺌)만 = 지금까지 + 남은 판관비 나눔, 합 = 결산 남은 판관비 + 지금까지", () => {
    const ye = (c: string) => t.rows.find((r) => r.code === c)!.yearEnd;
    expect([ye("81800"), ye("45500"), ye("93100")]).toEqual([null, null, null]);
    expect(ye("80100")! + ye("81100")!).toBe(5000 + 1000 + remain.sga);
    expect(t.cogsRest).toBe(12_345);
  });
  it("결산 남은 달 예상이 없거나 다른 해면 연말 예상은 모름", () => {
    expect(costTrend(costPair(now, prev, o), null).rows.every((r) => r.yearEnd === null)).toBe(true);
    expect(costTrend(costPair(now, prev, o), null).cogsRest).toBeNull();
    expect(costTrend(costPair(now, prev, { ...o, year: "2025" }), remain).rows.every((r) => r.yearEnd === null)).toBe(true);
  });
  it("작년 장부가 그 달들을 다 덮지 않으면 작년 칸은 모름", () => {
    expect(costTrend(costPair(now, prev.filter((l) => l.date.slice(4, 6) !== "02"), o), null).rows.every((r) => r.prev === null && r.prevYear === null)).toBe(true);
  });
  it("인트라넷 자료가 없어 원가 남은 달을 모르면 0 이 아니라 모름", () => {
    expect(costTrend(costPair(now, prev, o), { ...remain, noIntranet: true }).cogsRest).toBeNull();
    // 남은 달이 없으면(12월 말 기준) 인트라넷 자료가 없어도 남은 원가는 0 이 맞다.
    expect(costTrend(costPair(now, prev, o), { ...remain, noIntranet: true, months: 0, cogs: 0 }).cogsRest).toBe(0);
  });
  it("연말 예상 칸 합 = 결산 기준일까지 판관비(감가상각비 뺌) + 남은 판관비: 근거 달에만 있는 계정도 줄로(1월, 작년 12월 근거)", () => {
    const dec = normalizeJournal([tr("20261210", "80100", "급여", 1000), tr("20261212", "82100", "보험료", 500)]).lines;
    const jan = normalizeJournal([tr("20270105", "80100", "급여", 300)]).lines;
    const rm = remainingForecast({ year: 2027, basis: "20270115", open: true, lines: jan, prevLines: dec, projects: [], res: null, budget: [], costBasis: "요청" });
    const t2 = costTrend(costPair(jan, dec, { year: "2027", from: 1, to: 1 }), rm);
    expect(t2.rows.reduce((n, r) => n + (r.yearEnd ?? 0), 0)).toBe(300 + rm.sga);
    expect(t2.rows.find((r) => r.code === "82100")?.now).toBe(0);
  });
});

describe("경영 살핌 인건비 추세: 급여·상여·퇴직급여(801~806)를 비용표 계정 값에서 달별로(새로 더하지 않음)", () => {
  const e = (date: string, code: string, name: string, debit: number, credit = 0): RawRow => ({ ...row(date, code, name, debit, credit), cd_trade: "9", nm_trade: "거래처9" });
  const now = normalizeJournal([
    e("20260125", "80200", "직원급여(판)", 1000), e("20260225", "80200", "직원급여(판)", 1200), e("20260225", "80100", "임원급여(판)", 500),
    e("20260228", "80600", "퇴직급여(판)", 100), e("20260115", "83100", "지급수수료(판)", 70),
    e("20260120", "41200", "용역매출", 0, 4000), e("20260220", "41200", "용역매출", 0, 6000),
  ]).lines;
  const prev = normalizeJournal([
    e("20250125", "80200", "직원급여(판)", 800), e("20250225", "80200", "직원급여(판)", 800),
    e("20250120", "41200", "용역매출", 0, 5000), e("20250220", "41200", "용역매출", 0, 5000),
  ]).lines;
  const o = { year: "2026", from: 1, to: 2 };
  it("달별 인건비·작년 같은 달·합계, 늘었고 매출 대비도 오르면 주의(아낄 곳과 같은 규칙)", () => {
    const c = costPair(now, prev, o), l = costLabor(c, costSavings(c));
    expect([l.months, l.labor, l.prevLabor, l.now, l.prev]).toEqual([["202601", "202602"], [1000, 1800], [800, 800], 2800, 1600]);
    expect(l.flag).toBe("주의");   // 1600/10000 = 16% → 2800/10000 = 28%
  });
  it("작년 장부가 없으면 작년 칸 모름·주의 없음", () => {
    const c = costPair(now, null, o), l = costLabor(c, costSavings(c));
    expect([l.prevLabor, l.prev, l.flag]).toEqual([null, null, null]);
  });
  it("달별 장부 매출 monthSales: 달마다 salesTotal", () => {
    expect(monthSales(now, ["202601", "202602"])).toEqual([4000, 6000]);
  });
});

describe("outpaces: 늘었고 매출 대비도 올랐나(아낄 곳 주의 한 곳)", () => {
  it("작년 모름·매출 0 이하·줄어듦·같은 비율은 아님", () => {
    expect(outpaces(200, 100, 1000, 1000)).toBe(true);
    expect(outpaces(200, null, 1000, 1000)).toBe(false);
    expect(outpaces(200, 100, 0, 1000)).toBe(false);
    expect(outpaces(100, 200, 1000, 1000)).toBe(false);
    expect(outpaces(200, 100, 2000, 1000)).toBe(false);
    expect(outpaces(200, 0, 1000, 1000)).toBe(true);
  });
  it("매출 대비 비율이 0.2%p(매출 1억 원에 20만 원) 넘게 오른 것만: 작은 금액에는 주의를 붙이지 않는다", () => {
    expect(outpaces(12_000, 10_000, 1_000_000, 1_000_000)).toBe(true);    // 1.0% → 1.2%
    expect(outpaces(11_900, 10_000, 1_000_000, 1_000_000)).toBe(false);   // 1.0% → 1.19%
    expect(outpaces(1_900, 0, 1_000_000, 1_000_000)).toBe(false);         // 새로 생긴 계정도 같은 하한
  });
});

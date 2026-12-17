import { describe, expect, it } from "vitest";
import { normalizeJournal, type RawRow } from "../calc/journal";
import { accountList, buildCostTable, deptsOf, evidenceOf, hasSubs, subName, trialCheck } from "./table";
import { costSheet } from "./xlsx";
import { defaultPeriod } from "./ui";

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
    const ev = evidenceOf(lines, t, "64300", "202602", true);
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

describe("비용표 잠정 표시: 장부 마지막 날짜의 달과 전월(사용자 2026-12-04)", () => {
  it("오늘이 4월이라도 장부가 2월 말에 멈춰 있으면 1·2월이 잠정, 3월은 아님", async () => {
    const { renderCosts } = await import("./ui");
    const t = buildCostTable(lines.filter((l) => l.date <= "20260228"), { year: "2026", from: 1, to: 3 });
    const s = { year: "2026", from: 1, to: 3, dept: null, q: "", subs: true, sort: "", dir: 1 as const, ev: null, hideSalary: false };
    const html = renderCosts(t, s, { depts: [], years: ["2026"], today: "20260404", book: "20260228", trial: null, lines: [] });
    const heads = [...html.matchAll(/data-sort="m(\d+)"[^]*?<\/th>/g)].map((x) => [x[1], x[0].includes("잠정")]);
    expect(heads).toEqual([["1", true], ["2", true], ["3", false]]);
  });
});

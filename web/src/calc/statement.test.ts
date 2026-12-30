import { describe, expect, it } from "vitest";
import { prevYearPL, statementRows, trialTotals, withoutClosingTransfer } from "./statement";
import type { JournalLine } from "./journal";

const L = (date: string, voucher: string, account: string, debit: number, credit: number): JournalLine =>
  ({ date, voucher, account, accountName: account, debit, credit } as unknown as JournalLine);
const T = (cd: string, name: string, llp: number, rrp: number) => ({ cd_acctit: cd, nm_acctitpr: name, llp, rrp });
const trial = [
  T("10300", "보통예금", 1000, 0), T("10800", "외상매출금", 500, 0), T("", "유동자산 계", 1500, 0),
  T("20800", "차량운반구", 300, 0), T("20900", "감가상각누계액", 0, 100),
  T("25300", "미지급금", 0, 400), T("29300", "장기차입금", 0, 600),
  T("33100", "자본금", 0, 200), T("37500", "이월이익잉여금", 0, 100),
  T("40100", "매출", 0, 900), T("45101", "행사외주비", 300, 0), T("45102", "행사외주비 세목", 100, 0), T("80200", "직원급여", 100, 0),
];
const sum = (rows: { section: string; amount: number }[], ...ss: string[]) => rows.filter((r) => ss.includes(r.section)).reduce((a, r) => a + r.amount, 0);

describe("결산표(시산표 잔액)", () => {
  it("시산표 기준일 = 보고 기준일이면 잔액 그대로, 소계 줄은 빼고 세목은 계정으로 묶는다", () => {
    const rows = statementRows(trial, "20261201", [], "20261201")!;
    expect(sum(rows, "유동자산")).toBe(1500);
    expect(rows.find((r) => r.code === "20900")!.amount).toBe(-100);   // 차감 계정은 −
    expect(rows.find((r) => r.code === "45100")!.amount).toBe(400);
    expect(rows.some((r) => r.code === "45102")).toBe(false);
  });
  it("자산 − 부채 − 자본 계정 = 손익(세전 이익)", () => {
    const rows = statementRows(trial, "20261201", [], "20261201")!;
    const bs = sum(rows, "유동자산", "비유동자산") - sum(rows, "유동부채", "비유동부채") - sum(rows, "자본");
    const pl = sum(rows, "매출") - sum(rows, "원가") - sum(rows, "판관비") + sum(rows, "영업외수익") - sum(rows, "영업외비용");
    expect(bs).toBe(400); expect(pl).toBe(400);
  });
  it("보고 기준일이 시산표보다 앞이면 그 사이 분개장 줄을 뺀다(뒤면 더한다)", () => {
    const lines = [L("20261201", "1", "10800", 200, 0), L("20261201", "1", "40100", 0, 200), L("20261130", "9", "40100", 0, 50)];
    const back = statementRows(trial, "20261201", lines, "20261130")!;
    expect(back.find((r) => r.code === "40100")!.amount).toBe(700);
    expect(back.find((r) => r.code === "10800")!.amount).toBe(300);
    const fwd = statementRows(trial, "20261130", lines, "20261201")!;
    expect(fwd.find((r) => r.code === "40100")!.amount).toBe(1100);
  });
  it("시산표가 없거나 기준일을 모르면 null", () => {
    expect(statementRows(null, "20261201", [], "20261201")).toBeNull();
    expect(statementRows(trial, null, [], "20261201")).toBeNull();
  });
  it("작년 말 자산·부채 총계", () => {
    const t = trialTotals(trial)!;
    expect(t).toMatchObject({ assets: 1700, liabilities: 1000 });
    expect(t.rows.filter((r) => /자산$/.test(r.section)).reduce((s, r) => s + r.amount, 0)).toBe(1700);
    expect(t.rows.every((r) => /(자산|부채)$/.test(r.section))).toBe(true);
    expect(trialTotals(null)).toBeNull();
  });
});

describe("작년 손익(작년 분개장)", () => {
  const lines = [
    L("20250310", "1", "40100", 0, 1000), L("20250310", "1", "10800", 1100, 0),
    L("20250320", "2", "45100", 600, 0), L("20250620", "3", "80200", 100, 0),
    L("20251215", "4", "40100", 0, 500), L("20251220", "5", "90100", 0, 10), L("20251221", "6", "93100", 30, 0),
    // 결산 대체 전표: 손익 계정을 0으로 지우고 잉여금으로
    L("20251231", "99", "40100", 1500, 0), L("20251231", "99", "45100", 0, 600), L("20251231", "99", "37500", 0, 900),
  ];
  it("자본 계정 줄이 낀 전표는 통째로 빼고 손익 계정을 더한다", () => {
    expect(prevYearPL(withoutClosingTransfer(lines), "20251231")).toEqual({ revenue: 1500, cost: 700, sga: 100, nonOpIncome: 10, nonOpExpense: 30 });
  });
  it("마감 대체 전표는 부르는 쪽이 뺀 줄(prevYearJournal 의 lines)을 준다: 여기서 다시 빼지 않는다", () => {
    expect(prevYearPL(lines, "20251231").revenue).toBe(0);
  });
  it("until 날까지만", () => {
    expect(prevYearPL(withoutClosingTransfer(lines), "20251201")).toEqual({ revenue: 1000, cost: 700, sga: 100, nonOpIncome: 0, nonOpExpense: 0 });
  });
});

describe("마감 대체 전표 판별(한 곳)", () => {
  it("400 손익 계정 전표, 손익 계정과 자본 계정이 함께 있는 전표는 빼고, 자본금 납입·잉여금끼리 대체·감가상각 전표는 둔다", () => {
    const ls = [
      L("20251231", "1", "40100", 900, 0), L("20251231", "1", "40000", 0, 900),
      L("20251231", "2", "40100", 100, 0), L("20251231", "2", "37700", 0, 100),
      L("20251231", "3", "37700", 50, 0), L("20251231", "3", "37500", 0, 50),
      L("20250105", "4", "10300", 1000, 0), L("20250105", "4", "33100", 0, 1000),
      L("20251231", "5", "81800", 30, 0), L("20251231", "5", "20900", 0, 30),
    ];
    expect(withoutClosingTransfer(ls).map((l) => l.voucher)).toEqual(["3", "3", "4", "4", "5", "5"]);
  });
  it.each([2026, 2028, 2030])("%i: 현금·다른 자산 줄이 함께 있는 자본+손익 전표(투자증권 처분·증자 수수료)는 일반 거래라 남긴다", (y) => {
    const ls = [
      L(`${y}0615`, "7", "10300", 1200, 0), L(`${y}0615`, "7", "39400", 100, 0), L(`${y}0615`, "7", "17800", 0, 1000), L(`${y}0615`, "7", "90100", 0, 300),
      L(`${y}0320`, "8", "10300", 990, 0), L(`${y}0320`, "8", "83100", 10, 0), L(`${y}0320`, "8", "33100", 0, 1000),
      L(`${y}1231`, "9", "40100", 100, 0), L(`${y}1231`, "9", "37700", 0, 100),
    ];
    expect(withoutClosingTransfer(ls).map((l) => l.voucher)).toEqual(["7", "7", "7", "7", "8", "8", "8"]);
  });
  it.each([2025, 2027, 2030])("%i: 원가 대체 전표(원가 → 진행중행사 → 행사매출원가)는 빼서 계정별 원가가 그대로 남고 원가 합은 같다", (y) => {
    const d = `${y}1231`, buy = [L(`${y}0510`, "1", "63300", 700, 0), L(`${y}0510`, "1", "25300", 0, 700), L(`${y}0610`, "2", "64301", 300, 0), L(`${y}0610`, "2", "10300", 0, 300)];
    const ls = [...buy, L(d, "19", "17000", 1000, 0), L(d, "19", "63300", 0, 700), L(d, "19", "64301", 0, 300), L(d, "20", "45200", 1000, 0), L(d, "20", "17000", 0, 1000)];
    expect(withoutClosingTransfer(ls)).toEqual(buy);
    expect(prevYearPL(withoutClosingTransfer(ls), d).cost).toBe(prevYearPL(ls, d).cost);
  });
  it("진행 중인 행사가 남아 원가로 다 넘기지 않은 해는 장부 원가가 달라지므로 그대로 둔다", () => {
    const d = "20251231", ls = [L(d, "19", "17000", 1000, 0), L(d, "19", "63300", 0, 1000), L(d, "20", "45200", 600, 0), L(d, "20", "17000", 0, 600)];
    expect(withoutClosingTransfer(ls)).toEqual(ls);
  });
  it("행사매출원가(45x)로 가지 않는 재분류(원가 → 진행중행사 → 다른 원가)는 원가 대체 전표가 아니다", () => {
    const d = "20250630", ls = [L(d, "3", "17000", 500, 0), L(d, "3", "63300", 0, 500), L(d, "4", "64300", 500, 0), L(d, "4", "17000", 0, 500)];
    expect(withoutClosingTransfer(ls)).toEqual(ls);
  });
  it("선급금을 원가로 대체한 전표·재고를 산 전표는 원가 대체 전표가 아니다", () => {
    const d = "20251231", ls = [L(d, "3", "63300", 500, 0), L(d, "3", "13100", 0, 500), L(d, "4", "17000", 200, 0), L(d, "4", "10300", 0, 200)];
    expect(withoutClosingTransfer(ls)).toEqual(ls);
  });
});

describe("시산표 읽기 한 곳(trialNets·rollLines, 중복 계산 묶음 6)", () => {
  it("두 칸이 다 비면 그 계정은 모름(null), 이름은 nm_acctitpr 가 비면 nm_acctit, 처음 비지 않은 것", async () => {
    const { trialNets } = await import("./statement");
    const m = trialNets([{ cd_acctit: "10300", llp: "", rrp: "" }, { cd_acctit: "10800", nm_acctitpr: "", nm_acctit: "외상매출금", llp: 1, rrp: 0 }, { cd_acctit: "10800", nm_acctitpr: "다른 이름", llp: 1, rrp: 0 }, { cd_acctit: "103", llp: 9, rrp: 0 }]);
    expect(m.get("10300")!.net).toBeNull();
    expect(m.get("10800")).toMatchObject({ name: "외상매출금", net: 2 });
    expect(m.has("103")).toBe(false);   // 다섯 자리 계정만
  });
  it("keep 으로 거른 뒤에 key 로 묶는다(key 가 거른 코드만 받음)", async () => {
    const { trialNets } = await import("./statement");
    const seen: string[] = [];
    trialNets([{ cd_acctit: "10300", llp: 1, rrp: 0 }, { cd_acctit: "40100", llp: 0, rrp: 1 }], { keep: (c) => c.startsWith("4"), key: (c) => { seen.push(c); return c; } });
    expect(seen).toEqual(["40100"]);
  });
  it("5자리 계정 줄만, 열쇠로 묶어 차변 − 대변, 이름은 처음 읽힌 것", async () => {
    const { trialNets } = await import("./statement");
    const m = trialNets(trial, { key: (c) => c.slice(0, 3) + "00" });
    expect(m.get("45100")).toEqual({ name: "행사외주비", net: 400, codes: ["45101", "45102"] });
    expect(m.has("")).toBe(false);
    expect([...trialNets(trial, { keep: (c) => c.startsWith("1") }).keys()]).toEqual(["10300", "10800"]);
  });
  it("한쪽만 빈 칸은 0, 못 읽는 줄이 든 열쇠는 null(0으로 채우지 않음)", async () => {
    const { trialNets } = await import("./statement");
    const m = trialNets([{ cd_acctit: "10300", llp: "1,000", rrp: "" }, { cd_acctit: "10800", llp: "1,00", rrp: 0 }, { cd_acctit: "10801", llp: 5, rrp: 0 }], { key: (c) => c.slice(0, 3) });
    expect(m.get("103")!.net).toBe(1000);
    expect(m.get("108")!.net).toBeNull();
  });
  it("기준일 사이 분개장 줄: 뒤로 가면 −1, 앞으로 가면 +1", async () => {
    const { rollLines } = await import("./statement");
    const ls = [L("20261130", "1", "10300", 10, 0), L("20261205", "2", "10300", 20, 0), L("20261210", "3", "10300", 40, 0)];
    expect(rollLines(ls, "20261201", "20261205")).toEqual({ sign: 1, lines: [ls[1]] });
    expect(rollLines(ls, "20261210", "20261205")).toEqual({ sign: -1, lines: [ls[2]] });
    expect(rollLines(ls, "20261205", "20261205").lines).toEqual([]);
  });
});

// 사이트가 느리던 원인(2026-12-28): 같은 장부 줄을 날마다·요청마다 처음부터 다시 훑던 계산. 줄을 몇 번 읽는지 세어 다시 생기지 않게 막는다.
import { describe, it, expect } from "vitest";
import { ACCOUNT_CODES, groupOf, isCode, type CodeSet } from "./accounts";
import { netSince } from "./statement";
import { payProject } from "./payments";
import { linkPlanToJournal, tradeKey } from "./keys";
import type { JournalLine } from "./journal";

const line = (date: string, account: string, debit: number, credit: number, x: Partial<JournalLine> = {}): JournalLine =>
  ({ date, account, accountName: "", debit, credit, voucher: "1", seq: "1", tradeCode: "", tradeName: "", project: "", projectCode: null, remark: "", ...x }) as JournalLine;
/** 칸 하나를 읽을 때마다 센다. */
const counted = <T extends object>(xs: T[], k: keyof T) => { const n = { reads: 0 }; return { n, xs: xs.map((x) => { const v = x[k], o = { ...x }; Object.defineProperty(o, k, { get: () => { n.reads++; return v; } }); return o; }) }; };

describe("그날 뒤 증감(netSince)", () => {
  const ls = [line("20261103", "10300", 0, 30), line("20261101", "10300", 100, 0), line("20261103", "10100", 5, 0), line("20261105", "10300", 7, 0), line("20261104", "25300", 0, 999), line("20261109", "10300", 1000, 0)];
  const cash = (c: string) => isCode(c, "cash");
  it("그날 다음 날부터 끝 날까지의 차변 − 대변", () => {
    const net = netSince(ls, "20261105", cash);
    expect(["20261031", "20261101", "20261102", "20261103", "20261104", "20261105", "20261201"].map(net)).toEqual([82, -18, -18, 7, 7, 0, 0]);
  });
  it("날을 몇 번 물어도 장부 줄은 한 번만 읽는다", () => {
    const { n, xs } = counted(ls, "account"), net = netSince(xs, "20261105", cash);
    for (let d = 1; d <= 30; d++) net(`202611${String(d).padStart(2, "0")}`);
    expect(n.reads).toBeLessThanOrEqual(xs.length);
  });
});

it("요청마다 프로젝트를 찾아도 프로젝트 목록은 한 번만 읽는다", () => {
  const { n, xs } = counted([{ code: "P1", proNum: "11" }, { code: "P2", proNum: "22" }, { code: "P3", proNum: "" }], "proNum");
  expect(payProject({ pro_num: "22" }, xs)).toEqual({ code: "P2", conflict: false });
  const once = n.reads;
  for (let i = 0; i < 50; i++) payProject({ pro_num: "11" }, xs);
  expect(n.reads).toBe(once);
  expect(payProject({ pro_num: "11", 행사명: "[P2] 행사" }, xs)).toEqual({ code: null, conflict: true });
  expect(payProject({ 행사명: "[P2] 행사" }, xs)).toEqual({ code: "P2", conflict: false });
});

it("자금계획을 여러 번 이어도 같은 장부는 한 번만 읽는다", () => {
  const { n, xs } = counted([line("20261101", "25300", 0, 300, { tradeCode: "0000000002" })], "tradeCode");
  const plan = [{ id: "p", direction: "out" as const, amount: 300, tradeCode: "2", remark: "지급 - 0000000002-2026110101-[지급예정일:2026.12.11]" }];
  const prev = [line("20251101", "25300", 0, 300, { tradeCode: "2" })];
  const a = linkPlanToJournal(plan, xs), once = n.reads;
  expect(linkPlanToJournal(plan, xs)).toEqual(a);
  expect(n.reads).toBe(once);
  // 작년 줄을 함께 보는 것은 다른 묶음
  const old = [{ ...plan[0]!, remark: "지급 - 0000000002-2025110101-[지급예정일:2026.12.11]" }];
  expect(linkPlanToJournal(old, xs)[0]!.status).toBe("장부에 없음");
  expect(linkPlanToJournal(old, xs, prev)[0]!.status).toBe("하나");
});

it("계정 묶음 판단은 표 그대로다(모든 앞 세 자리 × 모든 묶음)", () => {
  const sets = Object.keys(ACCOUNT_CODES) as CodeSet[];
  for (let p = 100; p < 1000; p++) for (const code of [`${p}00`, `${p}07`, `${p}`]) for (const s of sets)
    if (isCode(code, s) !== (ACCOUNT_CODES[s].prefixes as readonly string[]).includes(String(p))) throw new Error(`${code} ${s}`);
  for (const bad of ["", "10", "1030", "103000", "1030a", "가나다"]) { expect(isCode(bad, "cash"), bad).toBe(false); expect(groupOf(bad)).toBeNull(); }
});

it("거래처코드 열쇠는 숫자면 앞 0 을 떼고, 아니면 그대로", () => {
  expect(["0000000256", "256", "0", "000", "", " 012 ", "A01", "01A", "０1", 7, null, undefined].map((v) => tradeKey(v))).toEqual(["256", "256", "", "", "", "12", "A01", "01A", "０1", "7", "", ""]);
});

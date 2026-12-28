// 사이트가 느리던 원인(2026-12-28): 같은 장부 줄을 날마다·요청마다 처음부터 다시 훑던 계산. 줄을 몇 번 읽는지 세어 다시 생기지 않게 막는다.
import { describe, it, expect } from "vitest";
import { ACCOUNT_CODES, groupOf, isCode, type CodeSet } from "./accounts";
import { netSince } from "./statement";
import { payProject } from "./payments";
import { linkPlanToJournal, tradeKey } from "./keys";
import { dupGroupsOf } from "./dupvouchers";
import { requestsVsJournal } from "./reconcile";
import type { CardUse } from "./recurring";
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

// 날짜·금액으로 묶어 찾는 것이 옛 방식(물을 때마다 전부 훑기)과 같은 답인지, 겹치는 값이 많은 가짜 장부를 여럿 만들어 견준다.
describe("묶어 찾기 = 전부 훑기", () => {
  /** 차례가 늘 같은 난수(실패를 다시 볼 수 있게). */
  const dice = (seed: number) => { let s = seed; return <T>(xs: readonly T[]): T => { s = (s * 1103515245 + 12345) % 2147483648; return xs[Math.floor((s / 2147483648) * xs.length)]!; }; };

  it("중복 전표: 카드 승인이 필요한 수를 같은 날·금액·거래처·카드 전표 전부에서 센다", () => {
    let byCard = 0, asked = 0;
    for (let seed = 1; seed <= 200; seed++) {
      const pick = dice(seed);
      const vs = Array.from({ length: 12 }, (_, i) => ({ no: String(i + 1), date: pick(["20261101", "20261102"]), shop: pick(["11", "12"]), card: pick(["91", "92"]), amt: pick([100, 200]), pj: pick(["P1", "P2"]) }));
      const lines = vs.flatMap((v) => [line(v.date, "81100", v.amt, 0, { voucher: v.no, seq: "1", tradeCode: v.shop, project: v.pj }), line(v.date, "26200", 0, v.amt, { voucher: v.no, seq: "2", tradeCode: v.card, project: v.pj })]);
      const cards: CardUse[] = Array.from({ length: 14 }, () => ({ date: pick(["20261101", "20261102"]), card: pick(["91", "92"]), shop: pick(["11", "12"]), shopName: "", acct: "", acctName: "", state: "2", amount: pick([100, 200]), cost: true }));
      const got = dupGroupsOf(lines, {}, cards).all;
      const want = vs.filter((v, i) => { const same = vs.filter((x) => x.date === v.date && x.shop === v.shop && x.card === v.card && x.amt === v.amt && x.pj === v.pj); return same.length > 1 && same[0] === vs[i]; });
      expect(got.length, `씨앗 ${seed}`).toBe(want.length);
      for (const v of want) {
        const need = vs.filter((x) => x.date === v.date && x.amt === v.amt && x.shop === v.shop && x.card === v.card).length;
        const has = cards.filter((c) => c.date === v.date && c.amount === v.amt && c.shop === v.shop && c.card === v.card).length;
        const rule = got.find((g) => g.vouchers.includes(v.no))!.v.rule;
        expect(rule, `씨앗 ${seed} 전표 ${v.no}`).toBe(has >= need ? "dup-card" : "dup");
        if (has >= need) byCard++; else asked++;
      }
    }
    expect(Math.min(byCard, asked)).toBeGreaterThan(20);   // 두 답이 모두 나와야 견준 것이다
  });

  it("지급 요청: 출금 전표 후보가 장부 전체에서 거래처·금액·프로젝트·등록일로 찾은 것과 차례까지 같다", () => {
    const seen = { paid: 0, ambiguous: 0, unpaid: 0 };
    for (let seed = 1; seed <= 200; seed++) {
      const pick = dice(seed);
      const vs = Array.from({ length: 10 }, (_, i) => ({ no: String(i + 1), date: pick(["20261103", "20261105", "20261109"]), shop: pick(["가", "나"]), amt: pick([100, 200, 300]), pj: pick([null, "P1", "P2"]) }));
      const code = { 가: "11", 나: "12" } as Record<string, string>;
      const lines = vs.flatMap((v) => [line(v.date, "25300", v.amt, 0, { voucher: v.no, seq: "1", tradeCode: code[v.shop]!, tradeName: v.shop, projectCode: v.pj }), line(v.date, "10300", 0, v.amt, { voucher: v.no, seq: "2", projectCode: v.pj })]);
      const q = { shop: pick(vs).shop, amt: pick([100, 200, 300]), pj: pick(["P1", "P2"]), reg: pick(["2026-11-01", "2026-11-04"]) };
      const r = requestsVsJournal([{ 번호: "1", 행사명: `[${q.pj}]`, 파트너: q.shop, 금액: String(q.amt), 등록일: `${q.reg} 09:00:00` }], lines, "20261130");
      const all = [...vs].sort((a, b) => a.date.localeCompare(b.date)).filter((v) => v.shop === q.shop && v.amt === q.amt && (!v.pj || v.pj === q.pj) && v.date >= q.reg.replace(/-/g, ""));
      const mine = all.filter((v) => v.pj === q.pj), one = all.length === 1 ? all[0] : mine.length === 1 ? mine[0] : undefined;
      const say = `씨앗 ${seed}`;
      expect(r.paid.map((p) => p.voucher), say).toEqual(one ? [one.no] : []);
      expect(r.ambiguous.length, say).toBe(!one && all.length > 1 ? 1 : 0);
      expect(r.unpaid.length, say).toBe(all.length ? 0 : 1);
      expect((r.candidates["pay:n1"] ?? []).map((c) => c.voucher), say).toEqual(all.length > 1 ? all.map((v) => v.no) : []);
      seen[one ? "paid" : all.length ? "ambiguous" : "unpaid"]++;
    }
    expect(Math.min(...Object.values(seen))).toBeGreaterThan(20);
  });
});

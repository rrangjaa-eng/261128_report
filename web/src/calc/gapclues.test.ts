import { describe, it, expect } from "vitest";
import { afterWithholding, fitsPay as projectFitsPay } from "./projects";
import { billedElsewhere, gapClues, CLUE_RULES, fitsPay, fitsBundle, type ClueInput, type ClueRow, type CluePay, type SaleRow } from "./gapclues";
import type { JournalLine } from "./journal";
/** 모든 프로젝트의 견적·매출(차이 표에 없는 것도). */
const P = (code: string, quote: number, revenue: number, client: string | null = null) => ({ code, quote, revenue, client });
const W = { rates: [0.03, 0.08], local: 0.1 } as const;

let n = 0;
/** 가짜 분개장 줄. kind: rev(매출 40100) · cost(원가 45100) · sga(판관비 81100). */
const L = (o: { kind: "rev" | "cost" | "sga"; amt: number; code?: string | null; trade?: string; date?: string; voucher?: string; acc?: string }): JournalLine => {
  const acc = o.kind === "rev" ? "40100" : o.kind === "cost" ? "45100" : "81100";
  const rev = o.kind === "rev";
  return { date: o.date ?? "20261010", voucher: o.voucher ?? `v${++n}`, seq: String(++n), account: acc, accountName: o.acc ?? (rev ? "매출" : o.kind === "cost" ? "행사소품비(도)" : "여비교통비_주차비(판)"),
    debit: rev ? (o.amt < 0 ? -o.amt : 0) : o.amt, credit: rev ? (o.amt > 0 ? o.amt : 0) : 0, tradeCode: o.trade ?? "00100", tradeName: `가상거래처${o.trade ?? "00100"}`, remark: "",
    project: o.code ? `[1][${o.code}] 가상` : "", projectCode: o.code === undefined ? "A" : o.code, wehagoProject: null, dept: "", deptCode: null, deptName: "" };
};
const row = (o: Partial<ClueRow & SaleRow> = {}): ClueRow & SaleRow => ({ code: "A", quote: 10_000_000, budget: 7_000_000, revenue: 10_000_000, cost: 7_000_000, diff: 0, parts: [], event: "20261001", costScope: true, ...o });
const pay = (o: Partial<CluePay> & { id: string; amount: number }): CluePay => ({ code: "A", trade: "00100", partner: "가상거래처", status: "matched", ...o });
const run = (r: ClueRow & SaleRow, lines: JournalLine[], pays: CluePay[] = [], o: Partial<ClueInput> = {}) =>
  gapClues({ asOf: "20261208", rows: [r], projects: [r], lines, pays, linked: new Set(), ...o }).get("A")!;
const rules = (cs: ReturnType<typeof run>) => cs.map((c) => c.rule);

describe("프로젝트 차이 건별 추정 원인(사용자 2026-12-08)", () => {
  it("원인 종류 목록은 이름이 겹치지 않는다", () => {
    expect(new Set(CLUE_RULES.map((r) => r.key)).size).toBe(CLUE_RULES.length);
    expect(new Set(CLUE_RULES.map((r) => r.name)).size).toBe(CLUE_RULES.length);
  });
  it("요청과 장부 금액이 같은 건: 같음·÷1.1·원천세 뗀 금액", () => {
    expect(fitsPay(1_000_000, 1_100_000, W)).toBe(true);
    expect(fitsPay(1_000_000, 967_000, W)).toBe(true);
    expect(fitsPay(1_000_000, 900_000, W)).toBe(false);
    // 원천세는 세금 끝수까지 정확히(사용자 카드 2026-12-16): 손익·프로젝트 맞추기(afterWithholding)와 같은 셈
    expect(fitsPay(1_234_567, 1_193_837, W)).toBe(true);    // 3.3%: 소득세 37,030 · 지방 3,700
    expect(fitsPay(1_234_567, 1_193_827, W)).toBe(false);   // 10원 어긋나면 다른 건
    expect(fitsPay(1_234_567, 1_125_937, W)).toBe(true);    // 8.8%: 소득세 98,760 · 지방 9,870
  });
  it("÷1.1 허용은 끝수(1원 미만)만 — 손익·프로젝트 맞추기와 같은 함수(코덱스 검토 M07)", () => {
    expect(fitsPay(9_999, 11_000, W)).toBe(false);   // 11,000 ÷ 1.1 = 10,000 딱 떨어짐 → 1원 차이는 다른 건
    expect(fitsPay(10_000, 11_001, W)).toBe(true);   // 10,000.9… 끝수 버림
    expect(fitsPay(10_001, 11_001, W)).toBe(true);   // 끝수 올림
    expect(fitsPay).toBe(projectFitsPay);
  });
  it("묶음 지급: 요청마다 원천세를 따로 뗐으면 장부 총액과 요청 합계는 끝수만큼 어긋나도 같은 건(검토 2026-12-16)", () => {
    const gross = [333_333, 444_444, 555_555], line = gross.reduce((a, b) => a + b, 0);
    const nets = gross.map((g) => afterWithholding(g, 0.03, 0.1));
    expect(nets.reduce((a, b) => a + b, 0)).not.toBe(afterWithholding(line, 0.03, 0.1));   // 총액에서 한 번 뗀 것과는 다름
    expect(fitsBundle(line, nets, W)).toBe(true);
    expect(fitsBundle(line + 1, nets, W)).toBe(false);                                  // 원 단위로 정확히
    expect(fitsBundle(line, [nets[0]! + 10, nets[1]!, nets[2]!], W)).toBe(false);
    expect(fitsBundle(1_100_000, [600_000, 500_000], W)).toBe(true);                     // 원천세 없는 합계는 예전처럼
    expect(fitsBundle(1_234_567, [1_193_837], W)).toBe(fitsPay(1_234_567, 1_193_837, W));
  });
  describe("재작년 매출 줄(older)은 이 코드의 계산서 장수·거래처로만 쓴다", () => {
    const o = { older: [L({ kind: "rev", amt: 4_000_000, date: "20241210", trade: "00777" }), L({ kind: "rev", amt: 4_000_000, date: "20241210", trade: "00777" }), L({ kind: "cost", amt: 500_000, date: "20241211" }), L({ kind: "rev", amt: 1_000_000, date: "20241212", trade: "00777", code: null })] };
    const cs = run(row({ revenue: 9_000_000 }), [L({ kind: "rev", amt: 1_000_000 })], [], o);
    it("장수와 근거 줄에 들어간다", () => { const c = cs.find((x) => x.rule === "rev_partial")!; expect(c.text).toContain("계산서 3장"); expect(c.lines).toHaveLength(3); });
    it("중복 의심·원가 단서·코드 없는 매출 후보에는 넣지 않는다", () => { expect(rules(cs)).toEqual(["rev_partial"]); });
    it("재작년 매출의 거래처로 코드 없는 올해 매출을 찾는다", () => {
      const c = run(row({ revenue: 8_000_000 }), [L({ kind: "rev", amt: 2_000_000, code: null, trade: "00777" })], [], { older: o.older.slice(0, 2) });
      expect(rules(c)).toContain("rev_nocode");
    });
  });
  it("매출 계산서 없음: 행사일이 지났으면 발행 누락", () => {
    const c = run(row({ revenue: 0 }), []);
    expect(c[0]!.rule).toBe("rev_none");
    expect(c[0]!.text).toContain("행사일(10/01)이 지났는데");
  });
  it("장부 매출 = 견적 ÷ 1.1 → 견적을 부가세 포함으로 적음", () => {
    expect(rules(run(row({ quote: 11_000_000, revenue: 10_000_000 }), [L({ kind: "rev", amt: 10_000_000 })]))).toContain("rev_vat");
  });
  it("일부만 발행 + 같은 거래처의 코드 없는 계산서", () => {
    const cs = run(row({ revenue: 6_000_000 }), [L({ kind: "rev", amt: 6_000_000 }), L({ kind: "rev", amt: 4_000_000, code: null })]);
    expect(rules(cs)).toEqual(expect.arrayContaining(["rev_partial", "rev_nocode"]));
    expect(cs.find((c) => c.rule === "rev_nocode")!.lines[0]!.project).toBe("코드 없음");
  });
  it("견적보다 더 발행: 한 장이 다른 프로젝트 견적과 같고 그 프로젝트 매출이 모자람", () => {
    const cs = run(row({ revenue: 13_000_000 }), [L({ kind: "rev", amt: 10_000_000 }), L({ kind: "rev", amt: 3_000_000 })], [],
      { projects: [P("A", 10_000_000, 13_000_000), P("B", 3_000_000, 0)] });
    expect(rules(cs)).toEqual(expect.arrayContaining(["rev_over", "rev_other_quote"]));
    expect(cs.find((c) => c.rule === "rev_other_quote")!.text).toContain("[B]");
  });
  it("계산서가 견적보다 더 발행된 다른 프로젝트 코드로 들어감", () => {
    const cs = run(row({ revenue: 6_000_000 }), [L({ kind: "rev", amt: 6_000_000 }), L({ kind: "rev", amt: 4_000_000, code: "B" })], [],
      { projects: [P("A", 10_000_000, 6_000_000), P("B", 1_000_000, 5_000_000)] });
    expect(rules(cs)).toContain("rev_othercode");
  });
  it("같은 거래처 두 프로젝트가 똑같이 모자라면 어느 쪽 몫인지 몰라 둘 다 「모두 설명됨」이 아니다", () => {
    const B = row({ code: "B", revenue: 6_000_000 }), lines = [L({ kind: "rev", amt: 6_000_000 }), L({ kind: "rev", amt: 6_000_000, code: "B" }), L({ kind: "rev", amt: 4_000_000, code: null })];
    const out = gapClues({ asOf: "20261208", rows: [row({ revenue: 6_000_000 }), B], projects: [P("A", 10_000_000, 6_000_000), P("B", 10_000_000, 6_000_000)], lines, pays: [], linked: new Set() });
    for (const [k, other] of [["A", "B"], ["B", "A"]] as const) {
      const b = out.get(k)!.find((c) => c.rule === "rev_nocode")!.billed!;
      expect(b.all).toBe(false); expect(b.text).toContain(`[${other}]`);
    }
  });
  it("견적에 부가세가 들어 있어도 공급가까지 10만 원 넘게 덜 끊겼으면 다 설명된 것이 아니다", () => {
    const of = (revenue: number) => run(row({ quote: 110_000_000, revenue }), [L({ kind: "rev", amt: revenue })]).find((c) => c.rule === "rev_vat")!.billed!;
    expect(of(99_950_000).all).toBe(true);
    expect(of(100_150_000).all).toBe(true);
    expect(of(99_900_000).all).toBe(true);    // 딱 10만 원은 안쪽
    expect(of(99_899_999).all).toBe(false);
    expect(of(99_800_000)).toMatchObject({ all: false, amount: 10_000_000 });   // 부가세 몫 1,000만 원만 설명되고 20만 원은 남는다
  });
  it("다른 코드에 들어간 계산서를 같은 거래처의 다른 프로젝트도 받을 수 있으면 어느 쪽도 다 설명된 것이 아니다", () => {
    const v = 4_000_000;
    for (const [bQuote, cQuote] of [[v, 10_000_000], [4_400_000, 10_000_000]] as const) {   // B 견적 = 계산서, B 견적 ÷ 1.1 = 계산서
      const out = gapClues({ asOf: "20261208", rows: [row({ revenue: 10_000_000 + v }), row({ code: "B", quote: bQuote, revenue: 0, client: "00100" }), row({ code: "C", quote: cQuote, revenue: 6_000_000 })],
        projects: [P("A", 10_000_000, 10_000_000 + v), P("B", bQuote, 0, "00100"), P("C", cQuote, 6_000_000)],
        lines: [L({ kind: "rev", amt: 10_000_000 }), L({ kind: "rev", amt: v }), L({ kind: "rev", amt: 6_000_000, code: "C" })], pays: [], linked: new Set() });
      const b = billedElsewhere(out);
      expect(b.get("B")).toMatchObject({ all: false, text: expect.stringContaining("[C]") });
      expect(b.get("C")).toMatchObject({ all: false, text: expect.stringContaining("[B]") });
    }
  });
  /** A(견적 1,000만)에 다른 프로젝트 B 의 계산서 v 가 들어간 경우. extra 는 그 밖의 프로젝트와 줄. */
  const misfiled = (o: { quote: number; v: number; own?: number; client?: string; extra?: { row: ClueRow & SaleRow; line: JournalLine }[] }) => {
    const own = o.own ?? 10_000_000, rows = [row({ revenue: own + o.v }), row({ code: "B", quote: o.quote, revenue: 0, client: o.client ?? "00100" }), ...(o.extra ?? []).map((x) => x.row)];
    return billedElsewhere(gapClues({ asOf: "20261208", rows, projects: rows,
      lines: [L({ kind: "rev", amt: own }), L({ kind: "rev", amt: o.v }), ...(o.extra ?? []).map((x) => x.line)], pays: [], linked: new Set() })).get("B")!;
  };
  it("공급가까지 다 끊긴 프로젝트는 남은 부가세가 계산서와 같아도 그 계산서의 경쟁자가 아니다", () => {
    const C = { row: row({ code: "C", quote: 11_000_000, revenue: 10_000_000 }), line: L({ kind: "rev", amt: 10_000_000, code: "C" }) };
    expect(misfiled({ quote: 1_000_000, v: 1_000_000, extra: [C] }).all).toBe(true);
  });
  it("다른 코드에 들어간 계산서가 견적 ÷ 1.1 이면 부가세 몫이 남아도 설명된 것이고, 견적과 같다고 하지 않는다", () => {
    expect(misfiled({ quote: 5_500_000, v: 5_500_000 })).toMatchObject({ all: true, text: expect.stringContaining("견적과 같은") });
    expect(misfiled({ quote: 5_500_000, v: 5_000_000 })).toMatchObject({ all: true, text: expect.stringContaining("견적 ÷ 1.1") });
  });
  it("다른 코드에 든 계산서는 거래처가 같고, 그 코드가 그만큼 더 끊겼을 때만 다 설명된 것이다", () => {
    expect(misfiled({ quote: 4_000_000, v: 4_000_000 }).all).toBe(true);
    expect(misfiled({ quote: 4_000_000, v: 4_000_000, client: "00200" })).toMatchObject({ all: false, text: expect.stringContaining("금액만 같음") });
    expect(misfiled({ quote: 4_000_000, v: 4_000_000, own: 6_100_000 }).all).toBe(false);   // 견적보다 10만 원만 더 끊김 = 제 계산서로 봄
  });
  it("받을 쪽 프로젝트가 차이 표에 없어도(매출 모자람 = 원가 모자람이라 이익 차이 0) 거래처와 모자란 금액을 안다", () => {
    const out = gapClues({ asOf: "20261208", rows: [row({ revenue: 14_000_000 })], projects: [P("A", 10_000_000, 14_000_000), P("B", 4_000_000, 0, "00100")],
      lines: [L({ kind: "rev", amt: 10_000_000 }), L({ kind: "rev", amt: 4_000_000 })], pays: [], linked: new Set() });
    expect(billedElsewhere(out).get("B")).toMatchObject({ all: true, amount: 4_000_000 });
  });
  it("차이 표에 없는 프로젝트도 같은 계산서를 받을 수 있으면 어느 쪽 몫인지 모른다", () => {
    const out = gapClues({ asOf: "20261208", rows: [row({ revenue: 6_000_000 })], projects: [P("A", 10_000_000, 6_000_000), P("C", 4_000_000, 0, "00100")],
      lines: [L({ kind: "rev", amt: 6_000_000 }), L({ kind: "rev", amt: 4_000_000, code: null })], pays: [], linked: new Set() });
    expect(billedElsewhere(out).get("A")).toMatchObject({ all: false, text: expect.stringContaining("[C]") });
  });
  it("계산서 한 장이 두 프로젝트를 모두 설명하는 근거로 쓰이지 않는다(한쪽은 그 한 장, 다른 쪽은 여러 장의 합). 표에 놓인 순서와 상관없다", () => {
    const rs = [row({ revenue: 16_000_000 }), row({ code: "B", quote: 4_000_000, revenue: 0, client: "00100" }), row({ code: "C", quote: 10_000_000, revenue: 4_000_000 })];
    const lines = [L({ kind: "rev", amt: 10_000_000 }), L({ kind: "rev", amt: 4_000_000 }), L({ kind: "rev", amt: 2_000_000 }), L({ kind: "rev", amt: 4_000_000, code: "C" })];
    for (const rows of [rs, [...rs].reverse()]) {
      const b = billedElsewhere(gapClues({ asOf: "20261208", rows, projects: rows, lines, pays: [], linked: new Set() }));
      expect(b.get("B")).toMatchObject({ all: false, text: expect.stringContaining("[C]") });
      expect(b.get("C")).toMatchObject({ all: false, text: expect.stringContaining("[B]") });
    }
  });
  it("한 프로젝트를 다 설명하는 계산서는 금액이 안 맞는 다른 프로젝트의 근거로 또 보이지 않는다", () => {
    const rs = [row({ code: "C", quote: 15_000_000, revenue: 6_000_000 }), row({ code: "B", quote: 4_000_000, revenue: 0, client: "00100" }), row({ revenue: 14_000_000 })];
    const lines = [L({ kind: "rev", amt: 10_000_000 }), L({ kind: "rev", amt: 4_000_000 }), L({ kind: "rev", amt: 6_000_000, code: "C" })];
    for (const rows of [rs, [...rs].reverse()]) {
      const b = billedElsewhere(gapClues({ asOf: "20261208", rows, projects: rows, lines, pays: [], linked: new Set() }));
      expect(b.get("B")!.all).toBe(true);
      expect(b.get("C")).toBeUndefined();
    }
  });
  it("계산서를 먼저 가져간 프로젝트를 빼고 남은 것으로 다시 맞춘다: 금액이 안 맞는 프로젝트가 먼저 놓여도 결과가 같다", () => {
    const X = row({ code: "X", quote: 13_000_000 }), B = row({ code: "B", quote: 19_000_000 }), A = row({ quote: 30_000_000 });
    const lines = [...["X", "B", "A"].map((code) => L({ kind: "rev", amt: 10_000_000, code })), ...[3, 4, 5].map((n) => L({ kind: "rev", amt: n * 1_000_000, code: null }))];
    const seen = [[X, B, A], [X, A, B], [B, X, A], [B, A, X], [A, X, B], [A, B, X]].map((rows) => {
      const b = billedElsewhere(gapClues({ asOf: "20261208", rows, projects: rows, lines, pays: [], linked: new Set() }));
      return [b.get("X"), b.get("B"), b.get("A")];
    });
    for (const [x, b, a] of seen) { expect(x).toMatchObject({ all: true, amount: 3_000_000 }); expect(b).toMatchObject({ all: true, amount: 9_000_000 }); expect(a).toBeUndefined(); }
  });
  it("계산서 중복·매출 취소", () => {
    const cs = run(row({ revenue: 10_000_000, quote: 10_000_000 }), [L({ kind: "rev", amt: 5_000_000 }), L({ kind: "rev", amt: 5_000_000 }), L({ kind: "rev", amt: -1_000_000 }), L({ kind: "rev", amt: 1_000_000 })]);
    expect(rules(cs)).toEqual(expect.arrayContaining(["rev_dup", "rev_cancel"]));
  });
  it("이 프로젝트 요청이 장부에서는 다른 프로젝트 코드로 입력됨(약 40만원)", () => {
    const cs = run(row({ cost: 6_600_000 }), [L({ kind: "cost", amt: 400_000, code: "B", trade: "00200" })], [pay({ id: "pay:7", amount: 440_000, trade: "00200", status: "stale", partner: "가상협력사" })]);
    const c = cs.find((x) => x.rule === "req_elsewhere")!;
    expect(c.text).toContain("#7");
    expect(c.text).toContain("[B]");
    expect(c.amount).toBe(400_000);
  });
  it("요청은 화면 번호로 적는다: 고유 키(quo_num)가 아니라 목록 번호(2026-12-17)", () => {
    const cs = run(row({ cost: 6_600_000 }), [L({ kind: "cost", amt: 400_000, code: "B", trade: "00200" })], [pay({ id: "pay:q4836_4837", no: "2027-3", amount: 440_000, trade: "00200", status: "stale", partner: "가상협력사" })]);
    const c = cs.find((x) => x.rule === "req_elsewhere")!;
    expect(c.text).toContain("#2027-3");
    expect(c.text).not.toContain("q4836");
  });
  it("이 코드 원가 줄이 다른 프로젝트 요청 건", () => {
    const l = L({ kind: "cost", amt: 500_000, trade: "00300" });
    const cs = run(row({ cost: 7_500_000 }), [l], [pay({ id: "pay:8", code: "B", amount: 550_000, trade: "00300", status: "pending" })]);
    expect(rules(cs)).toContain("cost_other_req");
    expect(rules(cs)).not.toContain("cost_unreq");   // 같은 줄은 한 단서에서만
  });
  it("여러 요청을 한 번에 지급·요청과 금액이 조금 다름", () => {
    const a = L({ kind: "cost", amt: 300_000, trade: "00400" }), b = L({ kind: "cost", amt: 95_000, trade: "00500" });
    const cs = run(row({ cost: 7_395_000 }), [a, b], [pay({ id: "pay:1", amount: 110_000, trade: "00400", status: "pending" }), pay({ id: "pay:2", amount: 220_000, trade: "00400", status: "pending" }),
      pay({ id: "pay:3", amount: 100_000, trade: "00500", status: "pending" })]);
    expect(rules(cs)).toEqual(expect.arrayContaining(["req_bundle", "req_amount_off"]));
  });
  it("판관비 계정으로 입력·같은 전표에 코드 빠진 줄·원가 중복", () => {
    const cs = run(row({ cost: 8_000_000 }), [L({ kind: "sga", amt: 120_000 }), L({ kind: "cost", amt: 50_000, voucher: "X" }), L({ kind: "cost", amt: 30_000, voucher: "X", code: null }),
      L({ kind: "cost", amt: 70_000 }), L({ kind: "cost", amt: 70_000 })]);
    expect(rules(cs)).toEqual(expect.arrayContaining(["cost_sga", "voucher_nocode", "cost_dup", "cost_unreq"]));
  });
  it("원가가 적을 때: 카드 부가세 몫·아직 요청 안 함·승인 전 요청", () => {
    const cs = run(row({ cost: 4_000_000 }), [], [pay({ id: "pay:4", amount: 1_100_000, partner: "법인카드(가상)", status: "matched" }), pay({ id: "pay:5", amount: 2_200_000, status: "pending" })]);
    expect(rules(cs)).toEqual(expect.arrayContaining(["card_vat", "req_not_yet", "req_pending"]));
    // 카드 요청은 실행가에 부가세까지 들어 있어 ÷1.1 하지 않음(카드 부가세 몫과 두 번 세지 않게): 7,000,000 − 1,100,000 − 2,000,000
    expect(cs.find((c) => c.rule === "req_not_yet")!.amount).toBe(3_900_000);
  });
  it("남은 원가 차이와 같은 금액 줄이 다른 곳에 하나", () => {
    const cs = run(row({ cost: 6_600_000, parts: [{ key: "cost_less", amount: 400_000 }] }), [L({ kind: "cost", amt: 400_000, code: null, trade: "00900" })], [pay({ id: "pay:9", amount: 100, trade: "00900" })]);
    expect(rules(cs)).toContain("same_amount");
  });
  it("같은 금액 줄이라도 이 프로젝트와 거래처 코드가 안 겹치면 짚지 않는다", () => {
    const cs = run(row({ cost: 6_600_000, parts: [{ key: "cost_less", amount: 400_000 }] }), [L({ kind: "cost", amt: 400_000, code: null, trade: "00900" })]);
    expect(rules(cs)).not.toContain("same_amount");
  });
  it("근거 줄 날짜는 YYYY-MM-DD", () => {
    const cs = run(row({ revenue: 6_000_000 }), [L({ kind: "rev", amt: 6_000_000, date: "20261010" })]);
    expect(cs.find((c) => c.rule === "rev_partial")!.lines[0]!.date).toBe("2026-10-10");
  });
  it("중복 판정은 중복 의심 전표 점검과 같은 규칙(중복 계산 묶음 8): 다른 날 같은 금액 계산서(매달 계산서)는 중복이 아니다", () => {
    const cs = run(row({ revenue: 12_000_000 }), [L({ kind: "rev", amt: 6_000_000, date: "20261010", voucher: "1" }), L({ kind: "rev", amt: 6_000_000, date: "20261110", voucher: "1" })]);
    expect(rules(cs)).not.toContain("rev_dup");
    expect(cs.find((c) => c.rule === "rev_over")!.text).toContain("계산서 2장");
  });
  it("같은 날 같은 계산서 두 장 중 한 장이 취소됐으면 중복이 아니다 / 확인함으로 내린 묶음은 짚지 않는다", () => {
    const a = L({ kind: "rev", amt: 5_000_000, voucher: "1" }), b = L({ kind: "rev", amt: 5_000_000, voucher: "2" });
    const cancel: JournalLine = { ...b, voucher: "3", seq: "c", debit: 0, credit: -5_000_000 };
    expect(rules(run(row(), [a, b, cancel]))).not.toContain("rev_dup");
    expect(rules(run(row(), [a, b]))).toContain("rev_dup");
    expect(rules(run(row(), [a, b], [], { dupSeen: { "dup:20261010:1,2": { at: "" } } }))).not.toContain("rev_dup");
  });
  it("한 요청은 한 추정에만: 묶음 지급에 쓴 요청은 금액이 조금 다름에 다시 안 나옴", () => {
    const ls = [L({ kind: "cost", amt: 3_000_000 }), L({ kind: "cost", amt: 1_950_000 })];
    const ps = [pay({ id: "pay:1", amount: 2_000_000, status: "stale" }), pay({ id: "pay:2", amount: 1_000_000, status: "stale" })];
    const cs = run(row({ cost: 4_950_000 }), ls, ps);
    const ids = cs.flatMap((c) => c.reqs.map((q) => q.id));
    expect(rules(cs)).toContain("req_bundle");
    expect(new Set(ids).size).toBe(ids.length);
  });
  it("오늘 뒤 날짜 전표", () => {
    expect(rules(run(row(), [L({ kind: "cost", amt: 10_000, date: "20261231" })]))).toContain("future_date");
  });
  it("팀장 승인 전 프로젝트는 원가 쪽을 짚지 않는다(사용자 2026-12-04)", () => {
    const cs = run(row({ costScope: false, cost: 9_000_000 }), [L({ kind: "cost", amt: 2_000_000 }), L({ kind: "sga", amt: 100_000 })]);
    expect(cs.some((c) => CLUE_RULES.find((r) => r.key === c.rule)!.side === "원가")).toBe(false);
  });
  it("영향 금액이 큰 순", () => {
    const cs = run(row({ revenue: 0, cost: 8_000_000 }), [L({ kind: "sga", amt: 120_000 }), L({ kind: "cost", amt: 1_000_000 })]);
    expect(cs.map((c) => c.amount)).toEqual([...cs.map((c) => c.amount)].sort((a, b) => b - a));
  });
});

describe("요청·행사보다 훨씬 앞선 전표는 짚지 않는다(사용자 카드 2026-12-28)", () => {
  const Q = (code: string, quote: number, revenue: number, start: string | null) => ({ ...P(code, quote, revenue), start });
  const short = row({ revenue: 6_000_000 }), own = L({ kind: "rev", amt: 6_000_000, date: "20261001" });
  const sale = (date: string, code: string | null, start: string | null) => rules(run(short, [own, L({ kind: "rev", amt: 4_000_000, code, date })], [],
    { projects: [Q("A", 10_000_000, 6_000_000, start), Q("B", 1_000_000, 5_000_000, "20261001")] }));
  it("코드 없는 매출·다른 코드에 든 매출: 행사 시작보다 270일 넘게 앞선 계산서는 뺀다", () => {
    expect(sale("20260104", null, "20261001")).toContain("rev_nocode");       // 꼭 270일
    expect(sale("20260103", null, "20261001")).not.toContain("rev_nocode");   // 271일
    expect(sale("20260104", "B", "20261001")).toContain("rev_othercode");
    expect(sale("20260103", "B", "20261001")).not.toContain("rev_othercode");
  });
  it("행사일을 모르면 날짜로 빼지 않는다", () => { expect(sale("20250103", null, null)).toContain("rev_nocode"); });
  it("다른 프로젝트 견적과 같은 계산서: 그 프로젝트 행사보다 훨씬 앞섰으면 뺀다", () => {
    const at = (start: string) => rules(run(row({ revenue: 13_000_000 }), [L({ kind: "rev", amt: 10_000_000 }), L({ kind: "rev", amt: 3_000_000, date: "20260103" })], [],
      { projects: [Q("A", 10_000_000, 13_000_000, "20261001"), Q("B", 3_000_000, 0, start)] }));
    expect(at("20260601")).toContain("rev_other_quote");
    expect(at("20261001")).not.toContain("rev_other_quote");
  });
  it("훨씬 뒤에 하는 행사는 그 계산서를 제 몫이라 하지 못한다(어느 쪽 몫인지 모른다고 하지 않는다)", () => {
    const c = (start: string) => run(short, [own, L({ kind: "rev", amt: 4_000_000, code: null, date: "20260901" })], [],
      { projects: [Q("A", 10_000_000, 6_000_000, "20261001"), { ...Q("C", 4_000_000, 0, start), client: "00100" }] }).find((x) => x.rule === "rev_nocode")!;
    expect(c("20261101").billed!.all).toBe(false);
    expect(c("20271201").billed!.all).toBe(true);
  });
  const cost = (date: string, reg: string | null, o: { code: string | null; pay?: Partial<CluePay>; amt?: number }) => rules(run(row({ cost: 8_000_000 }), [L({ kind: "cost", amt: 1_000_000, date, code: o.code })],
    [pay({ id: "p1", amount: o.amt ?? 1_000_000, status: "stale", reg, ...o.pay })]));
  it("지급요청: 등록일보다 90일 넘게 앞선 전표는 그 요청의 전표로 보지 않는다", () => {
    for (const [rule, o] of [["req_elsewhere", { code: null }], ["cost_other_req", { code: "A", pay: { code: "B" } }], ["req_amount_off", { code: "A", amt: 1_050_000 }]] as const) {
      expect(cost("20260703", "20261001", o)).toContain(rule);        // 꼭 90일
      expect(cost("20260702", "20261001", o)).not.toContain(rule);    // 91일
      expect(cost("20260702", null, o)).toContain(rule);              // 등록일을 모르면 날짜로 빼지 않음
    }
  });
  it("여러 요청을 한 번에 지급: 요청 하나라도 그 전표보다 훨씬 뒤에 등록됐으면 묶지 않는다", () => {
    const two = (reg: string) => rules(run(row({ cost: 8_000_000 }), [L({ kind: "cost", amt: 1_000_000, date: "20260702" })],
      [pay({ id: "p1", amount: 400_000, status: "stale", reg: "20260701" }), pay({ id: "p2", amount: 600_000, status: "stale", reg })]));
    expect(two("20260801")).toContain("req_bundle");
    expect(two("20261001")).not.toContain("req_bundle");
  });
  it("남은 차이와 같은 금액 줄: 행사보다 훨씬 앞선 원가는 뺀다", () => {
    const at = (date: string) => rules(gapClues({ asOf: "20261208", linked: new Set(), projects: [Q("A", 10_000_000, 10_000_000, "20261001")], pays: [],
      rows: [row({ parts: [{ key: "cost_less", amount: 1_000_000 }] })], lines: [L({ kind: "cost", amt: 5_000, code: "A" }), L({ kind: "cost", amt: 1_000_000, code: "B", date })] }).get("A")!);
    expect(at("20260104")).toContain("same_amount");
    expect(at("20260103")).not.toContain("same_amount");
  });
});

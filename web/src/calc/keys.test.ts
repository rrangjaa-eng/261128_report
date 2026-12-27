import { describe, it, expect } from "vitest";
import { groupByVoucher, tradeKey, planOrigin, linkPlanToJournal, soleVoucherLines, linkStats, planTaxKind, type PlanKeyRow } from "./keys";
import { line } from "./testdata";
import type { JournalLine } from "./journal";

const jl = (date: string, voucher: string, account: string, debit: number, credit: number, tradeCode: string, extra: Partial<JournalLine> = {}): JournalLine =>
  ({ ...line(date, voucher, account, debit, credit), tradeCode, ...extra });
// 가짜 비고(실제 모양: 구분 - 거래처코드10 - 원전표일자8+순번2 - [지급예정일:…] - …)
const rmk = (code: string, day: string, due = "") => `매입 - ${code}-${day}01-${due ? `[지급예정일:${due}]` : ""}-가상`;

describe("tradeKey: 거래처코드 비교", () => {
  it("앞 0 개수가 달라도 같은 코드", () => {
    expect(tradeKey("0000000256")).toBe("256");
    expect(tradeKey("00256")).toBe("256");
    expect(tradeKey(256)).toBe("256");
  });
  it("코드가 없으면 빈 글자(이름으로 대신하지 않음)", () => {
    expect(tradeKey("")).toBe("");
    expect(tradeKey(null)).toBe("");
    expect(tradeKey(" B01 ")).toBe("B01");
    expect(tradeKey("0000")).toBe("");
  });
});

describe("planOrigin: 자금계획 비고의 원전표", () => {
  it("비고 코드가 줄 cd_trade 와 같으면 원전표 일자", () => {
    expect(planOrigin(rmk("0000000123", "20261005"), "123")).toEqual({ ok: true, date: "20261005", seq: "01" });
  });
  it("비고 코드가 다르면 믿지 않음", () => {
    expect(planOrigin(rmk("0000000999", "20261005"), "123")).toEqual({ ok: false, reason: "비고 거래처코드가 줄과 다름" });
  });
  it("비고가 없거나 모양이 다르면 이유를 남김", () => {
    expect(planOrigin("", "1")).toEqual({ ok: false, reason: "비고 없음" });
    expect(planOrigin("가상 메모", "1")).toEqual({ ok: false, reason: "원전표 모양 아님" });
    expect(planOrigin(rmk("0000000001", "20261399"), "1")).toEqual({ ok: false, reason: "원전표 날짜를 읽을 수 없음" });
  });
});

describe("linkPlanToJournal: 자금계획 ↔ 분개장 원전표(이름 안 봄)", () => {
  const lines = [
    jl("20261005", "11", "10800", 1_100_000, 0, "0000000123"),   // 외상매출금 차변
    jl("20261005", "11", "40100", 0, 1_000_000, "0000000123"),
    jl("20261006", "12", "25300", 0, 550_000, "777"),             // 미지급금 대변
    jl("20261007", "13", "25300", 0, 300_000, "888"),
    jl("20261007", "14", "25300", 0, 300_000, "888"),             // 같은 키 전표 둘
    jl("20261008", "15", "25300", 0, 900_000, "999"),
  ];
  const p = (id: string, direction: "in" | "out", amount: number, tradeCode: string, remark: string): PlanKeyRow => ({ id, direction, amount, tradeCode, remark });
  const r = linkPlanToJournal([
    p("a", "in", 1_100_000, "123", rmk("0000000123", "20261005")),
    p("b", "out", 550_000, "0000000777", rmk("0000000777", "20261006")),
    p("c", "out", 300_000, "888", rmk("0000000888", "20261007")),
    p("d", "out", 400_000, "999", rmk("0000000999", "20261008")),
    p("e", "out", 100_000, "555", rmk("0000000555", "20261008")),
    p("f", "in", 1_100_000, "123", ""),
    p("g", "out", 550_000, "778", rmk("0000000778", "20261006")),   // 이름이 같아도 코드가 다르면 안 이어짐
  ], lines);
  const s = Object.fromEntries(r.map((x) => [x.planId, x]));
  it("방향·원전표 일자·거래처코드·금액이 같으면 그 전표 하나", () => {
    expect(s.a!.status).toBe("하나");
    expect(s.a!.vouchers).toEqual(["20261005-11"]);
    expect(s.a!.lines).toHaveLength(1);   // 매출 줄이 아니라 외상매출금 줄
    expect(s.b!.status).toBe("하나");
  });
  it("같은 키 전표가 여럿이면 여럿", () => {
    expect(s.c!.status).toBe("여럿");
    expect(s.c!.vouchers).toEqual(["20261007-13", "20261007-14"]);
  });
  it("금액만 다르면 금액 다름(후보 보임), 아예 없으면 장부에 없음, 비고 없으면 원전표 없음", () => {
    expect(s.d!.status).toBe("금액 다름");
    expect(s.d!.vouchers).toEqual(["20261008-15"]);
    expect(s.e!.status).toBe("장부에 없음");
    expect(s.f!.status).toBe("원전표 없음");
    expect(s.g!.status).toBe("장부에 없음");
  });
});

describe("linkStats: 잇는 키 점검", () => {
  const journal = [
    jl("20261005", "11", "10800", 1000, 0, "123", { projectCode: "A1" }),
    jl("20261005", "11", "40100", 0, 1000, "123", { projectCode: "A1" }),
    jl("20261006", "12", "25300", 0, 500, ""),                       // 거래처코드 빠짐
    jl("20261006", "12", "45100", 500, 0, "", { projectCode: null }), // 프로젝트 코드 빠짐
    jl("20261001", "10", "26000", 0, 9000, "0000000256"),
  ];
  const stats = linkStats({
    journal,
    planRows: [
      { yn_inout: "입금", mn_fplan: "1000", cd_trade: "0000000123", rmk_fplan: rmk("0000000123", "20261005") },
      { yn_inout: "지급", mn_fplan: "700", cd_trade: "555", rmk_fplan: "" },
    ],
    loanRows: [{ cd_trade: "0000000256" }, { cd_trade: "0000000300" }],
    openingRows: [{ cd_acctit: "10800", cd_trade: "123" }, { cd_acctit: "10800", cd_trade: "" }],
    projectRows: [{ 행사명: "[A1]가상행사", pro_num: "10" }, { 행사명: "[B2]가상행사2", pro_num: "11" }],
    paymentRows: [
      { 번호: "1", 행사명: "[A1]가상행사", pro_num: "10", 금액: "1,000" },
      { 번호: "2", 행사명: "[A1]가상행사", pro_num: "11", 금액: "2,000" },   // pro_num 프로젝트 코드가 행사명과 다름
      { 번호: "3", 행사명: "[A1]가상행사", 금액: "모름" },
    ],
  });
  const g = (id: string) => stats.find((s) => s.id === id)!;
  it("분개장 거래처코드·프로젝트 코드 빠진 줄을 센다", () => {
    expect([g("journal-trade").ok, g("journal-trade").of]).toEqual([2, 3]);
    expect([g("journal-project").ok, g("journal-project").of]).toEqual([1, 2]);
    expect([g("journal-revenue-project").ok, g("journal-revenue-project").of]).toEqual([1, 1]);   // 매출 줄만
  });
  it("자금계획 원전표·거래처코드", () => {
    expect([g("plan-origin").ok, g("plan-origin").of]).toEqual([1, 2]);
    expect([g("plan-trade").ok, g("plan-trade").of]).toEqual([1, 2]);
    expect(g("plan-trade").misses).toEqual(["555"]);
  });
  it("차입금현황·초기이월 거래처코드", () => {
    expect([g("loan-trade").ok, g("loan-trade").of]).toEqual([1, 2]);
    expect([g("opening-trade").ok, g("opening-trade").of]).toEqual([1, 2]);
  });
  it("인트라넷 프로젝트·지급 요청 키", () => {
    // 장부가 기준: 장부 코드 A1 은 인트라넷에 있음. 인트라넷 B2 는 아직 장부 줄이 없을 뿐 못 이은 것이 아니다.
    expect([g("project-journal").ok, g("project-journal").of]).toEqual([1, 1]);
    expect(g("project-journal").misses).toEqual([]);
    expect(g("project-journal").note).toContain("아직 장부 행이 없는 인트라넷 프로젝트 1개");
    expect([g("payment-project").ok, g("payment-project").of]).toEqual([1, 3]);
    expect([g("payment-amount").ok, g("payment-amount").of]).toEqual([2, 3]);
  });
  it("화면 이름·설명은 업무 용어로 짧게(내부 칸 이름·「분개장」 없이, 사용자 2026-12-07)", () => {
    for (const s of stats) {
      expect(s.label, s.id).toBeTruthy();
      expect(s.what, s.id).toBeTruthy();
      for (const t of [s.label, s.what, s.why]) {
        expect(t, s.id).not.toMatch(/[a-z]+_[a-z]+|분개장|pro_num|cd_|nm_/);
      }
      expect(s.label.length, s.id).toBeLessThanOrEqual(28);
      expect(s.why.length, s.id).toBeLessThanOrEqual(80);
    }
    expect(g("journal-project").label).toBe("장부 매출·원가 줄 → 프로젝트 코드");
    expect(g("journal-project").why).toContain("0원 줄");
  });
});

describe("planTaxKind: 세금 납부 줄은 원전표 계정 코드로", () => {
  it("255 부가세예수금 → vat, 254 예수금 → wht, 못 이으면 null", () => {
    const lines = [jl("20261010", "21", "25500", 0, 3_000, "50"), jl("20261010", "22", "25400", 0, 700, "51"), jl("20261010", "23", "25300", 0, 900, "52")];
    const p = (id: string, amount: number, code: string): PlanKeyRow => ({ id, direction: "out", amount, tradeCode: code, remark: rmk(code.padStart(10, "0"), "20261010") });
    const r = linkPlanToJournal([p("v", 3_000, "50"), p("w", 700, "51"), p("x", 900, "52"), p("y", 1, "53")], lines);
    expect(r.map((x) => planTaxKind(x, lines))).toEqual(["vat", "wht", null, null]);
    expect(r[2]!.account).toBe("253");
  });
});

describe("planTaxKind: 분기 부가세 정리 전표(255 차변 / 135 대변 / 261 대변)", () => {
  it("원전표가 261 미지급세금이면 같은 전표의 255 차변으로 vat", () => {
    const lines = [jl("20261010", "31", "25500", 5_000, 0, ""), jl("20261010", "31", "13500", 0, 2_000, ""), jl("20261010", "31", "26100", 0, 3_000, "60"),
      jl("20261011", "32", "26100", 0, 4_000, "61"), jl("20261011", "32", "99800", 4_000, 0, "")];
    const p = (id: string, amount: number, code: string): PlanKeyRow => ({ id, direction: "out", amount, tradeCode: code, remark: rmk(code.padStart(10, "0"), id === "v" ? "20261010" : "20261011") });
    const r = linkPlanToJournal([p("v", 3_000, "60"), p("c", 4_000, "61")], lines);
    expect(r.map((x) => planTaxKind(x, lines))).toEqual(["vat", "corp"]);   // 998 법인세 차변이면 법인세·지방소득세
    expect(planTaxKind(r[0]!)).toBe(null);   // 분개장을 안 주면 판단 안 함
  });
});

describe("분개장 전표 묶음은 분개장마다 한 번만 만든다", () => {
  /** 전표번호를 읽은 횟수를 세는 분개장. 줄 수보다 많이 읽으면 분개장을 되풀이해 훑은 것이다. */
  const counted = (rows: ReturnType<typeof jl>[]) => {
    const c = { reads: 0 };
    const lines = rows.map((r) => Object.defineProperty({ ...r }, "voucher", { enumerable: true, get: () => (c.reads++, r.voucher) }));
    return { c, lines };
  };
  const rows = [jl("20261011", "32", "26100", 0, 4_000, "61"), jl("20261011", "32", "99800", 4_000, 0, ""),
    ...Array.from({ length: 50 }, (_, i) => jl("20261012", String(100 + i), "81100", 10, 0, "70"))];
  it("세금 줄을 여러 번 판단해도 분개장 전체는 한 번만 훑는다", () => {
    const { c, lines } = counted(rows);
    const [link] = linkPlanToJournal([{ id: "c", direction: "out", amount: 4_000, tradeCode: "61", remark: rmk("0000000061", "20261011") }], lines);
    c.reads = 0;
    expect(Array.from({ length: 20 }, () => planTaxKind(link!, lines))).toEqual(Array(20).fill("corp"));
    expect(c.reads).toBeLessThanOrEqual(rows.length);
  });
  it("다른 분개장(새로 받은 자료)이면 새로 묶는다", () => {
    const a = [jl("20261011", "32", "26100", 0, 4_000, "61"), jl("20261011", "32", "99800", 4_000, 0, "")];
    const b = [jl("20261011", "32", "26100", 0, 4_000, "61"), jl("20261011", "32", "25500", 4_000, 0, "")];
    const [link] = linkPlanToJournal([{ id: "c", direction: "out", amount: 4_000, tradeCode: "61", remark: rmk("0000000061", "20261011") }], a);
    expect([planTaxKind(link!, a), planTaxKind(link!, b)]).toEqual(["corp", "vat"]);
  });
});

describe("새로 들어온 자료도 코드로 자동으로 이어진다", () => {
  const base = { planRows: [], loanRows: [], openingRows: [], paymentRows: [] };
  const pj = (ls: ReturnType<typeof jl>[], cur: string[], old: string[] = []) => linkStats({ ...base, journal: ls,
    projectRows: cur.map((c, i) => ({ 행사명: `[${c}]행사`, pro_num: String(i + 1) })), oldProjectRows: old.map((c) => ({ 행사명: `[${c}]예전` })) }).find((s) => s.id === "project-journal")!;
  const before = [jl("20261005", "11", "40100", 0, 1000, "1", { projectCode: "26100" })];
  it("새 장부 코드가 생기면 못 이은 것으로 바로 보이고, 인트라넷 목록에 그 코드가 들어오면 손대지 않아도 이어진다", () => {
    expect(pj(before, ["26100"])).toMatchObject({ ok: 1, of: 1, misses: [] });
    const after = [...before, jl("20261201", "12", "45100", 300, 0, "2", { projectCode: "27001" })];   // 새 수집에 새 코드
    expect(pj(after, ["26100"])).toMatchObject({ ok: 1, of: 2, misses: ["27001"] });                   // 점검에 바로 드러남
    expect(pj(after, ["26100", "27001"])).toMatchObject({ ok: 2, of: 2, misses: [] });                 // 다음 수집에 인트라넷 목록이 오면 자동
  });
  it("지금 목록에 없는 장부 코드는 예전 인트라넷 목록에서 찾는다", () => {
    const ls = [...before, jl("20260110", "13", "40100", 0, 50, "3", { projectCode: "093" })];
    expect(pj(ls, ["26100"], ["093"])).toMatchObject({ ok: 2, of: 2 });
    expect(pj(ls, ["26100"], ["093"]).note).toContain("예전 인트라넷 1개");
  });
  it("올해 움직임이 없는 차입금은 작년 장부의 차입금 줄로 이어진다", () => {
    const x = { ...base, journal: [], projectRows: [], loanRows: [{ cd_trade: "0000000256" }, { cd_trade: "0000000300" }] };
    const before = linkStats(x).find((s) => s.id === "loan-trade")!;
    expect([before.ok, before.of]).toEqual([0, 2]);
    const after = linkStats({ ...x, prevJournalRows: [{ cd_acctit: "29300", cd_trade: "00256" }, { cd_acctit: "93100", cd_trade: "00300" }] }).find((s) => s.id === "loan-trade")!;
    expect([after.ok, after.of]).toEqual([1, 2]);
    expect(after.misses).toEqual(["300"]); // 이자(931) 줄만으로는 잇지 않는다
    expect(after.note).toContain("작년 장부·초기이월 1건");
    // 두 해 넘게 움직임이 없는 차입금: 작년 장부에도 없지만 올해 초기이월의 거래처별 차입금 줄에 있으면 이어진다.
    const op = linkStats({ ...x, openingRows: [{ cd_acctit: "26000", cd_trade: "300", mn_amt: 500 }, { cd_acctit: "26000", cd_trade: "256", mn_amt: 0 }] }).find((s) => s.id === "loan-trade")!;
    expect([op.ok, op.misses]).toEqual([1, ["256"]]);   // 0원 줄은 잇지 않는다
  });
  it("유동성장기부채(264)·사채(291)로 옮긴 차입금도 장부 차입금으로 잇는다(차입금 묶음은 accounts.ts LOANS 한 벌, 사후 검토 2026-12-17)", () => {
    const x = { ...base, journal: [], projectRows: [], loanRows: [{ cd_trade: "0000000256" }, { cd_trade: "0000000300" }],
      openingRows: [{ cd_acctit: "26400", cd_trade: "256", mn_amt: 500 }, { cd_acctit: "29100", cd_trade: "300", mn_amt: 700 }] };
    expect(linkStats(x).find((s) => s.id === "loan-trade")!.ok).toBe(2);
  });
  it("프로젝트 코드가 빈 원가 줄: 넣었다가 되돌려 0원인 줄과 금액이 남는 줄을 나눠 보여 준다", () => {
    const ls = [
      jl("20260130", "50004", "63300", 1190000, 0, "107"), jl("20260204", "50001", "63300", -1190000, 0, "107"),   // 서로 지워짐
      jl("20260128", "50003", "64305", 327273, 0, "937"),                                                           // 남음
      jl("20260301", "1", "63300", 500, 0, "9", { projectCode: "26001" }),
    ];
    const s = linkStats({ ...base, journal: ls, projectRows: [] }).find((x) => x.id === "journal-project")!;
    expect([s.ok, s.of]).toEqual([1, 4]);
    expect(s.note).toContain("서로 지워져 0원인 줄 2줄 · 금액이 남는 줄 1줄 327,273원");
    expect(s.misses[0]).toBe("20260128 전표 50003 계정 64305 327,273원");   // 남는 줄이 먼저
    // 위하고에서 코드를 넣어 다시 모으면 손대지 않아도 이어진다
    const fixed = ls.map((l) => (l.voucher === "50003" ? { ...l, projectCode: "26002" } : l));
    expect(linkStats({ ...base, journal: fixed, projectRows: [] }).find((x) => x.id === "journal-project")!.note).toContain("금액이 남는 줄 0줄 0원");
  });
});

describe("linkPlanToJournal: 원전표가 작년인 자금계획 줄(연도 넘어갈 때 점검 「가」 #3)", () => {
  const prev = [jl("20261215", "31", "25300", 0, 550_000, "777")];
  const cur = [jl("20270105", "1", "25300", 0, 100_000, "888")];
  const plan: PlanKeyRow[] = [{ id: "a", direction: "out", amount: 550_000, tradeCode: "777", remark: rmk("0000000777", "20261215") }];
  it("작년 분개장을 함께 주면 작년 원전표로 잇는다", () => {
    expect(linkPlanToJournal(plan, cur, prev)[0]).toMatchObject({ status: "하나", vouchers: ["20261215-31"], account: "253" });
  });
  it("작년 분개장이 없으면 예전처럼 장부에 없음", () => {
    expect(linkPlanToJournal(plan, cur)[0]!.status).toBe("장부에 없음");
  });
});

describe("자금계획 원전표 열쇠는 한 곳에서 읽는다(땜빵 조사 묶음 2)", () => {
  const rmk = "매입 - 0000000101-2026100603-[지급예정일:2026.12.04]-(세금계산서교부분)";
  it("planOriginKey(서버 기록 꼴)와 planRef(사이트 저장값 꼴)는 같은 원전표를 가리킨다", async () => {
    const { planOriginKey, planRefOf } = await import("./keys");
    expect(planOriginKey(rmk, "101")).toBe("101-2026100603");
    expect(planRefOf(rmk, "0000000101")).toBe("0000000101-2026100603");
  });
  it("비고의 거래처코드가 그 줄 거래처코드와 다르면 열쇠 없음(어느 꼴이든)", async () => {
    const { planOriginKey, planRefOf } = await import("./keys");
    expect(planOriginKey(rmk, "102")).toBeNull();
    expect(planRefOf(rmk, "102")).toBeNull();
    expect(planRefOf("메모", "101")).toBeNull();
  });
});

describe("linkStats 8: 지급 요청 ↔ 프로젝트는 대표 보고·프로젝트와 같은 payProject 판단", () => {
  it("[코드]가 없는 프로젝트를 가리킨 요청은 행사명 [코드]로 이어진 것으로 센다(코드 충돌만 못 이음)", () => {
    const s = linkStats({ journal: [], planRows: [], loanRows: [], openingRows: [],
      projectRows: [{ 행사명: "[A1]가상행사", pro_num: "10" }, { 행사명: "코드 없는 행사", pro_num: "12" }, { 행사명: "[B2]가상행사2", pro_num: "11" }],
      paymentRows: [{ 번호: "1", 행사명: "[A1]가상행사", pro_num: "12", 금액: "1" }, { 번호: "2", 행사명: "[A1]가상행사", pro_num: "11", 금액: "1" }] } as never);
    const p = s.find((x) => x.id === "payment-project")!;
    expect([p.ok, p.of]).toEqual([1, 2]);
    expect(p.misses).toEqual(["요청 2 pro_num 11"]);
  });
});

it("전표는 날짜와 번호가 모두 같을 때만 묶고 원래 줄 순서를 지킨다", () => {
  const a = line("20261231", "1", "10300", 0, 1);
  const b = line("20270101", "1", "10300", 0, 1);
  const c = line("20261231", "2", "10300", 0, 1);
  const d = line("20261231", "1", "11100", 1, 0);
  const groups = groupByVoucher([a, b, c, d]);
  expect([...groups.values()]).toEqual([[a, d], [b], [c]]);
  expect(groups.get("20261231-1")?.[0]).toBe(a);
});

describe("soleVoucherLines: 원전표가 하나로 정해졌을 때만 그 전표 줄", () => {
  const ls = [{ date: "20261105", voucher: "3", projectCode: "P1" }, { date: "20261105", voucher: "4", projectCode: "P2" }] as unknown as Parameters<typeof groupByVoucher>[0];
  const link = (status: string, vouchers: string[]) => ({ status, vouchers }) as unknown as Parameters<typeof soleVoucherLines>[0];
  it("하나면 그 전표, 여럿이면 아무거나 고르지 않고 빈 목록(남의 프로젝트를 붙이지 않게)", () => {
    const g = groupByVoucher(ls);
    expect(soleVoucherLines(link("하나", ["20261105-4"]), g).map((l) => l.projectCode)).toEqual(["P2"]);
    expect(soleVoucherLines(link("여럿", ["20261105-3", "20261105-4"]), g)).toEqual([]);
    expect(soleVoucherLines(undefined, g)).toEqual([]);
  });
});

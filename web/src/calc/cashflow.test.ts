import { describe, it, expect } from "vitest";
import { parsePlan, startingCash, forecastWeeks, loanMaturities, taxPayments, forecastMonths, vatBookLines, vatQuarterRaw } from "./cashflow";
import { line } from "./testdata";

// 모든 금액은 손으로 만든 것. 정답은 아래 주석의 손계산.
const trial = [
  { cd_acctit: "1", llp: "9,999", rrp: "0" },            // 묶음 줄 — 무시
  { cd_acctit: "10100", llp: "1,000,000", rrp: "0" },
  { cd_acctit: "10300", llp: "4,000,000", rrp: "0" },
  { cd_acctit: "10800", llp: "777", rrp: "0" },           // 현금 아님
];
const lines = [
  line("20261020", "1", "10100", 0, 9),                  // 시산표 기준일 전 — 이미 시산표에 들어 있음
  line("20261105", "2", "10300", 500_000, 0),
  line("20261110", "3", "10100", 0, 200_000),
  line("20261110", "3", "81100", 200_000, 0),            // 현금 아님
  line("20261120", "4", "10100", 0, 1),                  // 장부 기준일(11/15) 뒤 — 빼기
];

describe("startingCash", () => {
  it("시산표 현금·예금(101~103) 기준일 잔액 + 기준일 뒤~장부일까지 분개장 증감", () => {
    const s = startingCash(trial, "20261031", lines, "20261115");
    expect(s.trialCash).toBe(5_000_000);
    expect(s.journalDelta).toBe(300_000);
    expect(s.balance).toBe(5_300_000);
    expect(s.evidence).toEqual(expect.arrayContaining(["tb:10100", "tb:10300", "jl:20261105-2-10300-500000-0"]));
    expect(s.evidence).not.toContain("tb:10800");
  });
  it("시산표가 없거나 현금 줄 금액을 못 읽으면 null (0 으로 채우지 않음)", () => {
    expect(startingCash(null, null, lines, "20261115").balance).toBeNull();
    expect(startingCash([{ cd_acctit: "10100", llp: "?", rrp: "" }], "20261031", lines, "20261115").balance).toBeNull();
    expect(startingCash([{ cd_acctit: "10800", llp: "1", rrp: "0" }], "20261031", [], "20261115").balance).toBeNull(); // 현금 계정 줄 없음
  });
  it("시산표 기준일이 장부일보다 뒤면(지난 달 보고) 그 사이 움직임을 거꾸로 뺀다", () => {
    // 11/20 시산표 5,000,000 − (11/15, 11/20] 증감(11/20 −1) = 5,000,001
    const s = startingCash(trial, "20261120", lines, "20261115");
    expect(s.journalDelta).toBe(1);
    expect(s.balance).toBe(5_000_001);
    // 11/05 기준: 5,000,000 − (11/05, 11/20] 증감(−200,000 − 1) = 5,200,001 (11/05 전표는 그날 잔액에 들어 있음)
    expect(startingCash(trial, "20261120", lines, "20261105").balance).toBe(5_200_001);
  });
});

const planRows = [
  { date: "20261120", yn_inout: "지급", cd_fitem: "F1", nm_fitem: "외주비", cd_trade: "T1", nm_trade: "가", mn_fplan: "2,000,000", rmk_fplan: "" },
  { date: "20261201", yn_inout: "입금", nm_fitem: "용역매출", nm_trade: "나", mn_fplan: 1_000_000 },
  { da_fplan: "05", yn_inout: "지급", nm_fitem: "임차료", mn_fplan: "4,000,000" },  // 계획월 + 일
  { date: "20261110", yn_inout: "지급", nm_fitem: "지난 것", mn_fplan: "100" },       // 장부일 전
  { date: "20261231", yn_inout: "지급", nm_fitem: "먼 것", mn_fplan: "7" },           // 4주 밖
  { date: "20261120", yn_inout: "몰라", mn_fplan: "1" },                              // 못 읽음
  { date: "2026-13-01", yn_inout: "지급", mn_fplan: "1" },                            // 못 읽음
];

describe("parsePlan", () => {
  it("예정일은 date, 없으면 계획월 + da_fplan. 입금/지급만, 못 읽는 줄은 따로", () => {
    const r = parsePlan(planRows, "202612");
    expect(r.items.map((i) => [i.id, i.date, i.direction, i.amount])).toEqual([
      ["plan:0", "20261120", "out", 2_000_000],
      ["plan:1", "20261201", "in", 1_000_000],
      ["plan:2", "20261205", "out", 4_000_000],
      ["plan:3", "20261110", "out", 100],
      ["plan:4", "20261231", "out", 7],
    ]);
    expect(r.items[0]).toMatchObject({ itemCode: "F1", itemName: "외주비", tradeCode: "T1", tradeName: "가" });
    expect(r.unreadable.length).toBe(2);
  });
  it("계획월이 없으면 da_fplan 두 자리 날은 못 읽음", () => {
    const r = parsePlan([{ da_fplan: "05", yn_inout: "지급", mn_fplan: "1" }]);
    expect(r.items).toEqual([]);
    expect(r.unreadable.length).toBe(1);
  });
});

describe("forecastWeeks (4주 경계)", () => {
  // 잔액은 세지 않는다: 4주 잔액·최저는 report/derive.ts projectFourWeeks 한 곳(중복 계산 묶음 3).
  it("장부일 다음 날부터 달력 주 4개(첫 주는 그 주 일요일까지)", () => {
    expect(forecastWeeks({ asOf: "20261115" }).weeks).toEqual([
      { from: "20261116", to: "20261122" }, { from: "20261123", to: "20261129" },
      { from: "20261130", to: "20261206" }, { from: "20261207", to: "20261213" },
    ]);
    // 장부일이 토요일이면 첫 주는 일요일 하루.
    expect(forecastWeeks({ asOf: "20261212" }).weeks[0]).toEqual({ from: "20261213", to: "20261213" });
    expect(forecastWeeks({ asOf: "20261212" }).weeks[3]).toEqual({ from: "20261228", to: "20270103" });
  });
  it("예상은 4주 안의 것만(장부일 당일·4주 뒤는 뺌)", () => {
    const ev = (id: string, date: string) => ({ id, date, direction: "out" as const, amount: 1, source: "payment" as const, label: id });
    const f = forecastWeeks({ asOf: "20261115", expected: [ev("a", "20261115"), ev("b", "20261116"), ev("c", "20261213"), ev("d", "20261214")] });
    expect(f.expected.map((e) => e.id)).toEqual(["b", "c"]);
  });
});


describe("loanMaturities", () => {
  const plan = parsePlan([
    { date: "20261231", yn_inout: "지급", nm_fitem: "차입금상환", nm_trade: "신한은행", cd_trade: "1", mn_fplan: "1,000,000" },
  ]).items;
  const loans = [
    { nm_trade: "신한은행", cd_trade: "1", mn_janac: 1_000_000, da_expire: "20261231", ty_refund2: "만기일시상환", repay: true },
    { nm_trade: "국민은행", cd_trade: "2", mn_janac: "3,000,000", da_expire: "20270215", ty_refund2: "만기일시", repay: true },
    { nm_trade: "하나은행", cd_trade: "3", mn_janac: 500, da_expire: "20270101", ty_refund2: "원금균등분할" },
    { nm_trade: "우리은행", cd_trade: "4", mn_janac: 9, da_expire: "20300101", ty_refund2: "만기일시", repay: true },
    { nm_trade: "농협", cd_trade: "5", mn_janac: "?", da_expire: "20270101", ty_refund2: "만기일시", repay: true },
  ];
  const r = loanMaturities(loans, plan, "20261130", "20270531");
  it("일시상환 만기는 출금, 자금계획에 같은 차입처·금액이 있으면 더하지 않음", () => {
    expect(r.events).toEqual([expect.objectContaining({ id: "loan:1", date: "20270215", amount: 3_000_000, direction: "out", source: "loan" })]);
    expect(r.matches).toEqual([
      { loanId: "loan:0", trade: "1", tradeName: "신한은행", amount: 1_000_000, due: "20261231", status: "inPlan", planId: "plan:0" },
      { loanId: "loan:1", trade: "2", tradeName: "국민은행", amount: 3_000_000, due: "20270215", status: "added", planId: null },
    ]);
  });
  // 사용자 2026-12-28: 이 회사 대출은 기본으로 모두 연장된다. 「만기 상환 예정」으로 정한 대출만 만기일에 뺀다.
  it("상환 표시가 없는 일시상환 만기는 연장으로 보고 빼지 않는다. 자금계획에 상환이 잡혀 있으면 그 계획 줄이 상환이다", () => {
    const x = loanMaturities(loans.map(({ nm_trade, cd_trade, mn_janac, da_expire, ty_refund2 }) => ({ nm_trade, cd_trade, mn_janac, da_expire, ty_refund2 })), plan, "20261130", "20270531");
    expect(x.events).toEqual([]);
    expect(x.matches).toEqual([expect.objectContaining({ loanId: "loan:0", status: "inPlan", planId: "plan:0" })]);
  });
  it("분할상환이어도 자금계획에 만기 무렵 잔액 전액 지급이 있으면 그 줄이 상환이다", () => {
    const plan = [{ id: "p", date: "20270105", direction: "out", amount: 500, source: "plan", label: "", tradeCode: "3" }] as never;
    expect(loanMaturities([loans[2]!], plan, "20261130", "20270531").matches.map((x) => x.status)).toEqual(["inPlan"]);
  });
  it("분할상환은 일정을 몰라 따로, 기간 밖은 무시, 못 읽는 줄은 따로", () => {
    expect(r.notModeled.map((n) => n.loanId)).toEqual(["loan:2"]);
    expect(r.unreadable.length).toBe(1);
  });
  it("금액이 다르면 같은 차입처라도 더한다", () => {
    const p2 = parsePlan([{ date: "20261231", yn_inout: "지급", nm_trade: "신한은행", cd_trade: "1", mn_fplan: "999" }]).items;
    const r2 = loanMaturities(loans.slice(0, 1), p2, "20261130", "20270531");
    expect(r2.events.length).toBe(1);
    expect(r2.matches[0]!.status).toBe("added");
  });
});

describe("taxPayments", () => {
  // 4분기(10~12월): 부가세예수금(255) 대변 1,000,000, 부가세대급금(135) 차변 300,000 → 700,000, 1/25 납부.
  // 12월 예수금(254) 대변 100,000 → 1/10 납부.
  const taxLines = [
    line("20261015", "1", "25500", 0, 1_000_000),
    line("20261020", "2", "13500", 300_000, 0),
    line("20260920", "3", "25500", 0, 55),           // 3분기 — 이번 납부와 무관
    line("20261205", "4", "25400", 0, 100_000),
  ];
  it("분기 부가세 = 예수금 − 대급금, 다음 분기 첫 달 25일. 원천세 = 예수금 달 증가분, 다음 달 10일", () => {
    const r = taxPayments(taxLines, [], "20261231", "20270131");
    expect(r.events).toEqual(expect.arrayContaining([
      expect.objectContaining({ id: "tax:vat:2026Q4", date: "20270125", amount: 700_000, source: "tax" }),
      expect.objectContaining({ id: "tax:wht:202612", date: "20270111", amount: 100_000, source: "tax" }),   // 1/10 일요일 → 1/11
    ]));
    expect(r.events.length).toBe(2);
    const vat = r.items.find((i) => i.id === "tax:vat:2026Q4")!;
    expect(vat.evidence).toEqual(expect.arrayContaining(["jl:20261015-1-25500-0-1000000", "jl:20261020-2-13500-300000-0"]));
  });
  it("자금계획 지급의 원전표가 255 부가세예수금 대변이면 그 부가세(이미 있음), 더하지 않는다", () => {
    const withSettle = [...taxLines, { ...line("20261231", "9", "25500", 0, 700_000), tradeCode: "0000000900" }];
    const plan = parsePlan([{ date: "20270124", yn_inout: "지급", nm_fitem: "아무 이름", cd_trade: "900", mn_fplan: "700,000", rmk_fplan: "부가세 - 0000000900-2026123101-[지급예정일:2027.01.25]-x" }]).items;
    const r = taxPayments(withSettle, plan, "20261231", "20270131");
    expect(r.events.map((e) => e.id)).toEqual(["tax:wht:202612"]);
    expect(r.items.find((i) => i.id === "tax:vat:2026Q4")).toMatchObject({ status: "inPlan", planId: "plan:0" });
  });
  it("항목 이름이 '부가세'여도 원전표로 못 이으면 이름으로 정하지 않고, 같은 달 못 잇는 지급 줄이 있으면 더하지 않고 확인 필요", () => {
    const plan = parsePlan([{ date: "20270124", yn_inout: "지급", nm_fitem: "부가세 납부", mn_fplan: "650,000" }]).items;
    const r = taxPayments(taxLines, plan, "20261231", "20270131");
    expect(r.items.find((i) => i.id === "tax:vat:2026Q4")).toMatchObject({ status: "check", planId: null, candidates: ["plan:0"], amount: 700_000 });
    expect(r.events.map((e) => e.id)).not.toContain("tax:vat:2026Q4");
  });
  it("분기 정리 전표(255 차변·135 대변·261 미지급세금 대변)의 261 줄이 원전표여도 부가세로 안다", () => {
    const settle = [line("20261231", "9", "25500", 700_000, 0), line("20261231", "9", "13500", 0, 300_000), { ...line("20261231", "9", "26100", 0, 400_000), tradeCode: "0000000900" }];
    const plan = parsePlan([{ date: "20270125", yn_inout: "지급", cd_trade: "900", mn_fplan: "400,000", rmk_fplan: "부가세 - 0000000900-2026123101-[지급예정일:2027.01.25]-x" }]).items;
    const r = taxPayments([...taxLines, ...settle], plan, "20261231", "20270131");
    expect(r.items.find((i) => i.id === "tax:vat:2026Q4")).toMatchObject({ status: "inPlan", planId: "plan:0" });
  });
  it("같은 달에 원전표로 이어진(세금 아닌) 지급만 있으면 더한다", () => {
    const ls = [...taxLines, { ...line("20261210", "8", "25300", 0, 50), tradeCode: "77" }];
    const plan = parsePlan([{ date: "20270120", yn_inout: "지급", cd_trade: "77", mn_fplan: "50", rmk_fplan: "매입 - 0000000077-2026121001-[지급예정일:2027.01.20]-" }]).items;
    const r = taxPayments(ls, plan, "20261231", "20270131");
    expect(r.items.find((i) => i.id === "tax:vat:2026Q4")).toMatchObject({ status: "added" });
  });
  it("부가세: 10원 미만 버림, 확정 분기는 앞 예정 분기 환급을 빼고, 분기 뒤 이미 낸 몫·미지급비용으로 옮겨 낸 몫은 뺀다", () => {
    const T = (d: string, v: string, a: string, dr: number, cr: number, t = "") => ({ ...line(d, v, a, dr, cr), tradeCode: t });
    // 3분기 환급 −300(대급금 300). 4분기 예수금 1,005 − 대급금 0 = 1,005 → −300 = 705 → 10원 미만 버림 700.
    const base = [T("20260805", "1", "13500", 300, 0), T("20261105", "2", "25500", 0, 1_005)];
    expect(taxPayments(base, [], "20261231", "20270131").items.find((i) => i.id === "tax:vat:2026Q4")).toMatchObject({ amount: 700, status: "added", due: "20270125" });
    // 분기 말 정리 전표(예수금 차변 / 대급금 대변)는 낸 돈이 아니다.
    const close = [T("20261231", "9", "25500", 1_005, 0), T("20261231", "9", "13500", 0, 300), T("20261231", "9", "26100", 0, 705)];
    expect(taxPayments([...base, ...close], [], "20261231", "20270131").items.find((i) => i.id === "tax:vat:2026Q4")).toMatchObject({ amount: 700 });
    // 1/20 에 미지급비용(세무서)으로 옮김 → 아직 안 냈으니 그대로 700. 1/22 에 그 미지급비용을 예금으로 냄 → 0.
    const moved = [T("20270120", "m", "25500", 700, 0), T("20270120", "m", "26200", 0, 700, "TAX")];
    expect(taxPayments([...base, ...moved], [], "20270120", "20270131").items.find((i) => i.id === "tax:vat:2026Q4")).toMatchObject({ amount: 700, status: "added" });
    const paid = [T("20270122", "p", "26200", 700, 0, "TAX"), T("20270122", "p", "10300", 0, 700)];
    expect(taxPayments([...base, ...moved, ...paid], [], "20270122", "20270131").items.find((i) => i.id === "tax:vat:2026Q4")).toMatchObject({ amount: 0, status: "none" });
    // 예금으로 바로 냄 → 0.
    const direct = [T("20270120", "d", "25500", 700, 0, "TAX"), T("20270120", "d", "10300", 0, 700)];
    expect(taxPayments([...base, ...direct], [], "20270120", "20270131").items.find((i) => i.id === "tax:vat:2026Q4")).toMatchObject({ amount: 0, status: "none" });
  });
  it("끝난 분기 부가세도 마지막 달이 아직 잠정이면 늦은 계산서로 바뀔 수 있다고 근거에 적음(금액은 그대로)", () => {
    const ls = [line("20260905", "1", "25500", 0, 1_000_000), line("20261015", "2", "81100", 10, 0)];
    const at = (asOf: string) => taxPayments(ls, [], asOf, "20261031").items.find((i) => i.id === "tax:vat:2026Q3")!;
    expect(at("20261015")).toMatchObject({ amount: 1_000_000, status: "added" });
    expect(at("20261015").how).toContain("9월 계산서가 더 들어오면 바뀜");
  });
  it("1월: 작년 4분기 부가세는 작년 분개장(prevLines)으로 센다(올해 분개장엔 작년 줄이 없다)", () => {
    const prev = [line("20261015", "1", "25500", 0, 1_000_000), line("20261020", "2", "13500", 300_000, 0), line("20261231", "3", "81100", 0, 0)];
    const cur = [line("20270103", "5", "25400", 0, 10)];
    const r = taxPayments(cur, [], "20270105", "20270131", [], null, prev);
    expect(r.items.find((i) => i.id === "tax:vat:2026Q4")).toMatchObject({ amount: 700_000, status: "added", due: "20270125" });
  });
  it.each([2027, 2029])("1월(%i): 작년 분개장이 없거나 12월 줄이 없으면 작년 4분기 부가세는 0이 아니라 '모름'", (y) => {
    const py = y - 1;
    const cur = [line(`${y}0103`, "5", "25400", 0, 10)];
    expect(taxPayments(cur, [], `${y}0105`, `${y}0131`).items.find((i) => i.id === `tax:vat:${py}Q4`)).toMatchObject({ amount: null, status: "unknown" });
    const early = [line(`${py}1015`, "1", "25500", 0, 1_000_000), line(`${py}1120`, "2", "13500", 300_000, 0)];
    expect(taxPayments(cur, [], `${y}0105`, `${y}0131`, [], null, early).items.find((i) => i.id === `tax:vat:${py}Q4`)).toMatchObject({ amount: null, status: "unknown" });
    const full = [...early, line(`${py}1228`, "3", "13500", 0, 0)];
    expect(taxPayments(cur, [], `${y}0105`, `${y}0131`, [], null, full).items.find((i) => i.id === `tax:vat:${py}Q4`)).toMatchObject({ amount: 700_000, status: "added" });
  });
  it("달 말에 예수금과 회사 몫을 미지급비용으로 옮기는 납부처(4대보험): 낼 돈 = 미지급비용 잔액, 다음 달들은 직전에 옮긴 금액으로 어림", () => {
    const T = (d: string, v: string, a: string, dr: number, cr: number, t = "") => ({ ...line(d, v, a, dr, cr), tradeCode: t, tradeName: t ? "공단" : "" });
    const month = (m: string, emp: number) => [
      T(`${m}25`, `s${m}`, "25400", 0, emp, "N1"),                                                         // 급여에서 뗀 직원 몫
      T(`${m}30`, `a${m}`, "25400", emp, 0, "N1"), T(`${m}30`, `a${m}`, "81700", emp, 0, "N1"), T(`${m}30`, `a${m}`, "26200", 0, emp * 2, "N1"),   // 달 말: 직원 몫 + 회사 몫 → 미지급비용
    ];
    const pay = (d: string, amt: number) => [T(d, `p${d}`, "26200", amt, 0, "N1"), T(d, `p${d}`, "10300", 0, amt)];
    const ls = [...month("202610", 100), ...pay("20261110", 200), ...month("202611", 120)];
    const r = taxPayments(ls, [], "20261130", "20270228");
    // 12/10: 11월 몫 240(직원 120 + 회사 120). 1/11·2/10: 직전 240 으로 어림(예상 출금).
    expect(r.items.find((i) => i.id === "tax:wht:202611:N1")).toMatchObject({ amount: 240, status: "added", due: "20261210" });
    expect(r.expected.filter((e) => e.id.includes(":N1")).map((e) => [e.id, e.date, e.amount])).toEqual([["tax:wht:202612:N1:accrued", "20270111", 240], ["tax:wht:202701:N1:accrued", "20270210", 240]]);
    // 12/5 에 미리 냄 → 12/10 줄 없음.
    expect(taxPayments([...ls, ...pay("20261205", 240)], [], "20261205", "20261231").items.find((i) => i.id === "tax:wht:202611:N1")).toBeUndefined();
  });
  it("1월: 작년 10~12월에 미지급비용으로 옮긴 납부처(4대보험)는 작년 분개장으로 알아보고 12월분을 1/11에, 1월분은 12월분으로 어림(2026-12-17 연도 점검 6번)", () => {
    const T = (d: string, v: string, a: string, dr: number, cr: number, t = "") => ({ ...line(d, v, a, dr, cr), tradeCode: t, tradeName: t ? "공단" : "" });
    const month = (m: string, emp: number) => [
      T(`${m}25`, `s${m}`, "25400", 0, emp, "N1"),
      T(`${m}30`, `a${m}`, "25400", emp, 0, "N1"), T(`${m}30`, `a${m}`, "81700", emp, 0, "N1"), T(`${m}30`, `a${m}`, "26200", 0, emp * 2, "N1"),
    ];
    const pay = (d: string, amt: number) => [T(d, `p${d}`, "26200", amt, 0, "N1"), T(d, `p${d}`, "10300", 0, amt)];
    const prev = [...month("202610", 100), ...pay("20261110", 200), ...month("202611", 110), ...pay("20261210", 220), ...month("202612", 120)];
    const open = [{ cd_acctit: "26200", mn_amt: 240, cd_trade: "N1" }];
    // 올해(2027) 전표 없음 + 기초 미지급비용 240(12월분).
    const r = taxPayments([], [], "20270105", "20270228", [], open, prev);
    expect(r.items.find((i) => i.id === "tax:wht:202612:N1")).toMatchObject({ amount: 240, due: "20270111" });
    expect(r.expected.filter((e) => e.id.includes(":N1")).map((e) => [e.id, e.date, e.amount])).toEqual([["tax:wht:202701:N1:accrued", "20270210", 240]]);
    // 작년 분개장이 없으면 예전처럼 알아보지 못한다(고치기 전 동작 확인용).
    expect(taxPayments([], [], "20270105", "20270228", [], open).items.find((i) => i.id === "tax:wht:202612:N1")).toBeUndefined();
  });
  it("1월: 원천세 등 매달 납부처의 2월 몫 어림은 작년 12월 실제로 채운다", () => {
    const W = (d: string, v: string, dr: number, cr: number) => ({ ...line(d, v, "25400", dr, cr), tradeCode: "T2", tradeName: "공단" });
    const prev = ["10", "11", "12"].flatMap((m, i) => [W(`2026${m}10`, `e${i}`, 5, 0), W(`2026${m}25`, `d${i}`, 0, 7)]);
    const open = [{ cd_acctit: "25400", mn_amt: 7, cd_trade: "T2" }];
    const r = taxPayments([], [], "20270105", "20270228", [], open, prev);
    expect(r.items.find((i) => i.id === "tax:wht:202612:T2")).toMatchObject({ amount: 7, due: "20270111" });
    expect([...r.items, ...r.expected].find((e) => e.id.startsWith("tax:wht:202701:T2"))).toMatchObject({ estimate: 7 });
  });
  it("2월: 지난 마감 달(1월)이 올해면 어림은 올해 1월 실제로(YYYYMM 과 YYYYMMDD 견줌 실수 막음)", () => {
    const W = (d: string, v: string, dr: number, cr: number) => ({ ...line(d, v, "25400", dr, cr), tradeCode: "T2", tradeName: "공단" });
    const prev = ["10", "11", "12"].flatMap((m, i) => [W(`2026${m}10`, `e${i}`, 5, 0), W(`2026${m}25`, `d${i}`, 0, 7)]);
    const cur = [W("20270111", "f0", 7, 0), W("20270126", "f1", 0, 9)];
    const open = [{ cd_acctit: "25400", mn_amt: 7, cd_trade: "T2" }];
    const r = taxPayments(cur, [], "20270215", "20270331", [], open, prev);
    expect([...r.items, ...r.expected].find((e) => e.id.startsWith("tax:wht:202702:T2"))).toMatchObject({ estimate: 9 });
  });
  it("예수금은 납부처(거래처코드)별로: 1·7월에만 내 온 납부처는 반기 납부로 보고 1·7월 10일에만 잡는다", () => {
    const W = (d: string, v: string, dr: number, cr: number, code: string, name: string) => ({ ...line(d, v, "25400", dr, cr), tradeCode: code, tradeName: name });
    const ls = [
      // 세무서(T1): 1월·7월에만 납부, 달마다 쌓임 → 반기 납부
      W("20260110", "a", 60, 0, "T1", "세무서"), W("20260710", "b", 60, 0, "T1", "세무서"),
      ...["01", "02", "03", "04", "05", "06", "07", "08", "09", "10", "11", "12"].map((m, i) => W(`2026${m}25`, `c${i}`, 0, 10, "T1", "세무서")),
      // 공단(T2): 달마다 납부
      ...["01", "02", "03", "04", "05", "06", "07", "08", "09", "10", "11", "12"].flatMap((m, i) => [W(`2026${m}25`, `d${i}`, 0, 5, "T2", "공단"), ...(i ? [W(`2026${m}10`, `e${i}`, 5, 0, "T2", "공단")] : [])]),
    ];
    const dec = taxPayments(ls, [], "20261130", "20261231", [], [{ cd_acctit: "25400", mn_amt: 60, cd_trade: "T1" }]);
    // 12/10: 공단 11월 몫만. 세무서는 반기 납부라 12월에 없음.
    expect(dec.events.filter((e) => e.id.startsWith("tax:wht")).map((e) => [e.id, e.amount])).toEqual([["tax:wht:202611:T2", 5]]);
    const jan = taxPayments(ls, [], "20261231", "20270131", [], [{ cd_acctit: "25400", mn_amt: 60, cd_trade: "T1" }]);
    const t1 = jan.items.find((i) => i.id === "tax:wht:202612:T1")!;
    expect(t1).toMatchObject({ due: "20270111", amount: 60, period: "2026 하반기" });   // 60(기초) − 60 − 60 + 120 = 60
    expect(t1.how).toContain("반기 납부");
    expect(t1).toMatchObject({ cycle: "semiannual", viaAccrual: false, payee: { code: "T1" } });
    expect(jan.items.find((i) => i.id === "tax:wht:202612:T2")).toMatchObject({ cycle: "monthly", viaAccrual: false });
    expect(jan.items.find((i) => i.id === "tax:wht:202612:T2")).toMatchObject({ amount: 5, due: "20270111" });
  });
  it("반기 납부 추정 설명: 지난 마감 달 말 잔액을 적어 글의 숫자로 합이 맞는다(2026-12-07 제안서 21번)", () => {
    const W = (d: string, v: string, dr: number, cr: number) => ({ ...line(d, v, "25400", dr, cr), tradeCode: "T1", tradeName: "세무서" });
    const ls = [W("20260110", "a", 60, 0), W("20260710", "b", 60, 0),
      ...["01", "02", "03", "04", "05", "06", "07", "08", "09", "10", "11"].map((m, i) => W(`2026${m}25`, `c${i}`, 0, 10)), W("20261205", "x", 0, 3)];
    const r = taxPayments(ls, [], "20261207", "20270131", [], [{ cd_acctit: "25400", mn_amt: 60, cd_trade: "T1" }]);
    const hows = [...r.items, ...r.expected].filter((x) => x.id.includes(":T1")).map((x) => x.how ?? "").join(" | ");
    // 장부일 잔액 53, 11월 말 잔액 50 + 남은 1달 × 10 = 60
    expect(hows).toContain("11월 말 잔액 50원에 남은 1달은 11월 실제 10원씩 더 쌓인다고 보고 60원으로 추정");
  });
  it("1~3월에는 올해 기록이 짧아 작년 분개장으로 반기 납부를 알아본다(2026-12-04 점검: 실제 1~3월에 매달로 잘못 봄)", () => {
    const W = (d: string, v: string, dr: number, cr: number) => ({ ...line(d, v, "25400", dr, cr), tradeCode: "T1", tradeName: "세무서" });
    const prev = [W("20260110", "a", 60, 0), W("20260710", "b", 60, 0), ...["01", "02", "03", "04", "05", "06", "07", "08", "09", "10", "11", "12"].map((m, i) => W(`2026${m}25`, `c${i}`, 0, 10))];
    const cur = [W("20270112", "x", 60, 0), W("20270125", "y", 0, 10), W("20270225", "z", 0, 10)];
    const open = [{ cd_acctit: "25400", mn_amt: 60, cd_trade: "T1" }];
    // 작년 줄 없이: 1월에만 냈고 건너뛴 달이 아직 없어 매달 납부로 봄 → 3/10 에 2월 몫이 잡힘(잘못).
    expect(taxPayments(cur, [], "20270228", "20270331", [], open).events.some((e) => e.id.startsWith("tax:wht:202702:T1"))).toBe(true);
    // 작년 줄과 함께: 반기 납부 → 3월에 없음.
    const r = taxPayments(cur, [], "20270228", "20270331", [], open, prev);
    expect(r.events.filter((e) => e.id.startsWith("tax:wht") && e.id.includes("T1"))).toEqual([]);
  });
  it("올해 기록으로 반기 납부가 이미 보이면 작년에 매달 냈어도 반기 납부(실제 2025 매달 → 2026 반기)", () => {
    const W = (d: string, v: string, dr: number, cr: number) => ({ ...line(d, v, "25400", dr, cr), tradeCode: "T1", tradeName: "세무서" });
    const prev = ["02", "03", "04", "05", "06", "07", "08", "09", "10", "11", "12"].flatMap((m, i) => [W(`2025${m}10`, `p${i}`, 10, 0), W(`2025${m}25`, `q${i}`, 0, 10)]);
    const cur = [W("20260110", "a", 60, 0), W("20260710", "b", 60, 0), ...["01", "02", "03", "04", "05", "06", "07", "08", "09", "10", "11"].map((m, i) => W(`2026${m}25`, `c${i}`, 0, 10))];
    const open = [{ cd_acctit: "25400", mn_amt: 60, cd_trade: "T1" }];
    const r = taxPayments(cur, [], "20261130", "20261231", [], open, prev);
    expect(r.events.filter((e) => e.id.startsWith("tax:wht") && e.id.includes("T1"))).toEqual([]);
  });
  it("기간이 아직 안 끝났으면 금액 null, 더하지 않음", () => {
    const r = taxPayments(taxLines, [], "20261215", "20270131");
    expect(r.events).toEqual([]);
    expect(r.items.find((i) => i.id === "tax:vat:2026Q4")).toMatchObject({ amount: null, status: "unknown" });
    expect(r.items.find((i) => i.id === "tax:wht:202612")).toMatchObject({ amount: null, status: "unknown" });
  });
  // 2026-12-24 전수 조사 원인 2: 어림이 자금계획·미리 넣은 전표를 보지 않아 같은 출금을 두 번 세거나 옛 달로 어림하던 문제
  describe("어림도 자금계획과 이미 넣은 전표를 본다", () => {
    const T = (d: string, v: string, a: string, dr: number, cr: number, t = "") => ({ ...line(d, v, a, dr, cr), tradeCode: t, tradeName: t ? "공단" : "" });
    const month = (m: string, emp: number, day = "30") => [
      T(`${m}25`, `s${m}`, "25400", 0, emp, "N1"),
      T(`${m}${day}`, `a${m}`, "25400", emp, 0, "N1"), T(`${m}${day}`, `a${m}`, "81700", emp, 0, "N1"), T(`${m}${day}`, `a${m}`, "26200", 0, emp * 2, "N1"),
    ];
    const pay = (d: string, amt: number) => [T(d, `p${d}`, "26200", amt, 0, "N1"), T(d, `p${d}`, "10300", 0, amt)];
    const base = [...month("202610", 100), ...pay("20261110", 200), ...month("202611", 120), ...pay("20261210", 240)];
    const plan = parsePlan([{ date: "20270111", yn_inout: "지급", cd_trade: "N1", mn_fplan: "250", rmk_fplan: "" }]).items;
    it("금액을 어림하는 세금도 같은 달·같은 납부처 자금계획 지급이 있으면 이미 있음(어림을 더하지 않고 계획 금액을 씀)", () => {
      const r = taxPayments(base, plan, "20261224", "20270228");
      expect(r.items.find((i) => i.id === "tax:wht:202612:N1")).toMatchObject({ status: "inPlan", planId: "plan:0", amount: 250 });
      expect(r.expected.map((e) => e.id)).not.toContain("tax:wht:202612:N1:accrued");
      expect(r.expected.map((e) => e.id)).toContain("tax:wht:202701:N1:accrued");   // 계획에 없는 다음 달은 그대로 어림
      // 못 이은 다른 지급 줄만 있으면 어림을 그대로 둔다(빼지 않음)
      const other = parsePlan([{ date: "20270111", yn_inout: "지급", mn_fplan: "250" }]).items;
      expect(taxPayments(base, other, "20261224", "20270228").expected.map((e) => e.id)).toContain("tax:wht:202612:N1:accrued");
    });
    // 거래처코드 없는 예수금 묶음(「원천세 등」)이 먼저 돌며 납부처 이름이 적힌 계획을 가져가, 정작 그 납부처 몫이 계획과 따로 또 나가던 것
    it("납부처가 적힌 자금계획은 그 납부처 몫이다: 거래처코드 없는 묶음은 낼 것이 있든 없든 가져가지 않는다", () => {
      const own = [T("20261231", "w", "81100", 300, 0), T("20261231", "w", "25400", 0, 300, "900")];
      const linked = parsePlan([{ date: "20270111", yn_inout: "지급", cd_trade: "900", mn_fplan: "300", rmk_fplan: "예수금 - 0000000900-2026123101-[지급예정일:2027.01.11]-x" }]).items;
      for (const more of [[], [T("20261220", "x", "25400", 0, 70)]]) {
        const r = taxPayments([...own, ...more], linked, "20261224", "20270131");
        expect(r.items.find((i) => i.id === "tax:wht:202612:900")).toMatchObject({ status: "inPlan", planId: "plan:0", amount: 300 });
        expect(r.items.find((i) => i.id === "tax:wht:202612")).toMatchObject({ status: "unknown", planId: null });
        expect(r.expected.map((e) => [e.id, e.amount])).toEqual(more.length ? [["tax:wht:202612:accrued", 70]] : []);
      }
    });
    it("달 말 날짜로 미리 넣은 「미지급비용으로 옮긴 전표」가 있으면 직전 달 어림 대신 그 달 금액(앞 달 몫과 섞지 않음)", () => {
      const early = [...month("202610", 100), ...pay("20261110", 200), ...month("202611", 120), ...month("202612", 150, "31")];
      const r = taxPayments(early, [], "20261208", "20270228");
      expect(r.items.find((i) => i.id === "tax:wht:202611:N1")).toMatchObject({ amount: 240, status: "added" });
      expect(r.items.find((i) => i.id === "tax:wht:202612:N1")).toMatchObject({ amount: 300, status: "added", due: "20270111" });
      expect(r.expected.find((e) => e.id === "tax:wht:202701:N1:accrued")).toMatchObject({ amount: 300 });   // 다음 달 어림도 가장 최근 달로
    });
    it("같은 납부처라도 다른 세금의 자금계획(납부일이 7일 넘게 떨어졌거나 원전표가 다른 세금)은 이 세금으로 보지 않는다", () => {
      const vat = parsePlan([{ date: "20270125", yn_inout: "지급", cd_trade: "N1", mn_fplan: "9000", rmk_fplan: "" }]).items;
      const r = taxPayments(base, vat, "20261224", "20270131");
      expect(r.items.find((i) => i.id === "tax:wht:202612:N1")).toMatchObject({ planId: null });
      expect(r.expected.find((e) => e.id === "tax:wht:202612:N1:accrued")).toMatchObject({ amount: 240 });
    });
    it("미리 넣은 「옮긴 전표」 몫을 기준일까지 이미 냈으면 다시 세지 않는다. 앞 달 몫을 늦게 낸 것이면 그대로 남긴다", () => {
      const w = (ls: ReturnType<typeof T>[]) => taxPayments(ls, [], "20261224", "20270131").items.find((i) => i.id === "tax:wht:202612:N1");
      const early = [...base, ...month("202612", 150, "18")];
      expect(w(early)).toMatchObject({ amount: 300 });
      expect(w([...early, ...pay("20261222", 300)])).toBeUndefined();
      expect(w([...month("202610", 100), ...pay("20261110", 200), ...month("202611", 120), ...month("202612", 150, "18"), ...pay("20261222", 240)])).toMatchObject({ amount: 300 });
      // 옮긴 전표의 날짜(12/31)보다 먼저 낸 것도 뺀다. 기준일 뒤 날짜로 미리 넣은 납부는 아직 안 낸 것이다.
      const late = [...base, ...month("202612", 150, "31")];
      expect(w([...late, ...pay("20261222", 300)])).toBeUndefined();
      expect(w([...late, ...pay("20261222", 100)])).toMatchObject({ amount: 200 });
      expect(w([...late, ...pay("20261230", 300)])).toMatchObject({ amount: 300 });
    });
    // 자동 검토(PR 350): 지난달 전표가 덜 들어왔는데 그 몫을 10일 전에 이미 냈으면 앞 달 금액으로 또 어림하지 않는다.
    it("덜 들어온 달을 앞 달 실제로 어림할 때 그 뒤 이미 낸 금액을 뺀다(예수금·미지급비용 모두)", () => {
      const W = (m: string, i: number) => [{ ...line(`${m}25`, `d${i}`, "25400", 0, 7), tradeCode: "T2" }, { ...line(`${m === "202608" ? "202609" : m === "202609" ? "202610" : "202611"}10`, `e${i}`, "25400", 7, 0), tradeCode: "T2" }];
      const ls = [...W("202608", 1), ...W("202609", 2), ...W("202610", 3)], paid = (n: number) => ({ ...line("20261205", "p", "25400", n, 0), tradeCode: "T2" });
      const w = (x: typeof ls) => taxPayments(x, [], "20261206", "20261231").items.find((i) => i.id === "tax:wht:202611:T2");
      expect(w(ls)).toMatchObject({ estimate: 7 });
      expect(w([...ls, paid(7)])).toBeUndefined();
      expect(w([...ls, paid(3)])).toMatchObject({ estimate: 4 });
      const via = [...month("202609", 100), ...pay("20261010", 200), ...month("202610", 100), ...pay("20261110", 200)];
      const v = (x: typeof via) => taxPayments(x, [], "20261206", "20261231").items.find((i) => i.id === "tax:wht:202611:N1");
      expect(v(via)).toMatchObject({ estimate: 200 });
      expect(v([...via, ...pay("20261205", 200)])).toBeUndefined();
      // 앞 달(10월) 몫을 늦게 낸 것이면 11월 몫은 그대로 남는다.
      expect(v([...month("202609", 100), ...pay("20261010", 200), ...month("202610", 100), ...pay("20261205", 200)])).toMatchObject({ estimate: 200 });
    });
    it("처음 옮긴 전표가 뒤 달 날짜로 미리 들어와도 앞 달 몫의 납부 방식과 금액은 바뀌지 않는다", () => {
      const own = [T("20261125", "s1", "25400", 0, 120, "N1")];
      const r = taxPayments([...own, ...month("202612", 150, "31")], [], "20261208", "20270131");
      expect(r.items.find((i) => i.id === "tax:wht:202611:N1")).toMatchObject({ amount: 120, viaAccrual: false });
      expect(r.items.find((i) => i.id === "tax:wht:202612:N1")).toMatchObject({ amount: 300, viaAccrual: true });
    });
    it("쌓인 원천세·부가세는 그 기간 날짜로 이미 넣은 전표까지 센다", () => {
      const r = taxPayments([...taxLines, line("20261228", "7", "25400", 0, 50_000), line("20261231", "8", "13500", 100_000, 0)], [], "20261215", "20270131");
      expect(r.items.find((i) => i.id === "tax:wht:202612")).toMatchObject({ amount: null, accrued: 150_000 });
      expect(r.items.find((i) => i.id === "tax:vat:2026Q4")).toMatchObject({ amount: null, accrued: 600_000 });
    });
    it("월초에 지난달 급여 전표가 아직 없으면(매달 있던 납부처) 0이 아니라 앞 달 실제로 어림", () => {
      const W = (m: string, i: number, pays = true) => [...(pays ? [{ ...line(`${m}10`, `e${i}`, "25400", 7, 0), tradeCode: "T2" }] : []), { ...line(`${m}25`, `d${i}`, "25400", 0, 7), tradeCode: "T2" }];
      const ls = [...W("202608", 1, false), ...W("202609", 2), ...W("202610", 3), { ...line("20261110", "e4", "25400", 7, 0), tradeCode: "T2" }];
      const r = taxPayments(ls, [], "20261202", "20261231");
      expect(r.items.find((i) => i.id === "tax:wht:202611:T2")).toMatchObject({ amount: null, estimate: 7, status: "unknown", due: "20261210" });
      // 한두 줄만 먼저 들어온 달도 아직 덜 들어온 달이다(앞 석 달 평균의 절반 미만)
      expect(taxPayments([...ls, { ...line("20261130", "d9", "25400", 0, 1), tradeCode: "T2" }], [], "20261202", "20261231").items.find((i) => i.id === "tax:wht:202611:T2")).toMatchObject({ amount: null, estimate: 7 });
      // 석 달 이어서 쌓이지 않던 납부처는 어림하지 않는다
      expect(taxPayments(ls.filter((l) => l.date !== "20260925"), [], "20261202", "20261231").items.find((i) => i.id === "tax:wht:202611:T2")).toBeUndefined();
    });
  });
  it("반기 납부처도 월초에 마지막 달 전표가 아직 없으면 그 달 몫을 앞 달 실제로 더해 어림한다", () => {
    const W = (d: string, v: string, dr: number, cr: number) => ({ ...line(d, v, "25400", dr, cr), tradeCode: "T1", tradeName: "세무서" });
    const prev = [W("20260110", "a", 60, 0), W("20260710", "b", 60, 0), ...["01", "02", "03", "04", "05", "06", "07", "08", "09", "10", "11"].map((m, i) => W(`2026${m}25`, `c${i}`, 0, 10))];
    const at = (p: typeof prev, amt: number) => taxPayments([line("20270103", "z", "81100", 1, 0)], [], "20270103", "20270131", [], [{ cd_acctit: "25400", mn_amt: amt, cd_trade: "T1" }], p).items.find((i) => i.id === "tax:wht:202612:T1");
    expect(at(prev, 50)).toMatchObject({ amount: null, estimate: 60, cycle: "semiannual" });
    expect(at([...prev, W("20261225", "c12", 0, 10)], 60)).toMatchObject({ amount: 60 });   // 12월 전표가 다 있으면 잔액 그대로
  });
  it("반기 납부처: 뒤 날짜로 미리 넣은 납부 전표는 아직 나가지 않은 금액이라 쌓인 잔액에서 빼지 않는다", () => {
    const W = (d: string, v: string, dr: number, cr: number) => ({ ...line(d, v, "25400", dr, cr), tradeCode: "T1", tradeName: "세무서" });
    const ls = [W("20260110", "a", 60, 0), ...["01", "02", "03"].map((m, i) => W(`2026${m}25`, `c${i}`, 0, 100))];
    const at = (more: typeof ls) => {
      const r = taxPayments([...ls, ...more], [], "20260615", "20260731", [], [{ cd_acctit: "25400", mn_amt: 60, cd_trade: "T1" }]);
      return r.items.find((i) => i.id === "tax:wht:202606:T1");
    };
    expect(at([])).toMatchObject({ accrued: 300, cycle: "semiannual" });
    expect(at([W("20260630", "p", 300, 0), line("20260630", "p", "10300", 0, 300)])).toMatchObject({ accrued: 300 });
    expect(at([W("20260630", "m", 0, 20)])).toMatchObject({ accrued: 320 });   // 뒤 날짜로 미리 넣은 쌓인 몫은 센다
  });
  it("환급(음수)·증가 없음은 납부 없음", () => {
    const r = taxPayments([line("20261015", "1", "13500", 50, 0)], [], "20261231", "20270131");
    expect(r.events).toEqual([]);
    expect(r.items.find((i) => i.id === "tax:vat:2026Q4")).toMatchObject({ amount: -50, status: "none" });
  });
});

describe("forecastMonths (6개월)", () => {
  // 손계산: 시작 10,000,000 (11/30 시산표). 11월 원천세 250,000(12/10)은 12월 자금계획에 원전표 없는 지급 줄이 있어
  // 그 안에 들어 있을 수 있으므로 더하지 않고 확인 필요(excluded).
  // 12월: −2,000,000(12/20) −1,000,000(12/31 차입금, 자금계획) = 7,000,000
  // 2월: 국민은행 만기 −3,000,000 = 4,000,000. 나머지 달은 그대로.
  const start = startingCash([{ cd_acctit: "10100", llp: "10,000,000", rrp: "0" }], "20261130", [], "20261130");
  const plan = parsePlan([
    { date: "20261220", yn_inout: "지급", nm_fitem: "외주비", mn_fplan: "2,000,000" },
    { date: "20261231", yn_inout: "지급", nm_fitem: "차입금상환", nm_trade: "신한은행", cd_trade: "1", mn_fplan: "1,000,000" },
  ]).items;
  const loans = [
    { nm_trade: "신한은행", cd_trade: "1", mn_janac: 1_000_000, da_expire: "20261231", ty_refund2: "만기일시상환", repay: true },
    { nm_trade: "국민은행", cd_trade: "2", mn_janac: 3_000_000, da_expire: "20270215", ty_refund2: "만기일시", repay: true },
  ];
  const jl = [line("20261105", "1", "25400", 0, 300_000), line("20261110", "2", "25400", 50_000, 0)];
  const f = forecastMonths({ start, plan, extra: [], loans, lines: jl });
  it("6달, 달 끝 잔액", () => {
    expect(f.months.map((m) => [m.month, m.inflow, m.outflow, m.endBalance])).toEqual([
      ["202612", 0, 3_000_000, 7_000_000],
      ["202701", 0, 0, 7_000_000],
      ["202702", 0, 3_000_000, 4_000_000],
      ["202703", 0, 0, 4_000_000],
      ["202704", 0, 0, 4_000_000],
      ["202705", 0, 0, 4_000_000],
    ]);
    expect(f.lowest).toEqual({ date: "20270215", balance: 4_000_000 });
    expect(f.taxes.find((t) => t.id === "tax:wht:202611")).toMatchObject({ status: "check", candidates: ["plan:0", "plan:1"] });
  });
  it("차입금 대조 결과와 모르는 세금(빠진 것)을 함께 돌려준다", () => {
    expect(f.loanMatches.map((m) => m.status)).toEqual(["inPlan", "added"]);
    expect(f.excluded.map((e) => e.id)).toEqual(expect.arrayContaining(["tax:vat:2026Q4", "tax:wht:202612"]));
    expect(f.excluded.every((e) => e.reason !== "")).toBe(true);
  });
  it("added: 자금계획 밖에서 넣은 차입금 만기·세금을 cat 을 붙여 돌려준다(4주 전망이 같은 결과를 씀)", () => {
    expect(f.added.map((e) => [e.id, e.cat, e.amount])).toEqual([["loan:1", "차입금 만기", 3_000_000]]);
    const t = forecastMonths({ start, plan: [], extra: [], loans: [], lines: jl });
    expect(t.added.find((e) => e.id === "tax:wht:202611")).toMatchObject({ cat: "세금", date: "20261210", direction: "out" });
  });
});

describe("리뷰 반영", () => {
  it("만기가 지났는데 잔액이 남은 일시상환 차입금은 버리지 않고 notModeled 로", () => {
    const r = loanMaturities([{ nm_trade: "가은행", cd_trade: "6", mn_janac: 50, da_expire: "20261120", ty_refund2: "만기일시", repay: true }], [], "20261130", "20270531");
    expect(r.notModeled).toEqual([expect.objectContaining({ loanId: "loan:0", due: "20261120", type: "만기 지남(만기일시)" })]);
  });
  it("자금계획 짝은 전망 기간 안의 항목만", () => {
    const p = parsePlan([{ date: "20261128", yn_inout: "지급", nm_trade: "가은행", cd_trade: "6", mn_fplan: "30" }]).items;
    const r = loanMaturities([{ nm_trade: "가은행", cd_trade: "6", mn_janac: 30, da_expire: "20261205", ty_refund2: "만기일시", repay: true }], p, "20261130", "20270531");
    expect(r.matches[0]!.status).toBe("added");
    expect(r.events.length).toBe(1);
  });
});

describe("예상(남은 예산) 지급은 잔액에 섞지 않고 따로", () => {
  const start = startingCash([{ cd_acctit: "10100", llp: "1,000", rrp: "0" }], "20261130", [], "20261130");
  const exp = [{ id: "budget:P1", date: "20261204", direction: "out" as const, amount: 300, source: "budget" as const, label: "" },
    { id: "budget:P2", date: "20270115", direction: "out" as const, amount: 50, source: "budget" as const, label: "" }];
  it("4주: 4주 안의 expected 목록만", () => {
    const f = forecastWeeks({ asOf: "20261130", expected: exp });
    expect(f.expected.map((e) => e.id)).toEqual(["budget:P1"]);
  });
  it("6개월: 달마다 expectedOut", () => {
    const f = forecastMonths({ start, plan: [], extra: [], loans: [], lines: [], expected: exp });
    expect(f.months.map((m) => m.expectedOut)).toEqual([300, 50, 0, 0, 0, 0]);
    expect(f.months[0]!.endBalance).toBe(1_000);
  });
});

describe("차입금 만기 ↔ 자금계획 상환은 거래처코드로(앞 0 무시)", () => {
  it("이름이 달라도 코드가 같으면 이미 있음, 이름만 같고 코드가 다르면 더함", () => {
    const p = parsePlan([
      { date: "20261231", yn_inout: "지급", nm_trade: "신한", cd_trade: "256", mn_fplan: "1,000" },
      { date: "20261231", yn_inout: "지급", nm_trade: "국민은행", cd_trade: "999", mn_fplan: "500" },
    ]).items;
    const r = loanMaturities([
      { nm_trade: "신한은행", cd_trade: "0000000256", mn_janac: 1_000, da_expire: "20261231", ty_refund2: "만기일시", repay: true },
      { nm_trade: "국민은행", cd_trade: "0000000300", mn_janac: 500, da_expire: "20261231", ty_refund2: "만기일시", repay: true },
    ], p, "20261130", "20270531");
    expect(r.matches.map((m) => m.status)).toEqual(["inPlan", "added"]);
  });
});


// 중복 계산 묶음 4(M8): 분기 부가세 셈(앞 예정 분기 환급 빼기)과 셈에 쓰는 장부 줄은 자금 전망·결산 「지난 분기 부가세」가 이 둘을 같이 쓴다.
describe("분기 부가세 한 곳(vatBookLines·vatQuarterRaw)", () => {
  const ls = [
    line("20260115", "1", "13500", 400, 0),      // 1분기 환급 −400
    line("20260415", "2", "25500", 0, 1_000),    // 2분기 +1,000
    line("20260715", "3", "25500", 0, 500),      // 3분기 +500 (앞 분기 환급과 무관)
  ];
  it("확정 분기(2·4분기)는 앞 예정 분기 환급만큼 뺀다", () => {
    expect(vatQuarterRaw(ls, "20260401", "20260630")).toEqual({ raw: 600, carry: -400 });
  });
  it("예정 분기(1·3분기)는 앞 분기를 보지 않는다", () => {
    expect(vatQuarterRaw(ls, "20260701", "20260930")).toEqual({ raw: 500, carry: 0 });
  });
  it("앞 분기가 낼 세금(양수)이면 빼지 않는다", () => {
    expect(vatQuarterRaw([line("20260115", "1", "25500", 0, 300), ls[1]], "20260401", "20260630")).toEqual({ raw: 1_000, carry: 0 });
  });
  it("작년 분개장은 올해 1/1 앞 줄만 더한다", () => {
    const prev = [line("20251215", "9", "25500", 0, 70), line("20260105", "8", "25500", 0, 5)];
    expect(vatBookLines(ls, prev, "20260410").map((l) => l.voucher)).toEqual(["9", "1", "2", "3"]);
    expect(vatBookLines(ls, [], "20260410")).toBe(ls);
  });
});

describe("차입금 만기와 계획의 일대일 대조", () => {
  const loan = (da_expire: string) => ({ da_expire, ty_refund2: "만기일시", cd_trade: "0001", mn_janac: 100, repay: true });
  const plan = (date: string) => ({ date, cd_trade: "1", yn_inout: "지급", mn_fplan: 100 });
  const check = (dues: string[], dates: string[]) => loanMaturities(dues.map(loan), parsePlan(dates.map(plan)).items, "20251231", "20260531");
  it("차입금·계획 순서를 각각 뒤집어도 두 만기를 서로 다른 계획에 연결한다", () => {
    for (const dues of [["20260101", "20260210"], ["20260210", "20260101"]]) {
      for (const dates of [["20260120", "20260210"], ["20260210", "20260120"]]) {
        const r = check(dues, dates);
        expect(r.events).toEqual([]);
        expect(r.matches.map((x) => x.planId).sort()).toEqual(["plan:0", "plan:1"]);
      }
    }
  });
  it("앞뒤 30·31일까지 인정하고 32일은 제외한다", () => {
    for (const d of ["20260201", "20260202", "20260403", "20260404"]) expect(check(["20260304"], [d]).events).toHaveLength(0);
    for (const d of ["20260131", "20260405"]) expect(check(["20260304"], [d]).events).toHaveLength(1);
    expect(check(["20260101", "20260102"], ["20260101"]).events).toHaveLength(1);
  });
});

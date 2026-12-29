import { describe, it, expect } from "vitest";
import { collectDiff, renderCollectDiff } from "./collectdiff";
import type { Captures } from "./localstore";

const cap = (label: string, rows: Record<string, unknown>[], part = "p1") => ({ label, parts: { [part]: { at: "2099-01-01T00:00:00Z", rows } } });
const jl = (no: string, acct: string, debit: number, credit: number, extra: Record<string, unknown> = {}) => ({
  da_date: "20990105", no_acct: no, sq_acttax2: `${no}-${acct}`, cd_acctit: acct, nm_acctit: "", mn_bungae1: debit, mn_bungae2: credit,
  cd_trade: "T1", nm_trade: "가상", nm_remark: `적요<${no}>`, nm_project: "", nm_dept: "", ...extra,
});
const plan = (trade: string, item: string, date: string, amt: number, extra: Record<string, unknown> = {}) =>
  ({ date, cd_trade: trade, nm_trade: "가상처", cd_fitem: item, nm_fitem: "항목", mn_fplan: amt, rmk_fplan: "", yn_inout: "지급", ...extra });
const pay = (no: string, amt: string, st = "", extra: Record<string, unknown> = {}) => ({ 번호: no, 금액: amt, 파트너: "가상 <상사>", 지급요청일: "2099-01-05", 팀장승인: st, 관리팀승인: "", 사장님승인: "", ...extra });

const before = (): Captures => ({
  wehago_journal: cap("분개장", [jl("1", "11100", 1000, 0), jl("1", "40100", 0, 1000), jl("2", "81100", 500, 0), jl("2", "25300", 0, 500), jl("3", "81100", 70, 0)]),
  wehago_plan_detail: cap("자금계획", [plan("A", "201", "2099-02-01", 100), plan("A", "201", "2099-02-10", 200), plan("B", "201", "2099-02-05", 300), plan("C", "201", "2099-02-07", 50)]),
  intranet_payments: cap("지급", [pay("1", "1,000", "대기"), pay("2", "2,000")]),
  wehago_loans: cap("차입", [{ a: 1 }, { a: 2 }]),
});

describe("collectDiff", () => {
  it("해가 바뀌는 첫 받기: 시산표·초기이월은 같은 해끼리만 견준다", () => {
    const tb = (y: number, n: number) => ({ label: "시산표", parts: { [`ac_start_date=${y}0101&search_date=${y}1231`]: { at: "2099-01-01T00:00:00Z", rows: Array.from({ length: n }, (_, i) => ({ i })) } } });
    const op = (g: number, n: number) => ({ label: "초기이월", parts: { [`bsflist_01&gisu=${g}`]: { at: "2099-01-01T00:00:00Z", rows: Array.from({ length: n }, (_, i) => ({ i })) } } });
    const b: Captures = { wehago_trial_balance: tb(2026, 50), wehago_opening: op(2, 40) };
    const a: Captures = { wehago_trial_balance: tb(2027, 5), wehago_trial_balance_prev: tb(2026, 50), wehago_opening: op(3, 0), wehago_opening_prev: op(2, 40) };
    expect(collectDiff(b, a).others).toEqual([]);
    expect(collectDiff(b, { ...a, wehago_trial_balance_prev: tb(2026, 52) }).others).toEqual([{ source: "wehago_trial_balance", label: expect.any(String), before: 50, after: 52 }]);
  });
  it("분개장: 새·없어진·바뀐 전표(줄 순서 무관)", () => {
    const a = before();
    a.wehago_journal = cap("분개장", [
      jl("2", "25300", 0, 500), jl("2", "81100", 500, 0),          // 순서만 다름 → 같은 전표
      jl("1", "11100", 1200, 0), jl("1", "40100", 0, 1200),        // 금액 바뀜
      jl("4", "81100", 9000, 0), jl("4", "25300", 0, 9000, { nm_remark: "큰 건 <b>" }), // 새 전표
    ]);
    const d = collectDiff(before(), a);
    expect(d.journal).toMatchObject({ added: 1, removed: 1, changed: 1, addedDebit: 9000 });
    expect(d.journal!.top[0]).toMatchObject({ date: "2099-01-05", amount: 9000 });
  });
  // 해 넘김(문제 분석 1-5, 2026-12-29): 1월 첫 받기에서 올해 자리의 장부가 작년 것에서 새해 것으로 바뀐다.
  it("분개장은 같은 해끼리 견준다: 새해 첫 받기에서 작년 전표를 없어진 것으로 세지 않고, 작년 전표를 고친 것은 센다", () => {
    const y26 = (no: string, amount = 100) => jl(no, "81100", amount, 0, { da_date: "20981230" }), y27 = (no: string) => jl(no, "81100", 5, 0, { sq_acttax2: `n${no}` });
    const k = (y: number) => `start_date=${y}0101&end_date=${y}1231`;
    const b: Captures = { wehago_journal: cap("분개장", [y26("1"), y26("2")], k(2098)) };
    const a: Captures = { wehago_journal: cap("분개장", [y27("1")], k(2099)), wehago_journal_prev: cap("작년", [y26("1"), y26("2", 300)], k(2098)) };
    expect(collectDiff(b, a).journal).toMatchObject({ added: 1, removed: 0, changed: 1, addedDebit: 5 });
    delete a.wehago_journal_prev;   // 작년 장부가 뒤 자료에 없으면 견줄 수 없다
    expect(collectDiff(b, a).journal).toMatchObject({ added: 1, removed: 0, changed: 0 });
  });
  it("처음 받은 작년 장부는 새 전표로 세지 않는다", () => {
    const a = before();
    a.wehago_journal_prev = cap("작년", [jl("9", "81100", 5, 0, { da_date: "20980105" })]);
    expect(collectDiff(before(), a).journal).toMatchObject({ added: 0, removed: 0, changed: 0 });
  });
  it("자금계획: 열쇠 없이 거래처·항목·일자·금액으로 새로 생김·없어짐·일자·금액 바뀜", () => {
    const a = before();
    a.wehago_plan_detail = cap("자금계획", [
      plan("B", "201", "2099-02-05", 300),                // 그대로
      plan("A", "201", "2099-02-01", 150),                // 금액 바뀜(100 → 150)
      plan("A", "201", "2099-02-20", 200),                // 일자 바뀜(2/10 → 2/20)
      plan("D", "201", "2099-03-01", 700),                // 새로 생김 (C 없어짐)
    ]);
    const p = collectDiff(before(), a).plan!;
    expect(p).toMatchObject({ added: 1, removed: 1, dateChanged: 1, amountChanged: 1, addedAmount: 700, removedAmount: 50, amountDelta: 50 });
  });
  it("자금계획: 비고의 원전표가 있으면 그것으로 같은 줄을 따라간다(자금계획 변동 화면과 같은 열쇠)", () => {
    const rmk = (o: string) => ({ rmk_fplan: `매입 - 0000000101 - ${o} - [지급예정일]` });
    const P = (o: string, date: string, amt: number) => plan("0000000101", "201", date, amt, rmk(o));
    const D = (b: Record<string, unknown>[], a: Record<string, unknown>[]) => collectDiff({ wehago_plan_detail: cap("자금계획", b) }, { wehago_plan_detail: cap("자금계획", a) }).plan!;
    // 일자와 금액이 함께 바뀌어도 같은 줄: 새로 생김·없어짐이 아니다
    expect(D([P("2098120101", "2099-02-01", 100)], [P("2098120101", "2099-02-20", 150)])).toMatchObject({ added: 0, removed: 0, changed: 1, dateChanged: 1, amountChanged: 1, amountDelta: 50, top: [{ kind: "일자·금액 바뀜", beforeDate: "20990201", date: "20990220" }] });
    // 거래처·금액이 같아도 원전표가 다르면 다른 줄: 하나는 없어지고 하나는 새로 생김
    expect(D([P("2098120101", "2099-02-01", 100)], [P("2098120502", "2099-02-20", 100)])).toMatchObject({ added: 1, removed: 1, changed: 0, dateChanged: 0 });
  });
  it("지급요청: 작년·내년 목록의 요청도 본다. 처음 받은 해 목록은 새 요청으로 세지 않는다", () => {
    const y = (rows: Record<string, unknown>[], year: string) => cap("지급", rows, `gyear=${year}`);
    const q = (n: string, st = "") => pay(n, "1,000", st, { quo_num: n });
    const b: Captures = { intranet_payments: y([q("11")], "2099"), intranet_payments_next: y([q("21")], "2100") };
    const a: Captures = { intranet_payments: y([q("11")], "2099"), intranet_payments_next: y([q("21", "수락완료"), q("22")], "2100"), intranet_payments_prev: y([q("1"), q("2")], "2098") };
    const d = collectDiff(b, a);
    expect(d.payments).toMatchObject({ added: 1, addedAmount: 1000, statusChanged: 1 });
    expect(d.others).toEqual([]);
    expect(d.newSources).toEqual(["인트라넷 지급 요청(작년)"]);
    const gone = collectDiff(a, b);   // 거꾸로: 내년 목록에서 한 건 없어짐(작년 목록은 뒤 자료에 없어 견주지 않음)
    expect(gone.payments).toMatchObject({ added: 0, removed: 1 });
    expect(collectDiff({ intranet_payments: a.intranet_payments_next! }, { intranet_payments: b.intranet_payments_next! }).none).toBe(false);
  });
  it("지급요청: 두 해 목록에 겹친 요청은 늦게 받은 목록의 승인 상태로 견준다", () => {
    const y = (rows: Record<string, unknown>[], year: string, at: string) => ({ label: "지급", parts: { [`gyear=${year}`]: { at, rows } } });
    const base = y([pay("1", "1,000", "대기", { quo_num: "1001" })], "2026", "2026-12-20T00:00:00Z");
    const at = (state: string, when: string): Captures => ({ intranet_payments: base, intranet_payments_next: y([pay("1", "1,000", state, { quo_num: "1001" })], "2027", when) });
    expect(collectDiff(at("대기", "2026-12-21T00:00:00Z"), at("승인완료", "2026-12-22T00:00:00Z")).payments).toMatchObject({ added: 0, removed: 0, statusChanged: 1 });
  });
  it("지급요청: 처음 받은 내년 목록에 올해 요청이 겹쳐 있어도 없어진 것이 아니다. 올해 목록의 새 요청도 놓치지 않는다", () => {
    const y = (rows: Record<string, unknown>[], year: string, at: string) => ({ label: "지급", parts: { [`gyear=${year}`]: { at, rows } } });
    const q = (n: string) => pay(n, "1,000", "", { quo_num: n });
    const b: Captures = { intranet_payments: y([q("11")], "2099", "2099-12-01T00:00:00Z") };
    const a: Captures = { intranet_payments: y([q("11"), q("12")], "2099", "2099-12-02T00:00:00Z"), intranet_payments_next: y([q("11"), q("12"), q("21")], "2100", "2099-12-02T00:01:00Z") };
    expect(collectDiff(b, a).payments).toMatchObject({ added: 1, removed: 0 });
  });
  it("지급요청: 고유번호 없는 옛 줄은 해와 번호로 본다. 올해 목록이 없어도 내년 목록끼리 견준다", () => {
    const y = (rows: Record<string, unknown>[], year: string) => cap("지급", rows, `gyear=${year}`);
    const b: Captures = { intranet_payments: y([pay("5", "1,000")], "2099"), intranet_payments_next: y([pay("5", "1,000")], "2100") };
    expect(collectDiff(b, structuredClone(b)).payments).toMatchObject({ added: 0, removed: 0, statusChanged: 0 });
    const a: Captures = { ...b, intranet_payments_next: y([pay("5", "1,000"), pay("6", "2,000")], "2100") };
    expect(collectDiff(b, a).payments).toMatchObject({ added: 1, addedAmount: 2000, removed: 0 });
    const only = (c: Captures): Captures => ({ intranet_payments_next: c.intranet_payments_next! });
    expect(collectDiff(only(b), only(a)).payments).toMatchObject({ added: 1, removed: 0 });
    expect(collectDiff(only(b), only(a)).none).toBe(false);
  });
  it("지급요청: 새 요청·금액·승인 상태 바뀜", () => {
    const a = before();
    a.intranet_payments = cap("지급", [pay("2", "2,000"), pay("1", "1,000", "수락완료"), pay("3", "5,000")]);
    const y = collectDiff(before(), a).payments!;
    expect(y).toMatchObject({ added: 1, addedAmount: 5000, statusChanged: 1 });
  });
  it("금액을 못 읽은 새 요청은 합계에서 빼고 「모름 N건」(0원으로 세지 않음, 사용자 카드 Q3 2026-12-23)", () => {
    const a = before();
    a.intranet_payments = cap("지급", [pay("1", "1,000", "대기"), pay("2", "2,000"), pay("3", "5,000"), pay("4", "오천")]);
    const d = collectDiff(before(), a);
    expect(d.payments).toMatchObject({ added: 2, addedAmount: 5000, addedUnknown: 1 });
    expect(d.payments!.top.map((x) => x.amount)).toEqual([5000]);
    expect(renderCollectDiff(d, "")).toContain("모름 1건");
  });
  it("그 밖 자료는 줄 수만, 같으면 달라진 것이 없다", () => {
    expect(collectDiff(before(), before()).none).toBe(true);
    expect(renderCollectDiff(collectDiff(before(), before()), "")).toContain("나머지 자료도 줄 수가 그대로");
    const a = before(); a.wehago_loans = cap("차입", [{ a: 1 }, { a: 2 }, { a: 3 }]);
    const d = collectDiff(before(), a);
    expect(d.others).toEqual([{ source: "wehago_loans", label: "위하고 차입금현황", before: 2, after: 3 }]);
  });
  it("앞 자료가 없으면 처음 받은 자료", () => {
    const d = collectDiff({}, before());
    expect(d.first).toBe(true);
    expect(renderCollectDiff(d, "")).toContain("처음 수집 자료");
  });
  it("해를 넘긴 자금계획 날짜는 해를 붙여 보인다(12/28 → 2027/1/4, 연도 넘어갈 때 점검 #32)", () => {
    const b: Captures = { wehago_plan_detail: cap("자금계획", [plan("A", "201", "2026-12-28", 100)]) };
    const a: Captures = { wehago_plan_detail: cap("자금계획", [plan("A", "201", "2027-01-04", 100)]) };
    const h = renderCollectDiff(collectDiff(b, a), "2026-12-30T01:00:00Z");
    expect(h).toContain("12/28 → 2027/1/4");
    const h2 = renderCollectDiff(collectDiff(b, a), "2027-01-02T01:00:00Z");
    expect(h2).toContain("2026/12/28 → 1/4");
  });
  it("한 줄 요약과 이스케이프", () => {
    const a = before();
    a.wehago_journal = cap("분개장", [...(before().wehago_journal!.parts.p1!.rows as Record<string, unknown>[]), jl("9", "81100", 10, 0, { nm_remark: "<script>" }), jl("9", "25300", 0, 10)]);
    a.intranet_payments = cap("지급", [pay("1", "1,000", "대기"), pay("2", "2,000"), pay("3", "5,000")]);
    const h = renderCollectDiff(collectDiff(before(), a), "2099-01-05T01:00:00Z");
    expect(h).toContain("새 전표 1건");
    expect(h).toContain("새 지급요청 1건");
    expect(h).toContain("<details");
    expect(h).not.toContain("<script>");
    expect(h).toContain("가상 &lt;상사&gt;");
    expect(h).toContain("5,000");
  });
  it("큰 자료(분개장 1.5만 줄)도 빠르다", () => {
    const rows: Record<string, unknown>[] = [];
    for (let i = 0; i < 7500; i++) { rows.push(jl(String(i), "81100", i + 1, 0), jl(String(i), "25300", 0, i + 1)); }
    const b: Captures = { wehago_journal: cap("분개장", rows) };
    const a: Captures = { wehago_journal: cap("분개장", [...rows].reverse().concat([jl("x", "81100", 5, 0)])) };
    const t = Date.now();
    const d = collectDiff(b, a);
    expect(Date.now() - t).toBeLessThan(2000);
    expect(d.journal).toMatchObject({ added: 1, removed: 0, changed: 0 });
  });
});

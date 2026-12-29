// 계산서 답 「더 끊을 것 / 이 금액으로 끝났음」과 전표 없는 프로젝트·날짜 없는 요청(판단 구조 4단계, 사용자 2026-12-25): 첫 화면·보고서·프로젝트 차이·「직접 정한 것」이 한 판정을 읽는다.
import { describe, expect, it } from "vitest";
import type { Captures } from "../localstore";
import { emptyFixes, FIXES_KEY, fixCount, readFixes, type CheckFixes } from "../calc/fixes";
import { adviceTodos, gapToJudge, projectGapTodos } from "../today";
import { renderTodo } from "../todoSheet";
import { gapNote } from "../summary";
import { buildClosing } from "../closing/build";
import { buildOwn } from "./fromCalc";
import { monthCheck } from "./readiness";
import { renderCeoWeek } from "./docs";
import { renderOwn } from "./views";
import { WATCHING } from "./checkActs";
import { REOPENED } from "../calc/judge";
import { NOT_DUE_LABEL } from "../calc/unbilled";
import { mergeStamped } from "../../../server/value-sync.mjs";
import { caps, j } from "./judge.test.data";

const M = 1_000_000, MORE = "더 끊을 것", DONE = "이 금액으로 끝났음";
type Row = Record<string, unknown>;
/** 견적 1,000만·실행가 0(차이 원인은 매출뿐), 매출 rev. */
const data = (o: { rev?: number; proj?: Row; pays?: Row[]; none?: boolean } = {}): Captures => {
  const c = caps(), rev = o.rev ?? 4 * M;
  c.wehago_journal!.parts.a!.rows = [
    ...(o.none ? [] : [j("20261110", "1", "1", "10800", "외상매출금", rev, 0, "1", "A", "[W1][P1] 행사"), j("20261110", "1", "2", "40100", "용역매출", 0, rev, "1", "A", "[W1][P1] 행사"),
      j("20261111", "2", "1", "45500", "외주용역비", 5 * M, 0, "2", "B", "[W1][P1] 행사"), j("20261111", "2", "2", "25300", "미지급금", 0, 5 * M, "2", "B")]),
    j("20261130", "6", "1", "83100", "지급수수료", 1, 0), j("20261130", "6", "2", "10300", "보통예금", 0, 1)] as never;
  Object.assign(c.intranet_projects!.parts.p!.rows[0] as Row, { 견적금액: String(10 * M), 실행가: String(5 * M), 행사일: "2026-10-20", 팀장: "미승인" }, o.proj);
  c.intranet_payments!.parts.p!.rows = (o.pays ?? []) as never;
  return c;
};
const build = (c: Captures, fixes: CheckFixes = emptyFixes(), o: object = {}) => buildOwn(c, "20261201", { minCash: null, fixes, ...o })!;
const said = (answer: "more" | "done", sig = `${10 * M}|${4 * M}`, at = "2026-11-30T03:00:00Z"): CheckFixes => ({ ...emptyFixes(), invoices: { P1: { answer, sig, at } } });
const model = (f?: CheckFixes, c = data()) => build(c, f).model;
const screen = (m: ReturnType<typeof model>) => { const a = adviceTodos(m, "2026-12-01"); return [...a.items, ...projectGapTodos(gapToJudge(m), a.invoiced)].filter((x) => x.title.includes("[P1]")); };
const rule = (m: ReturnType<typeof model>, topic: string) => m.judged!.find((x) => x.topic === topic && x.target === "P1")!;
const count = (m: ReturnType<typeof model>) => Number(renderCeoWeek(m, { added: new Set() }).replace(/<[^>]+>/g, "").match(/계산서 미발행(\d+)건/)?.[1] ?? 0);

describe("계산서 답", () => {
  it("물을 때 두 단추가 그때 금액과 함께 나오고, 차이 줄은 따로 묻지 않는다", () => {
    const m = model(), s = screen(m);
    expect(s).toHaveLength(1); expect(s[0]!.grp).toBe("계산서 미발행");
    expect(s[0]!.acts.filter((a) => a.own).map((a) => [a.label, a.own])).toEqual([
      [MORE, { act: "invoice", key: "P1", sig: `${10 * M}|${4 * M}`, todo: "more" }], [DONE, { act: "invoice", key: "P1", sig: `${10 * M}|${4 * M}`, todo: "done" }]]);
    expect(renderTodo({ items: s, today: "2026-12-01", done: 0, notes: {} })).toContain(`data-own-act="invoice" data-key="P1" data-sig="${10 * M}|${4 * M}" data-todo="more"`);
    expect(count(m)).toBe(1);
  });
  it("더 끊을 것: 묻지 않고 지켜보되 보고서 미발행에는 그대로 센다", () => {
    const m = model(said("more"));
    expect(rule(m, "계산서")).toMatchObject({ rule: "more", state: "지켜보는 중" });
    expect(rule(m, "프로젝트 차이")).toMatchObject({ rule: "invoice-wait", state: "지켜보는 중" });
    expect(screen(m)).toEqual([]);
    expect(m.monthSales.invoicesDue).toEqual([expect.objectContaining({ code: "P1", more: true })]);
    expect(count(m)).toBe(1);
    expect(gapNote(m.profitGap)).toMatch(/계산서나 팀장 승인을 기다리는 프로젝트<\/th><td class="n">1개<\/td><td>제외/);
    expect(monthCheck(m, null).rows.find((r) => r.id === "sales")!.need).toEqual([]);
  });
  it("30일이 지나도 그대로면 까닭과 함께 다시 묻는다", () => {
    const s = screen(model(said("more", undefined, "2026-10-25T03:00:00Z")));
    expect(s).toHaveLength(1); expect(s[0]!.sub).toContain("더 끊을 것이라고 답한 지"); expect(s[0]!.acts.map((a) => a.label)).toContain(DONE);
  });
  it("이 금액으로 끝났음: 첫 화면·보고서·프로젝트 차이에서 함께 끝난다", () => {
    const m = model(said("done"));
    expect(rule(m, "계산서").state).toBe("끝남"); expect(rule(m, "프로젝트 차이")).toMatchObject({ rule: "invoice-done", state: "끝남" });
    expect(screen(m)).toEqual([]); expect(m.monthSales.invoicesDue).toEqual([]); expect(m.monthSales.invoicesOther).toEqual([]); expect(count(m)).toBe(0);
    expect(m.checks.flatMap((c) => c.rows ?? []).filter((r) => r._reopen)).toEqual([]);   // 본인이 끝낸 것은 시스템이 끝낸 목록에 넣지 않는다
  });
  it("금액이 바뀌면 답을 쓰지 않고 다시 묻고, 「직접 정한 것」에서 되돌릴 수 있다", () => {
    const m = model(said("done", `${10 * M}|${3 * M}`));
    expect(rule(m, "계산서").rule).toBe("unbilled");
    const mine = (x: ReturnType<typeof model>) => x.checks.find((c) => c.title === "직접 정한 것")!.rows![0]!;
    expect(mine(m)).toMatchObject({ 종류: "계산서 답", 설정값: DONE, 상태: "금액이 바뀌어 다시 확인 필요", _undo: "invoices|P1" });
    expect(mine(model(said("more")))).toMatchObject({ 설정값: MORE, 상태: "적용 중" });
    expect(mine(model(said("more", undefined, "2026-10-25T03:00:00Z")))).toMatchObject({ 상태: "30일이 지나 다시 확인 필요" });
  });
  it("금액은 그대로인데 답을 쓸 일이 없어진 것은 바뀌었다고 하지 않고 지금 판정을 적는다", () => {
    const m = model(said("more"), data({ proj: { 행사일: "2026-11-20" } }));
    expect(m.checks.find((c) => c.title === "직접 정한 것")!.rows![0]!.상태).toBe(rule(m, "계산서").why);
    const x = model(said("done", `${10 * M}|${3 * M}`), data({ proj: { 행사일: "2026-11-20" } }));
    expect(x.checks.find((c) => c.title === "직접 정한 것")!.rows![0]!.상태).toBe("금액이 바뀌어 다시 확인 필요");
  });
  it("지난 보고 다시 보기는 지금 한 답을 쓰지 않는다", () => {
    for (const a of ["more", "done"] as const) {
      const past = build(data(), said(a), { until: "20261125" }).model;
      expect(past.monthSales.invoicesDue).toEqual(build(data(), emptyFixes(), { until: "20261125" }).model.monthSales.invoicesDue); expect(past.monthSales.invoicesDue).toHaveLength(1);
    }
  });
  it("두 기기에서 답하면 늦은 답이 남고, 다른 프로젝트 답은 둘 다 남는다", () => {
    const at = (h: string) => `2026-12-01T0${h}:00:00Z`, one = (P: Record<string, ["more" | "done", string]>) => ({
      checkFixes: { ...emptyFixes(), invoices: Object.fromEntries(Object.entries(P).map(([k, [answer, h]]) => [k, { answer, sig: "1|2", at: at(h) }])) },
      savedAt: Object.fromEntries(Object.entries(P).map(([k, [, h]]) => [`f:invoices/${k}`, { at: at(h) }])) });
    const a = one({ P1: ["more", "1"], P2: ["done", "1"] }), b = one({ P1: ["done", "2"], P3: ["more", "1"] });
    for (const m of [mergeStamped(a, b), mergeStamped(b, a)]) {
      const f = readFixes(JSON.parse(JSON.stringify(m.checkFixes))).invoices;
      expect(Object.keys(f).sort()).toEqual(["P1", "P2", "P3"]); expect(f.P1!.answer).toBe("done"); }
  });
  it("저장값은 꼴이 맞는 것만 읽고, 직접 정한 것으로 센다", () => {
    const AT = "2026-11-30T03:00:00Z", f = readFixes({ invoices: { P1: { answer: "more", sig: "1|2", at: AT }, P2: { answer: "아무거나", sig: "1|2", at: AT }, P3: { answer: "done", at: AT }, P4: { answer: "more", sig: "1|2", at: "x" }, P5: { answer: "more", sig: "1|2" } } });
    expect(f.invoices).toEqual({ P1: { answer: "more", sig: "1|2", at: AT } }); expect(fixCount(f)).toBe(1); expect(FIXES_KEY).toBe("checkFixes");
    expect(readFixes({ seen: {} }).invoices).toEqual({});
  });
});

describe("팀장 승인된 프로젝트는 계산서 미발행에서 뺀다(사용자 카드 2026-12-28 「미발행에서도 빼기」)", () => {
  const lead = (o: Row = {}) => data({ proj: { 팀장: "승인완료", ...o } });
  it("첫 화면이 묻지 않고 대표 보고에서 빠지며, 본인 확인표에 까닭과 함께 남는다", () => {
    const m = model(undefined, lead());
    expect(count(model())).toBe(1); expect(count(m)).toBe(0);
    expect(rule(m, "계산서")).toMatchObject({ rule: "lead", state: "끝남" });
    expect(m.monthSales.invoicesDue).toEqual([]);
    expect(m.monthSales.invoicesOther).toEqual([expect.objectContaining({ code: "P1", amount: 6 * M, why: "lead" })]);
    expect(screen(m)).toEqual([]);
    expect(renderOwn(m, { added: new Set() }, "pl")).toContain(NOT_DUE_LABEL.lead);
  });
  it("계산서뿐인 차이도 함께 끝나되, 시스템이 끝낸 목록에서 다시 열 수 있다", () => {
    const m = model(undefined, lead({ 실행가: String(5 * M) }));
    expect(rule(m, "프로젝트 차이")).toMatchObject({ rule: "invoice-lead", state: "끝남" });
    expect(m.checks.flatMap((c) => c.rows ?? []).filter((r) => r._reopen)).toEqual([expect.objectContaining({ _reopen: "gap:P1" })]);
    const f = { ...emptyFixes(), seen: { "gap:P1": { at: "x", sig: REOPENED } } };
    expect(screen(model(f, lead())).map((x) => x.grp)).toEqual(["프로젝트 차이"]);
  });
  it("끝낼 때의 금액을 적어 두어, 뒤에 매출이 바뀌면 다시 묻는다", () => {
    const d = build(lead()), sig = d.settledNow["gap:P1"]!;
    expect(sig).toBe(d.model.profitGap!.rows[0]!.sig);
    const f = { ...emptyFixes(), closed: { "gap:P1": { at: "x", sig } } }, c = data({ rev: 2 * M, proj: { 팀장: "승인완료" } });
    expect(rule(model(f, lead()), "프로젝트 차이").rule).toBe("invoice-lead");
    expect(rule(model(f, c), "프로젝트 차이")).toMatchObject({ rule: "changed", state: "물어볼 것" });
  });
  it("예전 금액의 답이 남아 있어도 「직접 정한 것」에는 끝난 까닭을 적는다", () => {
    const x = model(said("done", `${10 * M}|${3 * M}`), lead());
    expect(x.checks.find((c) => c.title === "직접 정한 것")!.rows![0]!.상태).toBe(rule(x, "계산서").why);
  });
  it("결산에서 뺀 금액과 확인표에 남긴 금액이 같다", () => {
    const m = model(undefined, lead()), c = buildClosing(lead(), {}, "20261201", { fixes: emptyFixes() })!;
    expect(c.remain.settled.map((x) => [x.code, x.amount])).toEqual(m.monthSales.invoicesOther!.map((x) => [x.code, x.amount]));
  });
});

describe("행사 뒤 30일이 지나도 장부에 전표 없는 프로젝트", () => {
  const T = "행사 끝났는데 장부에 전표 없음", rows = (m: ReturnType<typeof model>) => m.checks.find((c) => c.title === T)?.rows ?? [];
  const closed = { 관리팀: "승인완료" };
  it("정산이 끝났는데 전표가 없으면 점검 줄로 묻고, 확인함으로 내린다", () => {
    const m = model(undefined, data({ none: true, proj: closed })), r = rows(m)[0]!;
    expect(rule(m, "프로젝트 차이")).toMatchObject({ rule: "no-vouchers", state: "물어볼 것" });
    expect(r).toMatchObject({ _seen: "novouchers:P1", _sig: `${10 * M}|20261020` }); expect(r._todo).toBeTruthy();
    const f = { ...emptyFixes(), seen: { "novouchers:P1": { at: "x", sig: String(r._sig) } } }, n = model(f, data({ none: true, proj: closed }));
    expect(rows(n)).toEqual([]); expect(rule(n, "프로젝트 차이")).toMatchObject({ rule: "no-vouchers", state: "끝남" });
    expect(n.checks.find((c) => c.title === "직접 정한 것")!.rows![0]!.대상).toContain("P1");
  });
  it("견적까지 비어 있어도 묻고, 확인함으로 내린다", () => {
    const c = () => data({ none: true, proj: { ...closed, 견적금액: "", 사전견적: "" } }), r = rows(model(undefined, c()))[0]!;
    expect(r).toMatchObject({ "견적(원)": "모름", _sig: "|20261020" });
    expect(rows(model({ ...emptyFixes(), seen: { "novouchers:P1": { at: "x", sig: String(r._sig) } } }, c()))).toEqual([]);
  });
  it("30일 안이거나 계산서에서 이미 물으면 점검 줄을 만들지 않는다. 지난 보고도 만들지 않는다", () => {
    expect(rows(model(undefined, data({ none: true, proj: { ...closed, 행사일: "2026-11-10" } })))).toEqual([]);
    const m = model(undefined, data({ none: true }));
    expect(rows(m)).toEqual([]); expect(screen(m)).toHaveLength(1);
    expect(rows(build(data({ none: true, proj: closed }), emptyFixes(), { until: "20261125" }).model)).toEqual([]);
  });
});

describe("지켜보는 중·판단 못 함의 까닭", () => {
  const rows = (m: ReturnType<typeof model>) => m.checks.find((c) => c.title === WATCHING)?.rows ?? [];
  it("묻지 않는 대상마다 까닭과 함께 점검 목록에서 볼 수 있다", () => {
    const m = model(said("more")), r = rows(m);
    expect(r).toContainEqual({ 분야: "계산서", 대상: "[P1] 행사", 상태: "지켜보는 중", 까닭: rule(m, "계산서").why });
    expect(r).toHaveLength(m.judged!.filter((x) => (x.state === "지켜보는 중" || x.state === "판단 못 함") && x.rule !== "held").length);
    expect(renderOwn(m, { added: new Set() }, "check")).toContain(WATCHING);
  });
  it("먼저 볼 것부터: 판단 못 함이 앞이고, 잔액이 기준 위인 달은 맨 뒤다", () => {
    const r = rows(model(said("more"))), last = r.findIndex((x) => x.분야 === "4주 뒤 잔액");
    expect(last).toBeGreaterThan(0); expect(r.slice(last).every((x) => x.분야 === "4주 뒤 잔액")).toBe(true);
  });
  it("자료 때문에 보류한 것은 줄로 늘어놓지 않고 건수만, 지난 보고에는 없다", () => {
    const m = buildOwn(data(), "20261220", { minCash: null, fixes: emptyFixes() })!.model, held = m.judged!.filter((x) => x.rule === "held").length;
    expect(held).toBeGreaterThan(0); expect(rows(m).some((r) => r.까닭 === rule(m, "계산서").why)).toBe(false);
    expect(m.checks.find((c) => c.title === WATCHING)!.detail).toContain(`판단을 보류한 ${held}건`);
    expect(rows(build(data(), emptyFixes(), { until: "20261125" }).model)).toEqual([]);
  });
});

describe("지급요청일이 없는 오래된 요청", () => {
  const T = "지급 요청 · 날짜 확인 필요";
  const pay = { 번호: "1", 파트너: "Z", 금액: "110", 지급요청일: "", 등록일: "2026-10-05 10:00:00", 행사명: "[P1] 행사", pro_num: "77", quo_num: "1", 사장님승인: "미승인" };
  const of = (m: ReturnType<typeof model>) => m.judged!.find((x) => x.topic === "지급 요청")!;
  it("날짜 넣기와 확인함이 있는 줄로 묻고, 날짜를 넣거나 확인하면 빠진다", () => {
    const m = model(undefined, data({ pays: [pay] })), r = m.checks.find((c) => c.title === T)!.rows![0]!;
    expect(of(m)).toMatchObject({ rule: "no-date-old", state: "물어볼 것" });
    expect(r).toMatchObject({ _fix: "payDates|q1", _seen: "nodate:pay:q1", _sig: "110" });
    const seen = model({ ...emptyFixes(), seen: { "nodate:pay:q1": { at: "x", sig: "110" } } }, data({ pays: [pay] }));
    expect(of(seen).state).toBe("끝남"); expect(seen.checks.find((c) => c.title === T)?.rows ?? []).toEqual([]);
    const dated = model({ ...emptyFixes(), payDates: { q1: { date: "20261230", at: "x" } } }, data({ pays: [pay] }));
    expect(of(dated).rule).toBe("later"); expect(dated.checks.find((c) => c.title === T)?.rows ?? []).toEqual([]);
  });
  it("금액까지 못 읽어도 묻고 확인함으로 내린다. 금액이 생기면 다시 묻고, 지난 보고에서는 묻지 않는다", () => {
    const c = (금액: string) => data({ pays: [{ ...pay, 금액 }] }), T1 = (m: ReturnType<typeof model>) => m.checks.find((x) => x.title === T)?.rows ?? [];
    const f = { ...emptyFixes(), seen: { "nodate:pay:q1": { at: "x" } } };
    expect(T1(model(undefined, c("협의")))[0]).toMatchObject({ _seen: "nodate:pay:q1", _sig: "" });
    expect(of(model(f, c("협의"))).state).toBe("끝남"); expect(T1(model(f, c("협의")))).toEqual([]);
    expect(of(model(f, c("110"))).state).toBe("물어볼 것");
    expect(T1(build(c("110"), emptyFixes(), { until: "20261125" }).model)).toEqual([]);
  });
  it("지켜보는 요청은 번호로 구별한다", () => {
    const m = model(undefined, data({ pays: [{ ...pay, 지급요청일: "2026-12-30" }] }));
    expect(m.checks.find((c) => c.title === WATCHING)!.rows).toContainEqual(expect.objectContaining({ 분야: "지급 요청", 대상: "Z · 요청 1번" }));
  });
});

describe("결산 연말 예상도 첫 화면의 계산서 답을 읽는다(사용자 카드 2026-12-28)", () => {
  const open = () => data();   // 팀장 승인 전. 승인이면 답이 없어도 빠진다
  const closing = (f: CheckFixes, c = open()) => buildClosing(c, {}, "20261201", { fixes: f })!;
  it("첫 화면이 준 답 단추의 금액 그대로 저장하면 결산·올해 전망에서 함께 빠진다", () => {
    const due = model(undefined, open()).monthSales.invoicesDue.find((x) => x.code === "P1")!;
    const before = closing(emptyFixes()), after = closing(said("done", due.sig));
    expect(before.remain.revenue).toBe(6 * M);
    expect(after.remain.revenue).toBe(0);
    expect(before.outlook.end.revenue - after.outlook.end.revenue).toBe(6 * M);
    expect(closing(said("more", due.sig)).remain.revenue).toBe(6 * M);
  });
  it("인트라넷 팀장 칸이 승인완료면 답이 없어도 빠진다", () => {
    const m = closing(emptyFixes(), data({ proj: { 팀장: "승인완료" } }));
    expect(m.remain.revenue).toBe(0);
    expect(m.remain.settled).toEqual([expect.objectContaining({ code: "P1", amount: 6 * M, why: "팀장 승인" })]);
  });
  it("기준일 뒤 날짜로 미리 넣은 매출이 있어도 두 화면의 답 금액이 같다", () => {
    const c = open();
    c.wehago_journal!.parts.a!.rows.push(j("20261215", "9", "1", "10800", "외상매출금", M, 0, "1", "A", "[W1][P1] 행사") as never, j("20261215", "9", "2", "40100", "용역매출", 0, M, "1", "A", "[W1][P1] 행사") as never);
    const due = model(undefined, c).monthSales.invoicesDue.find((x) => x.code === "P1")!;
    expect(closing(emptyFixes(), c).remain.revenue).toBe(5 * M);
    expect(closing(said("done", due.sig), c).remain.revenue).toBe(0);
  });
  it("해를 넘긴 1월에도: 작년 매출과 견줘 묻고, 그 답과 팀장 승인이 새해 결산에서 함께 빠진다", () => {
    // 작년(2026) 11월에 400만 원 매출, 새해 장부는 1월 비용 한 건뿐. 행사일부터 30일이 지났고 180일은 안 됐다.
    const jan = (lead: string) => {
      const c = data({ proj: { 팀장: lead, 행사일: "2026-11-20" } }), at = "2027-01-15T00:00:00Z", old = c.wehago_journal!.parts.a!;
      c.wehago_journal_prev = { label: "작년 분개장", parts: { "2026": { ...old, at } } };
      c.wehago_journal = { label: "분개장", parts: { a: { at, rows: [j("20270105", "1", "1", "83100", "지급수수료", 1, 0), j("20270105", "1", "2", "10300", "보통예금", 0, 1)] as never } } };
      return c;
    };
    const today = "20270115", own = (f: CheckFixes) => buildOwn(jan("미승인"), today, { minCash: null, fixes: f })!.model.monthSales.invoicesDue.find((x) => x.code === "P1");
    const jc = (f: CheckFixes, lead = "미승인") => buildClosing(jan(lead), { closingYear: 2027 }, today, { fixes: f })!;   // 1월에 고르지 않으면 작년 결산이 보인다(january.test)
    const due = own(emptyFixes())!, yes = said("done", due.sig, "2027-01-15T01:00:00Z");
    expect(due.sig).toBe(`${10 * M}|${4 * M}`);
    expect(jc(emptyFixes()).st.year).toBe(2027);
    expect(jc(emptyFixes()).remain.revenue).toBe(6 * M);
    expect(own(yes)).toBeUndefined();
    expect(jc(yes).remain.revenue).toBe(0);
    expect(jc(yes).remain.settled).toEqual([expect.objectContaining({ code: "P1", amount: 6 * M, why: "답" })]);
    expect(jc(emptyFixes(), "승인완료").remain.revenue).toBe(0);
  });
});

// 판단 규칙 전부의 맞음·틀림 표(판단 구조 5단계, 2026-12-25). 규칙마다 그 결론이 나와야 하는 사실(hit)과, 사실 하나만 달라 그 결론이 나오면 안 되는 경우(miss)를 둔다.
// 새 규칙을 만들고 여기 적지 않으면 아래 「빠진 규칙 없음」이 실패한다. 규칙의 자세한 경계는 주제마다의 시험에 있다.
import { describe, expect, it } from "vitest";
import { judgeBook, type AdviceInput } from "./calc/advice";
import { duplicateVouchers, dupKey, dupSig } from "./calc/dupvouchers";
import type { Hold } from "./calc/freshness";
import type { JournalLine, RawRow } from "./calc/journal";
import { heldVerdict, REOPENED, type JudgeState, type Verdict } from "./calc/judge";
import { minusBalances } from "./calc/minusbalance";
import { oldAccruals } from "./calc/oldaccrual";
import { judgePrepaid, prepaidAsks, type Prepaid } from "./calc/prepaid";
import { gapSig, judgeGaps, type GapFacts, type GapInvoices, type GapRecords } from "./calc/profitgap";
import type { CardUse } from "./calc/recurring";
import { judgeRequest, type RequestFacts } from "./calc/requestjudge";
import { line } from "./calc/testdata";
import { invoiceSig, judgeInvoice, type InvoiceFacts } from "./calc/unbilled";
import { payablesNotInPlan } from "./calc/unplannedpay";
import { judgeHome, type HomeIn } from "./homeJudge";
import { buildOwn } from "./report/fromCalc";
import { caps } from "./report/judge.test.data";
import type { ReportModel } from "./report/model";

const book: Hold = { id: "book", name: "분개장", state: "오래됨", why: "분개장이 오래됐습니다." };
type V = Pick<Verdict, "rule" | "state">;

// ── 주제마다 사실 한 벌에서 하나씩만 바꾼다 ──
const inv = (o: Partial<InvoiceFacts> = {}) => judgeInvoice({ known: true, closed: false, eventDate: "20261001", asOf: "20261201", quote: 1_000_000, revenue: 0, rest: 1_000_000, ...o });
const said = (answer: "more" | "done", at: string, revenue = 0) => ({ answer: { answer, at, sig: invoiceSig({ quote: 1_000_000, revenue }) } });
const req = (o: Partial<RequestFacts> = {}) => judgeRequest({ approval: "before", booked: false, stale: false, amount: 100, plan: "none", due: "20261203", reg: "20261120", asOf: "20261201", payDate: "20261204", ...o });
const pay = (balance: number, o: { code?: string; plan?: number; monthly?: boolean } = {}) => payablesNotInPlan([{ tradeCode: o.code ?? "1", tradeName: "가", balance }],
  [{ id: "p", date: "20261204", direction: "out", amount: o.plan ?? 0, tradeCode: "1" }] as never, [], new Set(o.monthly ? ["1"] : [])).judged[0]!.v;

const bookOne = (topic: string, o: Partial<AdviceInput>): V => judgeBook({ minCash: 100, ...o }).find((j) => j.topic === topic) ?? { rule: "(대상 아님)", state: "끝남" };
const ar = (...ages: (number | null)[]) => bookOne("미수", { receivables: [{ tradeCode: "1", tradeName: "가", open: ages.map((ageDays) => ({ date: null, amount: 1, ageDays })) }] });
const arPlan = (ageDays: number, plan: string | null) => bookOne("미수", { receivables: [{ tradeCode: "1", tradeName: "가", open: [{ date: null, amount: 1, ageDays, plan }] }] });
const low = (balance: number | null, o: Partial<AdviceInput> = {}) => bookOne("4주 잔액", { weeks: { lowest: balance === null ? null : { date: "20261210", balance } }, ...o });
const later = (end: number | null, o: Partial<AdviceInput> = {}) => bookOne("4주 뒤 잔액", { later: [{ month: "2027-02", end, complete: true }], ...o });
const sus = (suspense: number | null, balance: number | null, minCash: number | null = 100) => bookOne("가수금", { suspense, minCash, months: { lowest: balance === null ? null : { date: "20270101", balance } } });
type Chk = NonNullable<AdviceInput["checks"]>[number];
const chk = (o: Partial<Chk>, wide: Chk["status"] = "ok", holds: Hold[] = []) => bookOne("점검", { holds, checks: [{ title: "갑", status: "fail", detail: "", ...o }, { title: "넓은", status: wide, detail: "" }] });

const card = (no: string, date = "20261105") => [{ ...line(date, no, "83100", 100, 0), tradeCode: "0007", tradeName: "가게" }, { ...line(date, no, "26200", 0, 100), tradeCode: "900", tradeName: "카드" }];
const use: CardUse = { date: "20261105", card: "900", shop: "7", shopName: "가게", acct: "83100", acctName: "", state: "4", amount: 100, cost: false };
const dupG = { date: "20261105", vouchers: ["1", "2"], amount: 100 };
const dup = (n: number, sig?: string, ...more: CardUse[]) => duplicateVouchers([...card("1"), ...card("2")], "20260101", "20261130", sig ? { [dupKey(dupG)]: { at: "x", sig } } : {}, [...Array.from({ length: n }, () => use), ...more]).all[0]!.v;

const minus = (amount: number, o: { since?: string; code?: string; opening?: number } = {}) => { const t = o.code ?? "7";
  const l: JournalLine = { ...line(o.since ?? "20261001", "1", "25300", amount, 0), tradeCode: t, tradeName: "가" }, op: RawRow = { cd_acctit: "25300", nm_acctit: "", mn_amt: o.opening ?? 0, cd_trade: "", nm_trade: "" };
  return minusBalances({ lines: [l], prevLines: null, openingRows: [op], asOf: "20261201", seen: {} }).find((x) => x.amount === amount)!.v; };
const pre = (o: Partial<Parameters<typeof judgePrepaid>[0]> = {}) => judgePrepaid({ days: 61, code: "P1", end: "20261001", asOf: "20261201", ...o });
const preAll = (over: number, opening: number): V[] => prepaidAsks({ open: [], over: over ? [{ tradeCode: "1", tradeName: "가", amount: over }] : [] } as Pick<Prepaid, "open" | "over">, "20261201", () => null, {},
  { openingRows: opening ? [{ cd_acctit: "13100", nm_acctit: "", mn_amt: opening, cd_trade: "", nm_trade: "" }] : [], prevLines: null }).map((x) => x.v);
const oldOf = (open: number, o: { asOf?: string; answer?: "pay" | "not"; sig?: string } = {}) => oldAccruals({ lines: [], prevLines: null, openingRows: [{ cd_acctit: "26200", nm_acctit: "", mn_amt: open, cd_trade: "7", nm_trade: "가" }], asOf: o.asOf ?? "20261201",
  answers: o.answer ? { 7: { answer: o.answer, sig: o.sig ?? String(open), at: "" } } : {} }).get("7")!.v;
const NONE: V = { rule: "(대상 아님)", state: "끝남" };

const row = { code: "a", name: "a", diff: 5, quote: 100, budget: 40, revenue: 100, cost: 35, parts: [{ key: "cost_less", amount: 5 }] }, sig = gapSig(row);
const gapOf = (o: { row?: object | null; out?: boolean; skip?: string; end?: string | null; facts?: Partial<GapFacts>; seen?: string; closed?: string; inv?: string } = {}) => {
  const r = o.row === null ? [] : [{ ...row, ...o.row }], key = "gap:a";
  const records: GapRecords = { seen: o.seen ? { [key]: { sig: o.seen } } : {}, closed: o.closed ? { [key]: { sig: o.closed } } : {} };
  const invoices: GapInvoices | undefined = o.inv ? { asOf: "20261201", of: new Map([["a", { rule: o.inv, state: "끝남", why: "까닭" }]]) } : undefined;
  return judgeGaps([{ code: "a", name: "a" }], { uncompared: o.skip ? [{ code: "a", name: "a", reason: o.skip, end: o.end === undefined ? "20261031" : o.end, quote: 100 }] : [] } as never,
    { kept: o.out ? [] : r, excluded: o.out ? r : [] } as never, { facts: new Map([["a", { approved: true, clue: false, unread: false, ...o.facts }]]), ...records }, invoices)[0]!.v; };
const noRev = { parts: [{ key: "revenue_not_yet", amount: -5 }] }, NV = "장부에 전표 없음";

const base = buildOwn(caps(), "20261201", { minCash: 100_000 })!.model;
const home = (topic: string, model: object | null, o: Partial<HomeIn> = {}): V => judgeHome({ today: "2026-12-01", model: model && ({ ...base, holds: [], advice: [], checks: [], loans: [], ...model } as unknown as ReportModel), targets: {}, madeTransfer: () => false, transferLeft: () => 0,
  closing: { lawNeeds: 0, planConfirmed: true, planYear: 2027 }, taxes: [], todos: [], lateNexts: [], ...o }).judged.find((j) => j.topic === topic) ?? NONE;
const file = (checked: boolean, o: Partial<HomeIn> = {}) => home("대량이체", { payouts: [{ id: "a", client: "A", amount: 1, checked }], fourWeeks: { ...base.fourWeeks, payDate: "2026-12-04" } }, o);
const loan = (o: object, holds: Hold[] = []) => home("차입금 만기", { holds, loans: [{ key: "7", name: "은행", balance: 100, due: "2026-11-30", dueFrom: "차입금현황", ...o }] });
const mine = (o: object) => loan({ dueFrom: "입력", ...o });
const goal = (teams: object[], targets = {}) => home("팀 목표", { teams }, { targets });
const cl = (lawNeeds: number, planConfirmed: boolean) => ({ closing: { lawNeeds, planConfirmed, planYear: 2027 } });
const rowOf = (r: object, c: object = {}, holds: Hold[] = []) => home("점검 줄", { holds, checks: [{ status: "fail", title: "갑", detail: "", rows: [{ 값: 1, ...r }], ...c }] });
const todo = { id: "t", title: "정리", createdAt: "", updatedAt: "" }, next = { entryId: "e", idx: 1, title: "일지", what: "회신", due: "2026-11-01" };

/** 「파일:규칙」 → [상태, 그 결론이 나와야 하는 경우(여럿이면 배열), 나오면 안 되는 경우들] */
const CASES: Record<string, [JudgeState, (() => V) | (() => V)[], ...(() => V)[]]> = {
  "judge:held": ["판단 못 함", () => heldVerdict("dup", [book])!, () => heldVerdict("dup", []) ?? NONE, () => heldVerdict("dup", [{ ...book, id: "plan" }]) ?? NONE],
  // 계산서
  "unbilled:closed": ["끝남", () => inv({ closed: true }), () => inv()],
  "unbilled:not-listed": ["판단 못 함", () => inv({ known: false }), () => inv()],
  "unbilled:no-quote": ["판단 못 함", () => inv({ quote: null, revenue: 5, rest: null }), () => inv({ quote: null, revenue: 0, rest: null }), () => inv({ revenue: 5 })],
  "unbilled:enough": ["끝남", () => inv({ rest: 100_000 }), () => inv({ rest: 100_001 }), () => inv({ rest: null })],
  "unbilled:inv-done": ["끝남", () => inv(said("done", "2026-11-20T03:00:00Z")), () => inv(said("more", "2026-11-20T03:00:00Z")), () => inv(said("done", "2026-11-20T03:00:00Z", 1))],
  "unbilled:lead": ["끝남", [() => inv({ leadDone: true }), () => inv({ leadDone: true, billed: { all: false, text: "x" } as never })], () => inv(), () => inv({ leadDone: true, billed: { all: true, text: "x" } as never }), () => inv({ leadDone: true, eventDate: "20261201" })],
  "unbilled:no-event": ["판단 못 함", () => inv({ eventDate: null }), () => inv()],
  "unbilled:before": ["지켜보는 중", () => inv({ eventDate: "20261201" }), () => inv({ eventDate: "20261130" })],
  "unbilled:wait": ["지켜보는 중", () => inv({ eventDate: "20261101" }), () => inv({ eventDate: "20261031" }), () => inv({ eventDate: "20261201" })],
  "unbilled:billed": ["물어볼 것", () => inv({ billed: { all: true, text: "x" } as never }), () => inv({ billed: { all: false, text: "x" } as never })],
  "unbilled:more": ["지켜보는 중", () => inv(said("more", "2026-11-01T03:00:00Z")), () => inv(said("more", "2026-10-31T03:00:00Z")), () => inv(said("more", "2026-11-01T03:00:00Z", 1))],
  "unbilled:again": ["물어볼 것", () => inv(said("more", "2026-10-31T03:00:00Z")), () => inv(said("more", "2026-11-01T03:00:00Z")), () => inv()],
  "unbilled:unbilled": ["물어볼 것", () => inv(), () => inv({ eventDate: "20261101" }), () => inv({ rest: 0 })],
  // 지급 요청
  "requestjudge:rejected": ["끝남", () => req({ approval: "rejected" }), () => req()],
  "requestjudge:booked": ["끝남", () => req({ booked: true }), () => req(), () => req({ booked: true, approval: "rejected" })],
  "requestjudge:paid-unbooked": ["물어볼 것", () => req({ approval: "paid", stale: true }), () => req({ approval: "paid" }), () => req({ approval: "paid", stale: true, booked: true }), () => req({ stale: true })],
  "requestjudge:paid-unclear": ["판단 못 함", () => req({ approval: "paid" }), () => req({ approval: "paid", stale: true }), () => req()],
  "requestjudge:planned": ["지켜보는 중", () => req({ plan: "in" }), () => req()],
  "requestjudge:plan-many": ["물어볼 것", () => req({ plan: "many" }), () => req({ plan: "in" })],
  "requestjudge:no-date-old": ["물어볼 것", () => req({ due: null, reg: "20261116" }), () => req({ due: null, reg: "20261117" }), () => req({ reg: "20261116" })],
  "requestjudge:unread-now": ["판단 못 함", () => req({ amount: null }), () => req({ amount: null, due: "20261205" }), () => req()],
  "requestjudge:unread": ["판단 못 함", () => req({ amount: null, due: "20261205" }), () => req({ amount: null }), () => req({ due: "20261205" })],
  "requestjudge:unplanned": ["물어볼 것", [() => req({ due: "20261204" }), () => req({ due: null, reg: "20261204" })], () => req({ due: null, reg: "20261205" }), () => req({ due: "20261205" }), () => req({ due: "20261130" })],
  "requestjudge:past": ["물어볼 것", () => req({ due: "20261130" }), () => req({ due: "20261201" })],
  "requestjudge:later": ["지켜보는 중", () => req({ due: "20261205" }), () => req({ due: "20261204" })],
  // 미지급
  "unplannedpay:none": ["끝남", () => pay(0), () => pay(1)],
  "unplannedpay:minus": ["끝남", () => pay(-1), () => pay(0)],
  "unplannedpay:no-code": ["판단 못 함", () => pay(5, { code: "가나" }), () => pay(5)],
  "unplannedpay:monthly": ["지켜보는 중", () => pay(5, { monthly: true }), () => pay(5)],
  "unplannedpay:short": ["물어볼 것", () => pay(5, { plan: 4 }), () => pay(5, { plan: 5 }), () => pay(5, { plan: 4, monthly: true })],
  "unplannedpay:planned": ["지켜보는 중", () => pay(5, { plan: 5 }), () => pay(5, { plan: 4 })],
  // 자금·미수·점검
  "advice:ar-none": ["끝남", () => ar(), () => ar(1)],
  "advice:ar-late": ["물어볼 것", () => ar(61), () => ar(60), () => ar(null)],
  "advice:ar-planned": ["지켜보는 중", () => arPlan(61, "20261231"), () => arPlan(61, null), () => bookOne("미수", { receivables: [{ tradeCode: "1", tradeName: "가", open: [{ date: null, amount: 1, ageDays: 61, plan: "20261231" }, { date: null, amount: 1, ageDays: 61 }] }] })],
  "advice:ar-no-date": ["판단 못 함", () => ar(1, null), () => ar(1), () => ar(61, null)],
  "advice:ar-young": ["지켜보는 중", () => ar(60), () => ar(61), () => ar(60, null)],
  "advice:min-unset": ["물어볼 것", () => bookOne("최소 보유현금", { minCash: null }), () => bookOne("최소 보유현금", { minCash: 0 })],
  "advice:min-set": ["끝남", () => bookOne("최소 보유현금", { minCash: 0 }), () => bookOne("최소 보유현금", { minCash: null })],
  "advice:no-balance": ["판단 못 함", [() => low(null), () => later(null)], () => low(0), () => later(0)],
  "advice:cash-ok": ["지켜보는 중", () => low(100), () => low(99), () => low(-1, { minCash: null }), () => low(100, { holds: [book] })],
  "advice:cash-low": ["물어볼 것", () => low(99), () => low(100), () => low(0, { minCash: null }), () => low(99, { holds: [book] })],
  "advice:later-ok": ["지켜보는 중", () => later(100), () => later(99), () => later(null)],
  "advice:later-low": ["물어볼 것", () => later(99), () => later(100), () => later(0, { minCash: null }), () => later(99, { holds: [book] })],
  "advice:suspense-unknown": ["판단 못 함", () => sus(5, null), () => sus(5, 105), () => sus(null, null), () => sus(0, null), () => sus(-5, null)],
  "advice:suspense-ok": ["물어볼 것", () => sus(5, 105), () => sus(5, 104), () => sus(5, 105, null)],
  "advice:suspense-wait": ["지켜보는 중", () => sus(5, 104), () => sus(5, 105)],
  "advice:check-ok": ["끝남", () => chk({ status: "ok" }), () => chk({ status: "unknown" })],
  "advice:held": ["판단 못 함", [() => chk({ held: "오래됨" }), () => chk({ holdOf: { id: "book", state: "오래됨" } } as Partial<Chk>, "ok", [book])], () => chk({ holdOf: { id: "book", state: "없음" } } as Partial<Chk>, "ok", [book]), () => chk({}), () => chk({ status: "ok", held: "오래됨" })],
  "advice:check-part": ["끝남", () => chk({ partOf: "넓은" }, "fail"), () => chk({ partOf: "넓은" }), () => chk({ partOf: "넓은" }, "unknown"), () => chk({}, "fail")],
  "advice:check-fail": ["물어볼 것", () => chk({}), () => chk({ status: "unknown" }), () => chk({ holdOf: book }, "ok", [book])],
  "advice:check-rows": ["물어볼 것", ["_fix", "_seen", "_collect", "_upload"].map((k) => () => chk({ status: "unknown", rows: [{ 값: 1 }, { [k]: "k" }] })), () => chk({ status: "unknown", rows: [{ 값: 1 }] })],
  "advice:check-unknown": ["판단 못 함", () => chk({ status: "unknown" }), () => chk({ status: "unknown", rows: [{ _fix: "k" }] })],
  // 중복 전표
  "dupvouchers:dup": ["물어볼 것", [() => dup(1), () => dup(2, undefined, { ...use, amount: -100 })], () => dup(2), () => dup(1, dupSig(dupG))],
  "dupvouchers:dup-card": ["끝남", () => dup(2), () => dup(1), () => dup(2, REOPENED)],
  "dupvouchers:dup-seen": ["끝남", () => dup(0, dupSig(dupG)), () => dup(0, "99")],
  "dupvouchers:dup-reopened": ["물어볼 것", () => dup(2, REOPENED), () => dup(2)],
  // 마이너스 잔액·선급금
  "minusbalance:minus-opening": ["판단 못 함", () => minus(5_000, { opening: 9_000 }), () => minus(5_000)],
  "minusbalance:minus-small": ["끝남", () => minus(999), () => minus(1_000)],
  "minusbalance:minus-no-code": ["판단 못 함", () => minus(5_000, { code: "" }), () => minus(5_000)],
  "minusbalance:minus-young": ["지켜보는 중", () => minus(5_000, { since: "20261101" }), () => minus(5_000, { since: "20261031" })],
  "minusbalance:minus-old": ["물어볼 것", () => minus(5_000, { since: "20261031" }), () => minus(5_000, { since: "20261101" }), () => minus(999)],
  // 작년부터 그대로인 미지급비용
  "oldaccrual:old-unknown": ["판단 못 함", () => oldOf(50_000, { asOf: "20260201" }), () => oldOf(50_000, { asOf: "20260401" })],
  "oldaccrual:old-none": ["끝남", () => oldOf(9_999), () => oldOf(10_000)],
  "oldaccrual:old-pay": ["끝남", () => oldOf(50_000, { answer: "pay" }), () => oldOf(50_000, { answer: "not" }), () => oldOf(50_000, { answer: "pay", sig: "1" })],
  "oldaccrual:old-not": ["끝남", () => oldOf(50_000, { answer: "not" }), () => oldOf(50_000), () => oldOf(50_000, { answer: "not", sig: "1" })],
  "oldaccrual:old-ask": ["물어볼 것", [() => oldOf(50_000), () => oldOf(50_000, { answer: "pay", sig: "1" })], () => oldOf(50_000, { answer: "pay" }), () => oldOf(9_999)],
  "prepaid:prepaid-young": ["지켜보는 중", () => pre({ days: 60 }), () => pre()],
  "prepaid:prepaid-event": ["지켜보는 중", () => pre({ end: "20261201" }), () => pre({ end: "20261130" }), () => pre({ end: null })],
  "prepaid:prepaid-old": ["물어볼 것", () => pre(), () => pre({ days: 60 }), () => pre({ end: "20261201" })],
  "prepaid:prepaid-over": ["판단 못 함", () => preAll(5, 5)[0]!, () => preAll(0, 5)[0]!],
  "prepaid:prepaid-carried": ["판단 못 함", () => preAll(0, 5)[0]!, () => preAll(0, 0)[0] ?? NONE, () => preAll(5, 5)[1] ?? NONE],
  // 프로젝트 차이
  "profitgap:invoice-done": ["끝남", () => gapOf({ row: noRev, inv: "inv-done" }), () => gapOf({ inv: "inv-done", facts: { clue: true } }), () => gapOf({ row: noRev, inv: "unbilled" })],
  "profitgap:invoice-lead": ["끝남", () => gapOf({ row: noRev, inv: "lead" }), () => gapOf({ row: noRev, inv: "lead", facts: { clue: true } }), () => gapOf({ row: noRev, inv: "lead", facts: { unread: true } }), () => gapOf({ inv: "lead" })],
  "profitgap:invoice-wait": ["지켜보는 중", [() => gapOf({ row: noRev, inv: "wait" }), () => gapOf({ row: { parts: [{ key: "revenue_diff", amount: -5 }] }, inv: "wait" })], () => gapOf({ inv: "wait" }), () => gapOf({ row: { parts: [{ key: "cost_more", amount: -5 }] }, inv: "wait" }), () => gapOf({ row: noRev, inv: "unbilled" })],
  "profitgap:not-started": ["지켜보는 중", [() => gapOf({ skip: "행사 시작 전" }), () => gapOf({ skip: NV })], () => gapOf({ skip: NV, inv: "closed" })],
  "profitgap:no-vouchers-invoice": ["지켜보는 중", () => gapOf({ skip: NV, inv: "unbilled" }), () => gapOf({ skip: NV, inv: "enough" })],
  "profitgap:no-event": ["판단 못 함", () => gapOf({ skip: NV, inv: "closed", end: null }), () => gapOf({ skip: NV, inv: "closed" })],
  "profitgap:no-vouchers-wait": ["지켜보는 중", () => gapOf({ skip: NV, inv: "closed", end: "20261101" }), () => gapOf({ skip: NV, inv: "closed" })],
  "profitgap:no-vouchers": ["물어볼 것", () => gapOf({ skip: NV, inv: "closed" }), () => gapOf({ skip: NV, inv: "closed", end: "20261101" }), () => gapOf({ skip: NV })],
  "profitgap:no-base": ["판단 못 함", () => gapOf({ skip: "인트라넷 목록에 없음" }), () => gapOf({ skip: "행사 시작 전" })],
  "profitgap:mgmt-done": ["끝남", () => gapOf({ out: true }), () => gapOf()],
  "profitgap:no-lines": ["끝남", () => gapOf({ row: null }), () => gapOf()],
  "profitgap:same": ["끝남", () => gapOf({ row: { diff: 0 } }), () => gapOf()],
  "profitgap:gap-seen": ["끝남", () => gapOf({ seen: sig }), () => gapOf({ seen: sig, row: { cost: 36 } }), () => gapOf()],
  "profitgap:reopened": ["물어볼 것", () => gapOf({ seen: REOPENED }), () => gapOf()],
  "profitgap:lead-wait": ["지켜보는 중", [() => gapOf({ row: { parts: [{ key: "out_lead", amount: -3 }] } }), () => gapOf({ row: { parts: [{ key: "out_lead", amount: -3 }, { key: "cost_less", amount: 0 }] } })], () => gapOf({ row: { parts: [{ key: "out_lead", amount: -3 }, { key: "cost_less", amount: 8 }] } }), () => gapOf({ row: { parts: [{ key: "out_mgmt", amount: -3 }] } })],
  "profitgap:differs": ["물어볼 것", [() => gapOf({ facts: { clue: true } }), () => gapOf({ row: { parts: [{ key: "cost_less", amount: 3 }, { key: "unknown", amount: 2 }] } })], () => gapOf()],
  "profitgap:changed": ["물어볼 것", () => gapOf({ closed: "1|1|1|1" }), () => gapOf({ closed: sig }), () => gapOf()],
  "profitgap:settled": ["끝남", () => gapOf(), () => gapOf({ facts: { approved: false } }), () => gapOf({ facts: { clue: true } }), () => gapOf({ facts: { unread: true } }), () => gapOf({ row: { parts: [{ key: "unknown", amount: 5 }] } })],
  // 입력 대기·업무일지(첫 화면)
  "homeJudge:no-data": ["판단 못 함", [() => home("팀 목표", null), () => home("대량이체", null), ...["세법 기준", "세금 납부", "내년 예산"].map((t) => () => home(t, {}, { closing: null, taxes: null }))], () => goal([]), () => home("세금 납부", {})],
  "homeJudge:held": ["판단 못 함", [() => loan({}, [book]), () => rowOf({ _seen: "k:1" }, { held: "오래됨" }), () => rowOf({ _seen: "k:1" }, { holdOf: { id: "book", state: "오래됨" } }, [book])], () => rowOf({ _seen: "k:1" }, { holdOf: { id: "book", state: "없음" } }, [book]), () => loan({}), () => loan({ due: null }, [book])],
  "homeJudge:info": ["끝남", () => rowOf({ _info: 1 }), () => rowOf({}), () => rowOf({ _info: 1, _seen: "k:1" })],
  "homeJudge:no-act": ["판단 못 함", () => rowOf({}), () => rowOf({ _info: 1 }), () => rowOf({ _collect: 1 })],
  "homeJudge:row-*": ["물어볼 것", () => rowOf({ _seen: "k:1" }), () => rowOf({}), () => rowOf({ _seen: "k:1" }, { held: "오래됨" }), () => rowOf({ _seen: "k:1" }, { status: "ok" })],
  "homeJudge:no-payout": ["끝남", () => file(false), () => file(true)],
  "homeJudge:pay-past": ["끝남", () => file(true, { today: "2026-12-05" }), () => file(true, { today: "2026-12-04" })],
  "homeJudge:pay-made": ["끝남", () => file(true, { madeTransfer: (d) => d === "2026-12-04" }), () => file(true, { madeTransfer: (d) => d === "2026-11-27" })],
  "homeJudge:pay-left": ["물어볼 것", () => file(true, { madeTransfer: () => true, transferLeft: () => 2 }), () => file(true, { madeTransfer: () => true, transferLeft: () => 0 }), () => file(true, { madeTransfer: () => true, transferLeft: () => null }), () => file(true, { transferLeft: () => 2 })],
  "homeJudge:pay-unread": ["판단 못 함", () => file(true, { madeTransfer: () => true, transferLeft: () => null }), () => file(true, { madeTransfer: () => true, transferLeft: () => 0 }), () => file(true, { transferLeft: () => null })],
  "homeJudge:pay-file": ["물어볼 것", () => file(true), () => file(true, { madeTransfer: () => true }), () => file(false)],
  "homeJudge:law-needs": ["물어볼 것", () => home("세법 기준", {}, cl(1, true)), () => home("세법 기준", {}, cl(0, true))],
  "homeJudge:law-ok": ["끝남", () => home("세법 기준", {}, cl(0, true)), () => home("세법 기준", {}, cl(1, true)), () => home("세법 기준", {}, { closing: null })],
  "homeJudge:tax-soon": ["물어볼 것", () => home("세금 납부", {}, { taxes: [{ id: "x", date: "20261210", label: "원천세", amount: 1, state: "예정" }] }), () => home("세금 납부", {}), () => home("세금 납부", {}, { taxes: null })],
  "homeJudge:no-team": ["끝남", () => goal([]), () => goal([{ id: "1" }])],
  "homeJudge:goal-set": ["끝남", () => goal([{ id: "1" }], { 1: 5 }), () => goal([{ id: "1" }], { 1: 0 })],
  "homeJudge:goal-missing": ["물어볼 것", () => goal([{ id: "1" }]), () => goal([{ id: "1" }], { 1: 5 }), () => goal([])],
  "homeJudge:manual-past": ["물어볼 것", () => home("직접 입력 출금", { manualPast: [{ id: "a", date: "20261120", label: "계약금", amount: 1 }] }), () => home("직접 입력 출금", { manualPast: [] })],
  "homeJudge:loan-paid": ["끝남", () => loan({ balance: 0 }), () => loan({ balance: 1 })],
  "homeJudge:loan-no-due": ["물어볼 것", () => loan({ due: null }), () => loan({}), () => loan({ due: null, balance: 0 })],
  "homeJudge:loan-before-due": ["지켜보는 중", () => loan({ due: "2026-12-01" }), () => loan({ due: "2026-11-30" })],
  "homeJudge:loan-payoff": ["지켜보는 중", () => loan({ payoff: "2026-12-15" }), () => loan({ payoff: "2026-11-30" })],
  "homeJudge:loan-overdue": ["물어볼 것", () => loan({}), () => loan({ due: "2026-12-01" }), () => mine({}), () => loan({}, [book])],
  "homeJudge:loan-extend": ["물어볼 것", () => mine({ dueState: "예정" }), () => mine({ dueState: "완료" }), () => loan({ dueState: "예정" })],
  "homeJudge:loan-repay": ["물어볼 것", () => mine({ dueState: "상환" }), () => mine({ dueState: "완료" }), () => loan({ dueState: "상환" })],
  "homeJudge:loan-answered": ["끝남", () => mine({ dueState: "완료" }), () => mine({ dueState: "예정" }), () => loan({ dueState: "완료" })],
  "homeJudge:budget-open": ["물어볼 것", () => home("내년 예산", {}, cl(0, false)), () => home("내년 예산", {}, cl(0, true)), () => home("내년 예산", {}, { closing: null })],
  "homeJudge:budget-set": ["끝남", () => home("내년 예산", {}, cl(0, true)), () => home("내년 예산", {}, cl(0, false))],
  "homeJudge:todo-open": ["물어볼 것", () => home("업무일지", {}, { todos: [todo] }), () => home("업무일지", {})],   // 조건 없이 묻는 규칙이라, 안 나오는 경우는 대상이 없을 때뿐
  "homeJudge:next-late": ["물어볼 것", () => home("업무일지", {}, { lateNexts: [next] }), () => home("업무일지", {})],   // 위와 같음
};

const CALL = /(?<![.\w])(done|watch|ask|unsure)\(\s*(?:(["'])([^"']*)\2(?=\s*[,)])|(`row-\$\{kind\}`)|([^)\s][^,]*))/g;
const WORDS = "끝남|지켜보는 중|물어볼 것|판단 못 함", FN = /\b(done|watch|ask|unsure)\b/;
const STATE_OF: Record<string, JudgeState> = { done: "끝남", watch: "지켜보는 중", ask: "물어볼 것", unsure: "판단 못 함" };
/** 주석을 뺀 코드. */
const bare = (code: string) => code.replace(/\/\*[\s\S]*?\*\//g, "").replace(/^\s*\/\/.*$/gm, "");
/** judge.ts 에서 무엇을 어떻게 가져오는지. bad = 판정 함수를 다른 이름으로 부르게 되어 아래 검사가 못 보는 꼴. */
function judgeUse(code: string): { judging: boolean; bad: boolean } {
  const uses = [...bare(code).matchAll(/(?:import|export)\s+(?!type\b)([^;"']*?)\s*from\s*["'][^"']*\/judge["']/g)].map((m) => m[1]!);
  return { judging: uses.some((u) => FN.test(u)), bad: uses.some((u) => u.includes("*") || new RegExp(`${FN.source}\\s+as\\b`).test(u)) || /import\(\s*["'][^"']*\/judge["']/.test(code) };
}
/** 판정 함수를 거치지 않고 상태를 적는 곳(견주는 === 는 괜찮다). */
const makesState = (code: string) => new RegExp(`\\bstate["']?\\s*[:=]\\s*["'\`](${WORDS})["'\`]`).test(bare(code));
/** 코드에 있는 규칙 전부: 판정 함수를 부르는 곳마다 「파일:규칙」과 상태. odd = 규칙 이름을 바로 읽을 수 없는 곳. */
function rulesIn(name: string, code: string): { found: [string, JudgeState][]; odd: string[] } {
  const found: [string, JudgeState][] = [], odd: string[] = [];
  for (const m of bare(code).matchAll(CALL)) {
    if (m[5] !== undefined) odd.push(`${name}: ${m[0]}`);
    else found.push([`${name}:${m[3] ?? "row-*"}`, STATE_OF[m[1]!]!]);
  }
  return { found, odd };
}
const RAW = import.meta.glob(["./**/*.ts", "!./**/*.test.ts"], { query: "?raw", import: "default", eager: true }) as Record<string, string>;
const files = Object.entries(RAW).map(([p, code]) => ({ name: p.split("/").pop()!.replace(/\.ts$/, ""), code }));
const judging = files.filter((f) => judgeUse(f.code).judging);

describe("판단 규칙마다 맞음·틀림", () => {
  for (const [key, [state, hit, ...miss]] of Object.entries(CASES)) it(key, () => {
    const rule = key.split(":")[1]!, is = (v: V) => (rule === "row-*" ? v.rule.startsWith("row-") : v.rule === rule);
    for (const f of [hit].flat()) { const v = f(); expect(is(v), `나와야 하는 경우: ${v.rule}`).toBe(true); expect(v.state).toBe(state); }
    expect(miss.length, "나오면 안 되는 경우도 적는다").toBeGreaterThan(0);
    miss.forEach((f, i) => { const x = f(); expect(is(x), `나오면 안 되는 경우 ${i + 1}: ${x.rule}`).toBe(false); });
  });
});

describe("빠진 규칙 없음", () => {
  const all = [...judging, files.find((f) => f.name === "judge")!].map((f) => rulesIn(f.name, f.code));
  it("코드의 규칙 = 표의 규칙, 상태도 같다", () => {
    const code = new Set(all.flatMap((r) => r.found.map(([k, s]) => `${k} ${s}`)));
    expect(code.size).toBeGreaterThan(80);
    expect([...code].sort()).toEqual(Object.entries(CASES).map(([k, [s]]) => `${k} ${s}`).sort());
  });
  it("규칙 이름은 글자로 바로 적는다(셈해서 만들면 위 검사가 못 봄)", () => {
    expect(all.flatMap((r) => r.odd)).toEqual(["judge: done(v.rule"]);   // 확인함으로 내릴 때 같은 규칙 이름을 잇는 곳
  });
  it("상태는 판정 함수로만 만든다", () => {
    const by = files.filter((f) => f.name !== "judge" && makesState(f.code)).map((f) => f.name);
    expect(by).toEqual([]);
  });
  it("판정 함수는 제 이름 그대로 가져온다", () => {
    expect(files.filter((f) => judgeUse(f.code).bad).map((f) => f.name)).toEqual([]);
  });
  it("이 검사가 실제로 잡는지", () => {
    expect(rulesIn("x", '/* c */ ask("a" + x, "w"); // 끝')).toEqual({ found: [], odd: ['x: ask("a" + x'] });
    for (const c of ['import { ask as q } from "./judge";', "import * as J from './judge';", 'export * from "../calc/judge";', 'const j = await import("./judge");']) expect(judgeUse(c).bad, c).toBe(true);
    expect(judgeUse("import { ask,\n  done } from './judge';")).toEqual({ judging: true, bad: false });
    expect(judgeUse('import type { Verdict } from "./judge";')).toEqual({ judging: false, bad: false });
    for (const c of ["({ state: '끝남' })", 'const state = "물어볼 것";']) expect(makesState(c), c).toBe(true);
    expect(makesState('v.state === "끝남" || v.state !== "물어볼 것"')).toBe(false);
    expect(rulesIn("x", 'return a ? ask("new", "w") : unsure(b ? "p" : "q", "w");')).toEqual({ found: [["x:new", "물어볼 것"]], odd: ['x: unsure(b ? "p" : "q"'] });
  });
});

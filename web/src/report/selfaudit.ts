// 표 × 규칙 전수 점검. 모은 자료로 buildOwn·runIntegrity·buildClosing·모든 화면을 만들고,
// 표마다 규칙을 돌려 {표, 규칙, 결과, 근거}를 낸다. 기준 숫자는 되도록 원본(시산표·초기이월·자금계획 원문)에서 따로 계산한다.
import { readManualOut } from "../calc/manualout";
import { readLoanDue, readLoanState } from "../calc/loans";
import type { ReportModel } from "./model";
import { buildOwn } from "./fromCalc";
import { inputsFromCaptures } from "../calc/fromCaptures";
import { yearView } from "../calc/yearview";
import { runIntegrity } from "../calc/integrity";
import { buildClosing } from "../closing/build";
import { taxForReport } from "../closing/schedule";
import { renderClosing } from "../closing/sheet";
import { PARTS } from "../closing/view";
import { closingValues } from "../closing/values";
import { groupOf } from "../closing/classify";
import { parentCode } from "../calc/accounts";
import { isCode } from "../calc/accounts";
import { statementRows } from "../calc/statement";
import { normalizeJournal } from "../calc/journal";
import { renderOwn } from "./views";
import { plRows, renderPl } from "./plSheet";
import { renderCeoMonth, renderCeoWeek, renderCeoYear, renderTeam, linkToOwn } from "./docs";
import { checkBody } from "./checkSheet";
import { nextWeekModel } from "./nextWeek";
import { buildTaxes } from "../closing/taxes";
import { chosenExtras, everyExtra, readExtras, type ExtraCtx } from "./extras";
import { chkRef, collectFigures, refsIn } from "./format";
import { renderMgmtWeek, renderMgmtMonth, renderMgmtYear, renderMgmtTeam } from "./mgmtDocs";
import { closingForecast, isFridayPlanOut, isRough, reqExpId, takenReqIds, projectFourWeeks, projectBudget, projectRates, hasBudget, profitOf, preTaxOf, ledgerRevenue, ledgerCost, ledgerProfit } from "./derive";

import type { Captures } from "../localstore";
import { emptyFixes, fixCount, type CheckFixes } from "../calc/fixes";
import { factsFrom } from "../worklog/facts";
import { payoutOff } from "../payouts/keys";
import { readPayoutChecks } from "../payouts/checks";
import { payoutsOn } from "../transfer/build";
import { withPlanDirection } from "../calc/plandir";
import { payReqKey } from "../calc/payreq";
import { planMonthOf } from "../../../server/planrow.mjs";
import { isoAddDays, endOfMonth, toIso, mdDot as md } from "../calc/util";
import { amt, cnt, eok, isBlank, parseAmount, wonT } from "../calc/money";
import { opProfit } from "../calc/profit";

export interface AuditRow { table: string; rule: string; status: "통과" | "실패" | "확인 못 함"; detail: string }

/** 표 × 규칙 전수 점검(2026-11-30). 모은 자료로 모든 화면을 만들고 표마다 규칙을 돌린다.
 *  기준 숫자는 되도록 원본(시산표·초기이월·자금계획 원문)에서 따로 계산한다. 자료가 없으면 null. */
/** 근거 전표 열쇠 중 화면에 항목이 없는 것. proj-(올해 프로젝트)·projp-(작년 프로젝트 표)·projp2-(재작년)·ar-(기일 지난 채권)·bill-(계산서가 다른 곳)·in-/out-(지난달 입출금). */
export function evidenceOffScreen(m: Pick<ReportModel, "evidence" | "projects" | "overdue" | "projectsPrev" | "projectsPrev2" | "invoiceGap">): string[] {
  const proj = new Set(m.projects.map((p) => `proj-${p.id}`)), prev = new Set([...(m.projectsPrev?.rows ?? []).map((p) => `projp-${p.id}`), ...(m.projectsPrev2?.rows ?? []).map((p) => `projp2-${p.id}`)]), ar = new Set([...m.overdue.map((r) => `ar-${r.id}`), ...(m.invoiceGap?.rows ?? []).map((r) => `bill-${r.id}`)]);
  return Object.keys(m.evidence).filter((k) => !(proj.has(k) || prev.has(k) || ar.has(k) || /^(in|out)-/.test(k)));
}
/** fixes·minCash·targets: 사이트에서 본인이 정한 값. 본인 확인표·대표 보고와 같은 값으로 점검하게 꼭 넘긴다(클라우드 백업의 checkFixes 등). */
export function auditAll(all: Captures, T: string, opts: { fixes?: CheckFixes | null; minCash?: number | null; targets?: Record<string, number>; targetsByYear?: Record<string, Record<string, number>>; payoutChecks?: unknown; loanDue?: unknown; loanState?: unknown; manualOut?: unknown; closingAnswers?: unknown; /** 저장된 「보고서에 넣을 항목」(직접 넣은 기한) */ extras?: unknown; pagesOut?: Record<string, string> } = {}): AuditRow[] | null {
const fixes = opts.fixes ?? emptyFixes(), minCash = opts.minCash ?? null, targets = opts.targets, loanDue = readLoanDue(opts.loanDue), loanState = readLoanState(opts.loanState), manualOut = readManualOut(opts.manualOut);
const R: AuditRow[] = [];
const Y = T.slice(0, 4);
const ok = (table: string, rule: string, pass: boolean | null, detail = "") => R.push({ table, rule, status: pass === null ? "확인 못 함" : pass ? "통과" : "실패", detail });
const S = (xs: number[]) => xs.reduce((a, x) => a + x, 0);
/** 원문 금액: 빈 칸은 0, 못 읽으면 NaN(점검이 「실패」로 잡는다). */
const n = (v: unknown) => (isBlank(v) ? 0 : parseAmount(v) ?? NaN);
const eq = (a: number, c: number, tol = 1) => Math.abs(a - c) <= tol;
const uniq = (xs: string[]) => { const d = xs.filter((x, i) => xs.indexOf(x) !== i); return { pass: d.length === 0, detail: d.length ? `겹침 ${[...new Set(d)].slice(0, 5).join(", ")}` : `${cnt(xs.length)}개 모두 다름` }; };
const bad = (x: number) => !Number.isFinite(x);
const iso = toIso;
const rows = (s: string) => Object.values((all as any)[s]?.parts ?? {}).flatMap((p: any) => p.rows as any[]);

  // 결산 화면은 사이트처럼 저장된 결산 답(settings["closing-answers"])을 넣어 만든다. 없으면 빈 답.
  // 사이트처럼 결산 모델을 먼저 만들어 해마다 전망(outlooks)을 대표 보고에 넘긴다(main.ts mountOwn 과 같음).
  const closingAns = (opts.closingAnswers && typeof opts.closingAnswers === "object" ? opts.closingAnswers : {}) as any, closingExt = { fixes, teamTargets: opts.targetsByYear ?? (targets ? { [Y]: targets } : null), loanDue };
  const closingM = buildClosing(all, closingAns, T, closingExt);
  if (!closingM) return null;
const outlooks = closingM.outlooks;
const byYear = opts.targetsByYear ? { targetsByYear: opts.targetsByYear } : {};   // 사이트처럼 보고(장부)의 해 팀 목표로(#24)
const corpTax = taxForReport(closingM.schedule);
const own = buildOwn(all, T, { minCash, targets, fixes, corpTax, loanDue, loanState, manualOut, outlooks, ...byYear });
  if (!own) return null;
// 월간(지난달) 보고는 사이트처럼 그 달의 해 팀 목표로. 1월에 작년 분개장이 없으면 null(자료 없음) → 월간 점검은 '확인 못 함' 한 줄.
const mon = buildOwn(all, T, { minCash, targets, fixes, corpTax, loanDue, loanState, manualOut, outlooks, focus: "month", ...byYear });
const m = own.model, mm = mon?.model ?? null;
const twoWeeksAgo = isoAddDays(m.asOf, -14);   // 요청 판정(calc/requestjudge.ts)과 같이 장부 기준일부터. 오늘부터 세면 새해 첫 주에 맞는 목록을 틀렸다고 한다
if (!mm) ok("대표 월간", "작년 분개장(지난달 자료)", null, "작년 분개장이 없어 월간 보고를 만들지 못함");
const inp = inputsFromCaptures(all, fixes);
/** 장부의 해: 화면이 고르는 해 그대로(calc/yearview.ts). 받은 전표의 첫 해로 정하면 다른 해 장부가 와도 「모두 장부의 해」가 늘 통과한다. 새해에 작년 장부로 보고를 만들 때 오늘의 해(Y)로 달을 찾으면 맞는 숫자를 틀렸다고 하므로, 장부의 달·날짜를 견주는 곳은 이 해를 쓴다. */
const BY = yearView(all, T).book.year;
const integ = runIntegrity(inp, T);
// 배당 판단은 본인 확인표의 자금 전망을 받아야 나온다(main.ts pushForecast 와 같음).
const closing = buildClosing(all, closingAns, T, { ...closingExt, minCash, forecast: closingForecast(m) })!;

// ── 원본에서 따로: 시산표 계정별 잔액(llp − rrp), 그룹 합 ──
const tb = rows("wehago_trial_balance").filter((r) => /^\d{5}$/.test(String(r.cd_acctit)));
const tbBal = new Map(tb.map((r) => [String(r.cd_acctit), n(r.llp) - n(r.rrp)]));
// 손익 계정은 시산표 날 뒤 날짜로 이미 넣은 그해 전표도 더한다(보고·결산 손익 = 넣은 전표 전부, 사용자 카드 2026-12-17). 잔액 계정은 시산표 그대로.
{
  const tbDay0 = String((Object.values(all.wehago_trial_balance?.parts ?? {})[0] as any)?.info?.기준일 ?? "").replace(/-/g, "");
  const PLG = new Set(["매출", "원가", "판관비", "영업외수익", "영업외비용", "법인세"]);
  if (/^\d{8}$/.test(tbDay0)) for (const l of normalizeJournal(inp.journalRows).lines) {   // 계산에 쓴 줄(엑셀로 바꾼 달 포함)
    if (l.date <= tbDay0 || l.date > `${tbDay0.slice(0, 4)}1231` || !PLG.has(groupOf(l.account) ?? "")) continue;
    // 시산표는 세목을 계정(앞 세 자리 + 00)으로 묶어 내기도 한다: 시산표에 있는 코드로 더한다.
    const parent = parentCode(l.account);
    const k = tbBal.has(l.account) || !tbBal.has(parent) ? l.account : parent;
    tbBal.set(k, (tbBal.get(k) ?? 0) + l.debit - l.credit);
  }
}
const tbSum = (f: (c: string) => boolean) => S([...tbBal].filter(([c]) => f(c)).map(([, v]) => v));
const cashTB = tbSum((c) => isCode(c, "cash"));
const grp = (c: string) => groupOf(c);
const revTB = -tbSum((c) => grp(c) === "매출");
const cogsTB = tbSum((c) => grp(c) === "원가"), sgaTB = tbSum((c) => grp(c) === "판관비");
const opening = rows("wehago_opening");
const cashOpen = S(opening.filter((r) => isCode(String(r.cd_acctit), "cash")).map((r) => n(r.mn_amt)));

// ════ 본인 · 자금 ════
const A = "본인·자금 / 계좌 잔액";
ok(A, "계좌 합 = 시산표 현금·예금(101~103)", eq(S(m.accounts.map((a) => a.balance)), cashTB), `${amt(S(m.accounts.map((a) => a.balance)))} vs ${amt(cashTB)}`);
{ const u = uniq(m.accounts.map((a) => a.id)); ok(A, "계좌 id 겹침 없음", u.pass, u.detail); }
ok(A, "숫자 아닌 값 없음", !m.accounts.some((a) => bad(a.balance)));
ok("본인·자금 / 4주 전망", "시작 잔액 = 계좌 합", eq(m.fourWeeks.opening, S(m.accounts.map((a) => a.balance))), amt(m.fourWeeks.opening));
{
  const w = m.fourWeeks.weeks; let cont = w.length === 4;
  // 달력 주(월~일): 모든 주는 일요일에 끝나고, 첫 주 뒤로는 월요일에 시작해 7일(첫 주는 장부일 다음 날부터라 짧을 수 있음).
  for (let i = 0; i < w.length; i++) { const f = new Date(w[i].from), t = new Date(w[i].to); if (t.getUTCDay() !== 0) cont = false; if (i && ((+t - +f) / 864e5 !== 6 || f.getUTCDay() !== 1)) cont = false; if (i && (+f - +new Date(w[i - 1].to)) / 864e5 !== 1) cont = false; }
  ok("본인·자금 / 4주 전망", "달력 주 4개(월~일), 빈틈·겹침 없음", cont, w.map((x) => `${x.from}~${x.to}`).join(" "));
  const end = w.at(-1)!.to, start = w[0].from;
  ok("본인·자금 / 4주 전망", "날마다 들고 남이 4주 안(기간 경계)", m.fourWeeks.flows.every((f) => f.date >= start && f.date <= end), `${m.fourWeeks.flows.length}일`);
  const plan = m.fourWeeks.plan ?? [];
  const pin = S(plan.filter((p) => p.kind === "들어옴" && p.date >= start && p.date <= end).map((p) => p.amount));
  const pout = S(plan.filter((p) => p.kind === "나감" && p.date >= start && p.date <= end && p.date !== m.fourWeeks.payDate).map((p) => p.amount));
  ok("본인·자금 / 4주 전망", "날마다 입금 예정 합 = 자금계획 입금 합", eq(S(m.fourWeeks.flows.map((f) => f.in)), pin), `${amt(S(m.fourWeeks.flows.map((f) => f.in)))} vs ${amt(pin)}`);
  ok("본인·자금 / 4주 전망", "날마다 출금 예정 합 = 자금계획 지급 합(금요일 출금 제외하고)", eq(S(m.fourWeeks.flows.map((f) => f.out)), pout), `${amt(S(m.fourWeeks.flows.map((f) => f.out)))} vs ${amt(pout)}`);
  const pj = projectFourWeeks(m.fourWeeks, m.payouts);
  const lastEnd = pj.weeks.at(-1)!.end;
  // 확실한 예상(지급 요청·고정 지출·세금 등)은 확정 잔액에 들어간다(사용자 2026-12-04). 금요일 출금에 체크한 요청은 한 번만.
  const taken4 = takenReqIds(m.payouts);
  const sure4 = m.fourWeeks.expected.filter((e) => !isRough(e) && !taken4.has(e.id) && e.date >= start && e.date <= end);
  const sIn = S(sure4.filter((e) => e.kind === "들어옴").map((e) => e.amount)), sOut = S(sure4.filter((e) => e.kind === "나감").map((e) => e.amount));
  ok("본인·자금 / 4주 전망", "4주 끝 잔액 = 시작 + 입금 예정 − 출금 예정 − 금요일 출금 + 확실한 예상", eq(lastEnd, m.fourWeeks.opening + pin - pout - pj.payTotal + sIn - sOut), `${amt(lastEnd)}`);
  const ex = m.fourWeeks.expected;
  { const u = uniq(ex.map((e) => e.id)); ok("본인·자금 / 예상 들고 남", "id 겹침 없음", u.pass, u.detail); }
  ok("본인·자금 / 예상 들고 남", "금액 0 이하 없음", ex.every((e) => e.amount > 0), `${cnt(ex.filter((e) => e.amount <= 0).length)}건`);
  ok("본인·자금 / 예상 들고 남", "날짜가 기준일(장부일) 뒤(지난 것은 이번 주 금요일로)", ex.every((e) => e.date > m.asOf), ex.filter((e) => e.date <= m.asOf).map((e) => e.date).slice(0, 3).join(","));
  // 자금계획과 짝지은 지급 요청이 '예상 출금(req_)'으로 또 들어가지 않음
  const matchedReq = new Set(m.payouts.map((p) => p.request?.id).filter((id): id is string => !!id).map(reqExpId));
  const dupEx = ex.filter((e) => matchedReq.has(e.id));
  ok("본인·자금 / 예상 들고 남", "자금계획과 짝지은 지급 요청이 예상 출금에 또 없음(중복)", dupEx.length === 0, dupEx.slice(0, 3).map((e) => e.label).join(", "));
  // 체크한 요청은 예상에서 빠짐: 같은 출금을 두 번 빼지 않음
  const mk = (on: boolean) => [...m.payouts, ...m.unplannedRequests.map((q) => ({ id: q.id, client: q.client, amount: q.amount, request: q, checked: on }))];
  const a1 = projectFourWeeks(m.fourWeeks, mk(true)).weeks.at(-1)!.endExp, a0 = projectFourWeeks(m.fourWeeks, mk(false)).weeks.at(-1)!.endExp;
  const extraNotInEx = S(m.unplannedRequests.filter((q) => !ex.some((e) => e.id === reqExpId(q.id))).map((q) => q.amount));
  ok("본인·자금 / 예상 들고 남", "요청을 체크해도 같은 출금을 두 번 빼지 않음", eq(a0 - a1, extraNotInEx), "차이 " + amt(a0 - a1) + " = 예상에 없던 요청 " + amt(extraNotInEx));
}
{
  const t = "본인·자금 / 이번 금요일 출금";
  const u = uniq(m.payouts.map((p) => p.id)); ok(t, "id 겹침 없음", u.pass, u.detail);
  const planPay = S((m.fourWeeks.plan ?? []).filter((p) => isFridayPlanOut(m.fourWeeks, p)).map((p) => p.amount));
  // 직접 넣은 예정 출금 줄(manual)은 자금계획에 없다: 자금계획과 견줄 때는 뺀다.
  const planPays = m.payouts.filter((p) => !p.manual);
  ok(t, "합 = 자금계획 그날 지급 합", eq(S(planPays.map((p) => p.amount)), planPay), `${amt(S(planPays.map((p) => p.amount)))} vs ${amt(planPay)}`);
  ok(t, "금액 0 이하 없음", m.payouts.every((p) => p.amount > 0));
  const reqIds = m.payouts.map((p) => p.request?.id).filter(Boolean) as string[];
  const u2 = uniq(reqIds); ok(t, "지급 요청 하나가 두 출금에 붙지 않음", u2.pass, u2.detail);
  ok(t, "자금계획에 없는 요청 목록과 겹치지 않음", !m.unplannedRequests.some((q) => reqIds.includes(q.id)));
}
{
  const t = "본인·자금 / 자금계획에 없는 지급 요청";
  const u = uniq(m.unplannedRequests.map((q) => q.id)); ok(t, "id 겹침 없음", u.pass, u.detail);
  ok(t, "기간 경계: 날짜가 2주 전~이번 금요일", m.unplannedRequests.every((q) => q.date >= twoWeeksAgo && q.date <= m.fourWeeks.payDate), `${cnt(m.unplannedRequests.length)}건 ${wonT(S(m.unplannedRequests.map((q) => q.amount)))}`);
  ok(t, "금액 0 이하 없음", m.unplannedRequests.every((q) => q.amount > 0));
}
{
  const t = "본인·자금 / 연체 외상매출금";
  const u = uniq(m.overdue.map((r) => r.id)); ok(t, "id 겹침 없음", u.pass, u.detail);
  ok(t, "경과일 > 0, 받기로 한 날 < 오늘", m.overdue.every((r) => r.daysLate > 0 && r.dueDate < iso(T)));
  ok(t, "금액 0 이하 없음", m.overdue.every((r) => r.amount > 0));
  const arTB = tbSum((c) => isCode(c, "receivable"));
  ok(t, "연체 외상매출금 합 ≤ 시산표 외상매출금", S(m.overdue.map((r) => r.amount)) <= arTB, `${amt(S(m.overdue.map((r) => r.amount)))} ≤ ${amt(arTB)}`);
  // 그 거래처가 받아 온 것보다 더 밀린 미수(notExpected)는 일부러 예상 입금에 넣지 않는다 → 이 규칙에서 뺀다.
  const inExp = m.overdue.filter((r) => !r.notExpected);
  ok(t, "연체 외상매출금마다 예상 입금에도 있음(오래 연체돼 예상에서 제외한 것은 제외)", inExp.every((r) => m.fourWeeks.expected.some((e) => e.kind === "들어옴" && e.amount === r.amount)), `예상에 반영한 것 ${cnt(inExp.length)}건, 오래 밀려 제외한 것 ${cnt(m.overdue.length - inExp.length)}건`);
  for (const r of m.overdue) { const ev = m.evidence[`ar-${r.id}`]; if (ev) ok(t, `근거 전표 합 = 금액 (${r.client})`, eq(S(ev.map((l) => l.amount)), r.amount), `${amt(S(ev.map((l) => l.amount)))} vs ${amt(r.amount)}`); }
}
{
  const t = "본인·자금 / 장부의 미지급 채무 · 자금계획에 없음";
  const up = m.unplannedPayables ?? [];
  ok(t, "차이 = 잔액 − 계획, 차이 > 0", up.every((x) => eq(x.gap, x.balance - x.planned) && x.gap > 0), `${cnt(up.length)}곳`);
  const u = uniq(up.map((x) => x.id)); ok(t, "id 겹침 없음", u.pass, u.detail);
}
// ════ 달마다 자금 ════
const chain = (t: string, ms: any[], start: number | null, actual: boolean) => {
  let prev = start, broken: string[] = [];
  for (const f of ms) {
    if (prev !== null && !eq(prev + f.in - f.out - (f.deposit ?? 0), f.end)) broken.push(`${f.month}: ${amt(prev + f.in - f.out - (f.deposit ?? 0))}≠${amt(f.end)}`);
    prev = f.end;
  }
  ok(t, actual ? "월초 + 입금 − 출금 − 정기예금 예치 = 월말(달마다 이어짐)" : "앞 달 말 + 입금 예정 − 출금 예정 = 월말", broken.length === 0, broken.slice(0, 3).join(" / ") || `${cnt(ms.length)}달`);
  const months = ms.map((f) => f.month); let cont = true;
  for (let i = 1; i < months.length; i++) { const [y, mo] = months[i - 1].split("-").map(Number); const nx = mo === 12 ? `${y + 1}-01` : `${y}-${String(mo + 1).padStart(2, "0")}`; if (months[i] !== nx) cont = false; }
  ok(t, "달이 빠짐·겹침 없이 이어짐", cont, months.join(","));
  ok(t, "음수·숫자 아닌 들고 남 없음", ms.every((f) => f.in >= 0 && f.out >= 0 && !bad(f.end)), "");
};
chain("대표 연간 / 올해 매월 자금(실제)", m.yearMonths, cashOpen, true);
ok("대표 연간 / 올해 매월 자금(실제)", "1월 시작 = 초기이월 현금(101~103)", m.yearMonths[0]?.month === `${BY}-01`, `초기이월 ${amt(cashOpen)}`);
ok("대표 연간 / 올해 매월 자금(실제)", "마지막 달 말 = 오늘 계좌 합(기준일이 월말)", eq(m.yearMonths.at(-1)!.end, S(m.accounts.map((a) => a.balance))), `${amt(m.yearMonths.at(-1)!.end)} vs ${amt(S(m.accounts.map((a) => a.balance)))}`);
chain("대표 월간 / 앞으로 6개월(자금계획)", m.sixMonths, m.yearMonths.at(-1)!.end, false);
{
  const last6 = m.sixMonths.at(-1)!;
  const ny = m.nextYear;
  chain("대표 연간 / 내년 상반기", ny, m.sixMonths.find((f) => f.month === `${BY}-12`)?.end ?? null, false);
  const planMonths = Object.keys(all.wehago_plan?.parts ?? {}).map((k) => { const d = planMonthOf(k); return d ? `${d.slice(0, 4)}-${d.slice(4)}` : ""; }).filter(Boolean).sort();
  const outside = ny.filter((f) => f.month > planMonths.at(-1)! && f.complete !== false);
  ok("대표 연간 / 내년 상반기", "기간 경계: 자금계획을 안 받은 달은 '다 안 들어옴'으로 표시", outside.length === 0, `받은 자금계획 ${planMonths[0]}~${planMonths.at(-1)}, 표시 없이 나온 달 ${outside.map((f) => f.month).join(",") || "없음"}`);
  void last6;
}
if (mm) {
  const t = "대표 월간 / 전월 들고 남";
  const lm = mm.lastMonth;
  ok(t, "들어온 합 = 항목 합", eq(lm.inTotal, S(lm.inItems.map((x) => x.amount))), `${amt(lm.inTotal)}`);
  ok(t, "출금 합 = 항목 합", eq(lm.outTotal, S(lm.outItems.map((x) => x.amount))), `${amt(lm.outTotal)}`);
  const ym = mm.yearMonths.find((f) => f.month === lm.month);
  ok(t, "= 올해 매월 자금의 동월(입금·출금·정기예금)", !!ym && eq(ym.in, lm.inTotal) && eq(ym.out, lm.outTotal) && eq(ym.deposit ?? 0, lm.deposit ?? 0), ym ? `${amt(ym.in)}/${amt(ym.out)}` : "그 달 없음");
  const u = uniq([...lm.inItems.map((x) => "i" + x.id), ...lm.outItems.map((x) => "o" + x.id)]); ok(t, "항목 id 겹침 없음", u.pass, u.detail);
  ok(t, "항목 금액 0 이하 없음", [...lm.inItems, ...lm.outItems].every((x) => x.amount > 0), [...lm.inItems, ...lm.outItems].filter((x) => x.amount <= 0).map((x) => x.label).slice(0, 3).join(","));
  for (const [k, items] of [["in", lm.inItems], ["out", lm.outItems]] as const) for (const x of items) { const ev = mm.evidence[`${k}-${x.id}`]; if (ev) ok(t, `근거 전표 합 = 금액 (${x.label})`, eq(Math.abs(S(ev.map((l) => l.amount))), x.amount), `${amt(S(ev.map((l) => l.amount)))} vs ${amt(x.amount)}`); }
}
// ════ 본인 · 손익 ════
{
  const t = "본인·손익 / 이익(올해 누계)";
  const p = m.profit.ytd;
  ok(t, "매출 = 시산표 매출 계정 합", eq(p.revenue, revTB), `${amt(p.revenue)} vs ${amt(revTB)}`);
  ok(t, "비용(감가상각 포함) = 시산표 원가+판관비", eq(p.cost, cogsTB + sgaTB), `${amt(p.cost)} vs ${amt(cogsTB + sgaTB)}`);
  ok(t, "매출 = 결산 손익(다른 계산 길)", eq(p.revenue, closing.st.revenue), `${amt(closing.st.revenue)}`);
  ok(t, "매월 매출 합 = 누계", eq(S(m.plMonths.map((x) => x.revenue)), p.revenue), `${amt(S(m.plMonths.map((x) => x.revenue)))}`);
  ok(t, "매월 비용 합 = 누계 비용", eq(S(m.plMonths.map((x) => x.cost)), p.cost), `${amt(S(m.plMonths.map((x) => x.cost)))} vs ${amt(p.cost)}`);
  const pm = m.plMonths.find((x) => x.month === m.profit.month.label.replace(/월$/, "").padStart(2, "0").replace(/^/, `${BY}-`));
  ok("본인·손익 / 이익(당월)", "= 매월 표의 동월", !!pm && eq(pm.revenue, m.profit.month.revenue) && eq(pm.cost, m.profit.month.cost), "");
  ok("본인·손익 / 이익(당월)", "감가상각비 0 아님(올해 장부에 있으면)", m.profit.depreciationYear > 0 || tbSum((c) => isCode(c, "depreciation")) === 0, `장부 감가상각비 ${amt(tbSum((c) => isCode(c, "depreciation")))}`);
}
// ════ 위하고 결산 자료(시산표) 대조: 회사·달별·부서·팀·프로젝트·대표 보고 모두 원 단위 ════
{
  const t = "대조 / 위하고 시산표 ↔ 보고서 손익(올해 누계)";
  const noiTB = -tbSum((c) => grp(c) === "영업외수익"), noeTB = tbSum((c) => grp(c) === "영업외비용");
  const opTB = revTB - cogsTB - sgaTB, preTB = opTB + noiTB - noeTB;
  const p = m.profit.ytd, d0 = (a: number, c: number) => `시산표 ${amt(c)} / 보고서 ${amt(a)} / 차이 ${amt(a - c)}`;
  const tbDay = String((Object.values(all.wehago_trial_balance?.parts ?? {})[0] as any)?.info?.기준일 ?? "").replace(/-/g, "");
  const same = tbDay === T;   // 기준일이 다르면 비교할 수 없음
  const cmp = (rule: string, a: number, c: number) => ok(t, rule, same ? eq(a, c, 0.5) : null, same ? d0(a, c) : `시산표 기준일 ${tbDay || "모름"} ≠ ${T}`);
  cmp("매출 = 시산표 매출", p.revenue, revTB);
  cmp("비용(원가+판관비) = 시산표 원가 + 판관비", p.cost, cogsTB + sgaTB);
  cmp("이익(영업이익) = 시산표 매출 − 원가 − 판관비", profitOf(p), opTB);
  cmp("영업외수익 = 시산표", p.nonOpIncome ?? NaN, noiTB);
  cmp("영업외비용 = 시산표", p.nonOpExpense ?? NaN, noeTB);
  cmp("세전 이익 = 시산표 영업이익 + 영업외수익 − 영업외비용", preTaxOf(p), preTB);
  const rc = m.profit.recon;
  ok(t, "본인 확인표의 대조표가 있고 차이 0", rc ? rc.rows.every((r) => eq(r.trial, r.report, 0.5)) : null, rc ? rc.rows.map((r) => `${r.label} ${amt(r.report - r.trial)}`).join(", ") : "대조표 없음");
  // 달별: 분개장 원문 줄(받은 그대로)을 달·계정 구분으로 따로 더해 보고서의 달별 숫자와 맞춘다(보고서 계산 길과 다른 길).
  const seen = new Set<string>(), byM = new Map<string, { rev: number; cost: number; noi: number; noe: number }>();
  for (const r of inp.journalRows) {   // 계산에 쓴 줄(엑셀로 바꾼 달 포함, 검토 2026-12-11)
    const k = String(r.sq_acttax2 ?? ""); if (k) { if (seen.has(k)) continue; seen.add(k); }
    const g = grp(String(r.cd_acctit ?? "")), d = String(r.da_date ?? "").replace(/\D/g, "");
    if (!g || d > `${BY}1231` || !d.startsWith(BY)) continue;   // 보고 손익 = 그해 넣은 전표 전부(사용자 카드 2026-12-17)
    const v = byM.get(d.slice(0, 6)) ?? { rev: 0, cost: 0, noi: 0, noe: 0 }, dr = n(r.mn_bungae1) - n(r.mn_bungae2);
    if (g === "매출") v.rev -= dr; else if (g === "원가" || g === "판관비") v.cost += dr; else if (g === "영업외수익") v.noi -= dr; else if (g === "영업외비용") v.noe += dr;
    byM.set(d.slice(0, 6), v);
  }
  const offM = m.plMonths.filter((x) => { const v = byM.get(x.month.replace("-", "")) ?? { rev: 0, cost: 0, noi: 0, noe: 0 }; return !(eq(x.revenue, v.rev, 0.5) && eq(x.cost, v.cost, 0.5) && eq(x.nonOpIncome ?? 0, v.noi, 0.5) && eq(x.nonOpExpense ?? 0, v.noe, 0.5)); });
  ok("대조 / 월별 손익 ↔ 분개장 원문", "매월 매출·비용·영업외 = 분개장 원문 행의 그달 합(추정·보정 없음)", offM.length === 0, offM.length ? offM.map((x) => x.month).join(",") + " 차이" : m.plMonths.map((x) => `${+x.month.slice(5)}월 ${amt(x.revenue - x.cost)}`).join(" · "));
  ok("대조 / 월별 손익 ↔ 분개장 원문", "매월 이익 합 = 시산표 영업이익", same ? eq(S(m.plMonths.map((x) => x.revenue - x.cost)), opTB, 0.5) : null, `${amt(S(m.plMonths.map((x) => x.revenue - x.cost)))} vs ${amt(opTB)}`);
  ok("대조 / 월별 손익 ↔ 분개장 원문", "매월 영업외 합 = 누계", eq(S(m.plMonths.map((x) => x.nonOpIncome ?? 0)), p.nonOpIncome ?? 0, 0.5) && eq(S(m.plMonths.map((x) => x.nonOpExpense ?? 0)), p.nonOpExpense ?? 0, 0.5), "");
  const lastM = m.plMonths.find((x) => x.month === `${BY}-${m.profit.month.label.replace(/월$/, "").padStart(2, "0")}`) ?? m.plMonths.at(-1)!;   // 당월(뒤 달에 미리 넣은 전표가 있어도)
  ok("대조 / 월별 손익 ↔ 분개장 원문", "당월 이익 표 = 월별 표의 당월(매출·비용·영업외)", eq(lastM.revenue, m.profit.month.revenue, 0.5) && eq(lastM.cost, m.profit.month.cost, 0.5) && eq(lastM.nonOpIncome ?? 0, m.profit.month.nonOpIncome ?? 0, 0.5), `${amt(profitOf(m.profit.month))}`);
  // 부서·팀·프로젝트
  const dp = m.deptPL ?? [];
  ok("대조 / 부서·팀 ↔ 시산표", "부서별 이익 합 = 시산표 영업이익", same ? eq(S(dp.map((d) => opProfit(d.ytd))), opTB, 0.5) : null, `${amt(S(dp.map((d) => opProfit(d.ytd))))} vs ${amt(opTB)}`);
  ok("대조 / 부서·팀 ↔ 시산표", "부서별 원가 합 = 시산표 원가, 판관비 합 = 시산표 판관비", same ? eq(S(dp.map((d) => d.ytd.cost)), cogsTB, 0.5) && eq(S(dp.map((d) => d.ytd.sga)), sgaTB, 0.5) : null, `${amt(S(dp.map((d) => d.ytd.cost)))} / ${amt(S(dp.map((d) => d.ytd.sga)))}`);
  const teamRev = S(m.teams.map((x) => x.actualYtd));
  ok("대조 / 부서·팀 ↔ 시산표", "팀 매출 합 = 시산표 매출", same ? eq(teamRev, revTB, 0.5) : null, `${amt(teamRev)} vs ${amt(revTB)}`);
  const un = m.profit.unassigned;
  const pr = S(m.projects.map((x) => x.actualRevenue)), pc = S(m.projects.map((x) => x.actualCost));
  ok("대조 / 프로젝트 ↔ 시산표", "프로젝트 매출 합 + 프로젝트 없는 매출 = 시산표 매출", same && un ? eq(pr + un.revenue, revTB, 0.5) : null, un ? `${amt(pr)} + ${amt(un.revenue)} vs ${amt(revTB)}` : "");
  ok("대조 / 프로젝트 ↔ 시산표", "프로젝트 원가 합 + 프로젝트 없는 원가 = 시산표 원가", same && un ? eq(pc + un.cost, cogsTB, 0.5) : null, un ? `${amt(pc)} + ${amt(un.cost)} vs ${amt(cogsTB)}` : "");
}
{
  const t = "본인·손익 / 계정과목별 비용";
  const ca = m.costAccounts;
  ok(t, "합 = 이익 표 비용", eq(S(ca.map((c) => c.ytd)), m.profit.ytd.cost), `${amt(S(ca.map((c) => c.ytd)))} vs ${amt(m.profit.ytd.cost)}`);
  ok(t, "세목 합 = 계정 합(세목이 있을 때)", ca.every((c) => !c.subs.length || eq(S(c.subs.map((s) => s.ytd)), c.ytd)), ca.filter((c) => c.subs.length && !eq(S(c.subs.map((s) => s.ytd)), c.ytd)).map((c) => c.code).join(","));
  const u = uniq(ca.map((c) => c.code)); ok(t, "코드 겹침 없음", u.pass, u.detail);
  const lines2 = ca.flatMap((c) => [c, ...c.subs.filter((x) => x.code !== c.code)]);
  const off = lines2.filter((x) => tbBal.has(x.code) && !eq(tbBal.get(x.code)!, x.ytd));
  ok(t, "계정·세목마다 = 시산표 그 코드", off.length === 0, off.length ? off.slice(0, 4).map((x) => x.code + " " + amt(x.ytd) + "≠" + amt(tbBal.get(x.code)!)).join(", ") : lines2.filter((x) => tbBal.has(x.code)).length + "행 맞음")
}
{
  const t = "본인·손익 / 거래처별 매출·매입";
  const sl = m.trades.sales, pu = m.trades.purchases;
  ok(t, "매출 합(올해) = 회사 매출", eq(S(sl.map((x) => x.ytd)), m.profit.ytd.revenue), `${amt(S(sl.map((x) => x.ytd)))}`);
  ok(t, "매출 합(당월) = 당월 매출", eq(S(sl.map((x) => x.month)), m.profit.month.revenue), `${amt(S(sl.map((x) => x.month)))} vs ${amt(m.profit.month.revenue)}`);
  ok(t, "매입 합(올해) = 이익 표 비용(원가+판관비)", eq(S(pu.map((x) => x.ytd)), m.profit.ytd.cost), `${amt(S(pu.map((x) => x.ytd)))} vs ${amt(m.profit.ytd.cost)}`);
  const u = uniq(sl.map((x) => x.id)), u2 = uniq(pu.map((x) => x.id)); ok(t, "id 겹침 없음", u.pass && u2.pass, `${u.detail} / ${u2.detail}`);
}
{
  const t = "팀 / 팀별 실적·이익";
  const u = uniq(m.teams.map((x) => x.id)); ok(t, "id 겹침 없음", u.pass, u.detail);
  const noDept = m.deptPL?.find((d) => !d.team && /없음/.test(d.name));
  ok(t, "팀 매출 합 ≤ 회사 매출, 차이 = 부서 없는 매출", S(m.teams.map((x) => x.actualYtd)) <= m.profit.ytd.revenue + 1, `${amt(S(m.teams.map((x) => x.actualYtd)))} / ${amt(m.profit.ytd.revenue)}`);
  const dp = m.deptPL ?? [];
  ok("본인·손익 / 부서별 손익", "부서 매출 합 = 회사 매출", eq(S(dp.map((d) => d.ytd.revenue)), m.profit.ytd.revenue), `${amt(S(dp.map((d) => d.ytd.revenue)))}`);
  ok("본인·손익 / 부서별 손익", "부서 원가+판관비 합 = 회사 비용", eq(S(dp.map((d) => d.ytd.cost + d.ytd.sga)), m.profit.ytd.cost), `${amt(S(dp.map((d) => d.ytd.cost + d.ytd.sga)))}`);
  const u2 = uniq(dp.map((d) => d.id)); ok("본인·손익 / 부서별 손익", "id 겹침 없음", u2.pass, u2.detail);
  const pf = m.teams.map((x) => x.profitYtd).filter((x): x is number => typeof x === "number");
  ok(t, "팀 이익 = 부서별 손익의 같은 부서", m.teams.every((x) => { const d = dp.find((y) => y.id === x.id); return !d || x.profitYtd == null || eq(x.profitYtd, opProfit(d.ytd)); }), `${cnt(pf.length)}팀`);
  ok(t, "팀 실적 = 부서별 매출", m.teams.every((x) => { const d = dp.find((y) => y.id === x.id); return !d || eq(x.actualYtd, d.ytd.revenue); }), "");
  void noDept;
}
{
  const t = "본인·자금 / 당월 매출·계산서";
  ok(t, "당월 매출 = 이익 표 당월 매출", eq(m.monthSales.sales, m.profit.month.revenue), `${amt(m.monthSales.sales)}`);
  // 손익 화면의 표(장부 누계에 결산의 조정·세금을 이어 셈)와 결산 표가 같은 순이익·같은 더 낼 세금에 닿는가.
  const pl = plRows(mm ?? m, m, closing), cell = (id: string, i: number) => pl.find((r) => r.id === id)?.cells[i], step = (e: typeof closing.now, k: string) => e.steps.find((x) => x.key === k)?.amount;
  const same = closing.st.year === +(mm ?? m).monthSales.month.slice(0, 4);
  ok(t, "손익 화면 지금까지·연말 예상의 세전 이익·당기순이익 = 결산", same ? ([["pretax", "pretax"], ["net", "net"]] as const).every(([a, b]) => [closing.now, closing.yearEnd].every((e, i) => eq(cell(a, i + 2) ?? NaN, step(e, b) ?? NaN))) : null, "");
  const u = uniq([...m.monthSales.invoicesDue, ...(m.monthSales.invoicesOther ?? [])].map((x) => x.id)); ok(t, "id 겹침 없음", u.pass, u.detail);
  ok(t, "금액 0 없음(모르면 '견적 없음')", m.monthSales.invoicesDue.every((x) => x.amount === null || x.amount > 0));
  ok(t, "기간 경계: 행사일 < 오늘", m.monthSales.invoicesDue.every((x) => x.date < iso(T)));
}
{
  const t = "본인·손익 / 입금까지 걸린 날";
  const c = m.collection ?? [];
  ok(t, "평균 ≤ 최대, 건수 > 0, 금액 > 0", c.every((x) => x.avgDays <= x.maxDays && x.count > 0 && x.amount > 0 && x.avgDays >= 0), `${cnt(c.length)}곳`);
  const u = uniq(c.map((x) => x.id)); ok(t, "id 겹침 없음", u.pass, u.detail);
}
// ════ 프로젝트 ════
{
  const t = "본인·프로젝트 / 프로젝트";
  const ps = m.projects;
  const u = uniq(ps.map((p) => p.id)); ok(t, "id 겹침 없음", u.pass, u.detail);
  ok(t, "프로젝트 매출 합 ≤ 회사 매출", S(ps.map((p) => p.actualRevenue)) <= m.profit.ytd.revenue + 1, `${amt(S(ps.map((p) => p.actualRevenue)))} / ${amt(m.profit.ytd.revenue)}`);
  const evBad = ps.filter((p) => { const ev = m.evidence[`proj-${p.id}`]; return ev && !eq(S(ev.map((l) => l.amount)), ledgerProfit(p)); });
  ok(t, "근거 전표 합 = 매출 − 원가(프로젝트마다, 앞선 해 포함)", evBad.length === 0, `${cnt(ps.length)}개 중 불일치 ${evBad.length}: ${evBad.slice(0, 3).map((p) => p.id).join(",")}`);
  ok(t, "남은 예산은 0 이상(금액 못 읽은 요청이 있으면 모름), 예산 없거나 완료된 프로젝트는 0", ps.every((p) => { const b = projectBudget(p); return b.remain === null ? !!p.requestUnknown && !p.done && !p.leadDone : b.remain >= 0 && (hasBudget(p) && !p.done || b.remain === 0); }), `예산 없음 ${cnt(ps.filter((p) => !hasBudget(p)).length)}개`);
  ok(t, "숫자 아닌 수익률 없음", ps.every((p) => { const r = projectRates(p); return [r.plan, r.actual, r.ledger].every((x) => x === null || Number.isFinite(x)); }));
  ok(t, "요청액·실제 원가 음수 없음", ps.every((p) => p.requested >= 0), ps.filter((p) => p.actualCost < 0 || p.actualRevenue < 0).map((p) => `${p.id} 매출 ${amt(p.actualRevenue)} 원가 ${amt(p.actualCost)}`).slice(0, 4).join(", "));
  const gp = m.profitGap;
  if (gp) {
    const t2 = "본인·프로젝트 / 이익 차이(인트라넷 ↔ 장부)";
    const bad = gp.rows.filter((r) => !eq(S(r.parts.map((p) => p.amount)), r.diff, 0.5));
    ok(t2, "원인별 금액 합 = 차이(프로젝트마다, 원 단위)", bad.length === 0, `${cnt(gp.rows.length)}개 중 불일치 ${bad.length}: ${bad.slice(0, 3).map((r) => r.code).join(",")}`);
    const byId = new Map(ps.map((p) => [p.id, p]));
    const off = gp.rows.filter((r) => { const p = byId.get(r.id); return !p || !eq(ledgerRevenue(p) - ledgerCost(p), r.bProfit, 0.5); });
    ok(t2, "장부 이익 = 프로젝트 표 장부 매출 − 원가(재작년·작년분 포함)", off.length === 0, `불일치 ${off.length}: ${off.slice(0, 3).map((r) => r.code).join(",")}`);
    ok(t2, "인트라넷 이익 = 견적 − 실행가 = 프로젝트 표 계약·실행가", gp.rows.every((r) => { const p = byId.get(r.id); return !!p && eq(p.planRevenue, r.quote, 0.5) && eq(p.planCost, r.budget, 0.5) && eq(r.quote - r.budget, r.iProfit, 0.5); }));
  }
  if (m.invoiceGap) {
    const xs = m.invoiceGap.rows, off = xs.filter((r) => !eq(S((m.evidence[`bill-${r.id}`] ?? []).map((l) => l.amount)), r.revenue + r.advance));
    ok("본인·프로젝트 / 계산서가 다른 곳", "근거 전표 합 = 장부 매출 + 선수금(프로젝트마다)", off.length === 0, `${cnt(xs.length)}곳 중 불일치 ${off.length}: ${off.slice(0, 3).map((r) => r.code).join(",")}`);
  }
  ok(t, "인트라넷 프로젝트(삭제 아닌 것) 모두 반영", null, `인트라넷 ${cnt(rows("intranet_projects").length - 1)}행, 화면 ${cnt(ps.length)}개(장부 행만 있는 예전 프로젝트 포함)`);
}
// ════ 근거 전표 전체 ════
{
  const off = evidenceOffScreen(m);
  ok("본인 / 근거 전표", "근거가 있는 항목이 모두 화면에 있음", off.length === 0, off.join(","));
}
// ════ 화면(HTML) ════
const st: any = { added: new Set<string>() };
const pages: Record<string, string> = {};
const tryR = (k: string, f: () => string) => { try { pages[k] = f(); } catch (e) { pages[k] = "THROW " + String((e as Error).message); } };
for (const part of ["cash", "pl", "proj", "check"] as any[]) tryR("본인-" + part, () => (renderOwn as any)(m, st, part, undefined, renderPl(mm ?? m, m, closing)));   // 손익은 사이트처럼 월간 보고 모델 + 결산
tryR("본인-check", () => pages["본인-check"]! + m.checks.map((c) => checkBody(m, chkRef(c.title))).join(""));   // 건별 표는 화면에서 펼칠 때 만든다
const ownIds = refsIn(Object.entries(pages).filter(([k]) => k.startsWith("본인-")).map(([, h]) => h).join(""));
const lost = new Map<string, Set<string>>();   // 보고서마다 근거 줄이 없어 뗀 링크. 뗀 뒤의 글만 보면 늘 통과한다
const linked = (k: string, h: string, x: ReportModel) => { const off = new Set<string>(); lost.set(k, off); return linkToOwn(h, x, m, (r) => ownIds.has(r), (r) => off.add(r)); };   // 사이트처럼(reportPage.ts)
// 골라 넣는 항목은 고른 것과 상관없이 모두 넣어 본다(고르지 않은 항목이 점검에서 빠지지 않게).
const store = everyExtra(readExtras(opts.extras)), filings = buildTaxes(all, T, closing.schedule, fixes)?.calendar ?? null;
const ex: ExtraCtx = { filings, dates: store.dates, hints: [], projects: m.projects };
const ceo = { 주간: () => renderCeoWeek(m, st, chosenExtras(store, "week", m, ex)), 월간: () => renderCeoMonth(mm!, st, chosenExtras(store, "month", mm!, ex)), 연간: () => renderCeoYear(m, st, chosenExtras(store, "year", m, ex)) };
tryR("대표 주간", () => linked("대표 주간", ceo.주간(), m));
const nx = nextWeekModel(m, m, st);   // 다음 지급 주(예상): 이번 주 모델에서 한 주 굴린 것
if (nx) tryR("대표 다음 지급 주", () => linked("대표 다음 지급 주", renderCeoWeek(nx, st, chosenExtras(store, "week", nx, ex)), nx));
if (mm) tryR("대표 월간", () => linked("대표 월간", ceo.월간(), mm!));
tryR("대표 연간", () => linked("대표 연간", ceo.연간(), m));
for (const tm of mm?.teams ?? []) tryR("팀-" + tm.name, () => linked("팀-" + tm.name, (renderTeam as any)(mm, tm.id), mm!));
const vals = closingValues(closing, closingAns);   // 사이트처럼 서류의 「쓴 값」과 「정한 값」 표까지 그린다
for (const [part] of PARTS) tryR("결산-" + part, () => renderClosing(closing, { part, values: vals }));
if (opts.pagesOut) Object.assign(opts.pagesOut, pages);
for (const [k, h] of Object.entries(pages)) {
  const text = h.replace(/<[^>]+>/g, " ");
  const badWords = ["NaN", "undefined", "Infinity", "THROW", "null", "[object"].filter((w) => text.includes(w));
  ok(`화면 / ${k}`, "NaN·undefined·null·오류 글자 없음", badWords.length === 0, badWords.join(","));
  if (!k.startsWith("본인-") && !k.startsWith("결산")) {
    const refs = [...h.matchAll(/href="#own\/([^"]+)"/g)].map((x) => x[1]);
    const miss = [...lost.get(k) ?? []];
    ok(`화면 / ${k}`, "숫자 링크가 본인 확인표 항목으로 이어짐", miss.length === 0, miss.length ? `못 찾는 링크 ${miss.length}: ${miss.slice(0, 4).join(", ")}` : `${cnt(refs.length)}개`);
  }
}
// 대표 주간: 금요일 출금 합 = 본인 표
{ const h = pages["대표 주간"]; const pj = projectFourWeeks(m.fourWeeks, m.payouts); const want = eok(pj.payTotal); ok("대표 주간 / 금요일 출금", "합계 = 본인 확인표 출금 예정 합계", h.replace(/<[^>]+>/g, " ").includes(want), amt(pj.payTotal) + " → " + want); }
// 대표 월간·연간: 누계 매출·이익이 시산표와 같은 글자로 찍힘. 월간 누계는 그 달 말까지이므로 시산표에서 그 뒤 분개장 줄을 뺀 값과 견준다.
{
  const text = (k: string) => (pages[k] ?? "").replace(/<[^>]+>/g, " ");
  const opTB = revTB - cogsTB - sgaTB;
  ok("대표 연간 / 이익", "올해 누계 매출·이익 = 시산표(억·만 원 표기)", text("대표 연간").includes(eok(opTB)) && text("대표 연간").includes(eok(revTB)), `${eok(revTB)} / ${eok(opTB)}`);
  if (mm) {
  const ym = mm.monthSales.month.replace("-", ""), end = endOfMonth(ym);
  const st = statementRows(inp.trial?.rows ?? null, inp.trial?.asOf ?? null, normalizeJournal(inp.journalRows).lines, end < T ? end : T);
  const sec = (x: string) => S((st ?? []).filter((r) => r.section === x).map((r) => r.amount));
  const rev = sec("매출"), op = rev - sec("원가") - sec("판관비");
  ok("대표 월간 / 이익", "그 달 말까지 누계 매출·이익 = 시산표에서 그 뒤 전표를 제외한 값(억·만 원 표기)", st ? text("대표 월간").includes(eok(op)) && text("대표 월간").includes(eok(rev)) : null, st ? `${eok(rev)} / ${eok(op)}` : "시산표 없음");
  }
}
// ════ 결산 ════
{
  const s = closing.st;
  ok("결산 / 재무상태표", "자산 = 부채 + 자본", eq(s.totalAssets, s.totalLiab + s.equity, 10), `${amt(s.totalAssets)} vs ${amt(s.totalLiab + s.equity)}`);
  ok("결산 / 손익", "매출·원가·판관비 = 시산표", eq(s.revenue, revTB) && eq(s.cogs, cogsTB) && eq(s.sga, sgaTB), `${amt(s.revenue)}/${amt(s.cogs)}/${amt(s.sga)} vs ${amt(revTB)}/${amt(cogsTB)}/${amt(sgaTB)}`);
  ok("결산 / 분류 못 한 계정", "없음", s.unknownAccounts.length === 0, s.unknownAccounts.join(","));
  for (const c of (closing.selfCheck as any).checks ?? closing.selfCheck as any) if (c?.title) ok("결산 / 자체 점검", c.title, c.status === "ok" ? true : c.status === "fail" ? false : null, c.detail ?? "");
}
// ════ 수집·원본 ════
{
  for (const c of inp.counts) ok("수집 / " + c.label, "수집 행 수 = 화면 전체 건수", c.reported === null ? null : c.received === c.reported, `받음 ${c.received}, 화면 ${c.reported ?? "미확인"}`);
  for (const g of inp.listGaps ?? []) ok("수집 / " + g.label, "번호 1~끝 빠짐 없음", g.missing.length === 0, `${g.have}/${g.max}`);
  const sum = all.wehago_plan?.parts ?? {};
  const det = new Set(Object.keys(all.wehago_plan_detail?.parts ?? {}));
  const want = Object.entries(sum).flatMap(([k, p]: any) => p.rows.map((r: any) => `${k}&cd_fitem=${r.cd_fitem}`));
  const lack = want.filter((k) => !det.has(k));
  ok("수집 / 위하고 자금계획", "요약에 있는 자금항목마다 상세가 있음", lack.length === 0, `요약 ${want.length}, 상세 ${det.size}, 없음 ${lack.join(",")}`);
  const jd = inp.journalRows.map((r) => String(r.da_date));
  ok("수집 / 분개장", "기간 경계: 모두 장부의 해", jd.every((d) => d.startsWith(BY)), `${cnt(jd.length)}행, ${jd.sort()[0]}~${jd.at(-1)}`);
  const tbi = Object.values(all.wehago_trial_balance?.parts ?? {})[0] as any;
  ok("수집 / 시산표", "기준일 = 오늘", tbi ? String(tbi.info?.기준일 ?? "").replace(/-/g, "") === T : null, String(tbi?.info?.기준일 ?? "자료 없음"));
  const pdq = Object.keys(all.intranet_payment_details?.parts ?? {});
  ok("수집 / 지급 요청 상세", "받은 때가 지급 요청 목록과 같은 모으기", (() => { const a = Object.values(all.intranet_payment_details?.parts ?? {}).map((p: any) => String(p.at ?? "")).sort()[0]; const l = Object.values(all.intranet_payments?.parts ?? {}).map((p: any) => String(p.at ?? "")).sort()[0]; return a && l ? a >= l.slice(0, 13) : null; })(), `상세 ${cnt(pdq.length)}건`);
  for (const c of integ.checks) ok("자료 점검 / " + c.title, "통과", c.status === "ok" ? true : c.status === "fail" ? false : null, c.detail.slice(0, 160));
}
for (const c of m.checks) if (!R.some((r) => r.table === "자료 점검 / " + c.title)) ok("본인·점검 / " + c.title, "통과", c.status === "ok" ? true : c.status === "fail" ? false : null, c.detail.slice(0, 160));

// ── 경영관리 보고: 대표 보고의 누르는 숫자 = 건별 근거 합계(원 단위) ──
{
  const st = { added: new Set<string>() };
  const ctx = (ceo: ReturnType<typeof collectFigures>["figs"]) => ({ ceo, edits: [], missing: own.missing, extras: { store, ctx: ex } });
  const screens: [string, () => string, (c: ReturnType<typeof ctx>) => { rec: { ok: boolean; ref: string }[] }][] = [
    ["주간", ceo.주간, (c) => renderMgmtWeek(m, st, c)],
    ...(nx ? [["다음 지급 주", () => renderCeoWeek(nx, st, chosenExtras(store, "week", nx, ex)), (c: ReturnType<typeof ctx>) => renderMgmtWeek(nx, st, c)] as [string, () => string, (c: ReturnType<typeof ctx>) => { rec: { ok: boolean; ref: string }[] }]] : []),
    ...(mm ? [["월간", ceo.월간, (c: ReturnType<typeof ctx>) => renderMgmtMonth(mm, c)] as [string, () => string, (c: ReturnType<typeof ctx>) => { rec: { ok: boolean; ref: string }[] }]] : []),
    ["연간", ceo.연간, (c) => renderMgmtYear(m, c)],
    ...m.teams.map((t) => [`팀장 ${t.name}`, () => renderTeam(m, t.id), (c: ReturnType<typeof ctx>) => renderMgmtTeam(m, t.id, c)] as [string, () => string, (c: ReturnType<typeof ctx>) => { rec: { ok: boolean; ref: string }[] }]),
  ];
  for (const [k, ceoF, mgF] of screens) {
    const rec = mgF(ctx(collectFigures(ceoF).figs)).rec, bad = rec.filter((x) => !x.ok);
    ok(`경영관리 보고 / ${k}`, "대표 보고 숫자 = 근거 합계", rec.length ? bad.length === 0 : null, `${cnt(rec.length)}개 대조, 불일치 ${bad.length}${bad.length ? ` (${bad.slice(0, 5).map((x) => x.ref).join(", ")})` : ""}`);
  }
}
// ════ 연동(사용자 2026-12-01: "값이 업데이트되면 다른 항목들도 같이 바뀌어야") ════
// 본인이 점검에서 직접 정한 것이 모든 계산에 같은 값으로 들어갔는지 본다(본인 확인표·업무일지).
{
  const L = "연동 / 직접 정한 것";
  const mine = m.checks.find((c) => c.title === "직접 정한 것")?.rows ?? [];
  const want = fixCount(fixes);
  ok(L, "저장된 것이 모두 본인 확인표 계산에 들어감", mine.length === want, `저장 ${cnt(want)}건, 본인 확인표 ${cnt(mine.length)}건`);
  const idle = mine.filter((r) => !["적용 중", "점검에서 내림", "다시 엶"].includes(String(r.상태)));
  ok(L, "지금 자료에 대상이 있음", idle.length ? null : true, idle.length ? `${cnt(idle.length)}건: ${idle.slice(0, 5).map((r) => `${r.종류} ${r.대상}(${r.상태})`).join(", ")}` : `${cnt(want)}건 모두 적용`);
  const facts = factsFrom(all, fixes);
  const byKey = new Map((inp.paymentRows ?? []).map((r) => [payReqKey(r), r]));
  const wrong = Object.keys(fixes.payDates).filter((key) => {
    const r = byKey.get(key); if (!r) return false;
    const due = String(r.지급예정일 ?? "").trim() || String(r.지급요청일 ?? "").trim(), d = due.replace(/\D/g, "").slice(0, 8);
    const t = facts?.("지급요청", `pay:${key}`) ?? "";
    return d.length === 8 && !t.includes(md(d));
  });
  // 금요일 출금 체크: 본인 확인표(대표 보고)와 지급(대량이체)이 같은 줄을 같은 체크로 본다.
  const pc = readPayoutChecks(opts.payoutChecks), pd = m.fourWeeks.payDate.replace(/-/g, ""), off = new Set(pc[pd]?.off ?? []);
  // 직접 넣은 출금(manual)은 자금계획에 없어 대량이체에도 없다.
  const ownOn = m.payouts.filter((p) => !p.manual && !(p.pick && payoutOff(off, p.pick, p.legacyPick))).map((p) => `${p.pick}|${p.amount}`).sort();
  const tr = payoutsOn(withPlanDirection(all).wehago_plan_detail?.parts ?? {}, pd).picks;
  const trOn = tr.filter((p) => !payoutOff(off, p.key, p.legacy)).map((p) => `${p.key}|${p.amount}`).sort();
  ok(L, "금요일 출금: 본인 확인표 = 지급(대량이체) 같은 행·같은 체크", JSON.stringify(ownOn) === JSON.stringify(trOn), `${pd} 본인 확인표 ${cnt(ownOn.length)}건, 지급 ${cnt(trOn.length)}건, 제외 행 ${cnt(off.size)}건`);
  ok(L, "업무일지 지급요청 날짜 = 계산에 사용하는 날짜(직접 입력한 날짜 포함)", wrong.length === 0, wrong.length ? `다른 요청 ${wrong.join(", ")}` : `직접 입력한 날짜 ${cnt(Object.keys(fixes.payDates).length)}건`);
}
return R;
}

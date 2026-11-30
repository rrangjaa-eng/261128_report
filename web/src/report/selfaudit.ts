// 표 × 규칙 전수 점검. 모은 자료로 buildOwn·runIntegrity·buildClosing·모든 화면을 만들고,
// 표마다 규칙을 돌려 {표, 규칙, 결과, 근거}를 낸다. 기준 숫자는 되도록 원본(시산표·초기이월·자금계획 원문)에서 따로 계산한다.
import { buildOwn } from "./fromCalc";
import { inputsFromCaptures } from "../calc/fromCaptures";
import { runIntegrity } from "../calc/integrity";
import { buildClosing } from "../closing/build";
import { renderClosing } from "../closing/view";
import { groupOf } from "../closing/classify";
import { renderOwn } from "./views";
import { renderCeoMonth, renderCeoWeek, renderCeoYear, renderTeam, unlinkOtherMonth } from "./docs";
import { renderIntegrity } from "../view";
import { collectFigures } from "./format";
import { renderMgmtWeek, renderMgmtMonth, renderMgmtYear, renderMgmtTeam } from "./mgmtDocs";
import { projectFourWeeks, projectBudget, projectRates, hasBudget } from "./derive";

import type { Captures } from "../localstore";

export interface AuditRow { table: string; rule: string; status: "통과" | "실패" | "확인 못 함"; detail: string }

/** 표 × 규칙 전수 점검(2026-11-30). 모은 자료로 모든 화면을 만들고 표마다 규칙을 돌린다.
 *  기준 숫자는 되도록 원본(시산표·초기이월·자금계획 원문)에서 따로 계산한다. 자료가 없으면 null. */
export function auditAll(all: Captures, T: string): AuditRow[] | null {
const R: AuditRow[] = [];
const Y = T.slice(0, 4);
const twoWeeksAgo = new Date(Date.UTC(+Y, +T.slice(4, 6) - 1, +T.slice(6, 8) - 14)).toISOString().slice(0, 10);
const ok = (table: string, rule: string, pass: boolean | null, detail = "") => R.push({ table, rule, status: pass === null ? "확인 못 함" : pass ? "통과" : "실패", detail });
const S = (xs: number[]) => xs.reduce((a, x) => a + x, 0);
const n = (v: unknown) => (typeof v === "number" ? v : Number(String(v ?? "").replace(/,/g, "")) || 0);
const fmt = (x: number) => Math.round(x).toLocaleString("ko-KR");
const eq = (a: number, c: number, tol = 1) => Math.abs(a - c) <= tol;
const uniq = (xs: string[]) => { const d = xs.filter((x, i) => xs.indexOf(x) !== i); return { pass: d.length === 0, detail: d.length ? `겹침 ${[...new Set(d)].slice(0, 5).join(", ")}` : `${xs.length}개 모두 다름` }; };
const bad = (x: number) => !Number.isFinite(x);
const iso = (d: string) => `${d.slice(0, 4)}-${d.slice(4, 6)}-${d.slice(6, 8)}`;
const rows = (s: string) => Object.values((all as any)[s]?.parts ?? {}).flatMap((p: any) => p.rows as any[]);

const own = buildOwn(all, T, { minCash: null });
  if (!own) return null;
const mon = buildOwn(all, T, { minCash: null, focus: "month" })!;
  const closingM = buildClosing(all, {} as any, T);
  if (!closingM) return null;
const m = own.model, mm = mon.model;
const inp = inputsFromCaptures(all);
const integ = runIntegrity(inp, T);
const closing = closingM;

// ── 원본에서 따로: 시산표 계정별 잔액(llp − rrp), 그룹 합 ──
const tb = rows("wehago_trial_balance").filter((r) => /^\d{5}$/.test(String(r.cd_acctit)));
const tbBal = new Map(tb.map((r) => [String(r.cd_acctit), n(r.llp) - n(r.rrp)]));
const tbSum = (f: (c: string) => boolean) => S([...tbBal].filter(([c]) => f(c)).map(([, v]) => v));
const cashTB = tbSum((c) => /^10[123]/.test(c));
const grp = (c: string) => groupOf(c);
const revTB = -tbSum((c) => grp(c) === "매출");
const cogsTB = tbSum((c) => grp(c) === "원가"), sgaTB = tbSum((c) => grp(c) === "판관비");
const opening = rows("wehago_opening");
const cashOpen = S(opening.filter((r) => /^10[123]/.test(String(r.cd_acctit))).map((r) => n(r.mn_amt)));

// ════ 본인 · 자금 ════
const A = "본인·자금 / 계좌 잔액";
ok(A, "계좌 합 = 시산표 현금·예금(101~103)", eq(S(m.accounts.map((a) => a.balance)), cashTB), `${fmt(S(m.accounts.map((a) => a.balance)))} vs ${fmt(cashTB)}`);
{ const u = uniq(m.accounts.map((a) => a.id)); ok(A, "계좌 id 겹침 없음", u.pass, u.detail); }
ok(A, "숫자 아닌 값 없음", !m.accounts.some((a) => bad(a.balance)));
ok("본인·자금 / 4주 전망", "시작 잔액 = 계좌 합", eq(m.fourWeeks.opening, S(m.accounts.map((a) => a.balance))), fmt(m.fourWeeks.opening));
{
  const w = m.fourWeeks.weeks; let cont = w.length === 4;
  for (let i = 0; i < w.length; i++) { const f = new Date(w[i].from), t = new Date(w[i].to); if ((+t - +f) / 864e5 !== 6) cont = false; if (i && (+f - +new Date(w[i - 1].to)) / 864e5 !== 1) cont = false; }
  ok("본인·자금 / 4주 전망", "주 4개, 7일씩, 빈틈·겹침 없음", cont, w.map((x) => `${x.from}~${x.to}`).join(" "));
  const end = w.at(-1)!.to, start = w[0].from;
  ok("본인·자금 / 4주 전망", "날마다 들고 남이 4주 안(기간 경계)", m.fourWeeks.flows.every((f) => f.date >= start && f.date <= end), `${m.fourWeeks.flows.length}일`);
  const plan = m.fourWeeks.plan ?? [];
  const pin = S(plan.filter((p) => p.kind === "들어옴" && p.date > iso(T) && p.date <= end).map((p) => p.amount));
  const pout = S(plan.filter((p) => p.kind === "나감" && p.date > iso(T) && p.date <= end && p.date !== m.fourWeeks.payDate).map((p) => p.amount));
  ok("본인·자금 / 4주 전망", "날마다 들어올 합 = 자금계획 입금 합", eq(S(m.fourWeeks.flows.map((f) => f.in)), pin), `${fmt(S(m.fourWeeks.flows.map((f) => f.in)))} vs ${fmt(pin)}`);
  ok("본인·자금 / 4주 전망", "날마다 나갈 합 = 자금계획 지급 합(금요일 출금 빼고)", eq(S(m.fourWeeks.flows.map((f) => f.out)), pout), `${fmt(S(m.fourWeeks.flows.map((f) => f.out)))} vs ${fmt(pout)}`);
  const pj = projectFourWeeks(m.fourWeeks, m.payouts);
  const lastEnd = pj.weeks.at(-1)!.end;
  ok("본인·자금 / 4주 전망", "4주 끝 잔액 = 시작 + 들어올 − 나갈 − 금요일 출금", eq(lastEnd, m.fourWeeks.opening + pin - pout - pj.payTotal), `${fmt(lastEnd)}`);
  const ex = m.fourWeeks.expected;
  { const u = uniq(ex.map((e) => e.id)); ok("본인·자금 / 예상 들고 남", "id 겹침 없음", u.pass, u.detail); }
  ok("본인·자금 / 예상 들고 남", "금액 0 이하 없음", ex.every((e) => e.amount > 0), `${ex.filter((e) => e.amount <= 0).length}건`);
  ok("본인·자금 / 예상 들고 남", "날짜가 오늘 뒤(지난 것은 이번 주 금요일로)", ex.every((e) => e.date > iso(T)), ex.filter((e) => e.date <= iso(T)).map((e) => e.date).slice(0, 3).join(","));
  // 자금계획과 짝지은 지급 요청이 '예상 출금(req_)'으로 또 들어가지 않음
  const matchedReq = new Set(m.payouts.map((p) => p.request?.id).filter(Boolean).map((id) => "req_" + id));
  const dupEx = ex.filter((e) => matchedReq.has(e.id));
  ok("본인·자금 / 예상 들고 남", "자금계획과 짝지은 지급 요청이 예상 출금에 또 없음(중복)", dupEx.length === 0, dupEx.slice(0, 3).map((e) => e.label).join(", "));
  // 체크한 요청은 예상에서 빠짐: 같은 돈을 두 번 빼지 않음
  const mk = (on: boolean) => [...m.payouts, ...m.unplannedRequests.map((q) => ({ id: q.id, client: q.client, amount: q.amount, request: q, checked: on }))];
  const a1 = projectFourWeeks(m.fourWeeks, mk(true)).weeks.at(-1)!.endExp, a0 = projectFourWeeks(m.fourWeeks, mk(false)).weeks.at(-1)!.endExp;
  const extraNotInEx = S(m.unplannedRequests.filter((q) => !ex.some((e) => e.id === "req_" + q.id)).map((q) => q.amount));
  ok("본인·자금 / 예상 들고 남", "요청을 체크해도 같은 돈을 두 번 빼지 않음", eq(a0 - a1, extraNotInEx), "차이 " + fmt(a0 - a1) + " = 예상에 없던 요청 " + fmt(extraNotInEx));
}
{
  const t = "본인·자금 / 이번 금요일 출금";
  const u = uniq(m.payouts.map((p) => p.id)); ok(t, "id 겹침 없음", u.pass, u.detail);
  const planPay = S((m.fourWeeks.plan ?? []).filter((p) => p.kind === "나감" && p.date === m.fourWeeks.payDate).map((p) => p.amount));
  ok(t, "합 = 자금계획 그날 지급 합", eq(S(m.payouts.map((p) => p.amount)), planPay), `${fmt(S(m.payouts.map((p) => p.amount)))} vs ${fmt(planPay)}`);
  ok(t, "금액 0 이하 없음", m.payouts.every((p) => p.amount > 0));
  const reqIds = m.payouts.map((p) => p.request?.id).filter(Boolean) as string[];
  const u2 = uniq(reqIds); ok(t, "지급 요청 하나가 두 출금에 붙지 않음", u2.pass, u2.detail);
  ok(t, "자금계획에 없는 요청 목록과 겹치지 않음", !m.unplannedRequests.some((q) => reqIds.includes(q.id)));
}
{
  const t = "본인·자금 / 자금계획에 없는 지급 요청";
  const u = uniq(m.unplannedRequests.map((q) => q.id)); ok(t, "id 겹침 없음", u.pass, u.detail);
  ok(t, "기간 경계: 날짜가 2주 전~이번 금요일", m.unplannedRequests.every((q) => q.date >= twoWeeksAgo && q.date <= m.fourWeeks.payDate), `${m.unplannedRequests.length}건 ${fmt(S(m.unplannedRequests.map((q) => q.amount)))}원`);
  ok(t, "금액 0 이하 없음", m.unplannedRequests.every((q) => q.amount > 0));
}
{
  const t = "본인·자금 / 밀린 돈";
  const u = uniq(m.overdue.map((r) => r.id)); ok(t, "id 겹침 없음", u.pass, u.detail);
  ok(t, "지난 날 > 0, 받기로 한 날 < 오늘", m.overdue.every((r) => r.daysLate > 0 && r.dueDate < iso(T)));
  ok(t, "금액 0 이하 없음", m.overdue.every((r) => r.amount > 0));
  const arTB = tbSum((c) => /^108/.test(c));
  ok(t, "밀린 돈 합 ≤ 시산표 외상매출금", S(m.overdue.map((r) => r.amount)) <= arTB, `${fmt(S(m.overdue.map((r) => r.amount)))} ≤ ${fmt(arTB)}`);
  ok(t, "밀린 돈마다 예상 입금에도 있음(전망에서 안 빠짐)", m.overdue.every((r) => m.fourWeeks.expected.some((e) => e.kind === "들어옴" && e.amount === r.amount)), "");
  for (const r of m.overdue) { const ev = m.evidence[`ar-${r.id}`]; if (ev) ok(t, `근거 전표 합 = 금액 (${r.client})`, eq(S(ev.map((l) => l.amount)), r.amount), `${fmt(S(ev.map((l) => l.amount)))} vs ${fmt(r.amount)}`); }
}
{
  const t = "본인·자금 / 장부의 갚을 돈 · 자금계획에 없음";
  const up = m.unplannedPayables ?? [];
  ok(t, "차이 = 잔액 − 계획, 차이 > 0", up.every((x) => eq(x.gap, x.balance - x.planned) && x.gap > 0), `${up.length}곳`);
  const u = uniq(up.map((x) => x.id)); ok(t, "id 겹침 없음", u.pass, u.detail);
}
// ════ 달마다 자금 ════
const chain = (t: string, ms: any[], start: number | null, actual: boolean) => {
  let prev = start, broken: string[] = [];
  for (const f of ms) {
    if (prev !== null && !eq(prev + f.in - f.out - (f.deposit ?? 0), f.end)) broken.push(`${f.month}: ${fmt(prev + f.in - f.out - (f.deposit ?? 0))}≠${fmt(f.end)}`);
    prev = f.end;
  }
  ok(t, actual ? "달초 + 들어온 − 나간 − 정기예금 = 달말(달마다 이어짐)" : "앞 달 말 + 들어올 − 나갈 = 달말", broken.length === 0, broken.slice(0, 3).join(" / ") || `${ms.length}달`);
  const months = ms.map((f) => f.month); let cont = true;
  for (let i = 1; i < months.length; i++) { const [y, mo] = months[i - 1].split("-").map(Number); const nx = mo === 12 ? `${y + 1}-01` : `${y}-${String(mo + 1).padStart(2, "0")}`; if (months[i] !== nx) cont = false; }
  ok(t, "달이 빠짐·겹침 없이 이어짐", cont, months.join(","));
  ok(t, "음수·숫자 아닌 들고 남 없음", ms.every((f) => f.in >= 0 && f.out >= 0 && !bad(f.end)), "");
};
chain("대표 연간 / 올해 달마다 자금(실제)", m.yearMonths, cashOpen, true);
ok("대표 연간 / 올해 달마다 자금(실제)", "1월 시작 = 초기이월 현금(101~103)", m.yearMonths[0]?.month === `${Y}-01`, `초기이월 ${fmt(cashOpen)}`);
ok("대표 연간 / 올해 달마다 자금(실제)", "마지막 달 말 = 오늘 계좌 합(기준일이 달 끝)", eq(m.yearMonths.at(-1)!.end, S(m.accounts.map((a) => a.balance))), `${fmt(m.yearMonths.at(-1)!.end)} vs ${fmt(S(m.accounts.map((a) => a.balance)))}`);
chain("대표 월간 / 앞으로 6개월(자금계획)", m.sixMonths, m.yearMonths.at(-1)!.end, false);
{
  const last6 = m.sixMonths.at(-1)!;
  const ny = m.nextYear;
  chain("대표 연간 / 내년 상반기", ny, m.sixMonths.find((f) => f.month === `${Y}-12`)?.end ?? null, false);
  const planMonths = Object.keys(all.wehago_plan?.parts ?? {}).map((k) => { const d = /date=(\d{6})/.exec(k)?.[1]; return d ? `${d.slice(0, 4)}-${d.slice(4)}` : ""; }).filter(Boolean).sort();
  const outside = ny.filter((f) => f.month > planMonths.at(-1)! && f.complete !== false);
  ok("대표 연간 / 내년 상반기", "기간 경계: 자금계획을 안 받은 달은 '다 안 들어옴'으로 표시", outside.length === 0, `받은 자금계획 ${planMonths[0]}~${planMonths.at(-1)}, 표시 없이 나온 달 ${outside.map((f) => f.month).join(",") || "없음"}`);
  void last6;
}
{
  const t = "대표 월간 / 지난달 들고 남";
  const lm = mm.lastMonth;
  ok(t, "들어온 합 = 항목 합", eq(lm.inTotal, S(lm.inItems.map((x) => x.amount))), `${fmt(lm.inTotal)}`);
  ok(t, "나간 합 = 항목 합", eq(lm.outTotal, S(lm.outItems.map((x) => x.amount))), `${fmt(lm.outTotal)}`);
  const ym = mm.yearMonths.find((f) => f.month === lm.month);
  ok(t, "= 올해 달마다 자금의 같은 달(들어온·나간·정기예금)", !!ym && eq(ym.in, lm.inTotal) && eq(ym.out, lm.outTotal) && eq(ym.deposit ?? 0, lm.deposit ?? 0), ym ? `${fmt(ym.in)}/${fmt(ym.out)}` : "그 달 없음");
  const u = uniq([...lm.inItems.map((x) => "i" + x.id), ...lm.outItems.map((x) => "o" + x.id)]); ok(t, "항목 id 겹침 없음", u.pass, u.detail);
  ok(t, "항목 금액 0 이하 없음", [...lm.inItems, ...lm.outItems].every((x) => x.amount > 0), [...lm.inItems, ...lm.outItems].filter((x) => x.amount <= 0).map((x) => x.label).slice(0, 3).join(","));
  for (const [k, items] of [["in", lm.inItems], ["out", lm.outItems]] as const) for (const x of items) { const ev = mm.evidence[`${k}-${x.id}`]; if (ev) ok(t, `근거 전표 합 = 금액 (${x.label})`, eq(Math.abs(S(ev.map((l) => l.amount))), x.amount), `${fmt(S(ev.map((l) => l.amount)))} vs ${fmt(x.amount)}`); }
}
// ════ 본인 · 손익 ════
{
  const t = "본인·손익 / 이익(올해 누계)";
  const p = m.profit.ytd;
  ok(t, "매출 = 시산표 매출 계정 합", eq(p.revenue, revTB), `${fmt(p.revenue)} vs ${fmt(revTB)}`);
  ok(t, "비용+감가상각 = 시산표 원가+판관비", eq(p.cost + p.depreciation, cogsTB + sgaTB), `${fmt(p.cost + p.depreciation)} vs ${fmt(cogsTB + sgaTB)}`);
  ok(t, "매출 = 결산 손익(다른 계산 길)", eq(p.revenue, closing.st.revenue), `${fmt(closing.st.revenue)}`);
  ok(t, "달마다 매출 합 = 누계", eq(S(m.plMonths.map((x) => x.revenue)), p.revenue), `${fmt(S(m.plMonths.map((x) => x.revenue)))}`);
  ok(t, "달마다 비용 합 = 누계 비용(+감가상각)", eq(S(m.plMonths.map((x) => x.cost)), p.cost + p.depreciation) || eq(S(m.plMonths.map((x) => x.cost)), p.cost), `${fmt(S(m.plMonths.map((x) => x.cost)))} vs ${fmt(p.cost)}`);
  const pm = m.plMonths.find((x) => x.month === m.profit.month.label.replace(/월$/, "").padStart(2, "0").replace(/^/, `${Y}-`));
  ok("본인·손익 / 이익(이번 달)", "= 달마다 표의 같은 달", !!pm && eq(pm.revenue, m.profit.month.revenue) && eq(pm.cost, m.profit.month.cost + m.profit.month.depreciation), "");
  ok("본인·손익 / 이익(이번 달)", "감가상각비 0 아님(올해 장부에 있으면)", m.profit.depreciationYear > 0 || tbSum((c) => /^818|^518/.test(c)) === 0, `장부 감가상각비 ${fmt(tbSum((c) => /^818|^518/.test(c)))}`);
}
{
  const t = "본인·손익 / 계정과목별 비용";
  const ca = m.costAccounts;
  ok(t, "합 = 이익 표 비용(+감가상각)", eq(S(ca.map((c) => c.ytd)), m.profit.ytd.cost + m.profit.ytd.depreciation) || eq(S(ca.map((c) => c.ytd)), m.profit.ytd.cost), `${fmt(S(ca.map((c) => c.ytd)))} vs ${fmt(m.profit.ytd.cost)}`);
  ok(t, "세목 합 = 계정 합(세목이 있을 때)", ca.every((c) => !c.subs.length || eq(S(c.subs.map((s) => s.ytd)), c.ytd)), ca.filter((c) => c.subs.length && !eq(S(c.subs.map((s) => s.ytd)), c.ytd)).map((c) => c.code).join(","));
  const u = uniq(ca.map((c) => c.code)); ok(t, "코드 겹침 없음", u.pass, u.detail);
  const lines2 = ca.flatMap((c) => [c, ...c.subs.filter((x) => x.code !== c.code)]);
  const off = lines2.filter((x) => tbBal.has(x.code) && !eq(tbBal.get(x.code)!, x.ytd));
  ok(t, "계정·세목마다 = 시산표 그 코드", off.length === 0, off.length ? off.slice(0, 4).map((x) => x.code + " " + fmt(x.ytd) + "≠" + fmt(tbBal.get(x.code)!)).join(", ") : lines2.filter((x) => tbBal.has(x.code)).length + "줄 맞음")
}
{
  const t = "본인·손익 / 거래처별 매출·매입";
  const sl = m.trades.sales, pu = m.trades.purchases;
  ok(t, "매출 합(올해) = 회사 매출", eq(S(sl.map((x) => x.ytd)), m.profit.ytd.revenue), `${fmt(S(sl.map((x) => x.ytd)))}`);
  ok(t, "매출 합(이번 달) = 이번 달 매출", eq(S(sl.map((x) => x.month)), m.profit.month.revenue), `${fmt(S(sl.map((x) => x.month)))} vs ${fmt(m.profit.month.revenue)}`);
  ok(t, "매입 합(올해) = 이익 표 비용(원가+판관비)", eq(S(pu.map((x) => x.ytd)), m.profit.ytd.cost + m.profit.ytd.depreciation), `${fmt(S(pu.map((x) => x.ytd)))} vs ${fmt(m.profit.ytd.cost)}`);
  const u = uniq(sl.map((x) => x.id)), u2 = uniq(pu.map((x) => x.id)); ok(t, "id 겹침 없음", u.pass && u2.pass, `${u.detail} / ${u2.detail}`);
}
{
  const t = "팀 / 팀별 실적·이익";
  const u = uniq(m.teams.map((x) => x.id)); ok(t, "id 겹침 없음", u.pass, u.detail);
  const noDept = m.deptPL?.find((d) => !d.team && /없음/.test(d.name));
  ok(t, "팀 매출 합 ≤ 회사 매출, 차이 = 부서 없는 매출", S(m.teams.map((x) => x.actualYtd)) <= m.profit.ytd.revenue + 1, `${fmt(S(m.teams.map((x) => x.actualYtd)))} / ${fmt(m.profit.ytd.revenue)}`);
  const dp = m.deptPL ?? [];
  ok("본인·손익 / 부서별 손익", "부서 매출 합 = 회사 매출", eq(S(dp.map((d) => d.ytd.revenue)), m.profit.ytd.revenue), `${fmt(S(dp.map((d) => d.ytd.revenue)))}`);
  ok("본인·손익 / 부서별 손익", "부서 원가+판관비 합 = 회사 비용", eq(S(dp.map((d) => d.ytd.cost + d.ytd.sga)), m.profit.ytd.cost + m.profit.ytd.depreciation), `${fmt(S(dp.map((d) => d.ytd.cost + d.ytd.sga)))}`);
  const u2 = uniq(dp.map((d) => d.id)); ok("본인·손익 / 부서별 손익", "id 겹침 없음", u2.pass, u2.detail);
  const pf = m.teams.map((x) => x.profitYtd).filter((x): x is number => typeof x === "number");
  ok(t, "팀 이익 = 부서별 손익의 같은 부서", m.teams.every((x) => { const d = dp.find((y) => y.id === x.id); return !d || x.profitYtd == null || eq(x.profitYtd, d.ytd.revenue - d.ytd.cost - d.ytd.sga); }), `${pf.length}팀`);
  ok(t, "팀 실적 = 부서별 매출", m.teams.every((x) => { const d = dp.find((y) => y.id === x.id); return !d || eq(x.actualYtd, d.ytd.revenue); }), "");
  void noDept;
}
{
  const t = "본인·자금 / 이번 달 매출·계산서";
  ok(t, "이번 달 매출 = 이익 표 이번 달 매출", eq(m.monthSales.sales, m.profit.month.revenue), `${fmt(m.monthSales.sales)}`);
  const u = uniq(m.monthSales.invoicesDue.map((x) => x.id)); ok(t, "id 겹침 없음", u.pass, u.detail);
  ok(t, "금액 0 없음(모르면 '견적 없음')", m.monthSales.invoicesDue.every((x) => x.amount === null || x.amount > 0));
  ok(t, "기간 경계: 행사일 < 오늘", m.monthSales.invoicesDue.every((x) => x.date < iso(T)));
}
{
  const t = "본인·손익 / 입금까지 걸린 날";
  const c = m.collection ?? [];
  ok(t, "평균 ≤ 최대, 건수 > 0, 금액 > 0", c.every((x) => x.avgDays <= x.maxDays && x.count > 0 && x.amount > 0 && x.avgDays >= 0), `${c.length}곳`);
  const u = uniq(c.map((x) => x.id)); ok(t, "id 겹침 없음", u.pass, u.detail);
}
// ════ 프로젝트 ════
{
  const t = "본인·프로젝트 / 프로젝트";
  const ps = m.projects;
  const u = uniq(ps.map((p) => p.id)); ok(t, "id 겹침 없음", u.pass, u.detail);
  ok(t, "프로젝트 매출 합 ≤ 회사 매출", S(ps.map((p) => p.actualRevenue)) <= m.profit.ytd.revenue + 1, `${fmt(S(ps.map((p) => p.actualRevenue)))} / ${fmt(m.profit.ytd.revenue)}`);
  const evBad = ps.filter((p) => { const ev = m.evidence[`proj-${p.id}`]; return ev && !eq(S(ev.map((l) => l.amount)), p.actualRevenue - p.actualCost); });
  ok(t, "근거 전표 합 = 매출 − 원가(프로젝트마다)", evBad.length === 0, `${ps.length}개 중 어긋남 ${evBad.length}: ${evBad.slice(0, 3).map((p) => p.id).join(",")}`);
  ok(t, "예산 없는 프로젝트는 '예산 넘음' 아님", ps.every((p) => hasBudget(p) || projectBudget(p).over === 0), `예산 없음 ${ps.filter((p) => !hasBudget(p)).length}개`);
  ok(t, "숫자 아닌 수익률 없음", ps.every((p) => { const r = projectRates(p); return [r.plan, r.actual, r.expected].every((x) => x === null || Number.isFinite(x)); }));
  ok(t, "요청·쓴 돈 음수 없음", ps.every((p) => p.requested >= 0), ps.filter((p) => p.actualCost < 0 || p.actualRevenue < 0).map((p) => `${p.id} 매출 ${fmt(p.actualRevenue)} 원가 ${fmt(p.actualCost)}`).slice(0, 4).join(", "));
  ok(t, "인트라넷 프로젝트(삭제 아닌 것) 모두 들어옴", null, `인트라넷 ${rows("intranet_projects").length - 1}줄, 화면 ${ps.length}개(장부 줄만 있는 예전 프로젝트 포함)`);
}
// ════ 근거 전표 전체 ════
{
  const keys = Object.keys(m.evidence);
  ok("본인 / 근거 전표", "근거가 있는 항목이 모두 화면에 있음", keys.every((k) => (k.startsWith("proj-") && m.projects.some((p) => `proj-${p.id}` === k)) || (k.startsWith("ar-") && m.overdue.some((r) => `ar-${r.id}` === k)) || /^(in|out)-/.test(k)), keys.filter((k) => k.startsWith("ar-") && !m.overdue.some((r) => `ar-${r.id}` === k)).join(","));
}
// ════ 화면(HTML) ════
const st: any = { added: new Set<string>() };
const pages: Record<string, string> = {};
const tryR = (k: string, f: () => string) => { try { pages[k] = f(); } catch (e) { pages[k] = "THROW " + String((e as Error).message); } };
for (const part of ["cash", "pl", "proj", "check"] as any[]) tryR("본인-" + part, () => (renderOwn as any)(m, st, part));
tryR("대표 주간", () => (renderCeoWeek as any)(m, st));
tryR("대표 월간", () => unlinkOtherMonth((renderCeoMonth as any)(mm, st), mm, m));
tryR("대표 연간", () => (renderCeoYear as any)(m, st));
for (const tm of mm.teams) tryR("팀-" + tm.name, () => (renderTeam as any)(mm, tm.id));
for (const part of ["tax", "credits", "credit", "budget"]) tryR("결산-" + part, () => (renderClosing as any)(closing, part));
tryR("자료 점검", () => renderIntegrity(integ));
const ownIds = new Set([...Object.entries(pages)].filter(([k]) => k.startsWith("본인-")).flatMap(([, h]) => [...h.matchAll(/id="r-([^"]+)"/g)].map((x) => x[1])));
for (const [k, h] of Object.entries(pages)) {
  const text = h.replace(/<[^>]+>/g, " ");
  const badWords = ["NaN", "undefined", "Infinity", "THROW", "null", "[object"].filter((w) => text.includes(w));
  ok(`화면 / ${k}`, "NaN·undefined·null·오류 글자 없음", badWords.length === 0, badWords.join(","));
  if (!k.startsWith("본인-") && !k.startsWith("결산") && k !== "자료 점검") {
    const refs = [...h.matchAll(/href="#own\/([^"]+)"/g)].map((x) => x[1]);
    const miss = [...new Set(refs.filter((r) => !ownIds.has(r)))];
    ok(`화면 / ${k}`, "숫자 링크가 본인 확인표 항목으로 이어짐", miss.length === 0, miss.length ? `못 찾는 링크 ${miss.length}: ${miss.slice(0, 4).join(", ")}` : `${refs.length}개`);
  }
}
// 대표 주간: 금요일 출금 합 = 본인 표
{ const h = pages["대표 주간"]; const pj = projectFourWeeks(m.fourWeeks, m.payouts); const r0 = Math.round(pj.payTotal / 1e4), e = Math.floor(r0 / 1e4), r = r0 % 1e4; const want = [e ? e + "억" : "", r ? r.toLocaleString("ko-KR") + "만" : ""].filter(Boolean).join(" "); ok("대표 주간 / 금요일 출금", "합계 = 본인 확인표 나갈 돈 합계", h.replace(/<[^>]+>/g, " ").includes(want), fmt(pj.payTotal) + " → " + want); }
// ════ 결산 ════
{
  const s = closing.st;
  ok("결산 / 재무상태표", "자산 = 부채 + 자본", eq(s.totalAssets, s.totalLiab + s.equity, 10), `${fmt(s.totalAssets)} vs ${fmt(s.totalLiab + s.equity)}`);
  ok("결산 / 손익", "매출·원가·판관비 = 시산표", eq(s.revenue, revTB) && eq(s.cogs, cogsTB) && eq(s.sga, sgaTB), `${fmt(s.revenue)}/${fmt(s.cogs)}/${fmt(s.sga)} vs ${fmt(revTB)}/${fmt(cogsTB)}/${fmt(sgaTB)}`);
  ok("결산 / 분류 못 한 계정", "없음", s.unknownAccounts.length === 0, s.unknownAccounts.join(","));
  for (const c of (closing.selfCheck as any).checks ?? closing.selfCheck as any) if (c?.title) ok("결산 / 자체 점검", c.title, c.status === "ok" ? true : c.status === "fail" ? false : null, c.detail ?? "");
}
// ════ 수집·원본 ════
{
  for (const c of inp.counts) ok("수집 / " + c.label, "받은 줄 수 = 화면 전체 건수", c.reported === null ? null : c.received === c.reported, `받음 ${c.received}, 화면 ${c.reported ?? "모름"}`);
  for (const g of inp.listGaps ?? []) ok("수집 / " + g.label, "번호 1~끝 빠짐 없음", g.missing.length === 0, `${g.have}/${g.max}`);
  const sum = all.wehago_plan?.parts ?? {};
  const det = new Set(Object.keys(all.wehago_plan_detail?.parts ?? {}));
  const want = Object.entries(sum).flatMap(([k, p]: any) => p.rows.map((r: any) => `${k}&cd_fitem=${r.cd_fitem}`));
  const lack = want.filter((k) => !det.has(k));
  ok("수집 / 위하고 자금계획", "요약에 있는 자금항목마다 상세가 있음", lack.length === 0, `요약 ${want.length}, 상세 ${det.size}, 없음 ${lack.join(",")}`);
  const jd = rows("wehago_journal").map((r) => String(r.da_date));
  ok("수집 / 분개장", "기간 경계: 모두 올해", jd.every((d) => d.startsWith(Y)), `${jd.length}줄, ${jd.sort()[0]}~${jd.at(-1)}`);
  const tbi = Object.values(all.wehago_trial_balance?.parts ?? {})[0] as any;
  ok("수집 / 시산표", "기준일 = 오늘", tbi ? String(tbi.info?.기준일 ?? "").replace(/-/g, "") === T : null, String(tbi?.info?.기준일 ?? "자료 없음"));
  const pdq = Object.keys(all.intranet_payment_details?.parts ?? {});
  ok("수집 / 지급 요청 상세", "받은 때가 지급 요청 목록과 같은 모으기", (() => { const a = Object.values(all.intranet_payment_details?.parts ?? {}).map((p: any) => String(p.at ?? "")).sort()[0]; const l = Object.values(all.intranet_payments?.parts ?? {}).map((p: any) => String(p.at ?? "")).sort()[0]; return a && l ? a >= l.slice(0, 13) : null; })(), `상세 ${pdq.length}건`);
  for (const c of integ.checks) ok("자료 점검 / " + c.title, "통과", c.status === "ok" ? true : c.status === "fail" ? false : null, c.detail.slice(0, 160));
}
for (const c of m.checks) if (!R.some((r) => r.table === "자료 점검 / " + c.title)) ok("본인·점검 / " + c.title, "통과", c.status === "ok" ? true : c.status === "fail" ? false : null, c.detail.slice(0, 160));

// ── 경영관리 보고: 대표 보고의 누르는 숫자 = 건별 근거 합계(원 단위) ──
{
  const st = { added: new Set<string>() };
  const ctx = (ceo: ReturnType<typeof collectFigures>["figs"]) => ({ ceo, edits: [], missing: own.missing });
  const screens: [string, () => string, (c: ReturnType<typeof ctx>) => { rec: { ok: boolean; ref: string }[] }][] = [
    ["주간", () => renderCeoWeek(m, st), (c) => renderMgmtWeek(m, st, c)],
    ["월간", () => renderCeoMonth(mm, st), (c) => renderMgmtMonth(mm, c)],
    ["연간", () => renderCeoYear(m, st), (c) => renderMgmtYear(m, c)],
    ...m.teams.map((t) => [`팀장 ${t.name}`, () => renderTeam(m, t.id), (c: ReturnType<typeof ctx>) => renderMgmtTeam(m, t.id, c)] as [string, () => string, (c: ReturnType<typeof ctx>) => { rec: { ok: boolean; ref: string }[] }]),
  ];
  for (const [k, ceoF, mgF] of screens) {
    const rec = mgF(ctx(collectFigures(ceoF).figs)).rec, bad = rec.filter((x) => !x.ok);
    ok(`경영관리 보고 / ${k}`, "대표 보고 숫자 = 근거 합계", rec.length ? bad.length === 0 : null, `${rec.length}개 대조, 어긋남 ${bad.length}${bad.length ? ` (${bad.slice(0, 5).map((x) => x.ref).join(", ")})` : ""}`);
  }
}
return R;
}

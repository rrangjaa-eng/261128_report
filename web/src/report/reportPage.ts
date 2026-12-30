// 「대표 보고」 칸(#report/week·month·year·team/<팀>): 확정한 결재 보고서 양식(docs.ts)을 실제 계산으로 그린다.
// 숫자는 본인 확인표와 같은 모델·같은 체크(금요일 출금)를 쓰고, 숫자·글자를 누르면 #own/<항목> 으로 간다.
// 지난달 잔액·매출·이익은 분개장에서 바로 계산한다(fromCalc). [제출 확정] 때 남긴 숫자는
// ①그때 계산할 수 없는 값(지난주 밀린 돈) ②그때의 예상 잔액과 오늘 실제 잔액 비교(예상 오차)에만 쓴다.
import { howTable, howRows, say, sayHtml } from "../calc/how";
import { failed, refuseInput } from "../failNote";
import { changeStored, updateStored, guardedStore, type Backend } from "../localstore";
import type { ReportModel } from "./model";
import type { PayoutChecks } from "../payouts/checks";
import { payoutOff } from "../payouts/keys";
import type { ViewState } from "./docs";
import { nextWeekModel } from "./nextWeek";
import { renderCeoMonth, renderCeoWeek, renderCeoYear, renderTeam, projection, teamOf, teamPicker, linkToOwn } from "./docs";
import { buildOwnParts, type OwnData } from "./fromCalc";
import { job, type Job } from "../slowly";
import { profitOf, sum } from "./derive";
import { gapRows } from "../summary";
import { monthCheck, taxOf, weekCheck, type ReportCheck } from "./readiness";
import { basisHref, dayLong, dowOf, esc, md, collectFigures } from "./format";
import { basisHtml, renderMgmtWeek, renderMgmtMonth, renderMgmtYear, renderMgmtTeam, type MgmtCtx, type MgmtDoc } from "./mgmtDocs";
import { evPages, mountPicker, prunePicked, tocHtml, type Picked } from "./mgmtPick";
import { planReceivedOn, reportBlocks } from "./gate";
import { planChanges, planEnd } from "./changes";
import type { PlanFlow } from "./model";
import { signBox, whoLine, type Who } from "./who";
import { pastTexts, applyEdits, resetRow, dropUnused, undoEdit, editRowId, editStatus, liveEdits, mergeEdits, readEdits, rowOf, setRow, FIELDS, EDITS_KEY, editValueText, type EditDoc, type EditKind, type EditStatus, type Edits, type Val } from "./edits";
import { editsBox } from "./editsBox";
import { EXTRAS_KEY, chosenExtras, everyExtra, extrasPanel, isDate, moveExtra, readExtras, setExtra, type DateDraft, type ExtraCtx, type ExtraId, type ExtraStore } from "./extras";
import { deadlineHints } from "../closing/deadlines";
import { editEvent, mgmtPrintEvent, reportPrintEvent } from "../worklog/events";
import type { SiteEvent } from "../worklog/model";
import { toast } from "../toast";
import { dropUndone } from "../../../server/submissions.mjs";
import { endOfMonth, mdKo, seoulDayOf } from "../calc/util";
import { donePart, type PrintedRow } from "./doneList";
import { isoM, reportMonthOf } from "./fromCalcUtil";
import { FCLOG, accuracy, addSnap, byTrade, causes, sameSnap, type FcLog } from "../calc/fclog";
import { daysBetween, isoAddDays, toIso, toYmd } from "../calc/util";
import { prevPayFriday } from "../calc/inflow";
import { headingsOf, jumped, jumpHtml } from "./jump";
import { amt, cnt, eokT, isBlank, parseLooseAmount, pctPt, signedAmt, wonT } from "../calc/money";

type Screen = "week" | "month" | "year" | "team";
const SCREENS: [Screen, string][] = [["week", "주간"], ["month", "월간"], ["year", "연간"], ["team", "팀장"]];
const HIST = "reportHistory";

type WeekSnap = NonNullable<ReportModel["lastWeek"]> & { payDate: string; asOf?: string; fc?: Record<string, number>; plan?: PlanFlow[];
  /** 지난 지급 주를 뒤에 모은 자료로 다시 센 것(그날 한 예상이 아님 → 예상 채점에 쓰지 않음). */ rebuilt?: true };
type MonthSnap = NonNullable<ReportModel["prevMonth"]>;
/** of: 이 숫자를 남긴 확정 문서의 보관 시각. 되돌린 확정의 숫자를 다른 기기와 합칠 때 가려 뺀다(server/submissions.mjs). 이 표시가 생기기 전 숫자에는 없다. */
type Kept<T> = T & { of?: string };
export interface History { weeks: Record<string, Kept<WeekSnap>>; months: Record<string, Kept<MonthSnap>> }

// ── 지난 보고 보기(사용자 2026-12-01: 지난 달·지난 주 보고를 볼 수 있어야) ──
// 제출본: 확정할 때 대표에게 낸 문서를 그대로 남긴다(주간·월간·연간). 주간의 앞날 4주처럼 그때 자금계획으로만 낼 수 있는 숫자는 이것으로만 다시 본다.
// 월간 지난 달: 인쇄본이 없어도 그 달 말일까지 장부로 다시 센다(buildOwn until). 앞으로 6개월은 비운다(docs PAST_NOTE).
export const ARCH = "reportArchive";
const ARCH_KEEP = 60;   // 예전 인쇄본만 화면마다 최근 60개
export function teamArchiveKey(asOf: string, id: string) {
  // 주소를 읽을 때 한 번 디코딩하므로 % 대신 _를 쓰되, 원래의 _도 구별한다.
  return `@${asOf}~${encodeURIComponent(id).replaceAll("_", "%5F").replaceAll("%", "_")}`;
}
/** 제출본·비교용 숫자를 남기는 기간 열쇠(지급일·YYYY-MM·YYYY·팀 열쇠). 저장과 「제출 확정」 알림이 함께 쓴다. */
function submitKey(screen: Screen, m: ReportModel, arg: string): string {
  if (screen === "week") return m.fourWeeks.payDate;
  if (screen === "month") return m.lastMonth.month;
  if (screen === "year") return m.asOf.slice(0, 4);
  const team = teamOf(m, arg);
  return team ? teamArchiveKey(m.asOf, team.id) : "";
}
export type ArchScreen = "week" | "month" | "year";
interface Revision { html: string; at: string; asOf: string; confirmed?: boolean; team?: string }
export interface Arch extends Revision { previous?: Revision[] }
/** off: 되돌린 확정의 보관 시각 → 되돌린 때(server/submissions.mjs dropUndone). */
export type Archive = Partial<Record<Screen, Record<string, Arch>>> & { off?: Record<string, string> };
/** 주소 끝(#report/<화면>/<기간>[/p]) → 기간과 인쇄본 여부. 기간 꼴이 아니면 지금 보고. */
export function parsePeriod(screen: ArchScreen, arg: string): { period: string; printed: boolean } | null {
  const [period = "", p] = arg.split("/");
  const ok = screen === "month" ? /^\d{4}-\d{2}$/.test(period) : screen === "year" ? /^\d{4}$/.test(period) : /^\d{4}-\d{2}-\d{2}$/.test(period);
  return ok ? { period, printed: p === "p" } : null;
}
/** 기존 인쇄본과 확정본을 같은 기간의 이력으로 보관한다. */
export function addArchive(a: Archive, screen: Screen, period: string, x: Arch): Archive {
  const old = a[screen]?.[period];
  if (old && x.confirmed) {
    const { previous = [], ...prior } = old;
    x = { ...x, previous: [...previous, prior] };
  }
  const cur = { ...(a[screen] ?? {}), [period]: x };
  const keys = Object.keys(cur).filter(k => !cur[k].confirmed).sort();
  for (const k of keys.slice(0, Math.max(0, keys.length - ARCH_KEEP))) delete cur[k];
  return { ...a, [screen]: cur };
}
/** 방금 확정한 판(at)을 되돌린다. 그 뒤 다른 창이 다시 확정했으면 그대로 둔다. */
export const dropArchive = (a: Archive, screen: Screen, period: string, at: string, now = new Date().toISOString()): Archive => (a[screen]?.[period]?.at === at ? dropUndone({ ...a, off: { ...a.off, [at]: now } }) : a);
/** 이날(서울) 확정한 판이 아직 남았나. 업무 보고의 확정 기록은 기간마다 하루 한 건이라, 남은 판이 있으면 기록을 빼지 않는다. */
export const confirmedOn = (a: Archive, screen: Screen, period: string, day: string): boolean => {
  const d = a[screen]?.[period];
  return !!d && [d, ...(d.previous ?? [])].some((x) => x.confirmed === true && seoulDayOf(x.at) === day);
};
function archiveOptions(doc: Arch | undefined, k: string, label: string) {
  if (!doc) return [];
  const title = (x: Revision) => x.confirmed ? `${label} 제출본(${md(seoulDayOf(x.at))} 확정)` : `${label} 인쇄본(${md(seoulDayOf(x.at))} 인쇄)`;
  return [{ value: `${k}/p`, label: title(doc) }, ...(doc.previous ?? []).map((x, i) => ({
    value: `${k}/p/${i + 1}`, label: `${title(x)} · 이전 ${i + 1}판`,
  })).reverse()];
}

/** 「보고 기간」 고르기 목록. cur: 지금 보고의 기간(주간 지급일·월간 YYYY-MM·연간 YYYY). 값 ""는 지금 보고. */
/** o.prevYear: 작년 분개장의 해. 지금 보고의 바로 앞 해면 그해 연간·달 보고를 장부로 다시 셀 수 있음(사용자 2026-12-04, 연도 넘어갈 때 점검 #25). */
export function periodOptions(screen: ArchScreen, cur: string, a: Archive, o: { prevYear?: string; /** 다음 지급일(YYYY-MM-DD): 주간에서 미리 볼 수 있는 앞날은 이 한 주뿐 */ next?: string } = {}): { value: string; label: string }[] {
  const arch = a[screen] ?? {};
  const printed = (k: string, label: string) => archiveOptions(arch[k], k, label);
  if (screen === "month") {
    const out: { value: string; label: string }[] = [];
    const y = cur.slice(0, 4);
    for (let mo = +cur.slice(5, 7); mo >= 1; mo--) {
      const k = `${y}-${String(mo).padStart(2, "0")}`;
      out.push({ value: k === cur ? "" : k, label: k === cur ? `${mo}월(지금)` : `${mo}월 · 장부로 재계산` }, ...printed(k, `${mo}월`));
    }
    const py = String(+y - 1);
    if (o.prevYear === py) for (let mo = 12; mo >= 1; mo--) {
      const k = `${py}-${String(mo).padStart(2, "0")}`;
      out.push({ value: k, label: `${py}년 ${mo}월 · 장부로 재계산` }, ...printed(k, `${py}년 ${mo}월`));
    }
    for (const k of Object.keys(arch).filter((k) => (k > cur || k < `${y}-01`) && !(o.prevYear === py && k.startsWith(py))).sort().reverse()) out.push(...printed(k, `${k.slice(0, 4)}년 ${+k.slice(5, 7)}월`));
    return out;
  }
  const now = { value: "", label: screen === "week" ? "이번 주(지금)" : "올해(지금)" };
  const keys = Object.keys(arch).sort().reverse();
  if (screen === "year") {
    const py = String(+cur - 1);
    const again = o.prevYear === py ? [{ value: py, label: `${py}년 · 장부로 재계산` }] : [];
    const pr = (ks: string[]) => ks.flatMap((k) => printed(k, `${k}년`));
    return [now, ...pr(keys.filter((k) => k >= cur)), ...again, ...pr(keys.filter((k) => k < cur))];   // 작년: 다시 셈 → 작년 인쇄본 순
  }
  // 주간: 바로 앞 지급 주를 그 출금일 전날 기준으로 다시 센다(사용자 카드 2026-12-17 「지급 주 고르기」·「지급 전 자료로 뽑기」).
  const prev = weekBefore(cur), again = { value: prev, label: `${md(prev)} 지급 주 · ${md(isoAddDays(prev, -1))} 기준 재계산` };
  const pw = (ks: string[]) => ks.flatMap((k) => printed(k, `${md(k)} 지급 주`));
  const ahead = o.next ? [{ value: o.next, label: `${md(o.next)} 지급 주 · 예상` }] : [];   // 아직 오지 않은 다음 지급 주(사용자 지시 2026-12-30)
  return [...ahead, now, ...pw(keys.filter((k) => k >= cur)), again, ...pw(keys.filter((k) => k < cur))];   // 날짜순: 이번 주 인쇄본 → 앞 주 다시 셈 → 지난 인쇄본
}
/** 주소의 주간 기간이 「바로 앞 지급 주」일 때만 그 주로 다시 센다(목록에 없는 날짜·주가 넘어간 옛 주소는 지금 보고). */
export const pickedWeek = (period: string, curPay: string | undefined): string | undefined => (curPay && period === weekBefore(curPay) ? period : undefined);
/** 주간 지급일(YYYY-MM-DD)의 바로 앞 지급일. */
export const weekBefore = (payDate: string) => toIso(prevPayFriday(payDate.replace(/-/g, "")));

/** 주소가 고른 기간. until: 그 달 말일까지, week: 바로 앞 지급 주, next: 다음 지급 주(예상), printed: 보관본. */
interface Chosen { until?: string; week?: string; next?: true; printed: { period: string; doc: Arch | null } | null; period: string }
/** 지금 보고의 숫자(다음 보고에서 비교할 것). */
export function weekSnap(m: ReportModel, st: ViewState): WeekSnap {
  const pj = projection(m, st);
  // 통장 잔액을 모르면 잔액·예상을 남기지 않는다: 0원에서 센 값이 다음 보고의 「전주 대비」와 예상 채점에 섞이지 않게.
  const known = !m.fourWeeks.noBalance;
  const fc: Record<string, number> = {};
  for (const d of pj.days) fc[d.date] = d.balExp;   // 그날 끝 예상 잔액(예상 입출금 포함)
  return { payDate: m.fourWeeks.payDate, asOf: m.asOf, ...(known ? { fc } : {}), plan: m.fourWeeks.plan, payTotal: pj.payTotal, opening: known ? m.fourWeeks.opening : null, low: known ? pj.low.balance : null, end4w: known ? pj.weeks.at(-1)?.end ?? m.fourWeeks.opening : null, overdue: sum(m.overdue), sales: m.monthSales.sales,
    in4w: pj.weeks.reduce((s, w) => s + w.in, 0), out4w: pj.weeks.reduce((s, w) => s + w.out, 0) };
}
export function monthSnap(m: ReportModel): MonthSnap {
  const lm = m.lastMonth;
  return { month: lm.month, in: lm.inTotal, out: lm.outTotal, sales: m.monthSales.sales, profit: profitOf(m.profit.month), end: m.fourWeeks.noBalance ? null : lm.end, overdue: sum(m.overdue),
    ...(m.profit.month.sga == null ? {} : { sga: m.profit.month.sga }), ...(m.profitGap ? { gapN: gapRows(m.profitGap).length, gaps: Object.fromEntries(m.profitGap.rows.filter((r) => r.diff).map((r) => [r.id, r.diff])) } : {}) };
}
const DRIFT = [["sales", "매출"], ["profit", "영업이익"], ["in", "입금"], ["out", "출금"], ["end", "월말 잔액"]] as const;
/** 확정한 월간 보고의 숫자와 지금 숫자. 보고서에 찍히는 금액(억·만원)이 달라진 것만. */
function driftOf(was: MonthSnap | undefined, now: MonthSnap | null): NonNullable<ReportModel["drift"]> {
  const items = !was || !now || was.month !== now.month ? [] : DRIFT.flatMap(([k, label]) => { const a = was[k], b = now[k]; return a == null || b == null || eokT(a) === eokT(b) ? [] : [{ label, was: a, now: b }]; });
  return items.length ? [{ month: now!.month, items }] : [];
}
/** 지금 것보다 앞선 것 중 가장 늦은 것. */
const before = <T>(xs: Record<string, T>, key: string): T | null => {
  const k = Object.keys(xs).filter((x) => x < key).sort().at(-1);
  return k ? xs[k]! : null;
};
/** 모델에 지난 보고 숫자를 붙인 사본. */
export function withHistory(m: ReportModel, h: History, who?: Who, arch: Archive = {}): ReportModel {
  const lw = before(h.weeks, m.fourWeeks.payDate);
  const pmSnap = m.prevMonth ? h.months[m.prevMonth.month] ?? null : before(h.months, m.lastMonth.month);
  // 지난달 숫자는 자료에서 계산한 값이 기본. 밀린 돈처럼 지금 계산할 수 없는 것만 그 달 인쇄 기록에서 채운다.
  const prevMonth = m.prevMonth ? { ...m.prevMonth, overdue: m.prevMonth.overdue ?? pmSnap?.overdue ?? null, ...(pmSnap?.gapN == null ? {} : { gapN: pmSnap.gapN }), ...(pmSnap?.gaps ? { gaps: pmSnap.gaps } : {}) } : pmSnap;
  // 바뀐 일정: 지난 보고의 4주 일정과 지금 일정을 오늘 다음 날 ~ 지난 보고 4주 끝까지 비교. 다음 지급 주는 시작 잔액에 이번 주 예정이 들어 있으므로 이번 주에 남은 일정까지 함께 견준다(주 사이로 날짜만 옮긴 것은 바뀐 것이 아님).
  const lwEnd = planEnd(lw), ah = m.fourWeeks.ahead;
  const changes = lw?.plan && m.fourWeeks.plan && lwEnd ? planChanges(lw.plan, [...(ah?.plan ?? []), ...m.fourWeeks.plan], ah?.from ?? m.fourWeeks.weeks[0]?.from ?? isoAddDays(m.asOf, 1), lwEnd,
    // 지난 보고 뒤 장부에 일찍 들고 난 몫은 잔액 차이가 아니다. 기준일을 남기지 않은 옛 기록은 금요일 7일 전으로 본다.
    m.fourWeeks.settled ? { since: lw.asOf ?? isoAddDays(lw.payDate, -7), moves: m.fourWeeks.settled } : undefined) : null;
  // 확정해 낸 보고만 견준다(인쇄만 해 본 기록은 낸 보고가 아니다).
  const sent = (month: string) => (arch.month?.[month]?.confirmed ? h.months[month] : undefined);
  const drift = m.past ? [] : [...driftOf(sent(m.lastMonth.month), monthSnap(m)), ...driftOf(m.prevMonth ? sent(m.prevMonth.month) : undefined, m.prevMonth)];
  return { ...m, ...(who ? { who } : {}), ...(drift.length ? { drift } : {}), planChanges: changes, lastWeek: lw ? { payTotal: lw.payTotal, opening: lw.opening, low: lw.low, end4w: lw.end4w, overdue: lw.overdue, sales: lw.sales,
    payDate: lw.payDate, asOf: lw.asOf, at: lw.at, in4w: lw.in4w, out4w: lw.out4w, plan: lw.plan } : null, prevMonth };
}


/** 채점에 쓸 예상 기록: 수집 때마다 남긴 예상 기록, 그 장부일 것이 없으면 그날 인쇄한 주간 보고의 예상(같은 꼴로). 지난 주를 다시 센 인쇄 기록은 뺌. */
function scoreLog(log: FcLog, h: History): FcLog {
  const out: FcLog = {};
  for (const w of Object.values(h.weeks)) if (w.asOf && w.fc && w.opening != null && !w.rebuilt) out[w.asOf] = { asOf: w.asOf, at: "", opening: w.opening, fc: w.fc, ...(w.plan ? { plan: w.plan } : {}) };
  return { ...out, ...log };
}
/** 예상 정확도(화면에만, 접힘): 1·2·4주 전 예상과 오늘 실제, 지금까지 평균 오차율, 1주 전 예상과의 차이를 원인별로. */
export function accuracyNote(m: ReportModel, fclog: FcLog, h: History = { weeks: {}, months: {} }): string {
  const log = scoreLog(fclog, h);
  const rows = accuracy(log, m.asOf, m.fourWeeks.opening, m.fourWeeks.cashAt);
  const on = rows[0]!.on;
  const n = Object.keys(log).length;
  // 견줄 기록이 생기기 전에는 안내 줄을 내지 않는다(2026-12-04 제안서 14번: 표 없는 안내가 보고서를 밀어냄).
  if (!rows.some((r) => r.made)) return "";
  const head = rows.find((r) => r.made)!;
  // 「N주 전」은 오늘이 아니라 견주는 날(on)부터 센다. 기록이 딱 그날 것이 아니면 며칠 전 것인지도 적는다.
  const when = (r: (typeof rows)[number]) => { const back = r.made ? daysBetween(toYmd(r.made), toYmd(on)) : 0; return `${md(on)}보다 ${r.label}${r.made ? `(${md(r.made)} 기록${back === r.days ? "" : `, ${back}일 전`})` : ""}`; };
  const tr = rows.map((r) => r.made
    ? `<tr><td>${when(r)}</td><td class="n">${amt(r.predicted!)}</td><td class="n">${amt(r.actual)}</td><td class="n">${signedAmt(r.diff!)}</td><td class="n">${r.pct == null ? "—" : `${pctPt(r.pct, 1)}`}</td><td class="n">${r.avgPct == null ? "—" : `${pctPt(r.avgPct, 1)} (${cnt(r.n)}번)`}</td></tr>`
    : `<tr><td>${when(r)}</td><td colspan="5" class="meta">그때 남긴 예상 기록이 없습니다.</td></tr>`).join("");
  // 까닭은 가장 크게 틀린 예상 하나를 푼다.
  const worst = rows.filter((r) => r.made && r.diff).sort((a, b) => Math.abs(b.diff!) - Math.abs(a.diff!))[0], s1 = worst && log[worst.made!];
  const cs = s1 ? causes(s1, m.fourWeeks.plan ?? [], on, worst.diff!) : null, bt = s1 && m.fourWeeks.settled ? byTrade(s1, m.fourWeeks.settled, on, worst.diff!) : null;
  const why = (cs ? `<table><thead><tr><th>${md(s1!.asOf)} 예상과 달라진 원인(추정)</th><th class="n">잔액에 준 영향(원)</th><th>계산 방법</th></tr></thead><tbody>${cs.map((c) => `<tr><td>${esc(c.label)}</td><td class="n">${signedAmt(c.amount)}</td><td class="meta">${say(c.how)}</td></tr>`).join("")}</tbody></table>` : "")
    + (bt?.rows.length ? `<table><thead><tr><th>${md(s1!.asOf)} 예상과 거래처별로 다른 것</th><th>구분</th><th class="n">그때 계획(원)</th><th class="n">실제(장부)</th><th class="n">잔액에 준 영향</th></tr></thead><tbody>${bt.rows.map((r) => `<tr><td>${esc(r.label)}</td><td>${r.kind === "들어옴" ? "입금" : "출금"}</td><td class="n">${amt(r.planned)}</td><td class="n">${amt(r.actual)}</td><td class="n">${signedAmt(r.effect)}</td></tr>`).join("")}<tr><td colspan="4">그 밖${bt.more ? `(거래처 ${cnt(bt.more)}곳 더, ` : "("}급여·세금처럼 거래처가 없는 것, 계획에 없던 예상 금액)</td><td class="n">${signedAmt(bt.rest)}</td></tr></tbody></table>` : "");
  return `<details class="no-print report-fc"><summary>예상 정확도: ${md(on)} 잔액이 ${md(head.made!)}에 예상한 것보다 ${head.diff === 0 ? "같음" : `${wonT(Math.abs(head.diff!))} ${head.diff! > 0 ? "많음" : "적음"}${head.pct == null ? "" : `(오차 ${pctPt(head.pct, 1)})`}`} <span class="meta">눌러서 표 보기</span></summary>
<table><thead><tr><th>예상한 때</th><th class="n">그때 예상한 ${md(on)} 잔액</th><th class="n">실제 잔액(장부)</th><th class="n">차이(실제−예상)</th><th class="n">오차율</th><th class="n">지금까지 평균 오차율</th></tr></thead><tbody>${tr}</tbody></table>${why}
${howTable(howRows(["예상 기록", "자료를 모을 때마다 그날 본 4주 예상 잔액", "자금계획 + 예상 입출금, 장부일마다 한 줄"], ["견주는 날", "7일 지난 날만 지금 장부 잔액과 견줌", "장부 입력이 늦기 때문"], ["기록이 없는 날", "앞뒤 3일 안에서 가장 가까운 기록을 씀", "예상 기록이 아예 없는 날은 그날 인쇄한 주간 보고의 예상"], ["오차율", "|차이| ÷ |예상|"], ["평균", "기록된 모든 날의 같은 간격 예상", `기록 ${n}일치`], ["장부 숫자", "바꾸지 않음"]))}</details>`;
}

/** 줄 하나를 고치는 입력 창. */
export function editForm(base: ReportModel, edits: Edits, kind: EditKind, key: string, doc: EditDoc = "week"): string | null {
  const st = editStatus(base, edits, undefined, doc).filter((x) => x.state !== "지난 보고");
  const row = FIELDS[kind];
  const cur: Record<string, Val> = {};
  const orig: Record<string, Val> = {};
  const found = st.filter((x) => x.edit.kind === kind && x.edit.key === key);
  const raw = rowOf(base, kind, key);
  if (!raw) return null;
  for (const f of row.fields) { orig[f.field] = raw.values[f.field] ?? null; cur[f.field] = orig[f.field]; }
  for (const x of found) cur[x.edit.field] = x.edit.value;
  /** 매주 되풀이되는 지급은 지난번 글을 눌러 넣는다. */
  const past = (field: string, v: Val | undefined) => {
    const t = pastTexts(edits, kind, key, field).filter((x) => x !== v);
    return t.length ? `<div class="ed-past"><span class="sub">지난번 적은 글(누르면 위 칸에 들어감)</span>${t.map((x) => `<button type="button" class="tool-btn" data-ed-past="${esc(x)}" data-ed-to="${field}">${esc(x)}</button>`).join("")}</div>` : "";
  };
  const input = (f: (typeof row.fields)[number]) => {
    const v = cur[f.field], o = orig[f.field];
    const was = v === o ? "" : `<span class="sub">원래: ${editValueText(base, kind, f.field, o, wonT)}</span>`;
    const id = `ed-${f.field}`;
    switch (f.type) {
      case "bool": return `<label class="ed-check"><input type="checkbox" id="${id}" name="${f.field}"${v ? " checked" : ""}> ${f.label}</label>${was}`;
      case "won": return `<label for="${id}">${f.label}</label><input id="${id}" name="${f.field}" inputmode="numeric" autocomplete="off" value="${typeof v === "number" ? amt(v) : ""}">${was}`;
      case "date": return `<label for="${id}">${f.label}</label><input id="${id}" name="${f.field}" type="date" value="${esc(String(v ?? ""))}">${was}`;
      case "project": return `<label for="${id}">${f.label}</label><select id="${id}" name="${f.field}"><option value="">없음</option>${base.projects.map((p) => `<option value="${esc(p.id)}"${p.id === v ? " selected" : ""}>${esc(p.name)} [${esc(p.id)}]</option>`).join("")}</select>${was}`;
      case "team": return `<label for="${id}">${f.label}</label><select id="${id}" name="${f.field}">${base.teams.map((t) => `<option value="${esc(t.id)}"${t.id === v ? " selected" : ""}>${esc(t.name)}</option>`).join("")}</select>${was}`;
      default: return `<label for="${id}">${f.label}</label><input id="${id}" name="${f.field}" autocomplete="off" value="${esc(String(v ?? ""))}">${was}${past(f.field, v)}`;
    }
  };
  return `<form method="dialog" class="ed-form" data-kind="${kind}" data-key="${esc(key)}"><h2>${row.title} 수정</h2><p class="meta">${esc(raw.label)}</p>${row.fields.map((f) => `<div class="ed-field">${input(f)}</div>`).join("")}<div class="ed-btns"><button type="submit" class="tool-btn primary" value="save">저장</button><button type="submit" class="tool-btn" value="reset">원래대로</button><button type="submit" class="tool-btn" value="cancel" formnovalidate>닫기</button></div></form>`;
}

/** 금액 칸 가운데 못 읽는 글(비우지 않았는데 금액으로 못 읽음)이 든 첫 칸 이름. 없으면 null. */
export function wonFieldBad(kind: EditKind, get: (name: string) => string | null): string | null {
  const f = FIELDS[kind].fields.find((x) => x.type === "won" && !isBlank(get(x.field)) && parseLooseAmount(get(x.field) ?? "") === null);
  return f ? f.field : null;
}

/** 입력 창 값 → 칸 값(원자료 모양으로). */
export function formValues(kind: EditKind, get: (name: string) => string | null, checked: (name: string) => boolean): Record<string, Val> {
  const out: Record<string, Val> = {};
  for (const f of FIELDS[kind].fields) {
    if (f.type === "bool") { out[f.field] = checked(f.field); continue; }
    const v = (get(f.field) ?? "").trim();
    // 금액 칸: 금액 읽기 한 곳. 비우면 계산서는 없음·그 밖은 0. 못 읽는 글은 저장 전에 막는다(wonFieldBad).
    if (f.type === "won") out[f.field] = isBlank(v) ? (kind === "inv" ? null : 0) : parseLooseAmount(v);
    else out[f.field] = v.replace(/\s+/g, " ");
  }
  return out;
}

/** 보고서 목록 한 줄(이번에 낼 것·다른 보고). 현황 오른쪽 요약도 같은 줄을 쓴다. */
export interface ReportRow { kind: string; period: string; status: string; tone: "ok" | "warn" | "bad" | "info"; open: string; /** 대표 보고 이번 기간 열쇠(기간 칸으로 연 주소 「open/key」도 이 줄) */ key?: string; /** 일지 적기 단추(업무 보고). 열기는 업무일지 메뉴의 「업무 보고」 탭으로(2026-12-02). */ log?: boolean; /** 낼 날(YYYY-MM-DD). 정해진 규칙이 있는 주간만(금요일, 공휴일이면 앞 영업일) */ due?: string }
const ARCH_NAME: Record<ArchScreen, string> = { week: "주간", month: "월간", year: "연간" };
/** 남긴 인쇄본 → 낸 것 목록(인쇄한 때 늦은 순, n개). 기간 이름은 기간 칸(periodOptions)과 같은 꼴. */
export function printedList(a: Archive, n = 6): PrintedRow[] {
  // 월간은 인쇄한 해보다 앞선 해의 달이면 해를 붙인다(1월에 낸 작년 12월 보고).
  const per = (sc: ArchScreen, k: string, at: string) => sc === "week" ? `${md(k)} 지급 주` : sc === "month" ? `${k.slice(0, 4) < seoulDayOf(at).slice(0, 4) ? `${k.slice(0, 4)}년 ` : ""}${+k.slice(5, 7)}월` : `${k}년`;
  return (Object.keys(ARCH_NAME) as ArchScreen[]).flatMap((sc) => Object.entries(a[sc] ?? {}).map(([k, x]) => ({ label: `${ARCH_NAME[sc]} · ${per(sc, k, x.at)}`, date: md(seoulDayOf(x.at)), href: `#report/${sc}/${k}/p`, at: x.at })))
    .sort((p, q) => q.at.localeCompare(p.at)).slice(0, n);
}
/** 인쇄 요청만 남은 옛 자료는 기간 선택에서만 연다. */
export function confirmedList(a: Archive, n = 6): PrintedRow[] {
  const confirmed: Archive = {};
  for (const sc of Object.keys(ARCH_NAME) as ArchScreen[]) {
    confirmed[sc] = Object.fromEntries(Object.entries(a[sc] ?? {}).filter(([, x]) => x.confirmed));
  }
  const teams = Object.entries(a.team ?? {}).filter(([, x]) => x.confirmed).map(([k, x]) => ({
    label: `팀장 · ${x.team ?? ""}`, date: md(seoulDayOf(x.at)), href: `#report/team/${k}/p`, at: x.at,
  }));
  return [...printedList(confirmed, n), ...teams].sort((p, q) => q.at.localeCompare(p.at)).slice(0, n);
}
/** 보고 옆 「낸 것」(넓은 화면): 목록과 같은 줄. */
export const printedNav = (printed: PrintedRow[], here: string): string => `<nav class="rep-nav no-print" aria-label="낸 보고서">${donePart("낸 것", printed, here)}</nav>`;
/** 현황 확인표에서 읽어 온 확인할 것 수와 한 줄(다시 세지 않음). 아직 안 셌으면 없음. */
export interface NeedOf { n: number; say: string; /** 맞지 않은 점검 수(보고 항목 밖) */ failed?: number }
/** 보고서 첫 화면(휴대폰, 자료가 없을 때. 승인 시안 2026-12-27): 다음에 낼 보고와 확인할 것 · 여섯 보고서 · 낸 보고서. */
export function reportNav(rows: ReportRow[], printed: PrintedRow[], need: { week?: NeedOf; month?: NeedOf }): string {
  const short = (r: ReportRow) => r.kind.replace(/^대표 | 보고$/g, "");
  const needOf = (r: ReportRow) => (r.open === "#report/week" ? need.week : r.open === "#report/month" ? need.month : undefined);
  const head = (h: string, p: string, href: string, btn: string) => `<header><div><h2>${esc(h)}</h2>${p ? `<p>${say(p)}</p>` : ""}</div>${href ? `<a class="btn pri" href="${href}">${btn}</a>` : ""}</header>`;
  const ceo = rows.filter((r) => r.open.startsWith("#report/")), next = ceo.filter((r) => r.open !== "#report/year").find((r) => r.tone !== "ok");
  const top = !rows.length ? head("대표 보고를 아직 만들 수 없습니다", "분개장을 수집하면 대표 보고를 만듭니다.", "#data/sources", "자료 수집")
    : !next ? head("이번 주간·월간 보고를 모두 냈습니다", "", "", "")
    : next.tone === "bad" ? head(`다음은 ${short(next)} 보고${next.due ? `, ${dayLong(next.due)}까지` : ""}`, `아직 만들 수 없습니다. ${next.status.split(" · ").slice(1).join(" · ")}`, "#data/sources", "자료 수집")
    : head(`다음은 ${short(next)} 보고${next.due ? `, ${dayLong(next.due)}까지` : ""}`, needOf(next)?.say ?? "", next.open, `${short(next)} 보고 열기`);
  const line = (href: string, name: string, small: string, right: string, words: string, nd = false) =>
    `<tr role="row"${nd ? ` class="nd"` : ""}><td role="cell"><a href="${href}">${esc(name)}</a><small>${esc(small)}</small></td><td role="cell" class="n">${right}</td><td role="cell">${words}</td></tr>`;
  const rowOfReport = (r: ReportRow) => {
    const [st = "", ...rest] = r.status.split(" · ");
    if (!r.open.startsWith("#report/")) return line(r.open, short(r), r.period, r.log ? `<button type="button" class="btn sm" data-log-open>일지 작성</button>` : "", esc(r.status));
    if (r.tone !== "warn") return line(r.open, short(r), r.period, esc(st), esc(rest.join(" · ")));   // 제출함 · 만들지 못함(까닭)
    const k = needOf(r), ed = rest.find((x) => x.startsWith("고친 곳")) ?? "";
    return line(r.open, short(r), r.period, r.due ? `${esc(mdKo(r.due))}까지` : esc(st), [k ? (k.n ? `<b>확인할 것 ${cnt(k.n)}가지</b>` : k.failed ? `맞지 않은 점검 ${cnt(k.failed)}개` : "확인할 것이 없습니다.") : "", ed ? `<small>${esc(ed)}</small>` : ""].filter(Boolean).join(" "), !!k?.n);
  };
  const body = ceo.map(rowOfReport).join("") + line("#report/team", "팀장", "팀마다 한 부", "", "") + rows.filter((r) => !ceo.includes(r)).map(rowOfReport).join("");
  return `<nav class="rep-nav rep-home no-print" aria-label="보고서 목록"><div class="ck-box">${top}<table class="rck" role="table"><thead class="vh"><tr role="none"><th>보고서</th><th>낼 날</th><th>확인할 것</th></tr></thead><tbody role="rowgroup">${body}</tbody></table></div>${donePart("낸 보고서", printed, undefined)}</nav>`;
}

/** 내기 전 확인표를 둘 보고: 지금 낼 주간·월간. 지난 기간·보관본은 이미 낸 것이라 없다. sel 은 보고를 그릴 때와 같은 고른 기간(chosen). */
export const checkKind = (screen: Screen, sel: { period: string; printed: unknown }): "week" | "month" | null =>
  (screen === "week" || screen === "month") && !sel.period && !sel.printed ? screen : null;
/** 종류 단추(승인 시안 2026-12-25): 대표 보고 넷 · 경영관리 · 업무. 아직 안 낸 보고는 상태를 옆에 작게, 전체는 title. */
function kindTabs(o: BarOpts): string {
  const tab = (href: string, name: string, on: boolean, r?: ReportRow) =>
    `<a class="seg-btn" href="${href}" aria-pressed="${on}"${r ? ` title="${esc(`${r.period} · ${r.status}`)}"` : ""}>${name}${r && r.tone !== "ok" && r.open.startsWith("#report/") ? `<small>${esc(r.status.split(" · ")[0]!)}</small>` : ""}</a>`;
  const row = (open: string) => o.rows?.find((r) => r.open === open);
  return `<div class="seg menu-seg rv-tabs" role="group" aria-label="보고서">${SCREENS.map(([k, l]) => tab(`#report/${k}`, l, o.tab === "report" && k === o.screen, row(`#report/${k}`))).join("")}${tab(`#mgmt/${o.tab === "mgmt" ? o.screen : "week"}`, "경영관리", o.tab === "mgmt", row("#mgmt/week"))}${tab("#log/report", "업무", false, row("#log/report"))}</div>`;
}
/** 보고서 위 조작 줄(사이트 디자인 2026-12-01): ← 보고서 목록 · 이름 / 종류 · ◀ 기간 ▶ / 상태 · 바로가기 · 수정 · PDF·인쇄.
 *  기간 고르기는 칸 하나(◀▶는 그 칸의 옆 기간으로). 인쇄할 때는 모두 숨는다. */
const WHO_MISS = "업무일지를 읽지 못해 작성·수신 이름이 적어 둔 것과 다를 수 있습니다. 새로고침한 뒤 제출하세요.";
const whoMissHtml = (id: string) => `<p class="meta no-print report-miss" id="${id}" role="alert">${say(WHO_MISS)}</p>`;
/** 작성·수신 이름(업무일지가 가진 값 하나). known: 이름을 읽었는지. settle: 다 읽을 때까지 기다린 값(답이 없으면 5초까지). edit: 업무 보고와 같은 창을 연다. */
export interface WhoSource { get: () => { paper: Who; known: boolean }; settle: () => Promise<{ paper: Who; known: boolean }>; edit: () => void }
export interface BarOpts { /** 「작성·수신 정보」 단추 */ who?: boolean; tab: "report" | "mgmt"; screen: Screen; /** 보고서 목록 줄(종류 단추 옆 상태) */ rows?: ReportRow[]; periodId?: string; options?: { value: string; label: string }[]; sel?: string; extra?: string; /** 태그만 쓴다(&amp; 같은 문자 참조는 title 에서 두 번 바뀜) */ state: string; /** 계산에 빠진 것 수(0이면 단추 없음, 제안서 14번: 따로 한 줄 대신 도구 줄 안) */ miss?: number; link?: string; edit?: boolean | null; printId?: string | null; canConfirm?: boolean; /** 인쇄 단추 글자(기본 「PDF·인쇄」) */ printLabel?: string; /** 고친 칸 수(0이면 단추 없음) */ edits?: number }
export function reportBar(o: BarOpts): string {
  const base = o.tab === "report" ? "대표 보고" : "경영관리 보고";
  const seg = o.tab === "report" ? "" : `<div class="seg rv-kinds" role="group" aria-label="근거를 볼 대표 보고">${SCREENS.map(([k, l]) => `<a href="#${o.tab}/${k}" aria-pressed="${k === o.screen}">${l}</a>`).join("")}</div>`;
  const opts = o.options ?? [];
  const i = Math.max(0, opts.findIndex((x) => x.value === (o.sel ?? "")));
  const older = stepOf(opts, i, 1), newer = stepOf(opts, i, -1);
  const step = o.periodId && opts.length
    ? `<div class="rv-step"><button type="button" class="rv-btn" data-step="${o.periodId}|${older ?? ""}" aria-label="이전 기간"${older == null ? " disabled" : ""}>◀<span class="t"> 이전</span></button><label class="rv-per"><select id="${o.periodId}" aria-label="보고 기간"${opts.length < 2 ? " disabled" : ""}>${opts.map((x) => `<option value="${esc(x.value)}"${x.value === (o.sel ?? "") ? " selected" : ""}>${esc(x.label)}</option>`).join("")}</select></label><button type="button" class="rv-btn" data-step="${o.periodId}|${newer ?? ""}" aria-label="다음 기간"${newer == null ? " disabled" : ""}><span class="t">다음 </span>▶</button></div>`
    : "";
  const edit = o.edit == null ? "" : `<button type="button" class="rv-btn ink" id="report-edit" aria-pressed="${o.edit}">${o.edit ? "수정 끝" : "수정"}</button>`;
  const who = o.who ? `<button type="button" class="rv-btn" id="report-who">작성·수신 정보</button>` : "";
  const eds = o.edits ? `<button type="button" class="rv-btn" data-edits-open title="옆 칸의 「고친 곳」으로 갑니다">고친 곳 <b>${o.edits}</b></button>` : "";
  const confirm = o.printId === "report-print" && o.canConfirm !== false
    ? '<button type="button" class="rv-btn ink" id="report-confirm" title="현재 보고서를 제출본으로 보관합니다. 외부로 보내지 않습니다.">제출 확정</button>' : "";
  const print = o.printId ? `<button type="button" class="rv-btn pri" id="${o.printId}">${o.printLabel ?? "PDF·인쇄"}</button>` : "";
  return `<div class="rv-bar no-print"><div class="rv-head no-print"><a class="back" href="#reports/list">← 보고서 목록</a><h1>${base}</h1></div><div class="rv-ctl no-print">${kindTabs(o)}${seg}${step}${o.extra ?? ""}</div><div class="rv-state no-print"><span class="s" title="${esc(o.state.replace(/<[^>]+>/g, ""))}">${o.state}</span>${o.link ?? ""}${o.miss ? `<button type="button" class="lnk rv-miss" data-proof="missing"><span class="rv-miss-p">계산에 </span>빠진 것 ${cnt(o.miss)}가지</button>` : ""}<span class="sp"></span>${eds}${who}${edit}${confirm}${print}</div></div>`;
}
/** 인쇄 뒤 아직 제출 확정하지 않은 기간이면 한 줄(화면만, 사용자 카드 2026-12-23). 확정본이 있으면 빈 글자. */
export function confirmNote(screen: Screen, key: string, a: Archive): string {
  if (a[screen]?.[key]?.confirmed) return "";
  const miss = screen === "week" ? "다음 주 비교 기준에서 빠집니다" : screen === "month" ? "다음 달 비교 기준에서 빠집니다" : "제출본으로 남지 않습니다";
  return `<p class="meta">${sayHtml(`<b>아직 「제출 확정」을 누르지 않았습니다.</b> 제출한 보고서라면 눌러 주세요. 누르지 않으면 ${miss}.`)}</p>`;
}
/** 문서 제목(h1) — 브라우저 제목이자 「PDF로 저장」 때 파일 이름. */
const docTitle = (root: ParentNode) => root.querySelector(".kdoc-title")?.textContent?.trim() || null;
/** ◀(+1, 더 지난)·▶(−1, 더 최근)으로 갈 기간 값. 지금 보는 것이 인쇄본이 아니면 인쇄본(/p)은 건너뛴다. */
function stepOf(opts: { value: string }[], i: number, d: 1 | -1): string | null {
  const printed = /\/p(?:\/\d+)?$/.test(opts[i]?.value ?? "");
  for (let j = i + d; j >= 0 && j < opts.length; j += d) if (printed || !/\/p(?:\/\d+)?$/.test(opts[j].value)) return opts[j].value;
  return null;
}

/** 고른 지급 주 안내(화면만). 자금계획을 그 출금일이나 뒤에 받았으면 이미 나간 줄이 빠졌을 수 있다(위하고는 출금된 줄을 지움, 사용자 카드 「지급 전 자료로 뽑기」). */
export function weekNoteText(payDate: string, planOn: string | null): { text: string; late: boolean } {
  const day = payDate.replace(/-/g, ""), late = !!planOn && planOn >= day;
  const base = `${md(payDate)} 지급 주를 ${md(isoAddDays(payDate, -1))} 기준으로 다시 셌습니다. 자료는 지금 모은 것을 그대로 씁니다.`;
  return { late, text: late ? `${base} 자금계획을 ${md(toIso(planOn!))}에 받아 이미 나간 출금 줄이 빠졌을 수 있습니다. 지급 전에 모은 자료로 뽑으세요.` : base };
}
function weekNote(payDate: string, c: import("../localstore").Captures): string {
  const n = weekNoteText(payDate, planReceivedOn(c));
  return `<p class="meta no-print report-past${n.late ? " report-miss" : ""}"${n.late ? ` role="alert"` : ""}>${say(n.text)}</p>`;
}

/** 다음 지급 주(예상) 안내 한 줄. */
function nextNote(m: ReportModel): string {
  const a = m.fourWeeks.ahead!, n = m.unplannedRequests.length;
  return `<p class="meta no-print report-past">${say(`아직 오지 않은 ${md(m.fourWeeks.payDate)} 지급 주를 지금 자료로 미리 센 예상입니다. 시작 잔액은 ${md(a.until)}까지의 입출금 예정을 모두 반영한 금액입니다. 제출 확정은 그 주가 되면 할 수 있습니다.${n ? `\n자금계획에 없는 지급 요청 ${cnt(n)}건은 출금 합계에 없고, 그 주가 되면 자금 화면에서 고릅니다.` : ""}`)}</p>`;
}

/** 다시 계산한 지급 주에는 그 지급일의 체크만 반영한다. 원본 모델과 현재 주 선택은 그대로 둔다. */
export function checkedReport(model: ReportModel, st: ViewState, checks: PayoutChecks) {
  const saved = checks[model.fourWeeks.payDate.replace(/-/g, "")];
  const off = new Set(saved?.off);
  const payouts = model.payouts.map(p => ({ ...p, checked: !(p.pick && payoutOff(off, p.pick, p.legacyPick)) }));
  return { model: { ...model, payouts }, st: { ...st, added: new Set(saved?.add) } };
}

export function mountReport(el: HTMLElement, backend: Backend & { isView?: () => boolean }, today: () => string, own: { state: () => { data: OwnData | null; st: ViewState; checks?: PayoutChecks; captures: import("../localstore").Captures; minCash: number | null; targets?: Record<string, number>; goals?: Record<string, Record<string, number>>; fixes?: import("../calc/fixes").CheckFixes; corpTax?: import("../calc/cashflow").CashEvent[]; outlooks?: import("../calc/outlook").ReportOutlook[]; loanDue?: import("../calc/loans").LoanDue; loanState?: import("../calc/loans").LoanStates; manualOut?: import("../calc/manualout").ManualOut[] }; partOf?: (ref: string) => string | null }, onEdits?: (e: Edits) => void, mgEl?: HTMLElement, onEvent?: (ev: SiteEvent, undone?: boolean) => void,
  /** side: 보고 옆 칸(내기 전 확인표, 쓰는 쪽이 현황과 같은 결과로 만든다). logToday: 오늘 적은 일지 수. sources: 넣을 항목 「회사 기한」의 신고 일정(결산)과 업무일지. */
  ui: { side: () => string; logToday: () => number; sources?: () => { filings: ExtraCtx["filings"]; entries: Parameters<typeof deadlineHints>[0] }; who?: WhoSource } = { side: () => "", logToday: () => 0 }) {
  let hist: History = { weeks: {}, months: {} };
  let arch: Archive = {};
  let fclog: FcLog = {};
  let extras: ExtraStore = readExtras(null);
  /** 옆 칸 「보고서에 넣을 항목」: 그린 목록과 펼쳐 둔 항목. */
  let extraHtml = "";
  const extraOpen = new Set<string>();
  let ordering = false;   // 넣을 항목 「순서 바꾸기」 중
  let dateDraft: DateDraft = {};   // 기한 넣는 칸에 적던 글(저장되면 비움)
  let loaded = false;
  // 보고 기록·인쇄본·예상 기록은 통째로 다시 쓴다. 못 읽은 기록은 다시 읽힐 때까지 쓰지 않는다(코덱스 검토 보고 H09).
  const g = guardedStore(backend);
  let edits: Edits = {};
  let editing = false;
  /** 「안 쓰는 고침」을 펴 두었으면 다시 그려도 편 채로. */
  const goneOpen = () => !!el.querySelector<HTMLDetailsElement>("#report-edits .ed-unused")?.open;
  let edSt: EditStatus[] = [];   // 지금 보고에서 고친 것의 상태(옆 칸·단추 수·노란 줄이 함께 씀)
  let edOn = "";   // 「고친 곳」에서 골라 보고서에 노랗게 보이는 줄(「종류|열쇠」)
  let openedEdits: Edits = {};   // 줄 고치기 창을 열 때의 고친 값(그사이 다른 기기에서 온 값은 손대지 않은 칸이면 남긴다)
  let drawnAt = "", drawLater = false;   // 마지막에 그린 주소 · 줄 고치기 창이 닫히면 다시 그릴 것이 있음
  let drawn = 0;   // 그린 차례(뒤에서 센 값을 옛 화면에 넣지 않게)
  let sentHtml: string | undefined;   // 이 화면에서 마지막으로 확정한 문서 글
  let confirming = false;   // 제출 확정을 저장하는 중(두 번 눌러 두 판이 남지 않게)
  let whoTried = false, whoWait = false;   // 작성·수신 이름 읽기가 끝났는지(답이 없어도 5초 뒤) · 인쇄 전에 기다리는 중
  const whoDrawn: { report?: string; mgmt?: string } = {};   // 두 화면이 저마다 마지막에 그린 이름
  let edHtml = "";   // 옆 칸 「고친 곳」(지금 보고에만)
  let lastRaw: ReportModel | null = null;   // 지금 화면이 쓰는 원자료 모델(월간은 그 달 모델)
  let shownBasis: (() => MgmtDoc) | null = null;   // 지금 화면에 그린 대표 보고의 근거(누를 때 만든다). 보관본은 그때 근거를 남기지 않아 없음
  let lastMgmt: MgmtDoc | null = null;   // 마지막으로 그린 경영관리 보고(목차·고른 것 인쇄가 씀)
  const picked: Picked = new Map();   // 경영관리 보고에서 고른 근거 묶음·줄(종류·기간을 바꿔도 같은 묶음이면 남음)
  let pickUi: { drawn: () => void } | null = null;   // 목차·고르기(그린 뒤 줄 고르기 칸을 붙임)

  // 브라우저 탭 이름(「PDF로 저장」 때 파일 이름)은 보고서마다 적어 두고, 그 보고서를 보고 있을 때만 바꾼다. 다른 화면에서는 화면 이름이 탭 이름이다(main.ts onShow).
  const titles = { report: "대표 보고", mgmt: "경영관리 보고" };
  const titled = (tab: "report" | "mgmt", t: string) => { titles[tab] = t; if (route(tab)) document.title = t; };
  const route = (tab: "report" | "mgmt" = "report"): { screen: Screen; arg: string } | null => {
    const [t, s = "week", ...rest] = location.hash.slice(1).split("/");
    if (t !== tab) return null;
    const screen = (SCREENS.find(([k]) => k === s)?.[0] ?? "week") as Screen;
    return { screen, arg: decodeURIComponent(rest.join("/")) };
  };

  // 따로 세는 모델: 월간(지금·지난 달 말일까지)과 고른 지급 주(그 출금일 전날 기준). 자료·입력값이 바뀌면 비운다(날이 바뀌면 따로 셈).
  let modelCache: { key: unknown; mc: string; data: Map<string, Job<OwnData | null>> } = { key: null, mc: "", data: new Map() };
  // 담아 두는 것은 계산 일감(slowly.ts): 뒤에서 쉬어 가며 미리 세다가, 화면이 먼저 필요하면 남은 것만 이어서 끝낸다.
  function modelJob(k: string, day: string, extra: { focus?: "month"; until?: string }): Job<OwnData | null> {
    const s = own.state(), at = `${k}|${day}`;
    const key = `${s.minCash}|${JSON.stringify(s.goals ?? s.targets ?? {})}|${JSON.stringify(s.fixes)}|${JSON.stringify(s.corpTax ?? [])}|${JSON.stringify(s.outlooks ?? [])}|${JSON.stringify(s.loanDue ?? {})}|${JSON.stringify(s.loanState ?? {})}|${JSON.stringify(s.manualOut ?? [])}`;
    if (modelCache.key !== s.captures || modelCache.mc !== key) modelCache = { key: s.captures, mc: key, data: new Map() };
    if (!modelCache.data.has(at)) modelCache.data.set(at, job(buildOwnParts(s.captures, day, { minCash: s.minCash, targets: s.targets, ...(s.goals ? { targetsByYear: s.goals } : {}), fixes: s.fixes, corpTax: s.corpTax, outlooks: s.outlooks, loanDue: s.loanDue, loanState: s.loanState, manualOut: s.manualOut, ...extra })));
    return modelCache.data.get(at)!;
  }
  const monthJob = (until?: string) => modelJob(`m|${until ?? ""}`, today(), { focus: "month", ...(until ? { until } : {}) });
  const monthReady = async () => { if (own.state().data) await monthJob().settle(); };
  const monthModel = (until?: string) => monthJob(until).now()?.model ?? null;
  /** 고른 달(YYYY-MM)이 지금 월간 보고 달보다 앞이면 그 달 말일(그때 기준으로 다시 셈), 아니면 지금 것(undefined). 월간 고르기·인쇄본 다시 셈이 함께 쓴다. */
  const pastMonthEnd = (period: string) => { const cur = monthModel()?.lastMonth.month; return cur && period < cur ? endOfMonth(period.replace("-", "")) : undefined; };
  /** 고른 지급 주(YYYY-MM-DD): 그 출금일 전날을 「오늘」로 같은 계산(buildOwn)을 한다. 자료는 지금 모은 것 전부(사용자 카드 2026-12-17). */
  const weekJob = (payDate: string) => modelJob(`w|${payDate}`, isoAddDays(payDate, -1).replace(/-/g, ""), {});
  const weekModel = (payDate: string) => weekJob(payDate).now()?.model ?? null;
  /** 보고서에 쓸 모델과 출금 체크. 따로 센 모델(월간·지난 주)에는 저장된 체크를 다시 입힌다. 대표 보고·경영관리 보고·제출 확정·현황 확인표가 함께 쓴다. */
  function picksOf(base: ReportModel | null, data: OwnData): { model: ReportModel | null; st: ViewState } {
    const { st, checks } = own.state();
    return base && checks && base !== data.model ? checkedReport(base, st, checks) : { model: base, st };
  }
  /** 다음 지급 주(예상) 모델: 이번 주에 고친 값·체크까지 반영한 끝 잔액에서 이어진다. */
  const nextModel = (data: OwnData): ReportModel | null => nextWeekModel(data.model, applyEdits(data.model, edits, "week"), own.state().st);
  /** 고른 기간의 원래 모델. 대표 보고·경영관리 보고·제출 확정이 함께 쓴다. */
  const baseOf = (sc: Screen, ch: Chosen, data: OwnData, until = ch.until): ReportModel | null =>
    ch.next ? nextModel(data) : ch.week ? weekModel(ch.week) : sc === "month" || (sc === "year" && until) ? monthModel(until) : data.model;
  /** 전주 비교에 쓸 지난 보고 숫자. 다음 지급 주의 「전주」는 이번 주 보고: 확정한 것이 있으면 그것, 없으면 지금 이번 주 숫자(기록에는 남기지 않는다). */
  const histOf = (ch: Chosen, data: OwnData): History => {
    const k = data.model.fourWeeks.payDate;
    return !ch.next || hist.weeks[k] ? hist : { ...hist, weeks: { ...hist.weeks, [k]: weekSnap(applyEdits(data.model, edits, "week"), own.state().st) } };
  };
  /** 이 보고에서 고친 것의 상태. 이 보고에 없는 줄은 열어 볼 수 있는 다른 보고(이번 주·다음 지급 주·바로 앞 주·월간)에서 찾아본다. 거기 있으면 쓰는 고침이라 지우자고 하지 않는다. */
  const lastWeek = (data: OwnData) => weekJob(weekBefore(currentPeriod("week", data)));
  const others = (data: OwnData) => [lastWeek(data), monthJob()];
  function editsOf(m: ReportModel, data: OwnData, sc: EditDoc): EditStatus[] {
    try { return editStatus(m, edits, () => [data.model, nextModel(data), ...others(data).map((j) => j.now()?.model ?? null)], sc); }
    // 다른 보고를 못 세면 빠졌는지 알 수 없다: 알리고, 이 자료에 있는 것만으로 보고서는 연다.
    catch (e) { failed("다른 보고에서 고친 줄을 찾지 못했습니다")(e); return liveEdits(editStatus(m, edits, undefined, sc)); }
  }
  /** 이 자료에 없는 고친 줄을 찾는 데 아직 못 센 다른 보고가 있으면 그것들을 세는 일. */
  const lastNeeded = (m: ReportModel, data: OwnData, st = editStatus(m, edits)): (() => Promise<unknown>) | null => {
    if (st.every((x) => x.state !== "자료에 없음")) return null;
    const left = others(data).filter((j) => !j.done());
    return left.length ? async () => { for (const j of left) await j.settle(); } : null;
  };
  /** 다른 보고를 다 세기 전에는 이 자료에 있는 것만 보이고, 다 세면 「자료에서 빠진 것」을 옆 칸에 더한다(그 몇 줄 때문에 보고서가 늦게 열리지 않게). */
  function editsNow(m: ReportModel, data: OwnData, doc: string, sc: EditDoc): EditStatus[] {
    const st = editStatus(m, edits, undefined, sc), last = lastNeeded(m, data, st);
    if (!last) return editsOf(m, data, sc);
    const mine = drawn;
    void last().then(() => {
      if (mine !== drawn) return;   // 그사이 다시 그렸으면 그쪽이 알아서 한다
      edSt = editsOf(m, data, sc);
      edHtml = editsBox(m, edSt, doc, edOn, goneOpen());
      const box = el.querySelector("#report-edits"); if (box) box.outerHTML = edHtml;
    }).catch(failed("보고서 옆 「고친 곳」을 다시 그리지 못했습니다"));
    return liveEdits(st);
  }
  /** 이 주소가 고른 기간. month: 지난 달이면 그 달 말일(until). printed: 인쇄본 보기. */
  function chosen(r: { screen: Screen; arg: string }): Chosen {
    const p = r.screen === "team"
      ? (r.arg.startsWith("@") && r.arg.includes("/p") ? { period: r.arg.split("/")[0], printed: true } : null)
      : parsePeriod(r.screen, r.arg);
    if (!p) return { until: undefined, printed: null, period: "" };
    if (p.printed) {
      const latest = arch[r.screen]?.[p.period];
      const rev = r.arg.split("/")[2];
      const doc = rev ? latest?.previous?.[Number(rev) - 1] : latest;
      return { printed: { period: p.period, doc: doc ?? null }, period: p.period };
    }
    if (r.screen === "year") {   // 작년 연간 보고: 작년 12월 31일까지 장부로 다시 센다(작년 분개장, 사용자 2026-12-04)
      const cy = own.state().data?.model.asOf.slice(0, 4);
      const until = cy && p.period < cy ? `${p.period}1231` : undefined;
      return { until, printed: null, period: until ? p.period : "" };
    }
    if (r.screen === "week") {   // 지난 지급 주: 그 출금일 전날 기준으로 다시 센다
      const now = own.state().data?.model;
      if (now?.nextPay && p.period === now.nextPay.payDate) return { next: true, printed: null, period: p.period };   // 아직 오지 않은 다음 지급 주(예상)
      const week = pickedWeek(p.period, now?.fourWeeks.payDate);
      return week ? { week, printed: null, period: week } : { printed: null, period: "" };
    }
    const until = r.screen === "month" ? pastMonthEnd(p.period) : undefined;
    return { until, printed: null, period: until ? p.period : "" };
  }
  /** 지금 보고의 기간(고르기 목록의 「지금」). */
  function currentPeriod(screen: ArchScreen, data: OwnData): string {
    // 월간: 월간 모델(buildOwn focus month)의 lastMonth.month 와 같은 값 = 장부 기준일의 보고 달. 목록에 달 이름만 쓰려고
    // 월간 모델 전체를 만들지 않는다(2026-12-04 느림 고침: 첫 화면에서 약 1.6초).
    return screen === "week" ? data.model.fourWeeks.payDate : screen === "month" ? isoM(reportMonthOf(data.model.asOf.replace(/-/g, ""))) : data.model.asOf.slice(0, 4);
  }
  function periodOpts(screen: Screen, data: OwnData): { value: string; label: string }[] {
    if (screen === "team") {
      const teams = Object.entries(arch.team ?? {}).sort(([,a], [,b]) => b.at.localeCompare(a.at));
      return teams.length ? [{value:"", label:"현재 팀장 보고"}, ...teams.flatMap(([key, d]) => archiveOptions(d, key, `${d.team} · ${d.asOf}`))] : [];
    }
    const cur = currentPeriod(screen, data);
    // 작년 분개장의 해(첫 줄의 날짜). 지금 보고의 바로 앞 해일 때만 그해 보고를 다시 센다.
    const row = Object.values(own.state().captures.wehago_journal_prev?.parts ?? {}).flatMap((p) => p.rows as Record<string, unknown>[]).find((x) => /^\d{4}/.test(String(x.da_date ?? "")));
    const prevYear = row ? String(row.da_date).slice(0, 4) : undefined;
    return cur ? periodOptions(screen, cur, arch, { ...(prevYear ? { prevYear } : {}), next: data.model.nextPay?.payDate }) : [];
  }

  // 종이 아래 문서번호: @page 는 글 속 값을 못 읽고, 글 속 <style> 은 보안 규칙(CSP)이 막으므로 인쇄 직전에 변수로 넘긴다.
  window.addEventListener("beforeprint", () => {
    document.documentElement.style.setProperty("--doc-no", JSON.stringify(el.querySelector<HTMLElement>(".kdoc-ceo")?.dataset.no ?? ""));
  });
  // 제출 확정할 수 있는 지금 보고(submittable)와 인쇄 창을 닫은 보고(printedKeys). 인쇄 단추든 브라우저 메뉴든 afterprint 로 안다.
  let submittable: { screen: Screen; key: string } | null = null;
  const printedKeys = new Set<string>();
  /** 기록을 못 읽었으면 확정했는지 모르므로 알리지 않는다. */
  const askHtml = () => submittable && g.ok(ARCH) && printedKeys.has(`${submittable.screen}|${submittable.key}`) ? confirmNote(submittable.screen, submittable.key, arch) : "";
  // 다시 그리지 않고 미리 만든 자리(#report-ask)에 글자만 채운다(「확정 완료」 표시·펼친 칸·스크롤을 그대로 두려고).
  window.addEventListener("afterprint", () => {
    if (!route() || !submittable) return;
    printedKeys.add(`${submittable.screen}|${submittable.key}`);
    const ask = el.querySelector("#report-ask");
    if (ask) ask.innerHTML = askHtml();
  });
  /** 조작 줄 아래 두 칸: 보고 | 옆 칸. 옆 칸은 확인표를 다시 셀 때 따로 갈아 끼운다(drawSide). */
  const withSide = (bar: string, main: string) => `${bar}<div class="rp-wrap"><div class="rp-main">${main}</div><aside id="report-side" class="no-print" aria-label="보고서 옆 칸">${extraHtml}<div id="report-check">${ui.side()}</div>${edHtml}${printedNav(confirmedList(arch), location.hash)}</aside></div>`;
  /** 이름을 끝내 못 읽음: 문서의 이름이 적어 둔 것인지 알 수 없다. */
  const whoMiss = () => whoTried && ui.who?.get().known === false;
  /** 문서에 그리는 글 그대로 견준다(결재란은 직함만 써서, 「작성 / 수신」 글이 같아도 다를 수 있다). */
  const whoKey = () => { const p = ui.who?.get().paper; return `${whoMiss()}|${whoLine(p)}|${signBox(p)}`; };
  /** 업무일지가 바뀌었을 때: 작성·수신 이름이 달라졌을 때만 다시 그린다. */
  function whoChanged() {
    const k = whoKey();
    if (whoDrawn.mgmt !== undefined && whoDrawn.mgmt !== k) drawMgmt();
    if (whoDrawn.report !== undefined && whoDrawn.report !== k) void keepSide(draw);
  }
  void ui.who?.settle().then(() => { whoTried = true; whoChanged(); });
  /** 인쇄 전: 이름을 다 읽고 화면에 그렸는지. 기다리는 동안 다른 화면으로 갔거나 이미 기다리는 중이면 인쇄하지 않는다. */
  async function printReady(): Promise<boolean> {
    if (whoWait) return false;
    const at = location.hash;
    whoWait = true;
    try { await ui.who?.settle(); } finally { whoWait = false; }
    if (location.hash !== at) return false;
    try { drawnNow(); return true; } catch (e) { failed("인쇄하지 않았습니다")(e); return false; }
  }
  /** 종이로 남길 글(인쇄·확정)은 화면의 글이다: 방금 바뀐 이름까지 그리고, 줄을 고치는 창 때문에 그리지 못하면 까닭을 던진다. */
  function drawnNow() {
    whoChanged();
    if (rowOpen()) throw new Error("줄을 고치는 창이 열려 있어 바뀐 내용을 아직 그리지 못했습니다. 창을 닫은 뒤 다시 누르세요");
  }
  /** 지금 보는 보고에서 줄을 고치는 창이 열려 있는지. */
  const rowOpen = () => location.hash === drawnAt && !!el.querySelector("#ed-dialog[open]");
  function drawSide() { const box = el.querySelector("#report-check"); if (box) box.innerHTML = ui.side(); }
  function draw() {
    const r = route();
    if (!r) return;
    // 줄을 고치는 창이 열려 있으면 닫힐 때 그린다: 이름이 오거나 자료를 다시 계산해도 적던 값이 사라지지 않게.
    if (rowOpen()) { drawLater = true; return; }
    drawLater = false; drawnAt = location.hash;
    submittable = null; shownBasis = null;
    extraHtml = "";
    edHtml = ""; drawn++; whoDrawn.report = whoKey();
    const rows = listRows();
    const { data, captures } = own.state();
    const link = `<a class="report-basis" href="#mgmt/${r.screen}${r.arg ? `/${encodeURIComponent(r.arg)}` : ""}">근거 보기</a>`;
    titled("report", "대표 보고");   // 아래에서 문서를 그리면 그 제목으로 바꾼다
    if (!data) { el.innerHTML = withSide(reportBar({ tab: "report", screen: r.screen, rows, state: "<b>자료 없음</b>" }), `<section class="block"><h2>대표 보고</h2><p class="meta">분개장을 수집하면 만듭니다.</p></section>`); return; }
    const asOf = `장부 ${md(data.model.asOf)}까지`;
    // 자금계획이 없거나 자료가 오래됐으면 대표 보고를 만들지 않는다(인쇄 단추도 숨김).
    const blocks = reportBlocks(captures, data.model.asOf, today(), r.screen === "team" ? "team" : "ceo");
    if (blocks.length) {
      el.innerHTML = withSide(reportBar({ tab: "report", screen: r.screen, rows, state: `<b>만들지 않음</b> · ${asOf}`, link }), `<section class="block report-block" role="alert"><h2>대표 보고를 만들지 않았습니다</h2><ul>${blocks.map((b) => `<li>${say(b)}</li>`).join("")}</ul><p class="meta">${sayHtml(`틀린 잔액이 대표에게 나가지 않도록 막았습니다. 자료를 다시 수집하면 바로 만듭니다. 숫자는 <a href="#money/cash">자금 현황</a>에서 볼 수 있습니다.`)}</p></section>`);
      return;
    }
    const ch = chosen(r);
    const sel = ch.printed ? r.arg : ch.period;
    const per = { periodId: "report-period", options: periodOpts(r.screen, data), sel };
    // 인쇄본: 그때 대표에게 낸 문서 그대로(수정·근거 보기 없음, 다시 인쇄는 됨).
    if (ch.printed) {
      const d = ch.printed.doc;
      el.innerHTML = d
        ? withSide(reportBar({ tab: "report", screen: r.screen, rows, ...per, state: `<b>${d.confirmed ? "제출 확정본" : "이전 인쇄본"}</b> · ${md(seoulDayOf(d.at))} · 그때 장부 ${md(d.asOf)}까지`, printId: "report-reprint" }), `<p class="meta no-print report-past">${md(seoulDayOf(d.at))}에 ${d.confirmed ? "제출 확정한 문서입니다." : "인쇄를 요청한 문서입니다. 제출 여부는 확인되지 않았습니다."} 그 뒤 장부가 바뀌었으면 지금 숫자와 다를 수 있습니다.</p><div class="report-doc">${basisHref(d.html, r.screen, ch.printed.period)}</div>`)
        : withSide(reportBar({ tab: "report", screen: r.screen, rows, ...per, state: "<b>인쇄본 없음</b>" }), `<section class="block"><h2>인쇄본 없음</h2><p class="meta">이 기간에 인쇄한 보고가 없습니다.</p></section>`);
      lastRaw = null;
      titled("report", docTitle(el) ?? `대표 보고 ${SCREENS.find(([k]) => k === r.screen)![1]} 인쇄본`);
      return;
    }
    const base = baseOf(r.screen, ch, data);
    const { model: raw, st } = picksOf(base, data);
    if (!raw) { el.innerHTML = withSide(reportBar({ tab: "report", screen: r.screen, rows, ...per, state: `<b>자료 없음</b> · ${asOf}` }), ""); return; }
    const yp = r.screen === "year" && raw.past ? raw.asOf.slice(0, 4) : "";
    const past = yp ? `<p class="meta no-print report-past">${say(`${yp}년 장부로 재계산한 연간 보고입니다(지금 장부일 ${md(raw.past!.latest)}). 그때 자금계획은 남아 있지 않아 앞날 항목은 비웁니다.${arch.year?.[yp] ? `\n당시 문서는 기간 칸에서 보관본을 고르세요.` : ""}`)}</p>`
      : raw.past ? `<p class="meta no-print report-past">${say(`${md(raw.lastMonth.month + "-01")}~${md(raw.asOf)} 장부로 재계산한 ${+raw.lastMonth.month.slice(5)}월 보고입니다(지금 장부일 ${md(raw.past.latest)}). 그때 자금계획은 남아 있지 않아 앞으로 6개월 항목은 비웁니다.${arch.month?.[raw.lastMonth.month] ? `\n당시 문서는 기간 칸에서 보관본을 고르세요.` : ""}`)}</p>`
      : ch.next ? nextNote(raw) : ch.week ? weekNote(ch.week, captures) : "";
    // 대표 보고에서 고친 값을 덮어쓴 사본으로 그린다(본인 확인표 모델은 그대로).
    lastRaw = raw.past ? null : raw;
    const m = applyEdits(raw, edits, r.screen);
    const mh = withHistory(m, histOf(ch, data), ui.who?.get().paper, arch);
    const ex = extraCtx(m, base, data, !!(ch.week || ch.next));
    if (r.screen !== "team") extraHtml = basisHref(extrasPanel(extras, r.screen, mh, ex, { open: extraOpen, readonly: !!backend.isView?.(), draft: dateDraft, ordering }), r.screen, r.arg);
    shownBasis = () => mgmtDoc(r.screen, mh, st, r.arg, { ceo: [], edits: [], missing: [], extras: { store: everyExtra(extras), ctx: ex } });
    const doc = basisHref(linked(ceoDoc(r.screen, mh, st, r.arg, ex), m, data.model), r.screen, r.arg);
    const fc = r.screen === "week" && !ch.next ? accuracyNote(m, fclog, hist) : "";
    const tip = editing ? `<p class="meta no-print report-edit-tip">${sayHtml(`테두리 친 줄을 누르면 고칩니다. 원자료는 그대로 두고 대표 보고에만 씁니다. 고친 것은 보고서 옆 「고친 곳」에 모입니다.`)}</p>` : "";
    edSt = raw.past ? [] : editsNow(raw, data, doc, r.screen);
    const ed = raw.past ? false : editing;
    const state = yp ? `<b>${yp}년 다시 셈</b> · 장부 ${md(raw.asOf)}까지` : ch.next ? `<b>${md(raw.fourWeeks.payDate)} 지급 주 · 예상</b> · 장부 ${md(raw.asOf)}까지` : ch.week ? `<b>${md(raw.fourWeeks.payDate)} 지급 주</b> · 장부 ${md(raw.asOf)}까지 · * 표시는 잠정` : raw.past ? `<b>${+raw.lastMonth.month.slice(5)}월 다시 셈</b> · 장부 ${md(raw.asOf)}까지` : `<b>지금 보고</b> · ${asOf} · * 표시는 잠정`;
    const canConfirm = !backend.isView?.() && !ed && !ch.next &&   // 예상은 낸 보고가 아니라 확정·비교 기록으로 남기지 않는다
      (r.screen !== "team" || !!teamOf(m,r.arg));
    const printId = raw.past && !yp ? "report-reprint" : "report-print";
    const key = canConfirm && printId === "report-print" ? submitKey(r.screen, m, r.arg) : "";
    if (key) submittable = { screen: r.screen, key };
    const bar = reportBar({ tab: "report", screen: r.screen, rows, ...per, state, link: raw.past ? "" : link, edit: raw.past ? null : editing, printId, canConfirm, who: !!ui.who && !backend.isView?.(), edits: liveEdits(edSt).length, miss: data.missing.length });
    if (!raw.past) edHtml = editsBox(raw, edSt, doc, edOn, goneOpen());
    el.innerHTML = `${withSide(bar, `<div class="no-print" id="report-ask" role="status">${askHtml()}</div>${whoMiss() ? whoMissHtml("report-who-miss") : ""}${past}${fc}${ed ? tip : ""}${jumpHtml(headingsOf(doc))}<div class="report-doc${ed ? " editing" : ""}">${doc}</div>`)}<dialog class="ed-dialog" id="ed-dialog"></dialog>`;
    if (!raw.past) markEdits();
    // 방금 확정한 문서와 글이 같으면 「확정 완료」. 그 뒤 자료가 다시 계산돼 새로 그려도 풀리지 않고, 이름이나 숫자가 달라지면 다시 확정할 수 있다.
    const sent = el.querySelector<HTMLButtonElement>("#report-confirm");
    if (sent && sentHtml !== undefined && sentHtml === docHtml()) { sent.textContent = "확정 완료"; sent.disabled = true; }
    titled("report", docTitle(el) ?? `대표 보고 ${SCREENS.find(([k]) => k === r.screen)![1]}`);
  }

  /** 본인이 고른 항목(extras.ts)의 자료. 신고 일정은 오늘 기준이라 지난 보고를 다시 셀 때는 넘기지 않는다. 대표 보고와 그 근거가 함께 쓴다. */
  function extraCtx(m: ReportModel, base: ReportModel | null, data: OwnData, otherWeek: boolean): ExtraCtx {
    const src = ui.sources?.();
    return { filings: otherWeek || m.past ? null : src?.filings ?? null, dates: extras.dates, hints: deadlineHints(src?.entries ?? [], extras.dates), projects: base === data.model ? m.projects : applyEdits(data.model, edits).projects };
  }
  /** 대표 보고 한 장(고른 항목까지). 화면과 경영관리 보고의 대조가 같은 글을 쓴다. */
  function ceoDoc(sc: Screen, m: ReportModel, st: ViewState, arg: string, ex: ExtraCtx): string {
    if (sc === "team") return renderTeam(m, arg);
    const added = chosenExtras(extras, sc, m, ex);
    return sc === "week" ? renderCeoWeek(m, st, added) : sc === "month" ? renderCeoMonth(m, st, added) : renderCeoYear(m, st, added);
  }
  const mgmtDoc = (sc: Screen, m: ReportModel, st: ViewState, arg: string, ctx: MgmtCtx): MgmtDoc =>
    sc === "week" ? renderMgmtWeek(m, st, ctx) : sc === "month" ? renderMgmtMonth(m, ctx) : sc === "year" ? renderMgmtYear(m, ctx) : renderMgmtTeam(m, arg, ctx);
  /** 숫자 링크를 근거 화면에 실제로 있는 줄로만(docs.ts linkToOwn). */
  const linked = (html: string, m: ReportModel, now: ReportModel) => linkToOwn(html, m, now, (ref) => !own.partOf || own.partOf(ref) !== null);
  /** 「경영관리 보고」(#mgmt/…): 대표 보고와 같은 모델(고친 값·지난 보고 포함)로 근거를 그리고, 대표 보고 숫자를 모두 대조한다. */
  let mgmtTurn = 0;
  function drawMgmt() {
    mgmtTurn++;
    const r = route("mgmt");
    if (!r || !mgEl) return;
    whoDrawn.mgmt = whoKey();
    const { data, captures } = own.state();
    const sub = r.arg ? `/${encodeURIComponent(r.arg)}` : "";
    const link = `<a class="report-basis" href="#report/${r.screen}${sub}">대표 보고로</a>`;
    const bar = (o: Partial<BarOpts> & { state: string }) => reportBar({ tab: "mgmt", screen: r.screen, rows: listRows(), link, ...o });
    titled("mgmt", "경영관리 보고");
    if (!data) { mgEl.innerHTML = `${bar({ state: "<b>자료 없음</b>" })}<section class="block"><h2>경영관리 보고</h2><p class="meta">분개장을 수집하면 만듭니다.</p></section>`; return; }
    const blocks = reportBlocks(captures, data.model.asOf, today(), r.screen === "team" ? "team" : "ceo");
    if (blocks.length) {
      mgEl.innerHTML = `${bar({ state: `<b>만들지 않음</b> · 장부 ${md(data.model.asOf)}까지` })}<section class="block report-block" role="alert"><h2>경영관리 보고를 만들지 않았습니다</h2><ul>${blocks.map((b) => `<li>${say(b)}</li>`).join("")}</ul><p class="meta">${sayHtml(`대표 보고를 만들지 않은 것과 같은 이유입니다. 숫자는 <a href="#money/cash">자금 현황</a>에서 볼 수 있습니다.`)}</p></section>`;
      return;
    }
    const ch = chosen(r);
    const base = baseOf(r.screen, ch, data, r.screen === "month" && ch.printed ? pastMonthEnd(ch.printed.period) : ch.until);
    const per = { periodId: "mgmt-period", options: periodOpts(r.screen, data).filter((x) => !x.value.includes("/p")), sel: ch.printed ? ch.printed.period : ch.period };
    const { model: raw, st } = picksOf(base, data);
    if (!raw) { mgEl.innerHTML = bar({ ...per, state: "<b>자료 없음</b>" }); return; }
    // 고친 줄이 이번 자료에 없어 다른 보고를 세야 하면 다 센 뒤에 그린다(근거 문서는 빠진 줄까지 한 번에 담아야 한다).
    const last = lastNeeded(raw, data);
    if (last) { const mine = ++mgmtTurn; mgEl.innerHTML = bar({ ...per, state: "계산하는 중입니다." }); void last().then(() => { if (mine === mgmtTurn) drawMgmt(); }).catch(failed("경영관리 보고를 그리지 못했습니다")); return; }
    const m = raw.past ? raw : applyEdits(raw, edits, r.screen);
    const mh = withHistory(m, histOf(ch, data), ui.who?.get().paper, arch);
    const ex = extraCtx(m, base, data, !!(ch.week || ch.next));
    // 대표 보고를 같은 방법으로(고른 항목까지) 그려 누르는 숫자를 모두 모은다(화면에는 내지 않음).
    const ceo = collectFigures(() => ceoDoc(r.screen, mh, st, r.arg, ex)).figs;
    const ctx: MgmtCtx = { ceo, edits: editsOf(raw, data, r.screen), missing: data.missing, extras: { store: extras, ctx: ex } };
    const doc = mgmtDoc(r.screen, mh, st, r.arg, ctx);
    lastMgmt = doc;
    const bad = doc.rec.filter((x) => !x.ok).length;
    const picker = r.screen === "team" && mh.teams.length ? teamPicker(mh, teamOf(mh, r.arg)?.id ?? r.arg, "mgmt-team-pick", "rv-per rv-team", true) : "";
    const warn = bad ? `<p class="meta no-print report-miss mg-bad" role="alert">${sayHtml(`대표 보고 숫자 ${cnt(bad)}개가 근거 합계와 어긋나 인쇄를 막았습니다. 붙임 1 대조표를 보세요.`)}</p>` : "";
    const yp = r.screen === "year" && raw.past ? raw.asOf.slice(0, 4) : "";
    const past = yp ? `<p class="meta no-print report-past">${yp}년 장부로 다시 센 근거입니다(지금 장부일 ${md(raw.past!.latest)}).</p>` : raw.past ? `<p class="meta no-print report-past">${+raw.lastMonth.month.slice(5)}월 말일까지 장부로 다시 센 근거입니다(지금 장부일 ${md(raw.past.latest)}).</p>` : r.screen !== "month" && ch.printed ? `<p class="meta no-print report-past">인쇄본의 근거는 남기지 않아 지금 보고의 근거를 보입니다.</p>` : ch.next ? nextNote(raw) : ch.week ? weekNote(ch.week, captures) : "";
    const state = `<b>${bad ? `어긋남 ${cnt(bad)}개` : `대조 ${cnt(doc.rec.length)}개 모두 일치`}</b> · ${yp ? `${yp}년 다시 셈` : raw.past ? `${+raw.lastMonth.month.slice(5)}월 말일까지 다시 셈` : `장부 ${md(raw.asOf)}까지`}`;
    prunePicked(picked, doc.bases);
    // 고른 것만 인쇄·근거 전표 줄까지(사용자 2026-12-17). 어긋남이 있으면 인쇄를 모두 막는다.
    // 왼쪽 칸: 인쇄 고르기(고른 것만 인쇄·근거 전표 줄까지) + 근거 목차. 위 줄은 「전체 인쇄」만(위 줄이 넘치지 않게).
    const tools = bad ? "" : `<div class="mg-print"><button type="button" class="rv-btn pri" id="mgmt-print-pick"${picked.size ? "" : " disabled"}>고른 <b>${picked.size}</b>개 인쇄</button><label class="rv-chk" title="켜면 전체 인쇄에도 근거 전표 목록을 펼칩니다(고른 것만 인쇄는 늘 펼침)"><input type="checkbox" id="mgmt-ev"> 근거 전표 줄까지 <span class="mg-evn" id="mgmt-ev-n"></span></label></div>`;
    mgEl.innerHTML = `${bar({ ...per, extra: picker, state, printId: bad ? null : "mgmt-print", printLabel: "전체 인쇄" })}${warn}${whoMiss() ? whoMissHtml("mgmt-who-miss") : ""}${past}<div class="mg-wrap"><aside class="mg-side no-print">${tools}${tocHtml(doc.bases, doc.rec, picked)}</aside>${jumpHtml(doc.bases.map((b) => [`mgb-${b.id}`, esc(`${b.no} ${b.title}`)]))}<div class="report-doc">${linked(doc.html, m, data.model)}</div></div>`;
    const evN = mgEl.querySelectorAll(".mgdoc table.mg-evt tbody tr").length, evEl = mgEl.querySelector("#mgmt-ev-n");
    if (evEl) evEl.textContent = evN ? `(${cnt(evN)}줄, 약 ${cnt(evPages(evN))}쪽 더)` : "(없음)";
    pickUi?.drawn();
    titled("mgmt", docTitle(mgEl) ?? `경영관리 보고 ${SCREENS.find(([k]) => k === r.screen)![1]}`);
  }

  async function saveSnap(): Promise<{ payDate?: string; month?: string; year?: string; undo?: () => Promise<{ ok: boolean; still?: boolean }> } | null> {
    const r = route(); const { data, captures } = own.state();
    if (!r || !data) return null;
    if (reportBlocks(captures, data.model.asOf, today(), r.screen === "team" ? "team" : "ceo").length) return null;
    const out: { payDate?: string; month?: string; year?: string; undo?: () => Promise<{ ok: boolean; /** 같은 날 확정한 앞 판이 남음 */ still?: boolean }> } = {};
    // 연간: 1월에 장부로 다시 센 작년 보고도 제출본으로 남긴다(연도 넘어갈 때 점검 #23). 열쇠·장부일은 그 보고의 해·장부일.
    const yUntil = r.screen === "year" ? chosen(r).until : undefined;
    if (r.screen === "year") out.year = yUntil ? yUntil.slice(0, 4) : data.model.asOf.slice(0, 4);
    const ch = chosen(r), wk = ch.week;
    if (ch.next) return null;   // 다음 지급 주(예상)는 확정하지 않는다
    const base = baseOf(r.screen, ch, data, yUntil);
    const { model, st } = picksOf(base, data);
    const html = docHtml();
    if (!model || !html || !g.ok(HIST) || !g.ok(ARCH) || !g.ok(EDITS_KEY) || !g.ok(EXTRAS_KEY) || backend.isView?.()) return null;
    const m = applyEdits(model, edits, r.screen);
    const w = r.screen === "week" ? { ...weekSnap(m, st), ...(wk ? { rebuilt: true as const } : { at: new Date().toISOString() }) } : null;
    const month = r.screen === "month" ? monthSnap(m) : null;
    const team = r.screen === "team" ? teamOf(m, r.arg) : null;
    if (w) out.payDate = w.payDate;
    if (month) out.month = month.month;
    const key = submitKey(r.screen, m, r.arg);
    if (!key) return null;
    const doc = { html, at: new Date().toISOString(), asOf: model.asOf, confirmed: true, ...(team ? {team:team.name} : {}) };
    // 다른 탭이 확정한 기간을 남기고, 비교용 숫자와 문서를 한 트랜잭션으로 저장한다.
    let nextHist!: History, nextArch!: Archive, was!: History;
    await changeStored(backend, [HIST, ARCH], values => {
      const h = values.get(HIST) as History | undefined;
      was = { weeks: {...h?.weeks}, months: {...h?.months} };
      nextHist = { weeks: {...h?.weeks}, months: {...h?.months} };
      if (w) nextHist.weeks[w.payDate] = { ...w, of: doc.at };
      if (month) nextHist.months[month.month] = { ...month, of: doc.at };
      nextArch = addArchive((values.get(ARCH) ?? {}) as Archive, r.screen, key, doc);
      return new Map<string,unknown>([[HIST,nextHist],[ARCH,nextArch]]);
    });
    hist = nextHist;
    arch = nextArch;
    sentHtml = html;   // 실제로 보관한 글
    out.undo = async () => {
      let ok = false;
      await changeStored(backend, [HIST, ARCH], values => {
        const a = (values.get(ARCH) ?? {}) as Archive, left = dropArchive(a, r.screen, key, doc.at);
        ok = left !== a;
        if (!ok) return new Map();
        const h = values.get(HIST) as History | undefined, back = { weeks: {...h?.weeks}, months: {...h?.months} };
        if (w) { if (was.weeks[w.payDate]) back.weeks[w.payDate] = was.weeks[w.payDate]!; else delete back.weeks[w.payDate]; }
        if (month) { if (was.months[month.month]) back.months[month.month] = was.months[month.month]!; else delete back.months[month.month]; }
        hist = back; arch = left;
        return new Map<string,unknown>([[HIST,back],[ARCH,left]]);
      });
      if (ok && sentHtml === html) sentHtml = undefined;
      return { ok, still: confirmedOn(arch, r.screen, key, seoulDayOf(doc.at)) };
    };
    return out;
  }

  /** 보고서 목록 칸의 줄(대표 주간·월간·연간, 경영관리 보고). 값은 각 보고 화면과 같은 모델에서. */
  function listRows(): ReportRow[] {
    const { data, captures } = own.state();
    if (!data) return [];
    const blocks = reportBlocks(captures, data.model.asOf, today(), "ceo");
    const rows: ReportRow[] = (["week", "month", "year"] as ArchScreen[]).map((sc) => {
      const cur = currentPeriod(sc, data);
      const nEd = liveEdits(editStatus(data.model, edits, undefined, sc)).length;   // 이 자료에 있는 것만 세므로 다른 주를 볼 까닭이 없다(볼 때마다 지난주 보고를 통째로 세지 않게)
      const label = sc === "week" ? (cur ? `${md(cur)} 지급 주` : "이번 주") : sc === "month" ? (cur ? `${+cur.slice(5, 7)}월` : "지난 달") : `${cur}년 누계`;
      const a = arch[sc] ?? {};
      const done = cur && a[cur]?.confirmed ? a[cur] : undefined;
      const status = blocks.length ? `만들지 못함 · ${blocks[0]}` : done ? `제출함 ${md(seoulDayOf(done.at))}` : `제출 전${nEd ? ` · 고친 곳 ${nEd}` : ""}`;
      return { kind: `대표 ${SCREENS.find(([k]) => k === sc)![1]} 보고`, period: label, status: sc === "week" && !blocks.length && !done ? `${cur ? dowOf(cur) : "금"}요일 제출 · ${status}` : status, tone: blocks.length ? "bad" : done ? "ok" : "warn", open: `#report/${sc}`, ...(cur ? { key: cur } : {}), ...(sc === "week" && cur ? { due: cur } : {}) };
    });
    const mg = lastMgmt as { rec: { ok: boolean }[] } | null;
    rows.push({ kind: "경영관리 보고", period: "대표 보고 근거", status: mg ? `근거 대조 ${mg.rec.filter((x) => x.ok).length}/${mg.rec.length} 맞음` : "열면 장부와 대조", tone: mg ? (mg.rec.every((x) => x.ok) ? "ok" : "warn") : "info", open: "#mgmt/week" });
    const n = ui.logToday();   // 업무 보고 상태: 오늘 일지를 적었는지
    rows.push({ kind: "업무 보고", period: "주간·월간·연간", status: n ? `오늘 ${cnt(n)}건 적음` : "오늘 일 아직 안 적음", tone: n ? "ok" : "warn", open: "#log/report", log: true });
    return rows;
  }

  let logLoaded = false;
  async function loadLog() {
    const v = (await g.get(FCLOG, "예상 기록")) as FcLog | null;
    fclog = v && typeof v === "object" ? v : {};
    logLoaded = g.ok(FCLOG);
  }
  /** 예상 기록(제안 1): 자료를 받을 때마다 지금 보는 4주 예상 잔액을 장부일 한 줄로 남긴다.
   *  대표 보고를 만들지 못하는 자료(자금계획 없음·오래됨)면 남기지 않는다. 숫자는 대표 보고와 같은 것(고친 값 포함). */
  async function record(): Promise<void> {
    const { data, st, captures } = own.state();
    if (!data || reportBlocks(captures, data.model.asOf, today(), "ceo").length) return;
    if (!logLoaded) await loadLog();
    if (!loaded) { const e = await g.get(EDITS_KEY, "보고서 고친 값"); if (!g.ok(EDITS_KEY)) return; edits = readEdits(e); }
    if (!g.ok(FCLOG)) return;   // 예상 기록을 못 읽었으면 남기지 않는다(빈 기록으로 덮지 않게)
    const w = weekSnap(applyEdits(data.model, edits), st);
    if (!w.fc || w.opening == null) return;   // 통장 잔액을 모르는 자료
    const snap = { asOf: data.model.asOf, at: new Date().toISOString(), opening: w.opening, fc: w.fc, plan: w.plan ?? [] };
    if (sameSnap(fclog[snap.asOf], snap)) return;
    fclog = addSnap(fclog, snap);
    await g.set(FCLOG, fclog, "예상 기록을 저장하지 못했습니다");
  }

  /** toLog=false: 다른 기기에서 받아 온 것(클라우드 직접 정한 값). 오늘 이 기기에서 고친 것이 아니므로 업무일지 후보로 남기지 않는다. */
  async function saveEdits(next: Edits, toLog = true, replace = false, old = edits): Promise<boolean> {
    // 다른 탭이 그 사이 저장한 줄을 지우지 않게 저장소 값을 다시 읽어 이 탭에서 바뀐 줄만 반영한다(클라우드 되살리기는 통째로).
    // 고친 값의 읽기·쓰기 실패는 updateStored 가 알리고 넘긴다 → 저장 안 된 고침은 화면·업무일지에 남기지 않는다.
    if (replace) { await backend.set(EDITS_KEY, next); edits = next; }   // 복원: 저장하지 못하면 실패를 넘겨 복원이 멈추게
    else {
      try { edits = await updateStored(backend, EDITS_KEY, readEdits, (cur) => mergeEdits(cur, old, next)); }
      catch { return false; }
    }
    // 새로 고친 줄은 업무일지 후보로(줄마다 하루 한 번) — 저장된 뒤에만.
    const at = new Date().toISOString();
    if (toLog) for (const [id, x] of Object.entries(next)) if (old[id]?.at !== x.at && x.at) {
      const f = FIELDS[x.kind]; onEvent?.(editEvent({ at, kind: x.kind, key: x.key, title: f.title, label: f.fields.find((y) => y.field === x.field)?.label ?? x.field }));
    }
    onEdits?.(edits);
    draw();
    drawMgmt();
    return true;
  }
  /** 옆 칸에서 누른 것으로 다시 그릴 때: 옆 칸이 구른 자리를 지키고 focus 가운데 먼저 있는 것으로 초점을 돌려준다. */
  async function keepSide(redraw: () => void | Promise<void>, ...focus: string[]) {
    const top = el.querySelector("#report-side")?.scrollTop ?? 0;
    await redraw();
    const side = el.querySelector("#report-side");
    if (side) side.scrollTop = top;
    focus.map((f) => el.querySelector<HTMLElement>(f)).find((x) => x)?.focus({ preventScroll: true });
  }
  /** 넣을 항목·직접 넣은 기한을 저장하고 보고서와 옆 칸을 다시 그린다. 저장하지 못하면 알리고(updateStored) 화면은 저장된 값 그대로 되돌린다. 저장했으면 true. */
  async function saveExtras(apply: (cur: ExtraStore) => ExtraStore, ...focus: string[]): Promise<boolean> {
    let ok = false;
    try { extras = await updateStored(backend, EXTRAS_KEY, readExtras, apply); ok = true; } catch { /* updateStored 가 알림 */ }
    await keepSide(draw, ...focus);
    return ok;
  }
  /** 고친 값을 원래대로 돌리는 저장: 아래 알림에서 도로 넣을 수 있다. 그사이 다시 고친 줄은 건드리지 않는다. */
  async function clearEdits(next: Edits, said = "고친 값을 원래대로 돌렸습니다.") {
    const was = edits, gone = Object.keys(was).filter((id) => JSON.stringify(was[id]) !== JSON.stringify(next[id]));
    if (!(await saveEdits(next)) || !gone.length) return;
    toast(said, () => {
      const back = { ...edits };
      for (const id of gone) if (JSON.stringify(edits[id]) === JSON.stringify(next[id])) back[id] = was[id]!;
      void keepSide(async () => { if (await saveEdits(back, false)) toast("고친 값을 다시 넣었습니다."); });
    });
  }
  function openEdit(kind: EditKind, key: string) {
    const dlg = el.querySelector<HTMLDialogElement>("#ed-dialog");
    if (!lastRaw || !dlg) return;
    const html = editForm(lastRaw, edits, kind, key, route()?.screen);
    if (!html) return;
    dlg.innerHTML = html;
    openedEdits = edits;
    dlg.showModal?.();
    if (!dlg.showModal) dlg.setAttribute("open", "");
    dlg.querySelector<HTMLElement>("input,select")?.focus();
  }

  /** 보고서의 고친 줄 표시(화면에만): 고친 줄 이름에 노란 밑줄, 옆 칸에서 고른 줄은 노란 바탕. 낸 문서로 남길 글에는 넣지 않는다(docHtml). */
  function markEdits() {
    const has = new Set(liveEdits(edSt).map(editRowId));
    if (!has.has(edOn)) edOn = "";   // 되돌린 줄은 더 노랗게 두지 않는다
    el.querySelectorAll<HTMLElement>(".report-doc [data-edit]").forEach((tr) => { tr.classList.toggle("ed-has", has.has(tr.dataset.edit!)); tr.classList.toggle("ed-on", !!edOn && tr.dataset.edit === edOn); });
    el.querySelectorAll<HTMLElement>("[data-ed-go]").forEach((b) => { const on = b.dataset.edGo === edOn; b.setAttribute("aria-pressed", String(on)); b.closest("tr")!.classList.toggle("on", on); });
  }
  /** 지금 그린 보고서 글(화면 표시를 뺀 것). */
  function docHtml(): string | undefined {
    const doc = el.querySelector(".report-doc")?.cloneNode(true) as HTMLElement | undefined;
    doc?.querySelectorAll(".ed-has, .ed-on").forEach((x) => { x.classList.remove("ed-has", "ed-on"); if (!x.classList.length) x.removeAttribute("class"); });
    return doc?.innerHTML;
  }
  addEventListener("hashchange", () => { edOn = ""; });
  // ◀▶: 기간 칸을 옆 기간으로 바꾸고 바꾼 것처럼 알린다(아래 change 처리로 주소가 바뀜).
  const stepClick = (root: HTMLElement) => root.addEventListener("click", (e) => {
    const b = (e.target as HTMLElement).closest<HTMLButtonElement>("[data-step]");
    if (!b || b.disabled) return;
    const [id, v = ""] = b.dataset.step!.split("|");
    const sel = root.querySelector<HTMLSelectElement>(`#${id}`);
    if (!sel) return;
    sel.value = v;
    sel.dispatchEvent(new Event("change", { bubbles: true }));
  });
  stepClick(el);
  el.addEventListener("click", async (e) => {
    const t = e.target as HTMLElement;
    if (t.id === "report-print") { if (await printReady()) print(); return; }
    if (t.dataset.edPast !== undefined) { const i = t.closest("form")?.querySelector<HTMLInputElement>(`[name="${t.dataset.edTo}"]`); if (i) { i.value = t.dataset.edPast; i.focus(); } return; }
    if (t.id === "report-who") { ui.who?.edit(); return; }
    if (t.dataset.exOrder !== undefined) { ordering = !ordering; await keepSide(draw, "[data-ex-order]"); return; }
    if (t.dataset.exMove) {
      const id = t.closest<HTMLElement>("li[data-extra]")!.dataset.extra as ExtraId, by = t.dataset.exMove === "-1" ? -1 : 1, scr = route()?.screen;
      if (scr && scr !== "team") await saveExtras((cur) => moveExtra(cur, id, scr, by), `li[data-extra="${id}"] [data-ex-move="${by}"]:not([disabled])`, `li[data-extra="${id}"] [data-ex-move]:not([disabled])`);
      return;
    }
    if (t.dataset.dateDel) { const id = t.dataset.dateDel; await saveExtras((cur) => ({ ...cur, dates: cur.dates.filter((d) => d.id !== id) }), '[data-extra="deadlines"] summary'); return; }
    if (t.dataset.dateFill) {   // 업무일지에서 찾은 후보: 내용만 채우고 날짜는 본인이 넣는다
      const f = el.querySelector<HTMLFormElement>("form[data-extra-date]");
      if (f) { f.querySelector<HTMLInputElement>('[name="what"]')!.value = t.dataset.dateFill; dateDraft = { ...dateDraft, what: t.dataset.dateFill }; f.querySelector<HTMLInputElement>('[name="date"]')!.focus(); }
      return;
    }
    if (t.id === "report-confirm" && t instanceof HTMLButtonElement) {
      const r = route();
      if (!r || t.disabled || confirming) return;
      const key = submittable?.key, same = () => submittable?.key === key && submittable?.screen === r.screen && route()?.screen === r.screen;
      confirming = t.disabled = true;
      try {
        const w = await ui.who?.settle();
        if (!same()) throw new Error(route()?.screen === r.screen && editing ? "확인하는 동안 「수정」을 켰습니다. 「수정 끝」을 누른 뒤 다시 확정하세요" : "확인하는 동안 다른 보고로 옮겼습니다. 그 보고로 돌아가 다시 누르세요");
        if (w?.known === false) throw new Error("작성·수신 이름을 읽지 못했습니다. 새로고침한 뒤 다시 확정하세요");
        drawnNow();
        const snap = await saveSnap();
        if (!snap) throw new Error("자료와 기존 기록을 다시 불러온 뒤 확인하세요");
        const { undo, ...of } = snap, ev = reportPrintEvent({ at: new Date().toISOString(), screen: r.screen, ...of, ...(r.screen === "team" ? { team: r.arg } : {}) });
        onEvent?.(ev);
        if (same()) { draw(); if (document.activeElement === document.body) el.querySelector<HTMLElement>("#report-print")?.focus({ preventScroll: true }); }   // 누른 단추가 「확정 완료」로 바뀌어 사라진다
        toast(`${SCREENS.find(([k]) => k === r.screen)![1]} 보고를 제출본으로 확정했습니다.`, () => void undo!().then(({ ok, still }) => {
          if (!ok) { toast("그사이 다시 확정한 제출본이 있어 되돌리지 않았습니다."); return; }
          if (!still) onEvent?.(ev, true);
          draw();
          toast("제출 확정을 되돌렸습니다.");
        }).catch(failed("되돌리지 못했습니다")));
      } catch (e) {
        if (same()) { t.disabled = false; el.querySelector<HTMLButtonElement>("#report-confirm")?.removeAttribute("disabled"); }   // 옮겨 간 보고의 「확정 완료」는 건드리지 않는다
        failed("제출본을 저장하지 못했습니다")(e);
      } finally { confirming = false; }
      return;
    }
    if (t.id === "report-reprint") { print(); return; }   // 인쇄본·지난 달: 기록은 그대로 두고 인쇄만
    if (t.id === "report-edit") { editing = !editing; draw(); return; }
    if (t.closest("[data-edits-open]")) { const h = el.querySelector<HTMLElement>("#report-edits h2"); h?.scrollIntoView({ block: "start" }); h?.focus({ preventScroll: true }); return; }
    const goTo = t.closest("[data-undo]") ? undefined : t.closest("#report-edits tr")?.querySelector<HTMLElement>("[data-ed-go]")?.dataset.edGo;
    if (goTo) { edOn = goTo === edOn ? "" : goTo; markEdits(); if (edOn) el.querySelector(".report-doc .ed-on")?.scrollIntoView({ block: "center" }); return; }
    const undo = t.closest<HTMLElement>("[data-undo]")?.dataset.undo;
    if (undo) { if (lastRaw) { const next = undoEdit(lastRaw, edits, undo, route()?.screen); await keepSide(() => clearEdits(next), "#report-edits h2"); } return; }
    if (t.closest("[data-undo-gone]")) { const next = dropUnused(edits, edSt), n = Object.keys(edits).length - Object.keys(next).length; await keepSide(() => clearEdits(next, `안 쓰는 고침 ${cnt(n)}건을 지웠습니다.`), "#report-edits h2"); return; }
    if (!editing) return;
    const row = t.closest<HTMLElement>(".report-doc [data-edit]");
    if (!row) return;
    e.preventDefault();   // 고치는 동안은 본인 확인표로 가지 않는다
    const [kind, ...rest] = row.dataset.edit!.split("|");
    openEdit(kind as EditKind, rest.join("|"));
  });
  el.addEventListener("submit", async (e) => {
    const f = e.target as HTMLFormElement;
    if (f.matches("[data-extra-date]")) {
      e.preventDefault();
      const v = new FormData(f), txt = (k: string) => String(v.get(k) ?? "").trim(), date = txt("date"), what = txt("what");
      if (!isDate(date)) { refuseInput(f.querySelector<HTMLInputElement>('[name="date"]'), "기한 날짜를 넣어 주세요."); return; }
      if (!what) { refuseInput(f.querySelector<HTMLInputElement>('[name="what"]'), "기한의 내용을 넣어 주세요."); return; }
      const row = { id: crypto.randomUUID(), date, what, todo: txt("todo") };
      const draft = dateDraft;
      dateDraft = {};   // 저장되면 빈 칸으로 다시 그린다
      if (!(await saveExtras((cur) => ({ ...cur, dates: [...cur.dates, row] }), 'form[data-extra-date] [name="date"]'))) { dateDraft = draft; draw(); }
      return;
    }
    if (!f.classList.contains("ed-form")) return;
    e.preventDefault();
    const how = ((e as SubmitEvent).submitter as HTMLButtonElement | null)?.value ?? "save";
    if (how === "save") {
      const bad = wonFieldBad(f.dataset.kind as EditKind, (n) => (new FormData(f).get(n) as string | null));
      if (bad) { refuseInput(f.querySelector<HTMLInputElement>(`[name="${bad}"]`), "금액은 1,000 꼴 원 단위 숫자로 넣어 주세요."); return; }
    }
    f.closest("dialog")?.close?.();
    f.closest("dialog")?.removeAttribute("open");
    const base = lastRaw;
    if (!base || how === "cancel") return;
    const kind = f.dataset.kind as EditKind, key = f.dataset.key!;
    const fd = new FormData(f);
    const vals = formValues(kind, (n) => (fd.get(n) as string | null), (n) => fd.get(n) === "on");
    // 「원래대로」는 그사이 온 값까지 그 줄을 모두 되돌리고, 「저장」은 창을 연 때와 견줘 바꾼 칸만 반영한다.
    const old = how === "reset" ? edits : openedEdits;
    const next = how === "reset" ? resetRow(base, old, kind, key, route()?.screen) : setRow(base, old, kind, key, vals, new Date(), route()?.screen);
    if (how === "reset") await clearEdits(next); else await saveEdits(next, true, false, old);
  });
  el.addEventListener("input", (e) => { const i = e.target as HTMLInputElement; if (i.closest("form[data-extra-date]")) dateDraft = { ...dateDraft, [i.name]: i.value }; });
  el.addEventListener("change", (e) => {
    if (jumped(el, e)) return;
    const t = e.target as HTMLSelectElement;
    const box = e.target as HTMLInputElement, id = box.type === "checkbox" && box.closest<HTMLElement>("li[data-extra]")?.dataset.extra, scr = route()?.screen;
    if (id && scr && scr !== "team") { void saveExtras((cur) => setExtra(cur, id as ExtraId, scr, box.checked), `li[data-extra="${id}"] > input`); return; }
    if (t.id === "team-pick") location.hash = `#report/team/${encodeURIComponent(t.value)}`;
    if (t.id === "report-period") { const r = route(); if (r) location.hash = `#report/${r.screen}${t.value ? `/${t.value}` : ""}`; }
  });
  // 펼쳐 둔 항목은 다시 그려도 그대로(toggle 은 위로 전해지지 않아 잡는 단계에서 듣는다).
  el.addEventListener("toggle", (e) => { const d = e.target as HTMLDetailsElement, id = d.closest?.<HTMLElement>("li[data-extra]")?.dataset.extra; if (id) extraOpen[d.open ? "add" : "delete"](id); }, true);
  el.addEventListener("close", () => { if (drawLater) void keepSide(draw); }, true);   // close 도 위로 전해지지 않는다
  addEventListener("hashchange", draw);
  if (mgEl) {
    addEventListener("hashchange", drawMgmt);
    stepClick(mgEl);
    pickUi = mountPicker(mgEl, () => lastMgmt, picked, printReady, (mode) => {
      const r = route("mgmt");
      if (r && lastMgmt) onEvent?.(mgmtPrintEvent({ at: new Date().toISOString(), screen: `${SCREENS.find(([k]) => k === r.screen)?.[1] ?? r.screen}${chosen(r).next ? " 예상" : ""}${mode === "pick" ? " 고른 근거" : ""}`, figures: lastMgmt.rec.length, ok: lastMgmt.rec.filter((x) => x.ok).length }));
    });
    mgEl.addEventListener("change", (e) => {
      if (jumped(mgEl, e)) return;
      const t = e.target as HTMLSelectElement;
      if (t.id === "mgmt-team-pick") location.hash = `#mgmt/team/${encodeURIComponent(t.value)}`;
      if (t.id === "mgmt-period") { const r = route("mgmt"); if (r) location.hash = `#mgmt/${r.screen}${t.value ? `/${t.value}` : ""}`; }
    });
    // 인쇄할 때 펼치기(건별 일정·근거 전표)는 mountPicker 가 인쇄 방식(전체·고른 것만)에 맞춰 한다.
  }

  /** 지금 낼 대표 주간·월간 보고의 모델(체크·고친 값·지난 기록까지). 현황 확인표와 그 근거가 함께 쓴다. */
  function nowModel(kind: "week" | "month"): { m: ReportModel; st: ViewState } | null {
    const { data } = own.state();
    if (!data) return null;
    const { model: raw, st } = picksOf(kind === "week" ? data.model : monthModel(), data);
    return raw ? { m: withHistory(applyEdits(raw, edits, kind), hist, ui.who?.get().paper, arch), st } : null;
  }

  return {
    nowModel,
    /** 월간 모델을 쉬어 가며 미리 센다(누른 뒤에 세지 않게). */
    monthReady,
    async show() {
      if (!loaded) {
        const v = (await g.get(HIST, "보고 숫자 기록")) as History | null;
        if (v && typeof v === "object") hist = { weeks: v.weeks ?? {}, months: v.months ?? {} };
        const a = (await g.get(ARCH, "낸 보고서")) as Archive | null;
        arch = a && typeof a === "object" ? a : {};
        edits = readEdits(await g.get(EDITS_KEY, "보고서 고친 값"));
        extras = readExtras(await g.get(EXTRAS_KEY, "보고서에 넣을 항목"));
        await loadLog();
        loaded = [HIST, ARCH, EDITS_KEY, EXTRAS_KEY, FCLOG].every(g.ok);   // 못 읽은 것이 있으면 다음에 다시 읽는다
      }
      draw();
      drawMgmt();
      void monthReady();   // 손익 화면·월간 보고를 누르기 전에
    },
    draw,
    drawSide,
    drawMgmt,
    /** 지금 보는 보고서의 탭 이름. 보고서 화면이 아니면 null. */
    title: () => (route("report") ? titles.report : route("mgmt") ? titles.mgmt : null),
    whoChanged,
    list: listRows,
    /** 지금 보는 것이 이번에 낼 주간·월간이면 그 종류(옆 확인표를 둘지). */
    due: () => { const r = route(); return r && checkKind(r.screen, chosen(r)); },
    /** 현황 「보고 전 확인표」: 지금 낼 대표 주간·월간 보고와 같은 모델(고친 값·지난 기록까지)로. 월간은 부를 때 모델을 만든다(화면을 볼 때만 부를 것). */
    check(kind: "week" | "month", closing: Parameters<typeof taxOf>[0]): { check: ReportCheck; blocks: string[]; submitted?: string } | null {
      const { data, captures } = own.state(), now = nowModel(kind);
      if (!data || !now) return null;
      const { m, st } = now, done = arch[kind]?.[currentPeriod(kind, data)];
      return { check: kind === "week" ? weekCheck(m, st) : monthCheck(m, taxOf(closing, +m.lastMonth.month.slice(0, 4))), blocks: reportBlocks(captures, data.model.asOf, today(), "ceo"), ...(done?.confirmed ? { submitted: md(seoulDayOf(done.at)) } : {}) };
    },
    /** 확인표 행의 근거: 경영관리 보고(대표 보고 근거)의 그 묶음만. 확인표와 같은 모델. */
    basis(kind: "week" | "month", id: string): { title: string; html: string } | null {
      const now = nowModel(kind), ctx: MgmtCtx = { ceo: [], edits: [], missing: [] };
      return now && basisHtml(kind === "week" ? renderMgmtWeek(now.m, now.st, ctx) : renderMgmtMonth(now.m, ctx), id);
    },
    /** 지금 보는 대표 보고·옆 칸 숫자의 근거: 그 보고와 같은 모델. 아직 넣지 않은 항목도 옆 칸에서 미리 볼 수 있다. */
    basisHere: (id: string): { title: string; html: string } | null => shownBasis && basisHtml(shownBasis(), id),
    /** 보고서 목록 「낸 것」: 제출 확정본. */
    printed: () => confirmedList(arch),
    /** 백업에서 인쇄 기록 등을 되살린 뒤: 다음 show 때 다시 읽는다. */
    reload() { loaded = false; logLoaded = false; },
    record,
    edits: () => edits,
    /** 저장해 둔 고친 값을 읽는다(클라우드에 올리기 전에). */
    async loadEdits() { if (!loaded) edits = readEdits(await backend.get(EDITS_KEY)); },   // 못 읽으면 오류를 넘긴다(빈 값을 올리지 않게)
    /** 백업에서 되살린 고친 값. */
    async restoreEdits(v: unknown) { await saveEdits(readEdits(v), false, true); },
  };
}

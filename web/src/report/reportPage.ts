// 「대표 보고」 칸(#report/week·month·year·team/<팀>): 확정한 결재 보고서 양식(docs.ts)을 실제 계산으로 그린다.
// 숫자는 본인 확인표와 같은 모델·같은 체크(금요일 출금)를 쓰고, 숫자·글자를 누르면 #own/<항목> 으로 간다.
// 지난달 잔액·매출·이익은 분개장에서 바로 계산한다(fromCalc). [인쇄] 때 남긴 숫자는
// ①그때 계산할 수 없는 값(지난주 밀린 돈) ②그때의 예상 잔액과 오늘 실제 잔액 비교(예상 오차)에만 쓴다.
import type { Backend } from "../localstore";
import type { ReportModel } from "./model";
import type { ViewState } from "./docs";
import { renderCeoMonth, renderCeoWeek, renderCeoYear, renderTeam, projection, unlinkOtherMonth } from "./docs";
import { buildOwn, type OwnData } from "./fromCalc";
import { profitOf, sum } from "./derive";
import { esc, md, won } from "./format";
import { reportBlocks } from "./gate";
import { planChanges } from "./changes";
import type { PlanFlow } from "./model";

type Screen = "week" | "month" | "year" | "team";
const SCREENS: [Screen, string][] = [["week", "주간"], ["month", "월간"], ["year", "연간"], ["team", "팀장"]];
const HIST = "reportHistory";

type WeekSnap = NonNullable<ReportModel["lastWeek"]> & { payDate: string; asOf?: string; fc?: Record<string, number>; plan?: PlanFlow[] };
type MonthSnap = NonNullable<ReportModel["prevMonth"]>;
export interface History { weeks: Record<string, WeekSnap>; months: Record<string, MonthSnap> }

/** 지금 보고의 숫자(다음 보고에서 비교할 것). */
export function weekSnap(m: ReportModel, st: ViewState): WeekSnap {
  const pj = projection(m, st);
  const fc: Record<string, number> = {};
  for (const d of pj.days) fc[d.date] = d.balExp;   // 그날 끝 예상 잔액(예상 입출금 포함)
  return { payDate: m.fourWeeks.payDate, asOf: m.asOf, fc, plan: m.fourWeeks.plan, payTotal: pj.payTotal, opening: m.fourWeeks.opening, low: pj.low.balance, end4w: pj.weeks.at(-1)?.end ?? m.fourWeeks.opening, overdue: sum(m.overdue), sales: m.monthSales.sales };
}
export function monthSnap(m: ReportModel): MonthSnap {
  const lm = m.lastMonth;
  return { month: lm.month, in: lm.inTotal, out: lm.outTotal, sales: m.monthSales.sales, profit: profitOf(m.profit.month), end: m.yearMonths.find((f) => f.month === lm.month)?.end ?? m.fourWeeks.opening, overdue: sum(m.overdue) };
}
/** 지금 것보다 앞선 것 중 가장 늦은 것. */
const before = <T>(xs: Record<string, T>, key: string): T | null => {
  const k = Object.keys(xs).filter((x) => x < key).sort().at(-1);
  return k ? xs[k]! : null;
};
/** 모델에 지난 보고 숫자를 붙인 사본. */
export function withHistory(m: ReportModel, h: History): ReportModel {
  const lw = before(h.weeks, m.fourWeeks.payDate);
  const pmSnap = m.prevMonth ? h.months[m.prevMonth.month] ?? null : before(h.months, m.lastMonth.month);
  // 지난달 숫자는 자료에서 계산한 값이 기본. 밀린 돈처럼 지금 계산할 수 없는 것만 그 달 인쇄 기록에서 채운다.
  const prevMonth = m.prevMonth ? { ...m.prevMonth, overdue: m.prevMonth.overdue ?? pmSnap?.overdue ?? null } : pmSnap;
  // 바뀐 일정: 지난 보고의 4주 일정과 지금 일정을 오늘 다음 날 ~ 지난 보고 4주 끝까지 비교.
  const lwEnd = lw?.plan?.length ? lw.plan.reduce((a, x) => (x.date > a ? x.date : a), "") : "";
  const changes = lw?.plan && m.fourWeeks.plan && lwEnd ? planChanges(lw.plan, m.fourWeeks.plan, nextDay(m.asOf), lwEnd) : null;
  return { ...m, planChanges: changes, lastWeek: lw ? { payTotal: lw.payTotal, opening: lw.opening, low: lw.low, end4w: lw.end4w, overdue: lw.overdue, sales: lw.sales } : null, prevMonth };
}

const nextDay = (d: string) => new Date(Date.parse(`${d}T00:00:00Z`) + 86_400_000).toISOString().slice(0, 10);

/** 예상과 실제: 오늘보다 앞선 보고 중 가장 늦은 것이 오늘 잔액을 얼마로 예상했나. */
export function forecastCheck(m: ReportModel, h: History): { made: string; on: string; predicted: number; actual: number } | null {
  const snaps = Object.values(h.weeks).filter((w) => w.asOf && w.asOf < m.asOf && w.fc?.[m.asOf] != null).sort((a, b) => (a.asOf! < b.asOf! ? -1 : 1));
  const w = snaps.at(-1);
  return w ? { made: w.asOf!, on: m.asOf, predicted: w.fc![m.asOf]!, actual: m.fourWeeks.opening } : null;
}
const forecastNote = (f: ReturnType<typeof forecastCheck>) => {
  if (!f) return "";
  const d = f.actual - f.predicted;
  const r = f.predicted ? `, ${((Math.abs(d) / Math.abs(f.predicted)) * 100).toFixed(1)}%` : "";
  return `<p class="meta no-print report-fc">예상과 실제: ${md(f.made)} 보고에서 예상한 ${md(f.on)} 잔액 ${won(f.predicted)}원 → 실제 ${won(f.actual)}원${d === 0 ? "(예상과 같음)" : `(예상보다 ${won(Math.abs(d))}원 ${d > 0 ? "많음" : "적음"}${r})`}.</p>`;
};

export function mountReport(el: HTMLElement, backend: Backend, today: () => string, own: { state: () => { data: OwnData | null; st: ViewState; captures: import("../localstore").Captures; minCash: number | null; targets?: Record<string, number> } }) {
  let hist: History = { weeks: {}, months: {} };
  let loaded = false;

  const route = (): { screen: Screen; arg: string } | null => {
    const [t, s = "week", ...rest] = location.hash.slice(1).split("/");
    if (t !== "report") return null;
    const screen = (SCREENS.find(([k]) => k === s)?.[0] ?? "week") as Screen;
    return { screen, arg: decodeURIComponent(rest.join("/")) };
  };

  let monthCache: { key: unknown; data: OwnData | null } = { key: null, data: null };
  function monthModel(): ReportModel | null {
    const s = own.state();
    const key = `${s.minCash}|${JSON.stringify(s.targets ?? {})}`;
    if (monthCache.key !== s.captures || (monthCache as { mc?: string }).mc !== key) {
      monthCache = { key: s.captures, data: buildOwn(s.captures, today(), { minCash: s.minCash, focus: "month", targets: s.targets }) };
      (monthCache as { mc?: string }).mc = key;
    }
    return monthCache.data?.model ?? null;
  }

  function draw() {
    const r = route();
    if (!r) return;
    const { data, st, captures } = own.state();
    const nav = `<nav class="report-nav no-print" aria-label="보고서">${SCREENS.map(([k, l]) => `<a href="#report/${k}"${k === r.screen ? ` aria-current="page"` : ""}>${l}</a>`).join("")}<button type="button" class="tool-btn" id="report-print">인쇄</button></nav>`;
    if (!data) { el.innerHTML = `${nav}<section class="block"><h2>대표 보고</h2><p class="meta">분개장을 모으면 만듭니다.</p></section>`; return; }
    // 자금계획이 없거나 자료가 오래됐으면 대표 보고를 만들지 않는다(인쇄 단추도 숨김).
    const blocks = reportBlocks(captures, data.model.asOf, today(), r.screen === "team" ? "team" : "ceo");
    if (blocks.length) {
      el.innerHTML = `${nav.replace(/<button[^>]*id="report-print"[^>]*>.*?<\/button>/, "")}<section class="block report-block" role="alert"><h2>대표 보고를 만들지 않았습니다</h2><ul>${blocks.map((b) => `<li>${esc(b)}</li>`).join("")}</ul><p class="meta">틀린 잔액이 대표에게 나가지 않도록 막았습니다. 자료를 다시 모으면 바로 만듭니다. 숫자는 <a href="#own">본인 확인표</a>에서 볼 수 있습니다.</p></section>`;
      document.title = "대표 보고";
      return;
    }
    const m = r.screen === "month" ? monthModel() : data.model;
    if (!m) { el.innerHTML = nav; return; }
    const mh = withHistory(m, hist);
    const doc = r.screen === "week" ? renderCeoWeek(mh, st) : r.screen === "month" ? unlinkOtherMonth(renderCeoMonth(mh, st), m, data.model) : r.screen === "year" ? renderCeoYear(mh, st) : renderTeam(mh, r.arg);
    const miss = data.missing.length ? `<p class="meta no-print report-miss">계산에 빠진 것 ${data.missing.length}가지는 <a href="#own">본인 확인표</a> 맨 위에 있습니다.</p>` : "";
    const fc = r.screen === "week" ? forecastNote(forecastCheck(m, hist)) : "";
    el.innerHTML = `${nav}${miss}${fc}<div class="report-doc">${doc}</div>`;
    document.title = `대표 보고 ${SCREENS.find(([k]) => k === r.screen)![1]}`;
  }

  async function saveSnap() {
    const r = route(); const { data, st, captures } = own.state();
    if (!r || !data) return;
    if (reportBlocks(captures, data.model.asOf, today(), r.screen === "team" ? "team" : "ceo").length) return;
    if (r.screen === "week") { const w = weekSnap(data.model, st); hist.weeks[w.payDate] = w; }
    if (r.screen === "month") { const m = monthModel(); if (m) { const s = monthSnap(m); hist.months[s.month] = s; } }
    await backend.set(HIST, hist).catch(() => {});
  }

  el.addEventListener("click", async (e) => {
    if ((e.target as HTMLElement).id !== "report-print") return;
    await saveSnap();
    print();
  });
  el.addEventListener("change", (e) => {
    const t = e.target as HTMLSelectElement;
    if (t.id === "team-pick") location.hash = `#report/team/${encodeURIComponent(t.value)}`;
  });
  addEventListener("hashchange", draw);

  return {
    async show() {
      if (!loaded) {
        const v = (await backend.get(HIST).catch(() => null)) as History | null;
        if (v && typeof v === "object") hist = { weeks: v.weeks ?? {}, months: v.months ?? {} };
        loaded = true;
      }
      monthCache = { key: null, data: null };
      draw();
    },
    draw,
  };
}

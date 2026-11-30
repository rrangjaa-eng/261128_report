// 「대표 보고」 칸(#report/week·month·year·team/<팀>): 확정한 결재 보고서 양식(docs.ts)을 실제 계산으로 그린다.
// 숫자는 본인 확인표와 같은 모델·같은 체크(금요일 출금)를 쓰고, 숫자·글자를 누르면 #own/<항목> 으로 간다.
// [인쇄]를 누르면 A4로 인쇄하고, 그때 숫자를 이 브라우저에 남겨 다음 보고의 "지난주·지난달보다"에 쓴다.
import type { Backend } from "../localstore";
import type { ReportModel } from "./model";
import type { ViewState } from "./docs";
import { renderCeoMonth, renderCeoWeek, renderCeoYear, renderTeam, projection } from "./docs";
import { buildOwn, type OwnData } from "./fromCalc";
import { profitOf, sum } from "./derive";
import { esc } from "./format";

type Screen = "week" | "month" | "year" | "team";
const SCREENS: [Screen, string][] = [["week", "주간"], ["month", "월간"], ["year", "연간"], ["team", "팀장"]];
const HIST = "reportHistory";

type WeekSnap = NonNullable<ReportModel["lastWeek"]> & { payDate: string };
type MonthSnap = NonNullable<ReportModel["prevMonth"]>;
export interface History { weeks: Record<string, WeekSnap>; months: Record<string, MonthSnap> }

/** 지금 보고의 숫자(다음 보고에서 비교할 것). */
export function weekSnap(m: ReportModel, st: ViewState): WeekSnap {
  const pj = projection(m, st);
  return { payDate: m.fourWeeks.payDate, payTotal: pj.payTotal, opening: m.fourWeeks.opening, low: pj.low.balance, end4w: pj.weeks.at(-1)?.end ?? m.fourWeeks.opening, overdue: sum(m.overdue), sales: m.monthSales.sales };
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
  return { ...m, lastWeek: lw ? { payTotal: lw.payTotal, opening: lw.opening, low: lw.low, end4w: lw.end4w, overdue: lw.overdue, sales: lw.sales } : null, prevMonth: before(h.months, m.lastMonth.month) };
}

export function mountReport(el: HTMLElement, backend: Backend, today: () => string, own: { state: () => { data: OwnData | null; st: ViewState; captures: import("../localstore").Captures; minCash: number | null } }) {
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
    const key = `${s.minCash}`;
    if (monthCache.key !== s.captures || (monthCache as { mc?: string }).mc !== key) {
      monthCache = { key: s.captures, data: buildOwn(s.captures, today(), { minCash: s.minCash, focus: "month" }) };
      (monthCache as { mc?: string }).mc = key;
    }
    return monthCache.data?.model ?? null;
  }

  function draw() {
    const r = route();
    if (!r) return;
    const { data, st } = own.state();
    const nav = `<nav class="report-nav no-print" aria-label="보고서">${SCREENS.map(([k, l]) => `<a href="#report/${k}"${k === r.screen ? ` aria-current="page"` : ""}>${l}</a>`).join("")}<button type="button" class="tool-btn" id="report-print">인쇄</button></nav>`;
    if (!data) { el.innerHTML = `${nav}<section class="block"><h2>대표 보고</h2><p class="meta">분개장을 모으면 만듭니다.</p></section>`; return; }
    const m = r.screen === "month" ? monthModel() : data.model;
    if (!m) { el.innerHTML = nav; return; }
    const mh = withHistory(m, hist);
    const doc = r.screen === "week" ? renderCeoWeek(mh, st) : r.screen === "month" ? renderCeoMonth(mh, st) : r.screen === "year" ? renderCeoYear(mh, st) : renderTeam(mh, r.arg);
    const miss = data.missing.length ? `<p class="meta no-print report-miss">계산에 빠진 것 ${data.missing.length}가지는 <a href="#own">본인 확인표</a> 맨 위에 있습니다.</p>` : "";
    el.innerHTML = `${nav}${miss}<div class="report-doc">${doc}</div>`;
    document.title = `대표 보고 ${SCREENS.find(([k]) => k === r.screen)![1]}`;
  }

  async function saveSnap() {
    const r = route(); const { data, st } = own.state();
    if (!r || !data) return;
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

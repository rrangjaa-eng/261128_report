// 「비용표」(#cost)의 움직임: 팀·기간 고르기, 숫자를 누르면 그 전표, 엑셀로 받기. 그리기는 sheet.ts, 계산은 table.ts.
import { downloadFile, XLSX_TYPE } from "../download";
import { nowBookDate, type JournalLine } from "../calc/journal";
import type { ReportModel } from "../report/model";
import { ftMount } from "../report/filterTable";
import { mountSheet } from "../report/sheet";
import { buildCostTable, deptsOf, trialCheck, type CostLines, type TrialCheck } from "./table";
import { costPanel, renderCosts, reportYm, SHEET_ID, yearLines, REPORT_SECS, type CostCtx, type CostState } from "./sheet";
import { costXlsx } from "./xlsx";

/** 비용표·경영 살핌이 여는 해: 올해 줄이 있으면 장부 해(costLines year), 1월 초처럼 올해 분개장이 비어 작년 줄만 있으면 그 줄의 가장 늦은 해(빈 해를 열지 않음). 줄이 없으면 null. */
export function shownYear(c: Pick<CostLines, "year" | "lines" | "prevLines">): string | null {
  if (c.lines.length && c.year) return String(c.year);
  const all = [...c.lines, ...(c.prevLines ?? [])];
  return all.length ? all.reduce((m, l) => (l.date > m ? l.date : m), "").slice(0, 4) : null;
}

/** 기본 기간: 그 해 1월 ~ 지난달(지난 해면 12월). 1월이면 1월만. */
export function defaultPeriod(year: string, today: string): { from: number; to: number } {
  if (year < today.slice(0, 4)) return { from: 1, to: 12 };
  const m = Number(today.slice(4, 6));
  return { from: 1, to: Math.max(1, m - 1) };
}

/** model.rep = 지금 낼 월간 보고 모델, model.now = 본인 모델(아직 없으면 null), founded = 결산에 답한 설립일. */
export function mountCosts(root: HTMLElement, today: () => string, model: { rep: () => ReportModel | null; now: () => ReportModel | null; founded: () => string | null }) {
  let got: CostLines | null = null, trial: TrialCheck | null = null, s: CostState | null = null, bookYear = "", pick: { x: string; months: string[] } | null = null;
  const ctx = (): CostCtx | null => {
    const rep = model.rep(), now = model.now();
    return got && rep && now ? { lines: got.lines, prevLines: got.prevLines, prev2Lines: got.prev2Lines, trial, founded: model.founded(), rep, now, today: today(), asOf: nowBookDate(got.lines, trial?.asOf, today(), { book: got.bookDay, trial: got.trial?.day }) ?? today() } : null;
  };
  // 누른 숫자는 표가 줄을 펴기 전에 기억해야 하므로 표(mountSheet)보다 먼저 듣는다.
  root.addEventListener("click", (e) => {
    const t = e.target as HTMLElement, cell = t.closest<HTMLElement>("[data-ev]");
    if (cell?.dataset.xopen) pick = { x: cell.dataset.xopen, months: cell.dataset.ev!.split(",") };
    else if (t.closest("tr[data-x]")) pick = null;
  });
  const sheet = mountSheet(root, SHEET_ID, "costSpan", () => { const c = ctx(); return c && s ? renderCosts(c, s) : ""; },
    (x) => { const c = ctx(); return c && s ? costPanel(c, s, x, pick?.x === x ? pick.months : null) : null; });
  const ft = ftMount(root, new Map());
  const draw = () => {
    const back = sheet.hold();
    root.innerHTML = sheet.fresh();
    back();
    ft.applyAll();
  };
  /** 처음 열 때는 분개장이 보고 모델보다 먼저 준비된다. 모델이 나오면 그때 통째로 그린다. */
  const redraw = () => { if (!s || !ctx()) return; if (!root.querySelector(`#${SHEET_ID}`)) return draw(); sheet.redraw(); ft.applyAll(); };
  const xlsx = (c: CostCtx, span: string) => {
    // 화면의 표와 같은 범위: 보고 달 표는 매출원가·판관비만, 「올해 지금까지」와 같게 그해 장부에 있는 마지막 달까지.
    const ym = reportYm(c), year = span === "m" ? ym.slice(0, 4) : s!.year, ls: JournalLine[] = yearLines(c, year);
    const o = span === "m" ? { ...s!, year, from: 1, to: ls.reduce((m, l) => Math.max(m, +l.date.slice(4, 6)), +ym.slice(4)), secs: REPORT_SECS } : s!, t = buildCostTable(ls, o);
    const deptLabel = o.dept === null ? "전체" : deptsOf(ls, o.year).find((d) => d.code === o.dept)?.name ?? o.dept;
    downloadFile(`costs_${t.months[0]}-${t.months.at(-1)}${o.dept === null ? "" : `_dept${o.dept || "none"}`}.xlsx`, costXlsx(t, { deptLabel, hideSalary: o.hideSalary }) as BlobPart, XLSX_TYPE);
  };
  root.addEventListener("click", (e) => { const b = (e.target as HTMLElement).closest<HTMLElement>('[data-act="xlsx"]'), c = b && s ? ctx() : null; if (c) xlsx(c, b!.dataset.for!); });
  root.addEventListener("submit", (e) => e.preventDefault());
  root.addEventListener("change", (e) => {
    const el = e.target as HTMLInputElement | HTMLSelectElement, k = el.dataset.k;
    if (!s || !k) return;
    if (k === "year") Object.assign(s, { year: el.value }, defaultPeriod(el.value, today()));
    else if (k === "from") { s.from = +el.value; s.to = Math.max(s.from, s.to); }
    else if (k === "to") { s.to = +el.value; s.from = Math.min(s.from, s.to); }
    else if (k === "dept") s.dept = el.value === "*" ? null : el.value;
    else if (k === "subs" || k === "hideSalary") s[k] = (el as HTMLInputElement).checked;
    pick = null;
    redraw();
  });
  return {
    /** c = costLines(all, fixes) 한 번 정리한 분개장 줄. 다시 계산 단계가 한 번 만들어 비용표·경영 살핌에 함께 넘긴다(같은 정리 되풀이 금지). */
    show(c: CostLines) {
      got = c;
      trial = trialCheck(c.raw, c.trial ? { rows: c.trial.rows, asOf: c.trial.asOf } : null);
      // 해는 shownYear 하나(경영 살핌과 같음). 장부 해가 바뀌면(1월 새 분개장) 처음 해에 머물러 있던 비용표도 따라간다.
      const year = shownYear(c);
      if (!year) { s = null; root.innerHTML = `<p class="meta">위하고 분개장을 수집하면 계정과목별 비용표가 나옵니다.</p>`; return; }
      if (s && s.year === bookYear && year !== bookYear) { s = null; pick = null; }
      bookYear = year;
      s ??= { year, ...defaultPeriod(year, today()), dept: null, subs: false, hideSalary: true };
      if (ctx()) draw(); else root.innerHTML = `<p class="meta">보고 숫자를 계산하는 중입니다.</p>`;
    },
    /** 보고 모델만 바뀐 때(확인할 것·보고 달). */
    redraw,
  };
}

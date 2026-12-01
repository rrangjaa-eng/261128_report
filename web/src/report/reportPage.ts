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
import { esc, md, won, collectFigures } from "./format";
import { renderMgmtWeek, renderMgmtMonth, renderMgmtYear, renderMgmtTeam, type MgmtCtx } from "./mgmtDocs";
import { reportBlocks } from "./gate";
import { planChanges } from "./changes";
import type { PlanFlow } from "./model";
import { applyEdits, editStatus, readEdits, rowOf, setRow, FIELDS, EDITS_KEY, type EditKind, type Edits, type Val } from "./edits";
import { editEvent, mgmtPrintEvent, reportPrintEvent } from "../worklog/events";
import type { SiteEvent } from "../worklog/model";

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

/** 「고친 것」 목록(화면에만): 원래 값·고친 값·상태·되돌리기. */
export function editsList(base: ReportModel, edits: Edits): string {
  const st = editStatus(base, edits);
  if (!st.length) return "";
  const show = (kind: EditKind, field: string, v: Val) => {
    const t = FIELDS[kind].fields.find((f) => f.field === field)?.type;
    if (v === null || v === "") return "없음";
    if (t === "bool") return v ? "예" : "아니오";
    if (t === "won" && typeof v === "number") return `${won(v)}원`;
    if (t === "project") return esc(base.projects.find((p) => p.id === v)?.name ?? String(v));
    if (t === "team") return esc(base.teams.find((x) => x.id === v)?.name ?? String(v));
    return esc(String(v));
  };
  const label = (kind: EditKind, field: string) => FIELDS[kind].fields.find((f) => f.field === field)?.label ?? field;
  const rows = st.map((x) => `<tr class="${x.state === "적용" ? "" : "warn-row"}"><td>${FIELDS[x.edit.kind].title}<span class="sub">${esc(x.label || x.edit.key)}</span></td><td>${label(x.edit.kind, x.edit.field)}</td><td class="n">${show(x.edit.kind, x.edit.field, x.edit.orig)}${x.state === "원자료 바뀜" ? `<span class="sub warn">지금 원자료 ${show(x.edit.kind, x.edit.field, x.now)}</span>` : ""}</td><td class="n">${show(x.edit.kind, x.edit.field, x.edit.value)}</td><td>${x.state === "적용" ? "적용" : `<span class="warn">${x.state}</span>`}</td><td><button type="button" class="tool-btn" data-undo="${esc(x.id)}">되돌리기</button></td></tr>`);
  return `<section class="block report-edits no-print" aria-label="고친 것"><h2>대표 보고에서 고친 것 ${st.length}건</h2><div class="tw"><table><thead><tr><th>줄</th><th>칸</th><th class="n">원래 값</th><th class="n">고친 값</th><th>상태</th><th></th></tr></thead><tbody>${rows.join("")}</tbody></table></div></section>`;
}

/** 줄 하나를 고치는 입력 창. */
export function editForm(base: ReportModel, edits: Edits, kind: EditKind, key: string): string | null {
  const st = editStatus(base, edits);
  const row = FIELDS[kind];
  const cur: Record<string, Val> = {};
  const orig: Record<string, Val> = {};
  const found = st.filter((x) => x.edit.kind === kind && x.edit.key === key);
  const raw = rowOf(base, kind, key);
  if (!raw) return null;
  for (const f of row.fields) { orig[f.field] = raw.values[f.field] ?? null; cur[f.field] = orig[f.field]; }
  for (const x of found) cur[x.edit.field] = x.edit.value;
  const input = (f: (typeof row.fields)[number]) => {
    const v = cur[f.field], o = orig[f.field];
    const was = v === o ? "" : `<span class="sub">원래: ${f.type === "won" && typeof o === "number" ? `${won(o)}원` : f.type === "bool" ? (o ? "예" : "아니오") : f.type === "project" ? esc(base.projects.find((p) => p.id === o)?.name ?? (o ? String(o) : "없음")) : f.type === "team" ? esc(base.teams.find((t) => t.id === o)?.name ?? String(o ?? "")) : esc(String(o ?? "없음"))}</span>`;
    const id = `ed-${f.field}`;
    switch (f.type) {
      case "bool": return `<label class="ed-check"><input type="checkbox" id="${id}" name="${f.field}"${v ? " checked" : ""}> ${f.label}</label>${was}`;
      case "won": return `<label for="${id}">${f.label}</label><input id="${id}" name="${f.field}" inputmode="numeric" autocomplete="off" value="${typeof v === "number" ? won(v) : ""}">${was}`;
      case "date": return `<label for="${id}">${f.label}</label><input id="${id}" name="${f.field}" type="date" value="${esc(String(v ?? ""))}">${was}`;
      case "project": return `<label for="${id}">${f.label}</label><select id="${id}" name="${f.field}"><option value="">없음</option>${base.projects.map((p) => `<option value="${esc(p.id)}"${p.id === v ? " selected" : ""}>${esc(p.name)} [${esc(p.id)}]</option>`).join("")}</select>${was}`;
      case "team": return `<label for="${id}">${f.label}</label><select id="${id}" name="${f.field}">${base.teams.map((t) => `<option value="${esc(t.id)}"${t.id === v ? " selected" : ""}>${esc(t.name)}</option>`).join("")}</select>${was}`;
      default: return `<label for="${id}">${f.label}</label><input id="${id}" name="${f.field}" autocomplete="off" value="${esc(String(v ?? ""))}">${was}`;
    }
  };
  return `<form method="dialog" class="ed-form" data-kind="${kind}" data-key="${esc(key)}"><h2>${row.title} 고치기</h2><p class="meta">${esc(raw.label)}</p>${row.fields.map((f) => `<div class="ed-field">${input(f)}</div>`).join("")}<div class="ed-btns"><button type="submit" class="tool-btn primary" value="save">저장</button><button type="submit" class="tool-btn" value="reset">원래대로</button><button type="submit" class="tool-btn" value="cancel" formnovalidate>닫기</button></div></form>`;
}

/** 입력 창 값 → 칸 값(원자료 모양으로). */
export function formValues(kind: EditKind, get: (name: string) => string | null, checked: (name: string) => boolean): Record<string, Val> {
  const out: Record<string, Val> = {};
  for (const f of FIELDS[kind].fields) {
    if (f.type === "bool") { out[f.field] = checked(f.field); continue; }
    const v = (get(f.field) ?? "").trim();
    if (f.type === "won") { const d = v.replace(/[^\d-]/g, ""); out[f.field] = d && d !== "-" ? Number(d) : kind === "inv" ? null : 0; }
    else out[f.field] = v.replace(/\s+/g, " ");
  }
  return out;
}

export function mountReport(el: HTMLElement, backend: Backend, today: () => string, own: { state: () => { data: OwnData | null; st: ViewState; captures: import("../localstore").Captures; minCash: number | null; targets?: Record<string, number>; fixes?: import("../calc/fixes").CheckFixes; corpTax?: import("../calc/cashflow").CashEvent[] } }, onEdits?: (e: Edits) => void, mgEl?: HTMLElement, onEvent?: (ev: SiteEvent) => void) {
  let hist: History = { weeks: {}, months: {} };
  let loaded = false;
  let edits: Edits = {};
  let editing = false;
  let lastRaw: ReportModel | null = null;
  let lastMgmt: { rec: { ok: boolean }[] } | null = null;   // 마지막으로 그린 경영관리 보고(인쇄 기록용)   // 지금 화면이 쓰는 원자료 모델(월간은 그 달 모델)

  const route = (tab: "report" | "mgmt" = "report"): { screen: Screen; arg: string } | null => {
    const [t, s = "week", ...rest] = location.hash.slice(1).split("/");
    if (t !== tab) return null;
    const screen = (SCREENS.find(([k]) => k === s)?.[0] ?? "week") as Screen;
    return { screen, arg: decodeURIComponent(rest.join("/")) };
  };

  let monthCache: { key: unknown; data: OwnData | null } = { key: null, data: null };
  function monthModel(): ReportModel | null {
    const s = own.state();
    const key = `${s.minCash}|${JSON.stringify(s.targets ?? {})}|${JSON.stringify(s.fixes)}|${JSON.stringify(s.corpTax ?? [])}`;
    if (monthCache.key !== s.captures || (monthCache as { mc?: string }).mc !== key) {
      monthCache = { key: s.captures, data: buildOwn(s.captures, today(), { minCash: s.minCash, focus: "month", targets: s.targets, fixes: s.fixes, corpTax: s.corpTax }) };
      (monthCache as { mc?: string }).mc = key;
    }
    return monthCache.data?.model ?? null;
  }

  function draw() {
    const r = route();
    if (!r) return;
    const { data, st, captures } = own.state();
    const nav = `<nav class="report-nav no-print" aria-label="보고서">${SCREENS.map(([k, l]) => `<a href="#report/${k}"${k === r.screen ? ` aria-current="page"` : ""}>${l}</a>`).join("")}<a class="report-basis" href="#mgmt/${r.screen}${r.arg ? `/${encodeURIComponent(r.arg)}` : ""}">근거 보기</a><button type="button" class="tool-btn" id="report-edit" aria-pressed="${editing}">${editing ? "고치기 끝" : "고치기"}</button><button type="button" class="tool-btn" id="report-print">인쇄</button></nav>`;
    if (!data) { el.innerHTML = `${nav}<section class="block"><h2>대표 보고</h2><p class="meta">분개장을 모으면 만듭니다.</p></section>`; return; }
    // 자금계획이 없거나 자료가 오래됐으면 대표 보고를 만들지 않는다(인쇄 단추도 숨김).
    const blocks = reportBlocks(captures, data.model.asOf, today(), r.screen === "team" ? "team" : "ceo");
    if (blocks.length) {
      el.innerHTML = `${nav.replace(/<button[^>]*id="report-(print|edit)"[^>]*>.*?<\/button>/g, "")}<section class="block report-block" role="alert"><h2>대표 보고를 만들지 않았습니다</h2><ul>${blocks.map((b) => `<li>${esc(b)}</li>`).join("")}</ul><p class="meta">틀린 잔액이 대표에게 나가지 않도록 막았습니다. 자료를 다시 모으면 바로 만듭니다. 숫자는 <a href="#own">본인 확인표</a>에서 볼 수 있습니다.</p></section>`;
      document.title = "대표 보고";
      return;
    }
    const raw = r.screen === "month" ? monthModel() : data.model;
    if (!raw) { el.innerHTML = nav; return; }
    // 대표 보고에서 고친 값을 덮어쓴 사본으로 그린다(본인 확인표 모델은 그대로).
    lastRaw = raw;
    const m = applyEdits(raw, edits);
    const mh = withHistory(m, hist);
    const doc = r.screen === "week" ? renderCeoWeek(mh, st) : r.screen === "month" ? unlinkOtherMonth(renderCeoMonth(mh, st), m, data.model) : r.screen === "year" ? renderCeoYear(mh, st) : renderTeam(mh, r.arg);
    const miss = data.missing.length ? `<p class="meta no-print report-miss">계산에 빠진 것 ${data.missing.length}가지는 <a href="#own">본인 확인표</a> 맨 위에 있습니다.</p>` : "";
    const fc = r.screen === "week" ? forecastNote(forecastCheck(m, hist)) : "";
    const tip = editing ? `<p class="meta no-print report-edit-tip">테두리 친 줄을 누르면 고칩니다. 원자료는 그대로 두고 대표 보고에만 씁니다.</p>` : "";
    el.innerHTML = `${nav}${miss}${fc}${tip}<div class="report-doc${editing ? " editing" : ""}">${doc}</div>${editsList(raw, edits)}<dialog class="ed-dialog" id="ed-dialog"></dialog>`;
    document.title = `대표 보고 ${SCREENS.find(([k]) => k === r.screen)![1]}`;
  }

  /** 「경영관리 보고」(#mgmt/…): 대표 보고와 같은 모델(고친 값·지난 보고 포함)로 근거를 그리고, 대표 보고 숫자를 모두 대조한다. */
  function drawMgmt() {
    const r = route("mgmt");
    if (!r || !mgEl) return;
    const { data, st, captures } = own.state();
    const sub = r.arg ? `/${encodeURIComponent(r.arg)}` : "";
    const nav = (print: boolean) => `<nav class="report-nav no-print" aria-label="경영관리 보고">${SCREENS.map(([k, l]) => `<a href="#mgmt/${k}"${k === r.screen ? ` aria-current="page"` : ""}>${l}</a>`).join("")}<a class="report-basis" href="#report/${r.screen}${sub}">대표 보고</a>${print ? `<button type="button" class="tool-btn" id="mgmt-print">인쇄</button>` : ""}</nav>`;
    if (!data) { mgEl.innerHTML = `${nav(false)}<section class="block"><h2>경영관리 보고</h2><p class="meta">분개장을 모으면 만듭니다.</p></section>`; return; }
    const blocks = reportBlocks(captures, data.model.asOf, today(), r.screen === "team" ? "team" : "ceo");
    if (blocks.length) {
      mgEl.innerHTML = `${nav(false)}<section class="block report-block" role="alert"><h2>경영관리 보고를 만들지 않았습니다</h2><ul>${blocks.map((b) => `<li>${esc(b)}</li>`).join("")}</ul><p class="meta">대표 보고를 만들지 않은 것과 같은 이유입니다. 숫자는 <a href="#own">본인 확인표</a>에서 볼 수 있습니다.</p></section>`;
      document.title = "경영관리 보고";
      return;
    }
    const raw = r.screen === "month" ? monthModel() : data.model;
    if (!raw) { mgEl.innerHTML = nav(false); return; }
    const m = applyEdits(raw, edits);
    const mh = withHistory(m, hist);
    // 대표 보고를 같은 방법으로 그려 누르는 숫자를 모두 모은다(화면에는 내지 않음).
    const ceo = collectFigures(() => r.screen === "week" ? renderCeoWeek(mh, st) : r.screen === "month" ? renderCeoMonth(mh, st) : r.screen === "year" ? renderCeoYear(mh, st) : renderTeam(mh, r.arg)).figs;
    const ctx: MgmtCtx = { ceo, edits: editStatus(raw, edits), missing: data.missing };
    const doc = r.screen === "week" ? renderMgmtWeek(mh, st, ctx) : r.screen === "month" ? renderMgmtMonth(mh, ctx) : r.screen === "year" ? renderMgmtYear(mh, ctx) : renderMgmtTeam(mh, r.arg, ctx);
    lastMgmt = doc;
    const bad = doc.rec.filter((x) => !x.ok).length;
    const picker = r.screen === "team" && mh.teams.length ? `<label class="picker no-print">팀 <select id="mgmt-team-pick">${mh.teams.map((x) => `<option value="${esc(x.id)}"${x.id === (r.arg || mh.teams[0]!.id) ? " selected" : ""}>${esc(x.name)}</option>`).join("")}</select></label>` : "";
    const warn = bad ? `<p class="meta no-print report-miss mg-bad" role="alert">대표 보고 숫자 ${bad}개가 근거 합계와 어긋나 인쇄를 막았습니다. 붙임 1 대조표를 보세요.</p>` : "";
    mgEl.innerHTML = `${nav(!bad)}${warn}${picker}<div class="report-doc">${doc.html}</div>`;
    document.title = `경영관리 보고 ${SCREENS.find(([k]) => k === r.screen)![1]}`;
  }

  async function saveSnap(): Promise<{ payDate?: string; month?: string } | null> {
    const r = route(); const { data, st, captures } = own.state();
    if (!r || !data) return null;
    if (reportBlocks(captures, data.model.asOf, today(), r.screen === "team" ? "team" : "ceo").length) return null;
    const out: { payDate?: string; month?: string } = {};
    // 남기는 숫자는 대표에게 낸 그대로(고친 값 포함).
    if (r.screen === "week") { const w = weekSnap(applyEdits(data.model, edits), st); hist.weeks[w.payDate] = w; out.payDate = w.payDate; }
    if (r.screen === "month") { const m = monthModel(); if (m) { const s = monthSnap(applyEdits(m, edits)); hist.months[s.month] = s; out.month = s.month; } }
    await backend.set(HIST, hist).catch(() => {});
    return out;
  }

  async function saveEdits(next: Edits) {
    // 새로 고친 줄은 업무일지 후보로(줄마다 하루 한 번).
    const at = new Date().toISOString();
    for (const [id, x] of Object.entries(next)) if (edits[id]?.at !== x.at && x.at) {
      const f = FIELDS[x.kind]; onEvent?.(editEvent({ at, kind: x.kind, key: x.key, title: f.title, label: f.fields.find((y) => y.field === x.field)?.label ?? x.field }));
    }
    edits = next;
    await backend.set(EDITS_KEY, edits).catch(() => {});
    onEdits?.(edits);
    draw();
    drawMgmt();
  }
  function openEdit(kind: EditKind, key: string) {
    const dlg = el.querySelector<HTMLDialogElement>("#ed-dialog");
    if (!lastRaw || !dlg) return;
    const html = editForm(lastRaw, edits, kind, key);
    if (!html) return;
    dlg.innerHTML = html;
    dlg.showModal?.();
    if (!dlg.showModal) dlg.setAttribute("open", "");
    dlg.querySelector<HTMLElement>("input,select")?.focus();
  }

  el.addEventListener("click", async (e) => {
    const t = e.target as HTMLElement;
    if (t.id === "report-print") {
      const snap = await saveSnap(); const r = route();
      if (snap && r) onEvent?.(reportPrintEvent({ at: new Date().toISOString(), screen: r.screen as "week" | "month" | "year" | "team", ...snap, ...(r.screen === "team" ? { team: r.arg } : {}) }));
      print(); return;
    }
    if (t.id === "report-edit") { editing = !editing; draw(); return; }
    const undo = t.closest<HTMLElement>("[data-undo]")?.dataset.undo;
    if (undo) { const next = { ...edits }; delete next[undo]; await saveEdits(next); return; }
    if (!editing) return;
    const row = t.closest<HTMLElement>(".report-doc [data-edit]");
    if (!row) return;
    e.preventDefault();   // 고치는 동안은 본인 확인표로 가지 않는다
    const [kind, ...rest] = row.dataset.edit!.split("|");
    openEdit(kind as EditKind, rest.join("|"));
  });
  el.addEventListener("submit", async (e) => {
    const f = e.target as HTMLFormElement;
    if (!f.classList.contains("ed-form")) return;
    e.preventDefault();
    const how = ((e as SubmitEvent).submitter as HTMLButtonElement | null)?.value ?? "save";
    f.closest("dialog")?.close?.();
    f.closest("dialog")?.removeAttribute("open");
    const base = lastRaw;
    if (!base || how === "cancel") return;
    const kind = f.dataset.kind as EditKind, key = f.dataset.key!;
    const fd = new FormData(f);
    const vals = how === "reset"
      ? Object.fromEntries(FIELDS[kind].fields.map((x) => [x.field, rowOf(base, kind, key)?.values[x.field] ?? null]))
      : formValues(kind, (n) => (fd.get(n) as string | null), (n) => fd.get(n) === "on");
    let next = setRow(base, edits, kind, key, vals, new Date());
    if (how === "reset") next = Object.fromEntries(Object.entries(next).filter(([, x]) => !(x.kind === kind && x.key === key)));
    await saveEdits(next);
  });
  el.addEventListener("change", (e) => {
    const t = e.target as HTMLSelectElement;
    if (t.id === "team-pick") location.hash = `#report/team/${encodeURIComponent(t.value)}`;
  });
  addEventListener("hashchange", draw);
  if (mgEl) {
    addEventListener("hashchange", drawMgmt);
    mgEl.addEventListener("click", (e) => {
      if ((e.target as HTMLElement).id !== "mgmt-print") return;
      const r = route("mgmt");
      if (r && lastMgmt) onEvent?.(mgmtPrintEvent({ at: new Date().toISOString(), screen: SCREENS.find(([k]) => k === r.screen)?.[1] ?? r.screen, figures: lastMgmt.rec.length, ok: lastMgmt.rec.filter((x) => x.ok).length }));
      print();
    });
    mgEl.addEventListener("change", (e) => {
      const t = e.target as HTMLSelectElement;
      if (t.id === "mgmt-team-pick") location.hash = `#mgmt/team/${encodeURIComponent(t.value)}`;
    });
    // 인쇄할 때는 접어 둔 건별 일정을 펼친다. 근거 전표 목록은 줄 수만 찍는다(프로젝트마다 펼치면 수백 쪽).
    let closed: HTMLDetailsElement[] = [];
    addEventListener("beforeprint", () => { closed = Array.from(mgEl.querySelectorAll<HTMLDetailsElement>("details.mg-fold:not([open])")); closed.forEach((d) => (d.open = true)); });
    addEventListener("afterprint", () => { closed.forEach((d) => (d.open = false)); closed = []; });
  }

  return {
    async show() {
      if (!loaded) {
        const v = (await backend.get(HIST).catch(() => null)) as History | null;
        if (v && typeof v === "object") hist = { weeks: v.weeks ?? {}, months: v.months ?? {} };
        edits = readEdits(await backend.get(EDITS_KEY).catch(() => null));
        loaded = true;
      }
      monthCache = { key: null, data: null };
      draw();
      drawMgmt();
    },
    draw,
    drawMgmt,
    /** 백업에서 인쇄 기록 등을 되살린 뒤: 다음 show 때 다시 읽는다. */
    reload() { loaded = false; },
    edits: () => edits,
    /** 저장해 둔 고친 값을 읽는다(클라우드에 올리기 전에). */
    async loadEdits() { if (!loaded) edits = readEdits(await backend.get(EDITS_KEY).catch(() => null)); },
    /** 백업에서 되살린 고친 값. */
    async restoreEdits(v: unknown) { await saveEdits(readEdits(v)); },
  };
}

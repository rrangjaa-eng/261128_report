// 보고 화면 주소: #own(본인) #ceo-week #ceo-month #ceo-year #team/<팀>. 그 밖의 주소는 기존 「자료 살펴보기」.
// #own/<ref> 로 오면 본인 화면의 그 항목으로 내려가 강조하고, 근거 전표가 있으면 펼친다.
import type { ReportModel } from "./model";
import { renderCeoMonth, renderCeoWeek, renderCeoYear, renderOwn, renderTeam, type ViewState } from "./views";
import { makeSample } from "../mock/sample";

export const SCREENS = [
  ["data", "자료"], ["own", "본인"], ["ceo-week", "대표 주간"], ["ceo-month", "대표 월간"], ["ceo-year", "대표 연간"], ["team", "팀장 월간"],
] as const;
export type Screen = (typeof SCREENS)[number][0];

export function parseHash(hash: string): { screen: Screen; arg: string } {
  const [name, ...rest] = hash.replace(/^#/, "").split("/");
  const screen = (SCREENS.find(([k]) => k === name)?.[0] ?? "data") as Screen;
  return { screen, arg: decodeURIComponent(rest.join("/")) };
}

export function renderScreen(m: ReportModel, st: ViewState, screen: Screen, arg: string): string {
  switch (screen) {
    case "own": return renderOwn(m, st);
    case "ceo-week": return renderCeoWeek(m, st);
    case "ceo-month": return renderCeoMonth(m, st);
    case "ceo-year": return renderCeoYear(m, st);
    case "team": return renderTeam(m, arg);
    default: return "";
  }
}

/** 본인 화면에서 그 항목 강조 + 근거 전표 펼치기. 찾으면 true. */
export function focusRef(root: ParentNode, r: string): boolean {
  root.querySelectorAll(".is-target").forEach((e) => e.classList.remove("is-target"));
  const el = root.querySelector<HTMLElement>(`#r-${CSS.escape(r)}`);
  if (!el) return false;
  el.classList.add("is-target");
  toggleEvidence(root, r, true);
  el.scrollIntoView?.({ block: "center" });
  return true;
}

function toggleEvidence(root: ParentNode, r: string, open?: boolean) {
  const row = root.querySelector<HTMLElement>(`#ev-${CSS.escape(r)}`);
  const btn = root.querySelector<HTMLElement>(`.ev-btn[data-ev="${CSS.escape(r)}"]`);
  if (!row) return;
  const show = open ?? row.hidden;
  row.hidden = !show;
  btn?.setAttribute("aria-expanded", String(show));
}

export function mountReports() {
  const model = makeSample();
  const st: ViewState = { added: new Set() };
  const nav = document.getElementById("screens")!;
  const view = document.getElementById("report-view")!;
  const data = document.getElementById("data-view")!;

  const draw = (keepScroll = false) => {
    const { screen, arg } = parseHash(location.hash);
    nav.innerHTML = SCREENS.map(([k, l]) => `<a href="#${k}"${k === screen ? ` aria-current="page"` : ""}>${l}</a>`).join("") +
      (screen !== "data" ? `<button type="button" id="print">인쇄</button>` : "");
    data.hidden = screen !== "data";
    view.hidden = screen === "data";
    if (screen === "data") return;
    const y = scrollY;
    view.innerHTML = renderScreen(model, st, screen, arg);
    document.title = `${SCREENS.find(([k]) => k === screen)![1]} — 대표 보고`;
    if (keepScroll) scrollTo(0, y);
    else if (screen === "own" && arg) focusRef(view, arg);
    else scrollTo(0, 0);
  };

  addEventListener("hashchange", () => draw());
  nav.addEventListener("click", (e) => { if ((e.target as HTMLElement).id === "print") print(); });
  view.addEventListener("click", (e) => {
    const b = (e.target as HTMLElement).closest<HTMLElement>(".ev-btn");
    if (b) toggleEvidence(view, b.dataset.ev!);
  });
  view.addEventListener("change", (e) => {
    const t = e.target as HTMLInputElement | HTMLSelectElement;
    if (t.id === "team-pick") { location.hash = `#team/${t.value}`; return; }
    const pay = t.dataset.pay, req = t.dataset.req;
    if (pay) { const p = model.payouts.find((x) => x.id === pay); if (p) p.checked = (t as HTMLInputElement).checked; }
    else if (req) { if ((t as HTMLInputElement).checked) st.added.add(req); else st.added.delete(req); }
    else return;
    draw(true);
  });
  draw();
}

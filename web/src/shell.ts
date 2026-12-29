import { josaRo } from "./calc/str";
import { say } from "./calc/how";
import { mountPlaces } from "./navplace";
import { findWords, firstSounds, hasWords } from "./find";
import { escapeText as esc } from "./escape";
// 사이트 틀(2026-12-25 사용자 승인 목업): 위 메뉴 한 줄(현황·보고서·업무일지·자금·손익·세금·프로젝트, 오른쪽 찾기·일지 작성·자료). 휴대폰은 같은 메뉴 줄이 아래에 붙는다.
// 화면(쪽 #page-…)은 여덟 개 그대로 두고, 어느 메뉴의 어느 부분인지는 아래 MENUS 한 곳에서만 정한다. 메뉴 줄·부분 단추·쪽 제목·숫자 키를 모두 여기서 그린다.
// 본인 확인표(#own) 한 덩어리는 부분마다 필요한 쪽으로 옮겨 단다. 예전 주소(#home·#own/<항목>·#pay·#report/…·#mgmt·#cost)도 그대로 열린다.

export const PAGES = ["today", "reports", "log", "money", "results", "closing", "watch", "data"] as const;
export type Page = (typeof PAGES)[number];
/** 이름 옆 작은 숫자·글(main.ts 가 채운다) */
export type BadgeId = "today" | "reports" | "log" | "closing" | "watch" | "sources" | "checks";
export interface Part { go: string; name: string; badge?: BadgeId }
export interface Menu { id: string; name: string; /** 처음 여는 주소 */ go: string; /** 메뉴 이름 옆에 보일 것 */ badge?: BadgeId; /** 부분 단추. 하나도 없으면 단추 줄이 없다. */ parts: Part[] }
export const MENUS: readonly Menu[] = [
  { id: "today", name: "현황", go: "today", badge: "today", parts: [{ go: "today", name: "주간 보고" }, { go: "today/month", name: "월간 보고" }] },
  { id: "reports", name: "보고서", go: "reports", badge: "reports", parts: [{ go: "reports/list", name: "목록" }, { go: "report", name: "대표 보고" }, { go: "mgmt", name: "경영관리 보고" }] },
  { id: "log", name: "업무일지", go: "log", badge: "log", parts: [] },
  { id: "money", name: "자금", go: "money", parts: [{ go: "money/cash", name: "주별 예상" }, { go: "money/pchg", name: "자금계획 변동" }, { go: "money/in", name: "입금 예정" }, { go: "money/req", name: "지급 요청" }, { go: "money/pay", name: "대량이체 파일" }] },
  { id: "profit", name: "손익·세금", go: "results/pl", badge: "closing", parts: [{ go: "results/pl", name: "월별 손익" }, { go: "results/cost", name: "비용표" }, { go: "closing", name: "결산·세금", badge: "closing" }, { go: "watch", name: "경영 살핌", badge: "watch" }] },
  { id: "project", name: "프로젝트", go: "results/proj", parts: [{ go: "results/proj", name: "프로젝트" }, { go: "results/clients", name: "거래처" }] },
  { id: "data", name: "자료", go: "data", badge: "checks", parts: [{ go: "data/sources", name: "수집 자료", badge: "sources" }, { go: "data/checks", name: "점검", badge: "checks" }, { go: "data/upload", name: "엑셀 업로드·백업" }, { go: "data/docs", name: "서류" }] },
];
/** 고쳐야 할 것이 있다는 뜻의 숫자(빨간 글) */
const BAD: ReadonlySet<BadgeId> = new Set<BadgeId>(["today", "checks"]);
export interface Route { page: Page; pane: string | null }
export type OwnPart = "todo" | "cash" | "in" | "pl" | "proj" | "check" | "client" | "req";

/** 본인 확인표 부분 → 쪽·부분 */
const OWN_HOME: Record<OwnPart, Route> = {
  todo: { page: "today", pane: "todo" }, cash: { page: "money", pane: "cash" }, in: { page: "money", pane: "in" }, pl: { page: "results", pane: "pl" },
  proj: { page: "results", pane: "proj" }, client: { page: "results", pane: "clients" }, req: { page: "money", pane: "req" }, check: { page: "data", pane: "checks" },
};

/** 주소 → 쪽·부분. ownPartOf: #own/<항목>이 든 본인 확인표 부분(아직 안 그렸으면 null). */
export function routeOf(hash: string, ownPartOf: (ref: string) => OwnPart | null = () => null): Route {
  const [a = "", b = "", ...rest] = hash.replace(/^#/, "").split("/");
  switch (a) {
    case "": case "home": return { page: "today", pane: "sum" };
    case "today": return { page: "today", pane: b === "month" || b === "todo" ? b : "sum" };   // 주간 확인표 · 월간 확인표 · 그 밖의 할 일(2026-12-25)
    case "log": return { page: "log", pane: null };
    case "money": return { page: "money", pane: b === "pay" || b === "in" || b === "req" || b === "pchg" ? b : "cash" };
    case "pay": return { page: "money", pane: "pay" };
    case "results": return { page: "results", pane: ["pl", "proj", "cost", "clients"].includes(b) ? b : "proj" };
    case "cost": return { page: "results", pane: "cost" };
    case "reports": return { page: "reports", pane: b === "report" || b === "mgmt" ? b : "list" };
    case "report": return { page: "reports", pane: "report" };
    case "mgmt": return { page: "reports", pane: "mgmt" };
    case "closing": return { page: "closing", pane: null };
    case "watch": return { page: "watch", pane: null };   // 고른 항목(#watch/<key>)은 화면 안에서(watch/ui.ts)
    case "data": return { page: "data", pane: ["sources", "checks", "upload", "docs"].includes(b) ? b : "sources" };
    case "own": { const ref = decodeURIComponent([b, ...rest].filter(Boolean).join("/")); const p = ref ? ownPartOf(ref) : null; return OWN_HOME[p ?? "todo"]; }
    default: return { page: "today", pane: "sum" };
  }
}

/** 쪽·부분 → 그것이 든 메뉴. 메뉴에 없는 부분(그 밖의 할 일)은 그 쪽을 여는 메뉴. */
export function menuOf(r: Route): Menu {
  const at = (go: string) => { const x = routeOf(`#${go}`); return x.page === r.page && x.pane === r.pane; };
  return MENUS.find((m) => m.parts.some((p) => at(p.go))) ?? MENUS.find((m) => routeOf(`#${m.go}`).page === r.page)!;
}

/** 메뉴를 고를 때 마지막 본 곳(last)으로 옮길 주소. 옮기지 않으면 null.
 *  현황은 늘 주간 보고 확인표, 보고서는 늘 목록 탭부터(사용자 2026-12-08). 메뉴를 고를 때만 쓴다(mountShell 의 menuTarget). */
export const NO_RESTORE: readonly string[] = ["today", "reports"];
export function restoreHash(menu: string, last: string | null): string | null {
  const m = MENUS.find((x) => x.id === menu);
  if (!m || !last || NO_RESTORE.includes(menu) || last === `#${m.go}` || menuOf(routeOf(last)).id !== menu) return null;
  return last;
}

/** 부분 단추(결산·세금, 경영 살핌 …)로 갈 때 그 부분에서 마지막에 본 곳(last). 늘 처음부터 여는 메뉴(NO_RESTORE)이거나 다른 부분이면 null. */
export function restorePart(go: string, last: string | null): string | null {
  if (!last) return null;
  const a = routeOf(`#${go}`), b = routeOf(last);
  return a.page === b.page && a.pane === b.pane && !NO_RESTORE.includes(menuOf(a).id) ? last : null;
}

export type Badges = Partial<Record<BadgeId, { text: string; title: string }>>;
const badgeHtml = (id: BadgeId | undefined, badges: Badges) => { const b = id && badges[id]; return b?.text ? `<span class="rn${BAD.has(id!) ? " bad" : ""}"${b.title ? ` title="${esc(b.title)}"` : ""}>${esc(b.text)}</span>` : ""; };
const linkHtml = (m: Menu, cur: string, badges: Badges) => `<a href="#${m.go}" data-tab="${m.id}"${m.id === cur ? ' aria-current="page"' : ""}><b>${esc(m.name)}</b>${badgeHtml(m.badge, badges)}</a>`;
/** 위 메뉴 줄(자료는 오른쪽 단추라 뺀다). */
export const menuHtml = (cur = "", badges: Badges = {}) => MENUS.filter((m) => m.id !== "data").map((m) => linkHtml(m, cur, badges)).join("");
/** 쪽 제목 줄의 부분 단추: 이 부분이 든 메뉴의 단추들, 지금 부분만 눌림. */
export function segHtml(r: Route, badges: Badges = {}): string {
  return menuOf(r).parts.map((p) => { const x = routeOf(`#${p.go}`); return `<button type="button" class="seg-btn" data-go="${p.go}" aria-pressed="${x.page === r.page && x.pane === r.pane}">${esc(p.name)}${badgeHtml(p.badge, badges)}</button>`; }).join("");
}

/** 주소 → 돌아가기 줄에 쓰는 이름. */
export function labelOf(hash: string, ownPartOf?: (ref: string) => OwnPart | null): string {
  const [a = "", b = ""] = hash.replace(/^#/, "").split("/");
  const K: Record<string, string> = { week: "주간", month: "월간", year: "연간", team: "팀장" };
  if (a === "report") return `대표 ${K[b] ?? "주간"} 보고`;
  if (a === "mgmt") return `${K[b] ?? "주간"} 경영관리 보고`;
  if (a === "log" && b === "report") return "업무 보고";
  const r = routeOf(hash, ownPartOf);
  // 메뉴에 없는 부분과, 단추 이름만으로는 어디인지 모르는 것만 따로 적는다
  const own: Record<string, string> = { "today/month": "현황 월간 보고", "today/todo": "그 밖의 할 일", "reports/list": "보고서 목록" };
  const m = menuOf(r), first = routeOf(`#${m.go}`);
  if (own[`${r.page}/${r.pane}`]) return own[`${r.page}/${r.pane}`]!;
  const part = m.parts.find((p) => { const x = routeOf(`#${p.go}`); return x.page === r.page && x.pane === r.pane; });
  return part && !(first.page === r.page && first.pane === r.pane && m.id !== "profit") ? part.name : m.name;
}

/** 찾기: 띄어 쓴 낱말이 모두 들어 있는 것(이름·설명·종류에서). */
export function findHits(items: FindItem[], q: string, max = 10): FindItem[] {
  const ws = findWords(q);
  if (!ws.length) return [];
  const hay = (x: FindItem) => `${x.title} ${x.sub ?? ""} ${x.kind} ${x.more ?? ""}`;
  const hit = items.filter((x) => hasWords(hay(x), ws));
  // 이름 앞이 맞는 것 먼저. 화면은 비슷한 말로 맞아도 이름에 그 말이 든 거래처 여럿에 밀리지 않게 그다음(2026-12-29)
  return hit.map((x, i) => ({ x, i, s: x.title.toLowerCase().startsWith(ws[0]!) || firstSounds(x.title).startsWith(ws[0]!) ? 0 : x.kind === "화면" || hasWords(x.title, [ws[0]!]) ? 1 : 2 })).sort((p, q2) => p.s - q2.s || p.i - q2.i).slice(0, max).map((y) => y.x);
}

export interface ShellHooks {
  /** 본인 확인표 덩어리(#own)와 부분 바꾸기 */
  ownEl: HTMLElement;
  setOwnPart(p: OwnPart): void;
  /** #own/<항목>이 든 부분(ownPage.ts partOf). */
  ownPartOf(ref: string): OwnPart | null;
  /** 그 화면이 보이게 된 뒤(높이 고정 칸 다시 맞추기). kept = 메뉴로 돌아왔고 그 화면이 이 주소에 이미 자리 잡고 있다: 그 뒤 펴고 고른 것을 그대로 둔다. */
  /** again = 되돌아온 방문(브라우저의 뒤로·앞으로, 화면 안 「돌아가기」): 보던 모습을 그대로 둔다. */
  onShow(page: HTMLElement, kept: boolean, again: boolean): void;
  /** 일지 적기 열기 */
  openLog(): void;
  /** 찾기 목록(그때그때 지금 자료로) */
  findIndex(): FindItem[];
}
export interface FindItem { /** 화면에는 안 보이지만 찾을 때 함께 보는 글(정한 값의 질문 등). */ more?: string; kind: string; title: string; sub?: string; hash: string; /** 찾기 목록 줄에 바로 보이는 답(예: 「수익률 31.7%」). */ ans?: string; /** 제목 옆 꼬리표(예: 「팀장 승인 전」). */ tag?: string; /** 고른 줄 옆에 보이는 숫자들(이름·값). 화면을 옮기지 않고 본다. */ detail?: [string, string][]; /** 있으면 주소를 바꾸지 않고 이것을 한다(예: 일지 적기 팝업). */ run?: () => void }

const $ = <T extends HTMLElement = HTMLElement>(s: string, r: ParentNode = document) => r.querySelector<T>(s);
const $$ = <T extends HTMLElement = HTMLElement>(s: string, r: ParentNode = document) => Array.from(r.querySelectorAll<T>(s));

export function mountShell(h: ShellHooks) {
  const { ownPartOf } = h;
  let cur: Route = { page: "today", pane: "sum" };
  const badges: Badges = {};
  /** 메뉴를 고를 때(위 메뉴 줄·자료 단추·숫자 키) 갈 주소: 그 메뉴에서 마지막에 본 곳(제안 7).
   *  주소를 바꾸기 전에 정하므로 모든 화면이 hashchange 한 번에 마지막 주소만 본다. 쪽 안 링크·찾기는 적힌 주소 그대로(2026-12-17). */
  const menuTarget = (m: Menu) => restoreHash(m.id, lastOf(m.id)) ?? `#${m.go}`;

  /** 메뉴 줄·자료 단추·쪽 제목·부분 단추를 지금 부분에 맞게 그린다(모두 MENUS 에서). */
  function drawMenu() {
    const m = menuOf(cur), page = $(`#page-${cur.page}`)!;
    // 다시 그려도 글쇠 초점은 같은 메뉴·부분 단추에 남긴다
    const el = document.activeElement?.closest<HTMLElement>("#menu a, .menu-seg button");
    const keep = el && (el.dataset.go ? `[data-go="${el.dataset.go}"]` : `[data-tab="${el.dataset.tab}"]`), inMenu = !!el?.dataset.tab;
    $("#menu")!.innerHTML = menuHtml(m.id, badges);
    const data = $("#to-data")!, rn = $("#to-data-rn")!;
    if (m.id === "data") data.setAttribute("aria-current", "page"); else data.removeAttribute("aria-current");
    rn.innerHTML = badgeHtml(MENUS.find((x) => x.id === "data")!.badge, badges);
    $(":scope > .page-head h1", page)!.textContent = m.name;
    const seg = $(":scope > .page-head > .menu-seg", page);
    if (seg) { seg.innerHTML = segHtml(cur, badges); seg.setAttribute("aria-label", `${m.name} 부분`); }
    if (keep) $(keep, inMenu ? $("#menu")! : seg ?? page)?.focus({ preventScroll: true });
  }

  // 화면마다 마지막으로 자리 잡은 주소. 메뉴·부분 단추로 돌아온 것이면 주소가 가리키는 줄로 다시 데려가지 않는다(그 뒤에 펴 둔 줄을 잃지 않게).
  const placed = new Map<string, string>();
  let byMenu = false, again = false;
  const goMenu = (to: string) => { if (location.hash !== to) { byMenu = true; location.hash = to; } };

  function show() {
    const r = routeOf(location.hash, ownPartOf);
    cur = r;
    for (const p of PAGES) $(`#page-${p}`)!.hidden = p !== r.page;
    const page = $(`#page-${r.page}`)!;
    const panes = $$(":scope > .pane", page);
    if (panes.length > 1) for (const p of panes) p.hidden = p.dataset.pane !== r.pane;
    drawMenu();
    // 본인 확인표를 이 부분에 단다
    const pane = panes.find((p) => !p.hidden) ?? null;
    const slot = pane ? (pane.matches("[data-own]") ? pane : $("[data-own]", pane)) : null;
    if (slot) {
      if (h.ownEl.parentElement !== slot) slot.append(h.ownEl);
      h.setOwnPart(slot.dataset.own as OwnPart);
    }
    if (!/^#own\//.test(location.hash)) { const m = menuOf(r), at = m.parts.find((p) => { const x = routeOf(`#${p.go}`); return x.page === r.page && x.pane === r.pane; }); remember([m.id, ...(at ? [at.go] : [])], location.hash); }
    drawBack(page);   // 높이를 재기 전에
    const kept = byMenu && placed.get(r.page) === location.hash;
    byMenu = false;
    placed.set(r.page, location.hash);
    h.onShow(page, kept, again);
    again = false;
  }

  // ── 마지막 본 곳(메뉴마다·부분마다, 이 브라우저에만) ──
  const LAST = "navLast";
  const lastMap = (): Record<string, string> => { try { return JSON.parse(localStorage.getItem(LAST) ?? "{}") ?? {}; } catch { return {}; } };
  function lastOf(menu: string): string | null { const v = lastMap()[menu]; return typeof v === "string" && v.startsWith("#") ? v : null; }
  function remember(keys: string[], hash: string) {
    if (!hash) return;   // 메뉴만 적힌 주소(첫 탭)도 본 곳이다 — 메뉴로 다시 오면 restoreHash 가 그 첫 탭을 연다
    try { const m = lastMap(); for (const k of keys) m[k] = hash; localStorage.setItem(LAST, JSON.stringify(m)); } catch { /* 저장 못 해도 괜찮음 */ }
  }

  // ── 돌아가기 줄(제안 5): 쪽 안의 링크·찾기·오늘 할 일로 다른 화면에 건너갔을 때만 ──
  let jump: { from: string; what: string } | null = null;   // 다음 hashchange 가 건너가기인지
  let back: { hash: string; label: string; what: string; y: number } | null = null;
  // 화면이 주소를 바로 다른 주소로 바꾼 곳(replace): 그 주소에서 떠나는 hashchange 는 돌아가기 줄을 지우지 않는다.
  // 바꾸기가 앞 hashchange 가 오기 전에 일어날 수 있어(두 이벤트 모두 바뀐 주소를 봄) 떠난 주소(oldURL)로 가린다.
  let redirectFrom: string | null = null;
  const scrollBox = (page: Element | null) => page?.querySelector<HTMLElement>(".pane:not([hidden]) .fit-scroll, :scope > .fit-scroll") ?? null;
  const places = mountPlaces(() => scrollBox(document.querySelector("main > .page:not([hidden])")));
  document.addEventListener("click", (e) => {
    const a = (e.target as HTMLElement).closest<HTMLAnchorElement>("a[href^='#']");
    // 메뉴를 고름: 마지막 본 곳으로(새 탭으로 여는 누르기는 브라우저에 맡김)
    const picked = MENUS.find((m) => m.id === a?.dataset.tab);
    if (a && picked && !(e.ctrlKey || e.metaKey || e.shiftKey || e.altKey)) {
      e.preventDefault();
      goMenu(menuTarget(picked));
    }
    if (!a || picked || a.closest(".backbar")) return;
    jump = { from: location.hash || "#today", what: (a.closest("tr")?.querySelector("td, th")?.textContent ?? a.textContent ?? "").replace(/\s+/g, " ").trim().slice(0, 40) };
    // 근거 서랍이 받아 주소가 안 바뀐 누르기는 건너가기가 아니다
    setTimeout(() => { if (e.defaultPrevented) jump = null; }, 0);
  }, true);
  addEventListener("hashchange", (e) => {
    places.leave();
    const old = new URL((e as HashChangeEvent).oldURL).hash, from = jump?.from ?? old;
    const redirected = redirectFrom !== null && old === redirectFrom;
    if (redirected) redirectFrom = null;
    const a = routeOf(from, ownPartOf), b = routeOf(location.hash, ownPartOf);
    if (jump && (a.page !== b.page || a.pane !== b.pane) && !/^#own\//.test(from)) {
      back = { hash: from, label: labelOf(from, ownPartOf), what: jump.what, y: places.now() };
    } else if (!jump && !redirected && back && location.hash !== back.hash) back = null;   // 메뉴로 옮기면 지움
    jump = null;
  }, true);
  function drawBack(page: HTMLElement) {
    document.querySelectorAll(".backbar").forEach((x) => x.remove());
    if (!back || location.hash === back.hash) return;
    const b = document.createElement("div");
    b.className = "backbar no-print";
    b.innerHTML = `<a href="${esc(back.hash)}" data-back>← ${esc(back.label)}${josaRo(back.label)} 돌아가기</a>${back.what ? `<span>「${esc(back.what)}」에서 왔습니다</span>` : ""}<button type="button" class="x" aria-label="돌아가기 행 닫기">닫기</button>`;
    page.prepend(b);
  }
  document.addEventListener("click", (e) => {
    const t = e.target as HTMLElement;
    if (t.closest(".backbar .x")) { back = null; document.querySelectorAll(".backbar").forEach((x) => x.remove()); return; }
    const a = t.closest<HTMLAnchorElement>(".backbar a[data-back]");
    if (!a || !back) return;
    e.preventDefault();
    const to = back; back = null; again = true;
    location.hash = to.hash;
    addEventListener("hashchange", () => places.go(to.y), { once: true });   // 그 화면을 그린 뒤(show 다음에 부른다)
  });
  addEventListener("hashchange", () => { again ||= places.seen(); show(); places.arrive(); });

  // 부분 단추: 주소를 바꾼다(뒤로 가기 됨)
  document.addEventListener("click", (e) => {
    const b = (e.target as HTMLElement).closest<HTMLButtonElement>(".menu-seg button[data-go]");
    if (b) { const go = b.dataset.go!; goMenu(restorePart(go, lastOf(go)) ?? `#${go}`); }
  });

  // 일지 적기: 위 단추(휴대폰도 같은 단추), J 키
  $("#log-open")!.addEventListener("click", () => h.openLog());

  // 바뀐 점
  const dlg = $<HTMLDialogElement>("#changes")!;
  $("#changes-list")!.innerHTML = CHANGES.map(([t, d]) => `<li><b>${esc(t)}</b><span>${esc(d)}</span></li>`).join("");
  $("#changes-open")!.addEventListener("click", () => dlg.showModal());

  // 찾기
  const find = $<HTMLInputElement>("#find")!, list = $("#find-list")!;
  let hits: FindItem[] = [], at = 0;
  const close = () => { list.hidden = true; find.setAttribute("aria-expanded", "false"); const sd = document.querySelector<HTMLElement>(".find-side"); if (sd) sd.hidden = true; };
  const go = (i: number) => { const x = hits[i]; if (!x) return; if (x.run) { close(); find.value = ""; find.blur(); x.run(); return; } jump = { from: location.hash || "#today", what: "" }; close(); find.value = ""; find.blur(); if (location.hash === x.hash) show(); else location.hash = x.hash; };
  // 고른 줄의 숫자를 옆에 바로(사용자 선택 2026-12-02 「찾기에서 바로 답」): 화면을 옮기지 않고 본다. Enter 를 누르면 그 화면으로.
  const side = document.createElement("div");
  side.className = "find-side"; side.hidden = true; side.setAttribute("aria-live", "polite");
  list.after(side);
  const drawSide = () => {
    const x = hits[at];
    if (list.hidden || !x?.detail?.length) { side.hidden = true; return; }
    side.innerHTML = `<h3>${esc(x.title)}</h3>${x.sub ? `<p class="fs-sub">${say(x.sub)}</p>` : ""}<dl>${x.detail.map(([k, v]) => `<div><dt>${esc(k)}</dt><dd>${say(v)}</dd></div>`).join("")}</dl><p class="fs-hint">Enter 를 누르면 그 화면으로 갑니다</p>`;
    side.hidden = false;
  };
  const pick = (i: number) => { at = i; $$("li[data-i]", list).forEach((li) => li.setAttribute("aria-selected", String(Number(li.dataset.i) === at))); drawSide(); };
  const draw = () => {
    const q = find.value.trim().toLowerCase();
    if (!q) { close(); return; }
    // 종류별로 묶는다(먼저 나온 종류 먼저). 줄 번호는 묶은 뒤 순서.
    const found = findHits(h.findIndex(), q, 12), kinds = [...new Set(found.map((x) => x.kind))];
    hits = kinds.flatMap((k) => found.filter((x) => x.kind === k));
    at = 0;
    let last = "";
    list.innerHTML = (hits.length ? hits.map((x, i) => { const g = x.kind !== last ? `<li class="grp" aria-hidden="true">${esc(x.kind)}</li>` : ""; last = x.kind;
      return `${g}<li role="option" data-i="${i}" aria-selected="${i === at}"><span class="ft${x.kind === "기능" ? " k-fn" : ""}">${esc(x.title)}</span>${x.tag ? `<span class="ftag">${esc(x.tag)}</span>` : ""}${x.ans ? `<b class="fa">${esc(x.ans)}</b>` : x.sub ? `<small>${esc(x.sub)}</small>` : ""}</li>`; }).join("") : `<li class="none">검색 결과 없음</li>`) + `<li class="hint" aria-hidden="true">↑↓ 선택하고 Enter · 어디서든 / 또는 Ctrl+K</li>`;
    list.hidden = false; find.setAttribute("aria-expanded", "true");
    drawSide();
  };
  find.addEventListener("input", draw);
  find.addEventListener("keydown", (e) => {
    if (e.key === "Escape") { find.value = ""; close(); find.blur(); return; }
    if (list.hidden || !hits.length) return;
    if (e.key === "ArrowDown" || e.key === "ArrowUp") { e.preventDefault(); pick((at + (e.key === "ArrowDown" ? 1 : hits.length - 1)) % hits.length); list.querySelector(`li[data-i="${at}"]`)?.scrollIntoView({ block: "nearest" }); }
    if (e.key === "Enter") { e.preventDefault(); go(at); }
  });
  list.addEventListener("mousedown", (e) => { const li = (e.target as HTMLElement).closest<HTMLElement>("li[data-i]"); if (li) { e.preventDefault(); go(Number(li.dataset.i)); } });
  list.addEventListener("mousemove", (e) => { const li = (e.target as HTMLElement).closest<HTMLElement>("li[data-i]"); if (li && Number(li.dataset.i) !== at) pick(Number(li.dataset.i)); });
  find.addEventListener("blur", () => setTimeout(close, 100));

  // 단축키: / 찾기, J 일지(글 칸에서 치는 중이 아닐 때)
  // Ctrl+K(맥 ⌘K): 글 칸에 있어도 찾기
  addEventListener("keydown", (e) => { if ((e.ctrlKey || e.metaKey) && !e.altKey && (e.key === "k" || e.key === "K")) { e.preventDefault(); find.focus(); find.select(); } });
  addEventListener("keydown", (e) => {
    const t = e.target as HTMLElement;
    if (e.ctrlKey || e.metaKey || e.altKey || t.closest("input, textarea, select, [contenteditable], dialog[open]")) return;
    if (e.key === "/") { e.preventDefault(); find.focus(); }
    else if (/^[1-7]$/.test(e.key)) { e.preventDefault(); goMenu(menuTarget(MENUS[Number(e.key) - 1]!)); }
    else if (e.key === "j" || e.key === "J" || e.key === "ㅓ") { e.preventDefault(); h.openLog(); }
  });

  show(); places.arrive();
  return {
    /** 본인 확인표를 다시 그린 뒤(#own/<항목>이면 그 항목이 든 메뉴로) */
    refresh() { const r = routeOf(location.hash, ownPartOf); if (r.page !== cur.page || r.pane !== cur.pane || location.hash.startsWith("#own")) show(); },
    route: () => cur,
    /** 화면이 지금 주소를 다른 주소로 바로 바꿀 때(보고서 메뉴 → 먼저 낼 보고): 방문 기록을 늘리지 않고, 돌아가기 줄은 그대로. */
    redirect(to: string) { if (location.hash === to) return; redirectFrom = location.hash; location.replace(to); },
    /** 메뉴·부분 이름 옆 작은 숫자·글(빈 글이면 없앰) */
    badge(id: BadgeId, text: string, title = "") { if (badges[id]?.text === text && badges[id]?.title === title) return; badges[id] = { text, title }; drawMenu(); },
    /** 자료 단추의 기준 시각과 자료 화면 맨 아래 자료별 시각 */
    asOf(text: string, foot: string, { stale = false, view = false } = {}) { const a = $("#asof")!; a.innerHTML = `${view ? `<b>읽기 전용</b>` : ""}<span class="wide" title="${esc(text)}">${esc(text)}</span>${stale ? `<b class="old">오래됨</b>` : ""}`; $("#data-foot")!.innerHTML = foot; },
    /** 모으는 동안은 어느 화면에서든 자료 단추에 보인다 */
    collecting(on: boolean) { $("#to-data")!.classList.toggle("is-run", on); },
  };
}

/** 「바뀐 점」 */
export const CHANGES: [string, string][] = [
  ["긴 표를 쪽 없이 이어서", "긴 표와 목록에서 쪽을 넘기지 않고 그대로 내려 봅니다. 찾기 줄, 제목 줄, 지금 묶음 이름, 맨 아래 합계는 늘 보입니다. 휴대폰은 「15건 더 보기」로 이어집니다. 인쇄하면 모든 행이 나옵니다."],
  ["메뉴가 위 한 줄로", "왼쪽 메뉴를 없애 본문이 넓어졌습니다. 현황 · 보고서 · 업무일지 · 자금 · 손익·세금 · 프로젝트, 오른쪽 끝이 자료입니다. 결산·세금과 경영 살핌, 비용표는 「손익·세금」, 거래처는 「프로젝트」 안의 단추로 엽니다. 「자료 수집」 버튼은 「자료」 화면 위에 있습니다. 숫자 키 1~7도 이 순서입니다."],
  ["현황이 보고 전 확인표로", "첫 화면에서 주간·월간 보고에 들어갈 숫자를 보고서 항목 순서대로 지난 보고와 견줍니다. 확인할 것이 남은 행만 노란 바탕이고, 행을 누르면 그 숫자의 근거 화면이 열립니다. 예전 할 일 목록은 확인표 아래 「그 밖의 할 일」에 그대로 있습니다."],
  ["모은 자료가 바로 반영", "다른 탭에서 모으거나 위하고·인트라넷을 보며 저장된 자료도 새로고침 없이 다시 계산합니다(확장 0.11.14). 위 줄 자료 시각은 분개장·자금계획·지급요청서 중 가장 오래된 것입니다. 일부만 못 받은 단계는 「일부 못 함」으로 남고 예전 자료는 그대로 둡니다."],
  ["모든 화면을 더 촘촘하게", "위쪽 행과 표 행 높이를 줄여 한 화면에 더 많은 행이 보입니다. 대량이체는 선택할 행과 파일에 반영할 행을 나란히 봅니다. 차이 사유의 수익률이 100배 작게 나오던 것과 근거 표 행이 안 보이던 것을 수정했습니다."],
  ["첫 화면이 「현황 › 요약」", "프로젝트별 장부·인트라넷 차이, 대표 보고 상태, 법인세 예상, 이번 주 자금을 한 화면에 모았습니다. 할 일은 옆 「할 일」 탭에 그대로 있습니다."],
  ["거래처·지급 요청을 한 화면에", "손익·프로젝트 › 거래처에서 거래처별 올해 매출·매입, 미수·미지급, 다음 입금 예정을, 자금 현황 › 지급 요청에서 요청별 상태를 봅니다. 주별 예상 옆에는 이번 주 건별 입출금이 보입니다."],
  ["메뉴 순서 바꿈", "자료 수집 · 현황 · 보고서 · 업무일지 · 자금 현황 · 결산·세금 · 손익·프로젝트. 숫자 키 1~7도 이 순서입니다."],
  ["첫 화면이 「오늘 할 일」", "본인 확인표·업무일지·결산·자료에 흩어진 할 일을 한곳에 모았습니다. 메뉴 옆에 남은 개수가 늘 보입니다."],
  ["메뉴 9개 → 7개, 하는 일 이름으로", "오늘 할 일 · 업무일지 · 자금 현황 · 손익·프로젝트 · 보고서 · 결산·세금 · 자료 수집. 본인 확인표의 부분은 자금 현황·손익·프로젝트·자료 수집으로 나눠 들어갔습니다."],
  ["통합 검색", "위 항목에 프로젝트 번호나 거래처, 화면 이름을 치면 그곳으로 바로 갑니다. PC는 / 키."],
  ["일지는 어디서든 바로", "위 「+ 일지 작성」(J 키), 휴대폰은 아래 가운데 「+ 일지」. 지금 보던 화면을 떠나지 않습니다."],
  ["자료 기준 시각과 수집 버튼이 늘 위에", "어느 화면에서든 한 번 누르면 수집하고 재계산합니다."],
  ["결산·세금은 순서표", "왼쪽에 할 순서와 단계마다 상태 한 행, 누르면 오른쪽에 자세한 화면이 열립니다."],
  ["보고 기준일은 ◀ ▶ 로 넘김", "주간·월간·연간을 선택하고 이전·다음으로 넘깁니다. 지난 보고는 「장부 기준 재계산」과 「제출본」 중 선택해 봅니다."],
  ["휴대폰은 아래 메뉴 5개", "오늘 · 자금 · + 일지 · 보고서 · 더 보기. 엄지가 닿는 곳에 두었습니다."],
];

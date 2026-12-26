// 긴 칸을 작은 탭으로 나눠 한 번에 한 묶음만 보인다(사용자 2026-12-02 「모든 화면에서 스크롤을 계속 내리게 하지 마」, 결정 카드 「보고서는 빼고 진행」).
import { keepGet, keepSet } from "./keep";
import { pageToTop } from "./fit";
import { cutPages, headRow, heightBelow, isNarrow, isSelectedRow, markRow, ownOverflow, PAGE_OFF, pageOf, pagerText, perPage, tailRows, TAIL_ROW } from "./pager";
// 화면을 다시 그린 뒤 부른다. 묶음은 box 의 바로 아래 자식 중 start 선택자에 맞는 것부터 다음 묶음 전까지. 첫 묶음 앞의 것은 첫 묶음에 든다.
// 고른 묶음은 key 마다 기억해 다시 그려도 그대로다. 묶음을 여는 <details> 는 펼쳐 둔다(탭 안에서는 접을 까닭이 없다).

export interface SecDef { title: string; start: string }
const picked = new Map<string, string>();
const pickedOf = (key: string) => picked.get(key) ?? keepGet<string>(`stab:${key}`);

/** keep=false 이면 열 때마다 첫 묶음부터(서랍처럼 매번 다른 내용). */
export function secTabs(box: HTMLElement | null, key: string, defs: SecDef[], keep = true): void {
  if (!box || box.querySelector(":scope > .stabs")) return;
  if (!keep) picked.delete(key);
  const kids = Array.from(box.children) as HTMLElement[];
  const marks = defs.map((d) => ({ d, i: kids.findIndex((k) => k.matches(d.start)) })).filter((x) => x.i >= 0).sort((a, b) => a.i - b.i);
  if (marks.length < 2) return;
  marks[0]!.i = 0;
  const want = keep ? pickedOf(key) : undefined;
  const cur = marks.some((m) => m.d.title === want) ? want! : marks[0]!.d.title;
  const nav = document.createElement("div");
  nav.className = "stabs no-print"; nav.setAttribute("role", "tablist"); nav.dataset.stabKey = key;
  marks.forEach((m, n) => {
    const body = document.createElement("div");
    body.className = "stab-body"; body.dataset.stab = m.d.title; body.hidden = m.d.title !== cur;
    const end = marks[n + 1]?.i ?? kids.length;
    const first = kids[m.i]!;
    if (n > 0 && first.tagName === "DETAILS") { (first as HTMLDetailsElement).open = true; first.classList.add("stab-open"); }
    first.before(body);
    body.append(...kids.slice(m.i, end));
    const b = document.createElement("button");
    b.type = "button"; b.dataset.stab = m.d.title; b.setAttribute("role", "tab"); b.setAttribute("aria-pressed", String(m.d.title === cur)); b.setAttribute("aria-selected", String(m.d.title === cur));
    b.textContent = m.d.title;
    nav.append(b);
  });
  box.prepend(nav);
  nav.addEventListener("click", (e) => {
    const b = (e.target as HTMLElement).closest<HTMLButtonElement>("button[data-stab]");
    // 화면 맞춤(fit.ts)이 나중에 자식을 다른 칸으로 옮겨도 되게, 누를 때 부모를 다시 찾는다.
    if (b && nav.parentElement) show(nav.parentElement, key, b.dataset.stab!);
  });
}

function show(box: HTMLElement, key: string, title: string) {
  picked.set(key, title); keepSet(`stab:${key}`, title);
  box.querySelectorAll<HTMLElement>(":scope > .stab-body").forEach((x) => { x.hidden = x.dataset.stab !== title; });
  box.querySelectorAll<HTMLButtonElement>(":scope > .stabs > button").forEach((b) => { const on = b.dataset.stab === title; b.setAttribute("aria-pressed", String(on)); b.setAttribute("aria-selected", String(on)); });
  const sc = box.closest<HTMLElement>(".fit-scroll, .drawer-b");
  if (sc && sc.scrollTop > nav0(box)) sc.scrollTop = nav0(box);
  pageToTop(box.querySelector(":scope > .stabs"));
  box.dispatchEvent(new Event("stab-show", { bubbles: true }));
}
const nav0 = (box: HTMLElement) => Math.max(0, (box.querySelector<HTMLElement>(":scope > .stabs")?.offsetTop ?? 0) - 8);

/** 고르지 않은 칸 묶음의 표시. 08-own-tables.css 가 화면에서만 숨긴다. */
const PART_OFF = "part-off";

/** 칸이 많은 표(달마다 한 칸 등): 감싼 칸보다 넓을 때만 칸 묶음(data-part)마다 작은 탭으로 나눈다. 이름 칸(data-part 없음)은 늘 보인다.
 *  rest = 묶음 이름이 빈 칸(합계 등)의 탭 이름, 맨 앞 탭. 칸을 옆으로 밀어 보지 않게 한다(사용자 2026-12-26). 휴대폰은 줄마다 쌓아 넘치지 않으므로 나누지 않는다. */
export function partTabs(table: HTMLTableElement | null, key: string, rest: string): void {
  const box = table?.parentElement;
  if (!table || !box) return;
  const cells = Array.from(table.querySelectorAll<HTMLElement>("[data-part]")).filter((c) => c.closest("table") === table);
  const parts = [...new Set(cells.map((c) => c.dataset.part!))].sort((a, b) => Number(a !== "") - Number(b !== ""));
  if (parts.length < 2) return;
  const nav = document.createElement("div");
  nav.className = "stabs no-print"; nav.setAttribute("role", "tablist"); nav.hidden = true;
  nav.append(...parts.map((p) => { const b = document.createElement("button"); b.type = "button"; b.dataset.part = p; b.setAttribute("role", "tab"); b.textContent = p || rest; return b; }));
  box.before(nav);
  // 화면에서만 숨긴다(part-off, 인쇄 = 모든 칸. 다른 쪽 줄 pg-off 와 같은 규칙).
  const only = (p: string | null) => cells.forEach((c) => { c.classList.toggle(PART_OFF, p !== null && c.dataset.part !== p); });
  const pick = () => {
    const want = pickedOf(key) ?? "", cur = parts.includes(want) ? want : parts[0]!;
    only(cur);
    nav.querySelectorAll("button").forEach((b) => { const on = String(b.dataset.part === cur); b.setAttribute("aria-pressed", on); b.setAttribute("aria-selected", on); });
  };
  // 넘치는지는 모든 칸·모든 쪽의 줄을 펴고 잰다(보이는 쪽만 재면 금액이 긴 쪽에서 다시 넘친다).
  const fit = () => {
    if (!box.clientWidth) return;   // 아직 안 보이는 화면
    const off = Array.from(table.querySelectorAll<HTMLElement>(`.${PAGE_OFF}`));
    only(null); off.forEach((r) => r.classList.remove(PAGE_OFF));
    const wide = getComputedStyle(table).display === "table" && table.offsetWidth > box.clientWidth + 1;
    off.forEach((r) => r.classList.add(PAGE_OFF));
    nav.hidden = !wide;
    if (wide) pick();
  };
  nav.addEventListener("click", (e) => { const p = (e.target as HTMLElement).closest<HTMLButtonElement>("button[data-part]")?.dataset.part; if (p === undefined) return; picked.set(key, p); keepSet(`stab:${key}`, p); pick(); });
  fit();
  if (typeof ResizeObserver === "function") { let w = -1; new ResizeObserver(() => { if (box.clientWidth !== w) { w = box.clientWidth; fit(); } }).observe(box); }
}

/** 숨은 묶음 안의 줄로 가야 하면(#own/<항목> 등) 그 묶음을 연다. */
export function stabReveal(el: Element): void {
  const body = el.closest<HTMLElement>(".stab-body");
  if (!body || !body.hidden) return;
  const box = body.parentElement!, key = box.querySelector<HTMLElement>(":scope > .stabs")?.dataset.stabKey ?? "";
  show(box, key, body.dataset.stab!);
  stabReveal(box);
}

/** 긴 표를 쪽으로 나눈다(서랍의 근거 전표 등). 쪽 크기: PC 는 화면 높이에 맞춤(처음 값 15줄), 휴대폰 15줄(fixed 면 정한 줄 수까지, pager.ts perPage).
 *  key: 표를 다시 그려도(innerHTML) 보던 쪽을 기억한다. */
/** fixed: 화면 높이에 맞추지 않고 정한 줄 수로(자금 표의 펼친 줄 안 표처럼, 2026-12-02 점검 5). */
export type PageOpt = { key?: string; fixed?: boolean };
export function pageTable(table: HTMLTableElement | null, pcPer = 15, opt: PageOpt = {}): void {
  const tb = table?.tBodies[0];
  if (!table || !tb || table.dataset.paged) return;
  table.dataset.paged = "1";
  // forEach(pageTable) 처럼 불려 pcPer 에 순번(0, 1…)이 들어와도 줄이 사라지지 않게(「1 / Infinity쪽」으로 줄이 모두 숨던 오류).
  const pc = Number.isFinite(pcPer) && pcPer >= 2 ? Math.floor(pcPer) : 15;
  const per = perPage(isNarrow(), opt?.fixed ? pc : Infinity, pc);
  // 딸린 줄(pager.ts TAIL_ROW)은 쪽 수에 세지 않고 윗줄과 함께 숨긴다(markRow).
  const main = Array.from(tb.rows).filter((r) => !r.matches(TAIL_ROW));
  pageRows(main, table.closest(".tw, .proof-ev, .cost-scroll") ?? table, per, opt && typeof opt === "object" ? opt : {});
}
/** 긴 카드 목록(ul.items 등)을 쪽으로. 쪽 크기: PC 5개, 휴대폰 3개. key: 다시 그려도 보던 쪽을 기억한다. */
export function pageList(ul: HTMLElement | null, opt: PageOpt = {}): void {
  if (!ul || ul.dataset.paged) return;
  ul.dataset.paged = "1";
  pageRows(Array.from(ul.children) as HTMLElement[], ul, isNarrow() ? 3 : 5, opt);
}
/** 이 칸을 감싼 스크롤 칸(.fit-scroll·서랍). 겹쳐 있으면(화면 칸 안의 내 화면 칸) 실제로 넘치는 쪽, 없으면 바깥쪽을 준다. */
export function fitBox(el: Element): HTMLElement | null {
  const all: HTMLElement[] = [];
  for (let p = el.parentElement?.closest<HTMLElement>(".fit-scroll, .drawer-b") ?? null; p; p = p.parentElement?.closest<HTMLElement>(".fit-scroll, .drawer-b") ?? null) all.push(p);
  if (!all.length) return null;
  return all.reduce((a, b) => (b.scrollHeight - b.clientHeight >= a.scrollHeight - a.clientHeight ? b : a));
}
/** 감싼 스크롤 칸들 가운데 가장 위에서 끝나는 아래 끝. */
function fitEnd(el: Element): number {
  let end = Infinity;
  for (let p = el.parentElement?.closest<HTMLElement>(".fit-scroll, .drawer-b") ?? null; p; p = p.parentElement?.closest<HTMLElement>(".fit-scroll, .drawer-b") ?? null) end = Math.min(end, p.getBoundingClientRect().bottom);
  return end;
}
const pagers = new WeakMap<Element, () => void>();   // 줄 → 그 줄이 든 쪽을 여는 함수
/** 쪽으로 나뉜 표·목록에서 이 줄(또는 딸린 줄·줄 안의 것)이 든 쪽을 연다. 표가 표 안에 있으면 바깥 표도. */
export function pageReveal(el: Element): void {
  for (let e: Element | null = el; e; e = e.parentElement) pagers.get(headRow(e)!)?.();
}
const keptPage = new Map<string, number>();   // 다시 그려도 기억할 「지금 쪽 첫 줄 번호」
/** 줄(과 딸린 줄)을 쪽으로 나눈다. PC는 줄마다 잰 높이로 감싼 칸을 꽉 채우고(pager.ts cutPages), 휴대폰·fixed 는 per0 줄씩.
 *  first = 지금 쪽의 첫 줄 번호: 쪽 크기가 바뀌어도(다시 잼) 이 줄이 든 쪽을 보인다. 고른 줄(is-target·is-sel)이 있으면 그 줄이 든 쪽. */
function pageRows(rows: HTMLElement[], anchor: Element, per0: number, opt: PageOpt = {}): void {
  const key = opt.key;
  if (rows.length <= Math.min(per0, 3)) return;
  const even = (n: number) => Array.from({ length: Math.max(1, Math.ceil(rows.length / n)) }, (_, i) => i * n);
  let cuts = even(per0), page = 0, cut = 0;   // cut = 그래도 넘쳐 덜어 낸 높이
  let first = key ? keptPage.get(key) ?? 0 : 0;
  // 고른 줄은 filterTable 과 같게 is-target·is-sel 둘 다(STANDARD 「스크롤」: 고른 줄이 있는 쪽을 연다).
  const target = rows.findIndex(isSelectedRow);
  if (target >= 0) first = target;
  const nav = document.createElement("nav");
  nav.className = "ft-pager no-print"; nav.setAttribute("aria-label", "페이지");
  nav.innerHTML = `<button type="button" class="tool-btn" data-tp="-1">‹ 이전</button><span class="ft-pn"></span><button type="button" class="tool-btn" data-tp="1">다음 ›</button>`;
  // 다른 쪽 줄은 화면에서만 숨긴다(pg-off, 인쇄 = 모든 줄).
  const vis = (r: HTMLElement, on: boolean) => markRow(r, PAGE_OFF, !on);
  const draw = () => {
    const pages = cuts.length;
    page = Math.min(pageOf(cuts, first), pages - 1);
    const a = cuts[page]!, b = cuts[page + 1] ?? rows.length;
    if (key) keptPage.set(key, first);
    rows.forEach((r, i) => vis(r, i >= a && i < b));
    nav.hidden = pages <= 1;
    nav.querySelector(".ft-pn")!.textContent = pagerText(page, pages, a, b, rows.length);
    nav.querySelectorAll<HTMLButtonElement>("[data-tp]").forEach((x) => { x.disabled = x.dataset.tp === "-1" ? page === 0 : page >= pages - 1; });
  };
  // PC: 모든 줄을 보인 채 높이를 재고, 표가 든 스크롤 칸 아래 끝까지(쪽 넘기기 줄·표 아래 짧은 것 몫을 빼고) 들어가는 만큼씩 싣는다.
  const measure = (): number[] | null => {
    if (opt.fixed || isNarrow() || !(anchor as HTMLElement).offsetParent) return null;
    const sc = fitBox(anchor);
    if (!sc || sc.clientHeight <= 0) return null;
    rows.forEach((r) => vis(r, true)); nav.hidden = false;
    const hs = rows.map((r) => ({ h: r.getBoundingClientRect().height + tailRows(r).reduce((x, t) => x + t.getBoundingClientRect().height, 0) }));
    if (!hs[0]!.h) return null;
    const end = fitEnd(anchor) - (parseFloat(getComputedStyle(sc).paddingBottom) || 0);
    const below = heightBelow(anchor, sc, nav);
    const navH = nav.getBoundingClientRect().height + (parseFloat(getComputedStyle(nav).marginTop) || 0);
    // 줄 묶음(tbody) 아래 표 끝까지(합계 줄 tfoot·감싼 칸 여백·테두리)도 쪽마다 붙으므로 뺀다.
    const tailOfTable = Math.max(0, anchor.getBoundingClientRect().bottom - rows[0]!.parentElement!.getBoundingClientRect().bottom);
    const room = end - rows[0]!.getBoundingClientRect().top - tailOfTable - navH - (below < sc.clientHeight * 0.4 ? below : 0) - cut - 4;
    return cutPages(hs, () => 0, room);
  };
  const refit = () => {
    cut = 0;   // 덜어 낼 높이는 맞출 때마다 새로 잰다(쌓지 않음)
    let m = measure();
    if (m) cuts = m;
    draw();
    // 그래도 넘치면(재는 사이 모양이 바뀜) 이 표 몫(쪽 넘김 줄·바로 아래 짧은 것)이 넘친 만큼만 덜고 한 번 더.
    const sc = m ? fitBox(anchor) : null;
    const over = sc ? ownOverflow(nav.hidden ? anchor : nav, sc, heightBelow(anchor, sc, nav)) : 0;
    if (sc && over > 2 && cuts.length > 1) { cut = Math.round(over); m = measure(); if (m) { cuts = m; draw(); } }
  };
  rows.forEach((r, i) => pagers.set(r, () => { first = i; draw(); }));
  nav.addEventListener("click", (e) => { const b = (e.target as HTMLElement).closest<HTMLButtonElement>("[data-tp]"); if (!b) return; const p = Math.max(0, Math.min(cuts.length - 1, page + Number(b.dataset.tp))); first = cuts[p]!; draw(); });
  anchor.after(nav);
  draw();
  refit();
  // 탭·메뉴를 바꿔 표가 화면에 들어올 때마다 다시 맞춘다(너비가 그대로면 ResizeObserver 는 안 알려 준다).
  if (typeof IntersectionObserver === "function") new IntersectionObserver((es) => { if (es.some((e) => e.isIntersecting)) refit(); }).observe(anchor);
  // 높이 맞추는 틀(fit.ts 의 .fit-scroll)은 그린 뒤에 생긴다: 조금 뒤에 한 번 더 맞춘다.
  if (typeof setTimeout === "function") { setTimeout(refit, 60); setTimeout(refit, 450); }
  if (typeof ResizeObserver === "function") {
    // 표 너비가 바뀔 때(탭이 열려 보이게 됨·창 크기 바뀜)만 다시 맞춘다. 쪽을 넘겨 높이가 바뀌는 것에는 반응하지 않는다.
    let w = -1;
    new ResizeObserver((es) => { const nw = Math.round(es[0]?.contentRect.width ?? 0); if (nw !== w) { w = nw; if (nw > 0) refit(); } }).observe(anchor);
  }
}

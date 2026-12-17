// 긴 칸을 작은 탭으로 나눠 한 번에 한 묶음만 보인다(사용자 2026-12-02 「모든 화면에서 스크롤을 계속 내리게 하지 마」, 결정 카드 「보고서는 빼고 진행」).
import { keepGet, keepSet } from "./keep";
import { pageToTop } from "./fit";
import { cutPages, heightBelow, ownOverflow, pageOf, pagerText } from "./pager";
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

/** 숨은 묶음 안의 줄로 가야 하면(#own/<항목> 등) 그 묶음을 연다. */
export function stabReveal(el: Element): void {
  const body = el.closest<HTMLElement>(".stab-body");
  if (!body || !body.hidden) return;
  const box = body.parentElement!, key = box.querySelector<HTMLElement>(":scope > .stabs")?.dataset.stabKey ?? "";
  show(box, key, body.dataset.stab!);
  stabReveal(box);
}

/** 긴 표를 쪽으로 나눈다(서랍의 근거 전표 등). 쪽 크기: PC 는 화면 높이에 맞춤(처음 값 15줄), 휴대폰 6줄.
 *  key: 표를 다시 그려도(innerHTML) 보던 쪽을 기억한다. */
/** fixed: 화면 높이에 맞추지 않고 정한 줄 수로(펼친 「자세히」처럼 원래 내려 보는 칸 안의 표, 2026-12-02 점검 5). */
export type PageOpt = { key?: string; fixed?: boolean };
export function pageTable(table: HTMLTableElement | null, pcPer = 15, opt: PageOpt = {}): void {
  const tb = table?.tBodies[0];
  if (!table || !tb || table.dataset.paged) return;
  table.dataset.paged = "1";
  // forEach(pageTable) 처럼 불려 pcPer 에 순번(0, 1…)이 들어와도 줄이 사라지지 않게(「1 / Infinity쪽」으로 줄이 모두 숨던 오류).
  const per = narrow() ? 6 : Number.isFinite(pcPer) && pcPer >= 2 ? Math.floor(pcPer) : 15;
  // 딸린 줄(근거 .ev-row, 계좌 넣기 칸 .pay-form-row)은 제 윗줄에 딸린 줄이다: 쪽 수에 세지 않고 윗줄과 함께 숨긴다.
  const tail = (r: Element) => r.classList.contains("ev-row") || r.classList.contains("pay-form-row");
  const all = Array.from(tb.rows), main = all.filter((r) => !tail(r));
  const tails = new Map<HTMLElement, HTMLElement[]>();
  let cur: HTMLElement | null = null;
  for (const r of all) { if (tail(r)) { if (cur) tails.get(cur)!.push(r); } else { cur = r; tails.set(r, []); } }
  pageRows(main, table.closest(".tw, .proof-ev, .cost-scroll") ?? table, per, tails, opt && typeof opt === "object" ? opt : {});
}
/** 긴 카드 목록(ul.items 등)을 쪽으로. 쪽 크기: PC 5개, 휴대폰 3개. */
export function pageList(ul: HTMLElement | null): void {
  if (!ul || ul.dataset.paged) return;
  ul.dataset.paged = "1";
  pageRows(Array.from(ul.children) as HTMLElement[], ul, narrow() ? 3 : 5);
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
const twoPeers = new WeakMap<Element, Map<Element, { nat: number; set: (n: number) => void }>>();
const narrow = () => typeof matchMedia === "function" && matchMedia("(max-width: 860px)").matches;
const keptPage = new Map<string, number>();   // 다시 그려도 기억할 「지금 쪽 첫 줄 번호」
/** 줄(과 딸린 줄)을 쪽으로 나눈다. PC는 줄마다 잰 높이로 감싼 칸을 꽉 채우고(pager.ts cutPages), 휴대폰·fixed 는 per0 줄씩.
 *  first = 지금 쪽의 첫 줄 번호: 쪽 크기가 바뀌어도(다시 잼) 이 줄이 든 쪽을 보인다. 고른 줄(is-target·is-sel)이 있으면 그 줄이 든 쪽. */
function pageRows(rows: HTMLElement[], anchor: Element, per0: number, tails?: Map<HTMLElement, HTMLElement[]>, opt: PageOpt = {}): void {
  const key = opt.key;
  if (rows.length <= Math.min(per0, 3)) return;
  const even = (n: number) => Array.from({ length: Math.max(1, Math.ceil(rows.length / n)) }, (_, i) => i * n);
  let cuts = even(per0), page = 0, cut = 0;   // cut = 그래도 넘쳐 덜어 낸 높이
  let first = key ? keptPage.get(key) ?? 0 : 0;
  // 고른 줄은 filterTable 과 같게 is-target·is-sel 둘 다(STANDARD 「스크롤」: 고른 줄이 있는 쪽을 연다).
  const target = rows.findIndex((r) => r.classList.contains("is-target") || r.classList.contains("is-sel"));
  if (target >= 0) first = target;
  const nav = document.createElement("nav");
  nav.className = "ft-pager no-print"; nav.setAttribute("aria-label", "페이지");
  nav.innerHTML = `<button type="button" class="tool-btn" data-tp="-1">‹ 이전</button><span class="ft-pn"></span><button type="button" class="tool-btn" data-tp="1">다음 ›</button>`;
  const vis = (r: HTMLElement, on: boolean) => { r.style.display = on ? "" : "none"; tails?.get(r)?.forEach((t) => { t.style.display = on ? "" : "none"; }); };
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
  const measure = (max = Infinity): number[] | null => {
    if (opt.fixed || narrow() || !(anchor as HTMLElement).offsetParent) return null;
    const sc = fitBox(anchor);
    if (!sc || sc.clientHeight <= 0) return null;
    rows.forEach((r) => vis(r, true)); nav.hidden = false;
    const hs = rows.map((r) => ({ h: r.getBoundingClientRect().height + (tails?.get(r) ?? []).reduce((x, t) => x + t.getBoundingClientRect().height, 0) }));
    if (!hs[0]!.h) return null;
    const end = fitEnd(anchor) - (parseFloat(getComputedStyle(sc).paddingBottom) || 0);
    const below = heightBelow(anchor, sc, nav);
    const navH = nav.getBoundingClientRect().height + (parseFloat(getComputedStyle(nav).marginTop) || 0);
    // 줄 묶음(tbody) 아래 표 끝까지(합계 줄 tfoot·감싼 칸 여백·테두리)도 쪽마다 붙으므로 뺀다.
    const tailOfTable = Math.max(0, anchor.getBoundingClientRect().bottom - rows[0]!.parentElement!.getBoundingClientRect().bottom);
    const room = end - rows[0]!.getBoundingClientRect().top - tailOfTable - navH - (below < sc.clientHeight * 0.4 ? below : 0) - cut - 4;
    return cutPages(hs, () => 0, room, max);
  };
  let peerMax = Infinity;   // 나란히 놓인 짝 표에 맞춘 한 쪽 줄 수 상한
  const fitOnce = () => {
    cut = 0;   // 덜어 낼 높이는 맞출 때마다 새로 잰다(쌓지 않음)
    let m = measure(peerMax);
    if (m) cuts = m;
    draw();
    // 그래도 넘치면(재는 사이 모양이 바뀜) 이 표 몫(쪽 넘김 줄·바로 아래 짧은 것)이 넘친 만큼만 덜고 한 번 더.
    const sc = m ? fitBox(anchor) : null;
    const over = sc ? ownOverflow(nav.hidden ? anchor : nav, sc, heightBelow(anchor, sc, nav)) : 0;
    if (sc && over > 2 && cuts.length > 1) { cut = Math.round(over); m = measure(peerMax); if (m) { cuts = m; draw(); } }
    return m;
  };
  const refit = () => {
    peerMax = Infinity;
    const m = fitOnce();
    // 나란히 놓인 두 표(.two)는 한 쪽 줄 수를 같게 한다: 각자 들어가는 줄 수(nat) 가운데 작은 쪽에 맞추고, 줄 높이는 다시 잰다.
    const two = anchor.closest(".two");
    if (two && m) {
      const g = twoPeers.get(two) ?? new Map<Element, { nat: number; set: (n: number) => void }>();
      twoPeers.set(two, g);
      for (const k of [...g.keys()]) if (!k.isConnected) g.delete(k);   // 다시 그려 떨어진 표는 뺀다
      g.set(anchor, { nat: cuts[1] ?? rows.length, set: (n: number) => { peerMax = n; fitOnce(); } });
      const least = Math.min(...[...g.values()].map((x) => x.nat));
      g.forEach((x) => x.set(least));
    }
  };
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

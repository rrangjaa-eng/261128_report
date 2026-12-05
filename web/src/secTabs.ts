// 긴 칸을 작은 탭으로 나눠 한 번에 한 묶음만 보인다(사용자 2026-12-02 「모든 화면에서 스크롤을 계속 내리게 하지 마」, 결정 카드 「보고서는 빼고 진행」).
import { keepGet, keepSet } from "./keep";
import { pageToTop } from "./fit";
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
const twoPeers = new WeakMap<Element, Map<Element, { per: () => number; set: (n: number) => void }>>();
const narrow = () => typeof matchMedia === "function" && matchMedia("(max-width: 860px)").matches;
const keptPage = new Map<string, { first: number; per: number }>();   // 다시 그려도 기억할 「첫 줄 번호·쪽 크기」
function pageRows(rows: HTMLElement[], anchor: Element, per0: number, tails?: Map<HTMLElement, HTMLElement[]>, opt: PageOpt = {}): void {
  const key = opt.key;
  if (rows.length <= Math.min(per0, 3)) return;
  // 쪽 크기는 화면 높이에 맞춘다(화면 안에서 다시 스크롤하지 않게, 2026-12-02 전수 조사): 보이는 첫 줄부터 화면 아래까지 들어가는 줄 수.
  // 아직 안 보이는 표(다른 탭 안)는 per0 으로 두었다가 보이게 되면 다시 맞춘다.
  const fitPer = (): number => {
    if (narrow() || typeof innerHeight !== "number") return per0;
    const first = rows.find((r) => r.style.display !== "none" && r.offsetParent) ?? null;
    if (!first) return per;
    const b = first.getBoundingClientRect();
    if (!b.height) return per;
    // 표가 든 스크롤 칸(없으면 창) 아래 끝까지. 표 아래에 있는 것(접힌 칸 제목 등)과 쪽 넘기기 줄 높이는 뺀다. 아래가 길면(펼친 칸) 빼지 않는다.
    const sc = fitBox(anchor);
    const end = sc ? fitEnd(anchor) : innerHeight;
    const ab = anchor.getBoundingClientRect();
    // 표 아래에 실제로 있는 것의 높이(빈 자리는 세지 않는다: scrollHeight 로 재면 내용이 짧을 때 빈 자리까지 「아래 내용」으로 세어 줄 수가 줄었다).
    let below = 0;
    for (let e: Element | null = anchor; sc && e && e !== sc; e = e.parentElement) {
      for (let n = e.nextElementSibling as HTMLElement | null; n; n = n.nextElementSibling as HTMLElement | null) {
        if (n === nav || !n.offsetParent) continue;
        const r = n.getBoundingClientRect();
        if (r.top >= ab.bottom - 1) below += r.height + (parseFloat(getComputedStyle(n).marginTop) || 0);   // 옆 칸(나란히 놓인 것)은 빼고 아래 것만
      }
    }
    const head = b.top;
    const room = end - head - 52 - (sc && below < sc.clientHeight * 0.4 ? below : 0);
    return Math.max(3, Math.floor(room / b.height));
  };
  let per = per0;
  const nav = document.createElement("nav");
  nav.className = "ft-pager no-print"; nav.setAttribute("aria-label", "페이지");
  nav.innerHTML = `<button type="button" class="tool-btn" data-tp="-1">‹ 이전</button><span class="ft-pn"></span><button type="button" class="tool-btn" data-tp="1">다음 ›</button>`;
  // first = 지금 쪽의 첫 줄 번호. 쪽 크기가 바뀌어도(화면 맞춤) 이 줄이 든 쪽을 보인다. 쪽을 넘길 때만 바뀐다.
  let page = 0, first = 0;
  const kept = key ? keptPage.get(key) : undefined;
  if (kept) { per = kept.per; first = kept.first; }
  const target = rows.findIndex((r) => r.classList.contains("is-target"));   // 고른 줄이 있으면 그 줄이 든 쪽
  if (target >= 0) first = target;
  const draw = () => {
    const pages = Math.max(1, Math.ceil(rows.length / per));
    page = Math.min(Math.floor(first / per), pages - 1);
    if (key) keptPage.set(key, { first, per });
    rows.forEach((r, i) => { const on = Math.floor(i / per) === page; r.style.display = on ? "" : "none"; tails?.get(r)?.forEach((t) => { t.style.display = on ? "" : "none"; }); });
    nav.hidden = pages <= 1;
    nav.querySelector(".ft-pn")!.textContent = `${page + 1} / ${pages}페이지 · ${rows.length.toLocaleString("ko-KR")}행`;
    nav.querySelectorAll<HTMLButtonElement>("[data-tp]").forEach((b) => { b.disabled = b.dataset.tp === "-1" ? page === 0 : page >= pages - 1; });
  };
  const setPer = (n: number) => { if (n !== per) { per = n; draw(); } };
  const refit = () => {
    if (opt.fixed) return;
    setPer(fitPer());
    // 그래도 화면 칸이 넘치면 넘친 만큼 줄 수를 줄인다(표 아래 글·쪽 넘기기 줄 높이가 제각각).
    const first = rows.find((r) => r.style.display !== "none" && r.offsetParent);
    if (!fitBox(anchor) || !first || narrow()) return;
    const rh = first.getBoundingClientRect().height;
    for (let i = 0; i < 3 && rh > 0; i++) {   // 쪽 넘기기 줄이 새로 생기면 그만큼 또 넘칠 수 있어 몇 번 본다
      // 넘친 만큼 = 이 표(와 쪽 넘기기 줄)의 아래 끝이 칸 높이를 넘은 만큼. 표 아래 것이 짧으면 그것도 넣고, 길면(옆·아래의 다른 표) 뺀다.
      const sc = fitBox(anchor)!, last = nav.hidden ? anchor : nav;
      const bottom = last.getBoundingClientRect().bottom - sc.getBoundingClientRect().top + sc.scrollTop, under = Math.max(0, sc.scrollHeight - bottom);
      const over = Math.min(sc.scrollHeight - sc.clientHeight, bottom + (under < sc.clientHeight * 0.4 ? under : 0) - sc.clientHeight);
      if (over <= 2) break;
      const shown = rows.filter((r) => r.style.display !== "none").length, cut = Math.ceil(over / rh);   // 지금 보이는 줄 수에서 뺀다(쪽 크기가 줄 수보다 클 수 있다)
      const keep = Math.max(2, shown - cut);
      if (keep >= shown) break;
      setPer(keep);
    }
    // 나란히 놓인 두 표(.two)는 줄 수를 같게 한다(한쪽만 줄어 짝이 안 맞던 것).
    const two = anchor.closest(".two");
    if (two) {
      const g = twoPeers.get(two) ?? new Map<Element, { per: () => number; set: (n: number) => void }>();
      twoPeers.set(two, g); g.set(anchor, { per: () => per, set: setPer });
      const least = Math.min(...[...g.values()].map((x) => x.per()));
      g.forEach((x) => x.set(least));
    }
  };
  nav.addEventListener("click", (e) => { const b = (e.target as HTMLElement).closest<HTMLButtonElement>("[data-tp]"); if (!b) return; first = Math.max(0, (page + Number(b.dataset.tp)) * per); draw(); });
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

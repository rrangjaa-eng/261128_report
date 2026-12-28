// 긴 칸을 작은 탭으로 나눠 한 번에 한 묶음만 보인다(사용자 2026-12-02 「모든 화면에서 스크롤을 계속 내리게 하지 마」, 결정 카드 「보고서는 빼고 진행」).
import { keepGet, keepSet } from "./keep";
import { pageToTop } from "./fit";
import { colsOf, headRow, isSelectedRow, markRow, MORE_OFF, moreButton, moreFor, onNarrow, PHONE_ROWS, TAIL_ROW } from "./pager";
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
  // 화면에서만 숨긴다(part-off, 인쇄 = 모든 칸).
  const only = (p: string | null) => cells.forEach((c) => { c.classList.toggle(PART_OFF, p !== null && c.dataset.part !== p); });
  const pick = () => {
    const want = pickedOf(key) ?? "", cur = parts.includes(want) ? want : parts[0]!;
    only(cur);
    nav.querySelectorAll("button").forEach((b) => { const on = String(b.dataset.part === cur); b.setAttribute("aria-pressed", on); b.setAttribute("aria-selected", on); });
  };
  // 넘치는지는 모든 칸을 펴고 잰다.
  const fit = () => {
    if (!box.clientWidth) return;   // 아직 안 보이는 화면
    only(null);
    const wide = getComputedStyle(table).display === "table" && table.offsetWidth > box.clientWidth + 1;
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

/** 긴 표(서랍의 근거 전표, 펼친 칸의 표 등): PC 는 모든 줄, 휴대폰은 15건씩 더 보기. key: 표를 다시 그려도(innerHTML) 편 건수를 기억한다. */
export function moreTable(table: HTMLTableElement | null, opt: { key?: string } = {}): void {
  const tb = table?.tBodies[0];
  // 딸린 줄(pager.ts TAIL_ROW)은 건수에 세지 않고 윗줄과 함께 숨긴다(markRow).
  if (table && tb) moreRows(tb, Array.from(tb.rows).filter((r) => !r.matches(TAIL_ROW)), colsOf(table), opt.key);
}
/** 긴 카드 목록(ul.items 등). 규칙은 표와 같다. 머리줄([data-lead])은 건수에 세지 않고 바로 뒤 줄과 함께 숨는다. */
export function moreList(ul: HTMLElement | null, opt: { key?: string } = {}): void {
  if (ul) moreRows(ul, (Array.from(ul.children) as HTMLElement[]).filter((r) => !r.matches("[data-lead]")), 0, opt.key, Array.from(ul.children) as HTMLElement[]);
}
const openers = new WeakMap<Element, () => void>();   // 줄 → 그 줄까지 펴는 함수
/** 휴대폰에서 아직 안 편 줄(또는 딸린 줄·줄 안의 것)이면 그 줄까지 편다. 표가 표 안에 있으면 바깥 표도. */
export function moreReveal(el: Element): void {
  for (let e: Element | null = el; e; e = e.parentElement) openers.get(headRow(e)!)?.();
}
onNarrow(() => document.querySelectorAll(".is-target, .is-sel").forEach(moreReveal));
const mounted = new WeakSet<Element>();
const keptMore = new Map<string, number>();   // 다시 그려도 기억할 편 건수
function moreRows(list: HTMLElement, rows: HTMLElement[], cols: number, key?: string, all: HTMLElement[] = []): void {
  if (rows.length <= PHONE_ROWS || mounted.has(list)) return;
  mounted.add(list);
  // 고른 줄(is-target·is-sel)이 뒤에 있으면 그 줄까지 편 채로 시작한다(filterTable 과 같은 규칙).
  let n = Math.max((key && keptMore.get(key)) || PHONE_ROWS, moreFor(rows.findIndex(isSelectedRow)));
  const draw = () => {
    if (key) keptMore.set(key, n);
    rows.forEach((r, i) => markRow(r, MORE_OFF, i >= n));
    let off = false;
    for (const x of [...all].reverse()) if (x.matches("[data-lead]")) markRow(x, MORE_OFF, off); else off = x.classList.contains(MORE_OFF);
    say(Math.min(n, rows.length), rows.length);
  };
  const say = moreButton(list, cols, () => { n += PHONE_ROWS; draw(); });
  rows.forEach((r, i) => openers.set(r, () => { if (i >= n) { n = moreFor(i); draw(); } }));
  draw();
}

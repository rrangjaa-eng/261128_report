// 긴 칸을 작은 탭으로 나눠 한 번에 한 묶음만 보인다(사용자 2026-12-02 「모든 화면에서 스크롤을 계속 내리게 하지 마」, 결정 카드 「보고서는 빼고 진행」).
// 화면을 다시 그린 뒤 부른다. 묶음은 box 의 바로 아래 자식 중 start 선택자에 맞는 것부터 다음 묶음 전까지. 첫 묶음 앞의 것은 첫 묶음에 든다.
// 고른 묶음은 key 마다 기억해 다시 그려도 그대로다. 묶음을 여는 <details> 는 펼쳐 둔다(탭 안에서는 접을 까닭이 없다).

export interface SecDef { title: string; start: string }
const picked = new Map<string, string>();

/** keep=false 이면 열 때마다 첫 묶음부터(서랍처럼 매번 다른 내용). */
export function secTabs(box: HTMLElement | null, key: string, defs: SecDef[], keep = true): void {
  if (!box || box.querySelector(":scope > .stabs")) return;
  if (!keep) picked.delete(key);
  const kids = Array.from(box.children) as HTMLElement[];
  const marks = defs.map((d) => ({ d, i: kids.findIndex((k) => k.matches(d.start)) })).filter((x) => x.i >= 0).sort((a, b) => a.i - b.i);
  if (marks.length < 2) return;
  marks[0]!.i = 0;
  const cur = marks.some((m) => m.d.title === picked.get(key)) ? picked.get(key)! : marks[0]!.d.title;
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
  picked.set(key, title);
  box.querySelectorAll<HTMLElement>(":scope > .stab-body").forEach((x) => { x.hidden = x.dataset.stab !== title; });
  box.querySelectorAll<HTMLButtonElement>(":scope > .stabs > button").forEach((b) => { const on = b.dataset.stab === title; b.setAttribute("aria-pressed", String(on)); b.setAttribute("aria-selected", String(on)); });
  const sc = box.closest<HTMLElement>(".fit-scroll, .drawer-b");
  if (sc && sc.scrollTop > nav0(box)) sc.scrollTop = nav0(box);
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

/** 긴 표를 쪽으로 나눈다(서랍의 근거 전표 등, 다시 그리지 않는 표). 쪽 크기: PC 15줄, 휴대폰 6줄. */
export function pageTable(table: HTMLTableElement | null, pcPer = 15): void {
  const tb = table?.tBodies[0];
  if (!table || !tb || table.dataset.paged) return;
  table.dataset.paged = "1";
  pageRows(Array.from(tb.rows), table.closest(".tw, .proof-ev") ?? table, narrow() ? 6 : pcPer);
}
/** 긴 카드 목록(ul.items 등)을 쪽으로. 쪽 크기: PC 5개, 휴대폰 3개. */
export function pageList(ul: HTMLElement | null): void {
  if (!ul || ul.dataset.paged) return;
  ul.dataset.paged = "1";
  pageRows(Array.from(ul.children) as HTMLElement[], ul, narrow() ? 3 : 5);
}
const narrow = () => typeof matchMedia === "function" && matchMedia("(max-width: 860px)").matches;
function pageRows(rows: HTMLElement[], anchor: Element, per: number): void {
  if (rows.length <= per) return;
  const pages = Math.ceil(rows.length / per);
  const nav = document.createElement("nav");
  nav.className = "ft-pager no-print"; nav.setAttribute("aria-label", "쪽");
  nav.innerHTML = `<button type="button" class="tool-btn" data-tp="-1">‹ 이전</button><span class="ft-pn"></span><button type="button" class="tool-btn" data-tp="1">다음 ›</button>`;
  let page = 0;
  const draw = () => {
    rows.forEach((r, i) => { r.style.display = Math.floor(i / per) === page ? "" : "none"; });
    nav.querySelector(".ft-pn")!.textContent = `${page + 1} / ${pages}쪽 · ${rows.length.toLocaleString("ko-KR")}줄`;
    nav.querySelectorAll<HTMLButtonElement>("[data-tp]").forEach((b) => { b.disabled = b.dataset.tp === "-1" ? page === 0 : page >= pages - 1; });
  };
  nav.addEventListener("click", (e) => { const b = (e.target as HTMLElement).closest<HTMLButtonElement>("[data-tp]"); if (!b) return; page = Math.min(pages - 1, Math.max(0, page + Number(b.dataset.tp))); draw(); });
  anchor.after(nav);
  draw();
}

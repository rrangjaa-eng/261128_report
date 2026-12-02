// 결산·세금 묶음(.csec) 안이 화면보다 길면 쪽으로 나눈다(사용자 2026-12-02 「결산 18칸도 고친 뒤 머지」).
// 표는 줄 단위, 목록은 항목 단위, 입력 칸은 칸 단위로 잘라 한 쪽에 들어가는 만큼만 보인다. 접힌 칸은 펼치면 다시 나눈다.
// 숨기기는 data-pg-off 로만 한다(화면이 쓰는 hidden 과 섞이지 않게). 휴대폰(860px 이하)과 인쇄는 나누지 않는다.

type Leaf = HTMLElement[];   // 함께 보이고 함께 숨는 것(보통 하나, 칸을 합친 표 줄은 여럿)
interface State { first: number; sig: string; nav: HTMLElement | null; next: HTMLElement | null }

const OFF = "data-pg-off";
const KEEP_NEXT = /^(H[1-6]|DT|SUMMARY|LEGEND)$/;   // 쪽 끝에 홀로 남기지 않는 것(제목·낱말·접힌 칸 이름)
const states = new WeakMap<HTMLElement, State>();
const kept = new Map<string, number>();   // 다시 그려도 보던 쪽(묶음 이름 → 첫 조각 번호)
const narrow = () => typeof matchMedia === "function" && matchMedia("(max-width: 860px)").matches;
const shown = (e: Element) => getComputedStyle(e).display !== "none";

/** 묶음 안을 조각(leaf)으로 나눈다. boxes = 조각을 담은 상자(조각이 모두 숨으면 함께 숨김). */
export function leavesOf(root: HTMLElement): { leaves: Leaf[]; boxes: Map<Leaf, HTMLElement[]> } {
  const leaves: Leaf[] = [], boxes = new Map<Leaf, HTMLElement[]>();
  const add = (l: Leaf, path: HTMLElement[]) => { leaves.push(l); boxes.set(l, path); };
  const walk = (e: HTMLElement, path: HTMLElement[]) => {
    for (const c of Array.from(e.children) as HTMLElement[]) {
      if (c.hidden || c.classList.contains("csec-pager") || c.classList.contains("sec-next") || c.tagName === "TEMPLATE" || !shown(c)) continue;
      const tag = c.tagName, here = [...path, c];
      if (tag === "TABLE") {
        const t = c as HTMLTableElement;
        const rows = [...Array.from(t.tBodies).flatMap((b) => Array.from(b.rows)), ...Array.from(t.tFoot?.rows ?? [])].filter(shown);
        if (rows.length < 2) { add([c], path); continue; }
        // 칸을 아래로 합친 줄(rowspan)은 그 묶음을 한 조각으로.
        let span = 0, cur: Leaf | null = null;
        for (const r of rows) {
          if (span > 0 && cur) { cur.push(r); span--; continue; }
          cur = [r]; add(cur, here);
          span = Math.max(1, ...Array.from(r.cells).map((x) => x.rowSpan || 1)) - 1;
        }
      } else if (tag === "UL" || tag === "OL" || tag === "DL") {
        const items = (Array.from(c.children) as HTMLElement[]).filter(shown);
        const d = getComputedStyle(c).display;
        if (items.length < 2 || /flex|grid/.test(d)) { add([c], path); continue; }
        if (tag === "OL") items.forEach((li, i) => { if (li.tagName === "LI" && !li.hasAttribute("value")) li.setAttribute("value", String(i + 1)); });   // 쪽을 넘겨도 번호가 이어지게
        items.forEach((li) => add([li], here));
      } else if (tag === "DETAILS") {
        if ((c as HTMLDetailsElement).open) walk(c, here); else add([c], path);
      } else if ((tag === "DIV" || tag === "FORM" || tag === "FIELDSET" || tag === "SECTION") && c.children.length && !/flex|grid|inline/.test(getComputedStyle(c).display)) {
        walk(c, here);
      } else add([c], path);
    }
  };
  walk(root, []);
  return { leaves, boxes };
}

/** 쪽 시작 번호들. fits(i, j) = i번째부터 j번째 조각까지 한 쪽에 들어가는가. */
export function pageStarts(n: number, fits: (i: number, j: number) => boolean, keepNext: (i: number) => boolean = () => false): number[] {
  const starts: number[] = [];
  for (let i = 0; i < n;) {
    starts.push(i);
    let j = i + 1;
    while (j < n && fits(i, j)) j++;
    while (j < n && j - 1 > i && keepNext(j - 1)) j--;   // 제목이 쪽 끝에 홀로 남으면 다음 쪽으로
    i = j;
  }
  return starts;
}

function clear(sec: HTMLElement): void {
  sec.querySelectorAll(`[${OFF}]`).forEach((x) => x.removeAttribute(OFF));
  const st = states.get(sec);
  if (st?.nav) { if (st.next) sec.querySelector(".sec-next")?.append(st.next); st.nav.remove(); st.nav = null; st.next = null; }
}

/** 보이는 묶음 하나를 쪽으로 나눈다. force = 크기가 같아도 다시(접힌 칸을 여닫았을 때). */
export function pageBlocks(sec: HTMLElement, key: string, force = false): void {
  if (!sec.isConnected || sec.hidden || !sec.clientHeight) return;
  let st = states.get(sec);
  if (!st) { st = { first: kept.get(key) ?? 0, sig: "", nav: null, next: null }; states.set(sec, st); }
  if (narrow()) { clear(sec); st.sig = ""; return; }
  const sig = `${sec.clientHeight + (st.nav?.offsetHeight ?? 0)}x${sec.clientWidth}`;
  if (!force && sig === st.sig) return;
  // 처음 상태로 돌린 뒤 다 들어가면 나누지 않는다.
  const curEl = sec.querySelector<HTMLElement>(`[data-pg-first]`);
  clear(sec);
  st.sig = sig;
  if (sec.scrollHeight <= sec.clientHeight + 1) { st.first = 0; return; }
  // 쪽 넘기기 줄(묶음 아래 고정). 「다음: …」 단추는 이 줄 오른쪽으로 옮긴다.
  const nav = document.createElement("nav");
  nav.className = "ft-pager csec-pager no-print"; nav.setAttribute("aria-label", "쪽");
  nav.innerHTML = `<button type="button" class="tool-btn" data-bp="-1">‹ 이전</button><span class="ft-pn"></span><button type="button" class="tool-btn" data-bp="1">다음 ›</button><span class="csec-pager-gap"></span>`;
  const nextBtn = sec.querySelector<HTMLElement>(":scope > .sec-next > button");
  if (nextBtn) nav.append(nextBtn);
  sec.after(nav);
  st.nav = nav; st.next = nextBtn;
  sec.querySelector<HTMLElement>(":scope > .sec-next")?.setAttribute(OFF, "");

  const { leaves, boxes } = leavesOf(sec);
  const count = new Map<HTMLElement, number>();
  const set = (l: Leaf, on: boolean) => {
    l.forEach((x) => x.toggleAttribute(OFF, !on));
    for (const b of boxes.get(l) ?? []) { const c = (count.get(b) ?? 0) + (on ? 1 : -1); count.set(b, c); b.toggleAttribute(OFF, c <= 0); }
  };
  const allOff = () => { leaves.forEach((l) => l.forEach((x) => x.setAttribute(OFF, ""))); count.clear(); new Set([...boxes.values()].flat()).forEach((b) => b.setAttribute(OFF, "")); };
  // 쪽 만들기: 조각을 하나씩 보이며 넘치기 바로 앞까지.
  let from = -1;
  const fits = (i: number, j: number): boolean => {
    if (from !== i) { allOff(); set(leaves[i]!, true); from = i; }
    set(leaves[j]!, true);
    if (sec.scrollHeight <= sec.clientHeight + 1) return true;
    set(leaves[j]!, false);
    return false;
  };
  const starts = pageStarts(leaves.length, fits, (i) => KEEP_NEXT.test(leaves[i]![0]!.tagName));
  // 보던 조각이 든 쪽(접힌 칸을 열었으면 그 칸).
  if (curEl) { const k = leaves.findIndex((l) => l.some((x) => x === curEl || curEl.contains(x) || x.contains(curEl))); if (k >= 0) st.first = k; }
  sec.querySelectorAll("[data-pg-first]").forEach((x) => x.removeAttribute("data-pg-first"));
  const show = (p: number) => {
    const page = Math.max(0, Math.min(starts.length - 1, p));
    const a = starts[page]!, b = starts[page + 1] ?? leaves.length;
    allOff();
    for (let i = a; i < b; i++) set(leaves[i]!, true);
    sec.querySelectorAll("[data-pg-first]").forEach((x) => x.removeAttribute("data-pg-first"));
    leaves[a]![0]!.setAttribute("data-pg-first", "");
    st!.first = a; kept.set(key, a);
    nav.querySelector(".ft-pn")!.textContent = `${page + 1} / ${starts.length}쪽`;
    nav.querySelector<HTMLButtonElement>('[data-bp="-1"]')!.disabled = page === 0;
    nav.querySelector<HTMLButtonElement>('[data-bp="1"]')!.disabled = page === starts.length - 1;
    return page;
  };
  const pageOf = (k: number) => { let p = 0; starts.forEach((s, i) => { if (s <= k) p = i; }); return p; };
  let page = show(pageOf(Math.min(st.first, leaves.length - 1)));
  nav.addEventListener("click", (ev) => {
    const b = (ev.target as HTMLElement).closest<HTMLButtonElement>("[data-bp]");
    if (!b) return;
    page = show(page + Number(b.dataset.bp));
    sec.scrollTo?.(0, 0);
  });
}

/** 결산 화면에 붙인다: 보이는 묶음을 나누고, 크기가 바뀌거나 접힌 칸을 여닫으면 다시 나눈다. */
export function watchBlocks(root: HTMLElement): () => void {
  const keyOf = (sec: HTMLElement) => `${sec.closest<HTMLElement>(".cpart")?.dataset.part ?? ""}/${sec.dataset.secBody ?? ""}`;
  const run = (force = false) => root.querySelectorAll<HTMLElement>(".cpart:not([hidden]) > .csec:not([hidden])").forEach((s) => pageBlocks(s, keyOf(s), force));
  let t = 0;
  const later = (force = false) => { if (typeof requestAnimationFrame !== "function") return; cancelAnimationFrame(t); t = requestAnimationFrame(() => run(force)); };
  root.addEventListener("toggle", (ev) => { if ((ev.target as HTMLElement).closest?.(".csec")) later(true); }, true);
  if (typeof ResizeObserver === "function") {
    const ro = new ResizeObserver(() => later());
    const seen = new WeakSet<Element>();
    const observe = () => root.querySelectorAll(".csec").forEach((s) => { if (!seen.has(s)) { seen.add(s); ro.observe(s); } });
    observe();
    return () => { observe(); later(true); };
  }
  return () => later(true);
}

// 결산·세금 묶음(.csec) 안이 화면보다 길면 쪽으로 나눈다(사용자 2026-12-02 「결산 18칸도 고친 뒤 머지」).
// 나누는 단위는 「서류 한 덩어리」(사용자 2026-12-02 「스크롤이 길어지더라도 서류상 필수적으로 연관된 항목끼리는 한 페이지에서」):
//   제목 하나와 그 아래 딸린 설명·표·목록·입력 칸·저장 단추는 한 덩어리로 같은 쪽에 둔다. 표·목록·입력 칸은 중간에서 자르지 않는다.
//   덩어리가 화면보다 길면 그 쪽은 스크롤한다. 맨 끝에 이어진 참고용 접힌 칸(쉬운 뜻·세무사에게 확인할 것 등)만 칸마다 따로 넘길 수 있다.
// 숨기기는 쪽 표와 같은 pg-off(pager.ts PAGE_OFF, 화면에서만 숨김)로만 한다(화면이 쓰는 hidden 과 섞이지 않게). 휴대폰(860px 이하)과 인쇄는 나누지 않는다.
import { isNarrow, pageMarks } from "../pager";
import { pageToTop } from "../fit";
import { cnt } from "../calc/money";

type Leaf = HTMLElement[];   // 함께 보이고 함께 숨는 것(보통 하나, 칸을 합친 표 줄은 여럿)
interface State { first: number; sig: string; nav: HTMLElement | null; next: HTMLElement | null; marks: ReturnType<typeof pageMarks> }

const states = new WeakMap<HTMLElement, State>();
const kept = new Map<string, number>();   // 다시 그려도 보던 쪽(묶음 이름 → 첫 조각 번호)
const shown = (e: Element) => getComputedStyle(e).display !== "none";

export type Kind = "head" | "text" | "ref" | "body";   // 제목(제목으로 시작하는 입력 칸 포함) · 글(문단) · 접힌 칸 · 그 밖(표·목록·입력 칸)
/** 낱개(위에서 아래로)를 서류 덩어리로 묶는다: 제목에서 새 덩어리가 시작한다. 제목만 있는 덩어리는 다음 덩어리에 붙인다.
 *  묶음 맨 끝에 둘 넘게 이어진 접힌 칸은 칸마다 따로 덩어리가 된다(가운데 접힌 칸·하나뿐인 접힌 칸은 제 덩어리에 남는다). 돌려주는 값 = 덩어리마다 낱개 번호들. */
export function groupUnits(kinds: Kind[]): number[][] {
  const runs: number[][] = [];
  kinds.forEach((k, i) => { if (k === "head" || !runs.length) runs.push([i]); else runs[runs.length - 1]!.push(i); });
  // 제목·글만 있는 덩어리(큰 제목 바로 아래 작은 제목, 표 앞의 판단·설명 글)는 다음 덩어리 앞에 붙인다: 설명과 그 표가 다른 쪽으로 갈리지 않게.
  for (let r = 0; r < runs.length - 1;) { if (runs[r]!.every((i) => kinds[i] === "head" || kinds[i] === "text")) { runs[r + 1] = [...runs[r]!, ...runs[r + 1]!]; runs.splice(r, 1); } else r++; }
  const out: number[][] = [];
  runs.forEach((run, r) => {
    let end = run.length;
    if (r === runs.length - 1) { while (end > 0 && kinds[run[end - 1]!] === "ref") end--; if (run.length - end === 1 && end > 0) end = run.length; }   // 하나뿐이면 앞 내용에 딸린 것(「그 뒤 N건 보기」)   // 묶음 맨 끝의 참고용 접힌 칸만 뗀다(가운데 것은 제 표·글에 딸린 것)
    if (end === 0) { run.forEach((i) => out.push([i])); return; }   // 접힌 칸뿐
    // 제목만 남으면(제목 + 접힌 칸들) 첫 접힌 칸까지는 제목과 함께 둔다.
    if (run.slice(0, end).every((i) => kinds[i] === "head" || kinds[i] === "text") && end < run.length) end++;
    out.push(run.slice(0, end));
    run.slice(end).forEach((i) => out.push([i]));
  });
  return out;
}

/** 묶음 안을 서류 덩어리(leaf)로 나눈다. boxes = 덩어리의 낱개를 담은 상자(낱개가 모두 숨으면 함께 숨김). */
export function leavesOf(root: HTMLElement): { leaves: Leaf[]; boxes: Map<Leaf, HTMLElement[]> } {
  const atoms: { el: HTMLElement; path: HTMLElement[]; kind: Kind }[] = [];
  const HEAD = /^(H[1-6]|LEGEND)$/;
  const walk = (e: HTMLElement, path: HTMLElement[]) => {
    for (const c of Array.from(e.children) as HTMLElement[]) {
      if (c.hidden || c.classList.contains("csec-pager") || c.classList.contains("sec-next") || c.tagName === "TEMPLATE" || !shown(c)) continue;
      const tag = c.tagName, kids = Array.from(c.children) as HTMLElement[];
      // 감싸기만 하는 상자(안에 제목·접힌 칸이 바로 든 div·section)는 안으로 들어간다. 입력 칸(form)·표·목록·열린 접힌 칸은 통째로 한 낱개.
      if ((tag === "DIV" || tag === "SECTION") && kids.some((k) => HEAD.test(k.tagName) || k.tagName === "DETAILS") && !/flex|grid|inline/.test(getComputedStyle(c).display)) { walk(c, [...path, c]); continue; }
      const first = kids.find((k) => shown(k));
      // 「까닭」·「함께 본 것」처럼 위 판단에 딸린 제목(data-pg-with)은 새 덩어리를 시작하지 않는다: 판단과 그 근거를 한 쪽에.
      const kind: Kind = c.hasAttribute("data-pg-with") ? "text" : HEAD.test(tag) || ((tag === "FORM" || tag === "FIELDSET" || tag === "DIV" || tag === "SECTION") && !!first && HEAD.test(first.tagName)) ? "head" : tag === "DETAILS" ? "ref" : tag === "P" ? "text" : "body";
      atoms.push({ el: c, path, kind });
    }
  };
  walk(root, []);
  const leaves: Leaf[] = [], boxes = new Map<Leaf, HTMLElement[]>();
  for (const g of groupUnits(atoms.map((a) => a.kind))) {
    const l: Leaf = g.map((i) => atoms[i]!.el);
    leaves.push(l); boxes.set(l, [...new Set(g.flatMap((i) => atoms[i]!.path))]);
  }
  return { leaves, boxes };
}

/** 쪽 시작 번호들. fits(i, j) = i번째부터 j번째 조각까지 한 쪽에 들어가는가. */
export function pageStarts(n: number, fits: (i: number, j: number) => boolean, keepNext: (i: number) => boolean = () => false): number[] {
  const starts: number[] = [];
  for (let i = 0; i < n;) {
    starts.push(i);
    let j = i + 1;
    while (j < n && fits(i, j)) j++;
    while (j < n && j - 1 > i && keepNext(j - 1)) j--;   // 쪽 끝에 홀로 남으면 안 되는 것은 다음 쪽으로
    i = j;
  }
  return starts;
}

function clear(sec: HTMLElement): void {
  const st = states.get(sec);
  st?.marks.clear();   // 이 묶음 쪽 나누기가 단 표시만(안쪽 목록 쪽 나누기 표시는 둠, Codex PR 345)
  if (st?.nav) { if (st.next) sec.querySelector(".sec-next")?.append(st.next); st.nav.remove(); st.nav = null; st.next = null; }
}

/** 보이는 묶음 하나를 쪽으로 나눈다. force = 크기가 같아도 다시(접힌 칸을 여닫았을 때). */
export function pageBlocks(sec: HTMLElement, key: string, force = false): void {
  if (!sec.isConnected || sec.hidden || !sec.clientHeight) return;
  let st = states.get(sec);
  if (!st) { st = { first: kept.get(key) ?? 0, sig: "", nav: null, next: null, marks: pageMarks() }; states.set(sec, st); }
  if (isNarrow()) { clear(sec); st.sig = ""; return; }
  const sig = `${sec.clientHeight + (st.nav?.offsetHeight ?? 0)}x${sec.clientWidth}`;
  if (!force && sig === st.sig) return;
  // 처음 상태로 돌린 뒤 다 들어가면 나누지 않는다.
  const curEl = sec.querySelector<HTMLElement>(`[data-pg-first]`);
  clear(sec);
  st.sig = sig;
  if (sec.scrollHeight <= sec.clientHeight + 1) { st.first = 0; return; }
  // 쪽 넘기기 줄(묶음 아래 고정). 「다음: …」 단추는 이 줄 오른쪽으로 옮긴다.
  const nav = document.createElement("nav");
  nav.className = "ft-pager csec-pager no-print"; nav.setAttribute("aria-label", "페이지");
  nav.innerHTML = `<button type="button" class="tool-btn" data-bp="-1">‹ 이전</button><span class="ft-pn"></span><button type="button" class="tool-btn" data-bp="1">다음 ›</button><span class="csec-pager-gap"></span>`;
  const nextBtn = sec.querySelector<HTMLElement>(":scope > .sec-next > button");
  if (nextBtn) nav.append(nextBtn);
  sec.after(nav);
  st.nav = nav; st.next = nextBtn;
  { const sn = sec.querySelector<HTMLElement>(":scope > .sec-next"); if (sn) st.marks.set(sn, true); }

  const { leaves, boxes } = leavesOf(sec);
  const marks = st.marks;
  const count = new Map<HTMLElement, number>();
  const set = (l: Leaf, on: boolean) => {
    l.forEach((x) => marks.set(x, !on));
    for (const b of boxes.get(l) ?? []) { const c = (count.get(b) ?? 0) + (on ? 1 : -1); count.set(b, c); marks.set(b, c <= 0); }
  };
  const allOff = () => { leaves.forEach((l) => l.forEach((x) => marks.set(x, true))); count.clear(); new Set([...boxes.values()].flat()).forEach((b) => marks.set(b, true)); };
  // 쪽 만들기: 조각을 하나씩 보이며 넘치기 바로 앞까지.
  let from = -1;
  const fits = (i: number, j: number): boolean => {
    if (from !== i) { allOff(); set(leaves[i]!, true); from = i; }
    set(leaves[j]!, true);
    if (sec.scrollHeight <= sec.clientHeight + 1) return true;
    set(leaves[j]!, false);
    return false;
  };
  const starts = pageStarts(leaves.length, fits);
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
    nav.querySelector(".ft-pn")!.textContent = `${cnt(page + 1)} / ${cnt(starts.length)}쪽`;   // 서류 덩어리라 건수 없이(「쪽」은 pager.ts 와 같은 말)
    nav.querySelector<HTMLButtonElement>('[data-bp="-1"]')!.disabled = page === 0;
    nav.querySelector<HTMLButtonElement>('[data-bp="1"]')!.disabled = page === starts.length - 1;
    nav.querySelectorAll<HTMLElement>("[data-bp], .ft-pn").forEach((x) => { x.hidden = starts.length < 2; });   // 한 쪽뿐이면(덩어리 하나가 길어 스크롤) 쪽 단추는 숨기고 「다음: …」만 둔다
    return page;
  };
  const pageOf = (k: number) => { let p = 0; starts.forEach((s, i) => { if (s <= k) p = i; }); return p; };
  let page = show(pageOf(Math.min(st.first, leaves.length - 1)));
  nav.addEventListener("click", (ev) => {
    const b = (ev.target as HTMLElement).closest<HTMLButtonElement>("[data-bp]");
    if (!b) return;
    page = show(page + Number(b.dataset.bp));
    sec.scrollTo?.(0, 0);
    pageToTop(sec);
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

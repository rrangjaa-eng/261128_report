// 본인 확인표의 긴 목록을 「찾기·거르기·정렬」되는 표로(2026-12-01 사용자 요청: "그냥 나열하지 말고 표로, 필터·검색").
// 다시 그리지 않고 줄에 class 만 붙였다 뗀다(ft-off). 근거 전표 줄(.ev-row)·펼친 내용 줄(.ft-sub)은 바로 앞 줄을 따라간다(CSS).
import { esc } from "./format";

export interface FtChip { k: string; label: string; n: number }
export interface FtOpt {
  /** 거르기 줄 오른쪽 짧은 안내(예: 줄을 누르면 근거가 옆에 열립니다). */
  hint?: string; ph?: string; sort?: [string, 1 | -1];
  /** 상태 버튼. k = "all" 이면 전체. 줄의 data-k(빈칸으로 여러 개)에 그 k 가 있으면 보인다. */
  chips?: FtChip[];
  /** 처음 고른 버튼. */
  def?: string;
  /** 고르는 칸(예: 팀). 줄의 data-g 와 같으면 보인다. */
  group?: { label: string; options: [string, string][] };
  /** 찾기 칸 안내(무엇으로 찾는지). */
  find: string;
  /** 처음에 보일 줄 수(나머지는 「더 보기」). */
  limit?: number;
  /** 휴대폰에서 줄을 칸 이름과 함께 세로로 쌓는다(가로 넘침 없이). */
  stack?: boolean;
}

/** 찾기·거르기 줄 + 표를 감싼다. table 은 docs.table 로 만든 HTML. */
export function ftWrap(id: string, o: FtOpt, tableHtml: string): string {
  const chips = o.chips?.length
    ? `<div class="ft-chips" role="group" aria-label="거르기">${o.chips.map((c) => `<button type="button" class="ft-chip" data-ftk="${esc(c.k)}" aria-pressed="${c.k === (o.def ?? "all")}">${esc(c.label)} <span class="ft-n">${c.n.toLocaleString("ko-KR")}</span></button>`).join("")}</div>`
    : "";
  const group = o.group
    ? `<label class="ft-group"><span class="vh">${esc(o.group.label)}</span><select class="ft-g"><option value="">${esc(o.group.label)} 전체</option>${o.group.options.map(([v, l]) => `<option value="${esc(v)}">${esc(l)}</option>`).join("")}</select></label>`
    : "";
  return `<div class="ft${o.stack ? " ft-stack" : ""}" data-ft="${esc(id)}" data-def="${esc(o.def ?? "all")}" data-limit="${o.limit ?? 50}"${o.sort ? ` data-sort="${esc(o.sort[0])}" data-dir="${o.sort[1]}"` : ""}>
<div class="ft-bar no-print">${chips}<div class="ft-tools">${o.hint ? `<span class="ft-hint meta">${esc(o.hint)}</span>` : ""}${group}<label class="ft-find"><span class="vh">찾기</span><input type="search" class="ft-q" autocomplete="off" placeholder="${esc(o.ph ?? `찾기: ${o.find}`)}"></label></div></div>
<p class="ft-count meta" aria-live="polite"></p>
<div class="ft-scroll">${tableHtml}</div>
<p class="ft-empty meta" hidden>조건에 맞는 것이 없습니다.</p>
<button type="button" class="ft-more tool-btn no-print" hidden></button>
</div>`;
}

/** 거를 줄의 속성. k = 상태 열쇠들, g = 고르는 칸 값, q = 찾을 글자, s = 정렬 값(열 이름 → 숫자/글자). */
export function ftAttrs(a: { k?: string[]; g?: string; q: string; s?: Record<string, number | string | null> }): string {
  const s = Object.entries(a.s ?? {}).map(([c, v]) => ` data-s-${c}="${esc(v == null ? "" : String(v))}"`).join("");
  return ` data-ft-row data-k="${esc((a.k ?? []).join(" "))}" data-g="${esc(a.g ?? "")}" data-q="${esc(a.q.toLowerCase())}"${s}`;
}

/** 정렬되는 머리칸: docs.table 의 칸 이름 대신 넣는다("…|n" 은 숫자 칸). */
export const ftSort = (label: string, col: string, first: 1 | -1 = -1) => `<button type="button" class="ft-sort" data-col="${esc(col)}" data-first="${first}">${esc(label)}<span class="ft-dir" aria-hidden="true"></span></button>`;

export interface FtState { k: string; q: string; g: string; sort: string; dir: 1 | -1; shown: number }

const rowsOf = (t: HTMLElement) => Array.from(t.querySelectorAll<HTMLTableRowElement>("tbody > tr[data-ft-row]"));

/** 한 표에 지금 상태를 입힌다. */
export function ftApply(box: HTMLElement, s: FtState) {
  const rows = rowsOf(box);
  const tbody = rows[0]?.parentElement;
  if (!tbody) return;
  // 처음 순서를 기억해 두었다가 정렬을 풀면 되돌린다.
  rows.forEach((r, i) => { if (!r.dataset.o) r.dataset.o = String(i); });
  const val = (r: HTMLElement) => r.dataset[`s${s.sort.charAt(0).toUpperCase()}${s.sort.slice(1)}`] ?? "";
  const ord = [...rows].sort((a, b) => {
    if (s.sort) {
      const x = val(a), y = val(b);
      // 빈 값(– 표시)은 늘 맨 아래.
      if (x === "" || y === "") return x === y ? +a.dataset.o! - +b.dataset.o! : x === "" ? 1 : -1;
      const nx = Number(x), ny = Number(y);
      const c = !Number.isNaN(nx) && !Number.isNaN(ny) ? nx - ny : x.localeCompare(y, "ko", { numeric: true });
      if (c) return c * s.dir;
    }
    return +a.dataset.o! - +b.dataset.o!;
  });
  // 줄과 그 줄을 따르는 줄(근거 전표·펼친 내용)을 함께 옮긴다.
  for (const r of ord) {
    const tail: Element[] = [];
    for (let n = r.nextElementSibling; n && !n.hasAttribute("data-ft-row"); n = n.nextElementSibling) tail.push(n);
    tbody.append(r, ...tail);
  }
  const q = s.q.trim().toLowerCase();
  const words = q.split(/\s+/).filter(Boolean);
  let hit = 0, shown = 0;
  for (const r of ord) {
    const ok = (s.k === "all" || (r.dataset.k ?? "").split(" ").includes(s.k)) && (!s.g || r.dataset.g === s.g) && words.every((w) => (r.dataset.q ?? "").includes(w));
    if (ok) hit++;
    const on = ok && shown < s.shown;
    if (on) shown++;
    r.classList.toggle("ft-off", !on);
  }
  const total = rows.length;
  const count = box.querySelector<HTMLElement>(".ft-count");
  if (count) count.textContent = hit === total ? `${total.toLocaleString("ko-KR")}건` : `${total.toLocaleString("ko-KR")}건 중 ${hit.toLocaleString("ko-KR")}건`;
  const empty = box.querySelector<HTMLElement>(".ft-empty");
  if (empty) empty.hidden = hit > 0;
  const table = box.querySelector<HTMLElement>("table");
  if (table) table.hidden = hit === 0;
  const more = box.querySelector<HTMLButtonElement>(".ft-more");
  if (more) { more.hidden = hit <= shown; more.textContent = `나머지 ${(hit - shown).toLocaleString("ko-KR")}건 더 보기`; }
  box.querySelectorAll<HTMLButtonElement>(".ft-chip").forEach((b) => b.setAttribute("aria-pressed", String(b.dataset.ftk === s.k)));
  box.querySelectorAll<HTMLButtonElement>(".ft-sort").forEach((b) => {
    const on = b.dataset.col === s.sort;
    b.closest("th")?.setAttribute("aria-sort", on ? (s.dir > 0 ? "ascending" : "descending") : "none");
    const d = b.querySelector(".ft-dir");
    if (d) d.textContent = on ? (s.dir > 0 ? " ▲" : " ▼") : "";
  });
  const qi = box.querySelector<HTMLInputElement>(".ft-q");
  if (qi && qi.value !== s.q) qi.value = s.q;
  const gi = box.querySelector<HTMLSelectElement>(".ft-g");
  if (gi && gi.value !== s.g) gi.value = s.g;
}

export const ftDefault = (box: HTMLElement): FtState => ({ k: box.dataset.def ?? "all", q: "", g: "", sort: box.dataset.sort ?? "", dir: box.dataset.dir === "-1" ? -1 : 1, shown: Number(box.dataset.limit ?? 50) });

/** 표 묶음을 움직인다. 상태는 states 에 남아 다시 그려도 그대로다. 표 안의 다른 버튼(전표·잇기)은 건드리지 않는다. */
export function ftMount(root: HTMLElement, states: Map<string, FtState>) {
  const stateOf = (box: HTMLElement) => {
    const id = box.dataset.ft!;
    let s = states.get(id);
    if (!s) { s = ftDefault(box); states.set(id, s); }
    return s;
  };
  root.addEventListener("click", (e) => {
    const t = e.target as HTMLElement;
    const box = t.closest<HTMLElement>(".ft");
    if (!box) return;
    const s = stateOf(box), lim = Number(box.dataset.limit ?? 50);
    const chip = t.closest<HTMLButtonElement>(".ft-chip");
    const sort = t.closest<HTMLButtonElement>(".ft-sort");
    const more = t.closest<HTMLButtonElement>(".ft-more");
    if (chip) { s.k = chip.dataset.ftk ?? "all"; s.shown = lim; }
    else if (sort) {
      const c = sort.dataset.col ?? "";
      // 누를 때마다: 처음 방향(금액은 큰 것부터, 글자·번호는 가나다·작은 번호부터) → 반대 → 처음 순서.
      const first = (Number(sort.dataset.first) || -1) as 1 | -1;
      if (s.sort !== c) { s.sort = c; s.dir = first; } else if (s.dir === first) s.dir = (-first) as 1 | -1; else s.sort = "";
    } else if (more) s.shown += 100;
    else return;
    ftApply(box, s);
  });
  root.addEventListener("input", (e) => {
    const t = e.target as HTMLElement;
    if (!t.classList.contains("ft-q") && !t.classList.contains("ft-g")) return;
    const box = t.closest<HTMLElement>(".ft");
    if (!box) return;
    const s = stateOf(box);
    if (t.classList.contains("ft-q")) s.q = (t as HTMLInputElement).value; else s.g = (t as HTMLSelectElement).value;
    s.shown = Number(box.dataset.limit ?? 50);
    ftApply(box, s);
  });
  return {
    /** 다시 그린 뒤 모든 표에 상태를 입힌다. */
    applyAll() { root.querySelectorAll<HTMLElement>(".ft").forEach((b) => ftApply(b, stateOf(b))); },
    /** #own/<항목>으로 온 줄이 걸러져 안 보이면, 그 표의 거르기를 풀어 보이게 한다. */
    reveal(el: HTMLElement) {
      const box = el.closest<HTMLElement>(".ft");
      if (!box) return;
      const tail = el.closest<HTMLElement>("tr.ev-row, tr.ft-sub");
      const own = (tail?.previousElementSibling as HTMLElement | null) ?? el.closest<HTMLElement>("tr[data-ft-row]");
      if (own && !own.classList.contains("ft-off")) return;
      const s = stateOf(box);
      Object.assign(s, { k: "all", q: "", g: "", shown: Number.MAX_SAFE_INTEGER });
      ftApply(box, s);
    },
  };
}

// 본인 확인표의 긴 목록을 「찾기·거르기·정렬」되는 표로(2026-12-01 사용자 요청: "그냥 나열하지 말고 표로, 필터·검색").
// 다시 그리지 않고 줄에 class 만 붙였다 뗀다(ft-off). 근거 전표 줄(.ev-row)·펼친 내용 줄(.ft-sub)은 바로 앞 줄을 따라간다(CSS).
import { esc } from "./format";
import { fitBox } from "../secTabs";
import { keepGet, keepSet } from "../keep";
import { cutPages, heightBelow, isNarrow, isRowOff, isSelectedRow, ownOverflow, PAGE_OFF, pageOf, pagerText } from "../pager";
import { amt, cnt, sumWithUnknown } from "../calc/money";

export interface FtChip { k: string; label: string; n: number }
export interface FtOpt {
  /** 거르기 줄 오른쪽 짧은 안내(예: 줄을 누르면 근거가 옆에 열립니다). */
  hint?: string; ph?: string; sort?: [string, 1 | -1];
  /** 상태 버튼. k = "all" 이면 전체. 줄의 data-k(빈칸으로 여러 개)에 그 k 가 있으면 보인다. */
  chips?: FtChip[];
  /** 단추로 보일 거르기 수(「전체」 포함). 넘는 것은 찾기 칸 옆 고르기 상자 하나로 묶는다(2026-12-04 제안서 3번: 단추가 3줄을 차지해 표를 밀어냄). */
  chipMax?: number;
  /** 그 고르기 상자 이름(예: 다른 까닭). */
  moreLabel?: string;
  /** 처음 고른 버튼. */
  def?: string;
  /** 고르는 칸(예: 팀). 줄의 data-g 와 같으면 보인다. */
  group?: { label: string; options: [string, string][] };
  /** 고르는 칸 대신 두 번째 버튼 묶음(예: 바뀐 때 이번 주·이번 달·전부). k = "" 이면 전부. 줄의 data-g(빈칸으로 여러 개)에 그 k 가 있으면 보인다. */
  chips2?: { label: string; chips: FtChip[] };
  /** 찾기 칸 안내(무엇으로 찾는지). */
  find: string;
  /** 한 쪽에 보일 줄 수의 상한. 실제 쪽 크기는 화면에 맞춘 줄 수(PC는 화면에 맞춘 값, 휴대폰 15)와 이 값 중 작은 것(사용자 2026-12-02 「스크롤 계속 내리게 하지 마」 → 「더 보기」 대신 쪽 나누기). */
  limit?: number;
  /** 휴대폰에서 줄을 칸 이름과 함께 세로로 쌓는다(가로 넘침 없이). */
  stack?: boolean;
}

/** 찾기·거르기 줄 + 표를 감싼다. table 은 docs.table 로 만든 HTML. */
export function ftWrap(id: string, o: FtOpt, tableHtml: string): string {
  const all = o.chips ?? [];
  const cut = o.chipMax && all.length > o.chipMax ? o.chipMax : all.length;
  const shown = all.slice(0, cut), rest = all.slice(cut);
  const more = rest.length
    ? `<label class="ft-group"><span class="vh">${esc(o.moreLabel ?? "다른 필터")}</span><select class="ft-more" aria-label="${esc(o.moreLabel ?? "다른 필터")}"><option value="">${esc(o.moreLabel ?? "다른 필터")} ${cnt(rest.length)}가지</option>${rest.map((c) => `<option value="${esc(c.k)}">${esc(c.label)} ${cnt(c.n)}건</option>`).join("")}</select></label>`
    : "";
  const chips = shown.length
    ? `<div class="ft-chips" role="group" aria-label="필터">${shown.map((c) => `<button type="button" class="ft-chip" data-ftk="${esc(c.k)}" aria-pressed="${c.k === (o.def ?? "all")}">${esc(c.label)} <span class="ft-n">${cnt(c.n)}</span></button>`).join("")}</div>`
    : "";
  const group = o.group
    ? `<label class="ft-group"><span class="vh">${esc(o.group.label)}</span><select class="ft-g"><option value="">${esc(o.group.label)} 전체</option>${o.group.options.map(([v, l]) => `<option value="${esc(v)}">${esc(l)}</option>`).join("")}</select></label>`
    : "";
  const chips2 = o.chips2
    ? `<div class="ft-chips ft-chips2" role="group" aria-label="${esc(o.chips2.label)}">${o.chips2.chips.map((c) => `<button type="button" class="ft-chip ft-chip2" data-ftg="${esc(c.k)}" aria-pressed="${c.k === ""}">${esc(c.label)} <span class="ft-n">${cnt(c.n)}</span></button>`).join("")}</div>`
    : "";
  // 휴대폰에서 쌓는 표: 머리줄 정렬 단추(여러 줄 띠)를 고르기 상자 하나로(2026-12-04 제안서 12번). 상자는 휴대폰에서만 보인다(CSS).
  const sorts = o.stack ? [...tableHtml.matchAll(/<button type="button" class="ft-sort" data-col="([^"]*)" data-first="(-?1)">([^<]*)/g)] : [];
  const sortSel = sorts.length
    ? `<label class="ft-group ft-sortsel-l"><span class="vh">정렬</span><select class="ft-sortsel" aria-label="정렬"><option value="">정렬: 처음 순서</option>${sorts.map(([, c, f, l]) => [f, String(-Number(f))].map((d) => `<option value="${c}|${d}">${l} ${d === "1" ? "▲" : "▼"}</option>`).join("")).join("")}</select></label>`
    : "";
  return `<div class="ft${o.stack ? " ft-stack" : ""}" data-ft="${esc(id)}" data-def="${esc(o.def ?? "all")}" data-limit="${o.limit ?? 50}"${o.sort ? ` data-sort="${esc(o.sort[0])}" data-dir="${o.sort[1]}"` : ""}>
<div class="ft-bar no-print">${chips}${chips2}<div class="ft-tools">${o.hint ? `<span class="ft-hint meta">${esc(o.hint)}</span>` : ""}${more}${group}${sortSel}<label class="ft-find"><span class="vh">검색</span><input type="search" class="ft-q" autocomplete="off" placeholder="${esc(o.ph ?? `검색: ${o.find}`)}"></label></div></div>
<p class="ft-count meta" aria-live="polite"></p>
<div class="ft-scroll">${tableHtml}</div>
<p class="ft-empty meta" hidden>조건에 맞는 것이 없습니다.</p>
<nav class="ft-pager no-print" aria-label="페이지" hidden><button type="button" class="tool-btn" data-ftp="-1">‹ 이전</button><span class="ft-pn"></span><button type="button" class="tool-btn" data-ftp="1">다음 ›</button></nav>
</div>`;
}

/** 거를 줄의 속성. k = 상태 열쇠들, g = 고르는 칸 값, q = 찾을 글자, s = 정렬 값(열 이름 → 숫자/글자). */
export function ftAttrs(a: { k?: string[]; g?: string; q: string; s?: Record<string, number | string | null> }): string {
  const s = Object.entries(a.s ?? {}).map(([c, v]) => ` data-s-${c}="${esc(v == null ? "" : String(v))}"`).join("");
  return ` data-ft-row data-k="${esc((a.k ?? []).join(" "))}" data-g="${esc(a.g ?? "")}" data-q="${esc(a.q.toLowerCase())}"${s}`;
}

/** 합계 줄 글자: 읽은 값만 더하고, 빈 값(모름)은 「모름 N건」으로 붙인다(0으로 세지 않음, 사용자 카드 Q3 2026-12-23). */
export const ftSumText = (vals: readonly (string | undefined)[]): string =>
  sumWithUnknown(vals.map((v) => (v === undefined || v === "" || !Number.isFinite(Number(v)) ? null : Number(v))));

/** 정렬되는 머리칸: docs.table 의 칸 이름 대신 넣는다("…|n" 은 숫자 칸). */
export const ftSort = (label: string, col: string, first: 1 | -1 = -1) => `<button type="button" class="ft-sort" data-col="${esc(col)}" data-first="${first}">${esc(label)}<span class="ft-dir" aria-hidden="true"></span></button>`;

export interface FtState { k: string; q: string; g: string; sort: string; dir: 1 | -1; /** 쪽(0부터). */ page: number }

/** 휴대폰 한 쪽 줄 수(사용자 2026-12-04 「한 쪽 15줄」). 휴대폰은 위아래 스크롤을 허용하므로 화면 높이에 맞춰 줄이지 않는다. */
export const PHONE_ROWS = 15;
/** 화면에 맞추기 전 한 쪽 줄 수: 휴대폰 15줄, PC 12줄, 표가 정한 상한을 넘지 않게. */
export const rowsPerPage = (narrow: boolean, lim: number) => Math.max(1, Math.min(lim, narrow ? PHONE_ROWS : 12));

const gOk = (r: HTMLElement, g: string) => !g || (r.dataset.g ?? "").split(" ").includes(g);
const okOfState = (r: HTMLElement, s: FtState) => { const w = s.q.trim().toLowerCase().split(/\s+/).filter(Boolean); return (s.k === "all" || (r.dataset.k ?? "").split(" ").includes(s.k)) && gOk(r, s.g) && w.every((x) => (r.dataset.q ?? "").includes(x)); };
const rowsOf = (t: HTMLElement) => Array.from(t.querySelectorAll<HTMLTableRowElement>("tbody > tr[data-ft-row]"));

/** 찾은 글자 굵게(사용자 선택 2026-12-02): 보이는 줄의 글자 칸에서 찾는 말을 <mark class="ft-hl">로 감싼다. 단추·입력 칸 안은 건드리지 않는다. */
function markWords(box: HTMLElement, rows: HTMLElement[], words: string[]) {
  box.querySelectorAll("mark.ft-hl").forEach((m) => { const p = m.parentNode!; p.replaceChild(document.createTextNode(m.textContent ?? ""), m); p.normalize(); });
  if (!words.length || typeof document.createTreeWalker !== "function") return;
  for (const r of rows) {
    const w = document.createTreeWalker(r, NodeFilter.SHOW_TEXT, { acceptNode: (n) => (n.parentElement?.closest("button, input, select, textarea, mark") ? NodeFilter.FILTER_REJECT : NodeFilter.FILTER_ACCEPT) });
    const texts: Text[] = [];
    for (let n = w.nextNode(); n; n = w.nextNode()) texts.push(n as Text);
    for (const t of texts) {
      const low = t.data.toLowerCase();
      const hit = words.map((x) => [low.indexOf(x), x.length] as const).filter(([i]) => i >= 0).sort((a, b) => a[0] - b[0])[0];
      if (!hit) continue;
      const mid = t.splitText(hit[0]); mid.splitText(hit[1]);
      const m = document.createElement("mark"); m.className = "ft-hl"; m.textContent = mid.data;
      mid.replaceWith(m);
    }
  }
}


/** 쪽마다 첫 줄 번호. PC에서 표가 보이면 거른 줄을 모두 보인 채 줄마다(딸린 줄 포함) 높이를 재고, 감싼 칸에서 첫 줄 위·합계 줄·쪽 넘기기 줄·표 아래 짧은 것 몫을 뺀 높이만큼씩 싣는다(pager.ts cutPages).
 *  box.dataset.fitCut = 그래도 넘쳐 덜어 낸 높이(ftApply 가 한 번 더 맞출 때). 휴대폰·안 보이는 표는 per 줄씩. */
function cutsOf(box: HTMLElement, hits: HTMLElement[], per: number, lim: number): number[] {
  const even = (n: number) => Array.from({ length: Math.max(1, Math.ceil(hits.length / n)) }, (_, i) => i * n);
  const sc = box.offsetParent ? fitBox(box) : null;
  if (isNarrow() || !sc || sc.clientHeight <= 0 || !hits.length) { delete box.dataset.fitW; return even(per); }
  const on = new Set(hits);
  for (const r of rowsOf(box)) { r.classList.toggle("ft-off", !on.has(r)); r.classList.remove(PAGE_OFF); }
  const table = box.querySelector<HTMLElement>("table"), pager = box.querySelector<HTMLElement>(".ft-pager");
  if (table) table.hidden = false;
  if (pager) pager.hidden = false;
  const tailH = (r: Element) => { let h = 0; for (let n = r.nextElementSibling; n && !n.hasAttribute("data-ft-row"); n = n.nextElementSibling) h += n.getBoundingClientRect().height; return h; };
  const hs = hits.map((r) => ({ h: r.getBoundingClientRect().height + tailH(r) }));
  const sb = sc.getBoundingClientRect(), cs = getComputedStyle(sc);
  const top = hits[0]!.getBoundingClientRect().top - sb.top - (parseFloat(cs.borderTopWidth) || 0);   // 칸 보이는 위 끝에서 첫 줄까지(지금 구른 만큼 포함)
  // 줄 묶음(tbody) 아래 표 끝까지(합계 줄 tfoot·감싼 칸 여백·테두리)도 쪽마다 붙으므로 뺀다.
  const foot = Math.max(0, (box.querySelector<HTMLElement>(":scope > .ft-scroll")?.getBoundingClientRect().bottom ?? 0) - hits[0]!.parentElement!.getBoundingClientRect().bottom);
  const nav = pager ? pager.getBoundingClientRect().height + (parseFloat(getComputedStyle(pager).marginTop) || 0) : 0;
  const below = heightBelow(box, sc);
  const room = sc.clientHeight - (parseFloat(cs.paddingBottom) || 0) - (top + sc.scrollTop) - foot - nav - (below < sc.clientHeight * 0.4 ? below : 0) - Number(box.dataset.fitCut ?? 0) - 4;
  box.dataset.fitW = String(Math.round(box.getBoundingClientRect().width));
  return cutPages(hs, () => 0, room, lim);
}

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
      // 빈 값(— 표시)은 늘 맨 아래.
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
  const lim = Number(box.dataset.limit ?? 50);
  const okOf = (r: HTMLElement) => (s.k === "all" || (r.dataset.k ?? "").split(" ").includes(s.k)) && gOk(r, s.g) && words.every((w) => (r.dataset.q ?? "").includes(w));
  const hits = ord.filter(okOf), hit = hits.length;
  // 쪽 나누기(공용 pager.ts): PC는 줄마다 잰 높이로 칸을 꽉 채운다(딸린 줄·합계 줄·쪽 넘기기 줄 몫까지). 휴대폰과 아직 안 보이는 표는 정한 줄 수.
  if (!box.dataset.fitFix) delete box.dataset.fitCut;
  const cuts = cutsOf(box, hits, rowsPerPage(isNarrow(), lim), lim);
  const pages = cuts.length;
  // 고른 줄을 지킨다: #own/<항목>으로 온 줄(want), 없으면 지금 고른 줄(is-target·is-sel)이 든 쪽. 거르기·정렬·찾기를 바꿔도(page = -1) 그 줄이 보인다.
  const ask = s.page;   // 한 번 더 맞출 때도 같은 요청(-1 = 고른 줄이 든 쪽)으로 쪽을 다시 고른다
  if (s.page < 0) {
    const i = hits.findIndex((r) => r.dataset.want === "1"), j = i >= 0 ? i : hits.findIndex(isSelectedRow);
    s.page = j < 0 ? 0 : pageOf(cuts, j);
  }
  s.page = Math.min(Math.max(0, s.page), pages - 1);
  const from = cuts[s.page]!, to = cuts[s.page + 1] ?? hit;
  const on = new Set(hits.slice(from, to));
  // 거른 줄(ft-off)은 인쇄에도 빠지고, 다른 쪽 줄(pg-off)은 화면에서만 숨긴다(인쇄 = 거른 결과 모든 줄, 사용자 카드 Q9).
  const hitSet = new Set(hits);
  for (const r of ord) { r.classList.toggle("ft-off", !hitSet.has(r)); r.classList.toggle(PAGE_OFF, hitSet.has(r) && !on.has(r)); }
  const total = rows.length;
  const count = box.querySelector<HTMLElement>(".ft-count");
  if (count) count.textContent = hit === total ? `${cnt(total)}건` : `${cnt(total)}건 중 ${cnt(hit)}건`;
  const empty = box.querySelector<HTMLElement>(".ft-empty");
  if (empty) empty.hidden = hit > 0;
  const table = box.querySelector<HTMLElement>("table");
  if (table) table.hidden = hit === 0;
  // 합계 줄(tfoot 의 [data-ft-sum="칸"]·[data-ft-n]): 쪽이 아니라 거른 줄 전부의 합과 건수. 거르기·찾기를 따라 바뀐다.
  box.querySelectorAll<HTMLElement>(":scope > .ft-scroll > table > tfoot [data-ft-sum]").forEach((c) => {
    const col = c.dataset.ftSum!, key = `s${col.charAt(0).toUpperCase()}${col.slice(1)}`;
    c.textContent = ftSumText(hits.map((r) => r.dataset[key]));
  });
  box.querySelectorAll<HTMLElement>(":scope > .ft-scroll > table > tfoot [data-ft-n]").forEach((c) => { c.textContent = hit === total ? `${cnt(total)}` : `${cnt(hit)}`; });
  markWords(box, [...on], words);
  // 맞춘 뒤에도 칸이 넘치면(재는 사이 모양이 바뀜) 넘친 만큼 덜고 한 번 더 맞춘다.
  // 덜어 낼 높이는 맞출 때마다 새로 잰다(쌓지 않음). 이 표 몫(쪽 넘김 줄·바로 아래 짧은 것)이 넘친 만큼만.
  if (!isNarrow() && pages > 1 && box.dataset.fitW && !box.dataset.fitFix) {
    const sc = fitBox(box), pg = box.querySelector<HTMLElement>(".ft-pager");
    const over = sc ? ownOverflow(pg && !pg.hidden ? pg : box, sc, heightBelow(box, sc)) : 0;
    if (over > 2) { box.dataset.fitCut = String(Math.round(over)); box.dataset.fitFix = "1"; s.page = ask; ftApply(box, s); delete box.dataset.fitFix; return; }
  }
  for (const r of ord) delete r.dataset.want;   // 한 번 더 맞춘 뒤에 지운다(그 전에 지우면 #own 으로 온 줄을 다시 못 찾음)
  const pager = box.querySelector<HTMLElement>(".ft-pager");
  if (pager) {
    pager.hidden = pages <= 1;
    const pn = pager.querySelector(".ft-pn");
    if (pn) pn.textContent = pagerText(s.page, pages, from, to, hit);
    pager.querySelectorAll<HTMLButtonElement>("[data-ftp]").forEach((b) => { b.disabled = b.dataset.ftp === "-1" ? s.page === 0 : s.page >= pages - 1; });
  }
  box.querySelectorAll<HTMLButtonElement>(".ft-chip:not(.ft-chip2)").forEach((b) => b.setAttribute("aria-pressed", String(b.dataset.ftk === s.k)));
  box.querySelectorAll<HTMLButtonElement>(".ft-chip2").forEach((b) => b.setAttribute("aria-pressed", String((b.dataset.ftg ?? "") === s.g)));
  box.querySelectorAll<HTMLButtonElement>(".ft-sort").forEach((b) => {
    const on = b.dataset.col === s.sort;
    b.closest("th")?.setAttribute("aria-sort", on ? (s.dir > 0 ? "ascending" : "descending") : "none");
    const d = b.querySelector(".ft-dir");
    if (d) d.textContent = on ? (s.dir > 0 ? " ▲" : " ▼") : "";
  });
  const qi = box.querySelector<HTMLInputElement>(".ft-q");
  if (qi && qi.value !== s.q) qi.value = s.q;
  const mi = box.querySelector<HTMLSelectElement>(".ft-more");
  if (mi) { const v = Array.from(mi.options).some((o) => o.value === s.k) ? s.k : ""; if (mi.value !== v) mi.value = v; }
  const gi = box.querySelector<HTMLSelectElement>(".ft-g");
  if (gi && gi.value !== s.g) gi.value = s.g;
  const si = box.querySelector<HTMLSelectElement>(".ft-sortsel");
  if (si) { const v = s.sort ? `${s.sort}|${s.dir}` : ""; if (si.value !== v) si.value = v; }
}

export const ftDefault = (box: HTMLElement): FtState => ({ k: box.dataset.def ?? "all", q: "", g: "", sort: box.dataset.sort ?? "", dir: box.dataset.dir === "-1" ? -1 : 1, page: 0 });

/** 표 묶음을 움직인다. 상태는 states 에 남아 다시 그려도 그대로다. 표 안의 다른 버튼(전표·잇기)은 건드리지 않는다. */
export function ftMount(root: HTMLElement, states: Map<string, FtState>) {
  const stateOf = (box: HTMLElement) => {
    const id = box.dataset.ft!;
    let s = states.get(id);
    if (!s) {
      s = { ...ftDefault(box), ...(keepGet<Partial<FtState>>(`ft:${id}`) ?? {}) };
      // 남겨 둔 거르기가 이제 없는 것(자료가 바뀌어 그 까닭이 사라짐)이면 처음 고른 것으로(빈 표가 되지 않게).
      const ks = [...Array.from(box.querySelectorAll<HTMLElement>(".ft-chip:not(.ft-chip2)")).map((b) => b.dataset.ftk ?? ""), ...Array.from(box.querySelector<HTMLSelectElement>(".ft-more")?.options ?? []).map((o) => o.value)];
      if (ks.length && s.k !== "all" && !ks.includes(s.k)) s.k = ftDefault(box).k;
      states.set(id, s);
    }
    return s;
  };
  root.addEventListener("click", (e) => {
    const t = e.target as HTMLElement;
    const box = t.closest<HTMLElement>(".ft");
    if (!box) return;
    const s = stateOf(box);
    const chip = t.closest<HTMLButtonElement>(".ft-chip");
    const sort = t.closest<HTMLButtonElement>(".ft-sort");
    const pg = t.closest<HTMLButtonElement>("[data-ftp]");
    if (chip?.classList.contains("ft-chip2")) { s.g = chip.dataset.ftg ?? ""; s.page = -1; }
    else if (chip) { s.k = chip.dataset.ftk ?? "all"; s.page = -1; }
    else if (sort) {
      const c = sort.dataset.col ?? "";
      // 누를 때마다: 처음 방향(금액은 큰 것부터, 글자·번호는 가나다·작은 번호부터) → 반대 → 처음 순서.
      const first = (Number(sort.dataset.first) || -1) as 1 | -1;
      if (s.sort !== c) { s.sort = c; s.dir = first; } else if (s.dir === first) s.dir = (-first) as 1 | -1; else s.sort = "";
      s.page = -1;   // 고른 줄이 있으면 그 줄이 든 쪽, 없으면 첫 쪽
    } else if (pg) { s.page += Number(pg.dataset.ftp); ftApply(box, s); keepSet(`ft:${box.dataset.ft}`, s); box.scrollIntoView?.({ block: "nearest" }); return; }
    else return;
    ftApply(box, s);
    keepSet(`ft:${box.dataset.ft}`, s);
  });
  root.addEventListener("input", (e) => {
    const t = e.target as HTMLElement;
    if (!t.classList.contains("ft-q") && !t.classList.contains("ft-g") && !t.classList.contains("ft-more") && !t.classList.contains("ft-sortsel")) return;
    const box = t.closest<HTMLElement>(".ft");
    if (!box) return;
    const s = stateOf(box);
    if (t.classList.contains("ft-q")) s.q = (t as HTMLInputElement).value;
    else if (t.classList.contains("ft-more")) s.k = (t as HTMLSelectElement).value || "all";
    else if (t.classList.contains("ft-sortsel")) { const [c, d] = (t as HTMLSelectElement).value.split("|"); s.sort = c ?? ""; s.dir = d === "1" ? 1 : -1; }
    else s.g = (t as HTMLSelectElement).value;
    s.page = -1;
    ftApply(box, s);
    keepSet(`ft:${box.dataset.ft}`, s);
  });
  // 숨어 있던 표(다른 메뉴·작은 탭)가 처음 보이면 그때 쪽 크기를 잰다.
  // 너비가 바뀌면(창 크기·휴대폰↔PC) 덜어 낸 높이를 버리고 다시 잰다. 쪽을 넘겨 높이만 바뀐 것에는 반응하지 않는다.
  const ro = typeof ResizeObserver === "function" ? new ResizeObserver((es) => es.forEach((e) => { const b = e.target as HTMLElement; if (e.contentRect.height > 0 && b.isConnected && String(Math.round(b.getBoundingClientRect().width)) !== (b.dataset.fitW ?? "")) { delete b.dataset.fitCut; ftApply(b, stateOf(b)); } })) : null;
  root.addEventListener("stab-show", () => root.querySelectorAll<HTMLElement>(".ft").forEach((b) => { if (!b.dataset.fitW && b.offsetParent) ftApply(b, stateOf(b)); }));
  return {
    /** 다시 그린 뒤 모든 표에 상태를 입힌다. */
    applyAll() { root.querySelectorAll<HTMLElement>(".ft").forEach((b) => { ftApply(b, stateOf(b)); ro?.observe(b); }); },
    /** #own/<항목>으로 온 줄이 걸러져 안 보이면, 그 표의 거르기를 풀어 보이게 한다. */
    reveal(el: HTMLElement) {
      const box = el.closest<HTMLElement>(".ft");
      if (!box) return;
      const tail = el.closest<HTMLElement>("tr.ev-row, tr.ft-sub");
      const own = (tail?.previousElementSibling as HTMLElement | null) ?? el.closest<HTMLElement>("tr[data-ft-row]");
      if (!own || !isRowOff(own)) return;
      const s = stateOf(box);
      own.dataset.want = "1";
      if (!okOfState(own, s)) Object.assign(s, { k: "all", q: "", g: "" });
      s.page = -1;
      ftApply(box, s);
    },
  };
}

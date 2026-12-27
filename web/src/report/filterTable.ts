// 본인 확인표의 긴 목록을 「찾기·거르기·정렬」되는 표로(2026-12-01 사용자 요청: "그냥 나열하지 말고 표로, 필터·검색").
// 다시 그리지 않고 줄에 class 만 붙였다 뗀다(ft-off). 딸린 줄(근거 전표·펼친 내용)은 몇 개든 윗줄과 같은 표시를 받는다(pager.ts markRow).
import { findWords, hasWords } from "../find";
import { esc } from "./format";
import { fitBox } from "../secTabs";
import { keepGet, keepSet } from "../keep";
import { cutPages, heightBelow, isNarrow, isRowOff, isSelectedRow, markRow, ownOverflow, PAGE_OFF, pageOf, pagerText, perPage, headRow, pageText, tailRows, TAIL_ROW } from "../pager";
import { amt, cnt, pct, signedAmt, sumWithUnknown, unknownNote } from "../calc/money";
import { projectMargin } from "../calc/profit";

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
  group?: { label: string; options: [string, string][]; /** 처음 고른 값(예: 최근 90일). 있으면 「전체」는 options 에 직접 넣는다. */ def?: string };
  /** 고르는 칸 대신 두 번째 버튼 묶음(예: 바뀐 때 이번 주·이번 달·전부). k = "" 이면 전부. 줄의 data-g(빈칸으로 여러 개)에 그 k 가 있으면 보인다. */
  chips2?: { label: string; chips: FtChip[] };
  /** 찾기 칸 안내(무엇으로 찾는지). */
  find: string;
  /** 한 쪽에 보일 줄 수의 상한. 실제 쪽 크기는 화면에 맞춘 줄 수(PC는 화면에 맞춘 값, 휴대폰 15)와 이 값 중 작은 것(사용자 2026-12-02 「스크롤 계속 내리게 하지 마」 → 「더 보기」 대신 쪽 나누기). */
  limit?: number;
  /** 휴대폰에서 줄을 칸 이름과 함께 세로로 쌓는다(가로 넘침 없이). */
  stack?: boolean;
  /** 묶어 보기: 고를 기준들(첫 것이 처음 기준)과 묶음마다 들어갈 소계 줄 <tr class="ft-gh">의 틀. 줄의 data-by-<기준>("순서|이름")으로 묶는다.
   *  틀 안의 [data-ft-g] 에 묶음 이름, [data-ft-n] 에 건수, [data-ft-sum]·[data-ft-margin]·[data-ft-pct] 에 그 묶음의 합을 채운다. */
  by?: { options: { k: string; label: string }[]; head: string; /** 처음에 접어 둘 묶음("순서|이름"). 적으면 나머지는 모두 편다(안 적으면 첫 묶음만 편다). */ shut?: string[]; /** 줄이 없어도 소계 줄을 보일 묶음. 거르거나 찾는 동안에는 안 보인다. */ always?: string[];
    /** 묶음("순서|이름")마다 소계 줄의 [data-ft-note] 칸에 적을 말(이미 만든 HTML). nd = 확인할 것이 있는 줄(노란 바탕). */ notes?: Record<string, { html: string; nd?: boolean }> };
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
    ? `<label class="ft-group"><span class="vh">${esc(o.group.label)}</span><select class="ft-g">${o.group.def === undefined ? `<option value="">${esc(o.group.label)} 전체</option>` : ""}${o.group.options.map(([v, l]) => `<option value="${esc(v)}"${o.group!.def === v ? " selected" : ""}>${esc(l)}</option>`).join("")}</select></label>`
    : "";
  const chips2 = o.chips2
    ? `<div class="ft-chips ft-chips2" role="group" aria-label="${esc(o.chips2.label)}">${o.chips2.chips.map((c) => `<button type="button" class="ft-chip ft-chip2" data-ftg="${esc(c.k)}" aria-pressed="${c.k === ""}">${esc(c.label)} <span class="ft-n">${cnt(c.n)}</span></button>`).join("")}</div>`
    : "";
  const by = o.by && o.by.options.length > 1
    ? `<div class="ft-chips ft-by" role="group" aria-label="묶어 보기"><span class="meta">묶어 보기</span>${o.by.options.map((b, i) => `<button type="button" class="ft-chip ft-chip2" data-ftby="${esc(b.k)}" aria-pressed="${!i}">${esc(b.label)}</button>`).join("")}</div>`
    : "";
  // 휴대폰에서 쌓는 표와 표 한 장(묶어 보기, 휴대폰에서는 머리줄을 숨김): 머리줄 정렬 단추(여러 줄 띠)를 고르기 상자 하나로(2026-12-04 제안서 12번). 상자는 휴대폰에서만 보인다(CSS).
  const sorts = o.stack || o.by ? [...tableHtml.matchAll(/<button type="button" class="ft-sort" data-col="([^"]*)" data-first="(-?1)">([^<]*)/g)] : [];
  const sortSel = sorts.length
    ? `<label class="ft-group ft-sortsel-l"><span class="vh">정렬</span><select class="ft-sortsel" aria-label="정렬"><option value="">정렬: 처음 순서</option>${sorts.map(([, c, f, l]) => [f, String(-Number(f))].map((d) => `<option value="${c}|${d}">${l} ${d === "1" ? "▲" : "▼"}</option>`).join("")).join("")}</select></label>`
    : "";
  return `<div class="ft${o.stack ? " ft-stack" : ""}" data-ft="${esc(id)}" data-def="${esc(o.def ?? "all")}" data-limit="${o.limit ?? 50}"${o.sort ? ` data-sort="${esc(o.sort[0])}" data-dir="${o.sort[1]}"` : ""}${o.group?.def ? ` data-gdef="${esc(o.group.def)}"` : ""}${o.by ? ` data-by="${esc(o.by.options[0]!.k)}"${o.by.shut ? ` data-shut="${esc(JSON.stringify(o.by.shut))}"` : ""}${o.by.always ? ` data-always="${esc(JSON.stringify(o.by.always))}"` : ""}${o.by.notes ? ` data-notes="${esc(JSON.stringify(o.by.notes))}"` : ""}` : ""}>
<div class="ft-bar no-print">${by}${chips}${chips2}<div class="ft-tools">${o.hint ? `<span class="ft-hint meta">${esc(o.hint)}</span>` : ""}${more}${group}${sortSel}<label class="ft-find"><span class="vh">검색</span><input type="search" class="ft-q" autocomplete="off" placeholder="${esc(o.ph ?? `검색: ${o.find}`)}"></label></div></div>
<p class="ft-count meta" aria-live="polite"></p>
<div class="ft-scroll">${tableHtml}</div>${o.by ? `<template class="ft-gh-t">${o.by.head}</template>` : ""}
<p class="ft-empty meta" hidden>조건에 맞는 것이 없습니다.</p>
<nav class="ft-pager no-print" aria-label="페이지" hidden><button type="button" class="tool-btn" data-ftp="-1">‹ 이전</button><span class="ft-pn"></span><button type="button" class="tool-btn" data-ftp="1">다음 ›</button></nav>
</div>`;
}

/** 거를 줄의 속성. k = 상태 열쇠들, g = 고르는 칸 값(여러 개면 배열), q = 찾을 글자, s = 정렬 값(열 이름 → 숫자/글자), by = 묶어 보기 기준마다 "순서|묶음 이름". */
export function ftAttrs(a: { k?: string[]; g?: string | string[]; q: string; s?: Record<string, number | string | null>; by?: Record<string, string> }): string {
  const s = Object.entries(a.s ?? {}).map(([c, v]) => ` data-s-${c}="${esc(v == null ? "" : String(v))}"`).join("");
  return ` data-ft-row data-k="${esc((a.k ?? []).join(" "))}" data-g="${esc([a.g ?? ""].flat().map(gToken).join(" "))}" data-q="${esc(a.q.toLowerCase())}"${s}${Object.entries(a.by ?? {}).map(([k, v]) => ` data-by-${k}="${esc(v)}"`).join("")}`;
}

/** 합계 줄 글자: 읽은 값만 더하고, 빈 값(모름)은 「모름 N건」으로 붙인다(0으로 세지 않음, 사용자 카드 Q3 2026-12-23). */
export const ftSumText = (vals: readonly (string | undefined)[], o: { sign?: boolean; known?: boolean } = {}): string => {
  const xs = vals.map((v) => (v === undefined || v === "" || !Number.isFinite(Number(v)) ? null : Number(v)));
  if (o.known && xs.length && xs.every((v) => v === null)) return "—";   // 비교한 것이 하나도 없음
  return sumWithUnknown(o.known ? xs.filter((v) => v !== null) : xs, o.sign ? (n) => signedAmt(n) : undefined);
};

/** 정렬되는 머리칸: docs.table 의 칸 이름 대신 넣는다("…|n" 은 숫자 칸). */
export const ftSort = (label: string, col: string, first: 1 | -1 = -1) => `<button type="button" class="ft-sort" data-col="${esc(col)}" data-first="${first}">${esc(label)}<span class="ft-dir" aria-hidden="true"></span></button>`;

export interface FtState { k: string; q: string; g: string; sort: string; dir: 1 | -1; /** 쪽(0부터). */ page: number;
  /** 묶어 보기 기준. */ by?: string; /** 펴 둔 묶음(없으면 첫 묶음만). */ open?: string[]; /** 거르거나 찾는 동안 접은 묶음(at = 그때의 거르기). */ shut?: { at: string; xs: string[] } }

const filterSig = (s: FtState) => `${s.k}\n${s.g}\n${s.q.trim()}`;
/** 표의 처음 모습: 고른 단추·고른 칸·처음 접어 둘 묶음. 이와 다르게 고르면 「거르는 중」이다. */
export interface FtDef { k: string; g?: string; shut?: readonly string[] }
const listOf = (v: string | undefined): string[] | undefined => (v === undefined ? undefined : JSON.parse(v) as string[]);
const defOf = (box: HTMLElement): FtDef => ({ k: box.dataset.def ?? "all", g: box.dataset.gdef, shut: listOf(box.dataset.shut) });
const filtering = (s: FtState, def: FtDef) => s.k !== def.k || s.g !== (def.g ?? "") || !!s.q.trim();
/** 보일 묶음 이름(순서대로): 줄이 있는 묶음 + 거르는 중이 아니면 늘 보일 묶음. */
export const groupNames = (having: readonly string[], always: readonly string[], filtered: boolean): string[] =>
  [...new Set([...having, ...(filtered ? [] : always)])].sort((a, b) => a.localeCompare(b, "ko", { numeric: true }));
/** 이 묶음을 펴서 보일지. 거르거나 찾는 동안에는 맞는 줄이 안 숨게 모두 편다. */
export function groupOpen(s: FtState, def: FtDef, names: readonly string[], name: string): boolean {
  if (filtering(s, def)) return !(s.shut?.at === filterSig(s) && s.shut.xs.includes(name));
  return s.open ? s.open.includes(name) : def.shut ? !def.shut.includes(name) : names[0] === name;
}
export function toggleGroup(s: FtState, def: FtDef, names: readonly string[], name: string): void {
  const next = names.filter((n) => (n === name) !== groupOpen(s, def, names, n));
  if (filtering(s, def)) s.shut = { at: filterSig(s), xs: names.filter((n) => !next.includes(n)) };
  else s.open = next;
}

/** 고르는 값 하나: 거래처·팀 이름처럼 빈칸이 든 값도 한 덩어리로(줄의 data-g 는 빈칸으로 여러 값을 나눈다). */
const gToken = (g: string) => g.replace(/\s+/g, "\u00a0");
export const gOk = (r: HTMLElement, g: string) => !g || (r.dataset.g ?? "").split(" ").includes(gToken(g));
const okOfState = (r: HTMLElement, s: FtState, words = findWords(s.q)) => (s.k === "all" || (r.dataset.k ?? "").split(" ").includes(s.k)) && gOk(r, s.g) && hasWords(r.dataset.q ?? "", words);
/** 이 칸의 표 줄만(펼친 줄 안에 든 표의 줄은 세지 않는다). */
const rowsOf = (box: HTMLElement) => Array.from(box.querySelectorAll<HTMLTableRowElement>(":scope > .ft-scroll > table > tbody > tr[data-ft-row]"));

/** 찾은 글자 굵게(사용자 선택 2026-12-02): 보이는 줄의 글자 칸에서 찾는 말을 <mark class="ft-hl">로 감싼다. 단추·입력 칸 안은 건드리지 않는다. */
function markWords(box: HTMLElement, rows: HTMLElement[], words: string[]) {
  box.querySelectorAll("mark.ft-hl").forEach((m) => { const p = m.parentNode!; p.replaceChild(document.createTextNode(m.textContent ?? ""), m); p.normalize(); });
  if (!words.length || typeof document.createTreeWalker !== "function") return;
  for (const r of rows) {
    const w = document.createTreeWalker(r, NodeFilter.SHOW_TEXT, { acceptNode: (n) => (n.parentElement?.closest("button, label, input, select, textarea, mark") ? NodeFilter.FILTER_REJECT : NodeFilter.FILTER_ACCEPT) });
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


/** 화면에 놓는 것 하나: 줄, 또는 접힌 묶음(el 없음, 소계 줄만). g = 묶음 이름. */
interface Unit { el: HTMLElement | null; g?: string }
/** 쪽마다 첫 것의 번호. PC에서 표가 보이면 거른 줄을 모두 보인 채 줄마다(딸린 줄 포함) 높이를 재고, 감싼 칸에서 첫 줄 위·합계 줄·쪽 넘기기 줄·표 아래 짧은 것 몫을 뺀 높이만큼씩 싣는다(pager.ts cutPages).
 *  묶어 보면 쪽마다 그 쪽에 든 묶음의 소계 줄 높이도 센다. box.dataset.fitCut = 그래도 넘쳐 덜어 낸 높이(ftApply 가 한 번 더 맞출 때). 휴대폰·안 보이는 표는 per 줄씩. */
function cutsOf(box: HTMLElement, units: Unit[], heads: Map<string, HTMLElement>, per: number, lim: number): number[] {
  const even = (n: number) => Array.from({ length: Math.max(1, Math.ceil(units.length / n)) }, (_, i) => i * n);
  const sc = box.offsetParent ? fitBox(box) : null;
  if (isNarrow() || !sc || sc.clientHeight <= 0 || !units.length) { delete box.dataset.fitW; return even(per); }
  const on = new Set(units.map((u) => u.el));
  for (const r of rowsOf(box)) { markRow(r, "ft-off", !on.has(r)); markRow(r, PAGE_OFF, false); }
  heads.forEach((h) => h.classList.remove(PAGE_OFF));
  const table = box.querySelector<HTMLElement>("table"), pager = box.querySelector<HTMLElement>(":scope > .ft-pager");
  if (table) table.hidden = false;
  if (pager) pager.hidden = false;
  const height = (e: Element) => e.getBoundingClientRect().height;
  const hs = units.map((u) => ({ g: u.g, h: u.el ? tailRows(u.el).reduce((h, n) => h + height(n), height(u.el)) : 0 }));
  const body = box.querySelector<HTMLTableElement>("table")!.tBodies[0]!.getBoundingClientRect();
  const sb = sc.getBoundingClientRect(), cs = getComputedStyle(sc);
  const top = body.top - sb.top - (parseFloat(cs.borderTopWidth) || 0);   // 칸 보이는 위 끝에서 첫 줄까지(지금 구른 만큼 포함)
  // 줄 묶음(tbody) 아래 표 끝까지(합계 줄 tfoot·감싼 칸 여백·테두리)도 쪽마다 붙으므로 뺀다.
  const foot = Math.max(0, (box.querySelector<HTMLElement>(":scope > .ft-scroll")?.getBoundingClientRect().bottom ?? 0) - body.bottom);
  const nav = pager ? pager.getBoundingClientRect().height + (parseFloat(getComputedStyle(pager).marginTop) || 0) : 0;
  const below = heightBelow(box, sc);
  const room = sc.clientHeight - (parseFloat(cs.paddingBottom) || 0) - (top + sc.scrollTop) - foot - nav - (below < sc.clientHeight * 0.4 ? below : 0) - Number(box.dataset.fitCut ?? 0) - 4;
  box.dataset.fitW = String(Math.round(box.getBoundingClientRect().width));
  return cutPages(hs, (g) => (heads.has(g) ? height(heads.get(g)!) : 0), room, lim);
}

const cap = (c: string) => `${c.charAt(0).toUpperCase()}${c.slice(1)}`;
/** 합계 칸을 채운다: [data-ft-sum="칸"] 합(data-ft-sign = 부호를 붙임, data-ft-known = 빈 값은 견줄 것이 없는 줄이라 세지 않음, data-ft-unk="칸" = 못 읽은 건수를 뒤에), [data-ft-less="앞칸,뒤칸"] 앞 합 − 뒤 합, [data-ft-margin="매출칸,원가칸"] 수익률(원가가 0원 이하면 —), [data-ft-pct="칸"] 그 합이 data-ft-of(전체)에서 차지하는 비율, [data-ft-n] 건수, [data-ft-miss="칸"] 그 칸이 빈 줄 수. 합계 줄과 묶음 소계 줄이 함께 쓴다. */
function fillSums(cells: (sel: string) => NodeListOf<HTMLElement>, rows: readonly HTMLElement[]) {
  const vals = (col: string) => rows.map((r) => r.dataset[`s${cap(col)}`]);
  const total = (col: string) => vals(col).reduce((a, v) => a + (Number(v) || 0), 0);
  cells("[data-ft-sum]").forEach((c) => { c.textContent = `${ftSumText(vals(c.dataset.ftSum!), { sign: "ftSign" in c.dataset, known: "ftKnown" in c.dataset })}${c.dataset.ftUnk ? unknownNote(total(c.dataset.ftUnk)) : ""}`; });
  cells("[data-ft-less]").forEach((c) => { const [a, b] = c.dataset.ftLess!.split(","); c.textContent = amt(total(a!) - total(b!)); });
  cells("[data-ft-margin]").forEach((c) => { const [rev, cost] = c.dataset.ftMargin!.split(","); c.textContent = pct(projectMargin(total(rev!), total(cost!))); });
  cells("[data-ft-pct]").forEach((c) => { const of = Number(c.dataset.ftOf); c.textContent = pct(of ? total(c.dataset.ftPct!) / of : null); });
  cells("[data-ft-n]").forEach((c) => { c.textContent = cnt(rows.length); });
  cells("[data-ft-miss]").forEach((c) => { const n = vals(c.dataset.ftMiss!).filter((v) => !v).length; c.textContent = n ? ` · ${c.dataset.ftLabel} ${cnt(n)}` : ""; });
}

/** 줄을 옮기면 브라우저가 그 안의 초점을 놓친다(쪽을 다시 재기만 해도). 옮기기 전에 부르고, 돌려받은 함수로 되살린다. */
export function holdFocus(box: HTMLElement): () => void {
  const act = document.activeElement;
  return () => { if (act instanceof HTMLElement && act !== document.activeElement && box.contains(act)) act.focus({ preventScroll: true }); };
}
/** 묶음마다 소계 줄 하나(이름 → 줄)를 그 묶음 첫 줄 앞(줄이 없는 묶음은 다음 묶음 앞이나 맨 끝)에 놓는다. rows 는 묶음 순서로 놓인, 거르고 남은 줄. 있던 소계 줄은 다시 쓴다(누른 단추의 초점 유지). */
function drawHeads(box: HTMLElement, body: HTMLElement, names: readonly string[], rows: HTMLElement[], grp: (r: HTMLElement) => string): Map<string, HTMLElement> {
  const old = new Map(Array.from(box.querySelectorAll<HTMLElement>(":scope > .ft-scroll > table > tbody > tr.ft-gh")).map((h) => [h.dataset.gh!, h]));
  const back = holdFocus(box), tpl = box.querySelector<HTMLTemplateElement>(".ft-gh-t"), notes = JSON.parse(box.dataset.notes ?? "{}") as Record<string, { html: string; nd?: boolean }>, out = new Map<string, HTMLElement>();
  let next: HTMLElement | null = null;
  for (const g of [...names].reverse()) {
    const h = old.get(g) ?? (tpl!.content.firstElementChild!.cloneNode(true) as HTMLElement), xs = rows.filter((r) => grp(r) === g);
    old.delete(g);
    h.dataset.gh = g;
    h.querySelectorAll("[data-ft-g]").forEach((c) => { c.textContent = g.slice(g.indexOf("|") + 1); });
    h.querySelectorAll("[data-ft-note]").forEach((c) => { c.innerHTML = notes[g]?.html ?? ""; });
    h.classList.toggle("nd", !!notes[g]?.nd);
    fillSums((sel) => h.querySelectorAll<HTMLElement>(sel), xs);
    if (xs[0]) xs[0].before(h); else if (next) next.before(h); else body.append(h);
    next = h;
    out.set(g, h);
  }
  old.forEach((h) => h.remove());
  back();
  return out;
}

/** 지금 화면에 보인 줄(줄 이름). 표를 다시 그리면 줄이 새것이라, 보던 줄인지는 이것으로 안다. */
const shown = new WeakMap<FtState, ReadonlySet<string>>();
const rowName = (r: HTMLElement) => r.dataset.x ?? r.id;
/** 쪽을 다시 나누기 전에(너비가 바뀜·표를 다시 그림): 보던 줄이 든 쪽을 다시 연다(펴 둔 줄 → 고른 줄 → 지금 쪽 첫 줄). 쪽 번호만 지키면 보던 줄이 다른 쪽으로 숨는다.
 *  새로 그린 표는 앞서 보이던 줄 가운데서 고른다: 줄을 펴 두고 다른 쪽을 보고 있었으면 그 쪽 그대로. */
function keepPlace(box: HTMLElement, s: FtState): void {
  if (s.page < 0) return;
  const was = shown.get(s), on = rowsOf(box).filter((r) => (box.dataset.fitW ? !isRowOff(r) : was?.has(rowName(r))));
  const row = on.find((r) => tailRows(r).some((t) => t.matches("tr.xr") && !t.hidden)) ?? on.find(isSelectedRow) ?? (box.dataset.fitW ? on[0] : undefined);
  if (row) { row.dataset.want = "1"; s.page = -1; }
}

/** 한 표에 지금 상태를 입힌다. */
export function ftApply(box: HTMLElement, s: FtState) {
  const rows = rowsOf(box);
  const tbody = rows[0]?.parentElement;
  if (!tbody) return;
  // 처음 순서를 기억해 두었다가 정렬을 풀면 되돌린다.
  rows.forEach((r, i) => { if (!r.dataset.o) r.dataset.o = String(i); });
  const val = (r: HTMLElement) => r.dataset[`s${cap(s.sort)}`] ?? "";
  const by = s.by ?? box.dataset.by, grp = (r: HTMLElement) => (by ? r.dataset[`by${cap(by)}`] ?? "" : "");
  const ord = [...rows].sort((a, b) => {
    const gc = by ? grp(a).localeCompare(grp(b), "ko", { numeric: true }) : 0;
    if (gc) return gc;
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
  const back = holdFocus(box);
  for (const r of ord) tbody.append(r, ...tailRows(r));
  back();
  const q = s.q.trim().toLowerCase();
  const words = findWords(q);
  const lim = Number(box.dataset.limit ?? 50);
  const hits = ord.filter((r) => okOfState(r, s, words)), hit = hits.length;
  const def = defOf(box), names = by ? groupNames(hits.map(grp), listOf(box.dataset.always) ?? [], filtering(s, def)) : [];
  const heads = drawHeads(box, tbody, names, hits, grp), shutG = new Set(names.filter((n) => !groupOpen(s, def, names, n)));
  heads.forEach((h, n) => { const b = h.querySelector("button"); b?.setAttribute("aria-expanded", String(!shutG.has(n))); });
  const units: Unit[] = by ? names.flatMap<Unit>((n) => (shutG.has(n) || !hits.some((r) => grp(r) === n) ? [{ el: null, g: n }] : hits.filter((r) => grp(r) === n).map((el) => ({ el, g: n })))) : hits.map((el) => ({ el }));
  // 쪽 나누기(공용 pager.ts): PC는 줄마다 잰 높이로 칸을 꽉 채운다(딸린 줄·합계 줄·쪽 넘기기 줄 몫까지). 휴대폰과 아직 안 보이는 표는 정한 줄 수.
  if (!box.dataset.fitFix) delete box.dataset.fitCut;
  const cuts = cutsOf(box, units, heads, perPage(isNarrow(), lim, 12), lim);
  const pages = cuts.length;
  // 고른 줄을 지킨다: #own/<항목>으로 온 줄(want), 없으면 지금 고른 줄(is-target·is-sel)이 든 쪽. 거르기·정렬·찾기를 바꿔도(page = -1) 그 줄이 보인다.
  const ask = s.page;   // 한 번 더 맞출 때도 같은 요청(-1 = 고른 줄이 든 쪽)으로 쪽을 다시 고른다
  if (s.page < 0) {
    const i = units.findIndex((u) => u.el?.dataset.want === "1"), j = i >= 0 ? i : units.findIndex((u) => !!u.el && isSelectedRow(u.el));
    s.page = j < 0 ? 0 : pageOf(cuts, j);
  }
  s.page = Math.min(Math.max(0, s.page), pages - 1);
  const from = cuts[s.page]!, to = cuts[s.page + 1] ?? units.length, page = units.slice(from, to);
  const on = new Set(page.flatMap((u) => (u.el ? [u.el] : []))), onG = new Set(page.map((u) => u.g));
  heads.forEach((h, n) => h.classList.toggle(PAGE_OFF, !onG.has(n)));
  // 거른 줄(ft-off)은 인쇄에도 빠지고, 다른 쪽 줄과 접힌 묶음의 줄(pg-off)은 화면에서만 숨긴다(인쇄 = 거른 결과 모든 줄, 사용자 카드 Q9).
  const hitSet = new Set(hits);
  for (const r of ord) { markRow(r, "ft-off", !hitSet.has(r)); markRow(r, PAGE_OFF, hitSet.has(r) && !on.has(r)); }
  shown.set(s, new Set([...on].map(rowName).filter(Boolean)));
  const total = rows.length;
  const count = box.querySelector<HTMLElement>(":scope > .ft-count");
  if (count) count.textContent = hit === total ? `${cnt(total)}건` : `${cnt(total)}건 중 ${cnt(hit)}건`;
  const empty = box.querySelector<HTMLElement>(":scope > .ft-empty");
  if (empty) empty.hidden = hit > 0;
  const table = box.querySelector<HTMLElement>("table");
  if (table) table.hidden = hit === 0;
  // 합계 줄(tfoot 의 [data-ft-sum="칸"]·[data-ft-n]): 쪽이 아니라 거른 줄 전부의 합과 건수. 거르기·찾기를 따라 바뀐다.
  fillSums((sel) => box.querySelectorAll<HTMLElement>(`:scope > .ft-scroll > table > tfoot ${sel}`), hits);
  markWords(box, [...on], words);
  // 맞춘 뒤에도 칸이 넘치면(재는 사이 모양이 바뀜) 넘친 만큼 덜고 한 번 더 맞춘다.
  // 덜어 낼 높이는 맞출 때마다 새로 잰다(쌓지 않음). 이 표 몫(쪽 넘김 줄·바로 아래 짧은 것)이 넘친 만큼만.
  if (!isNarrow() && pages > 1 && box.dataset.fitW && !box.dataset.fitFix) {
    const sc = fitBox(box), pg = box.querySelector<HTMLElement>(":scope > .ft-pager");
    const over = sc ? ownOverflow(pg && !pg.hidden ? pg : box, sc, heightBelow(box, sc)) : 0;
    if (over > 2) { box.dataset.fitCut = String(Math.round(over)); box.dataset.fitFix = "1"; s.page = ask; ftApply(box, s); delete box.dataset.fitFix; return; }
  }
  for (const r of ord) delete r.dataset.want;   // 한 번 더 맞춘 뒤에 지운다(그 전에 지우면 #own 으로 온 줄을 다시 못 찾음)
  const pager = box.querySelector<HTMLElement>(":scope > .ft-pager");
  if (pager) {
    pager.hidden = pages <= 1;
    const pn = pager.querySelector(".ft-pn");
    if (pn) pn.textContent = by ? pageText(s.page, pages) : pagerText(s.page, pages, from, to, hit);
    pager.querySelectorAll<HTMLButtonElement>("[data-ftp]").forEach((b) => { b.disabled = b.dataset.ftp === "-1" ? s.page === 0 : s.page >= pages - 1; });
  }
  box.querySelectorAll<HTMLButtonElement>(".ft-chip:not(.ft-chip2)").forEach((b) => b.setAttribute("aria-pressed", String(b.dataset.ftk === s.k)));
  box.querySelectorAll<HTMLButtonElement>(".ft-chip2[data-ftg]").forEach((b) => b.setAttribute("aria-pressed", String((b.dataset.ftg ?? "") === s.g)));
  box.querySelectorAll<HTMLButtonElement>("[data-ftby]").forEach((b) => b.setAttribute("aria-pressed", String(b.dataset.ftby === by)));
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

export const ftDefault = (box: HTMLElement): FtState => ({ k: box.dataset.def ?? "all", q: "", g: box.dataset.gdef ?? "", sort: box.dataset.sort ?? "", dir: box.dataset.dir === "-1" ? -1 : 1, page: 0 });

/** 이 표에서 고를 수 있는 것(거르기 단추·고르는 칸 값·정렬 칸·묶어 보기 기준). */
export interface FtHas { k: string[]; g: string[]; sort: string[]; by: string[] }
/** 남겨 둔 거르기 중 이 표에 이제 없는 것은 처음 모습으로(안 보이는 거르기·정렬이 남아 빈 표가 되지 않게). 단추가 하나도 없는 표도 같다. */
export function keepUsable(s: FtState, d: FtState, has: FtHas): FtState {
  const n = { ...s };
  if (n.k !== "all" && !has.k.includes(n.k)) n.k = d.k;
  if (n.g !== "" && !has.g.includes(n.g)) n.g = d.g;
  if (n.sort && n.sort !== d.sort && !has.sort.includes(n.sort)) { n.sort = d.sort; n.dir = d.dir; }
  if (n.by && !has.by.includes(n.by)) { delete n.by; delete n.open; }
  return n;
}
const hasOf = (box: HTMLElement): FtHas => {
  const data = (sel: string, key: string) => Array.from(box.querySelectorAll<HTMLElement>(sel)).map((b) => b.dataset[key] ?? ""), opts = (sel: string) => Array.from(box.querySelector<HTMLSelectElement>(sel)?.options ?? []).map((o) => o.value);
  return { k: [...data(".ft-chip:not(.ft-chip2)", "ftk"), ...opts(".ft-more")], g: [...data(".ft-chip2[data-ftg]", "ftg"), ...opts(".ft-g")], sort: data(".ft-sort", "col"), by: data("[data-ftby]", "ftby") };
};

/** 표 묶음을 움직인다. 상태는 states 에 남아 다시 그려도 그대로다. 표 안의 다른 버튼(전표·잇기)은 건드리지 않는다. */
export function ftMount(root: HTMLElement, states: Map<string, FtState>) {
  const stateOf = (box: HTMLElement) => {
    const id = box.dataset.ft!;
    let s = states.get(id);
    if (!s) {
      const d = ftDefault(box);
      s = keepUsable({ ...d, ...(keepGet<Partial<FtState>>(`ft:${id}`) ?? {}) }, d, hasOf(box));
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
    const pg = t.closest<HTMLButtonElement>("[data-ftp]"), gh = t.closest<HTMLElement>("tr.ft-gh"), byB = t.closest<HTMLElement>("[data-ftby]");
    if (byB) { s.by = byB.dataset.ftby!; delete s.open; delete s.shut; s.page = -1; }
    else if (gh) { toggleGroup(s, defOf(box), Array.from(box.querySelectorAll<HTMLElement>("tr.ft-gh")).map((x) => x.dataset.gh!), gh.dataset.gh!); s.page = Math.max(0, s.page); }
    else if (chip?.classList.contains("ft-chip2")) { s.g = chip.dataset.ftg ?? ""; s.page = -1; }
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
  const refit = (b: HTMLElement) => { const s = stateOf(b); keepPlace(b, s); ftApply(b, s); };
  // 숨어 있던 표(다른 메뉴·작은 탭)가 처음 보이면 그때 쪽 크기를 잰다.
  // 너비가 바뀌면(창 크기·휴대폰↔PC) 덜어 낸 높이를 버리고 다시 잰다. 쪽을 넘겨 높이만 바뀐 것에는 반응하지 않는다.
  const ro = typeof ResizeObserver === "function" ? new ResizeObserver((es) => es.forEach((e) => { const b = e.target as HTMLElement; if (e.contentRect.height > 0 && b.isConnected && String(Math.round(b.getBoundingClientRect().width)) !== (b.dataset.fitW ?? "")) { delete b.dataset.fitCut; refit(b); } })) : null;
  root.addEventListener("stab-show", () => root.querySelectorAll<HTMLElement>(".ft").forEach((b) => { if (!b.dataset.fitW && b.offsetParent) ftApply(b, stateOf(b)); }));
  return {
    /** 다시 그린 뒤 모든 표에 상태를 입힌다. */
    applyAll() { root.querySelectorAll<HTMLElement>(".ft").forEach((b) => { refit(b); ro?.observe(b); }); },
    /** #own/<항목>으로 온 줄이 걸러져 안 보이면, 그 표의 거르기를 풀어 보이게 한다. */
    reveal(el: HTMLElement) {
      const box = el.closest<HTMLElement>(".ft");
      if (!box) return;
      const own = headRow(el.closest<HTMLElement>(TAIL_ROW)) ?? el.closest<HTMLElement>("tr[data-ft-row]");
      if (!own || (!isRowOff(own) && box.dataset.fitW)) return;   // 아직 쪽을 안 잰 표는 지금 보여도 재고 나면 다른 쪽일 수 있다
      const s = stateOf(box);
      // 거르기를 풀면 먼저 다시 그린다: 묶음 머리 줄은 거르고 남은 묶음만 있어, 그대로는 찾는 묶음을 펼 수 없다.
      if (!okOfState(own, s)) { Object.assign(s, { k: "all", q: "", g: "" }); ftApply(box, s); }
      own.dataset.want = "1";
      const by = s.by ?? box.dataset.by, names = Array.from(box.querySelectorAll<HTMLElement>("tr.ft-gh")).map((x) => x.dataset.gh!), g = by ? own.dataset[`by${cap(by)}`] : undefined;
      if (g !== undefined && !groupOpen(s, defOf(box), names, g)) toggleGroup(s, defOf(box), names, g);
      s.page = -1;
      ftApply(box, s);
    },
  };
}

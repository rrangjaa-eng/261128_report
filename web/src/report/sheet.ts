// 「메뉴마다 표 한 장」의 공용 부품(사용자 승인 2026-12-25): 줄을 누르면 바로 아래 펼침 · 기간 단추 · 표 아래 한 줄 목록.
// 자금(cashSheet.ts)·손익(plSheet.ts)·프로젝트(projSheet.ts)·자료(dataSheet.ts)가 함께 쓴다. 겉모양은 styles/20-layout.css 의 .sheet-box·.csh 한 곳.
import { say } from "../calc/how";
import { shortDate } from "../calc/util";
import { esc } from "./format";
import { keepGet, keepSet } from "../keep";
import { moreTable } from "../secTabs";
import { keepFit } from "../fit";

// ───────── 그리기 ─────────

export const caret = (label: string, x: string) => `<button type="button" class="cs-b" aria-expanded="false" aria-controls="x-${x}">${label}</button>`;
export const sub = (t?: string) => (t ? `<small>${esc(t)}</small>` : "");

// 칸 하나씩: 날짜 글자 · 숫자 칸 · 거른 줄의 합 칸 · 묶음 소계 줄의 이름 칸 · 머리 칸
/** 표 칸의 날짜: 자릿수를 맞춘 「12/05」, 보는 해(ref 의 해)가 아니면 「2027/01/11」. 문장 안의 날짜는 calc/util.ts 의 mdKo·mdSlash. */
export const day = (iso: string | null | undefined, ref: string) => (iso ? shortDate(iso, +ref.slice(0, 4)) : "—");
export const nTd = (label: string, html: string, cls = "") => `<td class="n${cls}" data-l="${label}">${html}</td>`;
export const sumTd = (label: string, col: string, cls = "", attrs = "") => `<td class="n${cls}" data-l="${label}" data-ft-sum="${col}"${attrs}></td>`;
/** 소계 줄의 이름 칸: 누르면 그 묶음을 펴고 접는다(filterTable.ts). */
export const ghName = (unit: string, miss = "") => `<td><button type="button" class="cs-b" aria-expanded="false"><span data-ft-g></span></button><small><span data-ft-n></span>${unit}${miss}</small></td>`;
/** 글자 칸: 한 줄로 두고 넘치면 말줄임표(전체 글자는 title). */
export const tTd = (label: string, text: string, html = esc(text)) => `<td class="t" data-l="${label}"${text ? ` title="${esc(text)}"` : ""}>${html}</td>`;
export const dTd = (label: string, text: string, cls = "") => `<td class="d${cls}" data-l="${label}">${text}</td>`;
/** 프로젝트 이름들(없으면 —). 누르면 프로젝트 화면의 그 줄로. */
export const projLinks = (xs: readonly { code: string; name: string }[], short = false) => xs.map((p) => `<a href="#own/proj-${encodeURIComponent(p.code)}">${esc(short ? p.name || p.code : `${p.code} ${p.name}`.trim())}</a>`).join(", ") || "—";
export const th = (label: string, cls = "") => `<th${cls ? ` class="${cls}"` : ""}>${label}</th>`;

/** 누르면 펼치는 줄과 그 아래 내역 줄. 늘 접힌 채 그리고, 펼치기·기간 고르기는 mountSheet 가 한다. 서랍을 여는 줄(tr.row-click, proof.ts)과는 다른 줄이다. */
export function pair(x: string, head: string, cols: number, body: string, attrs = "", cls = ""): string {
  return `<tr class="csh-x${cls ? ` ${cls}` : ""}" data-x="${x}"${attrs}>${head}</tr><tr class="xr" id="x-${x}" hidden><td colspan="${cols}">${body}</td></tr>`;
}

/** 표 아래 한 줄: 이름과 요약. body 가 있으면 눌러 펼치고, href 면 그 화면으로 간다. */
export type LowerRow = { label: string; text: string; /** 확인할 것이 있는 줄(노란 바탕) */ nd?: boolean } & ({ x: string; body: string } | { href: string });
export const lowerTable = (xs: LowerRow[]): string => `<table class="csh csh-l"><tbody>${xs.map((r) => ("href" in r
  ? `<tr class="csh-x"><td><a href="${esc(r.href)}">${esc(r.label)}</a></td><td class="wy">${say(r.text)}</td></tr>`
  : pair(r.x, `<td>${caret(esc(r.label), r.x)}</td><td class="wy">${say(r.text)}</td>`, 2, r.body, "", r.nd ? "nd" : ""))).join("")}</tbody></table>`;

/** 기간(또는 보는 틀) 하나: 단추 이름 · 제목과 한 줄 · 표. 첫 것이 처음 보이는 것. */
export interface Span { k: string; name: string; title: string; lead: string; html: string; /** 이 기간에서만 보이는 오른쪽 단추 */ go?: string }
/** 표 한 장: 위 단추와 제목, 기간마다 표, 그 아래(foot). go = 오른쪽 단추들. xlsx = 「엑셀로 받기」의 파일 이름(영문). 보이는 표를 읽어 만드는 일은 main.ts 한 곳. */
export function sheetBox(id: string, spans: Span[], go: string, foot: string, xlsx = ""): string {
  const pane = (s: Span, i: number, html: string) => `<div data-span-pane="${s.k}"${i ? " hidden" : ""}>${html}</div>`;
  return `<section class="doc-sec sheet-box" id="${id}" data-fit-root><header>${spans.length > 1 ? `<div class="seg cs-seg no-print" role="group" aria-label="보는 표">${spans.map((s, i) => `<button type="button" class="seg-btn" data-span="${s.k}" aria-pressed="${!i}">${esc(s.name)}</button>`).join("")}</div>` : ""}
<div class="cs-t">${spans.map((s, i) => pane(s, i, `<h2>${esc(s.title)}</h2><p>${say(s.lead)}</p>`)).join("")}</div>
<div class="cs-go no-print">${xlsx ? `<button type="button" class="btn" data-sheet-xlsx="${xlsx}">엑셀로 받기</button>` : ""}${go}${spans.map((s, i) => (s.go ? pane(s, i, s.go) : "")).join("")}</div></header>
${spans.map((s, i) => pane(s, i, s.html)).join("")}
${foot}</section>`;
}

// ───────── 움직임 ─────────

/** 줄 하나만 펼친다(null = 모두 접음). */
function openRow(box: ParentNode, x: string | null) {
  box.querySelectorAll<HTMLElement>("tr[data-x]").forEach((tr) => {
    const on = tr.dataset.x === x;
    (tr.nextElementSibling as HTMLElement).hidden = !on;
    tr.querySelector("button[aria-expanded]")?.setAttribute("aria-expanded", String(on));
  });
}
function showSpan(box: ParentNode, k: string) {
  box.querySelectorAll<HTMLElement>("[data-span-pane]").forEach((d) => { d.hidden = d.dataset.spanPane !== k; });
  box.querySelectorAll<HTMLElement>("button[data-span]").forEach((b) => b.setAttribute("aria-pressed", String(b.dataset.span === k)));
}
/** #own/<항목> 으로 찾아온 줄이 표 안에 있으면 그 줄이 든 펼침과 기간을 연다. */
export function revealInSheet(el: HTMLElement): void {
  const box = el.closest<HTMLElement>(".sheet-box"), xr = el.closest<HTMLElement>("tr.xr"), own = el.closest<HTMLElement>("tr[data-ft-row][data-x]"), pane = el.closest<HTMLElement>("[data-span-pane]");
  if (!box) return;
  if (xr || own) openRow(box, xr ? xr.id.slice(2) : own!.dataset.x!);   // 프로젝트처럼 줄 자체를 찾아오면 그 줄을 편다
  if (pane) showSpan(box, pane.dataset.spanPane!);
}

/** 그린 뒤 본인이 고친 칸인가(처음 그린 값과 다른가). */
export const isEdited = (e: HTMLInputElement | HTMLSelectElement | HTMLTextAreaElement): boolean =>
  e.value !== (e instanceof HTMLSelectElement ? (Array.from(e.options).find((o) => o.defaultSelected) ?? e.options[0])?.value ?? "" : e.defaultValue);

/** 지금 칸의 값을 「고치지 않은 값」으로 삼는다(그 값을 저장했거나, 저장된 값을 칸에 넣은 뒤). */
export function markSaved(e: HTMLInputElement | HTMLSelectElement | HTMLTextAreaElement): void {
  if (e instanceof HTMLSelectElement) Array.from(e.options).forEach((o) => { o.defaultSelected = o.selected; });
  else e.defaultValue = e.value;
}

type Field = HTMLInputElement | HTMLSelectElement | HTMLTextAreaElement;
/** 다시 그려도 같은 칸을 찾는 이름. */
const selOf = (e: HTMLElement): string | null => {
  const q = CSS.escape, d = e.dataset, form = e.closest("form")?.id, name = (e as Field).name;
  if (d.pay) return `[data-pay="${q(d.pay)}"]`;
  if (d.req) return `[data-req="${q(d.req)}"]`;
  if (d.pick) return `[data-pick="${q(d.pick)}"]`;
  if (d.use) return `[data-use="${q(d.use)}"]`;
  if (d.setValue) return `[data-set-value="${q(d.setValue)}"]`;
  if (d.q) return `[data-q="${q(d.q)}"]`;
  const law = e.getAttributeNames().find((n) => n.startsWith("data-law-"));
  if (law) return `[${law}]`;
  if (d.cell !== undefined) return `[data-cell="${q(d.cell)}"]`;
  if (d.point) return `[data-point="${q(d.point)}"]`;
  if (d.bk) return `[data-bk="${q(d.bk)}"]`;
  if (d.upDel) return `[data-up-del="${q(d.upDel)}"]${d.file === undefined ? ":not([data-file])" : `[data-file="${q(d.file)}"]`}`;
  if (d.upPick !== undefined) return `[data-up-pick="${q(d.upPick)}"]`;
  if (e.matches(".ft-q")) return ".ft-q";
  if (e.matches(".cs-b")) return `.cs-b[aria-controls="${q(e.getAttribute("aria-controls")!)}"]`;
  return form && name ? `#${q(form)} [name="${q(name)}"]` : e.id ? `#${q(e.id)}` : null;
};
/** 줄마다 같은 이름의 칸이 되풀이되는 표가 있어, 같은 칸 가운데 몇 번째인지. */
const nthOf = (root: ParentNode, sel: string, e: Element) => Array.from(root.querySelectorAll(sel)).indexOf(e);
const FIELDS = ":is(form, .vl) :is(input, select, textarea)";

/** 저장하러 보낸 값. 보낼 때 부르고, 저장이 된 뒤 돌려받은 함수를 부른다: 보낸 그대로인 칸만 「저장된 값」이 되어 다시 그릴 때 새 값으로 바뀌고,
 *  보낸 뒤에 적은 글은 적던 글로 남는다(저장하고 다시 계산하는 사이에도 적을 수 있다). 그사이 다시 그렸어도 같은 칸을 찾는다. within = 보낸 폼(파일로 전부 바꿨으면 root). */
export function sentFields(root: HTMLElement, within: HTMLElement): () => void {
  const inBox = <T extends Element>(q: string) => Array.from(root.querySelectorAll<T>(q)).filter((e) => within.contains(e));
  const textOf = (b: ParentNode) => JSON.stringify(Array.from(b.querySelectorAll<Field>("input, select, textarea")).map((e) => [e.value, e instanceof HTMLInputElement && e.checked]));
  const blocks = inBox<HTMLElement>("[data-hold][data-dirty]").map((b) => [b.dataset.hold!, textOf(b)] as const);
  const sent = inBox<Field>(FIELDS).filter((e) => !e.closest("[data-hold]")).flatMap((e) => { const sel = selOf(e); return sel ? [[e, sel, nthOf(root, sel, e), e.value] as const] : []; });
  return () => {
    for (const [name, was] of blocks) { const b = root.querySelector<HTMLElement>(`[data-hold="${CSS.escape(name)}"]`); if (b && textOf(b) === was) delete b.dataset.dirty; }
    for (const [e, sel, n, was] of sent) { const now = e.isConnected ? e : root.querySelectorAll<Field>(sel)[n]; if (now?.value === was) markSaved(now); }
  };
}

/** 다시 그려도 초점과 적던 값을 지킨다. done(저장을 끝낸 폼) 안의 값만 버린다. 그리기 전에 부르고, 돌려받은 함수를 새로 그린 칸에 부른다.
 *  해마다 따로 넣는 칸은 바깥에 data-year(그 칸의 해)를 둔다: 다시 그린 칸의 해가 다르면 적던 값을 넣지 않는다(앞 해의 글이 다른 해에 저장되지 않게).
 *  줄을 더하고 빼는 묶음([data-hold])은 고쳤으면(data-dirty) 칸마다 옮기지 않고 그 묶음을 통째로 옮긴다. */
function holdInputs(root: ParentNode | null, done?: Element): (fresh: ParentNode | null) => void {
  // 저장하는 사이 화면이 다시 그려졌으면 저장을 끝낸 폼은 화면에 없다: 같은 칸이 든 지금 폼을 찾는다.
  const saved = !root || !(done instanceof Element) || root.contains(done) ? done
    : Array.from(done.querySelectorAll<Field>("input, select, textarea")).map((e) => { const s = selOf(e); return s ? root.querySelector(s)?.closest("form") : null; }).find((f) => f) ?? undefined;
  const wants = (e: Element) => !saved?.contains(e);
  const yearOf = (e: Element | null | undefined) => e?.closest<HTMLElement>("[data-year]")?.dataset.year;
  const nth = (sel: string, e: Element) => nthOf(root!, sel, e);
  const blocks = root ? Array.from(root.querySelectorAll<HTMLElement>("[data-hold][data-dirty]")).filter(wants).map((b) => [b, yearOf(b)] as const) : [];
  const typed = root ? Array.from(root.querySelectorAll<Field>(FIELDS)).filter((e) => wants(e) && !e.closest("[data-hold]")).flatMap((e) => {
    const sel = selOf(e);
    // 덜 적은 날짜(월만 지움 등)는 값이 빈 글로 읽힌다: 옮기면 새 칸에서는 「비움」이 되므로 저장된 날짜로 둔다.
    return sel && isEdited(e) && !e.validity.badInput ? [[sel, nth(sel, e), e.value, yearOf(e)] as const] : [];
  }) : [];
  const act = document.activeElement as HTMLElement | null, at = act && root?.contains(act) ? selOf(act) : null, atN = at ? nth(at, act!) : 0;
  const caretAt = act && root?.contains(act) && act instanceof HTMLInputElement ? [act.selectionStart, act.selectionEnd] as const : null;
  return (fresh) => {
    // 이미 그 자리에 있는 칸은 건드리지 않는다(한글을 적는 중에 떼었다 붙이면 글자가 깨진다).
    for (const [sel, n, v, y] of typed) { const e = fresh?.querySelectorAll<Field>(sel)[n]; if (e && e.value !== v && yearOf(e) === y) e.value = v; }
    for (const [b, y] of blocks) { const e = fresh?.querySelector(`[data-hold="${CSS.escape(b.dataset.hold!)}"]`); if (e && e !== b && yearOf(e) === y) e.replaceWith(b); }
    const e = act && blocks.some(([b]) => b.isConnected && b.contains(act)) ? (act as HTMLInputElement) : at ? fresh?.querySelectorAll<HTMLInputElement>(at)[atN] : null;
    if (e === document.activeElement) return;
    e?.focus({ preventScroll: true });
    if (e && caretAt && caretAt[0] !== null) e.setSelectionRange(caretAt[0], caretAt[1]);
  };
}

export interface Sheet {
  /** 지금 내용으로 다시 만든 HTML(통째로 그릴 때). 이어서 settle 을 부른다. */
  fresh(): string;
  /** 지금 내용의 HTML 을 보기만 한다(그리지 않음). */
  peek(): string;
  /** 통째로 다시 그리기 전에 부른다. 돌려받은 함수는 그린 뒤: 보던 줄·기간·초점·저장하지 않은 칸의 글·스크롤한 자리 그대로.
   *  글을 버릴 때만 done: 저장을 끝낸 폼(저장과 그리기 사이에 또 적을 수 있으면 done 대신 sentFields). 안 보이는 표는 fit 을 비워 스크롤 자리를 건드리지 않는다. */
  hold(done?: Element, fit?: () => void): () => void;
  /** 이 표만 다시. 내용이 같으면 그대로 두고, 달라졌으면 적던 값과 초점을 옮긴다. */
  redraw(): void;
  /** 바깥에서(찾아와서) 바뀐 펼침·기간을 기억한다. */
  keep(): void;
}
/** 처리한 줄이 사라져도 키보드 초점이 표 안에 남게 한다(예전에는 문서 처음으로 돌아가 다음 줄까지 Tab 을 다시 눌러야 했다).
 *  누른 단추와 같은 이름의 단추가 있는 다음 줄들(없으면 앞 줄)을 누를 때 적어 두고, 다시 그린 뒤 그 단추가 없으면 먼저 남아 있는 것으로 간다. */
export function nextActs(root: ParentNode, b: HTMLElement): string[] {
  const same = Array.from(root.querySelectorAll<HTMLElement>("tr button")).filter((x) => x.textContent === b.textContent), i = same.indexOf(b);
  return [...same.slice(i), ...same.slice(0, Math.max(i, 0)).reverse()].flatMap((x) => { const s = actSel(x); return s ? [s] : []; });
}
/** 줄의 단추를 다시 찾는 이름: 단추에 적힌 data-* 전부(처리할 대상의 열쇠가 들어 있다). */
const actSel = (e: HTMLElement): string | null => {
  const ds = e.getAttributeNames().filter((n) => n.startsWith("data-") && n !== "data-busy");
  return ds.length ? `button${ds.map((n) => `[${n}="${CSS.escape(e.getAttribute(n)!)}"]`).join("")}` : null;
};
/** 표 한 장의 움직임. root 는 다시 그려도 남는 바깥 칸, draw 는 #id 표의 HTML. 고른 기간은 keepKey 로 이 브라우저에 기억.
 *  fill(줄 x) = 펼칠 때 만드는 내역(계정마다 전표 수백 줄처럼 미리 다 그리면 무거운 것). null 이면 이미 그려 둔 내역 그대로.
 *  after(내역 줄) = 만든 내역에 작은 탭을 다는 일(보인 뒤). 표의 data-pk = 휴대폰에서 편 건수를 기억하는 이름(없으면 그 줄의 몇 번째 표인지). */
export function mountSheet(root: HTMLElement, id: string, keepKey: string, draw: () => string, fill?: (x: string) => string | null, after?: (xr: HTMLElement) => void): Sheet {
  let open: string | null = null, html = "", span = keepGet<string>(keepKey) ?? null;
  const box = () => root.querySelector<HTMLElement>(`#${id}`);
  let acted: string[] = [];
  root.addEventListener("click", (e) => { const b = (e.target as HTMLElement).closest<HTMLElement>("tr button"), t = box(); acted = b && t?.contains(b) && !b.matches(".cs-b") ? nextActs(t, b) : []; }, true);
  /** 그린 뒤: 초점을 잃었고 누른 단추도 없어졌으면 다음 줄의 같은 단추로. */
  const follow = () => {
    const b = box(), [mine, ...next] = acted;
    if (!b || !mine || (document.activeElement && document.activeElement !== document.body) || b.querySelector(mine)) return;
    acted = [];
    const to = next.map((s) => b.querySelector<HTMLElement>(s)).find((x) => x && !(x as HTMLButtonElement).disabled && x.getClientRects().length) ?? b.querySelector<HTMLElement>(".cs-t h2");
    if (to && !to.matches("button")) to.tabIndex = -1;   // 갈 단추가 없으면 표 제목으로. 글자 칸(찾기)에 두면 적는 중으로 보아 저절로 다시 그리기가 멈춘다
    to?.focus();
  };
  // 펼친 칸의 긴 표는 휴대폰에서 15건씩 더 보기(입력 폼의 표, 근거로 펼친 표, 위아래로 더하고 빼는 계산표 .cs-calc 는 나누지 않는다)
  const longs = (xr: HTMLElement) => xr.querySelectorAll<HTMLTableElement>("table:not(.own-loans-t, .ev, form table, .cs-calc table)").forEach((t, i) => moreTable(t, { key: t.dataset.pk ?? `${id}|${xr.id}|${i}` }));
  const filled = new WeakMap<HTMLElement, string>();   // 같은 내역이면 다시 만들지 않는다(편 건수·펴 둔 설명 그대로)
  const show = (b: HTMLElement) => {
    const xr = open === null ? null : b.querySelector<HTMLElement>(`#${CSS.escape(`x-${open}`)}`), body = xr && fill ? fill(open!) : null;
    openRow(b, open);
    if (xr && body !== null && filled.get(xr) !== body) { filled.set(xr, body); xr.querySelector("td")!.innerHTML = body; after?.(xr); longs(xr); }
  };
  const settle = () => {
    const b = box();
    if (!b) return;
    b.querySelectorAll<HTMLElement>("tr.xr").forEach(longs);
    show(b);
    if (span && b.querySelector(`[data-span="${CSS.escape(span)}"]`)) showSpan(b, span);
  };
  const setOpen = (x: string | null) => { open = x; const b = box(); if (b) show(b); };
  root.addEventListener("click", (e) => {
    const t = e.target as HTMLElement, b = t.closest<HTMLElement>(`#${id}`);
    if (!b) return;
    const sg = t.closest<HTMLElement>("[data-span-go]");
    if (sg) { const s = b.querySelector<HTMLElement>(`button[data-span="${CSS.escape(sg.dataset.spanGo!)}"]`); s?.click(); s?.focus(); return; }   // 표 안의 글에서 옆 단추의 표로
    const sp = t.closest<HTMLElement>("[data-span]"), go = t.closest<HTMLElement>("[data-xopen]"), tr = t.closest<HTMLElement>("tr[data-x]"), link = t.closest("tr.csh-x")?.querySelector<HTMLAnchorElement>("td:first-child > a");
    if (sp) { span = sp.dataset.span!; keepSet(keepKey, span); showSpan(b, span); }
    else if (go) {
      setOpen(go.dataset.xopen!);
      // 편 내용을 보이게 하고, 그다음 그 줄 이름을 붙은 머리줄 아래로(.csh 의 scroll-margin). 예전에는 이름이 머리줄에 가려 무엇을 폈는지 몰랐다(2026-12-29).
      const xr = b.querySelector<HTMLElement>(`#${CSS.escape(`x-${go.dataset.xopen}`)}`);
      xr?.scrollIntoView({ block: "nearest" }); xr?.previousElementSibling?.scrollIntoView({ block: "nearest" });
    }
    else if (tr && (t.closest(".cs-b") || !t.closest("a, button, input, label, select, summary"))) setOpen(tr.dataset.x === open ? null : tr.dataset.x!);
    else if (link && !t.closest("a")) link.click();
  });
  root.addEventListener("input", (e) => { const b = (e.target as HTMLElement).closest<HTMLElement>("[data-hold]"); if (b) b.dataset.dirty = ""; });
  return {
    fresh: () => (html = draw()),
    peek: draw,
    hold(done, fit = keepFit(root)) { const back = holdInputs(box(), done); return () => { settle(); fit(); back(box()); queueMicrotask(follow); }; },
    redraw() {
      const b = box(), next = b ? draw() : "";
      if (!b) return;
      if (next === html) { if (fill) { const back = holdInputs(b); show(b); back(b); } return; }   // 표는 같아도 펼친 내역(전표·까닭)은 달라졌을 수 있다
      html = next;
      const back = holdInputs(b), fit = keepFit(root), target = b.querySelector(".is-target")?.id;
      b.outerHTML = next;
      if (target) box()?.querySelector(`#${CSS.escape(target)}`)?.classList.add("is-target");   // 찾아온 줄 표시도 그대로(휴대폰에서 안 편 줄이면 moreTable 이 거기까지 편다)
      settle();
      fit();
      back(box());
      queueMicrotask(follow);   // 부른 쪽이 묶음을 접고 거른 뒤(applyAll) 보이는 단추를 고르게
    },
    keep() {
      const b = box();
      open = b?.querySelector<HTMLElement>(".xr:not([hidden])")?.id.slice(2) ?? null;
      span = b?.querySelector<HTMLElement>('[data-span][aria-pressed="true"]')?.dataset.span ?? span;
      if (b) show(b);
    },
  };
}

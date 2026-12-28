import { cnt } from "./calc/money";
// 긴 표·목록 공용 부품(사용자 카드 「B 표 안에서 이어 보기」 2026-12-28, 예전의 쪽 나누기를 대신함): 찾기 표(filterTable)·근거 표(secTabs moreTable)·카드 목록(moreList)이 함께 쓴다.
// PC 는 모든 줄을 이어 보인다(칸 안 스크롤, 머리줄·묶음 이름·합계는 11-site-frame.css 가 붙여 둔다). 휴대폰은 처음 15건, 「N건 더 보기」로 이어 편다.

/** 휴대폰에서 한 번에 펴는 건수(사용자 2026-12-04 「한 쪽 15줄」 → 2026-12-28 「15건 더 보기」). */
export const PHONE_ROWS = 15;
/** 접은 묶음의 줄. 화면에서만 숨긴다(인쇄 = 모든 줄, 사용자 카드 Q9). 숨김 규칙은 styles 의 @media screen 안에만 있다(pagePrint.standard.test). */
export const SHUT_OFF = "shut-off";
/** 휴대폰에서 아직 안 편 줄. 휴대폰 화면(860px 이하)에서만 숨는다 — PC·인쇄는 모든 줄이 보인다. PC에서 고르거나 편 줄은 창이 좁아질 때 onNarrow 가 다시 센다. */
export const MORE_OFF = "more-off";
const narrow = typeof matchMedia === "function" ? matchMedia("(max-width: 860px)") : null;
const isNarrow = () => !!narrow?.matches;
/** 창이 휴대폰 너비로 좁아질 때 할 일(넓은 창에서 고르거나 편 줄이 「더 보기」 뒤로 숨지 않게). */
export function onNarrow(fn: () => void): void { narrow?.addEventListener("change", (e) => { if (e.matches) fn(); }); }
/** 화면 표를 서랍·오른쪽 칸에 옮겨 보일 때: 접은 묶음·더 보기 표시와 「더 보기」 단추·style(CSP 인라인 금지)을 뺀다. 거르기(ft-off)는 둔다. */
export function unpagedHtml(html: string): string {
  return html
    .replace(/<(tbody|p) class="show-more no-print"[\s\S]*?<\/\1>/g, "")
    .replace(/ style="[^"]*"/g, "")
    .replace(/ class="([^"]*)"/g, (_m, c: string) => { const k = c.split(/\s+/).filter((x) => x && x !== SHUT_OFF && x !== MORE_OFF).join(" "); return k ? ` class="${k}"` : ""; });
}
/** 지금 화면에 안 보이는 줄: 거르기·찾기로 빠짐(ft-off), 접은 묶음(shut-off), 휴대폰에서 아직 안 폄(more-off). */
export const isRowOff = (r: Element) => r.classList.contains("ft-off") || r.classList.contains(SHUT_OFF) || (r.classList.contains(MORE_OFF) && isNarrow());
export const isSelectedRow = (r: Element) => r.classList.contains("is-target") || r.classList.contains("is-sel");
/** 제 윗줄에 딸린 줄: 근거 전표(.ev-row)·펼친 내용(표 한 장의 .xr). 건수에 세지 않고 윗줄과 함께 숨는다. */
export const TAIL_ROW = "tr.ev-row, tr.xr";
/** 줄 r 바로 뒤에 이어진 딸린 줄 모두(다음 본 줄에서 멈춤). 하나만 따라가던 CSS(off + tr.…)는 둘째 딸린 줄을 남겼다. */
export function tailRows(r: Element): HTMLElement[] {
  const out: HTMLElement[] = [];
  for (let n = r.nextElementSibling; n && n.matches(TAIL_ROW); n = n.nextElementSibling) out.push(n as HTMLElement);
  return out;
}
/** 딸린 줄 t 의 주인 줄(딸린 줄 여럿이면 앞으로 거슬러 첫 본 줄). t 가 없으면 null. */
export function headRow(t: Element | null): HTMLElement | null {
  let n = t;
  while (n && n.matches(TAIL_ROW)) n = n.previousElementSibling;
  return t ? (n as HTMLElement | null) : null;
}
/** 줄과 딸린 줄 모두에 숨김 표시(ft-off 거르기·shut-off 접은 묶음·more-off 더 보기)를 붙이거나 뗀다. */
export function markRow(r: Element, cls: string, on: boolean): void {
  r.classList.toggle(cls, on);
  for (const t of tailRows(r)) t.classList.toggle(cls, on);
}

/** 더 보기 단추의 글: 「15건 더 보기 (15 / 48)」. */
export const moreText = (shown: number, total: number): string => `${cnt(Math.min(PHONE_ROWS, total - shown))}건 더 보기 (${cnt(shown)} / ${cnt(total)})`;
/** 줄 n개까지 보일 때 놓는 것(줄, 또는 접힌 묶음의 이름 줄 row=false)의 수. 접힌 묶음은 건수에 세지 않는다. */
export function moreCut(units: readonly { row: boolean }[], n: number): number {
  let k = 0;
  const at = units.findIndex((u) => u.row && ++k > n);
  return at < 0 ? units.length : at;
}
/** i번째 줄(0부터)이 보이려면 펴야 할 건수(15건 단위). 찾는 줄이 없으면(-1) 처음 15건. */
export const moreFor = (i: number): number => Math.max(1, Math.ceil((i + 1) / PHONE_ROWS)) * PHONE_ROWS;
/** 「더 보기」 단추. 표면 줄 묶음 바로 뒤(합계 줄 앞)에 한 줄로, 목록이면 목록 뒤에 놓는다. 휴대폰 화면에서만 보인다. 돌려받은 함수로 보인 수를 알린다. */
export function moreButton(after: HTMLElement, cols: number, onMore: () => void): (shown: number, total: number) => void {
  const box = document.createElement(cols ? "tbody" : "p"), b = document.createElement("button");
  box.className = "show-more no-print";
  b.type = "button"; b.className = "tool-btn"; b.dataset.more = "";
  if (cols) { const tr = document.createElement("tr"), td = document.createElement("td"); td.colSpan = cols; td.append(b); tr.append(td); box.append(tr); }
  else box.append(b);
  b.addEventListener("click", () => {
    const next = after.querySelector<HTMLElement>(`:scope > .${MORE_OFF}`);
    onMore();
    if (!box.hidden || !next) return;
    // 마지막 단추는 사라지므로 초점을 새로 편 첫 줄로 옮긴다.
    const to = next.querySelector<HTMLElement>("button, a[href]") ?? next;
    if (to === next) next.tabIndex = -1;
    to.focus({ preventScroll: true });
  });
  after.after(box);
  return (shown, total) => { box.hidden = shown >= total; b.textContent = box.hidden ? "" : moreText(shown, total); };
}
/** 표의 칸 수(더 보기 줄이 표 너비를 다 쓰게). */
export const colsOf = (t: HTMLTableElement): number => Array.from(t.rows[0]?.cells ?? []).reduce((n, c) => n + c.colSpan, 0) || 1;

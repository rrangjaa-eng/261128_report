import { cnt } from "./calc/money";
// 쪽 나누기 공용 부품(사용 편의성 3단계, 2026-12-17): 현황 「확인할 것」·찾기 표(filterTable)·근거 표(secTabs pageTable)가
// 같은 셈(잰 줄 높이로 칸을 꽉 채움)으로 쪽을 나누고, 같은 글(「1 / 11쪽 · 1–12 / 111건」)로 쪽을 알린다.

export const isNarrow = () => typeof matchMedia === "function" && matchMedia("(max-width: 860px)").matches;
/** 휴대폰 표 한 쪽 줄 수(사용자 2026-12-04 「한 쪽 15줄」). 휴대폰은 위아래 스크롤을 허용하므로 화면 높이에 맞춰 줄이지 않는다. 모든 쪽 나누기 표가 쓴다. */
export const PHONE_ROWS = 15;
/** 화면 높이에 맞추기 전 한 쪽 줄 수: 휴대폰 15줄, PC 는 pc 줄, 표가 정한 상한(lim)을 넘지 않게. */
export const perPage = (narrow: boolean, lim: number, pc: number) => Math.max(1, Math.min(lim, narrow ? PHONE_ROWS : pc));
/** 다른 쪽이라 화면에서만 숨긴 줄의 표시(인쇄 = 모든 줄, 사용자 카드 Q9). 숨김 규칙은 styles 의 @media screen 안에만 있다(pagePrint.standard.test). */
export const PAGE_OFF = "pg-off";
/** 한 쪽 나누기가 단 다른 쪽 표시만 기억했다가 그것만 지운다: 안쪽에 든 다른 쪽 나누기(결산 묶음 안 목록 등)의 표시는 건드리지 않는다. */
export function pageMarks() {
  const mine = new Set<Element>();
  return {
    set(el: Element, off: boolean) { el.classList.toggle(PAGE_OFF, off); if (off) mine.add(el); else mine.delete(el); },
    clear() { mine.forEach((el) => el.classList.remove(PAGE_OFF)); mine.clear(); },
  };
}
/** 화면 표를 서랍·오른쪽 칸에 옮겨 보일 때: 다른 쪽 표시(pg-off)·쪽 나눔 표시(data-paged)·쪽 넘기기 줄·style(CSP 인라인 금지)을 뺀다. 거르기(ft-off)는 둔다. */
export function unpagedHtml(html: string): string {
  return html
    .replace(/<nav class="ft-pager[\s\S]*?<\/nav>/g, "")
    .replace(/ (?:style|data-paged)="[^"]*"/g, "")
    .replace(/ class="([^"]*)"/g, (_m, c: string) => { const k = c.split(/\s+/).filter((x) => x && x !== PAGE_OFF).join(" "); return k ? ` class="${k}"` : ""; });
}
/** 지금 화면에 안 보이는 줄: 거르기·찾기로 빠짐(ft-off) 또는 다른 쪽(pg-off). */
export const isRowOff = (r: Element) => r.classList.contains("ft-off") || r.classList.contains(PAGE_OFF);
export const isSelectedRow = (r: Element) => r.classList.contains("is-target") || r.classList.contains("is-sel");
/** 제 윗줄에 딸린 줄: 근거 전표(.ev-row)·펼친 내용(.ft-sub, 표 한 장의 .xr)·계좌 넣기 칸(.pay-form-row). 쪽 수에 세지 않고 윗줄과 함께 숨는다. */
export const TAIL_ROW = "tr.ev-row, tr.ft-sub, tr.xr, tr.pay-form-row";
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
/** 줄과 딸린 줄 모두에 숨김 표시(ft-off 거르기·pg-off 다른 쪽)를 붙이거나 뗀다. */
export function markRow(r: Element, cls: string, on: boolean): void {
  r.classList.toggle(cls, on);
  for (const t of tailRows(r)) t.classList.toggle(cls, on);
}

/** 잰 줄 높이로 쪽을 나눈다: 쪽마다 첫 줄 번호. g(묶음)가 있으면 쪽 첫 줄과 묶음이 바뀌는 줄 앞에 묶음 머리 줄 높이를 더한다.
 *  room = 한 쪽에 줄이 쓸 수 있는 높이, max = 한 쪽 줄 수 상한. 한 줄도 안 들어가도 쪽마다 한 줄은 싣는다. */
export function cutPages(rows: readonly { g?: string; h: number }[], headH: (g: string) => number, room: number, max = Infinity): number[] {
  const cuts = [0];
  let used = 0;
  rows.forEach((r, i) => {
    const start = cuts[cuts.length - 1] === i;
    const head = (g: string | undefined) => (g === undefined ? 0 : headH(g));
    const need = r.h + (start || rows[i - 1]!.g !== r.g ? head(r.g) : 0);
    if (!start && (used + need > room || i - cuts[cuts.length - 1]! >= max)) { cuts.push(i); used = head(r.g) + r.h; }
    else used += need;
  });
  return cuts;
}

/** 줄 번호 i 가 든 쪽(0부터). */
export const pageOf = (cuts: readonly number[], i: number): number => { let p = 0; cuts.forEach((c, k) => { if (c <= i) p = k; }); return p; };

/** 쪽 번호만(묶음을 접고 펴는 표처럼 줄 번호가 뜻이 없을 때). pg 는 0부터. */
export const pageText = (pg: number, pages: number): string => `${cnt(pg + 1)} / ${cnt(pages)}쪽`;
/** 쪽 글: pg 는 0부터, from 은 0부터(보이는 첫 줄), to 는 보이는 끝 줄 다음 번호. */
export const pagerText = (pg: number, pages: number, from: number, to: number, total: number): string =>
  `${pageText(pg, pages)} · ${cnt((from + 1))}–${cnt(to)} / ${cnt(total)}건`;

/** 표(anchor) 아래, 감싼 스크롤 칸(sc) 안에 실제로 놓인 것의 높이(옆에 나란히 놓인 것은 빼고 아래 것만). skip 은 세지 않는다(쪽 넘기기 줄 등). */
export function heightBelow(anchor: Element, sc: Element, skip?: Element | null): number {
  const ab = anchor.getBoundingClientRect();
  let below = 0;
  for (let e: Element | null = anchor; e && e !== sc; e = e.parentElement) {
    for (let n = e.nextElementSibling as HTMLElement | null; n; n = n.nextElementSibling as HTMLElement | null) {
      if (n === skip || !n.offsetParent) continue;
      const r = n.getBoundingClientRect();
      if (r.top >= ab.bottom - 1) below += r.height + (parseFloat(getComputedStyle(n).marginTop) || 0);
    }
  }
  return below;
}

/** 이 표 몫만큼 칸 아래로 넘친 높이: 표의 마지막 것(쪽 넘김 줄)과 그 아래 짧은 것(칸 높이 40% 미만)이 칸 보이는 아래 끝을 넘은 만큼.
 *  칸 전체 넘침(scrollHeight)을 쓰면 같은 칸의 다른 긴 것 몫까지 이 표가 떠안아 쪽이 한 줄씩이 된다(리뷰 2026-12-17). */
export function ownOverflow(last: Element, sc: Element, below: number): number {
  const cs = getComputedStyle(sc), sb = sc.getBoundingClientRect();
  const end = sb.top + (parseFloat(cs.borderTopWidth) || 0) + sc.clientHeight - (parseFloat(cs.paddingBottom) || 0);
  return last.getBoundingClientRect().bottom + (below < sc.clientHeight * 0.4 ? below : 0) + trailGap(last, sc) - end;
}

/** last 부터 sc 까지 감싼 것들의 아래 여백(감싼 것의 안쪽 여백·테두리 + 그 안 끝 것의 아래 바깥 여백)을 더한다.
 *  heightBelow 는 형제 높이만 세므로 이 몫이 빠지면 칸 아래가 몇 px 넘친다(2026-12-17 #own/gap-rows). */
export function trailGap(last: Element, sc: Element): number {
  // 감싼 것의 아래 끝 − 안의 것 아래 끝으로 재면 격자·줄 맞춤으로 늘어난 칸(나란히 놓인 표의 짧은 쪽)까지 세므로, 여백·테두리 값만 더한다(리뷰 2026-12-17).
  const px = (e: Element, k: "paddingBottom" | "borderBottomWidth" | "marginBottom") => parseFloat(getComputedStyle(e)[k]) || 0;
  let gap = 0;
  for (let c: Element = last, p = c.parentElement; p && p !== sc; c = p, p = p.parentElement) {
    let end: Element = c;
    for (let n = c.nextElementSibling as HTMLElement | null; n; n = n.nextElementSibling as HTMLElement | null) if (n.offsetParent) end = n;
    gap += px(end, "marginBottom") + px(p, "paddingBottom") + px(p, "borderBottomWidth");
  }
  return gap;
}

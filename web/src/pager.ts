// 쪽 나누기 공용 부품(사용 편의성 3단계, 2026-12-17): 현황 「확인할 것」·찾기 표(filterTable)·근거 표(secTabs pageTable)가
// 같은 셈(잰 줄 높이로 칸을 꽉 채움)으로 쪽을 나누고, 같은 글(「1 / 11쪽 · 1–12 / 111건」)로 쪽을 알린다.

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

/** 쪽 글: pg 는 0부터, from 은 0부터(보이는 첫 줄), to 는 보이는 끝 줄 다음 번호. */
export const pagerText = (pg: number, pages: number, from: number, to: number, total: number): string =>
  `${pg + 1} / ${pages}쪽 · ${(from + 1).toLocaleString("ko-KR")}–${to.toLocaleString("ko-KR")} / ${total.toLocaleString("ko-KR")}건`;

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

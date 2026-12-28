// 월간·연간 업무 보고를 A4 한 쪽씩 채우는 셈(사용자 2026-12-27 「페이지를 다 채워야 될거 아냐」).
// 인쇄했을 때의 줄 수를 글자 너비로 어림해, 한 쪽에 들어가는 만큼 싣고 자리가 남으면 칸마다 더 길게 싣는다. 그래도 남는 높이는 07-worklog.css 인쇄 규칙이 줄마다 나눈다.
// 치수는 07-worklog.css 의 `.wl-brief` 인쇄 규칙(글자 크기·줄 사이·칸 너비)과 짝이다. 그 규칙을 바꾸면 여기도 바꾼다(e2e 가 쪽 수와 채움을 본다).

/** 인쇄 표의 너비(A4 210mm 에서 여백 14mm 둘을 뺀 폭, px). */
const TABLE = 686;
/** 표 한 가지의 치수: 글줄 높이, 줄마다 더하는 위아래 여백과 괘선, 칸 좌우 여백. */
export interface Metric { line: number; pad: number; side: number }
export const MAIN: Metric = { line: 17.2, pad: 7, side: 20 }, STATUS: Metric = { line: 15.9, pad: 5, side: 20 }, YEAR: Metric = { line: 14.7, pad: 3, side: 10 };
/** 칸에 싣는 글의 길이 단계: 줄이 적은 달에는 길게, 많으면 짧게. */
export const LEVELS = [3, 2, 1] as const;
export type Level = (typeof LEVELS)[number];

const w = (c: string) => (c === "\u2060" ? 0 : /[\u1100-\uffdc]/.test(c) ? 11.2 : c === " " || c === "\u00a0" ? 3.2 : /[WM@]/.test(c) ? 11.6 : /[A-Z]/.test(c) ? 9.2 : /[\w%~]/.test(c) ? 7.8 : 5.5);
const width = (s: string) => [...s].reduce((n, c) => n + w(c), 0);
/** 글이 칸(표 너비의 pct%)에서 몇 줄이 되는지. 띄어쓰기에서 줄을 바꾸고(U+00A0 은 붙은 글), 칸보다 긴 말은 글자에서 끊는다. */
export function linesOf(text: string, pct: number, m: Metric): number {
  const max = (TABLE * pct) / 100 - m.side;
  let n = 1, at = 0;
  for (const word of text.split(/[^\S\u00a0]+/).filter(Boolean)) {
    const x = width(word);
    if (at && at + 3.2 + x > max) { n++; at = 0; }
    at += (at ? 3.2 : 0) + x;
    while (at > max) { n++; at -= max; }
  }
  return n;
}
/** 칸들([글, 너비 %]) 가운데 가장 긴 칸으로 정해지는 줄 높이. */
export const rowHeight = (cells: [string, number][], m: Metric, least = 1) => Math.max(least, ...cells.map(([t, p]) => linesOf(t, p, m))) * m.line + m.pad;
/** room 에 들어가는 줄의 차례 번호: 먼저 실을 묶음(tier 가 작은 것)부터, 묶음 안에서는 앞에서부터. 안 들어가는 줄은 건너뛰고 다음 줄을 본다.
 *  must = 하나는 꼭 싣는다(고친 줄은 적은 그대로라 혼자서도 넘칠 수 있음). 이미 다른 것을 실은 쪽이면 false: 억지로 실으면 쪽이 넘친다. */
export function fitPick(hs: number[], room: number, tier: number[] = [], must = true): number[] {
  const of = (i: number) => tier[i] ?? 0, order = hs.map((_, i) => i).sort((a, b) => of(a) - of(b) || a - b), on: number[] = [];
  let at = 0;
  order.forEach((i, n) => {
    if (at + hs[i]! <= room) { on.push(i); at += hs[i]!; }
    // 맨 앞 묶음이 하나도 못 들어갔으면 그 첫 줄을 싣는다.
    if (must && !on.length && (n === order.length - 1 || of(order[n + 1]!) !== of(i))) { on.push(order[0]!); at += hs[order[0]!]!; }
  });
  return on.sort((a, b) => a - b);
}
/** 높이 room 에 실을 줄: 다 들어가면 전부, 아니면 「외 N건」 한 줄(more)의 자리를 먼저 떼고 들어가는 만큼. h = 그 한 줄까지 더한 높이. */
export function fold(hs: number[], room: number, more: number, tier: number[] = []): { ids: number[]; off: number; h: number } {
  const sum = (xs: number[]) => xs.reduce((a, b) => a + b, 0), ids = fitPick(hs, sum(hs) <= room ? room : room - more, tier), off = hs.length - ids.length;
  return { ids, off, h: sum(ids.map((i) => hs[i]!)) + (off ? more : 0) };
}
/** 한 쪽을 나눠 쓰는 칸. least = 이 칸에 꼭 남겨 둘 높이, draw = 받은 높이 안에서 그린다. */
export interface Part { least: number; draw: (room: number) => { h: number; html: string } }
/** 칸을 중요한 차례로 그린다. 앞 칸은 뒤 칸들의 몫(least)을 뺀 만큼만 받으므로, 몫의 합이 room 안이면 어느 칸의 글이 길어도 쪽을 넘지 않는다. */
export function share(room: number, parts: Part[]): string[] {
  let left = room;
  return parts.map((p, i) => { const r = p.draw(left - parts.slice(i + 1).reduce((a, q) => a + q.least, 0)); left -= r.h; return r.html; });
}
/** 다 들어가는 가장 긴 단계. */
export const fitLevel = (height: (l: Level) => number, room: number): Level => LEVELS.find((l) => height(l) <= room) ?? 1;

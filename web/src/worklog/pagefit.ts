// 월간·연간 업무 보고를 A4 한 쪽씩 채우는 셈(사용자 2026-12-27 「페이지를 다 채워야 될거 아냐」).
// 인쇄했을 때의 줄 수를 글자 너비로 어림해, 한 쪽에 들어가는 만큼 싣고 자리가 남으면 칸마다 더 길게 싣는다. 그래도 남는 높이는 07-worklog.css 인쇄 규칙이 줄마다 나눈다.
// 치수는 07-worklog.css 의 `.wl-brief` 인쇄 규칙(글자 크기·줄 사이·칸 너비)과 짝이다. 그 규칙을 바꾸면 여기도 바꾼다(e2e 가 쪽 수와 채움을 본다).

/** 인쇄 표의 너비(A4 210mm 에서 여백 14mm 둘을 뺀 폭, px). */
const TABLE = 686;
/** 표 한 가지의 치수: 글줄 높이, 줄마다 더하는 위아래 여백과 괘선, 칸 좌우 여백. */
export interface Metric { line: number; pad: number; side: number }
export const MAIN: Metric = { line: 17.2, pad: 7, side: 20 }, STATUS: Metric = { line: 15.9, pad: 5, side: 20 }, HEAD: Metric = { line: 22.3, pad: 7, side: 34 }, YEAR: Metric = { line: 14.7, pad: 3, side: 10 };
/** 쪽마다 표의 줄이 쓸 수 있는 높이: A4 안쪽 1,016px 에서 문서 머리·항목 제목·표 머리·계 줄을 빼고 어림 오차 몫을 남긴 것. */
export const ROOM = { main: 800, month: 855, year: 860 };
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
/** room 에 들어가는 줄의 차례 번호: 직접 고친 줄(own) 먼저, 그다음 앞에서부터. 안 들어가는 줄은 건너뛰고 다음 줄을 본다. 하나는 꼭 싣는다(고친 줄은 적은 그대로라 혼자서도 넘칠 수 있음). */
export function fitPick(hs: number[], room: number, own: boolean[] = []): number[] {
  const ids = hs.map((_, i) => i), on: number[] = [], add = (xs: number[]) => { for (const i of xs) if (at + hs[i]! <= room) { on.push(i); at += hs[i]!; } };
  const mine = ids.filter((i) => own[i]);
  let at = 0;
  add(mine); if (!on.length && mine.length) { on.push(mine[0]!); at = hs[mine[0]!]!; }
  add(ids.filter((i) => !own[i])); if (!on.length && ids.length) on.push(0);
  return on.sort((a, b) => a - b);
}
/** 다 들어가는 가장 긴 단계. */
export const fitLevel = (height: (l: Level) => number, room: number): Level => LEVELS.find((l) => height(l) <= room) ?? 1;

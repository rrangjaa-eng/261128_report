// 대표 보고의 표에 붙는 막대 그림(사용자 카드 2026-12-25): 주간 일별 잔액, 월간 잔액 흐름 줄, 목표 대비 매출 줄.
// 숫자는 모델이 낸 값을 그대로 그린다(여기서 다시 세지 않음). 막대마다 금액은 <title>.
import type { CashDay, Won } from "./model";
import { FS } from "./charts";
import { eok, eokAxis, pct } from "../calc/money";
import { md } from "./format";
import { spareCash } from "./derive";
import { isoMonthEnd } from "../calc/util";

const INK = "#1b1d21", BAR = "#a8a8a8", PART = "#d6d6d6", EDGE = "#6b6b6b", RULE = "#b9bec6", PAPER = "#fff";
const r1 = (v: number) => +v.toFixed(1);
type Low = { date: string; balance: Won } | null;
type Bar = { date: string; v: Won; e: Won; low: boolean };

/** 잔액 막대들과 0 선·최소 보유현금 점선·최저 글씨. x0~x0+w 안에 같은 폭으로, 위는 top, 바닥은 base. */
function bars(xs: Bar[], o: { x0: number; w: number; top: number; base: number; gap: number; minCash: Won | null; right: number }) {
  const all = xs.flatMap((x) => [x.v, x.e]), hi = Math.max(1, ...all, ...(o.minCash ? [o.minCash] : [])), lo = Math.min(0, ...all);
  const s = o.w / xs.length, bw = s - o.gap, Y = (v: number) => o.base - ((v - lo) / (hi - lo)) * (o.base - o.top), X = (i: number) => o.x0 + i * s + o.gap / 2;
  const box = (i: number, a: number, b: number, fill: string) => `x="${r1(X(i))}" y="${r1(Y(Math.max(a, b)))}" width="${r1(bw)}" height="${r1(Math.abs(Y(a) - Y(b)))}" fill="${fill}"`;
  const body = xs.map((x, i) => `<rect class="v" ${box(i, 0, x.v, x.low ? INK : BAR)}><title>${md(x.date)} ${eok(x.v)}${x.e !== x.v ? `, 추정 포함 ${eok(x.e)}` : ""}</title></rect>` +
    (x.e !== x.v ? `<rect ${box(i, x.v, x.e, x.e > x.v ? PAPER : PART)} stroke="${EDGE}"/>` : "")).join("");
  const line = (x1: number, x2: number, y: number, c: string, dash = "") => `<line x1="${r1(x1)}" x2="${r1(x2)}" y1="${r1(y)}" y2="${r1(y)}" stroke="${c}"${dash}/>`, DASH = ` stroke-width="1.5" stroke-dasharray="2 3"`;
  const k = xs.findIndex((x) => x.low);
  const floor = o.minCash ? line(o.x0, o.x0 + o.w, Y(o.minCash), INK, DASH) + (k >= 0 && spareCash(xs[k]!.v, o.minCash) > 0 ? line(X(k), X(k) + bw, Y(o.minCash), PAPER, DASH) : "") : "";
  // 최저 글씨는 둘레 막대에 겹치지 않게 그 자리 가장 높은 막대 위에. 오른쪽 끝을 넘지 않게 당긴다.
  const text = k >= 0 ? `최저 ${md(xs[k]!.date)}` : "", half = FS * 2.6, reach = Math.ceil(half / s);
  const near = xs.slice(Math.max(0, k - reach), k + reach + 1);
  const cap = k >= 0 ? `<text x="${r1(Math.max(o.x0 + half, Math.min(X(k) + bw / 2, o.right - half)))}" y="${r1(Math.min(...near.map((x) => Y(Math.max(0, x.v, x.e)))) - 4)}" text-anchor="middle" paint-order="stroke" stroke="${PAPER}" stroke-width="3">${text}</text>` : "";
  return { svg: body + line(o.x0, o.x0 + o.w, Y(0), INK) + floor + cap, X, Y, up: xs.some((x) => x.e > x.v), down: xs.some((x) => x.e < x.v) };
}
const frame = (w: number, h: number, label: string, body: string) => `<svg viewBox="0 0 ${w} ${h}" width="100%" font-size="${FS}" fill="${INK}" role="img" aria-label="${label}">${body}</svg>`;
/** 범례 줄: 확정 · 추정(늘기만 하면 「추정」, 줄기도 하면 증가·감소로 나눔) */
const keysOf = (b: { up: boolean; down: boolean }): [string, string][] => [["확정", BAR], ...(b.up ? [[b.down ? "추정 증가" : "추정", PAPER] as [string, string]] : []), ...(b.down ? [["추정 감소", PART] as [string, string]] : [])];

/** 주간: 4주 날마다 막대(자금수지 표 바로 아래). */
export function cashDayBars(o: { days: CashDay[]; low: NonNullable<Low>; minCash: Won | null }): string {
  const W = 688, H = 104, x0 = W * 0.16, w = W * 0.672, base = 82;
  const b = bars(o.days.map((d) => ({ date: d.date, v: d.bal, e: d.balExp, low: d.date === o.low.date })), { x0, w, top: 16, base, gap: 4, minCash: o.minCash, right: W });
  const keys = keysOf(b).map(([t, f], i) => `<rect x="8.5" y="${36.5 + i * 17}" width="9" height="9" fill="${f}" stroke="${f === BAR ? BAR : EDGE}"/><text x="23" y="${45 + i * 17}">${t}</text>`).join("");
  const ticks = o.days.map((d, i) => (i % 7 ? "" : `<text x="${r1(b.X(i))}" y="${base + 16}">${md(d.date)}</text>`)).join("");
  return `<div class="flow-bars">${frame(W, H, "일별 잔액", `<text x="8" y="26" font-weight="600">일별 잔액</text>${keys}${b.svg}${ticks}${o.minCash ? `<text x="${r1(x0 + w + 8)}" y="${r1(b.Y(o.minCash) + 4)}">최소 보유 ${eokAxis(o.minCash)}</text>` : ""}`)}</div>`;
}

const TICK_DAYS = [5, 10, 15, 20, 25];
/** 월간: 자금수지 표의 끝 줄. 달마다 여섯 칸(5·10·15·20·25·말일)이 달을 넘어 이어진다. 최저일이 든 칸은 그날 금액으로 그린다. */
export function cashMonthBars(o: { days: CashDay[]; months: string[]; low: Low; minCash: Won | null }): string {
  const W = 585, H = 88, base = 70, col = W / o.months.length;
  // 달마다 1일부터 말일까지 다 있어야 칸이 날짜와 맞는다. 빠진 날이 있으면 그리지 않는다.
  if (o.months.some((mo) => o.days.filter((d) => d.date.startsWith(mo)).length !== +isoMonthEnd(mo).slice(8))) return "";
  const xs: Bar[] = o.months.flatMap((mo) => {
    const ds = o.days.filter((d) => d.date.startsWith(mo));
    let from = 0;
    return [...TICK_DAYS, ds.length].map((to) => {
      const span = ds.slice(from, to), low = span.find((d) => d.date === o.low?.date), d = low ?? span.at(-1)!;
      from = to;
      return { date: d.date, v: d.bal, e: d.balExp, low: !!low };
    });
  });
  const b = bars(xs, { x0: 0, w: W, top: 18, base, gap: 5, minCash: o.minCash, right: W });
  const edges = o.months.slice(1).map((_, i) => `<line x1="${r1((i + 1) * col)}" x2="${r1((i + 1) * col)}" y1="0" y2="${H}" stroke="${RULE}"/>`).join("");
  const ends = o.months.map((mo, i) => `<text x="${r1((i + 1) * col - 4)}" y="${base + 14}" text-anchor="end">${md(o.days.filter((d) => d.date.startsWith(mo)).at(-1)!.date)}</text>`).join("");
  const key = (mark: string, t: string) => `<span class="key"><svg width="14" height="10" aria-hidden="true">${mark}</svg>${t}</span>`;
  const keys = keysOf(b).map(([t, f]) => key(`<rect x="1.5" y="0.5" width="9" height="9" fill="${f}" stroke="${f === BAR ? BAR : EDGE}"/>`, t)).join("") +
    (o.minCash ? key(`<line x2="14" y1="5" y2="5" stroke="${INK}" stroke-width="1.5" stroke-dasharray="2 3"/>`, `최소 ${eokAxis(o.minCash)}`) : "");
  return `<tr class="fl mb"><th class="g">잔액 흐름${keys}</th><td class="pic" colspan="${o.months.length}">${frame(W, H, "잔액 흐름", edges + b.svg + ends)}</td></tr>`;
}

/** 월간·연간 연말 전망 표의 끝 줄: 연간 목표 대비 매출(확정·확보·미달). 목표가 없으면 줄 없음. cols = 줄 이름 뒤 칸 수. */
export function goalBar(o: { sure: Won; secured: Won; target: Won | null }, cols = 4): string {
  if (!o.target) return "";
  const W = 571, H = 36, end = o.sure + o.secured, full = Math.max(o.target, end), X = (v: number) => 1 + (v / full) * (W - 3);
  const parts = ([["확정", o.sure, BAR], ["확보", o.secured, PART], ["목표 미달", o.target - end, PAPER]] as [string, number, string][]).filter((p) => p[1] > 0);
  let at = 0, lx = 1;
  const body = parts.map(([l, v, f]) => {
    const a = X(at), z = X((at += v)), t = `${l} ${pct(v / o.target!, 0)}`, q = lx;
    lx += 34 + t.length * 9.5;
    return `<rect x="${r1(a)}" y="3" width="${r1(z - a)}" height="12" fill="${f}" stroke="${EDGE}"><title>${l} ${eok(v)}</title></rect><rect x="${q + 0.5}" y="22.5" width="9" height="9" fill="${f}" stroke="${EDGE}"/><text x="${q + 15}" y="32">${t}</text>`;
  }).join("");
  const tx = X(o.target);
  return `<tr class="fl"><th class="g">목표 대비 매출</th><td class="pic goal" colspan="${cols}">${frame(W, H, "목표 대비 매출", `${body}<line x1="${r1(tx)}" x2="${r1(tx)}" y1="0" y2="19" stroke="${INK}" stroke-width="2"/><text x="${r1(Math.min(W - 2, Math.max(tx, lx + 100)))}" y="32" text-anchor="end">목표 ${eok(o.target)}</text>`)}</td></tr>`;
}

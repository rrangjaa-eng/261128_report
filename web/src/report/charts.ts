// 결재 보고서 안 그림(SVG). 인쇄용 흑백·회색: 확정 = 검정 실선, 예상·계획 = 회색 점선.
// 축은 한 개(원 단위, 눈금은 "4억"처럼), 격자는 옅은 실선, 점마다 숫자를 달지 않고 끝·가장 낮은 곳만 적는다.
// 점에는 <title>을 달아 화면에서 올리면 금액이 보인다(인쇄엔 안 나옴).
import { esc } from "./format";
import { amt, eokAxis, wonT } from "../calc/money";

const W = 680;
/** 그림 글자 크기(그림 단위). 종이 본문 너비(약 690px)에 거의 1:1로 그려지므로 12 = 인쇄 9pt(STANDARD 5절 최소). 글자 폭·겹침 칸은 모두 이 값에서 낸다. */
export const FS = 12;
const INK = "#000", MID = "#6b6b6b", LIGHT = "#b5b5b5", GRID = "#e2e2e2", TXT = "#444";

/** 눈금 글자: 눈금 간격에 맞춰 자릿수를 늘린다(값이 거의 일정할 때 「2.4억」이 여러 번 나오던 것 고침).
 *  간격이 1억 단위보다 잘면 소수 자리를 늘리고, 그래도 같으면 「만」 단위로 적는다. 꼴은 calc/money eokAxis 한 곳. */
export function tickLabels(ticks: number[]): string[] {
  for (const d of [undefined, 2, 3] as const) {
    const t = ticks.map((v) => eokAxis(v, d));
    if (new Set(t).size === t.length) return t;
  }
  return ticks.map((v) => eokAxis(v, "만"));
}
function niceStep(raw: number) {
  const p = 10 ** Math.floor(Math.log10(raw || 1));
  const f = raw / p;
  return (f <= 1 ? 1 : f <= 2 ? 2 : f <= 2.5 ? 2.5 : f <= 5 ? 5 : 10) * p;
}
function scale(vals: number[], zero: boolean) {
  let lo = Math.min(...vals), hi = Math.max(...vals);
  if (zero) { lo = Math.min(lo, 0); hi = Math.max(hi, 0); }
  const step = niceStep((hi - lo) / 4 || Math.abs(hi) || 1);
  lo = Math.floor(lo / step) * step; hi = Math.ceil(hi / step) * step;
  if (hi === lo) hi = lo + step;
  const ticks: number[] = [];
  for (let v = lo; v <= hi + step / 2; v += step) ticks.push(v);
  return { lo, hi, ticks };
}
const svg = (h: number, label: string, body: string) =>
  `<figure class="chart chart-scroll"><svg viewBox="0 0 ${W} ${h}" width="100%" role="img" aria-label="${esc(label)}" font-size="${FS}" font-family="inherit">${body}</svg></figure>`;
const legend = (items: { label: string; dashed?: boolean; dotted?: boolean; fill?: string; tick?: boolean; floor?: boolean }[], y = 10) => {
  let x = 0;
  return items.map((it) => {
    const sw = it.tick ? `<line x1="${x + 6}" x2="${x + 6}" y1="${y - 7}" y2="${y + 5}" stroke="${INK}" stroke-width="2"/>`
      : it.floor ? `<line x1="${x}" x2="${x + 18}" y1="${y}" y2="${y}" stroke="${LIGHT}" stroke-width="3" stroke-dasharray="2 3"/>`
      : it.fill ? `<rect x="${x}" y="${y - 6}" width="12" height="10" fill="${it.fill}"/>`
      : it.dotted ? `<line x1="${x}" x2="${x + 18}" y1="${y}" y2="${y}" stroke="${INK}" stroke-width="2" stroke-dasharray="0.1 4" stroke-linecap="round"/><rect x="${x + 6.5}" y="${y - 2.5}" width="5" height="5" fill="#fff" stroke="${INK}" stroke-width="1.5"/>`
      : `<line x1="${x}" x2="${x + 18}" y1="${y}" y2="${y}" stroke="${it.dashed ? MID : INK}" stroke-width="2"${it.dashed ? ` stroke-dasharray="5 3"` : ""}/>`;
    const out = `${sw}<text x="${x + (it.tick ? 16 : it.fill ? 17 : 23)}" y="${y + 4}" fill="${TXT}">${esc(it.label)}</text>`;
    x += 32 + it.label.length * FS;
    return out;
  }).join("");
};

/** 글자 자리(FS 글꼴 기준 어림): 한글 = FS, 그 밖 = FS × 0.6. y 는 글자 바닥선. */
interface Box { x0: number; x1: number; y0: number; y1: number }
export const textW = (t: string) => [...t].reduce((a, c) => a + (c.charCodeAt(0) > 0x2e80 ? FS : FS * 0.6), 0);
function box(x: number, y: number, t: string, anchor: "start" | "end"): Box {
  const w = textW(t);
  return anchor === "start" ? { x0: x - 2, x1: x + w + 2, y0: y - FS, y1: y + 3 } : { x0: x - w - 2, x1: x + 2, y0: y - FS, y1: y + 3 };
}
/** 왼쪽 여백: 오른쪽 끝을 맞춘 글씨(눈금·이름)가 그림 왼쪽 밖으로 잘리지 않게 가장 긴 글씨 폭 + gap, 적어도 min. */
const leftPad = (labels: string[], gap: number, min: number, max = Infinity) => Math.min(max, Math.max(min, Math.ceil(Math.max(0, ...labels.map(textW))) + gap));
/** 폭 w 안에 들게 줄임표로 자른다(전체 글은 <title> 로). */
const fitText = (t: string, w: number) => {
  if (textW(t) <= w) return t;
  const cs = [...t];
  while (cs.length && textW(cs.join("") + "…") > w) cs.pop();
  return cs.join("") + "…";
};
const overlap = (a: Box, b: Box) => a.x0 < b.x1 && b.x0 < a.x1 && a.y0 < b.y1 && b.y0 < a.y1;
/** 선분이 글자 자리를 지나는지(선분을 잘게 나눠 점으로 본다). */
function hitSeg(b: Box, [x1, y1, x2, y2]: [number, number, number, number]) {
  const n = Math.max(2, Math.ceil(Math.hypot(x2 - x1, y2 - y1) / 2));
  for (let i = 0; i <= n; i++) { const x = x1 + ((x2 - x1) * i) / n, y = y1 + ((y2 - y1) * i) / n; if (x >= b.x0 && x <= b.x1 && y >= b.y0 - 1 && y <= b.y1 + 1) return true; }
  return false;
}
/** 글자 뒤 흰 테(선이 가까이 지나도 글자가 읽히게). */
const HALO = ` paint-order="stroke" stroke="#fff" stroke-width="3" stroke-linejoin="round"`;

/** dotted: 검정 점선(정기예금 포함 같은 「확정 + 따로 둔 돈」, 회색 점선 예상과 구별, 인쇄 흑백). */
export interface LineSeries { label: string; values: (number | null)[]; dashed?: boolean; dotted?: boolean }
/**
 * 꺾은선(돈의 흐름). x 는 칸 이름, series[0] 은 확정(검정 실선), 그다음은 예상(회색 점선).
 * low: 가장 낮은 곳에 점과 이름표. floor: 0 아래로 내려가면 0 선을 진하게.
 */
export function lineChart(o: { label: string; x: string[]; series: LineSeries[]; low?: { i: number; text: string }; xEvery?: number; height?: number; floor?: { value: number; label: string } }) {
  const H = o.height ?? 220, pr = 64, pt = o.series.length > 1 || o.floor ? 26 : 12, pb = 24;
  const vals = [...o.series.flatMap((s) => s.values.filter((v): v is number => v != null)), ...(o.floor ? [o.floor.value] : [])];
  const { lo, hi, ticks } = scale(vals, false);
  const tl = tickLabels(ticks), pl = leftPad(tl, 8, 46);
  const n = o.x.length;
  const X = (i: number) => pl + (n === 1 ? (W - pl - pr) / 2 : (i * (W - pl - pr)) / (n - 1));
  const Y = (v: number) => pt + ((hi - v) * (H - pt - pb)) / (hi - lo);
  const grid = ticks.map((t, i) => `<line x1="${pl}" x2="${W - pr}" y1="${Y(t)}" y2="${Y(t)}" stroke="${t === 0 && lo < 0 ? INK : GRID}" stroke-width="1"/><text x="${pl - 6}" y="${Y(t) + 4}" text-anchor="end" fill="${TXT}">${tl[i]}</text>`).join("");
  const every = o.xEvery ?? Math.max(1, Math.ceil(n / 12));
  // 끝 글씨는 늘 보이고, 그 바로 앞 정기 글씨가 끝 글씨와 겹치면(숫자 글자 폭 어림 FS × 0.6) 앞 것을 뺀다(실제 2026-12-04: 12/26·12/27 겹침).
  const prevI = n > 1 ? Math.floor((n - 2) / every) * every : -1;
  const clash = prevI >= 0 && X(n - 1) - X(prevI) < ((o.x[prevI]?.length ?? 0) + (o.x[n - 1]?.length ?? 0)) * FS * 0.3 + 10;
  const xl = o.x.map((l, i) => ((i % every === 0 && !(clash && i === prevI)) || i === n - 1 ? `<text x="${X(i)}" y="${H - 6}" text-anchor="middle" fill="${TXT}">${esc(l)}</text>` : "")).join("");
  const ends: { x: number; y: number; text: string; dashed: boolean; dotted?: boolean }[] = [];
  const lines = o.series.map((s, k) => {
    const pts = s.values.map((v, i) => (v == null ? null : `${X(i).toFixed(1)},${Y(v).toFixed(1)}`));
    const segs: string[][] = [[]];
    pts.forEach((p) => (p ? segs[segs.length - 1].push(p) : segs.push([])));
    const dotted = !!s.dotted, dashed = !dotted && (s.dashed ?? k > 0);
    const path = segs.filter((g) => g.length > 1).map((g) => `<polyline points="${g.join(" ")}" fill="none" stroke="${dashed ? MID : INK}" stroke-width="2"${dashed ? ` stroke-dasharray="5 3"` : dotted ? ` stroke-dasharray="0.1 4" stroke-linecap="round"` : ""} stroke-linejoin="round"/>`).join("");
    const dots = n <= 14 ? s.values.map((v, i) => (v == null ? "" : dotted ? `<rect x="${X(i) - 2.5}" y="${Y(v) - 2.5}" width="5" height="5" fill="#fff" stroke="${INK}" stroke-width="1.5"/>` : `<circle cx="${X(i)}" cy="${Y(v)}" r="3" fill="${dashed ? "#fff" : INK}" stroke="${dashed ? MID : INK}" stroke-width="1.5"/>`)).join("") : "";
    const li = s.values.map((v, i) => (v == null ? -1 : i)).filter((i) => i >= 0).pop();
    if (li != null) ends.push({ x: X(li) + 6, y: Y(s.values[li]!) + 4, text: eokAxis(s.values[li]!), dashed, dotted });
    const end = "";
    const hits = s.values.map((v, i) => (v == null ? "" : `<circle cx="${X(i)}" cy="${Y(v)}" r="8" fill="transparent"><title>${esc(o.x[i])} ${esc(s.label)}: ${wonT(v)}</title></circle>`)).join("");
    return path + dots + end + hits;
  }).join("");
  // 끝 이름표가 겹치면 위아래로 글자 높이 + 2 띄운다.
  ends.sort((a, b) => a.y - b.y);
  for (let i = 1; i < ends.length; i++) if (ends[i].y - ends[i - 1].y < FS + 2) ends[i].y = ends[i - 1].y + FS + 2;
  const endText = ends.map((e) => `<text x="${e.x}" y="${e.y}" fill="${e.dashed ? MID : INK}" font-weight="${e.dashed || e.dotted ? 400 : 700}"${HALO}>${e.text}</text>`).join("");
  // 가장 낮은 곳 이름표: 선·기준선·끝 이름표와 겹치지 않는 자리를 차례로 찾는다(사용자 2026-12-01 「선의 글씨와 차트 글씨가 겹치지 않게」).
  const segs: [number, number, number, number][] = [];
  for (const s of o.series) { let prev: [number, number] | null = null; s.values.forEach((v, i) => { const p: [number, number] | null = v == null ? null : [X(i), Y(v)]; if (p && prev) segs.push([prev[0], prev[1], p[0], p[1]]); prev = p; }); }
  if (o.floor) segs.push([pl, Y(o.floor.value), W - pr, Y(o.floor.value)]);
  for (const t of ticks) segs.push([pl, Y(t), W - pr, Y(t)]);   // 옅은 격자선도 피한다
  const endBoxes = ends.map((e) => box(e.x, e.y, e.text, "start"));
  const low = o.low && o.series[0].values[o.low.i] != null
    ? (() => { const v = o.series[0].values[o.low!.i]!; const x = X(o.low!.i), y = Y(v); const right = x < W / 2;
        const sides: ("start" | "end")[] = right ? ["start", "end"] : ["end", "start"];
        const tries = [16, -9, 22, -15, 28, -21, 34, -27, 40, -33].flatMap((dy) => sides.map((a) => ({ dx: a === "start" ? 8 : -8, dy, a })));
        const ok = (b: Box) => b.y0 >= pt - 4 && b.y1 <= H - pb - 2 && b.x0 >= pl && b.x1 <= W && !segs.some((g) => hitSeg(b, g)) && !endBoxes.some((e) => overlap(b, e));
        const pick = tries.find((t) => ok(box(x + t.dx, y + t.dy, o.low!.text, t.a))) ?? tries[0];
        return `<circle cx="${x}" cy="${y}" r="4.5" fill="#fff" stroke="${INK}" stroke-width="2"/><text x="${x + pick.dx}" y="${y + pick.dy}" text-anchor="${pick.a}" fill="${INK}"${HALO}>${esc(o.low!.text)}</text>`; })()
    : "";
  // 최소 보유현금 같은 기준선: 굵은 회색 점선(데이터 선 밑에 깔림).
  const floor = o.floor ? `<line x1="${pl}" x2="${W - pr}" y1="${Y(o.floor.value)}" y2="${Y(o.floor.value)}" stroke="${LIGHT}" stroke-width="3" stroke-dasharray="2 3"/>` : "";
  const legItems = [...(o.series.length > 1 || o.floor ? o.series.map((s, k) => ({ label: s.label, dotted: !!s.dotted, dashed: !s.dotted && (s.dashed ?? k > 0) })) : []), ...(o.floor ? [{ label: o.floor.label, floor: true }] : [])];
  const leg = legItems.length ? `<g transform="translate(${pl},4)">${legend(legItems)}</g>` : "";
  return svg(H, o.label, grid + xl + floor + lines + endText + low + leg);
}

/** 가로 막대 + 목표 눈금(팀 실적 대 목표). 막대 = 실적(진회색), 세로 눈금 = 목표(검정). */
export function bulletChart(o: { label: string; rows: { name: string; value: number; target: number; note: string }[] }) {
  const rh = 30, pt = 24, pl = leftPad(o.rows.map((r) => r.name), 10, 84, Math.round(W / 3)), pr = 150, H = pt + rh * o.rows.length + 4;
  const max = Math.max(...o.rows.flatMap((r) => [r.value, r.target])) * 1.05 || 1;
  const X = (v: number) => pl + (v * (W - pl - pr)) / max;
  const rows = o.rows.map((r, i) => {
    const y = pt + i * rh;
    return `<text x="${pl - 8}" y="${y + 15}" text-anchor="end" fill="${INK}">${esc(fitText(r.name, pl - 10))}</text>` +
      `<rect x="${pl}" y="${y + 6}" width="${Math.max(1, X(r.value) - pl)}" height="13" fill="${MID}" rx="2"><title>${esc(r.name)} 실적 ${wonT(r.value)} / 목표 ${wonT(r.target)}</title></rect>` +
      `<line x1="${X(r.target)}" x2="${X(r.target)}" y1="${y + 1}" y2="${y + 24}" stroke="${INK}" stroke-width="2"/>` +
      `<text x="${W - pr + 10}" y="${y + 16}" fill="${INK}">${esc(r.note)}</text>`;
  }).join("");
  return svg(H, o.label, `<line x1="${pl}" x2="${pl}" y1="${pt}" y2="${H - 4}" stroke="${GRID}"/><g transform="translate(${pl},6)">${legend([{ label: "실적 누계", fill: MID }, { label: "목표", tick: true }])}</g>` + rows);
}


/** 달마다 매출(옅은 회색 기둥)과 이익(검정 기둥). 한 축(원). */
export function columnsChart(o: { label: string; x: string[]; a: { label: string; values: number[] }; b: { label: string; values: number[] }; pendingLast?: boolean }) {
  const H = 220, pr = 10, pt = 26, pb = 24;
  const { lo, hi, ticks } = scale([...o.a.values, ...o.b.values], true);
  const tl = tickLabels(ticks), pl = leftPad(tl, 8, 46);
  const n = o.x.length, gw = (W - pl - pr) / n, bw = Math.min(18, (gw - 8) / 2);
  const Y = (v: number) => pt + ((hi - v) * (H - pt - pb)) / (hi - lo);
  const grid = ticks.map((t, i) => `<line x1="${pl}" x2="${W - pr}" y1="${Y(t)}" y2="${Y(t)}" stroke="${t === 0 ? INK : GRID}"/><text x="${pl - 6}" y="${Y(t) + 4}" text-anchor="end" fill="${TXT}">${tl[i]}</text>`).join("");
  const bar = (v: number, x: number, fill: string, title: string) => {
    const y0 = Y(0), y1 = Y(v);
    return `<rect x="${x}" y="${Math.min(y0, y1)}" width="${bw}" height="${Math.max(1, Math.abs(y1 - y0))}" fill="${fill}"><title>${esc(title)}</title></rect>`;
  };
  const cols = o.x.map((l, i) => {
    const cx = pl + gw * i + gw / 2;
    return bar(o.a.values[i], cx - bw - 1, LIGHT, `${l} ${o.a.label} ${wonT(o.a.values[i])}`) + bar(o.b.values[i], cx + 1, INK, `${l} ${o.b.label} ${wonT(o.b.values[i])}`) +
      `<text x="${cx}" y="${H - 6}" text-anchor="middle" fill="${TXT}">${esc(l)}${o.pendingLast && i === n - 1 ? "*" : ""}</text>`;
  }).join("");
  return svg(H, o.label, grid + cols + `<g transform="translate(${pl},4)">${legend([{ label: o.a.label, fill: LIGHT }, { label: o.b.label, fill: INK }])}</g>`);
}

/** 쌓은 가로 막대 하나(올해 전망: 확정 · 확보 · 목표까지). 흑백: 짙은 회색 → 옅은 회색 → 흰 칸. target 이 있으면 세로 먹선.
 *  빗금 칸은 쓰지 않는다 — 예전 「새 일감(어림)」 칸이었고, 새 일감은 넣지 않기로 함(사용자 2026-12-17). */
export function stackBar(o: { label: string; parts: { label: string; value: number }[]; target?: { label: string; value: number } | null }) {
  const FILLS = ["#3a3a3a", "#a8a8a8", "#fff"];
  const parts = o.parts.filter((p) => p.value > 0);
  const total = parts.reduce((a, p) => a + p.value, 0);
  const max = Math.max(total, o.target?.value ?? 0) || 1;
  const x0 = 0, w = W - 2, y = 26, h = 30;
  let x = x0;
  const segs = parts.map((p, i) => {
    const sw = (p.value / max) * w, fi = FILLS[o.parts.indexOf(p)] ?? "#fff";
    const r = `<rect x="${x.toFixed(1)}" y="${y}" width="${sw.toFixed(1)}" height="${h}" fill="${fi}" stroke="${INK}" stroke-width="1"><title>${esc(p.label)} ${amt(p.value)}</title></rect>` +
      (i === 0 && o.parts.indexOf(p) === 0 && sw > 90 ? `<text x="${(x + 8).toFixed(1)}" y="${y + 19}" fill="#fff">${esc(p.label)} ${eokAxis(p.value)}</text>` : "");
    x += sw;
    return r;
  }).join("");
  const tx = o.target ? x0 + (o.target.value / max) * w : null;
  const tgt = tx == null ? "" : `<line x1="${tx.toFixed(1)}" x2="${tx.toFixed(1)}" y1="${y - 8}" y2="${y + h + 6}" stroke="${INK}" stroke-width="2"/>` +
    `<text x="${(tx < 120 ? tx + 4 : Math.min(tx, W - 4)).toFixed(1)}" y="${y - 12}" text-anchor="${tx < 120 ? "start" : "end"}" fill="${TXT}">${esc(o.target!.label)} ${eokAxis(o.target!.value)}</text>`;
  const leg = legendRow(o.parts.flatMap((p, i) => (p.value > 0 ? [{ label: `${p.label} ${eokAxis(p.value)}`, fill: FILLS[i]! }] : [])), y + h + 24);
  return svg(y + h + 34, o.label, `${segs}${tgt}${leg}`);
}
function legendRow(items: { label: string; fill: string }[], y: number) {
  let x = 0;
  return items.map((it) => {
    const out = `<rect x="${x}" y="${y - 9}" width="12" height="12" fill="${it.fill}" stroke="${INK}" stroke-width="1"/><text x="${x + 17}" y="${y + 1}" fill="${TXT}">${esc(it.label)}</text>`;
    x += 30 + textW(it.label);
    return out;
  }).join("");
}

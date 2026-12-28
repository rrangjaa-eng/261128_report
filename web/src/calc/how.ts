// 「계산 방법」 한 곳: 긴 문장으로 잇지 않고 줄마다 이름·금액·근거로 나눈다(사용자 2026-12-28 「이런 식으로 이유나 설명이 나오는 건 보기 편하게 전부 고쳐」).
// 계산 모듈은 값(How)만 만들고, 모든 화면은 howTable·howBox 로 그린다. 한 줄 길이는 tooLong 으로 시험이 막는다(docs/design/STANDARD.md 4절).
import { escapeHtml as esc } from "../escape";
import { wonT } from "./money";

/** value: 숫자 = 원 금액, 글 = 그대로. note: 그 값의 근거. 이름 앞 「− 」「+ 」「= 」로 셈을 보이고 「= 」 줄은 결과라 굵다. */
export type HowRow = readonly [name: string, value: string | number, note?: string];
export type How = readonly HowRow[];

/** 해당하지 않는 줄(false·null·"")은 뺀다. */
export const howRows = (...rows: (HowRow | false | null | undefined | "")[]): How => rows.filter((r): r is HowRow => !!r);

/** 오른쪽 맞춤 숫자 칸: 금액, 또는 「9.5%」「11/30」처럼 숫자로 시작하는 짧은 값. 글은 왼쪽 맞춤. */
const isNum = (v: string | number) => typeof v === "number" || (/^[−-]?[\d,.]+/.test(v) && v.length <= 12);
const valueT = (v: string | number) => (typeof v === "number" ? wonT(v) : v);
/** 표가 아닌 곳(시험)에서 줄마다 이어 읽는 글. */
export const howText = (h: How | undefined): string => (h ?? []).map(([k, v, note]) => [k, valueT(v), note].filter(Boolean).join(" ")).join("\n");
/** 한눈에 읽기 어려운 줄: 이름 30자, 글·근거 90자를 넘는 것. */
export const tooLong = (h: How): string[] => h.filter(([k, v, note]) => k.length > 30 || String(v).length > 90 || (note?.length ?? 0) > 90).map(([k]) => k);

/** 셈이 안 맞는 결과 줄: 「+ 」「− 」 줄 뒤의 「= 」 줄은 그 위 금액에서 더하고 뺀 값이어야 한다(끝수 처리 12원까지). 「= 환급」「= 부족」은 모자란 만큼을 양수로 적는다. 시험이 쓴다. */
export const misadds = (h: How): string[] => {
  const out: string[] = [];
  let sum: number | null = null, signed = false;
  for (const [k, v] of h) {
    if (typeof v !== "number") { if (/^[+−] /.test(k)) sum = null; continue; }
    if (k.startsWith("+ ") || k.startsWith("− ")) { if (sum !== null) sum += k[0] === "+" ? v : -v; signed = true; continue; }
    if (k.startsWith("= ") && signed && (sum === null || Math.abs((/^= (환급|부족)/.test(k) ? -sum : sum) - v) > 12)) out.push(k);
    sum = v; signed = false;
  }
  return out;
};

export function howTable(h: How): string {
  const wide = h.some(([, v, note]) => isNum(v) || !!note);
  return `<table class="how-t"><tbody>${h.map(([k, v, note]) => {
    const cells = isNum(v) || note ? `<td${isNum(v) ? ' class="n"' : ""}>${say(valueT(v))}</td><td>${say(note ?? "")}</td>` : `<td${wide ? ' colspan="2"' : ""}>${say(valueT(v))}</td>`;
    return `<tr${k.startsWith("= ") ? ' class="sum"' : ""}><th>${esc(k)}</th>${cells}</tr>`;
  }).join("")}</tbody></table>`;
}
/** 접어 둔 「계산 방법」. */
export const howBox = (h: How | undefined): string => (h?.length ? `<details class="how"><summary>계산 방법</summary>${howTable(h)}</details>` : "");

/** 표를 감싼 [data-how] 안에 두는, 근거 서랍(proof.ts)만 읽는 계산 방법. 화면에는 보이지 않는다. */
export const howSrc = (h: How): string => `<template class="how-src">${howTable(h)}</template>`;

/** 한 줄로 읽기 좋은 길이. 넘으면 say 가 「 · 」에서도 나눈다. */
export const LINE_MAX = 90;
const shown = (t: string, html: boolean) => (html ? t.replace(/<[^>]*>/g, "").replace(/&#?\w+;/g, "?") : t).trim();
/** 괄호·태그 안이 아닌 자리에서만 나눈다. sep 은 버릴 글(빈칸이나 「 · 」)을 찾는 식. */
function cutAt(t: string, sep: RegExp, html: boolean, inParen = false): string[] {
  const out: string[] = [];
  let from = 0, at = 0, paren = 0, tag = 0;
  for (const m of t.matchAll(sep)) {
    for (; at < m.index; at++) {
      const c = t[at]!;
      if (html && c === "<") {
        const end = t.indexOf(">", at);
        if (end < 0) break;
        const name = t.slice(at, end + 1);
        if (/^<\//.test(name)) tag = Math.max(0, tag - 1); else if (!/^<(br|input|img|wbr)\b|\/>$/.test(name)) tag++;
        at = end;
      } else if (c === "(") paren++; else if (c === ")") paren = Math.max(0, paren - 1);
    }
    if ((paren && !inParen) || tag || at > m.index) continue;   // at 이 앞서 있으면 태그 속성 안
    out.push(t.slice(from, m.index));
    from = m.index + m[0].length;
  }
  return [...out, t.slice(from)].map((l) => l.trim()).filter(Boolean);
}
/** 문장 끝, 할 일을 가리키는 「→」 앞(통장 이름 사이의 「가 → 나」는 앞이 괄호나 풀이로 끝나지 않아 나누지 않는다). 그래도 길면 「 · 」. */
const lines = (t: string, html: boolean): string[] => cutAt(t, /\n/g, html, true).flatMap((l) => cutAt(l, /(?<=[가-힣)」]\.(?:<\/\w+>)*)\s+|(?<=[음함됨임름김짐남림)])\s+(?=→ )/g, html)).flatMap((l) => {
  if (shown(l, html).length <= LINE_MAX) return [l];
  const parts = cutAt(l, / · /g, html);
  return shown(l, html).length / parts.length < 15 ? [l] : parts;   // 「1월 · 2월 · …」 같은 짧은 낱말 목록은 그대로
});
export const sayLines = (t: string): string[] => lines(t, false);
/** 문장 여럿을 만드는 쪽에서 줄로 이어 넘긴다(해당하지 않는 것은 빈칸으로 두면 빠진다). 빈칸으로 이으면 그리는 쪽이 문장 끝을 짐작해야 하므로 여기서만 잇는다(how.guard.test.ts 가 막는다). */
export const linesOf = (...xs: (string | false | 0 | null | undefined)[]): string => xs.filter(Boolean).join("\n");
/** 통째로도 이보다 짧으면 나누지 않는다(이미 한눈에 읽히는 글). */
export const WHOLE = 60;
const stack = (ls: readonly string[]): string => (ls.length > 1 ? `<span class="say">${ls.map((l) => `<span>${l}</span>`).join(" ")}</span>` : ls[0] ?? "");
/** 문장만으로 된 짧은 글은 한 줄에 둔다(표 줄이 까닭 때문에 두 배로 높아지지 않게). */
const brief = (ls: readonly string[], html: boolean): boolean => ls.every((l) => /[.?)]$/.test(shown(l, html))) && shown(ls.join(" "), html).length <= WHOLE;
/** 이어 쓴 글(문장 하나면 그대로, 여럿이면 문장마다 한 줄). 셈이나 뜻풀이는 howTable 로. */
export const say = (t: string | readonly string[]): string => {
  const ls = (typeof t === "string" ? t.split("\n") : t).filter(Boolean);
  return ls.length === 1 && ls[0]!.length <= WHOLE ? esc(ls[0]!) : brief(ls, false) ? esc(ls.join(" ")) : stack(ls.flatMap(sayLines).map(esc));
};
/** 이미 줄로 그린 HTML. */
const drawn = (l: string): boolean => l.includes('class="say"');
/** say 와 같되 이미 만든 HTML(굵은 글·링크·단추가 든 문장). 값은 부르는 쪽이 이스케이프해 둔다. */
export const sayHtml = (h: string | readonly string[]): string => {
  const ls = (typeof h === "string" ? [h] : h).filter(Boolean);
  if (ls.some(drawn)) return ls.length === 1 ? ls[0]! : stack(ls.flatMap((l) => (drawn(l) ? [l] : lines(l, true))));
  return (ls.length === 1 && shown(ls[0]!, true).length <= WHOLE) || brief(ls, true) ? ls.join(" ") : stack(ls.flatMap((l) => lines(l, true)));
};
/** 까닭 칸 한 곳: 확인할 것(굵게)을 먼저, 달라진 까닭을 그 뒤에. 둘을 더해 길면 확인할 것부터 문장마다 한 줄. */
export const askWhy = (ask: string, why: string | readonly string[] = ""): string => {
  const a = ask.split("\n").filter(Boolean), w = (typeof why === "string" ? why.split("\n") : why).filter(Boolean);
  if (!a.length || !w.length || [...a, ...w].join(" ").length <= WHOLE) return [a.length ? `<b>${say(a)}</b>` : "", say(w)].filter(Boolean).join(" ");
  return stack([...a.flatMap(sayLines).map((l) => `<b>${esc(l)}</b>`), ...w.flatMap(sayLines).map(esc)]);
};

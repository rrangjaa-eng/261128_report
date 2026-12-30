// 경영관리 보고의 근거 묶음을 그리는 도구 한 벌(mgmtDocs.ts·extraBasis.ts 가 함께 씀).
// 묶음의 내용은 여기 없다: 어떤 숫자를 어떤 줄로 보일지는 두 파일에서 정한다.
import { howTable, sayHtml, type How } from "../calc/how";
import { editId, type EditKind } from "./edits";
import { grid, item, KO, sub } from "./docs";
import { collectFigures, esc, record, type Figure } from "./format";
import type { ReportModel, Won } from "./model";

/** 괘선 표(금액 단위 「원」은 문서 정보에 한 번). 줄마다 같은 회색 보조 글 「자금계획(원 전표 없음)」이 3줄 이상이면 표 아래 ※ 한 줄로. */
const NO_SRC = `<span class="sub">자금계획(원 전표 없음)</span>`;
export const g = (cols: string[], rows: string[], foot = "") => {
  const same = rows.filter((r) => r.includes(NO_SRC)).length >= 3;
  const rs = same ? rows.map((r) => r.replace(NO_SRC, "")) : rows;
  return grid(cols, rs.length ? rs : [`<tr><td class="c" colspan="${cols.length}">없음</td></tr>`], foot) + (same ? `<p class="remark">※ 거래처 근거: 자금계획(원 전표 없음).</p>` : "");
};
/** 고친 칸 표시(인쇄에도 나옴: 근거 문서는 원자료와 다른 줄을 밝힌다). */
export const edMark = (m: ReportModel, kind: EditKind, key: string | null | undefined, ...fields: string[]) =>
  key && fields.some((f) => m.edited?.has(editId(kind, key, f))) ? ` <span class="mg-ed">(고침)</span>` : "";
export const sumOf = (xs: { amount: Won }[]) => xs.reduce((a, x) => a + x.amount, 0);


// ───────── 근거 묶음(사용자 2026-12-17) ─────────
// 대표 보고 숫자마다 근거를 「묶음」 하나(번호 1-가 …)로 낸다. 묶음은 문서 안 자리(id="mgb-…"), 대조 숫자(refs), 한 줄 요약(sum),
// 화면에만 보이는 설명(say·asks, .no-print 라 인쇄에 안 나옴), 줄 하나만 골라 인쇄할 건별 줄(rows)을 갖는다.
// 목차·고른 것만 인쇄(mgmtPick·reportPage)는 이 목록만 쓴다. 근거 숫자는 아래 표를 그리며 낸 그 값이라 다시 계산하지 않는다.

export interface BasisRow { key: string; label: string; amount: Won }
export interface Basis {
  /** 이 묶음의 본문(현황 확인표에서 서랍에 보일 때). */
  html: string;
  id: string; no: string; item: string; title: string; refs: string[]; sum: string; say: string; asks: [string, string][]; rows: BasisRow[];
}
export interface BasisText { sum: string; say: string; asks?: [string, string][] }

let built: Basis[] | null = null;   // collectBases() 안에서만 모은다
let curItem = { no: 0, title: "" };
let cur: Basis | null = null;

/** 설명 글의 읽기 쉬운 금액: 4억 4,770만원 · 0원. */
export const plain = (h: string) => h.replace(/<[^>]+>/g, "").replace(/\s+/g, " ").trim();
export const ask = (q: string, a: string): [string, string] => [q, a];

/** 항목(1. 2. …). 안의 묶음 번호(1-가)는 이 항목 번호를 쓴다. */
export function itm(no: number, title: string, body: () => string): string {
  curItem = { no, title };
  return item(no, title, body());
}

/** 근거 묶음 하나. body 안의 대조 숫자(fig)가 refs, pick() 줄이 rows. 설명(text)은 body 를 그린 뒤 그 합계·건수로 만든다. */
export function basis(idx: number, id: string, title: string, body: () => string, text: (b: Basis) => BasisText): string {
  const b: Basis = { id, no: `${curItem.no}-${KO[idx]}`, item: `${curItem.no}. ${plain(curItem.title)}`, title: plain(title), refs: [], html: "", sum: "", say: "", asks: [], rows: [] };
  const up = cur;
  cur = b;
  let out: string;
  try {
    const r = collectFigures(body);
    out = r.out;
    for (const f of r.figs) record(f.ref, f.value);   // 문서 전체 대조에도 그대로
    b.refs = [...new Set(r.figs.map((f) => f.ref))];
  } finally { cur = up; }
  Object.assign(b, { asks: [], ...text(b) });
  built?.push(b);
  const asks = b.asks.length ? `<dl class="mg-asks">${b.asks.map(([q, a]) => `<dt>물으시면 「${q}」</dt><dd>${sayHtml(a)}</dd>`).join("")}</dl>` : "";
  b.html = `<aside class="mg-say no-print"><p class="mg-say-h">대표님께 이렇게 설명</p><p>${sayHtml(b.say)}</p>${asks}</aside>${out}`;
  return `<section class="mg-basis" id="mgb-${id}" data-basis="${id}">${sub(idx, title, b.html)}</section>`;
}
/** 근거 묶음 하나만(현황 확인표 행 → 오른쪽 서랍). 문서에 그린 그대로. */
export function basisHtml(doc: { bases: Basis[] }, id: string): { title: string; html: string } | null {
  const b = doc.bases.find((x) => x.id === id);
  return b ? { title: b.title, html: b.html } : null;
}

/** 건별 줄 하나를 골라 인쇄할 수 있게(<tr 뒤에 붙인다). 열쇠 = 묶음 id + 줄 열쇠(코드). */
export function pick(key: string, label: string, amount: Won): string {
  if (!cur) return "";
  const k = `${cur.id}:${key}`;
  cur.rows.push({ key: k, label: plain(label), amount });
  return ` data-pick="${esc(k)}"`;
}

/** 표 밑 풀이. 이 문서는 본인이 보므로 긴 것은 문장마다 한 줄. */
export const remark = (s: string): string => `<p class="remark">${sayHtml(`※ ${s}`)}</p>`;
/** 건별 줄의 계산 방법: 좁은 칸에 끼지 않게 그 줄 바로 아래 온 너비 줄에 둔다. 고른 것만 인쇄할 때는 앞 줄을 따른다(CSS .mg-how). */
export const howLine = (h: How | undefined, cols: number): string => (h?.length ? `<tr class="mg-how"><td colspan="${cols}">${howTable(h)}</td></tr>` : "");

export const biggest = <T extends { amount: Won }>(xs: T[]) => xs.reduce<T | undefined>((a, x) => (!a || x.amount > a.amount ? x : a), undefined);

/** 문서 본문을 그리면서 그 안의 근거 묶음과 대조 숫자를 모은다. */
export function collectBases(body: () => string): { out: string; figs: Figure[]; bases: Basis[] } {
  const bases: Basis[] = [], up = built;
  built = bases;
  try { return { ...collectFigures(body), bases }; } finally { built = up; }
}

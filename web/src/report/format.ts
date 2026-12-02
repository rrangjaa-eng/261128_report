// 보고 화면 공통 표기: 금액은 원 단위 쉼표, 날짜는 "12월 4일(금)".
import type { Won } from "./model";

export const esc = (s: string) => s.replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]!);

export const won = (n: Won) => (Math.round(n) < 0 ? "−" : "") + Math.abs(Math.round(n)).toLocaleString("ko-KR");   // −0.4 → 「0」(「−0」 안 씀)

const DOW = ["일", "월", "화", "수", "목", "금", "토"];
const dow = (d: string) => DOW[new Date(Date.UTC(+d.slice(0, 4), +d.slice(5, 7) - 1, +d.slice(8, 10))).getUTCDay()];
/** "12월 4일(금)" */
export const day = (d: string) => `${+d.slice(5, 7)}월 ${+d.slice(8, 10)}일(${dow(d)})`;
/** "12/4" — 표 안 짧은 날짜 */
export const md = (d: string) => `${+d.slice(5, 7)}/${+d.slice(8, 10)}`;
/** "11월", 해가 다르면 "2027년 1월" */
export const month = (m: string, baseYear?: string) => (baseYear && m.slice(0, 4) !== baseYear ? `${m.slice(0, 4)}년 ` : "") + `${+m.slice(5, 7)}월`;
export const pct = (r: number | null) => (r == null ? "–" : `${r.toFixed(1)}%`);
export const ratio = (a: Won, b: Won) => (b ? Math.round((a / b) * 100) : 0);

/** 대표·팀장 보고의 숫자·글자: 누르면 본인 화면의 그 항목(ref)으로 간다. 인쇄하면 보통 글자. */
export const ref = (r: string, html: string) => `<a class="ref" href="#own/${esc(r)}">${html}</a>`;

/** 그린 보고의 누르는 숫자(항목, 원 단위 값)를 모은다. 경영관리 보고가 대표 보고와 같은 숫자인지 대조할 때 쓴다. */
export interface Figure { ref: string; value: Won }
let sink: Figure[] | null = null;
export const record = (r: string, n: Won) => { sink?.push({ ref: r, value: n }); };
export function collectFigures<T>(draw: () => T): { out: T; figs: Figure[] } {
  const prev = sink, figs: Figure[] = [];
  sink = figs;
  try { return { out: draw(), figs }; } finally { sink = prev; }
}
export const fig = (r: string, n: Won) => (record(r, n), ref(r, won(n)));

export const PENDING = `<span class="pending">아직 다 안 들어옴</span>`;

/** 대표 보고용 읽기 쉬운 금액: 4억 4,770만 · 8,410만 · 0. 만 원 아래는 반올림(1만 원 미만은 원 그대로). */
export const eok = (n: Won) => {
  const a = Math.abs(n), s = n < 0 ? "−" : "";
  if (a > 0 && a < 1e4) return `${s}${won(a)}원`;
  const r = Math.round(a / 1e4), e = Math.floor(r / 1e4), m = r % 1e4;
  if (!e && !m) return "0";
  return s + [e ? `${e.toLocaleString("ko-KR")}억` : "", m ? `${m.toLocaleString("ko-KR")}만` : ""].filter(Boolean).join(" ");
};
export const figE = (r: string, n: Won) => (record(r, n), ref(r, eok(n)));
/** 점검 항목 한 줄의 주소 열쇠(#own/chk-…). 제목에서 글자·숫자만 남긴다(주소에 그대로 넣을 수 있게). */
export const chkRef = (title: string) => "chk-" + title.replace(/[^\p{L}\p{N}]+/gu, "-").replace(/^-+|-+$/g, "");

// 보고 화면 공통 표기: 금액은 원 단위 쉼표, 날짜는 "12월 4일(금)".
import type { Won } from "./model";

export const esc = (s: string) => s.replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]!);

export const won = (n: Won) => (n < 0 ? "−" : "") + Math.abs(Math.round(n)).toLocaleString("ko-KR");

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
export const fig = (r: string, n: Won) => ref(r, won(n));

export const PENDING = `<span class="pending">아직 다 안 들어옴</span>`;

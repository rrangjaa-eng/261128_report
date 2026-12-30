// 보고 화면 공통 표기: 금액은 원 단위 쉼표, 날짜는 "12월 4일(금)".
import { mdKo } from "../calc/util";
import { escapeHtml as esc, unescapeHtml } from "../escape";
import type { Won } from "./model";
import { amt, eok, signedPctPt, wonT } from "../calc/money";

export { esc };
const DOW = ["일", "월", "화", "수", "목", "금", "토"];
/** "금" */
export const dowOf = (d: string) => DOW[new Date(Date.UTC(+d.slice(0, 4), +d.slice(5, 7) - 1, +d.slice(8, 10))).getUTCDay()];
/** "12월 4일(금)" */
export const day = (d: string) => `${mdKo(d)}(${dowOf(d)})`;
/** "12월 4일 금요일" — 현황 머리(오늘·보고 날) */
export const dayLong = (d: string) => `${mdKo(d)} ${dowOf(d)}요일`;
/** 결재 문서 번호 「머리-YYMMDD-종류」(대표 보고 재무-, 업무 보고 업무-). */
export const docNo = (head: string, date: string, kind: string) => `${head}-${date.replace(/-/g, "").slice(2, 8)}-${kind}`;
/** "12/4" — 표 안 짧은 날짜 */
export { mdSlash as md } from "../calc/util";
/** "11월", 해가 다르면 "2027년 1월" */
export const month = (m: string, baseYear?: string) => (baseYear && m.slice(0, 4) !== baseYear ? `${m.slice(0, 4)}년 ` : "") + `${+m.slice(5, 7)}월`;

/** 대표·팀장 보고의 숫자·글자: 누르면 본인 화면의 그 항목(ref)으로 간다. 인쇄하면 보통 글자. */
export const ref = (r: string, html: string) => `<a class="ref" href="#own/${esc(r)}">${html}</a>`;
/** 근거 화면 글에 있는 항목(id="r-…")들. 한 번만 훑는다. 화면과 점검이 함께 쓴다. */
export const refsIn = (html: string) => new Set([...html.matchAll(/ id="r-([^"]+)"/g)].map((x) => unescapeHtml(x[1]!)));

/** 그린 보고의 누르는 숫자(항목, 원 단위 값)를 모은다. 경영관리 보고가 대표 보고와 같은 숫자인지 대조할 때 쓴다. */
export interface Figure { ref: string; value: Won }
let sink: Figure[] | null = null;
export const record = (r: string, n: Won) => { sink?.push({ ref: r, value: n }); };
export function collectFigures<T>(draw: () => T): { out: T; figs: Figure[] } {
  const prev = sink, figs: Figure[] = [];
  sink = figs;
  try { return { out: draw(), figs }; } finally { sink = prev; }
}
export const fig = (r: string, n: Won) => (record(r, n), ref(r, amt(n)));

/** 목표 수익률 대비: 「+1.2% 달성」·「<b>−1.2% 미달</b>」(차이는 % 단위). 대표 보고·본인 화면이 함께 쓴다. */
export const rateGap = (gap: number | null) => (gap == null ? "—" : gap >= 0 ? `${signedPctPt(gap)} 달성` : `<b>${signedPctPt(gap)} 미달</b>`);

export const PENDING = `<span class="pending">아직 다 안 입금</span>`;

export const figE = (r: string, n: Won) => (record(r, n), ref(r, eok(n)));
/** 근거가 경영관리 보고의 묶음(data-basis)에 있는 숫자(ref 앞 토막이 묶음 id: 「x-usable.out」 → x-usable). 누르면 그 묶음이 서랍에 열린다(main.ts). 주소는 보고 종류를 아는 화면이 채운다(reportPage.ts). text: 빼는 금액·증감처럼 값과 다르게 적을 글. */
export const figB = (r: string, n: Won, text = eok(n)) => (record(r, n), `<a class="ref" href="#mgmt" data-basis="${esc(r.split(".")[0]!)}">${text}</a>`);
/** 근거 묶음 링크(figB)를 지금 보는 보고의 종류·기간으로 잇는다. 보관한 보고는 기간 없이 남은 링크를 그 보고의 기간으로 다시 잇는다. */
export const basisHref = (html: string, screen: string, arg: string) => html.replace(/href="#mgmt(?:\/[a-z]+)?" data-basis/g, `href="#mgmt/${screen}${arg ? `/${encodeURIComponent(arg)}` : ""}" data-basis`);
/** 글 속 근거 숫자: 「98,000원」(뒤에 원을 손으로 붙이지 않음). */
export const figT = (r: string, n: Won) => (record(r, n), ref(r, wonT(n)));
/** 「확인할 것」의 ref 가 자금 이야기인지(미수 ar 는 화면마다 따로 부르므로 뺌). 할 일(today.ts)과 본인 확인표(views.ts)의 분야 이름이 함께 쓴다. */
export const isCashRef = (ref: string) => /^(mincash|fw-|flow-|req|ap|pay|acct)/.test(ref);
/** 점검 항목 한 줄의 주소 열쇠(#own/chk-…). 제목에서 글자·숫자만 남긴다(주소에 그대로 넣을 수 있게). */
export const chkRef = (title: string) => "chk-" + title.replace(/[^\p{L}\p{N}]+/gu, "-").replace(/^-+|-+$/g, "");

/** 달마다 표의 칸: 고른 달(open, 1~12)이 든 분기는 달별로, 나머지는 분기로 묶는다. open 이 null 이면 모두 분기로. head 는 줄이 있는 달까지, q 는 몇째 분기(0~3). 월별 손익·비용표가 함께 쓴다. */
export function byQuarter<T>(xs: readonly T[], monthOf: (x: T) => number, open: number | null): { head: string; q: number; items: T[]; one: boolean }[] {
  const q = (m: number) => Math.floor((m - 1) / 3), at = open === null ? -1 : q(open);
  return [0, 1, 2, 3].flatMap<{ head: string; q: number; items: T[]; one: boolean }>((i) => {
    const mine = xs.filter((x) => q(monthOf(x)) === i), a = mine.length ? monthOf(mine[0]!) : 0, z = mine.length ? monthOf(mine.at(-1)!) : 0;
    return !mine.length ? [] : i === at ? mine.map((x) => ({ head: `${monthOf(x)}월`, q: i, items: [x], one: true })) : [{ head: a === z ? `${a}월` : `${a}~${z}월`, q: i, items: mine, one: false }];
  });
}

// 장부 전표 입력·지급요청 승인처럼 건수로 받는 일을 일지와 짝짓는 한 곳(업무 보고 첫 장 rolepage.ts 가 쓴다).
// 같은 일을 두 번 세지 않게, 초안을 넣거나 근거로 붙인 일지에는 그 초안의 종류·날짜로 장부 건수를 나눠 주고 남은 건수만 따로 센다.
import { cnt } from "../calc/money";
import type { Work } from "./draft";
import { draftDate, draftKind, isDraftOf, type DraftKind } from "./drafts";
import type { Entry } from "./model";
import type { WorkType } from "./worktype";

export const KIND_TYPE: Record<DraftKind, WorkType> = { 전표: "전표 입력·장부 정리", "관리팀 승인": "지급요청 확인·지급", "대표 승인": "지급요청 확인·지급" };
export const KINDS = Object.keys(KIND_TYPE) as DraftKind[];
export const batchText = (k: DraftKind, n: number) => (k === "전표" ? `전표 ${cnt(n)}건 입력` : k === "관리팀 승인" ? `지급요청서 ${cnt(n)}건 관리팀 승인` : `지급요청서 ${cnt(n)}건 대표 승인 처리`);
/** 자료에서 센 건수: 종류마다 날짜별. */
export type Extra = Partial<Record<DraftKind, Record<string, number>>>;
/** left = 어느 일지에도 짝이 없는 날짜별 건수, of = 일지마다 이 기간 자료와 짝지은 건수(다른 기간에 처리한 몫은 그 기간에서 센다). */
export interface Batch { left: Map<string, number>; of: Map<string, number> }

export function batchOf(kind: DraftKind, days: Record<string, number> | undefined, entries: Entry[], start: string, end: string, hidden: (id: string) => boolean): Batch {
  const left = new Map(Object.entries(days ?? {})), of = new Map<string, number>();
  const links = entries.flatMap((e) => (e.drafts ?? []).filter((d) => draftKind(d.id) === kind).map((d) => ({ id: e.id, n: d.n, date: draftDate(d.id) }))).filter((l) => l.date >= start && l.date <= end);
  // 보고서에 남은 일지가 먼저 가져간다. 뺀 일지가 가져간 건수는 보고서에서도 빠진다.
  for (const l of links.sort((a, b) => Number(hidden(a.id)) - Number(hidden(b.id)))) {
    const n = !days ? l.n : Math.min(l.n, left.get(l.date) ?? 0);
    of.set(l.id, (of.get(l.id) ?? 0) + n);
    if (days) left.set(l.date, (left.get(l.date) ?? 0) - n);
  }
  return { left: new Map([...left].filter(([, n]) => n > 0)), of };
}
/** 그날 전표의 입력 시각(시각 순서, 모르면 빈 글)을 일지마다 제 몫으로 나눈다. 초안은 전표를 시각 순서로 건네므로(drafts.ts draftsOf)
 *  넣은 초안은 일지 번호 끝의 시작 순번부터, 근거로 붙인 것은 남은 앞자리부터. left = 어느 일지에도 짝이 없는 전표의 시각. */
export function voucherTimes(sorted: string[], entries: Entry[], day: string): { left: string[]; of: Map<string, string[]> } {
  const free = sorted.map(() => true), of = new Map<string, string[]>(), made = `d-전표-${day}-`;
  const links = entries.flatMap((e) => (e.drafts ?? []).filter((d) => draftKind(d.id) === "전표" && draftDate(d.id) === day)
    .map((d) => ({ id: e.id, n: d.n, from: d.made && e.id.startsWith(made) ? +e.id.slice(made.length) || 0 : null })));
  for (const l of links.sort((a, b) => Number(a.from === null) - Number(b.from === null)))
    for (let i = l.from ?? 0, n = l.n; n > 0 && i < free.length; i++) if (free[i]) { free[i] = false; n--; of.set(l.id, [...(of.get(l.id) ?? []), sorted[i]!]); }
  return { left: sorted.filter((_, i) => free[i]), of };
}
/** 초안을 넣기만 한 업무(이어진 일도 사안도 아님, 이 기간에 처리한 것)면 그 종류: 같은 종류끼리 업무 한 건으로 묶는다. 그 밖의 일지는 저마다 한 업무. */
export const pureKind = (w: Work, going: boolean, start: string, end: string): DraftKind | undefined =>
  going || w.case || w.before.length || w.bare.length || !w.entries.length ? undefined : KINDS.find((k) => w.entries.every((e) => isDraftOf(e, k) && e.drafts!.every((d) => draftDate(d.id) >= start && draftDate(d.id) <= end)));

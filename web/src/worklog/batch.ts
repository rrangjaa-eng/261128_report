// 장부 전표 입력·지급요청 승인처럼 건수로 받는 일을 일지와 짝짓는 한 곳(업무 보고 첫 장 rolepage.ts 가 쓴다).
// 같은 일을 두 번 세지 않게, 초안을 넣거나 근거로 붙인 일지에는 그 초안의 종류·날짜로 장부 건수를 나눠 주고 남은 건수만 따로 센다.
import { cnt } from "../calc/money";
import type { Work } from "./draft";
import { draftDate, draftKind, isDraftOf, type DraftKind } from "./drafts";
import type { Entry } from "./model";
import type { WorkType } from "./worktype";

export const KIND_TYPE: Record<DraftKind, WorkType> = { 전표: "전표 입력·장부 정리", "자금계획 등록": "자금계획·대표 보고", "관리팀 승인": "지급요청 확인·지급", "대표 승인": "지급요청 확인·지급", "프로젝트 수익 확인": "프로젝트 수익 확인" };
export const KINDS = Object.keys(KIND_TYPE) as DraftKind[];
const TEXT: Record<DraftKind, (n: number) => string> = {
  전표: (n) => `전표 ${cnt(n)}건 입력`, "자금계획 등록": (n) => `자금계획 ${cnt(n)}건 등록`, "관리팀 승인": (n) => `지급요청서 ${cnt(n)}건 관리팀 승인`,
  "대표 승인": (n) => `지급요청서 ${cnt(n)}건 대표 승인 처리`, "프로젝트 수익 확인": (n) => `프로젝트 ${cnt(n)}건 인트라넷 수익 확인`,
};
/** 자료에서 만든 업무의 정해진 처리 방법(업무 보고 「어떻게」). 직접 적은 처리 내용이 있으면 그것을 쓴다. */
export const BATCH_HOW: Record<DraftKind, string> = {
  전표: "회계 프로그램에 전표 입력", "자금계획 등록": "회계 프로그램에 입금·지급 예정일 등록", "관리팀 승인": "지급요청 내용 확인 후 승인",
  "대표 승인": "출금 완료 확인 후 승인 처리", "프로젝트 수익 확인": "견적금액·실행가·수익률 확인 후 승인",
};
export const batchText = (k: DraftKind, n: number) => TEXT[k](n);
/** 자료에서 센 것(자금계획 등록은 넣은 것만 세므로 여기 없음, 사용자 2026-12-28): 종류마다 날짜별 건수, 하나하나 구분되는 것(프로젝트)은 고유번호 목록. */
export type Extra = Partial<Record<DraftKind, Record<string, number | string[]>>>;
/** left = 어느 일지에도 짝이 없는 날짜별 건수, of = 일지마다 이 기간 자료와 짝지은 날짜별 건수(다른 기간에 처리한 몫은 그 기간에서 센다). */
export interface Batch { left: Map<string, number>; of: Map<string, Map<string, number>> }
/** 그 일지에 짝지은 건수의 합. */
export const matched = (b: Batch, id: string) => [...(b.of.get(id)?.values() ?? [])].reduce((n, x) => n + x, 0);

/** 일지에 넣은 것만 세는 종류(자료에서 따로 세지 않음). 일지의 날짜를 고치면 고친 날에 센다. 나머지는 자료의 날(초안의 날짜)에 센다. */
const ENTRY_ONLY: DraftKind[] = ["자금계획 등록", "대표 승인"];
const countDay = (e: Entry, link: string) => (ENTRY_ONLY.includes(draftKind(link)) ? e.date : draftDate(link));

export function batchOf(kind: DraftKind, days: Record<string, number | string[]> | undefined, entries: Entry[], start: string, end: string, hidden: (id: string) => boolean): Batch {
  const left = new Map(Object.entries(days ?? {}).map(([d, x]) => [d, typeof x === "number" ? x : x.length]));
  // 고유번호를 아는 날: 일지가 가져간 바로 그 프로젝트만 센다(뺀 일지의 것이 다른 일지의 몫으로 되살아나지 않게).
  const open = new Map(Object.entries(days ?? {}).flatMap(([d, x]) => (typeof x === "number" ? [] : [[d, new Set(x)] as const])));
  const of: Batch["of"] = new Map();
  const links = entries.flatMap((e) => (e.drafts ?? []).filter((d) => draftKind(d.id) === kind).map((d) => ({ id: e.id, n: d.n, keys: d.keys, date: countDay(e, d.id) }))).filter((l) => l.date >= start && l.date <= end);
  const seen = new Set<string>();   // 자료가 없을 때: 두 기기에서 따로 넣은 같은 고유번호는 한 번만
  // 보고서에 남은 일지가 먼저 가져간다. 뺀 일지가 가져간 건수는 보고서에서도 빠진다.
  for (const l of links.sort((a, b) => Number(hidden(a.id)) - Number(hidden(b.id)))) {
    const now = open.get(l.date), n = !days ? (l.keys ? l.keys.filter((k) => !seen.has(k) && seen.add(k)).length : l.n) : now && l.keys ? l.keys.filter((k) => now.delete(k)).length : Math.min(l.n, left.get(l.date) ?? 0);
    const mine = of.get(l.id) ?? new Map<string, number>();
    if (n) of.set(l.id, mine.set(l.date, (mine.get(l.date) ?? 0) + n));
    if (days) left.set(l.date, (left.get(l.date) ?? 0) - n);
  }
  return { left: new Map([...left].filter(([, n]) => n > 0)), of };
}
/** 초안을 넣기만 한 업무(이어진 일이 아님, 이 기간에 처리한 것)면 그 종류: 같은 종류끼리 업무 한 건으로 묶는다. 그 밖의 일지는 저마다 한 업무. */
export const pureKind = (w: Work, going: boolean, start: string, end: string): DraftKind | undefined =>
  going || w.before.length || w.bare.length || !w.entries.length ? undefined : KINDS.find((k) => w.entries.every((e) => isDraftOf(e, k) && e.drafts!.every((d) => countDay(e, d.id) >= start && countDay(e, d.id) <= end)));

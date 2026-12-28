// 프로젝트별 인트라넷 수익 확인(사용자 2026-12-26 「관리팀승인이 진행된 건은 내가 프로젝트별 인트라넷 수익이 맞는지 전부 확인했다는 뜻」).
// 기준: 인트라넷 프로젝트 목록의 관리팀 칸이 승인이면 본인이 그 프로젝트의 수익을 확인한 것. 프로젝트는 고유번호(pro_num)로 구분한다.
// 목록에 승인 날짜가 없어, 미승인으로 본 적이 있는 프로젝트를 그 해 목록을 받아 처음 승인으로 본 날(서울)만 업무일지에 남긴다(projSeen).
// 처음 볼 때 이미 승인이던 것은 언제 확인했는지 몰라 「모름」으로 두고 초안을 만들지 않는다(날을 지어내지 않음).
import { isProjectApproved } from "../calc/approval";
import type { RawRow } from "../calc/journal";
import { str } from "../calc/str";
import { listDayOf } from "../calc/yearLists";
import { isDate, type Worklog } from "./model";
import { keepEarlier } from "./payreview";

/** 화면에 보일 원문(업무일지 초안의 근거). */
export interface ProjInfo { no: string; name: string; team: string; quote: string; cost: string; rate: string }
/** 프로젝트 고유번호 → 지금 관리팀 승인인가와 원문, 그 프로젝트가 든 해 목록을 받은 날(서울). */
export type ProjReviews = Map<string, { ok: boolean; info: ProjInfo; day?: string }>;
// 글자 차례가 날 < 「모름」 < 「미승인」이라, 합칠 때(keepEarlier) 아는 날이 이기고 그다음이 「모름」이다.
const UNKNOWN = "모름", WAIT = "미승인";

export function projReviewsFrom(rows: readonly RawRow[], yearAt?: Record<string, string>): ProjReviews {
  const out: ProjReviews = new Map();
  for (const r of rows) {
    const key = str(r.pro_num);
    if (key && !out.has(key)) out.set(key, { ok: isProjectApproved(r.관리팀), day: listDayOf(r, yearAt), info: { no: str(r.번호), name: str(r.행사명), team: str(r.팀), quote: str(r.견적금액), cost: str(r.실행가), rate: str(r.수익률) } });
  }
  return out;
}
/** 받은 목록을 업무일지에 남긴다. 날은 그 프로젝트가 든 목록을 받은 날, 모르면 seenDay(둘 다 없으면 남기지 않음). 바뀐 것이 없으면 같은 객체. */
export function recordProjReviews(wl: Worklog, p: ProjReviews, seenDay?: string): Worklog {
  const had = wl.projSeen ?? {}, add: Record<string, string> = {};
  for (const [key, { ok, day = seenDay }] of p) {
    if (!(key in had)) add[key] = ok ? UNKNOWN : WAIT;
    else if (ok && day && had[key] === WAIT) add[key] = day;
  }
  return Object.keys(add).length ? { ...wl, projSeen: { ...had, ...add } } : wl;
}
/** 지금도 승인이고 확인한 날을 아는 프로젝트: [고유번호, 날]. 업무 보고의 건수와 업무일지 초안이 함께 쓴다. */
export const seenProjects = (p: ProjReviews, seen: Record<string, string> | undefined): [string, string][] =>
  Object.entries(seen ?? {}).filter(([k, d]) => isDate(d) && p.get(k)?.ok);
/** 날 → 그날 확인한 프로젝트의 고유번호(업무 보고 기간 안만). */
export function projectsByDay(p: ProjReviews, seen: Record<string, string> | undefined, inP: (d: string) => boolean): Record<string, string[]> {
  const out: Record<string, string[]> = {};
  for (const [k, d] of seenProjects(p, seen)) if (inP(d)) (out[d] ??= []).push(k);
  return out;
}
/** 지난 백업에서 찾은 날(고유번호 → 날)을 채운다. 이미 아는 이른 날은 그대로, 바뀔 것이 없으면 같은 객체. */
export function keepKnownDays(wl: Worklog, known: Record<string, string>): Worklog {
  const next = { ...(wl.projSeen ?? {}) };
  for (const [k, d] of Object.entries(known)) keepEarlier(next, k, d);
  return Object.entries(next).some(([k, d]) => wl.projSeen?.[k] !== d) ? { ...wl, projSeen: next } : wl;
}

/** 프로젝트 목록을 마지막으로 받은 날. 모르면 null. */
export const projectsGot = (p: ProjReviews): string | null => [...p.values()].map((x) => x.day ?? "").sort().at(-1) || null;

let current: ProjReviews | null = null;
export const setProjReviews = (p: ProjReviews | null) => { current = p; };
export const getProjReviews = () => current;

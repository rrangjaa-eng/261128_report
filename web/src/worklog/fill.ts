// 내려받은 백업의 업무일지로 채우기(사용자 카드 2026-12-29 「업무일지도 담기」): 지금 일지에 없는 것만 더한다. 지금 있는 글과 지운 표시는 그대로 둔다.
import { isObj } from "../../../server/worklog.mjs";
import type { Worklog } from "./model";
import { mergeWorklog } from "./store";

/** 목록의 한 줄을 알아보는 값: 번호, 없으면 받은 시각, 글자면 그 글자. */
const idOf = (x: unknown): unknown => (isObj(x) ? x.id ?? x.at : x);

/** added = 새로 들어온 일지·할 일·업무 보고 수(지운 표시는 세지 않음). 채울 것이 없으면 wl 은 now 그대로다. */
export function fillWorklog(now: Worklog, backup: Worklog): { wl: Worklog; added: number } {
  const have = now as unknown as Record<string, unknown>, extra: Record<string, unknown> = {};
  let any = false;
  for (const [k, v] of Object.entries(backup)) {
    const cur = have[k];
    if (Array.isArray(v)) {
      const ids = new Set((Array.isArray(cur) ? cur : []).map(idOf)), more = v.filter((x) => !ids.has(idOf(x)));
      extra[k] = more; any ||= more.length > 0;
    } else if (isObj(v)) {
      const more = Object.entries(v).filter(([key]) => !isObj(cur) || !Object.hasOwn(cur, key));
      if (more.length) { extra[k] = Object.fromEntries(more); any = true; }
    }
  }
  if (!any) return { wl: now, added: 0 };
  const add = { ...extra, version: 1, entries: extra.entries ?? [], cases: [], reports: extra.reports ?? [], todos: extra.todos ?? [] } as unknown as Worklog;
  return { wl: mergeWorklog(now, add), added: [...add.entries, ...add.todos, ...add.reports].filter((x) => !x.deleted).length };
}

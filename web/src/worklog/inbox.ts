// 메일·드라이브 초안(업무일지 2단계, 사용자 2026-12-25 「클로드가 읽어온 걸로 이 시스템이 업무일지로 기록하게」).
// 매일 정한 시각에 Claude 예약 작업이 버킷 worklog/inbox.json 에 업무 한 줄과 링크만 적어 두고(메일 본문·문서 내용은 저장하지 않음),
// 사이트는 그 칸을 읽기만 해서 「확인할 줄」로 보인다. 사용자가 넣은 것만 일지나 할 일이 된다.
// 칸 모양: { version: 1, items: [{ id, from: "메일"|"드라이브", kind: "한 일"|"할 일", at, text, url, due? }] }
//   id = 다시 읽어도 바뀌지 않는 번호(영문·숫자·-·_). 같은 메일에서 두 줄이 나오거나 같은 문서를 다른 날 고쳤으면 번호를 달리한다.
//   kind = 한 번 적은 번호의 종류는 바꾸지 않는다(이미 일지로 넣은 줄이 할 일로 또 생기지 않게).
//   at = 메일을 보낸 시각 / 문서를 마지막으로 고친 시각(시간대까지 적은 ISO). 처리 시각으로 쓰므로 실제 시각만 적는다.
import { isoAddDays, seoulIso } from "../calc/util";
import { isObj } from "../../../server/worklog.mjs";
import { evDismissed, isDate, putIn, putRow, type Source, type Worklog } from "./model";
import type { PickProject } from "./projpick";
import { addEntryLine, addTodoLine } from "./quick";

const DAYS = 30, TEXT_MAX = 120;
const HOSTS = ["mail.google.com", "drive.google.com", "docs.google.com"];
const FROM = ["메일", "드라이브"] as const, KIND = ["한 일", "할 일"] as const;
const AT = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}(:\d{2}(\.\d+)?)?(Z|[+-]\d{2}:\d{2})$/;
export interface InboxItem extends Source { kind: (typeof KIND)[number]; at: string; date: string; text: string; due?: string }   // date = at 의 서울 날짜
export interface InboxRow { id: string; off: boolean; item: InboxItem }

/** 구글 메일·드라이브 https 주소만. 화면에 링크로 적을 때도 다시 거른다(uiParts srcLink). */
export const link = (v: unknown): string => { try { const u = new URL(String(v)); return u.protocol === "https:" && HOSTS.includes(u.host) ? u.href : ""; } catch { return ""; } };
function itemOf(v: unknown): InboxItem | null {
  if (!isObj(v)) return null;
  const from = FROM.find((x) => x === v.from), kind = KIND.find((x) => x === v.kind), text = typeof v.text === "string" ? v.text.replace(/\s+/g, " ").trim().slice(0, TEXT_MAX) : "";
  if (!from || !kind || !text || typeof v.id !== "string" || !/^[\w-]{1,200}$/.test(v.id) || typeof v.at !== "string" || !AT.test(v.at) || !isDate(v.at.slice(0, 10)) || Number.isNaN(Date.parse(v.at))) return null;
  const at = new Date(v.at).toISOString();   // 저장된 시각은 글자로 견주므로 한 꼴로
  return { id: v.id, from, kind, at, date: seoulIso(at), text, url: link(v.url), ...(isDate(v.due) ? { due: v.due } : {}) };
}
/** 정해진 칸만 꺼낸다. 모양이 어긋난 줄은 빼고, 같은 번호는 앞의 것 하나. */
export function parseInbox(v: unknown): InboxItem[] {
  if (!isObj(v) || v.version !== 1 || !Array.isArray(v.items)) return [];
  const by = new Map<string, InboxItem>();
  for (const x of v.items) { const i = itemOf(x); if (i && !by.has(keyOf(i))) by.set(keyOf(i), i); }
  return [...by.values()];
}
/** 서버에서 읽는다. 칸이 아직 없으면 빈 목록, 못 읽었으면 null. */
export async function readInbox(fetchFn: typeof fetch = fetch): Promise<InboxItem[] | null> {
  try {
    const r = await fetchFn("/api/worklog-inbox", { headers: { accept: "application/json" } });
    return r.ok ? parseInbox((await r.json()).data) : null;
  } catch { return null; }
}

const keyOf = (x: Source) => `${x.from}|${x.id}`;
/** 확인할 줄에 올릴 것: 최근 30일, 최근 것 먼저. 이미 일지나 할 일로 넣은 것은 빼고, 「빼기」한 것은 표시만. */
export function inboxOf(wl: Worklog, items: readonly InboxItem[], today: string): InboxRow[] {
  const from = isoAddDays(today, -(DAYS - 1)), used = new Set([...wl.entries, ...wl.todos].filter((x) => !x.deleted && x.src).map((x) => keyOf(x.src!)));
  return items.filter((x) => x.date >= from && x.date <= today && !used.has(keyOf(x))).sort((a, b) => Date.parse(b.at) - Date.parse(a.at))
    .map((item) => { const id = `초안|${keyOf(item)}`; return { id, off: evDismissed(wl, id), item }; });
}
/** 넣으면 될 일지·할 일 번호(줄에서 정해짐: 두 창에서 넣어도 한 건). */
export const inboxRowId = (x: InboxItem) => `${x.kind === "할 일" ? "t" : "e"}-in-${x.from === "메일" ? "m" : "d"}-${x.id}`;
/** 넣기: 한 일은 그 시각의 일지로, 할 일 후보는 할 일로. 출처(src)는 본인 화면의 링크로만 쓰고 보고에는 싣지 않는다. */
export function takeInbox(wl: Worklog, x: InboxItem, a: { now: string; projects: readonly PickProject[] }): Worklog {
  const id = inboxRowId(x), src: Source = { from: x.from, id: x.id, url: x.url }, { projects, now } = a;
  if (x.kind === "할 일") {
    const next = addTodoLine({ ...wl, todos: wl.todos.filter((t) => t.id !== id) }, x.text, { today: x.date, id, now, projects });
    return { ...next, todos: putIn(wl.todos, { ...next.todos.find((t) => t.id === id)!, ...(x.due ? { due: x.due } : {}), src }) };
  }
  const next = addEntryLine({ ...wl, entries: wl.entries.filter((e) => e.id !== id) }, x.text, { date: x.date, id, now: x.at, projects });
  return putRow({ ...next, entries: wl.entries }, { ...next.entries.find((e) => e.id === id)!, src, updatedAt: now });
}

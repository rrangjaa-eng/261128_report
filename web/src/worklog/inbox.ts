// 메일·드라이브 초안(업무일지 2단계, 사용자 2026-12-25 「클로드가 읽어온 걸로 이 시스템이 업무일지로 기록하게」).
// 매일 정한 시각에 Claude 예약 작업이 버킷 worklog/inbox.json 에 업무 한 줄과 링크만 적어 두고(메일 본문·문서 내용은 저장하지 않음),
// 사이트는 그 칸을 읽기만 해서 「확인할 줄」로 보인다. 사용자가 넣은 것만 일지나 할 일이 된다.
// 칸 모양: { version: 1, items: [{ id, from: "메일"|"드라이브", kind: "한 일"|"할 일", at, text, url, due?, why?, how? }] }
//   why·how = 한 일의 까닭과 처리 방법 한 줄씩. 메일·문서에 적힌 사실만, 없으면 칸을 뺀다(사용자 2026-12-26).
//   id = 다시 읽어도 바뀌지 않는 번호(영문·숫자·-·_). 같은 메일에서 두 줄이 나오거나 같은 문서를 다른 날 고쳤으면 번호를 달리한다.
//   kind = 한 번 적은 번호의 종류는 바꾸지 않는다(이미 일지로 넣은 줄이 할 일로 또 생기지 않게).
//   readAt = 여기까지 다 읽었다는 때(예약 작업만 쓴다). 쓰기는 scripts/worklog-inbox.mjs 한 길(mergeInbox).
//   briefs = 월간·연간 업무 보고의 글 초안(digest.ts). 종류와 첫날마다 하나, 새로 쓰면 바뀐다. 글과 일지 번호만 있고 금액은 없다. src = 쓸 때 본 일지의 지문(briefSource.ts): 일지가 바뀌면 다시 쓴다.
//   projSeen = 프로젝트 고유번호 → 관리팀 승인을 처음 확인한 날. 이 기능 전의 백업에서 찾은 날만 한 번 적었고(공개 저장소에 번호를 두지 않으려고), 사이트가 업무일지에 옮긴다(projreview.ts).
//   at = 메일을 보낸 시각 / 문서를 마지막으로 고친 시각(시간대까지 적은 ISO). 처리 시각으로 쓰므로 실제 시각만 적는다.
import { askServer } from "../askServer";
import { isoAddDays, seoulIso } from "../calc/util";
import { isObj } from "../../../server/worklog.mjs";
import { PRIVATE } from "./private";
import { digestFaults, readDigest, type Digest } from "./digest";
import { evDismissed, isDate, putIn, putRow, srcUrl, type Entry, type Source, type Worklog } from "./model";
import type { PickProject } from "./projpick";
import { runOf, type InboxRun } from "./inboxRun";
import { addEntryLine, addTodoLine } from "./quick";

const DAYS = 30, TEXT_MAX = 120;
const FROM = ["메일", "드라이브"] as const, KIND = ["한 일", "할 일"] as const;
const AT = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}(:\d{2}(\.\d+)?)?(Z|[+-]\d{2}:\d{2})$/;
export interface InboxItem extends Source { kind: (typeof KIND)[number]; at: string; date: string; text: string; due?: string; why?: string; how?: string }   // date = at 의 서울 날짜
export interface InboxRow { id: string; off: boolean; item: InboxItem }

const lineOf = (v: unknown) => (typeof v === "string" ? v.replace(/\s+/g, " ").trim().slice(0, TEXT_MAX) : "");
function itemOf(v: unknown): InboxItem | null {
  if (!isObj(v)) return null;
  const from = FROM.find((x) => x === v.from), kind = KIND.find((x) => x === v.kind), text = lineOf(v.text), why = kind === "한 일" && lineOf(v.why), how = kind === "한 일" && lineOf(v.how);
  if (!from || !kind || !text || typeof v.id !== "string" || !/^[\w-]{1,200}$/.test(v.id) || typeof v.at !== "string" || !AT.test(v.at) || !isDate(v.at.slice(0, 10)) || Number.isNaN(Date.parse(v.at))) return null;
  const at = new Date(v.at).toISOString();   // 저장된 시각은 글자로 견주므로 한 꼴로
  return { id: v.id, from, kind, at, date: seoulIso(at), text, url: srcUrl(v.url), ...(isDate(v.due) ? { due: v.due } : {}), ...(why ? { why } : {}), ...(how ? { how } : {}) };
}
/** 정해진 칸만 꺼낸다. 모양이 어긋난 줄은 빼고, 같은 번호는 앞의 것 하나. */
export function parseInbox(v: unknown): InboxItem[] {
  if (!isObj(v) || v.version !== 1 || !Array.isArray(v.items)) return [];
  const by = new Map<string, InboxItem>();
  for (const x of v.items) { const i = itemOf(x); if (i && !by.has(keyOf(i))) by.set(keyOf(i), i); }
  return [...by.values()];
}
export type Brief = Digest & { src: string };
export interface InboxFile { version: 1; readAt?: string; projSeen?: Record<string, string>; briefs?: Brief[]; items: Omit<InboxItem, "date">[] }   // readAt = 여기까지 다 읽었다는 때(다음 번은 여기부터)
const timeOf = (v: unknown) => (typeof v === "string" && AT.test(v) && !Number.isNaN(Date.parse(v)) ? new Date(v).toISOString() : null);
/** 적어 둔 줄이 정해진 모양 그대로인가(다시 저장해도 바뀌는 칸이 없음). */
const asSaved = (v: unknown) => { const x = itemOf(v); return !!x && isObj(v) && Object.entries(v).every(([k, w]) => (k === "at" ? timeOf(w) === x.at : k !== "date" && x[k as keyof InboxItem] === w)); };
/** 보고 초안인가: 겉모양만 본다. 손대지 않고 그대로 옮기므로, 글자 수 같은 규칙이 바뀌어도 메일 줄 저장이 막히지 않는다. */
const isBrief = (v: unknown) => isObj(v) && (v.kind === "month" || v.kind === "year") && isDate(v.start) && typeof v.at === "string";
const isDays = (v: unknown): v is Record<string, string> => isObj(v) && Object.entries(v).every(([k, d]) => /^\d+$/.test(k) && isDate(d));
const BAD_FILE = "적어 둔 초안 칸의 모양이 다릅니다. 덮어쓰지 않았습니다.";
/** 적어 둔 칸을 하나도 잃지 않고 다시 쓸 수 있나(모르는 모양이 있으면 덮어쓰지 않는다). */
const goodFile = (v: unknown): v is InboxFile => isObj(v) && v.version === 1 && Array.isArray(v.items) && parseInbox(v).length === v.items.length && v.items.every(asSaved)
  && (v.projSeen === undefined || isDays(v.projSeen)) && (v.briefs === undefined || (Array.isArray(v.briefs) && v.briefs.every(isBrief)));
export const firstDay = (today: string) => isoAddDays(today, -(DAYS - 1));
/** 예약 작업의 저장(scripts/worklog-inbox.mjs): 적어 둔 칸에 새 줄을 더한다. 있는 번호는 빈 까닭·방법만 채우고 나머지는 그대로 두며, 화면에 안 보이는 지난 줄은 지운다.
 *  어긋난 줄은 빼고 몇 번째인지 알린다(그때는 readAt 을 옮기지 않아 다음에 다시 읽는다). 적어 둔 칸을 다 읽지 못하면 덮어쓰지 않게 던진다. */
export function mergeInbox(prev: unknown, add: readonly unknown[], a: { now: string; readAt: string }): { file: InboxFile; added: number; same: number; filled: number; expired: number; rejected: number[] } {
  const old = parseInbox(prev), readAt = timeOf(a.readAt);
  if (!goodFile(prev)) throw new Error(BAD_FILE);
  const before = prev.readAt === undefined ? null : timeOf(prev.readAt), past = (x: string | null) => !!x && Date.parse(x) <= Date.parse(a.now);
  if (!past(readAt) || (prev.readAt !== undefined && !past(before))) throw new Error("읽은 때는 시간대까지 적은 지난 시각이어야 합니다.");
  const by = new Map(old.map((x) => [keyOf(x), x])), rejected: number[] = [];
  let added = 0, same = 0, filled = 0;
  add.forEach((v, n) => {
    const x = itemOf(v);
    if (!x || !x.url || !past(x.at) || [x.text, x.why, x.how].some((s) => s && PRIVATE.test(s)) || (isObj(v) && v.due !== undefined && !x.due)) rejected.push(n + 1);
    else if (by.has(keyOf(x))) {
      const was = by.get(keyOf(x))!, why = was.kind === "한 일" && !was.why && x.why, how = was.kind === "한 일" && !was.how && x.how;
      if (why || how) { by.set(keyOf(x), { ...was, ...(why ? { why } : {}), ...(how ? { how } : {}) }); filled++; } else same++;
    }
    else { by.set(keyOf(x), x); added++; }
  });
  const from = firstDay(seoulIso(a.now)), all = [...by.values()], keep = all.filter((x) => x.date >= from);
  const upTo = rejected.length || (before && before > readAt!) ? before : readAt;
  return { file: { version: 1, ...(upTo ? { readAt: upTo } : {}), ...(prev.projSeen ? { projSeen: prev.projSeen } : {}), ...(prev.briefs ? { briefs: prev.briefs } : {}), items: keep.map(({ date: _, ...x }) => x) }, added, same, filled, expired: all.length - keep.length, rejected };
}
const BRIEFS = 30;
/** 글이 그 일지를 말하는 정도(0~1): 글의 두 글자 묶음 가운데 일지(제목·까닭·방법·결과)에 있는 몫. 번호를 잘못 적으면 절차 연표의 날짜가 틀린다(2026-12-28). */
const squash = (s: string) => s.normalize("NFC").toLowerCase().replace(/[^가-힣a-z0-9]/g, "");
const bodyOf = (e: Record<string, unknown>) => squash(["text", "cause", "problem", "action", "result"].map((k) => String(e[k] ?? "")).join(" "));
const near = (text: string, body: string) => { const s = squash(text), pairs = [...new Set([...s].slice(1).map((c, i) => s[i] + c))]; return pairs.length ? pairs.filter((p) => body.includes(p)).length / pairs.length : 0; };
/** 말만 바꿔 쓴 글은 겹침이 적어도 맞을 수 있다. 그래서 겹침 하나로 정하지 않고, 받은 일지 가운데 이만큼 더 맞는 것이 따로 있을 때 거절한다. */
const CLOSER = 0.2;
/** 초안의 일지 번호가 받은 자료에 있고, 절차·미완료 업무의 글이 그 일지와 맞는지. 어긋난 줄의 이름. */
function strayIds(b: Digest, entries: unknown): string[] {
  const all = (Array.isArray(entries) ? entries : []).filter(isObj).map((e) => ({ e, body: bodyOf(e) })), by = new Map(all.map((x) => [x.e.id, x])), GONE = "(받은 자료에 없는 일지)";
  const name = (e: Record<string, unknown>) => `${String(e.date)} 「${String(e.text)}」`;
  const line = (where: string, id: string, text: string) => {
    const x = by.get(id); if (!x) return [`${where}${GONE}`];
    const own = near(text, x.body), best = all.reduce((a, y) => { const n = near(text, y.body); return n > a.n ? { n, e: y.e } : a; }, { n: own, e: x.e });
    return best.n - own >= CLOSER ? [`${where}(${name(x.e)}보다 ${name(best.e)}에 가까움: ${String(best.e.id)})`] : own ? [] : [`${where}(${name(x.e)}와 다른 내용)`];
  };
  return [...b.topics.flatMap((t, i) => (t.ids.every((id) => by.has(id)) ? [] : [`과제 ${i + 1}${GONE}`])), ...b.steps.flatMap((x, i) => line(`절차 ${i + 1}`, x.id, x.text)), ...b.open.flatMap((x, i) => line(`미완료 업무 ${i + 1}`, x.id, x.what))];
}
/** 예약 작업의 업무 보고 초안 저장: 같은 보고(종류·첫날)의 앞 초안은 바꾸고, 줄과 읽은 때는 그대로 둔다. 너무 길거나 금액·주소가 든 초안은 던진다.
 *  source = 초안을 쓸 때 받은 자료(briefSource). 지금 일지가 아니라 그때 본 일지의 지문을 적는다: 쓰는 사이에 바뀐 일지도 다음에 잡힌다. */
export function mergeBrief(prev: unknown, add: unknown, source: unknown, now: string): InboxFile {
  if (!goodFile(prev)) throw new Error(BAD_FILE);
  if (!isObj(source) || !isObj(add) || typeof source.src !== "string" || !source.src || source.kind !== add.kind || source.start !== add.start) throw new Error("초안과 받은 자료의 보고가 다릅니다. source 로 받은 그 파일을 함께 주세요.");
  const b = readDigest({ ...add, at: now }), bad = digestFaults({ ...add, at: now });
  if (!b || bad.length) throw new Error(`보고 초안을 고쳐야 합니다(너무 길거나, 금액·주소·번호가 있거나, 보고서 용어가 아니거나, 칸이 어긋남): ${bad.join(", ")}`);
  const stray = strayIds(b, source.entries);
  if (stray.length) throw new Error(`절차·미완료 업무의 글과 일지가 맞지 않습니다. 번호가 틀렸으면 번호를, 번호가 맞으면 번호는 두고 그 일지에 적힌 낱말로 글을 고쳐 주세요: ${stray.join(", ")}`);
  const rest = (prev.briefs ?? []).filter((x) => x.kind !== b.kind || x.start !== b.start);
  return { ...prev, briefs: [{ ...b, src: source.src }, ...rest].sort((x, y) => y.at.localeCompare(x.at)).slice(0, BRIEFS) };
}
/** 서버에서 읽는다. 칸이 아직 없으면 빈 목록, 못 읽었으면 null. */
export async function readInbox(fetchFn: typeof fetch = askServer): Promise<{ items: InboxItem[]; projSeen: Record<string, string>; briefs: Digest[]; readAt?: string; run?: InboxRun } | null> {
  try {
    const r = await fetchFn("/api/worklog-inbox", { headers: { accept: "application/json" } });
    if (!r.ok) return null;
    const j = await r.json(), data = j.data, run = runOf(j.run), days = isObj(data) && isObj(data.projSeen) ? data.projSeen : {};
    return { items: parseInbox(data), ...(run ? { run } : {}), briefs: isObj(data) && Array.isArray(data.briefs) ? data.briefs.flatMap((x) => readDigest(x) ?? []) : [], ...(isObj(data) && typeof data.readAt === "string" && !Number.isNaN(Date.parse(data.readAt)) ? { readAt: data.readAt } : {}), projSeen: Object.fromEntries(Object.entries(days).filter((x): x is [string, string] => isDays({ [x[0]]: x[1] }))) };
  } catch { return null; }
}

const keyOf = (x: Source) => `${x.from}|${x.id}`;
/** 확인할 줄에 올릴 것: 최근 30일, 최근 것 먼저. 이미 일지나 할 일로 넣은 것은 빼고, 「빼기」한 것은 표시만. */
export function inboxOf(wl: Worklog, items: readonly InboxItem[], today: string): InboxRow[] {
  const from = firstDay(today), used = new Set([...wl.entries, ...wl.todos].filter((x) => !x.deleted && x.src).map((x) => keyOf(x.src!)));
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
  return putRow({ ...next, entries: wl.entries }, { ...withWhy({ ...next.entries.find((e) => e.id === id)!, src }, x), updatedAt: now });
}
/** 초안의 까닭·방법을 일지의 빈 칸에만 옮긴다. 옮겼다는 표시를 남긴다. */
function withWhy(e: Entry, x: InboxItem): Entry {
  if (!x.why && !x.how) return e;
  const d = e.detail ?? {};
  return { ...e, detail: { ...d, ...(x.why && !d.cause?.trim() ? { cause: x.why } : {}), ...(x.how && !d.action?.trim() ? { action: x.how } : {}) }, src: { ...e.src!, filled: true } };
}
/** 까닭·방법 없이 먼저 넣은 일지에 뒤늦게 온 것을 한 번만 채운다. 바뀔 것이 없으면 같은 객체.
 *  고친 때(updatedAt)는 바꾸지 않는다: 본인이 고친 것이 아니라서, 다른 기기에서 고치거나 지운 것이 합칠 때 이겨야 한다. */
export function fillFromInbox(wl: Worklog, items: readonly InboxItem[]): Worklog {
  const by = new Map(items.filter((x) => x.why || x.how).map((x) => [keyOf(x), x]));
  const of = (e: Entry) => (!e.deleted && e.src && !e.src.filled ? by.get(keyOf(e.src)) : undefined);
  return wl.entries.some(of) ? { ...wl, entries: wl.entries.map((e) => { const x = of(e); return x ? withWhy(e, x) : e; }) } : wl;
}

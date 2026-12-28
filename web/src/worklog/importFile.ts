// 업무일지 파일 가져오기(2026-12-11 사용자 요청: 2026년 메일·드라이브에서 찾은 업무를 한 번에 넣기).
// 지금 일지에 없는 id의 일지·할 일만 더한다(예전 파일의 사안은 readWorklog 가 풀어 일지만 남는다). 이미 있는 id는 지운 표시가 있어도, 가져온 쪽이 나중 시각이어도 덮어쓰지 않는다.
// 단, 파일의 replaces 칸에 적힌 2026 일괄 입력 줄(imp26-)은 손대지 않은 것만 지운 표시를 한다(아래 swapOld, 사용자 카드 2026-12-28).
// 파일 안에서 같은 id가 또 나오면 처음 것만. 보고서·사이트 기록·점검 등 다른 칸은 가져오지 않는다. 합친 크기가 서버 한도(30MB)를 넘으면 넣지 않는다.
import { linesOf } from "../calc/how";
import { entryProblems, readWorklog, type Entry, type Todo, type Worklog } from "./model";
import { migrateAreas } from "./area";
import { unclaimedNexts } from "./todos";
import { cnt } from "../calc/money";
import { WORKLOG_MAX, isObj } from "../../../server/worklog.mjs";

/** 서버 저장 한도(server/worklog.mjs WORKLOG_MAX 한 값). */
export const IMPORT_MAX = WORKLOG_MAX;
export const IMPORT_MAX_MB = IMPORT_MAX / 1048576;

// 가져온 항목은 저장이 끝나기 전까지 충돌 시 서버 쪽이 우선이다.
// Symbol은 화면에서 사본을 만들 때는 따라가고 서버 JSON에는 들어가지 않는다.
export const FILE_IDS = Symbol("가져온 일지·할 일");
export type FileIds = { entries: Set<string>; todos: Set<string> };
export type PendingLog = Worklog & { [FILE_IDS]?: FileIds };

export type ImportResult =
  | { ok: true; wl: Worklog; added: { entries: number; todos: number }; skipped: number; bad: { id: string; why: string }[]; bytes: number; nexts: number;
      /** 파일이 바꾸라고 적은 옛 줄: 지운 표시를 한 수, 고쳤거나 할 일과 이어져 그대로 둔 수. */ replaced: { off: number; kept: number } }
  | { ok: false; why: string };


export function importWorklog(current: Worklog, raw: unknown, today: string): ImportResult {
  const replaces = isObj(raw) && raw.replaces !== undefined ? raw.replaces : [];
  if (!Array.isArray(replaces) || !replaces.every((x) => typeof x === "string")) return { ok: false, why: "바꿀 줄 목록(replaces)이 id 목록이 아닙니다." };
  const bad: { id: string; why: string }[] = [];
  // 할 일 줄 모양은 readWorklog 가 보지 않는다 → 깨진 줄은 여기서 뺀다(가져오기가 멈추지 않게).
  if (isObj(raw) && Array.isArray(raw.todos)) raw = { ...raw, todos: raw.todos.filter((t) => (isObj(t) && typeof t.id === "string" && typeof t.title === "string" && t.title.trim() ? true : (bad.push({ id: isObj(t) ? String(t.id) : "?", why: "할 일 모양이 아닙니다(id·제목)." }), false))) };
  const r = readWorklog(raw);
  if (!r) return { ok: false, why: "업무일지 파일 모양이 아닙니다(version 1, entries·cases·reports 칸 필요)." };
  let inc: Worklog;
  try { inc = migrateAreas(r); } catch { return { ok: false, why: "업무일지 파일의 분야 칸을 읽지 못했습니다." }; }
  const seen = (xs: { id: string }[]) => new Set(xs.map((x) => x.id));
  const [haveE, haveT] = [seen(current.entries), seen(current.todos)];
  let skipped = 0;
  const fresh = <T extends { id: string }>(have: Set<string>, x: T) => { if (have.has(x.id)) { skipped++; return false; } have.add(x.id); return true; };   // 파일 안 중복 id도 여기서 건너뜀
  const entries: Entry[] = [];
  for (const e of inc.entries) {
    if (!fresh(haveE, e)) continue;
    let p: string[];
    try { p = entryProblems(e, today); } catch { p = ["일지 칸 모양이 이상합니다."]; }
    if (p.length) { bad.push({ id: e.id, why: linesOf(...p) }); haveE.delete(e.id); continue; }
    entries.push(e);
  }
  const todos: Todo[] = inc.todos.filter((t) => {
    if (!fresh(haveT, t)) return false;
    const why = t.fromEntry && !haveE.has(t.fromEntry) ? "이어진 일지가 없거나 넣지 않았습니다." : "";
    if (why) { bad.push({ id: t.id, why }); return false; }
    return true;
  });
  // 새 줄이 빠진 채 옛 줄만 지워지지 않게, 바꾸는 파일은 하나라도 걸리면 통째로 넣지 않는다.
  if (replaces.length && bad.length) return { ok: false, why: `칸 검사에 걸린 줄이 있어 옛 줄도 바꾸지 않았습니다(${bad.slice(0, 3).map((b) => `${b.id}: ${b.why}`).join(" / ")}${bad.length > 3 ? ` 외 ${cnt(bad.length - 3)}건` : ""}).` };
  // 새 줄 없이 옛 줄만 지워지지 않게: 넣은 뒤 살아 있을 새 줄이 없거나, 새 줄에 지운 줄·바꿀 옛 줄과 같은 id가 섞여 있으면 넣지 않는다.
  const news = seen(inc.entries), alive = [...current.entries, ...entries].some((e) => !e.deleted && news.has(e.id));
  if (replaces.length && (!alive || inc.entries.some((e) => e.deleted || replaces.includes(e.id)))) return { ok: false, why: "바꿀 줄 목록은 있는데 남을 새 일지가 없거나, 새 일지에 지운 줄이나 바꿀 옛 일지와 같은 id가 있습니다." };
  const swap = swapOld({ ...current, todos: [...current.todos, ...todos] }, new Set(replaces));
  const prev = (current as PendingLog)[FILE_IDS];
  const append = (old: Set<string> | undefined, rows: { id: string }[]) => new Set([...(old ?? []), ...rows.map((x) => x.id)]);
  const wl: PendingLog = {
    ...current,
    [FILE_IDS]: { entries: append(prev?.entries, entries), todos: append(prev?.todos, todos) },
    entries: [...swap.entries, ...entries], todos: [...current.todos, ...todos],
  };
  const bytes = new TextEncoder().encode(JSON.stringify(wl)).length;
  if (bytes > IMPORT_MAX) return { ok: false, why: `합치면 ${cnt(bytes / 1048576, 1)}MB로 저장 한도 ${cnt(IMPORT_MAX_MB)}MB를 넘습니다.` };
  // 저장할 때 일지의 다음 할 일은 줄마다 할 일이 된다(todos.ts syncNextTodos) — 이미 할 일이 맡은 줄을 빼고 몇 줄인지 미리 알린다.
  const nexts = unclaimedNexts(wl, entries).length;
  return { ok: true, wl, added: { entries: entries.length, todos: todos.length }, skipped, bad, bytes, nexts, replaced: { off: swap.off, kept: swap.kept } };
}

// 2026 메일·드라이브 일괄 입력분(id imp26-)은 파일이 작성 시각을 모두 2026-12-11T12:00Z(한국 21:00)로 넣었다.
// 그래서 오늘 기록에 905건이 21:00로 몰리고 1~11월 일지가 모두 「나중에 적음」이 됨(사용자 2026-12-11 「한국시간 맞아?」).
// 읽을 때 그 값만 일한 날 오전 9시(한국)로 바꾼다(카드 선택). 고친 시각(updatedAt)은 그대로.
// 또 사용자 지시(2026-12-11 「파일 업로드로 한 건은 전부 완료처리」): 아직 손대지 않은(updatedAt 이 그 값 그대로인) 것만
// 결과 없이 「종료」 — 일지는 그날. 확인된 결과가 없으니 성과로 세지 않는다.
// 사용자가 「다시 열기」 등으로 고치면 updatedAt 이 바뀌어 다시 닫지 않는다.
const IMP26_BAD_AT = "2026-12-11T12:00:00.000Z";
const IMP26_HOUR_UTC = "T00:00:00.000Z";   // 한국 09:00
const imp = (id: string) => id.startsWith("imp26-");
const untouched = (x: { id: string; updatedAt: string }) => imp(x.id) && x.updatedAt === IMP26_BAD_AT;
export function fixImportedTimes(wl: Worklog): Worklog {
  const badAt = (x: { id: string; createdAt: string }) => imp(x.id) && x.createdAt === IMP26_BAD_AT;
  const openE = (e: Entry) => untouched(e) && !e.endedOn && !e.detail?.result?.trim();
  if (!wl.entries.some((e) => badAt(e) || openE(e))) return wl;
  return { ...wl, entries: wl.entries.map((e) => (badAt(e) || openE(e) ? { ...e, ...(badAt(e) ? { createdAt: e.date + IMP26_HOUR_UTC } : {}), ...(openE(e) ? { endedOn: e.date } : {}) } : e)) };
}

// 옛 일괄 입력 줄을 원본부터 다시 읽은 줄로 바꾸기(사용자 카드 2026-12-28 「새것으로 바꾸기」).
// 손대지 않은 일괄 입력 줄만 지운 표시를 한다. 고친 줄, 할 일과 이어진 줄, 다른 일지는 목록에 있어도 그대로 둔다.
// 지운 시각은 지금이 아니라 손대지 않은 줄의 시각 바로 다음(1/1000초 뒤)으로 적는다: 합칠 때 나중에 고친 줄이 남으므로(newer),
// 손대지 않은 줄은 지운 표시가 이기고 다른 기기에서 그 사이 고친 줄은 고친 쪽이 이긴다.
const IMP26_OFF_AT = "2026-12-11T12:00:00.001Z";
/** 살아 있는 할 일과 이어진 일지: 다음 할 일이 나온 일지, 끝내며 쓴 일지, 나눠 한 일지. */
const tiedIds = (todos: Todo[]) => new Set(todos.filter((t) => !t.deleted).flatMap((t) => [t.fromEntry, t.entryId, ...(t.parts ?? []).map((p) => p.entryId)]));
function swapOld(wl: Worklog, ids: Set<string>): { entries: Entry[]; off: number; kept: number } {
  const tied = tiedIds(wl.todos);
  let off = 0, kept = 0;
  const entries = wl.entries.map((e): Entry => {
    if (e.deleted || !ids.has(e.id)) return e;
    if (!untouched(e) || tied.has(e.id)) { kept++; return e; }
    off++;
    return { ...e, deleted: true, updatedAt: IMP26_OFF_AT };
  });
  return { entries, off, kept };
}
/** 합친 뒤: 바꾸며 지운 옛 줄이 그 사이 다른 기기에서 할 일과 이어졌으면 되살린다(할 일을 이어도 일지의 고친 시각은 바뀌지 않아 합치기만으로는 알 수 없다). */
export function keepTied(wl: Worklog): Worklog {
  const tied = tiedIds(wl.todos), back = (e: Entry) => !!e.deleted && imp(e.id) && e.updatedAt === IMP26_OFF_AT && tied.has(e.id);
  if (!wl.entries.some(back)) return wl;
  return { ...wl, entries: wl.entries.map((e) => { if (!back(e)) return e; const { deleted: _d, ...rest } = e; return { ...rest, updatedAt: IMP26_BAD_AT }; }) };
}

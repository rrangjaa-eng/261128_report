// 업무일지 파일 가져오기(2026-12-11 사용자 요청: 2026년 메일·드라이브에서 찾은 업무를 한 번에 넣기).
// 지금 일지에 없는 id의 일지·사안·할 일만 더한다. 이미 있는 id는 지운 표시가 있어도, 가져온 쪽이 나중 시각이어도 덮어쓰지 않는다.
// 보고서·사이트 기록·점검 등 다른 칸은 가져오지 않는다. 합친 크기가 서버 한도(5MB)를 넘으면 넣지 않는다.
import { entryProblems, nextsOf, readWorklog, type Entry, type Worklog } from "./model";
import { migrateAreas } from "./area";

/** 서버 server/worklog.mjs WORKLOG_MAX 와 같은 값. */
export const IMPORT_MAX = 5 * 1024 * 1024;

export type ImportResult =
  | { ok: true; wl: Worklog; added: { entries: number; cases: number; todos: number }; skipped: number; bad: { id: string; why: string }[]; bytes: number; nexts: number }
  | { ok: false; why: string };

export function importWorklog(current: Worklog, raw: unknown, today: string): ImportResult {
  const r = readWorklog(raw);
  if (!r) return { ok: false, why: "업무일지 파일 모양이 아닙니다(version 1, entries·cases·reports 칸 필요)." };
  const inc = migrateAreas(r);
  const has = (xs: { id: string }[]) => new Set(xs.map((x) => x.id));
  const [haveE, haveC, haveT] = [has(current.entries), has(current.cases), has(current.todos)];
  let skipped = 0;
  const bad: { id: string; why: string }[] = [];
  const cases = inc.cases.filter((c) => (haveC.has(c.id) ? (skipped++, false) : true));
  const caseIds = new Set([...haveC, ...cases.map((c) => c.id)]);
  const entries: Entry[] = [];
  for (const e of inc.entries) {
    if (haveE.has(e.id)) { skipped++; continue; }
    const p = entryProblems(e, today);
    if (e.caseId && !caseIds.has(e.caseId)) p.push("이어진 사안이 파일과 지금 일지 어디에도 없습니다.");
    if (p.length) { bad.push({ id: e.id, why: p.join(" ") }); continue; }
    entries.push(e);
  }
  const todos = inc.todos.filter((t) => {
    if (haveT.has(t.id)) { skipped++; return false; }
    if (typeof t.id !== "string" || typeof t.title !== "string" || !t.title.trim()) { bad.push({ id: String(t.id), why: "할 일 제목이 없습니다." }); return false; }
    return true;
  });
  const wl: Worklog = { ...current, entries: [...current.entries, ...entries], cases: [...current.cases, ...cases], todos: [...current.todos, ...todos] };
  const bytes = new TextEncoder().encode(JSON.stringify(wl)).length;
  if (bytes > IMPORT_MAX) return { ok: false, why: `합치면 ${(bytes / 1048576).toFixed(1)}MB로 저장 한도 5MB를 넘습니다.` };
  // 저장할 때 일지의 다음 할 일은 줄마다 할 일이 된다(todos.ts syncNextTodos) — 몇 줄인지 미리 알린다.
  const nexts = entries.filter((e) => !e.deleted).reduce((n, e) => n + nextsOf(e.detail).length, 0);
  return { ok: true, wl, added: { entries: entries.length, cases: cases.length, todos: todos.length }, skipped, bad, bytes, nexts };
}

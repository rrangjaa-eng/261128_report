// 시험용 도우미(화면에서는 쓰지 않음): 할 일을 끝내고 일지에 넣고 결과까지 적는 화면의 길을 한 번에. 일지 번호는 시험에서 부르기 쉽게 바꾼다.
import { finishTodo, linesToLog, logLine } from "./board";
import type { Area, Worklog } from "./model";
import { editLineEntry } from "./quick";

export function doneAndLogged(wl: Worklog, id: string, a: { date: string; area: Area; result?: string; now: string; entryId: string }): Worklog {
  const fin = finishTodo(wl, id, a.date, a.now), l = linesToLog(fin).find((x) => x.todoId === id)!;
  const put = logLine(fin, l, a.now), made = put.todos.find((t) => t.id === id)!.entryId!;
  const named: Worklog = { ...put, entries: put.entries.map((e) => (e.id === made ? { ...e, id: a.entryId, area: wl.todos.find((t) => t.id === id)?.area ?? a.area } : e)), todos: put.todos.map((t) => (t.id === id ? { ...t, entryId: a.entryId } : t)) };
  const e = named.entries.find((x) => x.id === a.entryId)!;
  return a.result ? editLineEntry(named, e.id, { text: e.text, project: e.project ?? "", result: a.result }, a.date, a.now) : named;
}

// 요약 글(digest.ts) 초안을 쓰는 예약 작업이 볼 것. scripts/worklog-inbox.mjs 가 부른다. 사이트 화면은 쓰지 않는다.
import { inputsFromCaptures } from "../calc/fromCaptures";
import { hash36 } from "../calc/payreq";
import { addMonths } from "../calc/util";
import { isObj } from "../../../server/worklog.mjs";
import { aggregate, periodOf } from "./aggregate";
import { readDigest } from "./digest";
import { works } from "./draft";
import { nonOpOfBooks, type NonOpLine } from "./ledger";
import { forReport, readWorklog, type Worklog } from "./model";
import { remarkHead } from "./periodFacts";

type Kind = "month" | "year";
/** 초안을 쓸 때 보는 것: 보고서에 실리는 일지와, 일지 없이 끝낸 할 일. 묶는 데 쓰는 칸만. 지문도 이 칸으로 만든다. 할 일에는 번호를 주지 않는다(주제·절차에 적는 번호는 일지 번호뿐이다). */
const seenOf = (wl: Worklog, kind: Kind, start: string) => { const { end } = periodOf(kind, start); return { entries: aggregate(forReport(wl), kind, start, end).entries.map(({ id, date, area, kind: k, text, detail: d }) => ({ id, date, area, ...(k ? { kind: k } : {}), text, ...(d?.cause ? { cause: d.cause } : {}), ...(d?.problem ? { problem: d.problem } : {}), ...(d?.action ? { action: d.action } : {}), ...(d?.result ? { result: d.result } : {}) })),
  todos: works(wl, start, end, { decided: false }).flatMap((w) => w.bare).map((t) => ({ date: t.doneOn!, text: t.title })) }; };
/** 초안이 본 일지와 할 일의 지문: 더하거나 고치거나 지우면 달라진다. 내용은 알 수 없다. 저장된 차례에는 매이지 않는다. */
const printOf = ({ entries, todos }: ReturnType<typeof seenOf>) => { const rows = [...entries, ...todos], s = JSON.stringify(rows.map((x) => JSON.stringify(x)).sort()); return `${rows.length}-${hash36(s)}-${hash36(`2${s}`)}`; };
/** 초안을 쓸 보고: 지난달, 1·2월에는 지난해도. 그리고 이미 초안이 있는 끝난 기간 가운데, 초안을 쓴 뒤 그 기간의 일지나 끝낸 할 일이 달라진 것(사용자 카드 2026-12-28 「바뀌면 다시 쓰기」).
 *  일지도 할 일도 없거나, 확정했거나, 요약 글을 쓰지 않기로 한 보고는 뺀다. 최근 기간 먼저. */
export function briefNeed(file: unknown, wl: Worklog, today: string): { kind: Kind; start: string }[] {
  const have = isObj(file) && Array.isArray(file.briefs) ? file.briefs.flatMap((b) => { const d = readDigest(b); return d ? [{ kind: d.kind, start: d.start, src: b.src as unknown }] : []; }) : [], year = +today.slice(0, 4);
  const first = [{ kind: "month" as const, start: `${addMonths(today.slice(0, 7), -1)}-01` }, ...(+today.slice(5, 7) <= 2 ? [{ kind: "year" as const, start: `${year - 1}-01-01` }] : [])].filter(({ kind, start }) => !have.some((b) => b.kind === kind && b.start === start));
  const again = have.filter((b) => periodOf(b.kind, b.start).end < today && b.src !== printOf(seenOf(wl, b.kind, b.start)));
  const closed = ({ kind, start }: { kind: Kind; start: string }) => { const rs = wl.reports.filter((r) => !r.deleted && r.kind === kind && r.start === start); return rs.some((r) => r.confirmed) || rs.some((r) => r.digest?.off); };
  return [...first, ...again].filter((x) => { if (closed(x)) return false; const { entries, todos } = seenOf(wl, x.kind, x.start); return entries.length + todos.length > 0; }).map(({ kind, start }) => ({ kind, start })).sort((a, b) => periodOf(b.kind, b.start).end.localeCompare(periodOf(a.kind, a.start).end));
}
/** 그 기간의 일지와 일지 없이 끝낸 할 일(묶는 데 쓰는 칸만), 그 지문(src), 영업외 수익의 장부 적요 이름. 장부 금액은 주지 않는다(일지에 적힌 금액은 글 그대로 보이므로 초안에 옮기지 않는다. 옮기면 digestFaults 가 거절). */
export function briefSource(wl: Worklog, nonOp: readonly NonOpLine[], kind: Kind, start: string) {
  const { start: first, end } = periodOf(kind, start);
  if (first !== start) throw new Error(`보고 기간의 첫날이 아닙니다(${first})`);
  const seen = seenOf(wl, kind, start);
  return { kind, start, end, src: printOf(seen), books: [...new Set(nonOp.filter((l) => l.date >= start && l.date <= end && l.amount).map((l) => remarkHead(l.remark ?? "", l.accountName)))], ...seen };
}
/** 버킷에 둔 그대로의 일지·백업에서 읽는다. */
export function worklogOf(raw: unknown): Worklog { const wl = readWorklog(raw); if (!wl) throw new Error("업무일지를 읽지 못했습니다."); return wl; }
/** 영업외 수익은 장부 전표 그대로라 점검에서 직접 정한 것(프로젝트 잇기·지급요청일)이 닿지 않는다 → null. */
export function nonOpOf(backup: unknown): NonOpLine[] { const inp = inputsFromCaptures((isObj(backup) && isObj(backup.extension) ? backup.extension : {}) as never, null); return nonOpOfBooks(inp.journalRows, inp.prevJournalRows); }

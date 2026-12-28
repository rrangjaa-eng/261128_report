// 요약 글(digest.ts) 초안을 쓰는 예약 작업이 볼 것. scripts/worklog-inbox.mjs 가 부른다. 사이트 화면은 쓰지 않는다.
import { inputsFromCaptures } from "../calc/fromCaptures";
import { addMonths } from "../calc/util";
import { isObj } from "../../../server/worklog.mjs";
import { aggregate, periodOf } from "./aggregate";
import { readDigest } from "./digest";
import { nonOpOfBooks, type NonOpLine } from "./ledger";
import { forReport, readWorklog, type Worklog } from "./model";
import { remarkHead } from "./periodFacts";

type Kind = "month" | "year";
const entriesOf = (wl: Worklog, kind: Kind, start: string) => { const x = forReport(wl), { end } = periodOf(kind, start); return aggregate(x, kind, start, end).entries; };
/** 초안을 쓸 보고: 지난달, 1·2월에는 지난해도. 일지가 없거나, 초안이 있거나, 이미 확정한 보고는 뺀다. */
export function briefNeed(file: unknown, wl: Worklog, today: string): { kind: Kind; start: string }[] {
  const have = isObj(file) && Array.isArray(file.briefs) ? file.briefs.flatMap((b) => readDigest(b) ?? []) : [], year = +today.slice(0, 4);
  return [{ kind: "month" as const, start: `${addMonths(today.slice(0, 7), -1)}-01` }, ...(+today.slice(5, 7) <= 2 ? [{ kind: "year" as const, start: `${year - 1}-01-01` }] : [])]
    .filter(({ kind, start }) => !have.some((b) => b.kind === kind && b.start === start) && !wl.reports.some((r) => !r.deleted && r.confirmed && r.kind === kind && r.start === start) && entriesOf(wl, kind, start).length);
}
/** 그 기간의 일지(묶는 데 쓰는 칸만)와 영업외 수익의 장부 적요 이름. 장부 금액은 주지 않는다(일지에 적힌 금액은 글 그대로 보이므로 초안에 옮기지 않는다. 옮기면 digestFaults 가 거절). */
export function briefSource(wl: Worklog, nonOp: readonly NonOpLine[], kind: Kind, start: string) {
  const { start: first, end } = periodOf(kind, start);
  if (first !== start) throw new Error(`보고 기간의 첫날이 아닙니다(${first})`);
  return { kind, start, end, books: [...new Set(nonOp.filter((l) => l.date >= start && l.date <= end && l.amount).map((l) => remarkHead(l.remark ?? "", l.accountName)))],
    entries: entriesOf(wl, kind, start).map(({ id, date, area, kind: k, text, detail: d }) => ({ id, date, area, ...(k ? { kind: k } : {}), text, ...(d?.cause ? { cause: d.cause } : {}), ...(d?.problem ? { problem: d.problem } : {}), ...(d?.action ? { action: d.action } : {}), ...(d?.result ? { result: d.result } : {}) })) };
}
/** 버킷에 둔 그대로의 일지·백업에서 읽는다. */
export function worklogOf(raw: unknown): Worklog { const wl = readWorklog(raw); if (!wl) throw new Error("업무일지를 읽지 못했습니다."); return wl; }
/** 영업외 수익은 장부 전표 그대로라 점검에서 직접 정한 것(프로젝트 잇기·지급요청일)이 닿지 않는다 → null. */
export function nonOpOf(backup: unknown): NonOpLine[] { const inp = inputsFromCaptures((isObj(backup) && isObj(backup.extension) ? backup.extension : {}) as never, null); return nonOpOfBooks(inp.journalRows, inp.prevJournalRows); }

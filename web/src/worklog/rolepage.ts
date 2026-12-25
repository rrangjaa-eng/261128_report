// 대표용 업무 보고 첫 장의 계산(사용자 2026-12-25 「업무가 진행됐다는 것만 보여주는 거야」): 업무 구분 다섯의 건수, 처리한 업무, 진행 중인 업무.
// 그리기는 paper.ts. 한 건 = 한 줄기(thread.ts)이고, 진행 중인지는 진행 건 카드(board.ts)와 같은 규칙으로 정한다. 적힌 글만 쓰고 지어내지 않는다.
// 대표가 정할 것·결재 요청은 싣지 않는다.
import { seoulIso } from "../calc/util";
import { cnt } from "../calc/money";
import { boardCards, type Card } from "./board";
import { works, type Work } from "./draft";
import { onlyVoucherDraft, plainDraft, type DraftKind } from "./drafts";
import { DUTIES, DUTY_OF, dutyOf, type Duty, type DutyPicks } from "./duty";
import { looseEvents } from "./events";
import { keptRows, keptSummary } from "./measures";
import type { Entry, SiteEventType, Todo, Worklog } from "./model";
import { entryOrder, forReport } from "./model";
import type { Ledger } from "./ledger";
import { dayTimes } from "./worktime";
import { EVENT_TYPE, guessType, WORK_TYPES, type WorkType } from "./worktype";

export interface DutyCount { duty: Duty; all: number; done: number; ongoing: number; kept: number; keptAll: number }
export interface DoneRow { duty: Duty; type: WorkType; title: string; how: string; n: number; first: string; last: string; entries: Entry[] }
export interface OngoingRow { duty: Duty; key: string; title: string; how: string; due?: string; entries: Entry[] }
export interface RolePage { duties: DutyCount[]; done: DoneRow[]; ongoing: OngoingRow[] }

const EVENT_NAME: Record<SiteEventType, string> = { "이체 파일": "대량이체", "대표 보고 인쇄": "대표 보고 작성", "경영관리 보고 인쇄": "보고 근거 대조", "대표 보고 고침": "대표 보고 수정", "자료 수집": "" };

/** 그날까지의 기록만: 뒤에 적은 일지·할 일을 빼고, 뒤에 끝난 것은 아직 안 끝난 것으로(지난 기간 보고가 그 기간 기준으로 나오게). */
export function asOf(wl: Worklog, end: string): Worklog {
  const entries = wl.entries.filter((e) => !e.deleted && e.date <= end).map((e): Entry => {
    const { endedOn, ...rest } = e, x: Entry = endedOn && endedOn > end ? rest : e;
    if (!x.detail?.resultDate || x.detail.resultDate <= end) return x;
    const { result: _r, resultDate: _d, resultBy: _b, ...detail } = x.detail;
    return { ...x, detail };
  });
  const have = new Set(entries.map((e) => e.id));
  const todos = wl.todos.filter((t) => !t.deleted && (t.fromEntry && have.has(t.fromEntry) || seoulIso(t.createdAt) <= end || (t.doneOn && t.doneOn <= end))).map((t): Todo => {
    if (!t.doneOn || t.doneOn <= end) return t;
    const { doneOn: _o, doneAt: _a, entryId: _e, ...rest } = t;
    return rest;
  });
  const cases = wl.cases.filter((c) => !c.deleted && (seoulIso(c.createdAt) <= end || entries.some((e) => e.caseId === c.id))).map((c) => {
    if (!c.endedOn || c.endedOn <= end) return c;
    const { endedOn: _e, ...rest } = c;
    return rest;
  });
  return { ...wl, entries, todos, cases, ...(wl.stages ? { stages: Object.fromEntries(Object.entries(wl.stages).filter(([, m]) => m.on <= end)) } : {}) };
}

const same = (x: string) => x.replace(/[.\s]/g, "");
/** 글을 쉼표로 잇는다: 빈 것과 앞의 글에 이미 든 것은 빼고, 끝의 마침표는 지운다. */
const join = (xs: (string | undefined)[]) => {
  const out: string[] = [];
  for (const x of xs.map((v) => (v ?? "").replace(/\s+/g, " ").trim().replace(/[.\s]+$/, "")).filter(Boolean)) if (!out.some((y) => same(y).includes(same(x)))) out.push(x);
  return out.join(", ");
};
const told = (e: Entry) => [e.detail?.action, e.detail?.result];
const richness = (e: Entry) => told(e).filter((x) => x?.trim()).length * 2 + (e.qty.length ? 1 : 0);

function progress(c: Card): string {
  const last = c.entries.at(-1), next = c.todos.filter((t) => !t.doneOn).sort((a, b) => (a.due ?? "9999").localeCompare(b.due ?? "9999"))[0];
  const did = last ? join([same(last.text) === same(c.title) ? "" : last.text, ...told(last)]) : "";
  const now = c.stage === "회신 기다림" ? `${c.who ? `${c.who} ` : ""}회신 대기` : next && same(next.title) !== same(c.title) ? `${next.title.trim()} 진행 중` : "";
  return join([did, now]);
}

/** 보고서에서 고친 줄(일지 id → 고친 글, null = 뺀 줄). 첫 장에도 그대로 따른다. */
export type Said = Map<string, { title: string; how: string } | null>;
/** 장부·인트라넷에서 센 건수: 그 업무 줄에 붙인다. draft = 같은 건수를 적은 초안 일지(글을 되풀이하지 않게). */
export type Extra = Partial<Record<WorkType, { text: string; draft: DraftKind }>>;
const OWN = 2;   // 결과·조치를 적은 업무는 업무 종류마다 둘까지 따로 한 줄(승인 시안), 나머지는 모아서 한 줄
export interface RoleOpts { today: string; picks?: DutyPicks; shown?: Set<string>; extra?: Extra; said?: Said; saidOpen?: Said }
export function rolePage(wl0: Worklog, start: string, end: string, { today, picks = {}, shown, extra = {}, said = new Map(), saidOpen = new Map() }: RoleOpts): RolePage {
  const full = forReport(wl0), wl = asOf(full, end);
  const typeOf = (e: Pick<Entry, "text"> & Partial<Entry>) => guessType(e, wl).type, dutyOfType = (x: WorkType) => DUTY_OF[x];
  const cards = boardCards(wl, end).filter((c) => c.stage !== "끝남" && c.entries.length + (c.stage === "할 일" ? 0 : 1) > 0);
  const gone = (es: Entry[], m: Said) => es.length > 0 && es.every((e) => m.get(e.id) === null);
  const ongoing = cards.map((c): OngoingRow => ({ duty: dutyOfType(typeOf(c.entries[0] ?? { text: c.title })), key: c.key, title: c.entries.map((e) => saidOpen.get(e.id)?.title).find(Boolean) ?? c.title.trim(), how: progress(c), ...(c.due ? { due: c.due } : {}), entries: c.entries }))
    .sort((a, b) => DUTIES.indexOf(a.duty) - DUTIES.indexOf(b.duty));
  const going = new Set(ongoing.map((x) => x.key)), listed = ongoing.filter((x) => !gone(x.entries, saidOpen));

  const by = new Map<WorkType, Work[]>();
  for (const w of works(wl, start, end, { shown })) if (!going.has(w.key) && !gone(w.entries, said)) { const k = typeOf(w.entries[0]!); by.set(k, [...(by.get(k) ?? []), w]); }
  const evs = looseEvents(wl, start, end);
  const done = WORK_TYPES.flatMap((type): DoneRow[] => {
    const all = by.get(type) ?? [], ev = evs.filter((x) => EVENT_TYPE[x.type] === type), ex = extra[type], duty = dutyOfType(type);
    if (!all.length && !ev.length && !ex) return [];
    const ws = all.filter((w) => !ex || !w.entries.every((e) => plainDraft(e, [ex.draft])));
    const best = (es: Entry[]) => [...es].sort((a, b) => richness(b) - richness(a) || entryOrder(b, a))[0];
    const edited = (w: Work) => w.entries.map((e) => said.get(e.id)).find(Boolean), rich = (w: Work) => Math.max(...w.entries.map((e) => told(e).filter((x) => x?.trim()).length));
    const row = (title: string, how: string, n: number, es: Entry[], more: string[] = []): DoneRow => {
      const days = [...es.map((e) => (e.date < start ? e.detail?.resultDate ?? e.detail?.decision?.date ?? start : e.date)), ...more].sort();
      return { duty, type, title, how, n, first: days[0] ?? start, last: days.at(-1) ?? (end < today ? end : today), entries: es };
    };
    const picked = (picks[duty] ?? []).flatMap((id) => ws.filter((w) => w.entries.some((e) => e.id === id)));
    const notable = picked.length ? picked : ws.length > 1 ? ws.filter((w) => rich(w)).sort((a, b) => rich(b) - rich(a)).slice(0, OWN) : [];
    const own = [...new Set([...ws.filter(edited), ...notable])], rest = ws.filter((w) => !own.includes(w)), drafts = all.length - ws.length;
    const rows = own.map((w) => { const x = edited(w), e = best(w.entries)!; const title = x?.title || w.title;
      return row(title, (x ? x.how : join([same(e.text) === same(w.title) ? "" : e.text, ...told(e)])) || "처리 완료", 1, w.entries); });
    if (rest.length || drafts || ev.length || ex) {
      const lead = best(rest.flatMap((w) => w.entries));
      const names = [...new Set(ev.map((x) => EVENT_NAME[x.type]))].map((n) => `${n} ${cnt(ev.filter((x) => EVENT_NAME[x.type] === n).length)}회`);
      const text = lead ? join([lead.text, ...told(lead)]) + (rest.length > 1 ? ` 외 ${cnt(rest.length - 1)}건` : "") : "";
      rows.push(row(type, join([text, ...names, ex?.text]), rest.length + drafts + ev.length || 1, all.filter((w) => !own.includes(w)).flatMap((w) => w.entries), ev.map((x) => x.date)));
    }
    return rows;
  }).sort((a, b) => DUTIES.indexOf(a.duty) - DUTIES.indexOf(b.duty));

  const kept = keptSummary(keptRows(full, start, end, today));
  const duties = DUTIES.map((duty): DutyCount => {
    const d = done.filter((x) => x.duty === duty).reduce((n, x) => n + x.n, 0), o = listed.filter((x) => x.duty === duty).length;
    const ks = kept.filter((k) => dutyOfType(typeOf({ text: k.task })) === duty);
    return { duty, all: d + o, done: d, ongoing: o, kept: ks.reduce((n, k) => n + k.kept, 0), keptAll: ks.reduce((n, k) => n + k.total, 0) };
  });
  return { duties, done, ongoing: listed };
}

export interface DayRow { duty: Duty; title: string; how: string; from: string | null; to: string | null; min: number | null }
const minOf = (hm: string) => +hm.slice(0, 2) * 60 + +hm.slice(3, 5), hmOf = (m: number) => `${String(Math.floor(m / 60)).padStart(2, "0")}:${String(m % 60).padStart(2, "0")}`;
/** 일일 업무 보고의 처리 내역: 업무마다 시작·끝 시각과 걸린 시간. 시각은 업무 시간 표와 같은 계산(worktime.ts)이고, 시각을 모르는 일은 뒤에 시각 없이. */
export function dayRows(wl0: Worklog, lg: Ledger | null, day: string, { said = new Map(), payText = "" }: { said?: Said; payText?: string } = {}): DayRow[] {
  const wl = forReport(wl0), byId = new Map(wl.entries.map((e) => [e.id, e])), loose = new Map(looseEvents(wl, day, day).map((x) => [x.id, x]));
  const { spans } = dayTimes(wl, lg, day), rows: DayRow[] = [], seen = new Set<string>();
  const open = new Set(boardCards(asOf(wl, day), day).filter((c) => c.stage !== "끝남").flatMap((c) => c.entries.map((e) => e.id)));
  const add = (e: Entry, t: { from: string | null; to: string | null; min: number | null }) => {
    seen.add(e.id);
    const x = said.get(e.id); if (x === null) return;
    const fixed = e.minutes, from = fixed !== undefined && t.to && minOf(t.to) >= fixed ? hmOf(minOf(t.to) - fixed) : t.from;
    rows.push({ duty: dutyOf(e, wl), title: x?.title || e.text.trim(), how: (x ? x.how : join(told(e))) || (open.has(e.id) ? "진행 중" : "처리 완료"), from, to: t.to, min: fixed ?? t.min });
  };
  for (const [x, t] of spans) {
    const e = x.entry ? byId.get(x.entry) : undefined;
    if (x.kind === "전표") rows.push({ duty: "회계·세무", title: "전표 입력", how: `전표 ${cnt(x.n ?? 0)}건 입력(${x.text.split(" · ").slice(1).join(" · ")})`, ...t });
    else if (e) add(e, t);
    else if (x.kind === "처리") { const ev = x.ev ? loose.get(x.ev) : undefined; if (ev) rows.push({ duty: DUTY_OF[EVENT_TYPE[ev.type]], title: EVENT_NAME[ev.type], how: "처리 완료", ...t }); }
    else rows.push({ duty: dutyOf({ text: x.text }, wl), title: x.text.trim(), how: "처리 완료", ...t });
  }
  for (const e of wl.entries.filter((e) => !e.deleted && e.date === day && !seen.has(e.id) && !(lg && onlyVoucherDraft(e))).sort(entryOrder)) add(e, { from: null, to: null, min: null });
  if (payText && !wl.entries.some((e) => !e.deleted && e.date === day && e.drafts?.some((d) => d.id.startsWith("초안|관리팀 승인|")))) rows.push({ duty: "자금", title: "지급요청 확인", how: payText, from: null, to: null, min: null });
  return rows;
}

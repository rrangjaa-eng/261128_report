// 대표용 업무 보고 첫 장의 계산(사용자 2026-12-25 「업무가 진행됐다는 것만 보여주는 거야」): 업무 구분 다섯의 건수, 처리한 업무, 진행 중인 업무.
// 그리기는 paper.ts. 한 건 = 한 줄기(thread.ts)이고, 진행 중인지는 진행 건 카드(board.ts)와 같은 규칙으로 정한다. 적힌 글만 쓰고 지어내지 않는다.
// 대표가 정할 것·결재 요청은 싣지 않는다.
import { cnt } from "../calc/money";
import type { Card } from "./board";
import { works, type Work } from "./draft";
import { draftKind, isDraftOf, onlyVoucherDraft, type DraftKind } from "./drafts";
import { DUTIES, DUTY_OF, dutyOf, type Duty, type DutyPicks } from "./duty";
import { looseEvents } from "./events";
import { asOf, ongoingAt } from "./matter";
import { keptRows, keptSummary } from "./measures";
import type { Entry, SiteEventType, Worklog } from "./model";
import { entryOrder, forReport } from "./model";
import type { Ledger } from "./ledger";
import { dayTimes } from "./worktime";
import { EVENT_TYPE, guessType, WORK_TYPES, type WorkType } from "./worktype";

/** acts = 처리 건수(이 기간에 실제로 처리한 수: 일지 기록·끝낸 할 일·전표·승인마다 하나), done·ongoing = 업무 수(이어진 일은 몇 번을 처리해도 하나). */
export interface DutyCount { duty: Duty; acts: number; done: number; ongoing: number; kept: number; keptAll: number }
export interface DoneRow { duty: Duty; type: WorkType; title: string; how: string; n: number; first: string; last: string; entries: Entry[] }
export interface OngoingRow { duty: Duty; key: string; title: string; how: string; due?: string; entries: Entry[] }
export interface RolePage { duties: DutyCount[]; done: DoneRow[]; ongoing: OngoingRow[] }

const EVENT_NAME: Record<SiteEventType, string> = { "이체 파일": "대량이체", "대표 보고 인쇄": "대표 보고 작성", "경영관리 보고 인쇄": "보고 근거 대조", "대표 보고 고침": "대표 보고 수정", "자료 수집": "" };

const same = (x: string) => x.replace(/[.\s]/g, "");
/** 글을 쉼표로 잇는다: 빈 것과 앞의 글에 이미 든 것은 빼고, 끝의 마침표는 지운다. */
const join = (xs: (string | undefined)[]) => {
  const out: string[] = [];
  for (const x of xs.map((v) => (v ?? "").replace(/\s+/g, " ").trim().replace(/[.\s]+$/, "")).filter(Boolean)) if (!out.some((y) => same(y).includes(same(x)))) out.push(x);
  return out.join(", ");
};
const told = (e: Entry) => [e.detail?.action, e.detail?.result];
const richness = (e: Entry) => told(e).filter((x) => x?.trim()).length * 2 + (e.qty.length ? 1 : 0);

function progress(c: Card, how?: string, todo?: string): string {
  const last = c.entries.at(-1), next = c.todos.filter((t) => !t.doneOn).sort((a, b) => (a.due ?? "9999").localeCompare(b.due ?? "9999"))[0];
  const did = how ?? (last ? join([same(last.text) === same(c.title) ? "" : last.text, ...told(last)]) : "");
  const now = todo ? `${todo} 진행 중` : c.stage === "회신 기다림" ? `${c.who ? `${c.who} ` : ""}회신 대기` : next && same(next.title) !== same(c.title) ? `${next.title.trim()} 진행 중` : "";
  return join([did, now]);
}

/** 보고서에서 고친 줄. 적지 않은 칸은 고치지 않은 것. line = 줄 열쇠(한 줄로 모은 일은 첫 장에서도 한 줄). */
export interface SaidLine { line: string; title?: string; how?: string; next?: string }
/** 일지·할 일 id 또는 줄 열쇠(진행 중 줄 「o:…」) → 고친 글, null = 뺀 줄. 첫 장에도 그대로 따른다. */
export type Said = Map<string, SaidLine | null>;
/** 장부·인트라넷에서 센 건수: 업무로는 한 건, 처리 건수로는 n. draft = 같은 건수를 적은 초안 일지(따로 세지 않는다). first·last = 실제로 처리한 처음·마지막 날. */
export interface Fact { text: string; n: number; draft: DraftKind; first: string; last: string }
export type Extra = Partial<Record<WorkType, Fact>>;
/** 이 사실의 초안 일지를 보고서에서 모두 빼거나 고쳤는지: 뺐으면 사실도 빼고, 고쳤으면 고친 글만 쓴다. */
function factState(drafts: Entry[], said: Said): "그대로" | "고침" | "뺌" {
  const xs = drafts.map((e) => said.get(e.id));
  if (!xs.length || xs.some((x) => x === undefined)) return "그대로";
  return xs.some(Boolean) ? "고침" : "뺌";
}
const OWN = 2;   // 결과·조치를 적은 업무는 업무 종류마다 둘까지 따로 한 줄(승인 시안), 나머지는 모아서 한 줄
export interface RoleOpts { today: string; picks?: DutyPicks; shown?: Set<string>; extra?: Extra; said?: Said }
export function rolePage(wl0: Worklog, start: string, end: string, { today, picks = {}, shown, extra = {}, said = new Map() }: RoleOpts): RolePage {
  const full = forReport(wl0), wl = asOf(full, end);
  const typeOf = (e: Pick<Entry, "text"> & Partial<Entry>) => guessType(e, wl).type, dutyOfType = (x: WorkType) => DUTY_OF[x];
  const all = works(wl, start, end, { shown }), byKey = new Map(all.map((w) => [w.key, w]));
  const ids = (w: Work) => [...w.entries.map((e) => e.id), ...w.bare.map((t) => t.id), ...(w.closedOn ? [w.key] : [])];
  const gone = (w: Work) => ids(w).every((id) => said.get(id) === null), edited = (w: Work) => ids(w).map((id) => said.get(id)).find(Boolean) ?? undefined;
  const cards = ongoingAt(wl, end), going = new Set(cards.map((c) => c.key));
  const ongoing = cards.filter((c) => said.get(`o:${c.key}`) !== null && !(byKey.has(c.key) && gone(byKey.get(c.key)!))).map((c): OngoingRow => {
    const o = said.get(`o:${c.key}`), w = byKey.has(c.key) ? edited(byKey.get(c.key)!) : undefined;
    return { duty: dutyOfType(typeOf(c.entries[0] ?? { text: c.title })), key: c.key, title: o?.title ?? w?.title ?? c.title.trim(), how: progress(c, w?.how, o?.next), ...(c.due ? { due: c.due } : {}), entries: c.entries };
  });

  // 건수는 여기서 정한다: 업무(줄기) 하나에 한 건 + 처리 기록 + 장부·승인 사실은 묶어서 한 건. 아래에서 줄을 어떻게 나누든 합은 같다.
  const by = new Map<WorkType, Work[]>();
  for (const w of all) if (!going.has(w.key)) { const k = typeOf(w.entries[0] ?? w.before[0] ?? { text: w.title }); by.set(k, [...(by.get(k) ?? []), w]); }
  const evs = looseEvents(wl, start, end), facts = new Map<DraftKind, Fact>();   // facts = 보고서에서 빼지 않은 장부·승인 사실
  // 초안에서 온 일지와 초안을 근거로 붙인 일지는 장부·승인 건수와 같은 일이다: 건수를 이미 셌으면 0, 자료가 없으면 초안에 적힌 건수.
  const actsOf = (w: Work) => w.entries.filter((e) => said.get(e.id) !== null).reduce((n, e) => n + (e.drafts?.length ? e.drafts.reduce((m, d) => m + (facts.has(draftKind(d.id)) ? 0 : d.n), 0) : 1), 0)
    + w.bare.filter((t) => said.get(t.id) !== null).length + (w.closedOn && said.get(w.key) !== null ? 1 : 0);
  const done = WORK_TYPES.flatMap((type): DoneRow[] => {
    const ev = evs.filter((x) => EVENT_TYPE[x.type] === type), fact = extra[type], duty = dutyOfType(type), xs = by.get(type) ?? [];
    const isDraft = (w: Work) => !!fact && w.entries.length > 0 && w.entries.every((e) => isDraftOf(e, fact.draft)), drafts = xs.filter(isDraft);
    const state = fact ? factState(drafts.flatMap((w) => w.entries), said) : "뺌", live = xs.filter((w) => !gone(w)), ex = state === "그대로" ? fact : undefined;
    if (fact && state !== "뺌") facts.set(fact.draft, fact);
    const exN = ex && !live.some((w) => w.entries.some((e) => e.drafts?.some((d) => !d.made && draftKind(d.id) === ex.draft))) ? 1 : 0;   // 직접 쓴 일지에 붙였으면 그 일지가 그 업무다
    if (!live.length && !ev.length && !ex) return [];
    const best = (es: Entry[]) => [...es].sort((a, b) => richness(b) - richness(a) || entryOrder(b, a))[0];
    const rich = (w: Work) => Math.max(0, ...w.entries.map((e) => told(e).filter((x) => x?.trim()).length));
    const row = (title: string, how: string, n: number, ws: Work[], more: string[] = []): DoneRow => {
      const days = [...ws.flatMap((w) => [...w.entries.map((e) => (e.date < start ? e.detail?.resultDate ?? e.detail?.decision?.date ?? start : e.date)), ...w.bare.map((t) => t.doneOn!), ...(w.closedOn ? [w.closedOn] : [])]), ...more].sort();
      return { duty, type, title, how, n, first: days[0] ?? start, last: days.at(-1) ?? end, entries: ws.filter((w) => !isDraft(w)).flatMap((w) => w.entries) };
    };
    const howOf = (w: Work) => { const e = best(w.entries.length ? w.entries : w.before); return e ? join([same(e.text) === same(w.title) ? "" : e.text, ...told(e)]) : ""; };
    // 고친 줄: 보고서에서 한 줄이면 첫 장에서도 한 줄.
    const lines = new Map<string, Work[]>();
    for (const w of live) { const x = edited(w); if (x) lines.set(x.line, [...(lines.get(x.line) ?? []), w]); }
    const plain = live.filter((w) => !edited(w)), own0 = plain.filter((w) => !isDraft(w) || rich(w));
    const picked = (picks[duty] ?? []).flatMap((id) => own0.filter((w) => w.entries.some((e) => e.id === id)));
    const own = [...new Set(picked.length ? picked : own0.length > 1 ? own0.filter((w) => rich(w)).sort((a, b) => rich(b) - rich(a)).slice(0, OWN) : [])];
    const rest = plain.filter((w) => !own.includes(w)), say = rest.filter((w) => !isDraft(w) || rich(w)), count = (ws: Work[]) => ws.filter((w) => !isDraft(w)).length;
    let factN = state === "고침" ? 1 : 0;   // 초안을 모두 고쳤으면 고친 줄이 그 한 건
    const rows = [...lines.values()].map((ws) => { const x = edited(ws[0]!)!, f = ws.some(isDraft) ? factN : 0; factN -= f; return row(x.title ?? ws[0]!.title, (x.how ?? howOf(ws[0]!)) || "처리 완료", count(ws) + f, ws); });
    rows.push(...own.map((w) => row(w.title, howOf(w) || "처리 완료", count([w]), [w])));
    if (rest.length || ev.length || ex) {
      const lead = best(say.flatMap((w) => w.entries)), names = [...new Set(ev.map((x) => EVENT_NAME[x.type]))].map((n) => `${n} ${cnt(ev.filter((x) => EVENT_NAME[x.type] === n).length)}회`);
      const text = lead ? join([lead.text, ...told(lead)]) : say[0] ? join([say[0].title, howOf(say[0])]) : "";
      rows.push(row(type, join([say.length > 1 ? `${text} 외 ${cnt(say.length - 1)}건` : text, ...names, ex?.text]), count(rest) + ev.length + exN, rest, [...ev.map((x) => x.date), ...(ex ? [ex.first, ex.last] : [])]));
    }
    return rows;
  }).sort((a, b) => DUTIES.indexOf(a.duty) - DUTIES.indexOf(b.duty));

  const kept = keptSummary(keptRows(full, start, end, today));
  const acts = new Map<Duty, number>(), act = (d: Duty, n: number) => acts.set(d, (acts.get(d) ?? 0) + n);
  const cardDuty = new Map(cards.map((c) => [c.key, dutyOfType(typeOf(c.entries[0] ?? { text: c.title }))]));
  for (const w of all) act(cardDuty.get(w.key) ?? dutyOfType(typeOf(w.entries[0] ?? w.before[0] ?? { text: w.title })), actsOf(w));
  for (const x of evs) act(DUTY_OF[EVENT_TYPE[x.type]], 1);
  for (const [type, f] of Object.entries(extra) as [WorkType, Fact][]) if (facts.has(f.draft)) act(dutyOfType(type), f.n);
  const duties = DUTIES.map((duty): DutyCount => {
    const d = done.filter((x) => x.duty === duty).reduce((n, x) => n + x.n, 0), o = ongoing.filter((x) => x.duty === duty).length;
    const ks = kept.filter((k) => dutyOfType(typeOf({ text: k.task })) === duty);
    return { duty, acts: acts.get(duty) ?? 0, done: d, ongoing: o, kept: ks.reduce((n, k) => n + k.kept, 0), keptAll: ks.reduce((n, k) => n + k.total, 0) };
  });
  return { duties, done, ongoing };
}

export interface DayRow { duty: Duty; title: string; how: string; from: string | null; to: string | null }
const minOf = (hm: string) => +hm.slice(0, 2) * 60 + +hm.slice(3, 5), hmOf = (m: number) => `${String(Math.floor(m / 60)).padStart(2, "0")}:${String(m % 60).padStart(2, "0")}`;
const FACT_TITLE: Partial<Record<DraftKind, string>> = { 전표: "전표 입력", "관리팀 승인": "지급요청 확인" };
type When = Pick<DayRow, "from" | "to">;
/** 일일 업무 보고의 처리 내역: 업무마다 시작·끝 시각. 시각은 업무 시간 표와 같은 계산(worktime.ts)이고, 시각을 모르는 일은 뒤에 시각 없이. */
export function dayRows(wl0: Worklog, lg: Ledger | null, day: string, { said = new Map(), extra = {} }: { said?: Said; extra?: Extra } = {}): DayRow[] {
  const wl = forReport(wl0), byId = new Map(wl.entries.map((e) => [e.id, e])), loose = new Map(looseEvents(wl, day, day).map((x) => [x.id, x]));
  const { spans } = dayTimes(wl, lg, day), rows: DayRow[] = [], seen = new Set<string>(), none: When = { from: null, to: null };
  const open = new Set(ongoingAt(wl, day).flatMap((c) => c.entries.map((e) => e.id))), ws = works(wl, day, day), bare = new Map(ws.flatMap((w) => w.bare).map((t) => [t.id, t]));
  const mine = wl.entries.filter((e) => !e.deleted && e.date === day), draftsOf = (k: DraftKind) => mine.filter((e) => isDraftOf(e, k));
  const put = (id: string, x: { duty: Duty; title: string; how: string }, t: When) => { seen.add(id); const y = said.get(id); if (y !== null) rows.push({ duty: x.duty, title: y?.title ?? x.title, how: y?.how ?? x.how, from: t.from, to: t.to }); };
  const add = (e: Entry, t: When) => {
    const fixed = e.minutes, from = fixed !== undefined && t.to && minOf(t.to) >= fixed ? hmOf(minOf(t.to) - fixed) : t.from;
    put(e.id, { duty: dutyOf(e, wl), title: e.text.trim(), how: join(told(e)) || (open.has(e.id) ? "진행 중" : "처리 완료") }, { from, to: t.to });
  };
  const voucher = factState(draftsOf("전표"), said), vs = [...spans].filter(([x]) => x.kind === "전표").map(([, t]) => t);
  for (const [x, t] of spans) {
    const e = x.entry ? byId.get(x.entry) : undefined;
    if (x.kind === "전표") { if (voucher === "그대로") rows.push({ duty: "회계·세무", title: FACT_TITLE.전표!, how: `전표 ${cnt(x.n ?? 0)}건 입력(${x.text.split(" · ").slice(1).join(" · ")})`, from: t.from, to: t.to }); }
    else if (e) add(e, t);
    else if (x.kind === "처리") { const ev = x.ev ? loose.get(x.ev) : undefined; if (ev) rows.push({ duty: DUTY_OF[EVENT_TYPE[ev.type]], title: EVENT_NAME[ev.type], how: "처리 완료", from: t.from, to: t.to }); }
    else if (x.todo && bare.has(x.todo)) put(x.todo, { duty: dutyOf({ text: x.text }, wl), title: x.text.trim(), how: "처리 완료" }, t);
  }
  // 전표 초안 일지는 위의 전표 입력 줄과 같은 일이라 적지 않는다. 보고서에서 글을 고쳤으면 그 글을 전표 입력 시각으로.
  for (const e of mine.filter((e) => !seen.has(e.id) && !(lg && voucher === "그대로" && onlyVoucherDraft(e))).sort(entryOrder))
    add(e, isDraftOf(e, "전표") && vs.length ? { from: vs[0]!.from, to: vs.at(-1)!.to } : none);
  for (const t of bare.values()) if (!seen.has(t.id)) put(t.id, { duty: dutyOf({ text: t.title }, wl), title: t.title.trim(), how: "처리 완료" }, none);
  for (const w of ws) if (w.closedOn) put(w.key, { duty: dutyOf(w.before[0] ?? { text: w.title }, wl), title: w.title, how: "처리 완료" }, none);
  // 시각을 모르는 장부 전표·지급요청 승인.
  for (const [type, f] of Object.entries(extra) as [WorkType, Fact][])
    if (!draftsOf(f.draft).length && !(f.draft === "전표" && vs.length)) rows.push({ duty: DUTY_OF[type], title: FACT_TITLE[f.draft] ?? type, how: f.text, ...none });
  return rows;
}

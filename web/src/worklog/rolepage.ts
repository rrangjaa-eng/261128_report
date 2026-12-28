// 대표용 업무 보고 첫 장의 계산(사용자 2026-12-25 「업무가 진행됐다는 것만 보여주는 거야」): 업무 구분 다섯의 건수, 처리한 업무, 진행 중인 업무.
// 그리기는 paper.ts. 한 건 = 한 줄기(thread.ts)이고, 진행 중인지는 진행 건 카드(board.ts)와 같은 규칙으로 정한다. 적힌 글만 쓰고 지어내지 않는다.
// 대표가 정할 것·결재 요청은 싣지 않는다.
import { cnt } from "../calc/money";
import { BATCH_HOW, batchOf, batchText, KIND_TYPE, matched, KINDS, pureKind, type Extra } from "./batch";
import type { Card } from "./board";
import { works, type Work } from "./draft";
import { byTime, draftDate, draftKind, madeKind, onlyVoucherDraft, splitVouchers, type DraftKind } from "./drafts";
import { DUTIES, DUTY_OF, dutyOf, type Duty, type DutyPicks } from "./duty";
import { looseEvents } from "./events";
import { asOf, ongoingAt } from "./matter";
import { keptRows, keptSummary } from "./measures";
import type { Entry, SiteEventType, Worklog } from "./model";
import { entryOrder, forReport } from "./model";
import { seoul } from "./flow";
import { ledgerCount, type Ledger } from "./ledger";
import { dayTimes } from "./worktime";
import { EVENT_TYPE, guessType, WORK_TYPES, type WorkType } from "./worktype";

/** acts = 처리 건수(이 기간에 실제로 처리한 수: 일지 기록·끝낸 할 일·전표·승인마다 하나), done·ongoing = 업무 수(이어진 일은 몇 번을 처리해도 하나). */
/** types = 처리 건수를 업무 종류로 나눈 것(많은 것부터). 합은 acts 와 같다. */
export interface TypeCount { type: WorkType; n: number; days: Map<string, number>; what: string[] }   // days = 처리한 날짜별 건수(합은 n), what = 그 종류로 처리한 것(자료에서 센 건수, 일지에 적은 업무 이름. 뺀 업무는 없음)
export interface DutyCount { duty: Duty; acts: number; types: TypeCount[]; done: number; ongoing: number; kept: number; keptAll: number }
export interface DoneRow { duty: Duty; type: WorkType; title: string; how: string; n: number; first: string; last: string; entries: Entry[] }
export interface OngoingRow { duty: Duty; key: string; title: string; how: string; due?: string; entries: Entry[]; own: { title: boolean; how: boolean } }   // own = 보고서에서 직접 고친 칸(줄이지 않음)
export interface RolePage { duties: DutyCount[]; done: DoneRow[]; ongoing: OngoingRow[] }
/** 날짜별 처리 건수(업무 구분 모두). 합은 보고서의 처리 건수 계와 같다. */
export function actsByDay(p: RolePage): Map<string, number> {
  const out = new Map<string, number>();
  for (const d of p.duties) for (const t of d.types) for (const [day, n] of t.days) out.set(day, (out.get(day) ?? 0) + n);
  return out;
}

const EVENT_NAME: Record<SiteEventType, string> = { "이체 파일": "대량이체", "대표 보고 인쇄": "대표 보고 작성", "경영관리 보고 인쇄": "보고 근거 대조", "대표 보고 고침": "대표 보고 수정", "자료 수집": "" };

const same = (x: string) => x.replace(/[.\s]/g, "");
/** 글을 쉼표로 잇는다: 빈 것과 앞의 글에 이미 든 것은 빼고, 끝의 마침표는 지운다. */
export const join = (xs: (string | undefined)[]) => {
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
const OWN = 2;   // 결과·조치를 적은 업무는 업무 종류마다 둘까지 따로 한 줄(승인 시안), 나머지는 모아서 한 줄
export interface RoleOpts { today: string; picks?: DutyPicks; shown?: Set<string>; extra?: Extra; said?: Said }
export function rolePage(wl0: Worklog, start: string, end: string, { today, picks = {}, shown, extra = {}, said = new Map() }: RoleOpts): RolePage {
  const full = forReport(wl0), wl = asOf(full, end);
  const typeOf = (e: Pick<Entry, "text"> & Partial<Entry>) => guessType(e, wl).type, dutyOfType = (x: WorkType) => DUTY_OF[x];
  const all = works(wl, start, end, { shown }), byKey = new Map(all.map((w) => [w.key, w]));
  const ids = (w: Work) => [...w.entries.map((e) => e.id), ...w.bare.map((t) => t.id)];
  const gone = (w: Work) => ids(w).every((id) => said.get(id) === null), edited = (w: Work) => ids(w).map((id) => said.get(id)).find(Boolean) ?? undefined;
  const cards = ongoingAt(wl, end), going = new Set(cards.map((c) => c.key));
  const ongoing = cards.filter((c) => said.get(`o:${c.key}`) !== null && !(byKey.has(c.key) && gone(byKey.get(c.key)!))).map((c): OngoingRow => {
    const o = said.get(`o:${c.key}`), w = byKey.has(c.key) ? edited(byKey.get(c.key)!) : undefined;
    return { duty: dutyOfType(typeOf(c.entries[0] ?? { text: c.title })), key: c.key, title: o?.title ?? w?.title ?? c.title.trim(), how: progress(c, w?.how, o?.next), ...(c.due ? { due: c.due } : {}), entries: c.entries, own: { title: !!(o?.title ?? w?.title), how: !!(o?.next ?? w?.how) } };
  });

  // 건수는 여기서 정한다: 업무(줄기) 하나에 한 건 + 처리 기록 + 장부 전표·승인은 종류마다 묶어서 한 건. 아래에서 줄을 어떻게 나누든 합은 같다.
  const pures = new Map(all.map((w) => [w, pureKind(w, going.has(w.key), start, end)])), by = new Map<WorkType, Work[]>();
  const homeType = (w: Work) => { const k = pures.get(w); return k ? KIND_TYPE[k] : typeOf(w.entries[0] ?? w.before[0] ?? { text: w.title }); };
  for (const w of all) if (!going.has(w.key)) { const k = homeType(w); by.set(k, [...(by.get(k) ?? []), w]); }
  const evs = looseEvents(wl, start, end), hidden = (id: string) => said.get(id) === null, sumOf = (xs: number[]) => xs.reduce((n, x) => n + x, 0);
  const batch = new Map(KINDS.map((k) => [k, batchOf(k, extra[k], all.flatMap((w) => w.entries), start, end, hidden)]));
  const inWorks = (k: DraftKind, ws: Work[]) => sumOf(ws.flatMap((w) => w.entries).filter((e) => !hidden(e.id)).map((e) => matched(batch.get(k)!, e.id)));
  const leftOf = (k: DraftKind) => sumOf([...batch.get(k)!.left.values()]);
  /** 이 기간의 처리 날짜: 앞 기간에 적은 일지면 이 기간에 결과를 확인했거나 결정한 날. */
  const dayOf = (e: Entry) => (e.date < start ? [e.detail?.resultDate, e.detail?.decision?.date].find((d) => d && d >= start && d <= end) ?? start : e.date);
  const linked = (ws: Work[]) => KINDS.map((k) => inWorks(k, ws) && batchText(k, inWorks(k, ws))).filter((x): x is string => !!x);
  const rich = (w: Work) => Math.max(0, ...w.entries.map((e) => told(e).filter((x) => x?.trim()).length));
  const done = WORK_TYPES.flatMap((type): DoneRow[] => {
    const ev = evs.filter((x) => EVENT_TYPE[x.type] === type), duty = dutyOfType(type), live = (by.get(type) ?? []).filter((w) => !gone(w));
    const isDraft = (w: Work) => !!pures.get(w), kinds = KINDS.filter((k) => KIND_TYPE[k] === type);
    // 묶음 가운데 고치지 않은 것이 하나라도 있으면 묶음 줄에서 세고, 모두 고쳤으면 고친 첫 줄이 그 한 건.
    const whole = kinds.filter((k) => leftOf(k) > 0 || live.some((w) => pures.get(w) === k && !edited(w)));
    const moved = new Set(kinds.filter((k) => !whole.includes(k)));
    if (!live.length && !ev.length && !whole.length) return [];
    const best = (es: Entry[]) => [...es].sort((a, b) => richness(b) - richness(a) || entryOrder(b, a))[0];
    const row = (title: string, how: string, n: number, ws: Work[], more: string[] = []): DoneRow => {
      const days = [...ws.flatMap((w) => [...w.entries.map(dayOf), ...w.bare.map((t) => t.doneOn!)]), ...more].sort();
      return { duty, type, title, how, n, first: days[0] ?? start, last: days.at(-1) ?? end, entries: ws.filter((w) => !isDraft(w)).flatMap((w) => w.entries) };
    };
    const howOf = (w: Work) => { const e = best(w.entries.length ? w.entries : w.before); return e ? join([same(e.text) === same(w.title) ? "" : e.text, ...told(e), ...(isDraft(w) ? [] : linked([w]).filter((x) => !same(w.title).includes(same(x))))]) : ""; };
    // 고친 줄: 보고서에서 한 줄이면 첫 장에서도 한 줄.
    const lines = new Map<string, Work[]>();
    for (const w of live) { const x = edited(w); if (x) lines.set(x.line, [...(lines.get(x.line) ?? []), w]); }
    const plain = live.filter((w) => !edited(w)), own0 = plain.filter((w) => !isDraft(w) || rich(w));
    const picked = (picks[duty] ?? []).flatMap((id) => own0.filter((w) => w.entries.some((e) => e.id === id)));
    const own = [...new Set(picked.length ? picked : own0.length > 1 ? own0.filter((w) => rich(w)).sort((a, b) => rich(b) - rich(a)).slice(0, OWN) : [])];
    const rest = plain.filter((w) => !own.includes(w)), say = rest.filter((w) => !isDraft(w) || rich(w)), count = (ws: Work[]) => ws.filter((w) => !isDraft(w)).length;
    const rows = [...lines.values()].map((ws) => {
      const x = edited(ws[0]!)!, ks = [...moved].filter((k) => ws.some((w) => pures.get(w) === k));
      ks.forEach((k) => moved.delete(k));
      return row(x.title ?? ws[0]!.title, (x.how ?? howOf(ws[0]!)) || "처리 완료", count(ws) + ks.length, ws);
    });
    rows.push(...own.map((w) => row(w.title, howOf(w) || "처리 완료", count([w]), [w])));
    if (rest.length || ev.length || whole.length) {
      const lead = best(say.flatMap((w) => w.entries)), names = [...new Set(ev.map((x) => EVENT_NAME[x.type]))].map((n) => `${n} ${cnt(ev.filter((x) => EVENT_NAME[x.type] === n).length)}회`);
      const text = lead ? join([lead.text, ...told(lead)]) : say[0] ? join([say[0].title, howOf(say[0])]) : "";
      const hosts = rest.filter((w) => !isDraft(w)), plainDrafts = plain.filter(isDraft);
      const batches = KINDS.map((k) => (kinds.includes(k) ? leftOf(k) + inWorks(k, plainDrafts) : 0) + inWorks(k, hosts)).map((n, i) => (n ? batchText(KINDS[i]!, n) : ""));
      rows.push(row(type, join([say.length > 1 ? `${text} 외 ${cnt(say.length - 1)}건` : text, ...names, ...batches]), count(rest) + ev.length + whole.length, rest, [...ev.map((x) => x.date), ...kinds.flatMap((k) => [...batch.get(k)!.left.keys()])]));
    }
    return rows;
  }).sort((a, b) => DUTIES.indexOf(a.duty) - DUTIES.indexOf(b.duty));

  const kept = keptSummary(keptRows(full, start, end, today));
  // 처리 건수는 업무 종류마다 세고, 업무 구분의 건수는 그 합이다.
  const acts = new Map<WorkType, Map<string, number>>(), act = (x: WorkType, day: string, n: number) => { const m = acts.get(x) ?? new Map<string, number>(); if (n) acts.set(x, m.set(day, (m.get(day) ?? 0) + n)); };
  const cardType = new Map(cards.map((c) => [c.key, typeOf(c.entries[0] ?? { text: c.title })]));
  // 초안을 넣기만 한 일지는 짝지은 건수, 직접 쓴 일지는 기록 하나(근거로 붙인 건수가 더 많으면 그 건수).
  for (const w of all) {
    const type = cardType.get(w.key) ?? homeType(w);
    for (const e of w.entries.filter((x) => !hidden(x.id))) {
      const days = KINDS.flatMap((k) => [...(batch.get(k)!.of.get(e.id) ?? [])]);
      if (days.length) for (const [d, n] of days) act(type, d, n); else if (!pures.get(w)) act(type, dayOf(e), 1);
    }
    for (const x of w.bare.filter((v) => !hidden(v.id))) act(type, x.doneOn!, 1);
  }
  for (const x of evs) act(EVENT_TYPE[x.type], x.date, 1);
  for (const k of KINDS) for (const [d, n] of batch.get(k)!.left) act(KIND_TYPE[k], d, n);
  const whatOf = (type: WorkType) => {
    const ws = all.filter((w) => !gone(w) && (cardType.get(w.key) ?? homeType(w)) === type), hosts = ws.filter((w) => !pures.get(w));
    const counts = KINDS.filter((k) => KIND_TYPE[k] === type).map((k) => [k, leftOf(k) + inWorks(k, ws.filter((w) => pures.get(w) === k))] as const).filter(([, n]) => n).map(([k, n]) => batchText(k, n));
    const names = hosts.sort((a, b) => rich(b) - rich(a) || b.entries.length - a.entries.length).map((w) => (edited(w)?.title ?? said.get(`o:${w.key}`)?.title ?? w.title).trim());
    return [...new Set([...counts, ...names, ...evs.filter((x) => EVENT_TYPE[x.type] === type).map((x) => EVENT_NAME[x.type])])];
  };
  const duties = DUTIES.map((duty): DutyCount => {
    const d = done.filter((x) => x.duty === duty).reduce((n, x) => n + x.n, 0), o = ongoing.filter((x) => x.duty === duty).length;
    const ks = kept.filter((k) => dutyOfType(typeOf({ text: k.task })) === duty);
    const types = WORK_TYPES.filter((x) => dutyOfType(x) === duty && acts.has(x)).map((type): TypeCount => { const days = acts.get(type)!; return { type, n: sumOf([...days.values()]), days, what: whatOf(type) }; }).sort((a, b) => b.n - a.n);
    return { duty, acts: sumOf(types.map((x) => x.n)), types, done: d, ongoing: o, kept: ks.reduce((n, k) => n + k.kept, 0), keptAll: ks.reduce((n, k) => n + k.total, 0) };
  });
  return { duties, done, ongoing };
}

export interface DayRow { duty: Duty; title: string; how: string; from: string | null; to: string | null }
const BATCH_TITLE: Record<DraftKind, string> = { 전표: "전표 입력", "자금계획 등록": "자금계획 등록", "관리팀 승인": "지급요청 확인", "대표 승인": "지급요청 대표 승인", "프로젝트 수익 확인": "프로젝트 수익 확인" };
/** 일일 업무 보고의 처리 내역: 업무마다 한 줄. 시각은 실제로 기록된 시각만(사용자 2026-12-25 「추천안대로 해」): 여러 번 기록했으면 첫 기록 ~ 마지막 기록, 한 번이면 그 시각.
 *  동시에 한 업무는 겹친 그대로 나온다. 시작 시각을 짐작하지 않는다(앞 기록부터 세는 업무 시간은 본인 화면 worktime.ts 에서만). 시각을 모르는 일은 뒤에. */
export function dayRows(wl0: Worklog, lg: Ledger | null, day: string, { said = new Map(), extra = {}, shown }: Pick<RoleOpts, "said" | "extra" | "shown"> = {}): DayRow[] {
  const wl = forReport(wl0), ws = works(wl, day, day, { shown }), going = new Set(ongoingAt(wl, day).map((c) => c.key)), hidden = (id: string) => said.get(id) === null;
  const pures = new Set(ws.filter((w) => pureKind(w, going.has(w.key), day, day))), entries = ws.flatMap((w) => w.entries);
  const batch = new Map(KINDS.map((k) => [k, batchOf(k, extra[k], entries, day, day, hidden)]));
  const leftOf = (k: DraftKind) => batch.get(k)!.left.get(day) ?? 0, inEntry = (k: DraftKind, e: Entry) => matched(batch.get(k)!, e.id);
  // 기록된 시각(다른 날 적었거나 파일로 넣은 일지처럼 시각이 일한 시각이 아닌 것은 dayTimes 가 뺀다).
  const at = new Map<string, string>(), evAt = new Map<string, string>();
  for (const [x, t] of dayTimes(wl, lg, day).at) { const id = x.entry ?? x.todo; if (id) at.set(id, t); else if (x.ev) evAt.set(x.ev, t); }
  // 처리 기록을 옮긴 일지는 옮긴 시각이 아니라 처리한 시각. 그 기록이 없거나 다른 날이면 모르는 것.
  const evById = new Map((wl.events ?? []).map((x) => [x.id, x]));
  for (const e of entries) if (e.fromEvent) { const x = evById.get(e.fromEvent), [d, hm] = x ? seoul(x.at) : []; if (hm && d === day && e.date === day) at.set(e.id, hm); else at.delete(e.id); }
  const vs = (lg?.vouchers ?? []).filter((v) => v.inserted === day).sort(byTime), allTimes = vs.map((v) => v.time);
  const linksOf = (es: Entry[]) => es.flatMap((e) => (e.drafts ?? []).filter((d) => draftKind(d.id) === "전표" && draftDate(d.id) === day));
  // 일지가 가져간 전표의 입력 시각. 시각이 없는 예전 연결은 그날 전표를 혼자 다 가져갔을 때만 안다.
  const linkTimes = (es: Entry[]) => { const ls = linksOf(es); return ls.every((l) => l.at) ? ls.flatMap((l) => l.at!) : ls.reduce((n, l) => n + l.n, 0) >= vs.length ? allTimes : []; };
  const rows: (DayRow & { times: string[] })[] = [], byLine = new Map<string, DayRow & { times: string[] }>();
  const add = (duty: Duty, title: string, how: string, times: (string | undefined)[]) => { const r = { duty, title, how, from: null, to: null, times: times.filter((x): x is string => !!x) }; rows.push(r); return r; };

  // 전표 줄은 초안을 그대로 넣은 일지와 짝 없는 건수. 다른 일지에 짝지은 전표는 그 일지 줄에 제 입력 시각과 함께.
  const inVoucher = (w: Work) => vs.length > 0 && pures.has(w) && w.entries.every((e) => onlyVoucherDraft(e) && !said.has(e.id));
  const vEntries = ws.filter(inVoucher).flatMap((w) => w.entries), vN = leftOf("전표") + vEntries.reduce((n, e) => n + inEntry("전표", e), 0);
  if (vN) {
    const c = lg ? ledgerCount(lg, day, day) : undefined;
    // 남이 가져간 전표가 있으면 그 몫을 뺀 시각만. 어느 전표인지 분명하지 않으면 적지 않는다.
    const others = linksOf(entries.filter((e) => !vEntries.includes(e))), mine = splitVouchers(vs, others);
    add("회계·세무", BATCH_TITLE.전표, `${batchText("전표", vN)}${c?.n === vN ? `(${c.bySrc.map((x) => `${x.src} ${cnt(x.n)}`).join(" · ")})` : ""}`, mine.sure ? mine.left.map((v) => v.time) : []);
  }
  for (const w of ws) {
    const es = w.entries.filter((e) => !hidden(e.id)), bare = w.bare.filter((t) => !hidden(t.id));
    if (inVoucher(w) || (!es.length && !bare.length)) continue;
    const times = [...es.map((e) => at.get(e.id)), ...bare.map((t) => at.get(t.id)), ...linkTimes(es)];
    const x = [...es.map((e) => e.id), ...bare.map((t) => t.id), w.key].map((id) => said.get(id)).find(Boolean), line = x && byLine.get(x.line);
    if (line) { line.times.push(...times.filter((v): v is string => !!v)); continue; }   // 보고서에서 한 줄로 모은 일은 여기서도 한 줄
    const title = es.length + bare.length === 1 ? (es[0]?.text ?? bare[0]!.title).trim() : w.title, not = (v: string) => (same(v) === same(title) ? "" : v);
    const did = pures.has(w) ? [] : KINDS.map((k) => es.reduce((n, e) => n + inEntry(k, e), 0)).map((n, i) => (n ? batchText(KINDS[i]!, n) : "")).filter((v) => v && !same(title).includes(same(v)));
    const how = join([...es.flatMap((e) => [not(e.text), ...told(e)]), ...bare.map((t) => not(t.title)), ...did]) || join(es.map((e) => { const k = madeKind(e); return k && BATCH_HOW[k]; })) || (going.has(w.key) ? "진행 중" : "처리 완료");
    const r = add(dutyOf(es[0] ?? w.before[0] ?? { text: title }, wl), x?.title ?? title, x?.how ?? how, times);
    if (x) byLine.set(x.line, r);
  }
  const evs = looseEvents(wl, day, day);
  for (const type of new Set(evs.map((x) => x.type))) { const xs = evs.filter((x) => x.type === type); add(DUTY_OF[EVENT_TYPE[type]], EVENT_NAME[type], xs.length > 1 ? `${cnt(xs.length)}회 처리` : "처리 완료", xs.map((x) => evAt.get(x.id))); }
  for (const k of KINDS) if (k !== "전표" && leftOf(k)) add(DUTY_OF[KIND_TYPE[k]], BATCH_TITLE[k], batchText(k, leftOf(k)), []);

  return rows.map(({ times, ...r }): DayRow => { const t = [...times].sort(), a = t[0] ?? null, b = t.at(-1) ?? null; return { ...r, from: a !== b ? a : null, to: b }; })
    .sort((a, b) => (a.from ?? a.to ?? "99").localeCompare(b.from ?? b.to ?? "99") || (a.to ?? "99").localeCompare(b.to ?? "99"));
}

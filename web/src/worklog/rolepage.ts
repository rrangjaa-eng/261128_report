// 대표용 업무 보고 첫 장의 계산(사용자 2026-12-25 「업무가 진행됐다는 것만 보여주는 거야」): 업무 구분 다섯의 건수, 처리한 업무, 진행 중인 업무.
// 그리기는 paper.ts. 한 건 = 한 줄기(thread.ts)이고, 진행 중인지는 진행 건 카드(board.ts)와 같은 규칙으로 정한다. 적힌 글만 쓰고 지어내지 않는다.
// 대표가 정할 것·결재 요청은 싣지 않는다.
import { cnt } from "../calc/money";
import { batchOf, batchText, KIND_TYPE, KINDS, pureKind, type Extra } from "./batch";
import type { Card } from "./board";
import { works, type Work } from "./draft";
import { onlyVoucherDraft, type DraftKind } from "./drafts";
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

  // 건수는 여기서 정한다: 업무(줄기) 하나에 한 건 + 처리 기록 + 장부 전표·승인은 종류마다 묶어서 한 건. 아래에서 줄을 어떻게 나누든 합은 같다.
  const pures = new Map(all.map((w) => [w, pureKind(w, going.has(w.key))])), by = new Map<WorkType, Work[]>();
  const homeType = (w: Work) => { const k = pures.get(w); return k ? KIND_TYPE[k] : typeOf(w.entries[0] ?? w.before[0] ?? { text: w.title }); };
  for (const w of all) if (!going.has(w.key)) { const k = homeType(w); by.set(k, [...(by.get(k) ?? []), w]); }
  const evs = looseEvents(wl, start, end), hidden = (id: string) => said.get(id) === null, sumOf = (xs: number[]) => xs.reduce((n, x) => n + x, 0);
  const batch = new Map(KINDS.map((k) => [k, batchOf(k, extra[k], all.flatMap((w) => w.entries), start, end, hidden)]));
  const inWorks = (k: DraftKind, ws: Work[]) => sumOf(ws.flatMap((w) => w.entries).filter((e) => !hidden(e.id)).map((e) => batch.get(k)!.of.get(e.id) ?? 0));
  const leftOf = (k: DraftKind) => sumOf([...batch.get(k)!.left.values()]);
  const linked = (ws: Work[]) => KINDS.map((k) => inWorks(k, ws) && batchText(k, inWorks(k, ws))).filter((x): x is string => !!x);
  const done = WORK_TYPES.flatMap((type): DoneRow[] => {
    const ev = evs.filter((x) => EVENT_TYPE[x.type] === type), duty = dutyOfType(type), live = (by.get(type) ?? []).filter((w) => !gone(w));
    const isDraft = (w: Work) => !!pures.get(w), kinds = KINDS.filter((k) => KIND_TYPE[k] === type);
    // 묶음 가운데 고치지 않은 것이 하나라도 있으면 묶음 줄에서 세고, 모두 고쳤으면 고친 첫 줄이 그 한 건.
    const whole = kinds.filter((k) => leftOf(k) > 0 || live.some((w) => pures.get(w) === k && !edited(w)));
    const moved = new Set(kinds.filter((k) => !whole.includes(k)));
    if (!live.length && !ev.length && !whole.length) return [];
    const best = (es: Entry[]) => [...es].sort((a, b) => richness(b) - richness(a) || entryOrder(b, a))[0];
    const rich = (w: Work) => Math.max(0, ...w.entries.map((e) => told(e).filter((x) => x?.trim()).length));
    const row = (title: string, how: string, n: number, ws: Work[], more: string[] = []): DoneRow => {
      const days = [...ws.flatMap((w) => [...w.entries.map((e) => (e.date < start ? e.detail?.resultDate ?? e.detail?.decision?.date ?? start : e.date)), ...w.bare.map((t) => t.doneOn!), ...(w.closedOn ? [w.closedOn] : [])]), ...more].sort();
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
  const acts = new Map<Duty, number>(), act = (d: Duty, n: number) => acts.set(d, (acts.get(d) ?? 0) + n);
  const cardDuty = new Map(cards.map((c) => [c.key, dutyOfType(typeOf(c.entries[0] ?? { text: c.title }))]));
  // 초안을 넣기만 한 일지는 짝지은 건수, 직접 쓴 일지는 기록 하나(근거로 붙인 건수가 더 많으면 그 건수).
  const actsOf = (w: Work) => sumOf(w.entries.filter((e) => !hidden(e.id)).map((e) => { const n = sumOf(KINDS.map((k) => batch.get(k)!.of.get(e.id) ?? 0)); return pures.get(w) ? n : Math.max(1, n); }))
    + w.bare.filter((t) => !hidden(t.id)).length + (w.closedOn && !hidden(w.key) ? 1 : 0);
  for (const w of all) act(cardDuty.get(w.key) ?? dutyOfType(homeType(w)), actsOf(w));
  for (const x of evs) act(DUTY_OF[EVENT_TYPE[x.type]], 1);
  for (const k of KINDS) act(dutyOfType(KIND_TYPE[k]), leftOf(k));
  const duties = DUTIES.map((duty): DutyCount => {
    const d = done.filter((x) => x.duty === duty).reduce((n, x) => n + x.n, 0), o = ongoing.filter((x) => x.duty === duty).length;
    const ks = kept.filter((k) => dutyOfType(typeOf({ text: k.task })) === duty);
    return { duty, acts: acts.get(duty) ?? 0, done: d, ongoing: o, kept: ks.reduce((n, k) => n + k.kept, 0), keptAll: ks.reduce((n, k) => n + k.total, 0) };
  });
  return { duties, done, ongoing };
}

export interface DayRow { duty: Duty; title: string; how: string; from: string | null; to: string | null }
const minOf = (hm: string) => +hm.slice(0, 2) * 60 + +hm.slice(3, 5), hmOf = (m: number) => `${String(Math.floor(m / 60)).padStart(2, "0")}:${String(m % 60).padStart(2, "0")}`;
const BATCH_TITLE: Record<DraftKind, string> = { 전표: "전표 입력", "관리팀 승인": "지급요청 확인", "대표 승인": "지급요청 대표 승인" };
type When = Pick<DayRow, "from" | "to">;
/** 일일 업무 보고의 처리 내역: 업무마다 시작·끝 시각. 시각은 업무 시간 표와 같은 계산(worktime.ts)이고, 시각을 모르는 일은 뒤에 시각 없이. */
export function dayRows(wl0: Worklog, lg: Ledger | null, day: string, { said = new Map(), extra = {} }: { said?: Said; extra?: Extra } = {}): DayRow[] {
  const wl = forReport(wl0), byId = new Map(wl.entries.map((e) => [e.id, e])), loose = new Map(looseEvents(wl, day, day).map((x) => [x.id, x]));
  const { spans } = dayTimes(wl, lg, day), rows: DayRow[] = [], seen = new Set<string>(), none: When = { from: null, to: null };
  const cards = ongoingAt(wl, day), going = new Set(cards.map((c) => c.key)), open = new Set(cards.flatMap((c) => c.entries.map((e) => e.id))), ws = works(wl, day, day), bare = new Map(ws.flatMap((w) => w.bare).map((t) => [t.id, t]));
  const mine = wl.entries.filter((e) => !e.deleted && e.date === day);
  const pure = new Set(ws.filter((w) => pureKind(w, going.has(w.key))).flatMap((w) => w.entries.map((e) => e.id)));
  const batch = new Map(KINDS.map((k) => [k, batchOf(k, extra[k], mine, day, day, (id) => said.get(id) === null)]));
  const leftOf = (k: DraftKind) => batch.get(k)!.left.get(day) ?? 0, inEntry = (k: DraftKind, e: Entry) => batch.get(k)!.of.get(e.id) ?? 0;
  const put = (id: string, x: { duty: Duty; title: string; how: string }, t: When) => { seen.add(id); const y = said.get(id); if (y !== null) rows.push({ duty: x.duty, title: y?.title ?? x.title, how: y?.how ?? x.how, from: t.from, to: t.to }); };
  // 전표 줄은 초안을 그대로 넣은 일지와 짝 없는 건수만. 다른 일지에 짝지은 전표는 그 일지 줄에 입력 시각과 함께.
  const vItems = [...spans].filter(([x]) => x.kind === "전표"), vs = vItems.map(([, t]) => t), whole: When | null = vs.length ? { from: vs[0]!.from, to: vs.at(-1)!.to } : null;
  const inVoucher = (e: Entry) => !!whole && pure.has(e.id) && onlyVoucherDraft(e) && said.get(e.id) === undefined;
  const vAll = vItems.reduce((n, [x]) => n + (x.n ?? 0), 0), vMine = leftOf("전표") + mine.filter(inVoucher).reduce((n, e) => n + inEntry("전표", e), 0);
  const add = (e: Entry, t: When) => {
    const v = whole && inEntry("전표", e) && !vMine ? whole : null, starts = [t, v].filter((x): x is When => !!x?.to);
    const at: When = v && starts.length > 1 ? { from: starts.some((x) => !x.from) ? null : starts.map((x) => x.from!).sort()[0]!, to: starts.map((x) => x.to!).sort().at(-1)! } : v ?? t;
    const fixed = e.minutes, from = fixed !== undefined && at.to && minOf(at.to) >= fixed ? hmOf(minOf(at.to) - fixed) : at.from;
    const did = pure.has(e.id) ? [] : KINDS.map((k) => (inEntry(k, e) ? batchText(k, inEntry(k, e)) : "")).filter((x) => x && !same(e.text).includes(same(x)));
    put(e.id, { duty: dutyOf(e, wl), title: e.text.trim(), how: join([...told(e), ...did]) || (open.has(e.id) ? "진행 중" : "처리 완료") }, { from, to: at.to });
  };
  const voucherRow = (n: number, src: string, t: When) => rows.push({ duty: "회계·세무", title: BATCH_TITLE.전표, how: `${batchText("전표", n)}${src}`, from: t.from, to: t.to });
  if (vMine && whole && vMine !== vAll) voucherRow(vMine, "", whole);
  for (const [x, t] of spans) {
    const e = x.entry ? byId.get(x.entry) : undefined;
    if (x.kind === "전표") { if (vMine && vMine === vAll) voucherRow(x.n ?? 0, `(${x.text.split(" · ").slice(1).join(" · ")})`, t); }
    else if (e) add(e, t);
    else if (x.kind === "처리") { const ev = x.ev ? loose.get(x.ev) : undefined; if (ev) rows.push({ duty: DUTY_OF[EVENT_TYPE[ev.type]], title: EVENT_NAME[ev.type], how: "처리 완료", from: t.from, to: t.to }); }
    else if (x.todo && bare.has(x.todo)) put(x.todo, { duty: dutyOf({ text: x.text }, wl), title: x.text.trim(), how: "처리 완료" }, t);
  }
  for (const e of mine.filter((e) => !seen.has(e.id) && !inVoucher(e)).sort(entryOrder)) add(e, none);
  for (const t of bare.values()) if (!seen.has(t.id)) put(t.id, { duty: dutyOf({ text: t.title }, wl), title: t.title.trim(), how: "처리 완료" }, none);
  for (const w of ws) if (w.closedOn) put(w.key, { duty: dutyOf(w.before[0] ?? { text: w.title }, wl), title: w.title, how: "처리 완료" }, none);
  // 시각을 모르는 장부 전표·지급요청 승인 가운데 짝 없는 건수.
  for (const k of KINDS) if (leftOf(k) && !(k === "전표" && whole)) rows.push({ duty: DUTY_OF[KIND_TYPE[k]], title: BATCH_TITLE[k], how: batchText(k, leftOf(k)), ...none });
  return rows;
}

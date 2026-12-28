// 업무 보고 초안: 기간 집계(aggregate.ts)를 보고 줄(Item)로. 문장은 입력한 칸을 그대로 잇는다.
// 지키는 것(사용자 요청 5): 금액을 절감·수익으로 바꾸거나 연간 환산하지 않음 / 내가 한 일과 경영진 결정을 따로 /
// 진행 중을 완료로 쓰지 않음 / 비교 자료가 없으면 증감을 만들지 않음 / 정기 운영만으로도 보고가 됨.
import type { Area, Entry, Evidence, EvidenceKey, Impact, Item, ItemEdit, Metric, Report, ReportKind, Todo, Worklog } from "./model";
import { AREAS, ROLE_NAME, TRIGGER_NAME, impactName, STATE_LABEL, entryOrder, forReport, nextsOf, plainPicks } from "./model";
import { aggregate, resultOrder, compareQty, confirmedText, md, periodOf, prevPeriod, shownIn, units, type Period, type Unit } from "./aggregate";
import { guessRole, guessTrigger } from "./duty";
import { BATCH_HOW } from "./batch";
import { madeKind } from "./drafts";
import type { Card } from "./board";
import { mainOrder, mainWhy, twins } from "./mainworks";
import { asOf, ongoingAt } from "./matter";
import { doneBy, threadIndex } from "./thread";
import { cnt, withUnit, wonT } from "../calc/money";
import { hash36 } from "../calc/payreq";

export const qtyText = (q: { item: string; amount: number; unit: string }) => `${q.item} ${withUnit(q.amount, q.unit)}`;
export const clip = (s: string, max = 80) => { const t = s.replace(/\s+/g, " ").trim(); return t.length > max ? t.slice(0, max - 1) + "…" : t; };

export function metricText(m: Metric): string {
  if (m.before != null && m.after != null) return `${m.name} ${withUnit(m.before, m.unit)} → ${withUnit(m.after, m.unit)}`;
  const v = m.value ?? m.after ?? m.before;
  return v == null ? m.name : `${m.name} ${withUnit(v, m.unit)}`;
}
export const entryText = (e: Entry) => `${e.text.trim()}${e.qty.length ? ` (${e.qty.map(qtyText).join(", ")})` : ""}${e.redo ? ` [재작업: ${e.redo.cause}${e.redo.dept?.trim() ? `·${e.redo.dept.trim()}` : ""}]` : ""}`;
export const decisionText = (e: Entry) => {
  const d = e.detail!.decision!;
  return `${d.by.trim()} ${d.what.trim() ? `「${d.what.trim()}」 ` : ""}${d.outcome} (${md(d.date)})`;
};

/** 근거 번호 → 원자료에 적힌 사실 한 줄(가-3: 예정돼 있던 사실). 화면이 모은 자료로 정해 준다. 날짜·금액은 원자료 값 그대로. */
export type FactsOf = (kind: EvidenceKey, id: string) => string | null;
let factsOf: FactsOf | null = null;
export const setFacts = (f: FactsOf | null) => { factsOf = f; };

/** 업무 이야기: 기존 상황 → 내 판단·조치(역할) → 확인된 결과 → 근거. 적힌 칸만. */
export function story(u: Pick<Unit, "entries">, end: string) {
  const es = u.entries.filter((e) => e.date <= end);
  const pick = (f: (e: Entry) => string | undefined) => es.map(f).filter((x): x is string => !!x?.trim()).map((x) => x.trim());
  const problem = pick((e) => e.detail?.problem);
  const actions = es.filter((e) => e.detail?.action?.trim()).map((e) => `${md(e.date)} ${e.detail!.action!.trim()}${e.detail!.role ? `(역할: ${e.detail!.role})` : ""}`);
  const results = es.filter((e) => e.detail?.result?.trim() && e.detail.resultDate && e.detail.resultDate <= end).sort(resultOrder).map((e) => `${e.detail!.result!.trim()} (${confirmedText(e.detail!)})`);
  const metricsRaw = es.flatMap((e) => e.detail?.metrics ?? []);
  const metrics = metricsRaw.map(metricText);
  const decisions = es.filter((e) => e.detail?.decision && e.detail.decision.date <= end).map(decisionText);
  const evs = es.flatMap((e) => e.detail?.evidence ?? []);
  const evidence = evs.map((x) => x.label.trim()).filter(Boolean);
  // 다시 찾을 수 있는 번호(가-8): 인쇄본 근거는 이것으로.
  const keys = [...new Set(evs.filter((x) => x.key?.id.trim()).map((x) => `${x.key!.kind} ${x.key!.id.trim()}`))];
  const facts = factsOf ? [...new Set(evs.filter((x) => x.key?.id.trim()).map((x) => factsOf!(x.key!.kind, x.key!.id.trim())).filter((x): x is string => !!x))] : [];
  const trigger = es.map((e) => e.detail?.trigger).find(Boolean) ?? null;
  const scope = pick((e) => e.detail?.scope);
  const impact = es.map((e) => e.detail?.impact).filter((x): x is Impact => !!x).at(-1) ?? null;
  return { problem, actions, results, metrics, metricsRaw, decisions, evidence, keys, facts, trigger, scope, impact, count: es.length };
}

const it = (key: string, sec: string, text: string, refs: string[], res?: string[]): Item => ({ key, sec, text, refs, ...(res ? { res } : {}) });
/** 이 줄에 결과가 실린 일지. */
const resOf = (es: Entry[], end: string) => es.filter((e) => e.detail?.result?.trim() && e.detail.resultDate && e.detail.resultDate <= end).map((e) => e.id);

/** 일지에 적은 금액 한 칸(원자료 값 하나만). 금액 옆 근거: 적은 원자료 → 근거 번호 → 둘 다 없으면 「본인 기록」(검토 나-9). */
const amountText = (x: Impact, keys: string[]) => `${impactName(x)} ${x.status ? `${x.status} ` : ""}${wonT(x.amount!)}(${x.basis?.trim() || keys.join(", ") || "본인 기록"})`;
/** 단위의 회사에 남은 것(가-1). */
export const impactOf = (u: Unit, end: string) => story(u, end).impact;

// ───────── 업무 한 줄(육하원칙) ─────────
// 사용자 2026-12-25 「성과라고 단정하지 말고 어떤 업무를 어떻게 했는지 육하원칙에 맞게」: 구분·결과 유무로 가르지 않고 한 일을 모두 같은 꼴로 싣는다.
// 문장은 「언제 [분야] 무엇을 — 이름: 값 — …」 꼴. 이름이 어느 칸(누가·어느 건·왜·어떻게·결과)인지는 paper.ts WORK_CELL 이 정한다. 적힌 칸만.

/** 프로젝트 번호 → 이름(화면이 가진 프로젝트 목록으로 정해 준다). 모르면 번호 그대로. */
let projectName: ((id: string) => string) | null = null;
export const setProjectName = (f: ((id: string) => string) | null) => { projectName = f; };

export interface Work {
  key: string;            // 줄기 열쇠(e:<처음 일지> · t:<따로 더한 할 일>)
  title: string; area: Area;
  entries: Entry[];       // 이 기간에 한 일(또는 결과가 이 기간에 확인된 일지)
  before: Entry[];        // 이 기간 앞에 적은 같은 줄기 일지
  bare: Todo[];           // 이 기간에 일지 없이 끝낸 할 일
  rootId: string;
  open: { title: string; due?: string }[];   // 남은 할 일
  same: boolean;          // 글이 같은 일을 한 줄로 모은 것(월간)
}
/** decided: 대표 결정이 따로 표로 나가는 보고(월간·연간)는 false — 업무 줄에 되풀이하지 않고, 결정만 받은 일은 결정 표에만. */
interface WorkOpts { decided?: boolean; shown?: Set<string> }
const within = (d: string | undefined, start: string, end: string) => !!d && d >= start && d <= end;
/** 그 기간의 업무: 한 줄기(다음 할 일로 이어진 일지)에 하나. 기간 안에 한 일, 결과가 확인된 일, 결정을 받은 일, 일지 없이 끝낸 할 일(「일지에 넣지 않기」는 뺌). */
export function works(wl0: Worklog, start: string, end: string, { decided = true, shown }: WorkOpts = {}): Work[] {
  const wl = asOf(forReport(wl0), end), { keys, byKey } = threadIndex(wl), by = new Map<string, { entries: Entry[]; bare: Todo[] }>();
  const at = (k: string) => { let x = by.get(k); if (!x) by.set(k, x = { entries: [], bare: [] }); return x; };
  for (const e of wl.entries.filter((x) => !x.deleted).sort(entryOrder)) {
    const d = e.detail;
    // 다른 기간 확정본에 결과까지 실린 일지는 확인일을 고쳐도 다시 싣지 않는다(aggregate.ts shownIn 과 같은 규칙).
    const confirmedNow = d?.result?.trim() && within(d.resultDate, start, end) && !shown?.has(e.id);
    if (!within(e.date, start, end) && !(e.date <= end && (confirmedNow || (decided && within(d?.decision?.date, start, end))))) continue;
    at(keys.get(e.id)!).entries.push(e);
  }
  const threadOf = new Map([...byKey.values()].flatMap((th) => th.todos.map((t) => [t.id, th.key] as const)));
  for (const t of wl.todos.filter((t) => !t.deleted && within(t.doneOn, start, end) && t.log !== "off" && !(t.entryId && keys.has(t.entryId))).sort((a, b) => (a.doneOn! < b.doneOn! ? -1 : a.doneOn! > b.doneOn! ? 1 : 0))) at(threadOf.get(t.id) ?? `t:${t.id}`).bare.push(t);
  return [...by].map(([key, x]) => {
    const th = byKey.get(key), root = th?.root;
    return { key, ...x, title: root?.text.trim() || x.bare[0]!.title.trim(), area: (x.entries[0] ?? root)?.area ?? x.bare[0]?.area ?? "기타", rootId: root?.id ?? "", same: false,
      before: th?.entries.filter((e) => e.date < start && !x.entries.includes(e)) ?? [], open: th?.todos.filter((t) => !t.doneOn).map((t) => ({ title: t.title.trim(), due: t.due })) ?? [] };
  });
}
/** 글과 분야가 같은 혼자인 일을 한 줄로 모은다(월간: 매주 하는 같은 일이 줄마다 되풀이되지 않게). */
function mergeSame(ws: Work[]): Work[] {
  const out: Work[] = [], at = new Map<string, Work>();
  for (const w of ws) {
    const solo = w.entries.length + w.bare.length === 1 && !w.before.length && !w.open.length, k = `${w.area}|${w.title}`, x = solo ? at.get(k) : undefined;
    if (x) { x.entries.push(...w.entries); x.bare.push(...w.bare); x.same = true; continue; }
    const c = { ...w, entries: [...w.entries], bare: [...w.bare] };
    if (solo) at.set(k, c);
    out.push(c);
  }
  return out;
}
const uniq = (xs: (string | undefined | null | false)[]) => [...new Set(xs.map((x) => (x || "").trim()).filter(Boolean))];
const seg = (name: string, xs: string[], sep = "; ") => (xs.length ? [`${name}: ${xs.join(sep)}`] : []);

/** 업무 한 줄. end 뒤에 확인된 결과는 싣지 않는다(그 기간 기준 그대로). */
export function workLine(wl: Worklog, w: Work, start: string, end: string, decided = true): string {
  const es = w.entries, ds = es.map((e) => e.detail), inP = es.filter((e) => e.date >= start);
  const did = [...inP.map((e) => e.date), ...w.bare.map((t) => t.doneOn!)].sort();
  const days = did.length ? did : uniq(ds.map((d) => (within(d?.resultDate, start, end) ? d!.resultDate : d?.decision?.date)));
  const first = days[0]!, last = days.at(-1)!;
  const multi = !w.same && (es.length + w.bare.length > 1 || w.before.length > 0 || (!!es[0] && w.rootId !== es[0].id));
  const s = story({ entries: es }, end);
  // 역할이 하나면 「누가」 칸 하나로, 날마다 다르면 그 조치 옆에도 적는다.
  // 이름표는 화면과 같은 한 곳(duty.ts): 적어 둔 값, 고친 표현, 글에서 읽은 것 차례. 모르면 비운다.
  const roleOf = (e: Entry) => { const x = guessRole(e, wl).role; return x && ROLE_NAME[x]; }, roles = uniq(es.map(roleOf));
  const act = (e: Entry) => { const a = e.detail?.action?.trim(), x = roleOf(e); return a && roles.length > 1 && x ? `${a}(${x})` : a; };
  // 여러 날 이어진 일을 여러 주에 걸쳐 싣는 보고(월간·연간)는 처음과 마지막 두 번만. 전부는 일지에 남아 있다.
  const long = !decided && es.length > 3, seen = long ? [es[0]!, ...es.slice(-2)] : es;
  const how = multi
    ? [...seen.flatMap((e, i) => {
        const what = e.id === w.rootId ? "시작" : doneBy(wl, e.id).length ? "완료" : "진행";
        const own = e.text.trim() === w.title ? (e.qty.length || e.redo ? entryText(e).slice(e.text.trim().length).trim() : "") : entryText(e);
        const body = uniq(decided || !act(e) ? [own, act(e)] : [act(e)]).join(" · ");   // 월간·연간은 조치를 적었으면 조치만(제목과 겹치는 글을 줄임)
        return [...(long && i === 1 ? [`중간: ${cnt(es.length - seen.length)}회 더 진행`] : []), `${md(e.date)} ${what}${body ? `: ${body}` : ""}`];
      }), ...w.bare.map((t) => `${md(t.doneOn!)} 완료${t.title.trim() === w.title ? "" : `: ${t.title.trim()}`}`)]
    : seg("조치", uniq(es.map((e) => { const k = madeKind(e); return act(e) || (k && BATCH_HOW[k]); })).filter((x) => x !== w.title));
  const results = es.filter((e) => e.detail?.result?.trim() && (!e.detail.resultDate || e.detail.resultDate <= end))
    .map((e) => `${e.detail!.result!.trim()}${e.detail!.resultDate || e.detail!.resultBy?.trim() ? ` (${confirmedText(e.detail!)})` : ""}`);
  const money = es.filter((e) => e.detail?.impact && (!e.detail.resultDate || e.detail.resultDate <= end)).map((e) => e.detail!);
  const nexts = multi || w.open.length ? w.open.map((t) => `${t.title}${t.due ? `(${md(t.due)}까지)` : ""}`)
    : es.flatMap((e) => nextsOf(e.detail).filter((n) => !wl.todos.some((t) => !t.deleted && t.fromEntry === e.id && (t.fromIdx ?? 0) === n.idx && t.doneOn)).map((n) => `${n.what.trim()}${n.who.trim() ? ` · ${n.who.trim()}` : ""}${n.due ? ` · ${md(n.due)}까지` : ""}`));
  const labels = proofOf(ds.flatMap((d) => d?.evidence ?? []), !decided);
  const why = [
    ...seg("문제", uniq(s.problem)),
    ...seg("예정돼 있던 사실", s.problem.length || money.length ? s.facts : []),
    ...seg("계기", uniq([...w.before, ...es].map((e) => { const x = guessTrigger(e, wl).trigger, on = e.detail?.askedOn; return x && `${TRIGGER_NAME[x] ?? x}${x === "대표 지시" && on ? `(${md(on)})` : ""}`; })), ", "),
    ...seg("대표 지시", uniq(es.map((e) => e.detail?.askedOn && guessTrigger(e, wl).trigger !== "대표 지시" && md(e.detail.askedOn))), ", "),
    ...seg("사유", uniq(es.map((e) => e.detail?.cause?.trim()))),
  ];
  // 적힌 까닭이 하나도 없으면, 정기로 정해진 업무(반복 업무의 할 일 포함)만 「정기 업무」. 그 밖은 지어내지 않고 비운다(사용자 2026-12-26).
  // 구분(kind)이 없는 예전 일지는 정해진 적이 없으므로 비운 채로 둔다.
  const routine = es.length + w.bare.length > 0 && es.every((e) => e.kind === "정기") && w.bare.every((t) => t.fromRoutine);
  return [
    `${md(first)}${last !== first ? ` ~ ${md(last)}` : ""} [${w.area}] ${w.same || multi || !es[0] ? w.title : entryText(es[0])}`,
    ...(w.same ? [`횟수: ${cnt(es.length + w.bare.length)}회`, ...seg("처리량", sumQty(es).map(qtyText), ", ")] : []),
    ...seg("역할", roles, ", "),
    ...seg("프로젝트", some(uniq(es.flatMap((e) => [e.project, ...(e.detail?.evidence ?? []).map((x) => x.key?.kind === "프로젝트" && x.key.id.trim())]).map((id) => id && (projectName?.(id) || id)))), ", "),
    ...seg("범위", uniq(s.scope)),
    ...(why.length || !routine ? why : ["사유: 정기 업무"]),
    ...(w.before.length ? [`이전: ${md(w.before[0]!.date)} ${clip(w.before[0]!.text, 40)}${w.before.length > 1 ? ` 외 ${cnt(w.before.length - 1)}건` : ""}`] : []),
    ...how,
    ...seg("대표 보고", uniq(ds.map((d) => d?.toldOn && md(d.toldOn))), ", "),
    ...seg("결과", decided ? uniq(results) : tail(uniq(results), 3)),
    ...seg("금액", uniq(money.map((d) => d.impact!.amount != null && amountText(d.impact!, s.keys))), ", "),
    ...seg("효과", uniq(money.map((d) => d.impact!.type === "기타" && d.impact!.amount == null && d.impact!.other)), ", "),
    ...seg("전→후", s.metrics, ", "),
    ...seg("대표 결정", decided ? s.decisions : []),
    ...seg("근거", labels, ", "),
    ...seg("남은 일", nexts),
  ].map(oneCell).join(" — ");
}
/** 적은 글 안의 줄표·줄바꿈은 보고서가 칸을 나누는 표시(paper.ts parse)와 같아, 이을 때 쉼표로 바꾼다. */
const oneCell = (x: string) => x.trim().replace(/\s+—\s+|\s*\n\s*/g, ", ");
/** 앞 3개와 「외 N건」. */
const some = (xs: string[]) => (xs.length > 3 ? [...xs.slice(0, 3), `외 ${cnt(xs.length - 3)}건`] : xs);
/** 마지막 n개만, 앞의 것은 건수로. */
const tail = (xs: string[], n: number) => (xs.length > n ? [`앞의 ${cnt(xs.length - n)}건 생략`, ...xs.slice(-n)] : xs);
/** 업무 줄의 근거: 앞 3개와 「외 N건」. 프로젝트는 「어느 건」 칸에, 메일은 붙임 「근거 메일」 표에 있고, 링크는 인쇄해도 열 수 없어 화면(근거 일지)에서만.
 *  월간·연간은 다시 찾을 수 있는 번호(전표·지급요청 등)만 — 파일 이름이 길게 이어져 한 줄이 한 쪽을 채우던 것. */
const proofOf = (evs: Evidence[], keysOnly: boolean) => {
  return some(uniq(evs.filter((x) => !x.mail && x.key?.kind !== "프로젝트" && (x.key || (!keysOnly && !x.url))).map((x) => x.label.replace(/^사이트 기록:\s*/, "") || (x.key ? `${x.key.kind} ${x.key.id}` : ""))));
};
const sumQty = (es: Entry[]) => { const m = new Map<string, Entry["qty"][number]>(); for (const q of es.flatMap((e) => e.qty)) { const k = `${q.item.trim()}|${q.unit.trim()}`, x = m.get(k); if (x) x.amount += q.amount; else m.set(k, { ...q }); } return [...m.values()]; };
const workItem = (wl: Worklog, w: Work, sec: string, start: string, end: string, { pre = "w:", decided = true } = {}) => it(pre + w.key, sec, workLine(wl, w, start, end, decided), [...w.entries.map((e) => e.id), ...w.bare.map((t) => t.id)], resOf(w.entries, end));
/** 지난 보고 뒤 확인된 결과(검토 결정 라-1): 확정한 앞 기간 보고에 없던 결과. 그 확정본은 그대로 둔다. */
const lateItem = (wl: Worklog, us: Unit[], sec: string, end: string) => {
  const u = us[0]!, all = us.flatMap((x) => x.entries), upTo = all.filter((e) => e.date <= end), es = upTo.length ? upTo : all;   // 일한 날이 기간 뒤뿐이면 그대로
  return it(`l:${u.thread}`, sec, `${workLine(wl, { key: u.thread, title: u.title.trim(), area: u.area, entries: es, before: [], bare: [], rootId: es[0]!.id, open: [], same: false }, "", end)} — 결과 확인일: ${uniq(us.map((x) => md(x.confirmedOn!))).join(", ")}`, upTo.map((e) => e.id), resOf(es, end));
};
/** 한 업무에서 늦게 확인된 결과가 여럿이면 한 줄로(한 가지 일은 한 줄). 결과를 이 기간 일지에 적었으면 그 업무 줄에 이미 있다. */
const lateItems = (wl: Worklog, p: Period, sec: string, end: string) => {
  const late = p.late.filter((u) => !within(u.entries.at(-1)!.date, p.start, p.end));
  return [...new Set(late.map((u) => u.thread))].map((k) => lateItem(wl, late.filter((u) => u.thread === k), sec, end));
};
/** 진행 중 줄. 업무 보고에는 대표가 정할 것을 싣지 않으므로(사용자 2026-12-25) 결정 대기도 진행 중으로 적는다. */
const openItem = (wl: Worklog, c: Card, sec: string): Item => {
  const nx = c.todos.filter((t) => !t.doneOn).sort((a, b) => (a.due ?? "9999").localeCompare(b.due ?? "9999")), t = nx[0], from = t?.fromEntry ? c.entries.find((e) => e.id === t.fromEntry) : undefined;
  const n = nextsOf(from?.detail).find((x) => x.idx === (t!.fromIdx ?? 0)), what = n?.what.trim() || t?.title.trim();
  return it(`o:${c.key}`, sec, `[${STATE_LABEL["진행 중"]}] ${c.title.trim()}${t ? ` — 다음 조치: ${what}${nx.length > 1 ? ` 외 ${cnt(nx.length - 1)}건` : ""}${n?.who.trim() ? ` · ${n.who.trim()}` : ""}${t.due ? ` · ${md(t.due)}까지` : ""}` : ""}`, c.entries.map((e) => e.id));
};
/** 지난 기간에 적은 "다음 우선순위"(후속 관리 업무)가 이번 기간에 어떻게 됐는지(제안 5). */
export function priorityCheck(wl: Worklog, p: Period) {
  const prev = prevPeriod(p.kind, p.start);
  const conf = wl.reports.find((r) => !r.deleted && r.kind === p.kind && r.start === prev.start && r.confirmed);
  const was = conf ? conf.confirmed!.items.filter((x) => x.key.startsWith("o:")).map((x) => ({ key: x.key.slice(2), refs: x.refs })) : ongoingAt(wl, prev.end).map((c) => ({ key: c.key, refs: [] }));
  const now = asOf(forReport(wl), p.end), { keys: of, byKey } = threadIndex(now), going = new Set(ongoingAt(wl, p.end).map((c) => c.key));
  // 확정본에 남은 열쇠가 지금 줄기가 아니면(그 뒤 다른 줄기로 묶임, 예전 사안) 그 줄의 근거 일지가 든 줄기로. 여럿이면 아직 하는 것, 없으면 마지막 것.
  const find = (key: string, refs: string[]) => { if (byKey.has(key)) return key; const ks = [key.replace(/^e:/, ""), ...refs].flatMap((id) => of.get(id) ?? []); return ks.find((k) => going.has(k)) ?? ks.at(-1) ?? key; };
  return [...new Set(was.map((x) => find(x.key, x.refs)))].flatMap((k) => {
    const th = byKey.get(k), todo = k.startsWith("t:") ? now.todos.find((t) => t.id === k.slice(2) && !t.deleted) : undefined;
    if (!th && !todo) return [];
    const did = th?.entries.some((e) => e.date >= p.start && e.date <= p.end);
    const res = going.has(k) ? (did ? "진행함" : "기록 없음") : th?.entries.some((e) => e.detail?.result?.trim()) ? "결과 확인" : "끝냄";
    return [{ key: k, title: th?.root.text ?? todo!.title, result: res as "결과 확인" | "끝냄" | "진행함" | "기록 없음" }];
  });
}

/** 연간 보고에 싣는 업무와 그 차례. 차례는 여기 한 곳에서만 정한다: 보고서 줄(draftItems)과 1쪽(paper.ts mainPlan)이 on → fill 차례를 함께 쓴다(1쪽은 고른 업무를 업무 구분끼리 묶어 놓는다).
 * on = 직접 체크한 업무(picks, 체크한 차례). fill = 그 뒤를 시스템이 채우는 차례(직접 뺀 off 는 없음): 끝난 일 가운데 시스템이 고른 것(mainworks.ts: 주요·드문 업무, 결과를 적었거나 며칠에 걸쳐 이어서 한 일. 늘 하던 일은 빼고, 비슷한 업무는 하나만) → 나머지.
 * list = 고르는 칸에 보일 차례(사용자 카드 2026-12-28 「날짜순 목록에서 체크」): 체크한 업무가 맨 위, 나머지는 날짜순(뺀 업무도 제자리에). */
export function yearWorks(wl: Worklog, start: string, end: string, picks: string[] = [], off: string[] = []): { on: Work[]; fill: Work[]; list: Work[] } {
  const ws = works(wl, start, end, { decided: false, shown: shownIn(wl, "year", start).entries }), { keys } = threadIndex(forReport(wl));
  const open = new Set(ongoingAt(asOf(forReport(wl), end), end).map((c) => c.key)), going = (w: Work) => open.has(w.key), twin = twins();
  const sure = (w: Work) => w.entries.length > 1 || w.entries.some((e) => e.detail?.result?.trim());
  const auto = (w: Work) => { const y = mainWhy(w, wl, end); return !going(w) && (y.pick || (y.tier !== "되풀이" && sure(w))) && !twin(w, y); };
  // 예전에 고른 열쇠는 일지 하나(e:)였다 → 그 일지가 든 줄기로 찾는다.
  const byKey = new Map(ws.map((w) => [w.key, w])), find = (k: string) => byKey.get(k) ?? byKey.get(keys.get(k.replace(/^e:/, "")) ?? "");
  const on = [...new Set(picks.map(find).filter((w): w is Work => !!w))], out = new Set([...on, ...off.map(find)]), free = ws.filter((w) => !out.has(w));
  /** 앞에 실은 것(front) 뒤에 나머지를 시스템 차례로. 진행 중인 것과 제목이 같은 일은 뒤로 보내지 않는다. */
  const rest = (front: Work[]) => mainOrder(free.filter((w) => !front.includes(w)), wl, end, { after: front.filter((w) => !going(w)), going });
  for (const w of on) if (!going(w)) twin(w, { ...mainWhy(w, wl, end), pick: true });
  const first = rest(on).filter(auto);
  return { on, fill: [...first, ...rest([...on, ...first])], list: [...on, ...ws.filter((w) => !on.includes(w)).sort((a, b) => dayOf(a).localeCompare(dayOf(b)))] };
}
/** 업무를 처음 적은 날(일지가 없으면 할 일을 끝낸 날). 고르는 칸의 날짜와 차례. */
export const dayOf = (w: Work) => w.entries[0]?.date ?? w.bare[0]?.doneOn ?? "";

/** 연간 업무 고르기: 체크·체크 풀기(싣지 않기) · 체크한 업무끼리 차례 바꾸기 · 자동으로 고르기(처음으로). 줄은 regenerate 가 다시 만든다.
 *  picks 에는 직접 체크한 업무만 적는다: 시스템이 고른 것까지 적으면 새로 체크한 업무가 그 뒤로 밀려 1쪽에 못 들어간다. */
export type YearPick = "auto" | { key: string; on: boolean } | { move: number; to: number };
export function pickYear(r: Report, wl: Worklog, how: YearPick): Report {
  const { picks: _p, pickOff: _o, ...rest } = r;
  if (how === "auto") return rest;
  const order = yearWorks(wl, r.start, r.end, r.picks).on.map((w) => w.key);
  if ("key" in how) {
    const picks = [...order.filter((k) => k !== how.key), ...(how.on ? [how.key] : [])], off = [...(r.pickOff ?? []).filter((k) => k !== how.key), ...(how.on ? [] : [how.key])];   // 체크를 푼 업무는 빈 자리에도 다시 채우지 않는다
    return { ...rest, ...(picks.length ? { picks } : {}), ...(off.length ? { pickOff: off } : {}) };
  }
  if (how.to < 0 || how.to >= order.length) return r;
  [order[how.move], order[how.to]] = [order[how.to]!, order[how.move]!];
  return { ...rest, picks: order, ...(r.pickOff ? { pickOff: r.pickOff } : {}) };
}

export function draftItems(wl: Worklog, kind: ReportKind, start: string, end: string, picks?: string[], pickOff?: string[]): Item[] {
  const p = aggregate(wl, kind, start, end);
  const out: Item[] = [], shown = shownIn(wl, kind, start).entries, ongoing = ongoingAt(wl, end);
  if (kind === "day" || kind === "week") {
    // 한 가지 일은 한 줄(사용자 2026-12-01), 모든 업무를 육하원칙으로(사용자 2026-12-25).
    for (const w of works(wl, start, end, { shown })) out.push(workItem(wl, w, "1", start, end));
    out.push(...lateItems(wl, p, "1l", end));
    for (const c of ongoing) out.push(openItem(wl, c, "3"));
  } else if (kind === "month") {
    for (const a of AREAS) {
      const es = p.entries.filter((e) => e.area === a);
      if (!es.length) continue;
      const texts = [...new Set(es.map((e) => clip(e.text, 40)))];
      const scope = [...new Set(es.map((e) => e.detail?.scope?.trim()).filter((x): x is string => !!x))];
      out.push(it(`m1:${a}`, "1", `${a}: ${cnt(es.length)}건 — ${texts.slice(0, 4).join(", ")}${texts.length > 4 ? ` 외 ${cnt(texts.length - 4)}가지` : ""}${scope.length ? ` (범위: ${scope.join(", ")})` : ""}`, es.map((e) => e.id)));
    }
    for (const r of p.redo) out.push(it(`m1r:${r.cause}`, "1r", `재작업(원인: ${r.cause}${r.depts.length ? ` · ${r.depts.join(", ")}` : ""}) 기록 ${cnt(r.entries)}건${r.qty.length ? `, ${r.qty.map(qtyText).join(", ")}` : ""}`, p.entries.filter((e) => e.redo?.cause === r.cause).map((e) => e.id)));
    for (const w of mergeSame(works(wl, start, end, { decided: false, shown })).sort((x, y) => AREAS.indexOf(x.area) - AREAS.indexOf(y.area))) out.push(workItem(wl, w, "2", start, end, { decided: false }));
    out.push(...lateItems(wl, p, "2l", end));
    for (const x of p.decisions) out.push(it(`r:${x.entry.id}`, "2", `대표 결정: ${decisionText(x.entry)}${x.unit ? ` — ${x.unit.title.trim()}` : ""}`, [x.entry.id]));
    for (const c of ongoing) out.push(openItem(wl, c, "5"));
  } else {
    for (const a of AREAS) {
      const es = p.entries.filter((e) => e.area === a);
      if (!es.length) continue;
      const months = new Set(es.map((e) => e.date.slice(0, 7))).size;
      const scope = [...new Set(es.map((e) => e.detail?.scope?.trim()).filter((x): x is string => !!x))];
      out.push(it(`y1:${a}`, "1", `${a}: 기록 ${cnt(es.length)}건, ${cnt(months)}개월${scope.length ? ` (범위: ${scope.slice(0, 5).join(", ")}${scope.length > 5 ? " 외" : ""})` : ""}`, es.map((e) => e.id)));
    }
    const ys = yearWorks(wl, start, end, picks, pickOff);
    for (const w of [...ys.on, ...ys.fill]) out.push(workItem(wl, w, "2", start, end, { pre: "s:", decided: false }));
    for (const c of ongoing) out.push(openItem(wl, c, "4"));
  }
  return out;
}

// ───────── 고치기 · 다시 만들기 · 확정 ─────────

export type LineState = "자동" | "고침" | "원본 바뀜" | "새 항목";
export interface Line { item: Item; text: string; state: LineState; auto: string; hidden: boolean }

/** 같은 업무의 줄(이 기간 업무 w·s, 늦게 확인된 결과 l, 진행 중 o)은 열쇠 뒤가 같다: 한 줄을 빼면 그 업무가 보고서 전체에서 빠진다. */
const matterOf = (key: string) => /^[wslo]:(.+)$/.exec(key)?.[1] ?? null;
/** 줄에 든 일지·할 일의 짧은 해시를 이어 붙인 것(번호 그대로면 연간 하나에 15KB). 진행 중인 줄은 따로 적는다: 그때 진행 중이던 할 일을 나중에 끝내 생긴 줄은 새 줄이다. */
const CODE = 5, codeOf = (id: string) => hash36(id).padStart(CODE, "0").slice(-CODE), going = (x: Item) => (x.key.startsWith("o:") ? "o:" : "");
const seenIn = (items: readonly Item[]) => [...new Set(items.flatMap((x) => x.refs.map((id) => codeOf(going(x) + id))))].join("");
/** 「새 항목」으로 표시할 줄: 마지막으로 저장한 보고서(saved)에 없던 일지·할 일로만 된 줄. 적은 때로 가리면 다른 기기에서 먼저 적고 늦게 합쳐진 일지를 놓친다(2026-12-28).
 *  그때의 줄을 적어 두지 않은 예전 저장본은 다시 저장할 때까지 적은 때로 가린다. */
export function isNewIn(saved: Pick<Report, "seen" | "generatedAt"> | null, wl: Worklog): (x: Item) => boolean {
  if (!saved) return () => false;
  if (saved.seen === undefined) {
    const old = new Set([...wl.entries.map((e) => [e.id, e.createdAt] as const), ...wl.todos.map((t) => [t.id, t.doneAt ?? t.createdAt] as const)].flatMap(([id, x]) => (x <= saved.generatedAt ? [id] : [])));
    return (x) => x.refs.length > 0 && !x.refs.some((id) => old.has(id));
  }
  const old = new Set(saved.seen.match(new RegExp(`.{${CODE}}`, "g")) ?? []);
  return (x) => x.refs.length > 0 && !x.refs.some((id) => old.has(codeOf(id)) || (going(x) && old.has(codeOf(going(x) + id))));
}
/** 화면·인쇄에 쓸 줄: 고친 문장이 있으면 그것(원본이 바뀌었으면 표시). isNew = 「새 항목」으로 표시할 줄. */
export function lines(r: Report, isNew?: (x: Item) => boolean): Line[] {
  const off = new Set(Object.entries(r.edits).filter(([, e]) => e.hide).map(([k]) => matterOf(k)).filter((x) => x !== null));
  return r.items.map((item) => {
    const e = r.edits[item.key], hidden = !!e?.hide || off.has(matterOf(item.key) ?? "");
    if (e && e.text !== item.text) return { item, text: e.text, auto: item.text, hidden, state: e.orig === item.text ? "고침" : "원본 바뀜" };
    return { item, text: item.text, auto: item.text, hidden, state: e ? "고침" : isNew?.(item) ? "새 항목" : "자동" };
  });
}
/** 근거가 없어져 초안에 없는 줄의 고친 문장(지우지 않고 남겨 보인다). */
export const orphanEdits = (r: Report) => Object.entries(r.edits).filter(([k]) => !r.items.some((x) => x.key === k)).map(([key, e]) => ({ key, ...e }));

/** 고친 문장·뺀 줄을 새로 만든 줄에 잇는다. 같은 일을 한 줄로 모으면 열쇠가 첫 일지라 일지를 더하거나 지울 때 바뀐다 → 열쇠가 없어졌으면 같은 일지가 든 줄로.
 *  뺀 줄이 빼지 않은 줄과 한 줄로 모였으면 뺀 것은 잇지 않는다. 이을 줄이 없으면 그대로 남는다(orphanEdits). */
function followEdits(r: Report, items: Item[]): Report["edits"] {
  const keys = new Set(items.map((x) => x.key)), old = new Map(r.items.map((x) => [x.key, x])), meet = (a: Item, b: Item) => a.key[0] === b.key[0] && a.refs.some((id) => b.refs.includes(id));
  if (Object.keys(r.edits).every((k) => keys.has(k))) return r.edits;
  const edits: Report["edits"] = {};
  for (const [k, e] of Object.entries(r.edits)) {
    const was = keys.has(k) || !matterOf(k) ? undefined : old.get(k), to = was && items.find((x) => meet(was, x) && !r.edits[x.key] && !edits[x.key]);
    edits[to && !(e.hide && r.items.some((x) => meet(x, to) && !r.edits[x.key]?.hide)) ? to.key : k] = e;
  }
  return edits;
}
/** 다시 만들기: 자동 줄만 바꾸고 고친 문장은 그대로 둔다. 확정본은 다시 만들지 않는다. */
export function regenerate(r: Report, wl: Worklog, now: string): { report: Report } {
  if (r.confirmed) throw new Error("확정한 보고서는 다시 만들 수 없습니다. 사본을 만들어 수정하세요.");
  const items = draftItems(wl, r.kind, r.start, r.end, r.picks, r.pickOff);
  return { report: { ...r, items, edits: followEdits(r, items), generatedAt: now, seen: seenIn(items) } };
}
export function editLine(r: Report, key: string, text: string, now: string, hide = false): Report {
  if (r.confirmed) throw new Error("확정한 보고서는 수정할 수 없습니다.");
  const item = r.items.find((x) => x.key === key);
  const prev = r.edits[key];
  const edits = { ...r.edits }, m = matterOf(key);
  // 다시 넣으면 같은 업무의 다른 줄도 함께 돌아온다.
  if (!hide && m) for (const [k, e] of Object.entries(edits)) if (e.hide && matterOf(k) === m) { const { hide: _h, ...rest } = e; if (rest.text === rest.orig) delete edits[k]; else edits[k] = { ...rest, at: now }; }
  if (item && !hide && text.trim() === item.text.trim()) delete edits[key];    // 자동 문장과 같으면 고친 것 아님
  else edits[key] = { text, orig: item?.text ?? prev?.orig ?? "", at: now, ...(hide ? { hide: true } : {}) } satisfies ItemEdit;
  return { ...r, edits };
}
const nextVersion = (wl: Worklog, kind: ReportKind, start: string) => Math.max(0, ...wl.reports.filter((x) => !x.deleted && x.kind === kind && x.start === start).map((x) => x.version)) + 1;
/** 새로 만들 보고서의 번호: 종류·첫날·판으로 정한다. 두 PC에서 같은 기간 보고서를 각각 만들어도 한 부로 합쳐진다. */
export const reportId = (wl: Worklog, kind: ReportKind, start: string) => `r-${kind}-${start}-${nextVersion(wl, kind, start)}`;
export function newReport(wl: Worklog, kind: ReportKind, date: string, id: string, now: string): Report {
  const { start, end } = periodOf(kind, date);
  const items = draftItems(wl, kind, start, end);
  return { id, kind, start, end, version: nextVersion(wl, kind, start), items, edits: {}, generatedAt: now, seen: seenIn(items) };
}
/** 확정: 그때 줄과 문서를 통째로 얼린다. */
export function confirm(r: Report, html: string, now: string): Report {
  if (r.confirmed) return r;
  const items = lines(r).filter((l) => !l.hidden).map((l) => ({ ...l.item, text: l.text }));
  return { ...r, confirmed: { at: now, items, html } };
}
/** 확정본을 고치려면 사본(다음 판)을 만든다. 고친 문장·사례 순서는 이어받는다. */
export function copyReport(r: Report, wl: Worklog, id: string, now: string): Report {
  const version = nextVersion(wl, r.kind, r.start);
  const { picks } = plainPicks(r), items = draftItems(wl, r.kind, r.start, r.end, picks, r.pickOff);   // 확정본은 예전 꼴 그대로 읽히므로 여기서 바꾼다
  return { id, kind: r.kind, start: r.start, end: r.end, version, copiedFrom: r.id, items, edits: { ...followEdits(r, items) }, ...(picks ? { picks } : {}), ...(r.pickOff ? { pickOff: r.pickOff } : {}), ...(r.digest ? { digest: r.digest } : {}), ...(r.dutyPicks ? { dutyPicks: r.dutyPicks } : {}), generatedAt: now, seen: seenIn(items) };
}

/** 화면에 보일 보고서: 확정 전이면 늘 지금 일지로 만든 줄(고친 문장은 그대로). 저장된 초안이 예전 것이면 새 일지와 새 양식의 칸이 비어 보이던 것(사용자 2026-12-26 「왜 어떻게의 내용이 다 비어있는데?」).
 *  확정 전에는 줄을 저장하지 않으므로(model.ts storedReport) 늘 여기서 만든다. 확정할 때 이 줄이 얼려진다. */
export function freshReport(r: Report, wl: Worklog, now: string): Report {
  return r.confirmed ? r : regenerate(r, wl, now).report;
}

// ───────── 과장 문구 점검(제안 6) ─────────
const BIG = /(절감|창출|수익|이익 증가|효과|연간|매년|억\s*원\s*절약)/;
const DONE = /(완료|해결|마무리|끝냄|끝났)/;
const APPROVED = /(승인|결정됨|적용됨|채택)/;

/** 확정 전에 볼 것: 근거·상태와 맞지 않을 수 있는 말. 막지는 않고 알려 준다. */
export function lint(r: Report, wl: Worklog): { key: string; text: string; why: string }[] {
  // 「절감」은 줄어든 세금·비용의 확정 금액이 있는 업무에만 허용(사용자 질문 2026-11-30 답).
  const saved = new Set(units(wl).filter((u) => { const i = story(u, r.end).impact; return i?.type === "세금·비용을 줄임" && i.status === "확정" && i.amount != null; }).map((u) => u.thread)), going = new Set(ongoingAt(wl, r.end).map((c) => c.key));
  const out: { key: string; text: string; why: string }[] = [];
  for (const l of lines(r)) {
    if (l.hidden) continue;
    const unitKey = l.item.key.replace(/^[a-z0-9]+:/, "");
    const t = l.text;
    const tt = saved.has(unitKey) ? t.replace(/절감/g, "") : t;
    if (BIG.test(tt) && !BIG.test(l.auto)) out.push({ key: l.item.key, text: t, why: "절감·수익·연간 같은 말이 입력한 근거에 없습니다." });
    if (going.has(unitKey) && DONE.test(t) && !DONE.test(l.auto)) out.push({ key: l.item.key, text: t, why: `이 업무는 ${r.end.slice(5).replace("-", "/")} 기준 '진행 중'입니다.` });
    if (APPROVED.test(t) && !APPROVED.test(l.auto)) out.push({ key: l.item.key, text: t, why: "승인·적용은 경영진 결정 항목에 적은 것만 사용합니다." });
    if (/%/.test(t) && !/%/.test(l.auto)) out.push({ key: l.item.key, text: t, why: "증감률은 입력한 전후 값이 있을 때만 사용합니다." });
  }
  return out;
}

export { compareQty };

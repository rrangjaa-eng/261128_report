// 업무 보고 초안: 기간 집계(aggregate.ts)를 보고 줄(Item)로. 문장은 입력한 칸을 그대로 잇는다.
// 지키는 것(사용자 요청 5): 금액을 절감·수익으로 바꾸거나 연간 환산하지 않음 / 내가 한 일과 경영진 결정을 따로 /
// 진행 중을 완료로 쓰지 않음 / 비교 자료가 없으면 증감을 만들지 않음 / 정기 운영만으로도 보고가 됨.
import type { Area, Entry, Evidence, EvidenceKey, Impact, Item, ItemEdit, Metric, Report, ReportKind, Todo, Worklog } from "./model";
import { AREAS, ROLE_NAME, TRIGGER_NAME, impactName, STATE_LABEL, entryOrder, forReport, nextsOf } from "./model";
import { aggregate, resultOrder, compareQty, confirmedText, md, periodOf, prevPeriod, shownIn, units, type Period, type Unit } from "./aggregate";
import { guessRole, guessTrigger } from "./duty";
import { BATCH_HOW } from "./batch";
import { madeKind } from "./drafts";
import type { Card } from "./board";
import { MAIN_MAX, mainOrder } from "./mainworks";
import { asOf, ongoingAt } from "./matter";
import { doneBy, threadIndex } from "./thread";
import { cnt, withUnit, wonT } from "../calc/money";

export const qtyText = (q: { item: string; amount: number; unit: string }) => `${q.item} ${withUnit(q.amount, q.unit)}`;
export const clip = (s: string, max = 80) => { const t = s.replace(/\s+/g, " ").trim(); return t.length > max ? t.slice(0, max - 1) + "…" : t; };

export function metricText(m: Metric): string {
  if (m.before != null && m.after != null) return `${m.name} ${withUnit(m.before, m.unit)} → ${withUnit(m.after, m.unit)}`;
  const v = m.value ?? m.after ?? m.before;
  return v == null ? m.name : `${m.name} ${withUnit(v, m.unit)}`;
}
export const entryText = (e: Entry) => `${e.text.trim()}${e.qty.length ? ` (${e.qty.map(qtyText).join(", ")})` : ""}${e.redo ? ` [재작업: ${e.redo.cause}${e.redo.dept?.trim() ? `·${e.redo.dept.trim()}` : ""}]` : ""}`;
/** 일지에 적은 내용 칸(사용자 2026-12-01 「제목만 나와서 어떤 일을 어떻게 했는지 대표가 알 수 있어?」).
 *  적힌 칸만, 입력 그대로. withIssue=false면 문제·조치는 빼고(「이슈 및 조치」 표에 따로 나옴) 역할만 남긴다. */
export function entryDetailSegs(e: Entry, withIssue = true): string[] {
  const d = e.detail;
  if (!d) return [];
  const s: string[] = [], t = (x?: string) => x?.trim() ?? "";
  if (t(d.scope)) s.push(`범위: ${t(d.scope)}`);
  if (withIssue && t(d.problem)) s.push(`문제: ${t(d.problem)}`);
  if (t(d.cause)) s.push(`사유: ${t(d.cause)}`);
  if (withIssue && t(d.action)) s.push(`조치: ${t(d.action)}${d.role ? `(역할: ${d.role})` : ""}`);
  else if (d.role && !(t(d.action) || t(d.problem))) s.push(`역할: ${d.role}`);
  if (t(d.result)) s.push(`결과: ${t(d.result)}${d.resultDate || t(d.resultBy) ? ` (${confirmedText(d)})` : ""}`);
  for (const n of nextsOf(d)) s.push(`다음 조치: ${t(n.what)}${t(n.who) ? ` · ${t(n.who)}` : ""}${n.due ? ` · ${md(n.due)}까지` : ""}`);
  if (d.trigger) s.push(`계기: ${TRIGGER_NAME[d.trigger] ?? d.trigger}`);
  if (d.askedOn) s.push(`대표 지시: ${md(d.askedOn)}`);
  if (d.toldOn) s.push(`대표 보고: ${md(d.toldOn)}`);
  const ev = (d.evidence ?? []).map((x) => t(x.label).replace(/^사이트 기록:\s*/, "") || (x.key ? `${x.key.kind} ${x.key.id}` : "")).filter(Boolean);
  if (ev.length) s.push(`근거: ${ev.join(", ")}`);
  return s;
}
export const decisionText = (e: Entry) => {
  const d = e.detail!.decision!;
  return `${d.by.trim()} ${d.what.trim() ? `「${d.what.trim()}」 ` : ""}${d.outcome} (${md(d.date)})`;
};

/** 근거 번호 → 원자료에 적힌 사실 한 줄(가-3: 예정돼 있던 사실). 화면이 모은 자료로 정해 준다. 날짜·금액은 원자료 값 그대로. */
export type FactsOf = (kind: EvidenceKey, id: string) => string | null;
let factsOf: FactsOf | null = null;
export const setFacts = (f: FactsOf | null) => { factsOf = f; };

/** 사안 이야기: 기존 상황 → 내 판단·조치(역할) → 확인된 결과 → 근거. 적힌 칸만. */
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

const refsOf = (u: Unit, end: string) => u.entries.filter((e) => e.date <= end).map((e) => e.id);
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
  key: string;            // 줄기 열쇠(c:<사안> · e:<처음 일지> · t:<따로 더한 할 일>)
  title: string; area: Area;
  entries: Entry[];       // 이 기간에 한 일(또는 결과가 이 기간에 확인된 일지)
  before: Entry[];        // 이 기간 앞에 적은 같은 줄기 일지
  bare: Todo[];           // 이 기간에 일지 없이 끝낸 할 일
  closedOn?: string;      // 이 기간에 한 일은 없고 사안만 끝낸 날
  case: boolean; rootId: string;
  open: { title: string; due?: string }[];   // 남은 할 일
  same: boolean;          // 글이 같은 일을 한 줄로 모은 것(월간)
}
/** decided: 대표 결정이 따로 표로 나가는 보고(월간·연간)는 false — 업무 줄에 되풀이하지 않고, 결정만 받은 일은 결정 표에만. */
interface WorkOpts { decided?: boolean; shown?: Set<string> }
const within = (d: string | undefined, start: string, end: string) => !!d && d >= start && d <= end;
/** 그 기간의 업무: 한 줄기(사안·다음 할 일로 이어진 일지)에 하나. 기간 안에 한 일, 결과가 확인된 일, 결정을 받은 일, 일지 없이 끝낸 할 일(「일지에 넣지 않기」는 뺌), 끝낸 사안. */
export function works(wl0: Worklog, start: string, end: string, { decided = true, shown }: WorkOpts = {}): Work[] {
  const wl = asOf(forReport(wl0), end), { keys, byKey } = threadIndex(wl), by = new Map<string, { entries: Entry[]; bare: Todo[]; closedOn?: string }>();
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
  // 결과를 앞 기간에 이미 적은 사안은 그때 처리한 일이다.
  for (const th of byKey.values()) if (th.case && !by.has(th.key) && within(th.case.endedOn, start, end) && !th.entries.at(-1)?.detail?.result?.trim()) at(th.key).closedOn = th.case.endedOn!;
  return [...by].map(([key, x]) => {
    const th = byKey.get(key), root = th?.root;
    return { key, ...x, title: th?.case?.title.trim() || root?.text.trim() || x.bare[0]!.title.trim(), area: (x.entries[0] ?? root)?.area ?? th?.case?.area ?? x.bare[0]?.area ?? "기타", case: !!th?.case, rootId: root?.id ?? "", same: false,
      before: th?.entries.filter((e) => e.date < start && !x.entries.includes(e)) ?? [], open: th?.todos.filter((t) => !t.doneOn).map((t) => ({ title: t.title.trim(), due: t.due })) ?? [] };
  });
}
/** 글과 분야가 같은 혼자인 일을 한 줄로 모은다(월간: 매주 하는 같은 일이 줄마다 되풀이되지 않게). */
function mergeSame(ws: Work[]): Work[] {
  const out: Work[] = [], at = new Map<string, Work>();
  for (const w of ws) {
    const solo = !w.case && w.entries.length + w.bare.length === 1 && !w.before.length && !w.open.length, k = `${w.area}|${w.title}`, x = solo ? at.get(k) : undefined;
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
  const days = did.length ? did : w.closedOn ? [w.closedOn] : uniq(ds.map((d) => (within(d?.resultDate, start, end) ? d!.resultDate : d?.decision?.date)));
  const first = days[0]!, last = days.at(-1)!;
  const multi = !w.same && (es.length + w.bare.length > 1 || w.case || w.before.length > 0 || (!!es[0] && w.rootId !== es[0].id));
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
        const own = e.text.trim() === w.title && !w.case ? (e.qty.length || e.redo ? entryText(e).slice(e.text.trim().length).trim() : "") : entryText(e);
        const body = uniq(decided || !act(e) ? [own, act(e)] : [act(e)]).join(" · ");   // 월간·연간은 조치를 적었으면 조치만(제목과 겹치는 글을 줄임)
        return [...(long && i === 1 ? [`중간: ${cnt(es.length - seen.length)}회 더 진행`] : []), `${md(e.date)} ${what}${body ? `: ${body}` : ""}`];
      }), ...w.bare.map((t) => `${md(t.doneOn!)} 완료${t.title.trim() === w.title ? "" : `: ${t.title.trim()}`}`), ...(w.closedOn ? [`${md(w.closedOn)} 완료`] : [])]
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
  const routine = !w.case && es.length + w.bare.length > 0 && es.every((e) => e.kind === "정기") && w.bare.every((t) => t.fromRoutine);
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
const lateItem = (wl: Worklog, u: Unit, sec: string, end: string) => {
  const upTo = u.entries.filter((e) => e.date <= end), es = upTo.length ? upTo : u.entries;   // 일한 날이 기간 뒤뿐이면 그대로
  return it(`l:${u.key}`, sec, `${workLine(wl, { key: u.key, title: u.title.trim(), area: u.area, entries: es, before: [], bare: [], case: !!u.case, rootId: es[0]!.id, open: [], same: false }, "", end)} — 결과 확인일: ${md(u.confirmedOn!)}`, refsOf(u, end), resOf(es, end));
};
/** 진행 중 줄. 업무 보고에는 대표가 정할 것을 싣지 않으므로(사용자 2026-12-25) 결정 대기도 진행 중으로 적는다. */
const openItem = (wl: Worklog, c: Card, sec: string): Item => {
  const nx = c.todos.filter((t) => !t.doneOn).sort((a, b) => (a.due ?? "9999").localeCompare(b.due ?? "9999")), t = nx[0], from = t?.fromEntry ? c.entries.find((e) => e.id === t.fromEntry) : undefined;
  const n = nextsOf(from?.detail).find((x) => x.idx === (t!.fromIdx ?? 0)), what = n?.what.trim() || t?.title.trim();
  return it(`o:${c.key}`, sec, `[${STATE_LABEL["진행 중"]}] ${c.title.trim()}${t ? ` — 다음 조치: ${what}${nx.length > 1 ? ` 외 ${cnt(nx.length - 1)}건` : ""}${n?.who.trim() ? ` · ${n.who.trim()}` : ""}${t.due ? ` · ${md(t.due)}까지` : ""}` : ""}`, c.entries.map((e) => e.id));
};
/** 지난 기간에 적은 "다음 우선순위"(후속 관리 사안)가 이번 기간에 어떻게 됐는지(제안 5). */
export function priorityCheck(wl: Worklog, p: Period) {
  const prev = prevPeriod(p.kind, p.start);
  const conf = wl.reports.find((r) => !r.deleted && r.kind === p.kind && r.start === prev.start && r.confirmed);
  const keys = conf ? conf.confirmed!.items.filter((x) => x.key.startsWith("o:")).map((x) => x.key.slice(2)) : ongoingAt(wl, prev.end).map((c) => c.key);
  const now = asOf(forReport(wl), p.end), { keys: of, byKey } = threadIndex(now), going = new Set(ongoingAt(wl, p.end).map((c) => c.key));
  return keys.flatMap((k0) => {
    // 확정본에 남은 열쇠(처음 일지)가 그 뒤 다른 줄기로 묶였으면 그 줄기로.
    const k = byKey.has(k0) ? k0 : of.get(k0.replace(/^e:/, "")) ?? k0, th = byKey.get(k), todo = k.startsWith("t:") ? now.todos.find((t) => t.id === k.slice(2) && !t.deleted) : undefined;
    if (!th && !todo) return [];
    const did = th?.entries.some((e) => e.date >= p.start && e.date <= p.end);
    const res = going.has(k) ? (did ? "진행함" : "기록 없음") : th?.entries.some((e) => e.detail?.result?.trim()) ? "결과 확인" : "끝냄";
    return [{ key: k, title: th?.case?.title ?? th?.root?.text ?? todo!.title, result: res as "결과 확인" | "끝냄" | "진행함" | "기록 없음" }];
  });
}

/** 연간 보고에 싣는 업무와 그 차례. 차례는 여기 한 곳에서만 정한다: 고르기 목록(all)·보고서 줄(draftItems)·1쪽(paper.ts mainRows)이 모두 이 차례 그대로다.
 * on = 고른 업무(picks, 고른 순서). every(전체 선택)면 고른 것 뒤에 이 기간의 모든 업무(뒤에 적은 일도). 고르지 않았으면 결과를 적었거나 며칠에 걸쳐 이어서 한 끝난 일(제목이 같은 것은 하나).
 * fill = on 만으로 한 쪽이 차지 않을 때 뒤에 채울 업무(직접 뺀 off 는 채우지 않음, 사용자 2026-12-27 「페이지를 다 채워야 될거 아냐」). all = 고르기 목록(on → fill → 나머지). */
export function yearWorks(wl: Worklog, start: string, end: string, picks: string[] | undefined, every = false, off: string[] = []): { on: Work[]; fill: Work[]; all: Work[] } {
  const ws = works(wl, start, end, { decided: false, shown: shownIn(wl, "year", start).entries }), { keys } = threadIndex(forReport(wl));
  const going = new Set(ongoingAt(asOf(forReport(wl), end), end).map((c) => c.key)), late = (w: Work) => Number(going.has(w.key));
  const sure = (w: Work) => w.entries.length > 1 || w.entries.some((e) => e.detail?.result?.trim());
  // 시스템이 정하는 차례: 끝난 일(sure 먼저) → 제목이 앞과 같은 되풀이 → 진행 중. 무리 안에서는 mainOrder(mainworks.ts).
  const base = [...mainOrder(ws.filter(sure), wl), ...mainOrder(ws.filter((w) => !sure(w)), wl)], seen = new Set<string>();
  const first = base.filter((w) => !late(w) && !seen.has(w.title) && seen.add(w.title)), lead = new Set(first), sys = [...first, ...base.filter((w) => !lead.has(w)).sort((a, b) => late(a) - late(b))];
  // 예전에 고른 열쇠는 일지 하나(e:)였다 → 그 일지가 든 줄기로 찾는다.
  const byKey = new Map(ws.map((w) => [w.key, w])), find = (k: string) => byKey.get(k) ?? byKey.get(keys.get(k.replace(/^e:/, "")) ?? "");
  const chosen = picks?.map(find).filter((w): w is Work => !!w), on = [...new Set(every ? [...(chosen ?? []), ...sys] : chosen ?? first.filter(sure))];
  const used = new Set(on), titles = new Set(on.filter((w) => !late(w)).map((w) => w.title)), out = new Set(off.map(find)), again = (w: Work) => Number(titles.has(w.title));
  const fill = sys.filter((w) => !used.has(w) && !out.has(w)).sort((a, b) => late(a) - late(b) || again(a) - again(b)).slice(0, Math.max(0, MAIN_MAX - titles.size));
  return { on, fill, all: [...new Set([...on, ...fill, ...sys])] };
}

/** 연간 업무 고르기: 전체 선택 · 전체 해제 · 자동으로 고르기 · 하나 고르기·빼기 · 차례 바꾸기. 줄은 regenerate 가 다시 만든다. */
export type YearPick = "all" | "none" | "auto" | { key: string; on: boolean } | { move: number; to: number };
export function pickYear(r: Report, wl: Worklog, how: YearPick): Report {
  const { picks: _p, pickAll: _a, pickOff: _o, ...rest } = r;
  if (how === "auto") return rest;
  const { on, all } = yearWorks(wl, r.start, r.end, r.picks, how === "all" || r.pickAll), order = on.map((w) => w.key);
  if (how === "none") return { ...rest, picks: [], pickOff: all.map((w) => w.key) };   // 하나씩 모두 푼 것과 같다
  if (how === "all") return { ...rest, picks: order, pickAll: true };
  if ("key" in how) {
    const picks = [...order.filter((k) => k !== how.key), ...(how.on ? [how.key] : [])];
    const off = [...(r.pickOff ?? []).filter((k) => k !== how.key), ...(how.on ? [] : [how.key])];   // 체크를 푼 업무는 빈 자리에도 다시 채우지 않는다
    return { ...rest, picks, ...(off.length ? { pickOff: off } : {}), ...(picks.length === all.length ? { pickAll: true as const } : {}) };   // 하나씩 골라 모두면 전체 선택과 같다
  }
  if (how.to < 0 || how.to >= order.length) return r;
  [order[how.move], order[how.to]] = [order[how.to]!, order[how.move]!];
  return { ...rest, picks: order, ...(r.pickAll ? { pickAll: true as const } : {}), ...(r.pickOff ? { pickOff: r.pickOff } : {}) };
}

export function draftItems(wl: Worklog, kind: ReportKind, start: string, end: string, picks?: string[], pickAll?: boolean, pickOff?: string[]): Item[] {
  const p = aggregate(wl, kind, start, end);
  const out: Item[] = [], shown = shownIn(wl, kind, start).entries, ongoing = ongoingAt(wl, end);
  if (kind === "day" || kind === "week") {
    // 한 가지 일은 한 줄(사용자 2026-12-01), 모든 업무를 육하원칙으로(사용자 2026-12-25).
    for (const w of works(wl, start, end, { shown })) out.push(workItem(wl, w, "1", start, end));
    for (const u of p.late) out.push(lateItem(wl, u, "1l", end));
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
    for (const u of p.late) out.push(lateItem(wl, u, "2l", end));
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
    const ys = yearWorks(wl, start, end, picks, pickAll, pickOff);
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
/** 화면·인쇄에 쓸 줄: 고친 문장이 있으면 그것(원본이 바뀌었으면 표시). prevKeys = 다시 만들기 전 줄 열쇠(새 항목 표시용). */
export function lines(r: Report, prevKeys?: Set<string>): Line[] {
  const off = new Set(Object.entries(r.edits).filter(([, e]) => e.hide).map(([k]) => matterOf(k)).filter((x) => x !== null));
  return r.items.map((item) => {
    const e = r.edits[item.key], hidden = !!e?.hide || off.has(matterOf(item.key) ?? "");
    if (e && e.text !== item.text) return { item, text: e.text, auto: item.text, hidden, state: e.orig === item.text ? "고침" : "원본 바뀜" };
    return { item, text: item.text, auto: item.text, hidden, state: e ? "고침" : prevKeys && !prevKeys.has(item.key) ? "새 항목" : "자동" };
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
export function regenerate(r: Report, wl: Worklog, now: string): { report: Report; prevKeys: Set<string> } {
  if (r.confirmed) throw new Error("확정한 보고서는 다시 만들 수 없습니다. 사본을 만들어 수정하세요.");
  const prevKeys = new Set(r.items.map((x) => x.key));
  const items = draftItems(wl, r.kind, r.start, r.end, r.picks, r.pickAll, r.pickOff);
  return { report: { ...r, items, edits: followEdits(r, items), generatedAt: now }, prevKeys };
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
export function newReport(wl: Worklog, kind: ReportKind, date: string, id: string, now: string): Report {
  const { start, end } = periodOf(kind, date);
  const version = Math.max(0, ...wl.reports.filter((x) => !x.deleted && x.kind === kind && x.start === start).map((x) => x.version)) + 1;
  return { id, kind, start, end, version, items: draftItems(wl, kind, start, end), edits: {}, generatedAt: now };
}
/** 확정: 그때 줄과 문서를 통째로 얼린다. */
export function confirm(r: Report, html: string, now: string): Report {
  if (r.confirmed) return r;
  const items = lines(r).filter((l) => !l.hidden).map((l) => ({ ...l.item, text: l.text }));
  return { ...r, confirmed: { at: now, items, html } };
}
/** 확정본을 고치려면 사본(다음 판)을 만든다. 고친 문장·사례 순서는 이어받는다. */
export function copyReport(r: Report, wl: Worklog, id: string, now: string): Report {
  const version = Math.max(...wl.reports.filter((x) => !x.deleted && x.kind === r.kind && x.start === r.start).map((x) => x.version)) + 1;
  const items = draftItems(wl, r.kind, r.start, r.end, r.picks, r.pickAll, r.pickOff);
  return { id, kind: r.kind, start: r.start, end: r.end, version, copiedFrom: r.id, items, edits: { ...followEdits(r, items) }, picks: r.picks, ...(r.pickAll ? { pickAll: r.pickAll } : {}), ...(r.pickOff ? { pickOff: r.pickOff } : {}), ...(r.dutyPicks ? { dutyPicks: r.dutyPicks, dutyAt: now } : {}), generatedAt: now };
}

/** 화면에 보일 보고서: 확정 전이면 늘 지금 일지로 만든 줄(고친 문장은 그대로). 저장된 초안이 예전 것이면 새 일지와 새 양식의 칸이 비어 보이던 것(사용자 2026-12-26 「왜 어떻게의 내용이 다 비어있는데?」).
 *  달라진 것이 없으면 같은 객체. 고치거나 확정할 때 이 줄이 저장된다. */
export function freshReport(r: Report, wl: Worklog, now: string): Report {
  if (r.confirmed) return r;
  const x = regenerate(r, wl, now).report;
  return x.items.length === r.items.length && x.items.every((y, i) => y.key === r.items[i]!.key && y.text === r.items[i]!.text) ? r : x;
}

// ───────── 과장 문구 점검(제안 6) ─────────
const BIG = /(절감|창출|수익|이익 증가|효과|연간|매년|억\s*원\s*절약)/;
const DONE = /(완료|해결|마무리|끝냄|끝났)/;
const APPROVED = /(승인|결정됨|적용됨|채택)/;

/** 확정 전에 볼 것: 근거·상태와 맞지 않을 수 있는 말. 막지는 않고 알려 준다. */
export function lint(r: Report, wl: Worklog): { key: string; text: string; why: string }[] {
  const all = new Map(units(wl).map((u) => [u.key, u])), going = new Set(ongoingAt(wl, r.end).map((c) => c.key));
  const out: { key: string; text: string; why: string }[] = [];
  for (const l of lines(r)) {
    if (l.hidden) continue;
    const unitKey = l.item.key.replace(/^[a-z0-9]+:/, "");
    const u = all.get(unitKey);
    const t = l.text;
    // 「절감」은 줄어든 세금·비용의 확정 금액이 있을 때만 허용(사용자 질문 2026-11-30 답).
    const imp = u ? story(u, r.end).impact : null;
    const okSave = imp?.type === "세금·비용을 줄임" && imp.status === "확정" && imp.amount != null;
    const tt = okSave ? t.replace(/절감/g, "") : t;
    if (BIG.test(tt) && !BIG.test(l.auto)) out.push({ key: l.item.key, text: t, why: "절감·수익·연간 같은 말이 입력한 근거에 없습니다." });
    if (going.has(unitKey) && DONE.test(t) && !DONE.test(l.auto)) out.push({ key: l.item.key, text: t, why: `이 사안은 ${r.end.slice(5).replace("-", "/")} 기준 '진행 중'입니다.` });
    if (APPROVED.test(t) && !APPROVED.test(l.auto)) out.push({ key: l.item.key, text: t, why: "승인·적용은 경영진 결정 항목에 적은 것만 사용합니다." });
    if (/%/.test(t) && !/%/.test(l.auto)) out.push({ key: l.item.key, text: t, why: "증감률은 입력한 전후 값이 있을 때만 사용합니다." });
  }
  return out;
}

export { compareQty };

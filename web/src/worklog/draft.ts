// 업무 보고 초안: 기간 집계(aggregate.ts)를 보고 줄(Item)로. 문장은 입력한 칸을 그대로 잇는다.
// 지키는 것(사용자 요청 5): 금액을 절감·수익으로 바꾸거나 연간 환산하지 않음 / 내가 한 일과 경영진 결정을 따로 /
// 진행 중을 완료로 쓰지 않음 / 비교 자료가 없으면 증감을 만들지 않음 / 정기 운영만으로도 보고가 됨.
import type { Entry, EvidenceKey, Impact, Item, ItemEdit, Metric, Report, ReportKind, Worklog } from "./model";
import { AREAS, TRIGGER_NAME, impactName, STATE_LABEL, entryKind, forReport } from "./model";
import { deadlineRows } from "./events";
import { aggregate, compareQty, confirmedText, latestNext, md, pendingDecision, periodOf, prevPeriod, stateAt, units, type Period, type Unit } from "./aggregate";
import { doneBy, threadKeys, threads } from "./thread";

const n = (v: number) => v.toLocaleString("ko-KR");
export const qtyText = (q: { item: string; amount: number; unit: string }) => `${q.item} ${n(q.amount)}${q.unit}`;
const clip = (s: string, max = 80) => { const t = s.replace(/\s+/g, " ").trim(); return t.length > max ? t.slice(0, max - 1) + "…" : t; };

export function metricText(m: Metric): string {
  if (m.before != null && m.after != null) return `${m.name} ${n(m.before)}${m.unit} → ${n(m.after)}${m.unit}`;
  const v = m.value ?? m.after ?? m.before;
  return v == null ? m.name : `${m.name} ${n(v)}${m.unit}`;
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
  if (withIssue && t(d.action)) s.push(`조치: ${t(d.action)}${d.role ? `(역할: ${d.role})` : ""}`);
  else if (d.role && !(t(d.action) || t(d.problem))) s.push(`역할: ${d.role}`);
  if (t(d.result)) s.push(`결과: ${t(d.result)}${d.resultDate || t(d.resultBy) ? ` (${confirmedText(d)})` : ""}`);
  if (d.next && t(d.next.what)) s.push(`다음 조치: ${t(d.next.what)}${t(d.next.who) ? ` · ${t(d.next.who)}` : ""}${d.next.due ? ` · ${md(d.next.due)}까지` : ""}`);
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
export function story(u: Unit, end: string) {
  const es = u.entries.filter((e) => e.date <= end);
  const pick = (f: (e: Entry) => string | undefined) => es.map(f).filter((x): x is string => !!x?.trim()).map((x) => x.trim());
  const problem = pick((e) => e.detail?.problem);
  const actions = es.filter((e) => e.detail?.action?.trim()).map((e) => `${md(e.date)} ${e.detail!.action!.trim()}${e.detail!.role ? `(역할: ${e.detail!.role})` : ""}`);
  const results = es.filter((e) => e.detail?.result?.trim() && e.detail.resultDate && e.detail.resultDate <= end).sort((a, b) => (a.detail!.resultDate! < b.detail!.resultDate! ? -1 : 1)).map((e) => `${e.detail!.result!.trim()} (${confirmedText(e.detail!)})`);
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
const it = (key: string, sec: string, text: string, refs: string[]): Item => ({ key, sec, text, refs });

/** 대표에게 주는 의미 꼬리표: [돈 · 1,234,000원(이체 파일 12/5)]. 금액은 적은 원자료 값 하나만. */
// 금액 옆 근거: 적은 원자료 → 없으면 근거 번호 → 둘 다 없으면 「본인 기록」(검토 나-9).
export const impactTag = (x: Impact | null, keys: string[] = []) => x ? `[${x.type === "기타" ? `기타: ${impactName(x)}` : impactName(x)}${x.amount != null ? ` · ${x.status ? `${x.status} ` : ""}${n(x.amount)}원(${x.basis?.trim() || keys.join(", ") || "본인 기록"})` : ""}] ` : "";
/** 단위의 회사에 남은 것(가-1). */
export const impactOf = (u: Unit, end: string) => story(u, end).impact;

/** 성과 한 줄(대표가 알아보게, 사용자 2026-11-30): 꼬리표 제목 — 문제 → 내가 한 일 → 확인된 결과(전→후). 적힌 칸만. */
function achievementLine(u: Unit, end: string): string {
  const s = story(u, end);
  const parts = [`${impactTag(s.impact, s.keys)}${u.title.trim()}`];
  if (u.kind === "이슈" && s.facts.length) parts.push(`예정돼 있던 사실: ${s.facts.join("; ")}`);
  // 문장을 짧게 자르지 않고(120자), 조치는 날짜순으로 모두(검토 나-9).
  if (s.problem.length) parts.push(`문제: ${clip(s.problem[0]!, 120)}`);
  if (s.actions.length) parts.push(`조치: ${clip(s.actions.map((a) => a.replace(/^\d+\. \d+\. /, "")).join("; "), 200)}`);
  if (s.results.length) parts.push(`결과: ${s.results[0]}${s.results.length > 1 ? `; 후속 결과: ${s.results.slice(1).join("; ")}` : ""}`);
  if (s.metrics.length) parts.push(`전→후: ${s.metrics.join(", ")}`);
  if (s.decisions.length) parts.push(`대표 결정: ${s.decisions.join("; ")}`);
  if (s.keys.length) parts.push(`근거: ${s.keys.join(", ")}`);   // 다시 찾을 수 있는 번호(검토 다-4)
  return parts.join(" — ");
}
/** 지난 기간 추가 성과 한 줄: 결과 확인일을 앞에 붙인다(검토 결정 라-1). */
const lateLine = (u: Unit, end: string) => `${achievementLine(u, end)} — 결과 확인일: ${md(u.confirmedOn!)}(지난 기간)`;
function openLine(u: Unit, end: string): string {
  const st = stateAt(u, end), nx = latestNext(u, end), need = pendingDecision(u, end);
  const parts = [`[${STATE_LABEL[st] ?? st}] ${u.title.trim()}`];
  if (need) parts.push(`결재 요청: ${need}`);
  if (nx) parts.push(`다음 조치: ${nx.what.trim()}${nx.who.trim() ? ` · ${nx.who.trim()}` : ""}${nx.due ? ` · ${md(nx.due)}까지` : ""}`);
  return parts.join(" — ");
}
function issueLine(e: Entry): string | null {
  const d = e.detail;
  // 정기 업무의 조치는 「주간 업무 내역」 처리 내용에 나온다. 이슈 및 조치 표는 문제가 적혔거나 이슈로 적은 것만(2026-12-01).
  if (!d?.problem?.trim() && !(entryKind(e) === "이슈" && d?.action?.trim())) return null;
  const parts = [`${md(e.date)} ${e.text.trim()}`];
  if (d.problem?.trim()) parts.push(`문제: ${d.problem.trim()}`);
  if (d.action?.trim()) parts.push(`조치: ${d.action.trim()}${d.role ? `(역할: ${d.role})` : ""}`);
  return parts.join(" — ");
}

/** 지난 기간에 적은 "다음 우선순위"(후속 관리 사안)가 이번 기간에 어떻게 됐는지(제안 5). */
export function priorityCheck(wl: Worklog, p: Period) {
  const prev = prevPeriod(p.kind, p.start);
  const conf = wl.reports.find((r) => !r.deleted && r.kind === p.kind && r.start === prev.start && r.confirmed);
  const before = aggregate(wl, p.kind, prev.start, prev.end);
  const keys = conf ? conf.confirmed!.items.filter((x) => x.key.startsWith("o:")).map((x) => x.key.slice(2)) : before.open.map((u) => u.key);
  const all = new Map(units(wl).map((u) => [u.key, u]));
  return keys.flatMap((k) => {
    const u = all.get(k);
    if (!u) return [];
    const now = stateAt(u, p.end), did = u.entries.some((e) => e.date >= p.start && e.date <= p.end);
    const res = now === "결과 확인" ? "결과 확인" : now === "끝남" ? "끝냄" : did ? "진행함" : "기록 없음";
    return [{ key: k, title: u.title, result: res as "결과 확인" | "끝냄" | "진행함" | "기록 없음" }];
  });
}

/** 연간 대표 사례 후보(결과 확인일이 그해). picks 가 있으면 그 순서·그것만. */
export function yearCases(p: Period, picks: string[] | undefined): Unit[] {
  if (!picks) return p.achievements;
  return picks.map((k) => p.achievements.find((u) => u.key === k)).filter((u): u is Unit => !!u);
}

/** 연간 비매출 기여 묶음: 의사결정 지원(분야·결정 칸), 리스크 사전 발견(이슈), 반복 업무 개선(개선). 한 사례가 두 묶음에 들 수 있음. */
export function contributions(p: Period) {
  const us = [...p.achievements, ...p.progressed.filter((u) => !p.achievements.includes(u))];
  return {
    decision: us.filter((u) => u.area === "경영 보고·분석" || u.entries.some((e) => e.date <= p.end && (e.detail?.decision || e.detail?.decisionNeeded?.trim()))),
    risk: us.filter((u) => u.kind === "이슈"),
    improve: us.filter((u) => u.kind === "개선"),
  };
}

/** 정기 업무 '안정 운영' 실적(사용자 2026-11-30): 사이트 기록의 기한(지급일)을 지킨 횟수. 기록이 없으면 줄을 만들지 않는다. */
export function onTimeItems(wl: Worklog, start: string, end: string): Item[] {
  const rows = deadlineRows(wl, start, end);
  const NAME: Record<string, string> = { "이체 파일": "대량이체 파일 작성", "대표 보고 인쇄": "주간 대표 보고" };
  return [...new Set(rows.map((r) => r.type))].map((t) => {
    const rs = rows.filter((r) => r.type === t), late = rs.filter((r) => !r.onTime);
    return it(`t:${t}`, "1t", `[기한·시간] ${NAME[t] ?? t}: ${n(rs.length)}회 중 ${n(rs.length - late.length)}회 지급일까지 마침${late.length ? ` (늦음: ${late.map((r) => `${md(r.due)} 지급분`).join(", ")})` : ""}`, []);
  });
}

export function draftItems(wl: Worklog, kind: ReportKind, start: string, end: string, picks?: string[]): Item[] {
  const p = aggregate(wl, kind, start, end);
  const out: Item[] = [];
  if (kind === "week") {
    // 한 가지 일은 한 줄(사용자 2026-12-01 「할 일 등록과 완료가 떨어져 나와 보기 불편」): 같은 줄기(사안·다음 할 일로 이어진 일지)를
    // 한 줄로 묶고 처리 내용에 날짜순 경과(시작 → 진행 → 완료)와 남은 일을 적는다. 혼자인 일지는 전처럼 한 줄.
    const wr = forReport(wl), keys = threadKeys(wr), ths = new Map(threads(wr).map((x) => [x.key, x]));
    const done = new Set<string>();
    for (const e of p.entries) {
      const k = keys.get(e.id) ?? `e:${e.id}`, th = ths.get(k);
      if (done.has(k)) continue;
      done.add(k);
      const inP = p.entries.filter((x) => (keys.get(x.id) ?? `e:${x.id}`) === k).sort((a, b) => (a.date < b.date ? -1 : a.date > b.date ? 1 : a.createdAt < b.createdAt ? -1 : 1));
      const open = (th?.todos ?? []).filter((x) => !x.doneOn);
      if (!th || (inP.length === 1 && !th.case && th.entries.length === 1 && !open.length)) {
        out.push(it(`e:${e.id}`, "1", [`${md(e.date)} [${e.area}] ${entryText(e)}`, ...entryDetailSegs(e, !issueLine(e))].join(" — "), [e.id]));
        continue;
      }
      const root = th.root!, title = th.case?.title.trim() || root.text.trim();
      const steps = inP.map((x) => {
        const what = x.id === root.id ? "시작" : doneBy(wr, x.id).length ? "완료" : "진행";
        const segs = entryDetailSegs(x, !issueLine(x)).filter((g) => !g.startsWith("다음 조치:"));
        // 제목과 같은 글이면 되풀이하지 않는다(사안 없는 줄기는 제목 = 처음 일지).
        const body = x.id === root.id && !th.case ? [x.qty.length ? entryText(x).slice(x.text.trim().length).trim() : "", ...segs].filter(Boolean) : [entryText(x), ...segs];
        return `${md(x.date)} ${what}${body.length ? `: ${body.join(" · ")}` : ""}`;
      });
      const before = root.date < start ? [`이전: ${md(root.date)} ${clip(root.text, 40)}${th.entries.filter((x) => x.date < start).length > 1 ? ` 외 ${th.entries.filter((x) => x.date < start).length - 1}건` : ""}`] : [];
      const left = open.map((x) => `남은 일: ${x.title.trim()}${x.due ? `(${md(x.due)}까지)` : ""}`);
      out.push(it(`g:${k}`, "1", [`${md(inP[0]!.date)} [${inP[0]!.area}] ${title}`, ...before, ...steps, ...left].join(" — "), inP.map((x) => x.id)));
    }
    for (const u of p.achievements) out.push(it(`a:${u.key}`, "1c", achievementLine(u, end), refsOf(u, end)));
    for (const u of p.late) out.push(it(`l:${u.key}`, "1l", lateLine(u, end), refsOf(u, end)));
    for (const x of p.decisions) out.push(it(`r:${x.entry.id}`, "1d", `대표 결정: ${decisionText(x.entry)}${x.unit ? ` — ${x.unit.title.trim()}` : ""}`, [x.entry.id]));
    for (const e of p.entries) { const s = issueLine(e); if (s) out.push(it(`d:${e.id}`, "2", s, [e.id])); }
    for (const u of p.open) out.push(it(`o:${u.key}`, "3", openLine(u, end), refsOf(u, end)));
    for (const u of p.open) {
      const need = pendingDecision(u, end), nx = latestNext(u, end);
      const other = nx && nx.who.trim() && !/^(나|본인|내가)$/.test(nx.who.trim());
      if (need || other) out.push(it(`q:${u.key}`, "4", `${u.title.trim()} — ${need ? `결재 요청: ${need}` : `협조 필요: ${nx!.who.trim()} ${nx!.what.trim()}`}${nx?.due ? ` · ${md(nx.due)}까지` : ""}`, refsOf(u, end)));
    }
  } else if (kind === "month") {
    for (const a of AREAS) {
      const es = p.entries.filter((e) => e.area === a && entryKind(e) === "정기");
      if (!es.length) continue;
      const texts = [...new Set(es.map((e) => clip(e.text, 40)))];
      const scope = [...new Set(es.map((e) => e.detail?.scope?.trim()).filter((x): x is string => !!x))];
      const res = es.filter((e) => e.detail?.result?.trim()).map((e) => e.detail!.result!.trim());
      if (res.length) scope.push(`결과: ${res.join(", ")}`);
      out.push(it(`m1:${a}`, "1", `${a}: ${texts.slice(0, 4).join(", ")}${texts.length > 4 ? ` 외 ${texts.length - 4}가지` : ""}${scope.length ? ` (범위: ${scope.join(", ")})` : ""}`, es.map((e) => e.id)));
    }
    for (const r of p.redo) out.push(it(`m1r:${r.cause}`, "1r", `재작업(원인: ${r.cause}${r.depts.length ? ` · ${r.depts.join(", ")}` : ""}) 기록 ${n(r.entries)}건${r.qty.length ? `, ${r.qty.map(qtyText).join(", ")}` : ""}`, p.entries.filter((e) => e.redo?.cause === r.cause).map((e) => e.id)));
    for (const u of p.achievements) out.push(it(`a:${u.key}`, "2", `[${u.area}] ${achievementLine(u, end)}`, refsOf(u, end)));
    for (const u of p.late) out.push(it(`l:${u.key}`, "2l", `[${u.area}] ${lateLine(u, end)}`, refsOf(u, end)));
    for (const x of p.decisions) out.push(it(`r:${x.entry.id}`, "2", `대표 결정: ${decisionText(x.entry)}${x.unit ? ` — ${x.unit.title.trim()}` : ""}`, [x.entry.id]));
    // 개선 과제 진행: 개선만, 문제도 함께(검토 나-12). 이슈는 「차월 중점 관리」에 나온다.
    for (const u of p.progressed.filter((x) => x.kind === "개선")) {
      const s = story(u, end), probs = u.entries.filter((e) => e.date >= start && e.date <= end && e.detail?.problem?.trim()).length;
      out.push(it(`p:${u.key}`, "4", `${u.title.trim()}${s.problem.length ? ` — 문제: ${clip(s.problem.at(-1)!, 120)}` : ""}${probs > 1 ? ` — 이달 문제 기록 ${probs}번` : ""}${s.actions.length ? ` — 조치: ${s.actions.at(-1)}` : ""}`, refsOf(u, end)));
    }
    // 이미 결과 확인·종료한 사안의 이달 후속 기록(검토 나-3): 월간에서 사라지지 않게.
    for (const u of p.followUps) {
      const es = u.entries.filter((e) => e.date >= start && e.date <= end), last = es.at(-1)!;
      const st = u.confirmedOn && u.confirmedOn < start ? `완료(${md(u.confirmedOn)})` : `종료(${md(u.endedOn!)})`;
      const act = es.map((e) => e.detail?.action?.trim()).filter(Boolean).at(-1);
      out.push(it(`f:${u.key}`, "4f", `${u.title.trim()} — 상태: ${st} — 이달 후속 기록 ${n(es.length)}건(${md(last.date)} ${clip(act ?? last.text, 60)})`, es.map((e) => e.id)));
    }
    for (const u of p.open) out.push(it(`o:${u.key}`, "5", openLine(u, end), refsOf(u, end)));
  } else {
    for (const a of AREAS) {
      const es = p.entries.filter((e) => e.area === a);
      if (!es.length) continue;
      const months = new Set(es.map((e) => e.date.slice(0, 7))).size;
      const scope = [...new Set(es.map((e) => e.detail?.scope?.trim()).filter((x): x is string => !!x))];
      out.push(it(`y1:${a}`, "1", `${a}: 기록 ${n(es.length)}건, ${months}개월${scope.length ? ` (범위: ${scope.slice(0, 5).join(", ")}${scope.length > 5 ? " 외" : ""})` : ""}`, es.map((e) => e.id)));
    }
    for (const u of yearCases(p, picks)) {
      const s = story(u, end);
      const lines = [`${impactTag(s.impact)}${u.title.trim()}`,   // 구분 칸·금액 꼬리표(검토 2026-11-30)
        s.problem.length ? `문제: ${s.problem.join("; ")}` : "",
        s.actions.length ? `조치: ${s.actions.join("; ")}` : "",
        s.results.length ? `결과: ${s.results.join("; ")}` : "",
        s.metrics.length ? `전→후: ${s.metrics.join(", ")}` : "",
        s.decisions.length ? `대표 결정: ${s.decisions.join("; ")}` : "",
        u.kind === "이슈" && s.facts.length ? `예정돼 있던 사실: ${s.facts.join("; ")}` : "",
        `근거: ${s.keys.length ? s.keys.join(", ") : `업무일지 ${s.count}건${s.evidence.length ? `(${s.evidence.join(", ")})` : ""}`}`].filter(Boolean);
      out.push(it(`s:${u.key}`, "2", lines.join("\n"), refsOf(u, end)));
    }
    const c = contributions(p);
    for (const [sec, us] of [["3a", c.decision], ["3b", c.risk], ["3c", c.improve]] as const)
      for (const u of us) out.push(it(`${sec}:${u.key}`, sec, `${u.title.trim()} — 상태: ${STATE_LABEL[stateAt(u, end)] ?? stateAt(u, end)}`, refsOf(u, end)));
    for (const u of p.open) out.push(it(`o:${u.key}`, "4", openLine(u, end), refsOf(u, end)));
  }
  return out;
}

// ───────── 고치기 · 다시 만들기 · 확정 ─────────

export type LineState = "자동" | "고침" | "원본 바뀜" | "새 항목";
export interface Line { item: Item; text: string; state: LineState; auto: string; hidden: boolean }

/** 화면·인쇄에 쓸 줄: 고친 문장이 있으면 그것(원본이 바뀌었으면 표시). prevKeys = 다시 만들기 전 줄 열쇠(새 항목 표시용). */
export function lines(r: Report, prevKeys?: Set<string>): Line[] {
  return r.items.map((item) => {
    const e = r.edits[item.key];
    if (e) return { item, text: e.text, auto: item.text, hidden: !!e.hide, state: e.orig === item.text ? "고침" : "원본 바뀜" };
    return { item, text: item.text, auto: item.text, hidden: false, state: prevKeys && !prevKeys.has(item.key) ? "새 항목" : "자동" };
  });
}
/** 근거가 없어져 초안에 없는 줄의 고친 문장(지우지 않고 남겨 보인다). */
export const orphanEdits = (r: Report) => Object.entries(r.edits).filter(([k]) => !r.items.some((x) => x.key === k)).map(([key, e]) => ({ key, ...e }));

/** 다시 만들기: 자동 줄만 바꾸고 고친 문장은 그대로 둔다. 확정본은 다시 만들지 않는다. */
export function regenerate(r: Report, wl: Worklog, now: string): { report: Report; prevKeys: Set<string> } {
  if (r.confirmed) throw new Error("확정한 보고서는 다시 만들 수 없습니다. 사본을 만들어 수정하세요.");
  const prevKeys = new Set(r.items.map((x) => x.key));
  return { report: { ...r, items: draftItems(wl, r.kind, r.start, r.end, r.picks), generatedAt: now }, prevKeys };
}
export function editLine(r: Report, key: string, text: string, now: string, hide = false): Report {
  if (r.confirmed) throw new Error("확정한 보고서는 수정할 수 없습니다.");
  const item = r.items.find((x) => x.key === key);
  const prev = r.edits[key];
  const edits = { ...r.edits };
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
  return { id, kind: r.kind, start: r.start, end: r.end, version, copiedFrom: r.id, items: draftItems(wl, r.kind, r.start, r.end, r.picks), edits: { ...r.edits }, picks: r.picks, generatedAt: now };
}

/** 초안을 만든 뒤 일지가 바뀌어 다시 세면 줄이 달라지는지(검토 2026-11-30: 요지·표 어긋남 막기). */
export function isStale(r: Report, wl: Worklog): boolean {
  if (r.confirmed) return false;
  const now = draftItems(wl, r.kind, r.start, r.end, r.picks);
  return now.length !== r.items.length || now.some((x, i) => x.key !== r.items[i]!.key || x.text !== r.items[i]!.text);
}

// ───────── 과장 문구 점검(제안 6) ─────────
const BIG = /(절감|창출|수익|이익 증가|효과|연간|매년|억\s*원\s*절약)/;
const DONE = /(완료|해결|마무리|끝냄|끝났)/;
const APPROVED = /(승인|결정됨|적용됨|채택)/;

/** 확정 전에 볼 것: 근거·상태와 맞지 않을 수 있는 말. 막지는 않고 알려 준다. */
export function lint(r: Report, wl: Worklog): { key: string; text: string; why: string }[] {
  const all = new Map(units(wl).map((u) => [u.key, u]));
  const out: { key: string; text: string; why: string }[] = [];
  if (isStale(r, wl)) out.push({ key: "", text: "", why: "초안을 만든 뒤 일지가 바뀌었습니다. 「다시 만들기」를 눌러 재계산한 뒤 확정하세요." });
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
    if (u && DONE.test(t) && !DONE.test(l.auto) && stateAt(u, r.end) !== "결과 확인") out.push({ key: l.item.key, text: t, why: `이 사안은 ${r.end.slice(5).replace("-", "/")} 기준 '${stateAt(u, r.end)}'입니다.` });
    if (APPROVED.test(t) && !APPROVED.test(l.auto)) out.push({ key: l.item.key, text: t, why: "승인·적용은 경영진 결정 항목에 적은 것만 사용합니다." });
    if (/%/.test(t) && !/%/.test(l.auto)) out.push({ key: l.item.key, text: t, why: "증감률은 입력한 전후 값이 있을 때만 사용합니다." });
  }
  return out;
}

export { compareQty };

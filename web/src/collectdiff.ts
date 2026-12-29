// 제안 8 「수집 전후 달라진 것 요약」: 자료 수집 전(before)과 후(after)의 자료를 견줘 무엇이 달라졌는지 짧게 보인다.
// 열쇠는 코드로만 잡는다(이름으로 맞추지 않음). 줄 순서가 달라도 같은 것으로 본다. 장부 값은 바꾸지 않고 세기만 한다.
//  - 분개장(올해·작년): 같은 해끼리 전표일(da_date)+전표번호(no_acct). 줄은 normalizeJournal 로 읽어 중복을 한 번만 센다.
//  - 자금계획 상세: 받을 때마다 줄 번호가 바뀔 수 있어(report/changes.ts) 번호는 쓰지 않는다. 비고의 원전표(거래처코드·일자·순번), 없으면 입출금·거래처코드·자금항목 코드로 묶고
//    그 안에서 일자·금액이 같은 것끼리 짝을 짓는다(planFromParts: 조각끼리 겹친 같은 줄은 한 번만).
//  - 인트라넷 지급요청(작년·올해·내년 목록): quo_num(요청 고유번호, paymentKey). 목록 번호는 다시 매겨져 쓰지 않는다.
import type { Captures } from "./localstore";
import type { RawRow } from "./calc/journal";
import { normalizeJournal } from "./calc/journal";
import { voucherKey } from "./calc/keys";
import { payDue, payDueText } from "./calc/payreq";
import { str } from "./calc/str";
import { planItems, paymentKey } from "./calc/parts";
import { journalRowsByYear, openingPartGisu, trialPartYear } from "./calc/yearview";
import { withPlanDirection } from "./calc/plandir";
import { YEAR_LIST_SOURCES, yearListRows, type YearListResult } from "./calc/yearLists";
import { amt, cnt, parseLooseAmount } from "./calc/money";
import { ALL_SOURCES } from "./view";
import { esc, md } from "./report/format";
import { seoulWhen, toIso, yearPrefix, seoulYear } from "./calc/util";
import { howBox, type How, say } from "./calc/how";

const TOP = 5;
const partsOf = (c: Captures, s: string) => Object.entries(c[s]?.parts ?? {});
const ymd = toIso;
const sum = (xs: number[]) => xs.reduce((a, b) => a + b, 0);

export interface BigItem { date: string; text: string; amount: number }
export interface JournalDiff {
  added: number; removed: number; changed: number;
  /** 새 전표의 차변 합. */
  addedDebit: number;
  top: BigItem[];            // 새 전표 중 큰 것(차변 합 순)
}
export type PlanChangeKind = "새로 생김" | "없어짐" | "일자 바뀜" | "금액 바뀜" | "일자·금액 바뀜";
export interface PlanChangeRow { kind: PlanChangeKind; label: string; date: string; beforeDate: string | null; amount: number; beforeAmount: number | null }
export interface PlanDiff {
  /** changed: 바뀐 줄 수. 일자와 금액이 함께 바뀐 줄은 dateChanged·amountChanged 에 다 들지만 여기엔 한 번. */
  added: number; removed: number; changed: number; dateChanged: number; amountChanged: number;
  addedAmount: number; removedAmount: number;
  /** 금액이 바뀐 줄의 (후 − 전) 합. */
  amountDelta: number;
  top: PlanChangeRow[];      // 금액이 큰 순
}
export interface PayDiff {
  /** addedAmount: 금액을 읽은 새 요청만 더함. addedUnknown: 금액을 못 읽은 새 요청 건수(합계에 안 넣음). */
  added: number; addedAmount: number; addedUnknown: number; statusChanged: number;
  /** 앞뒤 자료에 다 있는 해 목록에서 없어진 요청. */
  removed: number;
  top: BigItem[];
}
export interface CountDiff { source: string; label: string; before: number; after: number }
export interface Diff {
  /** 받기 전 자료가 아예 없었음(첫 수집). */
  first: boolean;
  /** 앞에 없다가 이번에 처음 받은 자료 이름들(first 가 아닐 때). */
  newSources: string[];
  journal: JournalDiff | null;
  plan: PlanDiff | null;
  payments: PayDiff | null;
  /** 그 밖 자료: 줄 수 변화(달라진 것만). */
  others: CountDiff[];
  /** 달라진 것이 하나도 없음. */
  none: boolean;
}

// ---- 분개장 ----
interface V { date: string; debit: number; remark: string; sig: string }
function vouchers(rows: RawRow[]): Map<string, V> {
  const lines = normalizeJournal(rows).lines;
  const by = new Map<string, { date: string; debit: number; remark: string; sigs: string[] }>();
  for (const l of lines) {
    const k = voucherKey(l);
    let v = by.get(k);
    if (!v) { v = { date: l.date, debit: 0, remark: "", sigs: [] }; by.set(k, v); }
    v.debit += l.debit;
    if (!v.remark && l.remark) v.remark = l.remark;
    v.sigs.push([l.account, l.debit, l.credit, l.tradeCode, l.project].join("\u0000"));
  }
  const out = new Map<string, V>();
  for (const [k, v] of by) out.set(k, { date: v.date, debit: v.debit, remark: v.remark, sig: v.sigs.sort().join("\u0001") });
  return out;
}
function journalDiff(b: Captures, a: Captures): JournalDiff {
  // 같은 해끼리만 견준다. 1월 첫 받기에서 올해 자리의 장부가 작년 것에서 새해 것으로 바뀌어도 작년 전표가 없어진 것으로 세지 않는다(문제 분석 1-5).
  // 앞뒤에 다 있는 해와, 앞에 없던 새해(뒤 자료의 가장 늦은 해)만 센다. 처음 받은 지난 해 장부는 새 전표가 아니다.
  const jb = journalRowsByYear(b), ja = journalRowsByYear(a), last = [...jb.keys()].sort().pop() ?? "";
  const years = [...ja.keys()].filter((y) => jb.has(y) || y > last);
  const of = (m: Map<string, RawRow[]>) => vouchers(years.flatMap((y) => m.get(y) ?? []));
  const vb = of(jb), va = of(ja);
  let added = 0, changed = 0, addedDebit = 0;
  const news: BigItem[] = [];
  for (const [k, v] of va) {
    const o = vb.get(k);
    if (!o) { added++; addedDebit += v.debit; news.push({ date: ymd(v.date), text: v.remark, amount: v.debit }); }
    else if (o.sig !== v.sig) changed++;
  }
  let removed = 0;
  for (const k of vb.keys()) if (!va.has(k)) removed++;
  news.sort((x, y) => y.amount - x.amount);
  return { added, removed, changed, addedDebit, top: news.slice(0, TOP) };
}

// ---- 자금계획 상세 ----
interface PI { date: string; amount: number; label: string }
function planGroups(c: Captures): Map<string, PI[]> {
  const m = new Map<string, PI[]>();
  for (const it of planItems(withPlanDirection(c)).items) {
    // 원전표가 적힌 줄은 자금계획 변동(calc/planchanges.ts)과 같은 원전표 열쇠로 따라가고, 없는 줄만 입출금·거래처·자금항목으로 묶는다.
    const k = it.ref ? `ref:${it.direction}:${it.ref}` : [it.direction, it.tradeCode, it.itemCode].join("\u0000");
    const arr = m.get(k) ?? [];
    arr.push({ date: it.date, amount: it.amount, label: it.label });
    m.set(k, arr);
  }
  return m;
}
const bucket = <T>(xs: T[], keyOf: (x: T) => string) => { const m = new Map<string, T[]>(); for (const x of xs) { const k = keyOf(x), g = m.get(k); g ? g.push(x) : m.set(k, [x]); } return m; };

function planDiff(b: Captures, a: Captures): PlanDiff {
  const gb = planGroups(b), ga = planGroups(a);
  const rows: PlanChangeRow[] = [];
  for (const k of new Set([...gb.keys(), ...ga.keys()])) {
    // 1) 일자·금액이 모두 같은 줄끼리 지운다.
    const rest = new Map<string, PI[]>();
    for (const x of gb.get(k) ?? []) { const kk = `${x.date}|${x.amount}`; (rest.get(kk) ?? rest.set(kk, []).get(kk)!).push(x); }
    let na: PI[] = [];
    for (const x of ga.get(k) ?? []) { const g = rest.get(`${x.date}|${x.amount}`); if (g?.length) g.pop(); else na.push(x); }
    let nb = [...rest.values()].flat();
    // 2) 일자가 같고 금액이 다른 것 → 금액 바뀜, 3) 금액이 같고 일자가 다른 것 → 일자 바뀜. 짝은 순서대로.
    for (const mode of ["date", "amount"] as const) {
      const pool = bucket(nb, (x) => (mode === "date" ? x.date : String(x.amount)));
      const left: PI[] = [];
      for (const x of na) {
        const g = pool.get(mode === "date" ? x.date : String(x.amount));
        const y = g?.pop();
        if (y) rows.push(mode === "date"
          ? { kind: "금액 바뀜", label: x.label, date: x.date, beforeDate: y.date, amount: x.amount, beforeAmount: y.amount }
          : { kind: "일자 바뀜", label: x.label, date: x.date, beforeDate: y.date, amount: x.amount, beforeAmount: y.amount });
        else left.push(x);
      }
      na = left; nb = [...pool.values()].flat();
    }
    // 4) 원전표가 같은 줄은 일자와 금액이 함께 바뀌어도 같은 줄이다.
    if (k.startsWith("ref:")) {
      const n = Math.min(na.length, nb.length);
      for (let i = 0; i < n; i++) rows.push({ kind: "일자·금액 바뀜", label: na[i]!.label, date: na[i]!.date, beforeDate: nb[i]!.date, amount: na[i]!.amount, beforeAmount: nb[i]!.amount });
      na = na.slice(n); nb = nb.slice(n);
    }
    for (const x of na) rows.push({ kind: "새로 생김", label: x.label, date: x.date, beforeDate: null, amount: x.amount, beforeAmount: null });
    for (const y of nb) rows.push({ kind: "없어짐", label: y.label, date: y.date, beforeDate: null, amount: y.amount, beforeAmount: null });
  }
  const of = (...kinds: PlanChangeKind[]) => rows.filter((r) => kinds.includes(r.kind));
  const amountRows = of("금액 바뀜", "일자·금액 바뀜");
  return {
    added: of("새로 생김").length, removed: of("없어짐").length, changed: of("일자 바뀜", "금액 바뀜", "일자·금액 바뀜").length,
    dateChanged: of("일자 바뀜", "일자·금액 바뀜").length, amountChanged: amountRows.length,
    addedAmount: sum(of("새로 생김").map((r) => r.amount)), removedAmount: sum(of("없어짐").map((r) => r.amount)),
    amountDelta: sum(amountRows.map((r) => r.amount - (r.beforeAmount ?? 0))),
    top: [...rows].sort((x, y) => Math.abs(y.amount - (y.beforeAmount ?? 0)) - Math.abs(x.amount - (x.beforeAmount ?? 0)) || Math.abs(y.amount) - Math.abs(x.amount)).slice(0, TOP),
  };
}

// ---- 인트라넷 지급요청 ----
const APPROVAL = ["팀장승인", "관리팀승인", "사장님승인"];
/** 요청 열쇠 → 줄(같은 열쇠는 앞 줄). */
function payMap(rows: RawRow[]): Map<string, RawRow> {
  const m = new Map<string, RawRow>();
  for (const r of rows) { const k = paymentKey(r); if (!m.has(k)) m.set(k, r); }
  return m;
}
/** 작년·올해·내년 목록을 화면과 같은 규칙(yearListRows)으로 견준다. 새로 생김·없어짐은 앞뒤에 다 있는 해 목록의 요청만 세고(앞 자료에 없던 해는 견줄 수 없음),
 *  있는지는 모든 해에서 찾는다(다른 해 목록에 겹쳐 나온 요청을 없어졌다고 하지 않게). */
function payDiff(b: Captures, a: Captures): PayDiff | null {
  const lb = yearListRows(b, "payment"), la = yearListRows(a, "payment"), years = new Set(lb.years.filter((y) => la.years.includes(y)));
  if (!years.size) return null;   // 앞뒤에 다 있는 해가 없으면 견줄 수 없다
  // 내용(승인 상태·금액)은 겹친 해 목록 가운데 늦게 받은 줄(merged). 번호를 화면용으로 바꾸기 전 줄로만 본다: 고유번호 없는 옛 줄은 번호가 열쇠라 바뀐 번호와 섞이면 같은 요청이 다르게 보인다.
  const mb = payMap(lb.merged), ma = payMap(la.merged);
  /** 앞뒤에 다 있는 해 목록에 나온 요청의 열쇠. */
  const inYears = (l: YearListResult) => new Set(l.bySource.flatMap((s) => s.rows).filter((r) => years.has(str(r.목록연도))).map(paymentKey));
  let added = 0, addedAmount = 0, addedUnknown = 0, statusChanged = 0;
  const news: BigItem[] = [];
  for (const k of inYears(la)) {
    const r = ma.get(k);
    if (!r || mb.has(k)) continue;
    added++;
    const amt = parseLooseAmount(r.금액);
    if (amt === null) { addedUnknown++; continue; }   // 못 읽은 금액은 합계·큰 요청에 넣지 않고 건수만(사용자 카드 Q3 2026-12-23)
    addedAmount += amt;
    news.push({ date: payDue(r) ? ymd(payDue(r)!) : payDueText(r), text: str(r.파트너) || str(r["파트너(페이먼트)"]), amount: amt });
  }
  for (const [k, r] of ma) { const o = mb.get(k); if (o && APPROVAL.some((f) => str(o[f]) !== str(r[f]))) statusChanged++; }
  news.sort((x, y) => y.amount - x.amount);
  const removed = [...inYears(lb)].filter((k) => !ma.has(k)).length;
  return { added, addedAmount, addedUnknown, statusChanged, removed, top: news.slice(0, TOP) };
}

const SPECIAL = new Set(["wehago_journal", "wehago_journal_prev", "wehago_plan_detail", ...YEAR_LIST_SOURCES.payment]);
const count = (c: Captures, s: string) => partsOf(c, s).reduce((n, [, p]) => n + p.rows.length, 0);

/** 해가 바뀌면 작년 것이 「_prev」 자리로 옮겨 가는 자료와 그 조각의 해(기수). 두 자리를 합쳐 같은 해끼리만 견준다: 새해 것과 작년 것을 견주면 줄 수가 크게 줄어든 것처럼 보인다. */
const MOVED: Record<string, (k: string, p: { rows: unknown[] }) => string | null> = { wehago_trial_balance: trialPartYear, wehago_opening: openingPartGisu };
/** 해 → 조각 이름(시산표는 기준일이 달라도 그해 하나) → 가장 늦게 받은 조각의 줄 수. 해를 모르면 "". */
function yearCounts(c: Captures, s: string): Map<string, number> {
  const best = new Map<string, { y: string; at: string; n: number }>();
  for (const [k, p] of [...partsOf(c, s), ...partsOf(c, `${s}_prev`)]) {
    const y = MOVED[s]!(k, p) ?? "", id = s === "wehago_trial_balance" ? y : k, o = best.get(id);
    if (!o || String(p.at) > o.at) best.set(id, { y, at: String(p.at), n: p.rows.length });
  }
  const out = new Map<string, number>();
  for (const { y, n } of best.values()) out.set(y, (out.get(y) ?? 0) + n);
  return out;
}

export function collectDiff(before: Captures, after: Captures): Diff {
  const first = Object.keys(before).length === 0;
  const has = (c: Captures, s: string) => !!c[s] && partsOf(c, s).length > 0;
  const newSources = first ? [] : Object.keys(after).filter((s) => has(after, s) && !has(before, s)).map((s) => ALL_SOURCES[s] ?? after[s]!.label);
  // 앞 자료가 없던 자료는 견줄 수 없다(처음 받은 자료로만 알림).
  const comparable = (s: string) => !first && has(before, s) && has(after, s);
  const journal = comparable("wehago_journal") ? journalDiff(before, after) : null;
  const plan = comparable("wehago_plan_detail") ? planDiff(before, after) : null;
  const payments = first ? null : payDiff(before, after);
  const others: CountDiff[] = [];
  if (!first) for (const s of Object.keys(after)) {
    if (SPECIAL.has(s) || !has(after, s) || !has(before, s)) continue;
    if (MOVED[s.replace(/_prev$/, "")]) {
      if (s.endsWith("_prev")) continue;
      const x = yearCounts(before, s), z = yearCounts(after, s), ys = [...z.keys()].filter((y) => x.has(y)), tot = (m: Map<string, number>) => sum(ys.map((y) => m.get(y)!));
      if (tot(x) !== tot(z)) others.push({ source: s, label: ALL_SOURCES[s] ?? after[s]!.label, before: tot(x), after: tot(z) });
      continue;
    }
    const b = count(before, s), a = count(after, s);
    if (a !== b) others.push({ source: s, label: ALL_SOURCES[s] ?? after[s]!.label, before: b, after: a });
  }
  const none = !first && newSources.length === 0 && others.length === 0
    && !(journal && (journal.added || journal.removed || journal.changed))
    && !(plan && (plan.added || plan.removed || plan.changed))
    && !(payments && (payments.added || payments.removed || payments.statusChanged));
  return { first, newSources, journal, plan, payments, others, none };
}

// ---- 그리기 ----
function oneLine(d: Diff): string {
  if (d.first) return "처음 수집 자료입니다. 다음 수집부터 달라진 것을 알려 드립니다.";
  if (d.none) return "새로 생기거나 바뀐 전표·자금계획·지급 요청이 없고, 나머지 자료도 줄 수가 그대로입니다.";
  const p: string[] = [];
  const j = d.journal;
  if (j?.added) p.push(`새 전표 ${cnt(j.added)}건`);
  if (j?.removed) p.push(`없어진 전표 ${cnt(j.removed)}건`);
  if (j?.changed) p.push(`내용이 바뀐 전표 ${cnt(j.changed)}건`);
  const l = d.plan;
  if (l) { const t = l.added + l.removed + l.changed; if (t) p.push(`자금계획 일정 ${cnt(t)}건 변경`); }
  const y = d.payments;
  if (y?.added) p.push(`새 지급요청 ${cnt(y.added)}건`);
  if (y?.removed) p.push(`없어진 지급요청 ${cnt(y.removed)}건`);
  if (y?.statusChanged) p.push(`승인 상태 바뀐 지급요청 ${cnt(y.statusChanged)}건`);
  for (const s of d.newSources) p.push(`${s} 처음 받음`);
  for (const o of d.others) p.push(`${o.label} ${cnt(Math.abs(o.after - o.before))}행 ${o.after > o.before ? "늘음" : "줄음"}`);
  return p.join(", ");
}
const when = (iso: string) => seoulWhen(iso) ?? iso;
/** 짧은 날짜 M/D. 받은 날(서울)의 해와 다른 해면 앞에 「YYYY/」(해를 넘긴 변경이 헷갈리지 않게). */
const mdYear = (refYear: number | null) => (d: string) => { const i = toIso(d); return `${refYear === null || !/^\d{4}-/.test(i) ? "" : yearPrefix(i, refYear)}${md(i)}`; };
const big = (xs: BigItem[], head: string, mdY: (d: string) => string) => xs.length
  ? `<table><thead><tr><th>${head}</th><th>내용</th><th class="n">금액</th></tr></thead><tbody>${xs.map((x) => `<tr><td>${/^\d{4}-\d{2}-\d{2}$/.test(x.date) ? mdY(x.date) : esc(x.date)}</td><td>${esc(x.text)}</td><td class="n">${amt(x.amount)}</td></tr>`).join("")}</tbody></table>` : "";

export function renderCollectDiff(d: Diff, at: string): string {
  const mdY = mdYear(at && !Number.isNaN(Date.parse(at)) ? seoulYear(at) : null);
  const sections: string[] = [];
  if (d.journal) {
    const j = d.journal;
    sections.push(`<h3>위하고 분개장</h3><table><tbody><tr><td>새 전표</td><td class="n">${cnt(j.added)}건</td></tr><tr><td>없어진 전표</td><td class="n">${cnt(j.removed)}건</td></tr><tr><td>내용이 바뀐 전표</td><td class="n">${cnt(j.changed)}건</td></tr><tr><td>새 전표의 차변 합</td><td class="n">${amt(j.addedDebit)}</td></tr></tbody></table>${big(j.top, "큰 새 전표 · 전표일", mdY)}`);
  }
  if (d.plan) {
    const l = d.plan;
    const top = l.top.length ? `<table><thead><tr><th>변화</th><th>일자</th><th>내용</th><th class="n">금액</th></tr></thead><tbody>${l.top.map((r) => `<tr><td>${r.kind}</td><td>${r.beforeDate && r.beforeDate !== r.date ? `${mdY(r.beforeDate)} → ` : ""}${mdY(r.date)}</td><td>${esc(r.label)}</td><td class="n">${r.beforeAmount !== null && r.beforeAmount !== r.amount ? `${amt(r.beforeAmount)} → ` : ""}${amt(r.amount)}</td></tr>`).join("")}</tbody></table>` : "";
    sections.push(`<h3>위하고 자금계획(상세)</h3><table><tbody><tr><td>신규</td><td class="n">${cnt(l.added)}건</td><td class="n">${amt(l.addedAmount)}</td></tr><tr><td>없어짐</td><td class="n">${cnt(l.removed)}건</td><td class="n">${amt(l.removedAmount)}</td></tr><tr><td>일자 변경</td><td class="n">${cnt(l.dateChanged)}건</td><td class="n"></td></tr><tr><td>금액 변경</td><td class="n">${cnt(l.amountChanged)}건</td><td class="n">${amt(l.amountDelta)}</td></tr></tbody></table>${top}`);
  }
  if (d.payments) {
    const y = d.payments;
    sections.push(`<h3>인트라넷 지급 요청</h3><table><tbody><tr><td>새 요청</td><td class="n">${cnt(y.added)}건</td><td class="n">${amt(y.addedAmount)}${y.addedUnknown ? ` · 모름 ${cnt(y.addedUnknown)}건` : ""}</td></tr><tr><td>없어진 요청</td><td class="n">${cnt(y.removed)}건</td><td class="n"></td></tr><tr><td>승인 상태가 바뀐 요청</td><td class="n">${cnt(y.statusChanged)}건</td><td class="n"></td></tr></tbody></table>${big(y.top, "큰 새 요청 · 요청일", mdY)}`);
  }
  if (d.others.length) sections.push(`<h3>기타 자료</h3><table><thead><tr><th>자료</th><th class="n">전</th><th class="n">후</th></tr></thead><tbody>${d.others.map((o) => `<tr><td>${esc(o.label)}</td><td class="n">${cnt(o.before)}줄</td><td class="n">${cnt(o.after)}줄</td></tr>`).join("")}</tbody></table>`);
  const how: How = [["견준 것", "받기 전 자료와 받은 뒤 자료. 코드로 맞추고 이름·행 순서는 쓰지 않음"], ["분개장 열쇠", "전표일 + 전표번호"], ["내용이 바뀐 전표", "계정·차변·대변·거래처코드·프로젝트 중 하나라도 다른 것"],
    ["자금계획 열쇠", "비고에 적힌 원전표(거래처코드·일자·순번). 행 번호는 받을 때마다 바뀔 수 있어 쓰지 않음"], ["원전표 없는 계획", "입출금·거래처코드·자금항목 코드로 묶어 일자·금액이 같은 줄끼리 짝지음"], ["일자·금액 변경", "일자만 다르면 일자 변경, 금액만 다르면 금액 변경"],
    ["지급 요청 열쇠", "견적 번호. 작년·올해·내년 목록을 함께 봄"], ["처음 받은 해 목록", "견줄 앞 자료가 없어 세지 않음"], ["승인 상태 변경", "팀장·관리팀·사장님 승인 항목이 달라진 것"], ["장부 값", "바꾸지 않고 세기만 함"]];
  const body = sections.length ? sections.join("") : `<p class="meta">견줄 자료가 없습니다.</p>`;
  return `<section class="block"><h2>수집 전후 달라진 것</h2><p>${say(oneLine(d))}</p>${at ? `<p class="meta">${esc(when(at))} 수집 기준</p>` : ""}
<details><summary>자료별로 보기</summary>${body}${howBox(how)}</details></section>`;
}

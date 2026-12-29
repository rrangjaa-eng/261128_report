// 대표 보고에서 직접 고친 값(사용자 요청 2026-11-30: 인트라넷 원자료가 실제와 달라도 본인 확인표에서 다 고칠 수 없음).
// 원자료와 본인 확인표는 그대로 두고, 고친 값을 따로 저장해 대표 보고 모델에만 덮어쓴다.
// 줄은 이름이 아니라 코드 열쇠로 찾는다(이름은 보여 줄 때만): 출금 = 자금계획 비고의 원 전표(거래처코드-YYYYMMDDNN), 지급 요청 = 인트라넷 요청 번호,
// 프로젝트·계산서 = 프로젝트 코드, 외상매출금 = 거래처코드 + 매출 전표 줄(또는 자금계획 원 전표).
// 합계·잔액·판단은 고친 줄로 다시 계산된다(derive 가 모델에서 계산하므로). 합계 자체는 고치지 않는다.
import type { Payout, PaymentRequest, Project, ReportModel } from "./model";
import { cnt, wonT } from "../calc/money";
import { payGroups } from "./derive";
import { esc } from "./format";
import { mdKo } from "../calc/util";
import { tradeKey } from "../calc/keys";
import { isoM, reportMonthOf } from "./fromCalcUtil";

export type EditKind = "pay" | "payg" | "req" | "ar" | "inv" | "proj";
export type Val = string | number | boolean | null;
export interface Edit { kind: EditKind; key: string; field: string; value: Val; /** 고칠 때의 원자료 값 */ orig: Val; at: string; /** 고칠 때의 줄 이름. 줄이 자료에서 빠져도 무엇을 고쳤는지 보이게(열쇠는 사람이 읽는 글이 아님). 2026-12-27 전에 고친 것에는 없다. */ label?: string; /** 「이번 보고에서 빼기」의 보고 기간: 주간 = 지급 주 금요일(YYYY-MM-DD), 월간·연간·팀장 = 보고 달(YYYY-MM). 그 보고에서만 뺀다(2026-12-29). 없으면 기간을 남기기 전에 뺀 것이라 늘 쓴다. */ period?: string }
export type Edits = Record<string, Edit>;
export const EDITS_KEY = "reportEdits";

/** 어느 보고를 그리는지. 주간은 지급 주, 나머지는 월간 보고 달로 「이번 보고」를 가른다. */
export type EditDoc = "week" | "month" | "year" | "team";
/** 이 자료로 그리는 보고의 기간. 월간 보고 달은 모델의 지난달 칸이 아니라 기준일에서 읽는다(월말이 기준일이면 모델마다 지난달 칸이 다르다). */
const periodOf = (m: ReportModel, doc: EditDoc) => (doc === "week" ? m.fourWeeks.payDate : isoM(reportMonthOf(m.asOf.replace(/-/g, ""))));
/** 다른 보고 기간에서만 뺀 것이면 true(이 보고에는 쓰지 않는다). */
const pastDrop = (m: ReportModel, e: Edit, doc: EditDoc) => !!e.period && e.period !== periodOf(m, doc);

/** 고친 값 한 칸의 자리. 「이번 보고에서 빼기」는 기간마다 따로 남긴다: 다음 보고에서 또 빼도 앞 보고의 것이 남는다. */
export const editId = (kind: EditKind, key: string, field: string, period?: string) => `${kind}|${key}|${field}${period ? `|${period}` : ""}`;

export type FieldType = "text" | "won" | "date" | "bool" | "project" | "team";
export interface FieldDef { field: string; label: string; type: FieldType }
export const FIELDS: Record<EditKind, { title: string; fields: FieldDef[] }> = {
  pay: { title: "금요일 출금", fields: [
    { field: "project", label: "프로젝트", type: "project" }, { field: "what", label: "내용", type: "text" },
    { field: "amount", label: "금액", type: "won" }, { field: "drop", label: "이번 보고에서 빼기", type: "bool" }] },
  payg: { title: "금요일 출금(같은 항목 묶음)", fields: [
    { field: "name", label: "이름(거래처 항목)", type: "text" }, { field: "what", label: "내용", type: "text" }] },
  req: { title: "금요일 출금(자금계획에 없던 요청)", fields: [
    { field: "project", label: "프로젝트", type: "project" }, { field: "what", label: "내용", type: "text" },
    { field: "amount", label: "금액", type: "won" }] },
  ar: { title: "연체 외상매출금", fields: [{ field: "amount", label: "금액", type: "won" }, { field: "drop", label: "이번 보고에서 빼기", type: "bool" }] },
  inv: { title: "계산서 낼 것", fields: [
    { field: "date", label: "계산서 낼 날", type: "date" }, { field: "amount", label: "금액", type: "won" }, { field: "drop", label: "이번 보고에서 빼기", type: "bool" }] },
  proj: { title: "프로젝트", fields: [
    { field: "name", label: "이름", type: "text" }, { field: "teamId", label: "팀", type: "team" },
    { field: "planRevenue", label: "계약 금액", type: "won" }, { field: "planCost", label: "실행가(원가 예산)", type: "won" },
    { field: "done", label: "완료", type: "bool" }] },
};

/** 고친 값 한 칸을 화면 글(HTML)로(대표 보고의 고친 목록·경영관리 「고친 것」 붙임이 함께 씀, 보고서 안 다시 빼기 묶음). 금액 꼴만 화면이 고른다. */
export const editValueText = (...a: Parameters<typeof editValuePlain>): string => esc(editValuePlain(...a));
/** 같은 값을 꾸밈 없는 글로. */
export function editValuePlain(m: Pick<ReportModel, "projects" | "teams">, kind: EditKind, field: string, v: unknown, won: (n: number) => string): string {
  const t = FIELDS[kind].fields.find((f) => f.field === field)?.type;
  if (v === null || v === "") return "없음";
  if (t === "bool") return v ? "예" : "아니오";
  if (t === "won" && typeof v === "number") return won(v);
  if (t === "project") return m.projects.find((p) => p.id === v)?.name ?? String(v);
  if (t === "team") return m.teams.find((x) => x.id === v)?.name ?? String(v);
  return String(v);
}

/** 글자 칸은 줄바꿈·겹친 빈칸을 한 칸으로(입력 칸이 줄바꿈을 못 담아, 안 고쳤는데 고친 것으로 잡히지 않게). */
const one = (s: string) => s.replace(/\s+/g, " ").trim();
const payWhat = (q: PaymentRequest | null) => (q ? one([q.item, q.detail].filter(Boolean).join(" · ")) : "");

/** 묶은 출금(요청서 없는 같은 자금항목) 줄의 기본 이름·내용. 대표 주간 표와 고치기가 같은 글을 쓴다. */
export const paygName = (itemName: string, n: number) => `${itemName} ${cnt(n)}건`;
export const paygWhat = (n: number) => `자금계획 같은 항목 ${cnt(n)}건을 묶음(지급요청서 없음)`;
/** 묶은 출금 줄 열쇠 = 자금항목 코드 + 그 주 금요일(지급일). 자금항목만 열쇠로 쓰면 고친 이름이 다음 주·다음 달 같은 항목 묶음에도 붙었다(땜빵 조사 묶음 2). */
export const paygKey = (m: ReportModel, item: string) => `${item}@${m.fourWeeks.payDate}`;
/** 묶음 줄의 건들: 대표 주간 표와 같은 묶음 판정(derive.ts payGroups, 3건 이상)만 쓴다(중복 계산 묶음 9). */
const paygOf = (m: ReportModel, key: string) => {
  const at = key.lastIndexOf("@");
  if (at < 0 || key.slice(at + 1) !== m.fourWeeks.payDate) return [];
  return payGroups(m.payouts.filter((p) => p.checked)).get(key.slice(0, at)) ?? [];
};

/** 원자료(고치기 전 모델)에서 그 줄의 칸 값과 줄 이름. 줄이 없으면 null. */
export function rowOf(m: ReportModel, kind: EditKind, key: string): { label: string; key?: string | null; values: Record<string, Val> } | null {
  switch (kind) {
    case "pay": {
      const p = m.payouts.find((x) => x.key === key) ?? m.payouts.find((x) => x.keyAlt === key);
      return p ? { label: p.client, key: p.key, values: { project: p.request?.project?.code ?? "", what: payWhat(p.request), amount: p.amount, drop: false } } : null;
    }
    case "payg": {
      const g = paygOf(m, key);
      if (!g.length) return null;
      const nm = g[0]!.itemName || "같은 자금항목";
      return { label: nm, values: { name: paygName(nm, g.length), what: paygWhat(g.length) } };
    }
    case "req": {
      const q = m.unplannedRequests.find((x) => x.id === key);
      return q ? { label: q.client, values: { project: q.project?.code ?? "", what: payWhat(q), amount: q.amount } } : null;
    }
    case "ar": {
      const r = m.overdue.find((x) => x.key === key) ?? m.overdue.find((x) => x.keyAlt === key);
      return r ? { label: r.client, key: r.key, values: { amount: r.amount, drop: false } } : null;
    }
    case "inv": {
      const v = m.monthSales.invoicesDue.find((x) => x.id === key);
      return v ? { label: v.client, values: { date: v.date, amount: v.amount, drop: false } } : null;
    }
    case "proj": {
      const p = m.projects.find((x) => x.id === key);
      return p ? { label: p.name, values: { name: one(p.name), teamId: p.teamId, planRevenue: p.planRevenue, planCost: p.planCost, done: p.done } } : null;
    }
  }
}

export type EditState = "적용" | "원자료 바뀜" | "자료에 없음" | "지난 보고";
export interface EditStatus { id: string; edit: Edit; /** 줄 이름(늘 읽히는 글, 내부 열쇠 아님) */ label: string; /** 지금 보고서 줄의 열쇠(다른 열쇠 alt 로 고친 것도 그 줄로) */ key: string; now: Val; state: EditState }
/** 보고서 줄 표시(docs.ts data-edit)와 같은 글. */
export const editRowId = (x: EditStatus) => `${x.edit.kind}|${x.key}`;

const tradeOf = (key: string | null | undefined) => { const c = key?.match(/^plan:(.+?)-\d{8}/)?.[1] ?? key?.match(/^ar:([^:]+):/)?.[1]; return c ? tradeKey(c) : ""; };
/** 같은 거래처(금요일 출금)·같은 자금항목(묶은 줄)에 지난번 적은 글, 최근 것부터 다섯 개까지. 거래처코드·자금항목 코드로만 잇는다. */
export function pastTexts(edits: Edits, kind: EditKind, key: string, field: string): string[] {
  const who = (k: string) => (kind === "pay" ? tradeOf(k) : kind === "payg" ? k.split("@")[0]! : ""), me = who(key);
  if (!me) return [];
  return [...new Set(Object.values(edits).filter((e) => e.kind === kind && e.field === field && e.key !== key && who(e.key) === me)
    .sort((a, b) => b.at.localeCompare(a.at)).flatMap((e) => (typeof e.value === "string" && e.value.trim() ? [e.value.trim()] : [])))].slice(0, 5);
}
/** 자료에서 빠진 줄의 이름: 고칠 때 남긴 이름, 없으면(예전에 고친 것) 같은 거래처코드·프로젝트의 이름, 그것도 없으면 무엇인지만. */
function goneName(m: ReportModel, e: Edit): string {
  if (e.label) return e.label;
  switch (e.kind) {
    case "proj": case "inv": return m.projects.find((p) => p.id === e.key)?.name ?? `프로젝트 ${e.key}`;
    case "req": return `지급요청 ${e.key}`;
    case "payg": { const d = e.key.slice(e.key.lastIndexOf("@") + 1); return /^\d{4}-\d{2}-\d{2}$/.test(d) ? `${mdKo(d)}에 낸 같은 항목 묶음` : "같은 항목 묶음"; }
    default: { const t = tradeOf(e.key); return (t && [...m.payouts, ...m.overdue].find((x) => tradeOf(x.key) === t || tradeOf(x.keyAlt) === t)?.client) || "이름이 남지 않은 거래처"; }
  }
}

/** 지난 기록의 고친 값과 지금 고친 값을 나란히(직접 정한 값 되돌리기): [무엇, 지금 고친 값, 그때 고친 값]. 지금 고치지 않았으면 빈 글. */
export function editPair(m: ReportModel, now: Edit | undefined, then: Edit, trade: (code: string) => string | undefined): [string, string, string] {
  const f = FIELDS[then.kind].fields.find((x) => x.field === then.field), show = (e: Edit) => editValuePlain(m, e.kind, e.field, e.value, (n) => wonT(n));
  return [`${rowOf(m, then.kind, then.key)?.label ?? then.label ?? trade(tradeOf(then.key)) ?? goneName(m, then)}${f ? ` · ${f.label}` : ""}${then.period ? ` (${then.period})` : ""}`, now ? show(now) : "", show(then)];
}

/** 아직 보고서에 쓰는 고친 값(자료에서 빠졌거나 지난 보고에서만 뺀 것은 아님). 「고친 곳 N」은 어디서나 이 수. */
export const liveEdits = (st: EditStatus[]) => st.filter((x) => x.state !== "자료에 없음" && x.state !== "지난 보고");
/** 고친 값 하나하나가 지금 자료에서 어떤 상태인지(고친 뒤 원자료가 바뀌었거나 그 줄이 사라졌는지).
 *  other: 열어 볼 수 있는 다른 보고(이번 주·앞 주·월간)의 모델들. 여기 없어도 그중 하나에 있는 줄은 빠진 것이 아니라 그 보고의 것이므로 넣지 않는다(없는 줄이 있을 때만 부른다). */
export function editStatus(m: ReportModel, edits: Edits, other?: () => readonly (ReportModel | null)[], doc: EditDoc = "week"): EditStatus[] {
  return Object.entries(edits).flatMap(([id, e]): EditStatus[] => {
    if (e.period && e.period.length !== periodOf(m, doc).length) return [];   // 주간에서는 월간 몫, 월간에서는 주간 몫을 보이지 않는다
    const r = rowOf(m, e.kind, e.key);
    if (!r && other?.().some((o) => o && rowOf(o, e.kind, e.key))) return [];
    if (!r) return [{ id, edit: e, label: goneName(m, e), key: e.key, now: null, state: "자료에 없음" }];
    const now = r.values[e.field] ?? null;
    return [{ id, edit: e, label: r.label, key: r.key ?? e.key, now, state: pastDrop(m, e, doc) ? "지난 보고" : now === e.orig ? "적용" : "원자료 바뀜" }];
  });
}

/** 고친 값을 덮어쓴 대표 보고용 모델 사본. 원래 모델(본인 확인표가 쓰는 것)은 건드리지 않는다. */
export function applyEdits(m: ReportModel, edits: Edits, doc: EditDoc = "week"): ReportModel {
  const list = Object.entries(edits).filter(([, e]) => !pastDrop(m, e, doc));
  if (!list.length) return m;
  const by = (kind: EditKind, key: string | null | undefined) => {
    const o: Record<string, Val> = {};
    if (!key) return o;
    for (const [, e] of list) if (e.kind === kind && e.key === key) o[e.field] = e.value;
    return o;
  };
  /** key 로 고친 값, 없는 칸은 같은 줄의 다른 열쇠(keyAlt)로 고친 값. */
  const by2 = (kind: EditKind, key: string | null | undefined, alt: string | null | undefined) => ({ ...by(kind, alt), ...by(kind, key) });
  const has = (o: Record<string, Val>, f: string) => Object.hasOwn(o, f);
  const num = (v: Val, d: number) => (typeof v === "number" && Number.isFinite(v) ? v : d);
  const projOf = (code: Val) => {
    if (typeof code !== "string" || !code) return null;
    const p = m.projects.find((x) => x.id === code);
    return { code, name: p?.name ?? code };
  };
  const edited = new Set<string>();
  const mark = (kind: EditKind, key: string | null | undefined, o: Record<string, Val>) => { for (const f of Object.keys(o)) edited.add(editId(kind, key!, f)); };

  const payouts: Payout[] = m.payouts.map((p) => {
    const o = by2("pay", p.key, p.keyAlt);
    if (!Object.keys(o).length) return p;
    mark("pay", p.key, o);
    return {
      ...p,
      amount: has(o, "amount") ? num(o.amount, p.amount) : p.amount,
      ...(o.drop === true ? { checked: false, dropped: true } : {}),
      ...(has(o, "project") ? { project: projOf(o.project) } : {}),
      ...(has(o, "what") ? { what: String(o.what ?? "") } : {}),
    };
  });
  const groupLabels: Record<string, { name?: string; what?: string }> = {};
  for (const [, e] of list) if (e.kind === "payg" && paygOf(m, e.key).length && (e.field === "name" || e.field === "what") && typeof e.value === "string" && e.value.trim()) {
    (groupLabels[e.key] ??= {})[e.field] = e.value.trim();
    edited.add(editId("payg", e.key, e.field));
  }
  const unplannedRequests: PaymentRequest[] = m.unplannedRequests.map((q) => {
    const o = by("req", q.id);
    if (!Object.keys(o).length) return q;
    mark("req", q.id, o);
    return {
      ...q,
      amount: has(o, "amount") ? num(o.amount, q.amount) : q.amount,
      ...(has(o, "project") ? { project: projOf(o.project) } : {}),
      ...(has(o, "what") ? { item: String(o.what ?? ""), detail: "" } : {}),
    };
  });
  const overdue = m.overdue.flatMap((r) => {
    const o = by2("ar", r.key, r.keyAlt);
    if (!Object.keys(o).length) return [r];
    mark("ar", r.key, o);
    if (o.drop === true) return [];
    return [{ ...r, amount: has(o, "amount") ? num(o.amount, r.amount) : r.amount }];
  });
  const invoicesDue = m.monthSales.invoicesDue.flatMap((v) => {
    const o = by("inv", v.id);
    if (!Object.keys(o).length) return [v];
    mark("inv", v.id, o);
    if (o.drop === true) return [];
    return [{ ...v, date: has(o, "date") && typeof o.date === "string" && /^\d{4}-\d{2}-\d{2}$/.test(o.date) ? o.date : v.date, amount: has(o, "amount") ? (o.amount === null ? null : num(o.amount, v.amount ?? 0)) : v.amount }];
  });
  const projects: Project[] = m.projects.map((p) => {
    const o = by("proj", p.id);
    if (!Object.keys(o).length) return p;
    mark("proj", p.id, o);
    return {
      ...p,
      name: has(o, "name") && typeof o.name === "string" && o.name.trim() ? o.name.trim() : p.name,
      teamId: has(o, "teamId") && typeof o.teamId === "string" ? o.teamId : p.teamId,
      planRevenue: has(o, "planRevenue") ? num(o.planRevenue, p.planRevenue) : p.planRevenue,
      planCost: has(o, "planCost") ? num(o.planCost, p.planCost) : p.planCost,
      done: has(o, "done") ? o.done === true : p.done,
    };
  });
  return { ...m, payouts, unplannedRequests, overdue, monthSales: { ...m.monthSales, invoicesDue }, projects, edited, groupLabels };
}

/** 고친 것 하나를 되돌린다. 지금 보고에서 뺀 것이면 그때 함께 남긴 짝(주간 몫·월간 몫)도 지금 보고 기간인 것만 함께 지운다. 다른 기간의 보고에서 뺀 것은 남긴다. */
export function undoEdit(m: ReportModel, edits: Edits, id: string, doc: EditDoc = "week"): Edits {
  const e = edits[id], now = [periodOf(m, "week"), periodOf(m, "month")];
  const pair = e?.period && !pastDrop(m, e, doc) ? (x: Edit) => x.kind === e.kind && x.key === e.key && x.field === e.field && x.at === e.at && !!x.period && now.includes(x.period) : () => false;
  return Object.fromEntries(Object.entries(edits).filter(([k, x]) => k !== id && !pair(x)));
}
/** 자료에서 빠져 쓰지 않는 고친 값을 한 번에 지운다. st = editStatus 결과. */
export function dropUnused(edits: Edits, st: readonly EditStatus[]): Edits {
  const gone = new Set(st.filter((x) => x.state === "자료에 없음").map((x) => x.id));
  return Object.fromEntries(Object.entries(edits).filter(([id]) => !gone.has(id)));
}
/** 「원래대로」: 한 줄에서 지금 보고에 쓰는 고친 값을 모두 되돌린다. */
export const resetRow = (m: ReportModel, edits: Edits, kind: EditKind, key: string, doc: EditDoc = "week"): Edits =>
  Object.entries(edits).filter(([, x]) => x.kind === kind && x.key === key && !pastDrop(m, x, doc)).reduce((out, [id]) => undoEdit(m, out, id, doc), edits);

/** 한 줄의 고친 값을 바꾼다. 원자료와 같은 값으로 바꾸면 고친 것에서 뺀다(되돌리기). 이미 그렇게 고쳐 둔 칸은 고친 때도 그대로 둔다(손대지 않은 칸이 새로 고친 것이 되지 않게).
 *  「이번 보고에서 빼기」는 이번 주간 몫과 이번 월간 몫으로 남긴다(한 번 빼면 이번 주 보고와 그 달 보고에서 함께 빠진다). */
export function setRow(m: ReportModel, edits: Edits, kind: EditKind, key: string, values: Record<string, Val>, now: Date, doc: EditDoc = "week"): Edits {
  const r = rowOf(m, kind, key);
  let out = { ...edits };
  for (const [field, value] of Object.entries(values)) {
    const was = Object.entries(out).find(([, e]) => e.kind === kind && e.key === key && e.field === field && !pastDrop(m, e, doc));
    const orig = r?.values[field] ?? was?.[1].orig ?? null;
    if (value === orig) { if (was) out = undoEdit(m, out, was[0], doc); continue; }
    if (was?.[1].value === value && was[1].orig === orig) continue;
    const e: Edit = { kind, key, field, value, orig, at: now.toISOString(), ...(r?.label ? { label: r.label } : {}) };
    if (field !== "drop") out[editId(kind, key, field)] = e;
    else for (const period of [periodOf(m, "week"), periodOf(m, "month")]) out[editId(kind, key, field, period)] ??= { ...e, period };
  }
  return out;
}

/** 저장된 값이 고친 값 모양인지(손상·옛 모양이면 버린다). */
export function readEdits(v: unknown): Edits {
  if (!v || typeof v !== "object" || Array.isArray(v)) return {};
  const ok = (x: unknown) => x === null || ["string", "number", "boolean"].includes(typeof x);
  const out: Edits = {};
  for (const [id, e] of Object.entries(v as Record<string, unknown>)) {
    const x = e as Partial<Edit>;
    if (x && typeof x === "object" && typeof x.kind === "string" && x.kind in FIELDS && typeof x.key === "string" && typeof x.field === "string" && ok(x.value) && ok(x.orig))
      out[id] = { kind: x.kind as EditKind, key: x.key, field: x.field, value: x.value as Val, orig: x.orig as Val, at: typeof x.at === "string" ? x.at : "", ...(typeof x.label === "string" && x.label ? { label: x.label } : {}), ...(typeof x.period === "string" && x.period ? { period: x.period } : {}) };
  }
  return out;
}

/** 저장소 값(stored)에 이 탭에서 old → next 로 바뀐 줄만 반영한다. 다른 탭이 그 사이 저장한 줄은 남긴다. */
export function mergeEdits(stored: Edits, old: Edits, next: Edits): Edits {
  const out: Edits = { ...stored };
  for (const id of Object.keys(old)) if (!(id in next)) delete out[id];
  for (const [id, x] of Object.entries(next)) if (JSON.stringify(old[id]) !== JSON.stringify(x)) out[id] = x;
  return out;
}

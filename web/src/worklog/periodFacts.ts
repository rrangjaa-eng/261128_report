// 월간·연간 업무 보고에서 사이트가 일지와 장부로 세는 것(사용자 2026-12-28 「앞으로도 네가 정리한 식으로 매년 연간 보고가 나왔으면」).
// 기록 = 기간 안의 지우지 않은 일지 한 건. 주제나 지원금 이름은 여기에 적지 않는다: 업무 종류는 worktype.ts, 영업외 수익 이름은 장부 적요에서 온다.
import { cnt } from "../calc/money";
import { AREAS, entryKind, forReport, TRIGGER_NAME, TRIGGERS, type Area, type Entry, type WorkKind, type Worklog } from "./model";
import { guessTrigger } from "./duty";
import { guessType } from "./worktype";
import { spans } from "./sheet";
import type { NonOpLine } from "./ledger";

export type KindCount = { n: number } & Record<WorkKind, number>;
const zero = (): KindCount => ({ n: 0, 정기: 0, 이슈: 0, 개선: 0 });
const addTo = (c: KindCount, e: Entry) => { c.n++; c[entryKind(e)]++; };
export const kindText = (c: KindCount) => (["정기", "이슈", "개선"] as const).filter((k) => c[k]).map((k) => `${k} ${cnt(c[k])}`).join(" · ");

export interface Facts {
  entries: Entry[]; total: KindCount;
  slots: { name: string; c: KindCount }[];                 // 연간은 달, 월간은 주차
  areas: { area: Area; c: KindCount; types: string[] }[];  // 건수 많은 순. types = 그 분야에서 많이 한 업무 종류
  repeats: { type: string; n: number; months: number }[];  // 되풀이한 업무 종류(두 번 이상)
  triggers: { name: string; n: number }[]; triggered: number;
}
/** 보고에 싣는 일지: 「안 씀」과 이 보고서에서 뺀 줄의 일지(off)는 건수에도 넣지 않는다. */
export const periodEntries = (wl: Worklog, start: string, end: string, off: ReadonlySet<string> = new Set()) =>
  forReport(wl).entries.filter((e) => !e.deleted && e.date >= start && e.date <= end && !off.has(e.id)).sort((a, b) => a.date.localeCompare(b.date) || a.createdAt.localeCompare(b.createdAt));

export function periodFacts(wl: Worklog, kind: "month" | "year", start: string, end: string, off?: ReadonlySet<string>): Facts {
  const entries = periodEntries(wl, start, end, off), { names, at } = spans(kind, start), total = zero();
  const slots = names.map((name) => ({ name, c: zero() })), areas = new Map<Area, { c: KindCount; types: Map<string, number> }>(), types = new Map<string, { n: number; months: Set<string> }>(), whys = new Map<string, number>();
  for (const e of entries) {
    addTo(total, e); addTo(slots[at(e.date)]!.c, e);
    const a = areas.get(e.area) ?? { c: zero(), types: new Map() }, t = guessType(e, wl).type, why = guessTrigger(e, wl).trigger;
    addTo(a.c, e); areas.set(e.area, a);
    if (t !== "그 밖의 업무") { a.types.set(t, (a.types.get(t) ?? 0) + 1); const x = types.get(t) ?? { n: 0, months: new Set() }; x.n++; x.months.add(e.date.slice(0, 7)); types.set(t, x); }
    if (why) whys.set(why, (whys.get(why) ?? 0) + 1);
  }
  return {
    entries, total, slots,
    areas: [...areas].map(([area, x]) => ({ area, c: x.c, types: [...x.types].sort((a, b) => b[1] - a[1]).map(([t]) => t) })).sort((a, b) => b.c.n - a.c.n || AREAS.indexOf(a.area) - AREAS.indexOf(b.area)),
    repeats: [...types].filter(([, x]) => x.n > 1).map(([type, x]) => ({ type, n: x.n, months: x.months.size })).sort((a, b) => b.n - a.n),
    triggers: TRIGGERS.filter((k) => whys.get(k)).map((k) => ({ name: TRIGGER_NAME[k], n: whys.get(k)! })).sort((a, b) => b.n - a.n),
    triggered: [...whys.values()].reduce((a, b) => a + b, 0),
  };
}

/** 일지 날짜들 → 「1·3~4·12월」. */
export function monthsText(days: readonly string[]): string {
  const ms = [...new Set(days.map((d) => +d.slice(5, 7)))].sort((a, b) => a - b), out: string[] = [];
  for (let i = 0; i < ms.length; i++) { const from = ms[i]!; while (ms[i + 1] === ms[i]! + 1) i++; out.push(ms[i] === from ? `${from}` : `${from}~${ms[i]}`); }
  return `${out.join("·")}월`;
}

/** 장부 적요 → 항목 이름: 「_」 뒤(사람 이름·달)와 괄호, 앞뒤 날짜(연·월까지), 끝의 차수를 뗀다. 남는 말이 없으면 계정 이름. 보고서에 사람 이름이 실리지 않게 하는 길이기도 하다. */
export function remarkHead(remark: string, account: string): string {
  const s = (remark.split("_")[0] ?? "").replace(/\([^)]*\)|（[^）]*）/g, " ").trim()
    .replace(/^\d{4}(년|[-.]\d{1,2}(?!\d)([-.]\d{1,2}(?!\d))?\.?)\s*/, "").replace(/^\d{4,8}\s*/, "").replace(/^\d{1,2}월(분|\s)\s*/, "")
    .replace(/\s+[\d.~/-]+$/, "").replace(/\s*\d{1,2}월분?$/, "").replace(/\s+\d{4}년$/, "").replace(/\s*\d+차$/, "").trim();
  return /[^\d\s]/.test(s) ? s : account;
}
/** 기간 안 영업외 수익: 부서 하나의 것을 적요마다 모은다. 부서는 작성 부서(문서 머리에 적은 이름)가 장부에 있으면 그 부서, 없으면 금액이 가장 큰 부서. 다른 부서까지 나눈 표는 날짜별 내역에 있다. */
export function nonOpByRemark(xs: readonly NonOpLine[], start: string, end: string, writer?: string): { dept: string; rows: { head: string; n: number; amount: number }[]; total: number } | null {
  const by = new Map<string, NonOpLine[]>(), sum = (ls: readonly { amount: number }[]) => ls.reduce((a, x) => a + x.amount, 0);
  for (const x of xs) if (x.date >= start && x.date <= end && x.amount) { const d = x.deptCode ? x.deptName : ""; by.set(d, [...(by.get(d) ?? []), x]); }   // 부서 칸이 빈 전표는 이름 없이
  const mine = writer?.trim() ? [...by.keys()].find((d) => d && writer.trim().startsWith(d)) : undefined;
  const dept = mine ?? [...by].sort((a, b) => sum(b[1]) - sum(a[1]))[0]?.[0];
  if (dept === undefined) return null;
  const heads = new Map<string, { head: string; n: number; amount: number }>();
  for (const x of by.get(dept)!) { const head = remarkHead(x.remark ?? "", x.accountName), h = heads.get(head) ?? { head, n: 0, amount: 0 }; h.n++; h.amount += x.amount; heads.set(head, h); }
  return { dept: mine ? writer!.trim() : dept, rows: [...heads.values()].sort((a, b) => b.amount - a.amount), total: sum(by.get(dept)!) };
}

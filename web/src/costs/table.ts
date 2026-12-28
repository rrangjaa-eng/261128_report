// 계정과목별 비용표(사용자 2026-12-01: "기획팀용으로 계정과목별 합계 금액을 내서 첨부 파일처럼").
// 첨부(260722 상반기비용.xlsx)의 모양: 항목 · 세부 · 합계 · 비중 · 달별, 「행사비용 합계」「경비 합계」.
// 숫자는 장부(분개장) 값 그대로: 계정마다 차변 − 대변. 다른 자료로 보정하지 않는다.
// 계정 판단은 계정코드로만(accounts.ts). 세목(64301 등)은 앞 세 자리 묶음(64300) 아래 「세부」 줄이 된다.
// 부서는 분개장 부서 코드(nm_dept 맨 앞 대괄호)로만 거른다.
import { groupOf, inAny, isCost as isCostCode, isExpense, plSection, SALARY, type PLSection, parentCode, isYearEndCost } from "../calc/accounts";
import type { JournalLine } from "../calc/journal";
import { EXPENSE_SECS, plRows, plSum } from "../calc/profit";
import type { CostAccount } from "../report/model";
import { trialNets } from "../calc/statement";
import { voucherOrder, NO_TRADE, tradeKey, voucherKey } from "../calc/keys";
import { bookYears, coversMonths, firstMonthOf } from "../calc/prev";
import { salesTotal } from "../calc/sales";
import type { Remaining } from "../closing/remaining";
import { inputsFromCaptures } from "../calc/fromCaptures";
import type { CheckFixes } from "../calc/fixes";
import type { Captures } from "../localstore";
import type { RawRow } from "../calc/journal";

/** 비용을 셀 장부 줄 한 곳: 올해·작년·재작년 분개장, 마감 대체 전표는 뺀다(작년 분개장 12/31 마감 전표가 수익·비용을 0 으로 지우고,
 *  올해 장부도 다음 해 초 결산 뒤엔 같은 전표가 들어옴). 작년 분개장이 없으면 prevLines·prev2Lines null. 비용표 메뉴·경영 살핌이 같이 쓴다. */
export function costLines(all: Captures, fixes: CheckFixes | null) {
  const inp = inputsFromCaptures(all, fixes);
  // 작년 줄은 대표 보고·결산과 같은 점검(calc/prev.ts: 모두 작년 날짜·못 읽는 줄 없음·차변 = 대변)을 거친 book 만. 어긋나면 모름.
  const b = bookYears(inp.journalRows, inp.prevJournalRows, inp.prev2JournalRows);
  return { lines: b.lines, raw: b.raw, prevLines: b.prev?.book ?? null, prev2Lines: b.prev2, trial: inp.trial, bookDay: inp.bookDay, year: b.year };   // year = 장부의 해(1월 초 결산 전에도 작년 장부면 작년)
}

/** costLines 결과(비용표·경영 살핌이 함께 씀). */
export type CostLines = ReturnType<typeof costLines>;

export type GroupKey = "cost" | "exp";
export const GROUP_LABEL: Record<GroupKey, string> = { cost: "행사비용(원가)", exp: "경비(판관비·영업외)" };

export interface CostRow { code: string; name: string; months: number[]; total: number }
export interface CostParent extends CostRow { group: GroupKey; subs: CostRow[] }
export interface CostGroup { key: GroupKey; label: string; parents: CostParent[]; months: number[]; total: number }
export interface CostTable {
  year: string; from: number; to: number;   // 달 1~12
  months: string[];                          // YYYYMM, from~to
  dept: string | null;                       // 부서 코드, null = 전체
  groups: CostGroup[];
  monthsTotal: number[]; total: number;
  lines: number;                             // 더한 전표 줄 수
}

/** 원가(5·6·7xx) = 행사비용, 나머지(8xx 판관비, 9xx 영업외) = 경비. */
export const groupKeyOf = (code: string): GroupKey => (isCostCode(code) ? "cost" : "exp");
/** 급여 계정(801~806): 공유용 엑셀에서 달별 칸을 숨긴다(첨부 양식 「개별내역 공개 불가」). */
export const isSalary = (code: string) => inAny(code, SALARY);

/** 보이는 이름: 끝의 (도)·(판) 표시는 묶음이 이미 말해 주므로 뺀다. */
export const shortName = (n: string) => n.replace(/\((도|판)\)\s*$/, "").trim();
/** 세목 이름: '행사진행비_현장F&B(도)' → '현장F&B'. 묶음 코드 자신(64300)은 '(세목 없음)'. */
export function subName(code: string, name: string): string {
  if (code.endsWith("00")) return "(세목 없음)";
  const s = shortName(name);
  const i = s.indexOf("_");
  return i >= 0 ? s.slice(i + 1).trim() : s;
}

/** 묶음(앞 세 자리) 코드 → 이름. 묶음 코드 줄 이름이 있으면 그것, 없으면 세목 이름의 '_' 앞. */
export function parentName(code: string, names: Map<string, string>, subs: string[]): string {
  const own = names.get(code);
  if (own) return shortName(own);
  const first = shortName(names.get(subs[0]!) ?? subs[0]!);
  const i = first.indexOf("_");
  return i >= 0 ? first.slice(0, i) : first;
}

export interface BuildOpt {
  year: string; from: number; to: number; dept?: string | null;
  /** 더할 손익 구분(기본: 비용 전부 EXPENSE_SECS). 대표 보고 이익 표 비용은 ["원가", "판관비"]. */
  secs?: readonly PLSection[];
}

/** 분개장 줄 → 비용표. dept 가 "" 이면 부서 코드 없는 줄만, null/undefined 이면 전체. */
export function buildCostTable(lines: JournalLine[], o: BuildOpt): CostTable {
  const n = o.to - o.from + 1;
  const months = Array.from({ length: n }, (_, i) => `${o.year}${String(o.from + i).padStart(2, "0")}`);
  const dept = o.dept === undefined ? null : o.dept, secs = o.secs ?? EXPENSE_SECS;
  const cells = new Map<string, number[]>();
  const names = new Map<string, string>();
  let used = 0;
  for (const x of plRows(lines)) {
    const l = x.line;
    if (!secs.includes(x.sec) || l.date.slice(0, 4) !== o.year) continue;
    const m = Number(l.date.slice(4, 6));
    if (m < o.from || m > o.to) continue;
    if (dept !== null && (l.deptCode ?? "") !== dept) continue;
    const c = cells.get(l.account) ?? Array(n).fill(0);
    c[m - o.from] += x.v;
    cells.set(l.account, c);
    if (l.accountName && !names.has(l.account)) names.set(l.account, l.accountName);
    used++;
  }
  const byParent = new Map<string, string[]>();
  for (const code of [...cells.keys()].sort()) {
    const p = parentCode(code);
    byParent.set(p, [...(byParent.get(p) ?? []), code]);
  }
  const sum = (a: number[]) => round(a.reduce((s, v) => s + v, 0));
  const add = (rows: { months: number[] }[]) => Array.from({ length: n }, (_, i) => round(rows.reduce((s, r) => s + r.months[i]!, 0)));
  const groups: CostGroup[] = (["cost", "exp"] as GroupKey[]).map((key) => {
    const parents: CostParent[] = [];
    for (const [p, codes] of byParent) {
      if (groupKeyOf(p) !== key) continue;
      const subs: CostRow[] = codes.map((c) => { const ms = cells.get(c)!.map(round); return { code: c, name: subName(c, names.get(c) ?? c), months: ms, total: sum(ms) }; })
        .filter((s) => s.months.some((v) => v !== 0));
      if (!subs.length) continue;
      const ms = add(subs);
      parents.push({ code: p, name: parentName(p, names, codes), group: key, months: ms, total: sum(ms), subs });
    }
    const ms = add(parents);
    return { key, label: GROUP_LABEL[key], parents, months: ms, total: sum(ms) };
  });
  const monthsTotal = add(groups);
  return { year: o.year, from: o.from, to: o.to, months, dept, groups, monthsTotal, total: sum(monthsTotal), lines: used };
}

/** 세부 줄을 따로 보일 묶음인가: 세목이 둘 이상이거나, 하나뿐인데 묶음 코드 자신이 아닌 것. */
export const hasSubs = (p: CostParent) => p.subs.length > 1 || (p.subs.length === 1 && p.subs[0]!.code !== p.code);

/** 묶음 제목 없이 계정을 한 줄씩 늘어놓을 때의 이름: 같은 이름 계정이 있으면 구분을 붙이고(행사진행비 64300 원가·85200 판관비),
 *  구분까지 같으면 계정 코드를 붙인다. 대표 보고 계정별 비용·경영 살핌 아낄 곳이 같이 쓴다. */
function listNames(parents: readonly CostParent[]): (p: CostParent) => string {
  const secOf = (p: CostParent) => plSection(p.code) ?? GROUP_LABEL[p.group];
  const count = (k: (p: CostParent) => string) => { const m = new Map<string, number>(); for (const p of parents) m.set(k(p), (m.get(k(p)) ?? 0) + 1); return m; };
  const byName = count((p) => p.name), bySec = count((p) => `${p.name}|${secOf(p)}`);
  return (p) => byName.get(p.name)! < 2 ? p.name
    : bySec.get(`${p.name}|${secOf(p)}`)! < 2 ? `${p.name}(${secOf(p)})` : `${p.name}(${secOf(p)} ${p.code})`;
}

/** 대표 보고 「비용 계정별」: 같은 비용표를 계정과목(묶음) 한 줄씩, 그 달(ym)·누계, 누계 많은 순. 세목은 세목이 있는 묶음만(세목 없이 묶음 코드에 바로 적힌 것은 맨 끝). */
export function accountList(t: CostTable, ym: string): CostAccount[] {
  const at = t.months.indexOf(ym);   // 표 기간 밖의 달이면 그 달 칸은 0
  const line = (r: CostRow) => ({ code: r.code, name: r.name, month: at >= 0 ? r.months[at]! : 0, ytd: r.total });
  const parents = t.groups.flatMap((g) => g.parents), nameOf = listNames(parents);
  return parents.map((p) => ({
    ...line(p), name: nameOf(p),
    subs: hasSubs(p) ? p.subs.map(line).sort((a, b) => (a.code === p.code ? 1 : 0) - (b.code === p.code ? 1 : 0) || b.ytd - a.ytd) : [],
  })).sort((a, b) => b.ytd - a.ytd);
}

// ───────── 경영 살핌 ① 아낄 곳(사용자 2026-12-17, 설계 https://claude.ai/artifact/KWd4bzAXPszehzdE5DunXt) ─────────
/** 아낄 곳에서 보는 비용: 원가·판관비·영업외비용(법인세는 줄일 비용이 아니라 뺌). */
export const SAVE_SECS: readonly PLSection[] = ["원가", "판관비", "영업외비용"];
/** founded = 설립일(YYYYMMDD, 결산 답). 작년 장부에 세우기 전 달이 없는 것을 빠진 자료로 보지 않으려고. 모르면 비움. */
export interface Period { year: string; from: number; to: number; founded?: string | null }
/** 해·달·날 글자 → YYYYMMDD(달은 두 자리). 비용 탭이 기간 끝을 「31」로 쓴다(글자 비교라 그 달 끝까지). */
export const ymd = (year: string, m: number, d: string) => `${year}${String(m).padStart(2, "0")}${d}`;
/** 작년 장부: 그 달들을 다 덮지 않으면 모름(null). 0원과 가른다. */
const prevOf = (prevLines: JournalLine[] | null, py: string, o: Period) => (coversMonths(prevLines, py, o.from, o.to, o.founded) ? prevLines : null);
/** 그 기간 장부 매출(calc/sales.ts salesTotal 한 곳). */
const salesOf = (lines: JournalLine[], year: string, o: Period) => Math.round(salesTotal(lines, ymd(year, o.from, "01"), ymd(year, o.to, "31")).amount);
/** 매출 대비. 매출이 0 이하(반품이 더 많은 기간)면 비율이 뜻이 없어 null. */
export const share = (v: number | null, sales: number | null) => (v === null || sales === null || sales <= 0 ? null : v / sales);

/** 아낄 곳 「주의」 규칙 한 곳: 작년보다 늘었고 매출 대비 비율도 OUTPACE_MIN(0.2%p = 매출 1억 원에 20만 원) 이상 올랐나(매출이 는 만큼 는 것·작은 금액은 아님).
 *  하한은 2026년 장부로 정함(2026-12-27): 0.16%p 이하는 합쳐도 이익에 표가 안 나는 작은 계정이고 그 위는 0.35%p 부터라, 자료가 조금 바뀌어도 표시가 뒤집히지 않는다. 올해 값은 작년에도 회사가 있던 달끼리(costPair since)의 것을 넣는다. 계정마다(costSavings)·인건비 합(costLabor)이 함께 쓴다. */
export const OUTPACE_MIN = 0.002;
export function outpaces(now: number, prev: number | null, salesNow: number | null, salesPrev: number | null): boolean {
  const a = share(now, salesNow), b = share(prev, salesPrev);
  return prev !== null && now - prev > 0 && a !== null && b !== null && a - b >= OUTPACE_MIN - 1e-9;
}
/** 달별 금액을 k번째 달부터 더함. */
const sumFrom = (months: readonly number[], k: number) => months.slice(k).reduce((a, b) => a + b, 0);
/** 달별 장부 매출(salesTotal, 달 YYYYMM 마다). 경영 살핌 달별 표(인건비·행사 대금 시차)가 함께 쓴다. */
export const monthSales = (lines: JournalLine[], months: readonly string[]): number[] =>
  months.map((m) => salesTotal(lines, `${m}01`, `${m}31`).amount);

export interface Saving {
  code: string; name: string;
  /** prev2 = 재작년 같은 기간. 나란히 보일 뿐 달라진 폭·「주의」는 작년(prev)과만 견준다(사용자 카드 2026-12-27). */
  now: number; prev: number | null; prev2: number | null; diff: number | null;
  /** 늘어난 비율(늘어난 금액 ÷ 작년). 작년이 0 이하면 null. */
  rate: number | null;
  /** 매출 대비(그 기간 장부 매출). 매출이 없으면 null. */
  shareNow: number | null; sharePrev: number | null; sharePrev2: number | null;
  /** 올해 값 가운데 작년에도 회사가 있던 달(costPair since)부터의 것. 「주의」와 그 까닭은 이것으로 견준다. */
  same: number;
  /** 이름이 같은 다른 계정과 합친 값(same 과 같은 달, 작년). 「주의」를 정하고 까닭에 함께 적는다. 그런 계정이 없으면 null. name = 그 이름(어느 묶음의 합계인지). */
  joint: { name: string; same: number; prev: number | null } | null;
  /** 매출보다 빨리 늘어남(outpaces). 이름이 같은 다른 계정(원가 운반비·판관비 운반비)이 있으면 합쳐서도 그럴 때만: 넣는 계정만 바꾼 것은 는 것이 아니다. 화면에만. */
  flag: "주의" | null;
}
/** 경영 살핌 비용 탭이 같이 쓰는 비용표 한 벌: 올해 from~to, 작년·재작년 같은 기간과 한 해(그 해 장부가 그 달들을 다 덮을 때만), 이 표들을 합친 계정 묶음 목록과 이름.
 *  재작년은 작년을 견줄 수 있을 때만 만든다.
 *  아낄 곳(costSavings)·계정별 추이(costTrend)는 이것을 받아 쓴다(표를 두 번 만들지 않음). */
export function costPair(lines: JournalLine[], prevLines: JournalLine[] | null, o: Period, prev2Lines: JournalLine[] | null = null) {
  const py = String(+o.year - 1), pl = prevOf(prevLines, py, o), py2 = String(+o.year - 2), pl2 = pl && prevOf(prev2Lines, py2, o);
  const whole = (ls: JournalLine[] | null, y: string) => { const w: Period = { year: y, from: 1, to: 12, founded: o.founded }, x = prevOf(ls, y, w); return x ? buildCostTable(x, { ...w, secs: SAVE_SECS }) : null; };
  // 두 해를 견줄 수 있는 첫 달(작년 중간에 세웠으면 세운 달). 「주의」는 이 달부터만 견준다: 달 수가 다르면 똑같이 써도 는 것으로 보인다.
  const since = pl ? firstMonthOf(py, o.from, o.founded) : o.from;
  const tNow = buildCostTable(lines, { ...o, secs: SAVE_SECS });
  const tPrev = pl ? buildCostTable(pl, { ...o, year: py, secs: SAVE_SECS }) : null;
  const tPrev2 = pl2 ? buildCostTable(pl2, { ...o, year: py2, secs: SAVE_SECS }) : null;
  const tYear = whole(prevLines, py), tYear2 = pl2 ? whole(prev2Lines, py2) : null;
  const ps = (t: CostTable | null) => (t ? t.groups.flatMap((g) => g.parents) : []);
  const seen = new Set<string>(), parents: CostParent[] = [];
  const add = (t: CostTable | null) => { for (const p of ps(t)) if (!seen.has(p.code)) { seen.add(p.code); parents.push(p); } };
  add(tNow); add(tPrev); add(tYear);
  const recent = new Set(seen);   // 올해·작년에 나온 계정. 재작년에만 있던 계정은 줄로만 두고 「주의」 셈(이름이 같은 계정 합치기)에 넣지 않는다.
  add(tPrev2); add(tYear2);
  const named = listNames(parents.filter((p) => recent.has(p.code))), old = listNames(parents), nameOf = (p: CostParent) => (recent.has(p.code) ? named(p) : old(p));   // 재작년에만 있던 계정 때문에 까닭의 계정 이름이 바뀌지 않게
  const totals = (t: CostTable | null) => (t ? new Map(ps(t).map((p) => [p.code, p.total])) : null);
  return { o, py, py2, since, lines, pl, pl2, tNow, tPrev, tPrev2, tYear, tYear2, parents, recent, nameOf, now: totals(tNow)!, prev: totals(tPrev), prev2: totals(tPrev2), prevYear: totals(tYear), prevYear2: totals(tYear2) };
}
export type CostPair = ReturnType<typeof costPair>;

/** 같은 달(from~to) 올해 비용표 ↔ 작년 비용표를 계정(묶음)마다 견준다. 늘어난 금액 큰 순(작년 모르면 올해 큰 순). */
export function costSavings(c: CostPair) {
  const { o, py, pl, since } = c;
  const salesNow = salesOf(c.lines, o.year, o), salesPrev = pl ? salesOf(pl, py, o) : null, salesPrev2 = c.pl2 ? salesOf(c.pl2, c.py2, o) : null;
  const salesSame = since === o.from ? salesNow : salesOf(c.lines, o.year, { ...o, from: since });
  const same = new Map(c.tNow.groups.flatMap((g) => g.parents).map((p) => [p.code, sumFrom(p.months, since - o.from)]));
  const byName = new Map<string, { n: number; same: number; prev: number }>();   // 이름이 같은 계정끼리의 합
  for (const p of c.parents) if (c.recent.has(p.code)) { const x = byName.get(p.name) ?? { n: 0, same: 0, prev: 0 }; byName.set(p.name, { n: x.n + 1, same: x.same + (same.get(p.code) ?? 0), prev: x.prev + (c.prev?.get(p.code) ?? 0) }); }
  const faster = (now: number, prev: number | null) => outpaces(now, prev, salesSame, salesPrev);
  const rows: Saving[] = c.parents.filter((p) => c.now.has(p.code) || c.prev?.has(p.code) || c.prev2?.has(p.code)).map((p): Saving => {
    const now = c.now.get(p.code) ?? 0;
    const prev = c.prev ? c.prev.get(p.code) ?? 0 : null, prev2 = c.prev2 ? c.prev2.get(p.code) ?? 0 : null;
    const diff = prev === null ? null : now - prev;
    const shareNow = share(now, salesNow), sharePrev = share(prev, salesPrev), mine = same.get(p.code) ?? 0, all = c.recent.has(p.code) ? byName.get(p.name) : undefined;
    const joint = all && all.n > 1 ? { name: p.name, same: all.same, prev: prev === null ? null : all.prev } : null;
    return { code: p.code, name: c.nameOf(p), now, prev, prev2, diff, rate: diff !== null && prev! > 0 ? diff / prev! : null, shareNow, sharePrev, sharePrev2: share(prev2, salesPrev2), same: mine, joint, flag: faster(mine, prev) && (!joint || faster(joint.same, joint.prev)) ? "주의" : null };
  }).sort((a, b) => (b.diff ?? b.now) - (a.diff ?? a.now));
  return { rows, salesNow, salesSame, salesPrev, salesPrev2, now: c.tNow.total, prev: c.tPrev ? c.tPrev.total : null, prev2: c.tPrev2 ? c.tPrev2.total : null };
}

/** 경영 살핌 ⑤ 고정·변동: 손익분기(calc/breakeven.ts)와 같은 규칙 — 고정비 = 판관비 전부, 변동비 = 원가, 영업외비용은 따로.
 *  비용표 한 벌(costPair)의 계정 묶음 값을 구분별로 모으기만 한다(장부를 다시 읽지 않음). salesNow = costSavings 가 낸 그 기간 매출. */
/** 인건비(급여·상여·퇴직급여 801~806, 팀별 인건비와 같은 묶음) 달별: 비용표 계정 값을 모으기만 한다. 작년·재작년은 같은 달(비용표가 그 해 장부로 그 달들을 다 덮을 때만). */
export function costLabor(c: CostPair, s: { salesSame: number; salesPrev: number | null }) {
  const m = costMonths(c, isSalary), labor = m.now, prevLabor = m.prev;
  const n = m.total, p = m.prevTotal, same = sumFrom(labor, c.since - c.o.from);
  return { months: c.tNow.months, labor, prevLabor, prev2Labor: m.prev2, now: n, prev: p, prev2: m.prev2Total, same, flag: outpaces(same, p, s.salesSame, s.salesPrev) ? "주의" as const : null };
}
/** 비용표 세목(장부 계정 코드 그대로) 한 줄씩, 묶음 이름과 함께. 경영 살핌 경품·상품권(고른 계정)이 쓴다. */
export const costLeaves = (t: CostTable | null): (CostRow & { parentName: string })[] =>
  t ? t.groups.flatMap((g) => g.parents.flatMap((p) => p.subs.map((x) => ({ ...x, parentName: p.name })))) : [];
/** 비용표 한 벌(costPair)의 세목 코드 → 보일 이름(「묶음 · 세목」, 같으면 묶음 이름). 올해·작년·재작년·한 해 표에 나온 첫 이름(고르는 칸 보기에 씀). */
export function costLeafNames(c: CostPair): Map<string, string> {
  const out = new Map<string, string>();
  for (const x of [...costLeaves(c.tNow), ...costLeaves(c.tPrev), ...costLeaves(c.tYear), ...costLeaves(c.tPrev2), ...costLeaves(c.tYear2)])
    if (!out.has(x.code)) out.set(x.code, x.name && x.name !== x.parentName ? `${x.parentName} · ${x.name}` : x.parentName);
  return out;
}
/** 비용표 한 벌(costPair)에서 계정 코드가 test 에 드는 세목을 달별로 모으기만 한다(인건비·퇴직급여·직원 급여·경품 상품권이 같이 씀).
 *  now·prev·prev2 = 달별(from~to 순), total·prevTotal·prev2Total = 합. 작년·재작년은 비용표가 그 해 장부로 그 달들을 다 덮을 때만(아니면 null). */
export function costMonths(c: CostPair, test: (code: string) => boolean) {
  const pick = (t: CostTable) => costLeaves(t).filter((x) => test(x.code));
  const byMonth = (xs: CostRow[]) => c.tNow.months.map((_, k) => xs.reduce((n, x) => n + (x.months[k] ?? 0), 0));
  const sum = (xs: number[]) => xs.reduce((a, b) => a + b, 0);
  const now = byMonth(pick(c.tNow)), prev = c.tPrev ? byMonth(pick(c.tPrev)) : null, prev2 = c.tPrev2 ? byMonth(pick(c.tPrev2)) : null;
  return { now, prev, prev2, total: sum(now), prevTotal: prev ? sum(prev) : null, prev2Total: prev2 ? sum(prev2) : null };
}

export interface FixedVarRow { kind: "고정비(판관비)" | "변동비(원가)" | "영업외비용"; months: number[]; now: number; prev: number | null; prev2: number | null; share: number | null }
export function costFixedVar(c: CostPair, salesNow: number): FixedVarRow[] {
  const KINDS: [FixedVarRow["kind"], PLSection][] = [["고정비(판관비)", "판관비"], ["변동비(원가)", "원가"], ["영업외비용", "영업외비용"]];
  const parents = c.tNow.groups.flatMap((g) => g.parents);
  return KINDS.map(([kind, sec]) => {
    const mine = parents.filter((p) => plSection(p.code) === sec);
    const months = c.tNow.months.map((_, k) => mine.reduce((n, p) => n + p.months[k]!, 0));
    const now = mine.reduce((n, p) => n + p.total, 0);
    const old = (m: Map<string, number> | null) => (m ? [...m].reduce((n, [code, v]) => n + (plSection(code) === sec ? v : 0), 0) : null);
    return { kind, months, now, prev: old(c.prev), prev2: old(c.prev2), share: share(now, salesNow) };
  });
}

/** account-trade = 계정 묶음 × 거래처(운영 효율 라: 같은 계정을 맡긴 거래처 견주기), 열쇠 = 「묶음 코드\u0001거래처 열쇠」. */
export type WhyBy = "trade" | "dept" | "project" | "account-trade";
/** months = 올해 기간의 달별 금액(o.from~o.to 순), now = 그 합. */
export interface WhyRow { key: string; name: string; now: number; prev: number | null; /** 재작년 같은 기간(나란히 보일 뿐, diff 는 작년과). */ prev2: number | null; diff: number | null; months: number[]; /** 올해 기간 서로 다른 전표 수(되돌림 전표도 1건). */ n: number;
  /** account-trade 일 때만: 계정 묶음 코드·거래처 열쇠(열쇠를 밖에서 쪼개지 않게). */ account?: string; trade?: string }
/** 왜 늘었나: 고른 계정(묶음 코드, 또는 계정 코드를 받는 판정 — 인건비처럼 여러 계정)을 거래처·팀(부서)·프로젝트 코드로 나눠 올해·작년·재작년 같은 기간. 늘어난 금액 큰 순.
 *  code 가 null 이면 계정을 가리지 않고 아낄 곳과 같은 비용 전부(경영 살핌 ④ 거래처별). */
export function costWhy(lines: JournalLine[], prevLines: JournalLine[] | null, o: Period & { code: string | null | ((account: string) => boolean) }, by: WhyBy, prev2Lines: JournalLine[] | null = null): WhyRow[] {
  const py = String(+o.year - 1), pl = prevOf(prevLines, py, o), py2 = String(+o.year - 2), pl2 = pl && prevOf(prev2Lines, py2, o), names = new Map<string, string>();
  const trade = (l: JournalLine): [string, string] => ((k) => [k, k ? l.tradeName || k : NO_TRADE] as [string, string])(tradeKey(l.tradeCode));
  const keyOf = (l: JournalLine): [string, string] =>
    by === "trade" ? trade(l)
    : by === "account-trade" ? ((t) => [`${parentCode(l.account)}\u0001${t[0]}`, t[1]] as [string, string])(trade(l))
    : by === "dept" ? [l.deptCode ?? "", l.deptCode ? l.deptName || l.deptCode : "부서 없음"]
    // 프로젝트: 인트라넷 코드(둘째 대괄호), 없으면 위하고 코드(첫 대괄호뿐인 옛 프로젝트) — 두 코드가 겹치지 않게 앞에 「위하고」.
    : l.projectCode ? [l.projectCode, l.project] : l.wehagoProject ? [`위하고 ${l.wehagoProject}`, l.project] : ["", "프로젝트 없음"];
  // 건수: 올해 셈을 하는 그 key 함수에서 묶음마다 전표 열쇠를 모은다(따로 읽지 않음).
  const vouchers = new Map<string, Set<string>>();
  const sum = (ls: JournalLine[], year: string, count = false) => plSum(ls, { from: ymd(year, o.from, "01"), to: ymd(year, o.to, "31"), secs: SAVE_SECS,
    key: (r) => {
      if (typeof o.code === "function" ? !o.code(r.line.account) : o.code !== null && parentCode(r.line.account) !== o.code) return null;
      const [k, n] = keyOf(r.line); if (!names.has(k)) names.set(k, n);
      if (count) (vouchers.get(k) ?? vouchers.set(k, new Set()).get(k)!).add(voucherKey(r.line));
      return `${k}\u0002${r.date.slice(4, 6)}`;
    } });
  // 열쇠 = 묶음 + 달: 달별 금액과 기간 합을 한 번의 셈에서 낸다.
  const fold = (m: Map<string, number>) => {
    const out = new Map<string, number[]>();
    for (const [km, v] of m) {
      const [k, mm] = km.split("\u0002") as [string, string];
      const a = out.get(k) ?? Array<number>(o.to - o.from + 1).fill(0);
      a[+mm - o.from]! += v; out.set(k, a);
    }
    return out;
  };
  const now = fold(sum(lines, o.year, true)), prev = pl ? fold(sum(pl, py)) : null, prev2 = pl2 ? fold(sum(pl2, py2)) : null;
  const tot = (a: number[] | undefined) => Math.round((a ?? []).reduce((n, v) => n + v, 0));
  const keys = [...new Set([...now.keys(), ...(prev?.keys() ?? []), ...(prev2?.keys() ?? [])])];
  return keys.map((k) => {
    const n = tot(now.get(k)), p = prev ? tot(prev.get(k)) : null, p2 = prev2 ? tot(prev2.get(k)) : null;
    return { key: k, name: names.get(k)!, now: n, prev: p, prev2: p2, diff: p === null ? null : n - p, months: (now.get(k) ?? Array<number>(o.to - o.from + 1).fill(0)).map((v) => Math.round(v)), n: vouchers.get(k)?.size ?? 0,
      ...(by === "account-trade" ? ((ix) => ({ account: k.slice(0, ix), trade: k.slice(ix + 1) }))(k.indexOf("\u0001")) : {}) };
  }).filter((r) => r.now !== 0 || (r.prev ?? 0) !== 0 || (r.prev2 ?? 0) !== 0).sort((a, b) => (b.diff ?? b.now) - (a.diff ?? a.now));
}

/** 분개장의 부서(코드·이름·줄 수). 코드 없는 줄은 코드 "". */
export function deptsOf(lines: JournalLine[], year: string): { code: string; name: string; n: number }[] {
  const m = new Map<string, { code: string; name: string; n: number }>();
  for (const l of lines) {
    if (!isExpense(l.account) || l.date.slice(0, 4) !== year) continue;
    const code = l.deptCode ?? "";
    const d = m.get(code) ?? { code, name: code ? l.deptName || code : "부서 없음", n: 0 };
    d.n++; m.set(code, d);
  }
  return [...m.values()].sort((a, b) => (a.code || "~").localeCompare(b.code || "~"));
}

/** 그 칸(계정 또는 묶음, 달)의 근거 전표 줄. code 가 'XXX00' 묶음이면 세목까지. yms = 고른 달들, null 이면 기간 전체. */
export function evidenceOf(lines: JournalLine[], t: CostTable, code: string, yms: readonly string[] | null, parent: boolean): JournalLine[] {
  const g = groupOf(code);
  return lines.filter((l) => {
    if (!isExpense(l.account)) return false;
    if (parent ? groupOf(l.account) !== g : l.account !== code) return false;
    const lm = l.date.slice(0, 6);
    if (!(yms ?? t.months).includes(lm)) return false;
    return t.dept === null || (l.deptCode ?? "") === t.dept;
  }).sort(voucherOrder);
}

export interface TrialCheck { asOf: string; status: "ok" | "fail" | "unknown"; checked: number; /** 견준 계정 묶음 모두(다른 것 먼저). */ rows: TrialRow[]; diffs: TrialRow[] }
export interface TrialRow { code: string; name: string; journal: number; trial: number | null }

/** 위하고 시산표(올해 1/1~기준일 누계)와 비용 계정 묶음별 원 단위 대조. 비용 계정은 초기이월이 없다. */
/** lines = 마감·원가 대체 전표까지 든 장부 그대로(costLines 의 raw). 시산표에도 그 전표가 들어 있다. */
export function trialCheck(lines: JournalLine[], trial: { rows: RawRow[]; asOf: string | null } | null): TrialCheck | null {
  if (!trial?.asOf) return null;
  const year = trial.asOf.slice(0, 4);
  const j = new Map<string, number>(), t = new Map<string, number | null>(), names = new Map<string, string>();
  for (const [p, v] of plSum(lines, { from: `${year}0101`, to: trial.asOf, secs: EXPENSE_SECS, key: (x) => parentCode(x.line.account) })) j.set(p, v);
  for (const [p, n] of trialNets(trial.rows, { key: parentCode, keep: isExpense })) { t.set(p, n.net); names.set(p, n.name || p); }
  // 이름: 시산표에 없으면(장부에만 있는 계정) 장부의 계정 이름.
  const all = [...new Set([...j.keys(), ...t.keys()])].sort().map((p): TrialRow => {
    const b = t.has(p) ? t.get(p)! : 0;
    return { code: p, name: names.get(p) ?? nameIn(lines, p), journal: round(j.get(p) ?? 0), trial: b === null ? null : round(b) };
  });
  const diffs = all.filter((r) => r.trial !== r.journal);
  return { asOf: trial.asOf, status: diffs.some((d) => d.trial !== null) ? "fail" : diffs.length ? "unknown" : "ok", checked: all.length, rows: [...diffs, ...all.filter((r) => !diffs.includes(r))], diffs };
}

function round(v: number) { return Math.round(v); }

// ───────── 경영 살핌 ② 계정별 추이·연말 예상(사용자 2026-12-17) ─────────
export interface TrendRow {
  code: string; name: string;
  /** 올해 달별(months 순서). */
  months: number[]; now: number;
  /** 작년 같은 기간·작년 한 해. 작년 장부가 그 달들을 다 덮지 않으면 null. */
  prev: number | null; prevYear: number | null;
  /** 재작년 같은 기간·재작년 한 해. 같은 규칙. */
  prev2: number | null; prevYear2: number | null;
  /** 연말 예상: 판관비(감가상각비·대손상각비 뺌)만 = 넣은 그해 장부 전부 + 남은 판관비 나눔(결산 계산이 낸 remain.sgaYearEnd). 그 밖은 결산이 계정별로 세지 않아 null. */
  yearEnd: number | null;
}
/** 비용표 한 벌(costPair)에 연말 예상을 붙인다: 결산의 남은 달 예상(remain, 결산 계산이 한 번 낸 것)을 계정별로 나눈 것만 쓴다(다시 셈하지 않음).
 *  연말 예상이 있는 계정(근거 달에만 있는 계정 포함)은 모두 줄로 둬서 칸 합 = 넣은 그해 판관비 전부(감가상각비·대손상각비 뺌) + 남은 판관비. */
export function costTrend(c: CostPair, remain: Remaining | null) {
  const use = remain && remain.basis.slice(0, 4) === c.o.year ? remain : null;
  const ye = use ? new Map(use.sgaYearEnd.map((a) => [a.code, a.amount] as [string, number])) : null;
  const sgaOnly = (code: string) => plSection(code) === "판관비" && !isYearEndCost(code);
  const codes = [...c.parents.map((p) => ({ code: p.code, name: c.nameOf(p) })),
    ...[...(ye?.keys() ?? [])].filter((k) => !c.parents.some((p) => p.code === k)).map((k) => ({ code: k, name: nameIn(c.lines, k) }))];
  const byCode = new Map(c.tNow.groups.flatMap((g) => g.parents).map((p) => [p.code, p]));
  const rows: TrendRow[] = codes.map(({ code, name }) => {
    const n = byCode.get(code);
    return { code, name, months: n ? n.months : c.tNow.months.map(() => 0), now: c.now.get(code) ?? 0,
      prev: c.prev ? c.prev.get(code) ?? 0 : null, prevYear: c.prevYear ? c.prevYear.get(code) ?? 0 : null,
      prev2: c.prev2 ? c.prev2.get(code) ?? 0 : null, prevYear2: c.prevYear2 ? c.prevYear2.get(code) ?? 0 : null,
      yearEnd: ye && sgaOnly(code) ? ye.get(code) ?? 0 : null };
  }).sort((a, b) => b.now - a.now);
  // 인트라넷 프로젝트 자료가 없으면 원가 남은 달은 0 이 아니라 모름(남은 달이 없으면 0 이 맞음).
  return { months: c.tNow.months, rows, cogsRest: use && (!use.noIntranet || use.months <= 0) ? use.cogs : null, basis: use?.to ?? null };
}
/** 표에 없는 계정 묶음의 이름: 그 묶음 줄의 계정 이름(끝 (도)·(판) 뺌), 없으면 코드. */
function nameIn(lines: JournalLine[], code: string): string {
  const l = lines.find((x) => parentCode(x.account) === code && x.accountName);
  return l ? shortName(l.accountName).split("_")[0]! : code;
}

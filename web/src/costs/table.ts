// 계정과목별 비용표(사용자 2026-12-01: "기획팀용으로 계정과목별 합계 금액을 내서 첨부 파일처럼").
// 첨부(260722 상반기비용.xlsx)의 모양: 항목 · 세부 · 합계 · 비중 · 달별, 「행사비용 합계」「경비 합계」.
// 숫자는 장부(분개장) 값 그대로: 계정마다 차변 − 대변. 다른 자료로 보정하지 않는다.
// 계정 판단은 계정코드로만(accounts.ts). 세목(64301 등)은 앞 세 자리 묶음(64300) 아래 「세부」 줄이 된다.
// 부서는 분개장 부서 코드(nm_dept 맨 앞 대괄호)로만 거른다.
import { groupOf, inAny, isCost as isCostCode, isExpense, plSection, SALARY, type PLSection } from "../calc/accounts";
import type { JournalLine } from "../calc/journal";
import { EXPENSE_SECS, plRows, plSum } from "../calc/profit";
import type { CostAccount } from "../report/model";
import { readPair } from "../calc/money";
import type { RawRow } from "../calc/journal";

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
function parentName(code: string, names: Map<string, string>, subs: string[]): string {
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
    const p = `${groupOf(code) ?? code}00`;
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

/** 대표 보고 「비용 계정별」: 같은 비용표를 계정과목(묶음) 한 줄씩, 그 달(ym)·누계, 누계 많은 순. 세목은 세목이 있는 묶음만(세목 없이 묶음 코드에 바로 적힌 것은 맨 끝). */
export function accountList(t: CostTable, ym: string): CostAccount[] {
  const at = t.months.indexOf(ym);   // 표 기간 밖의 달이면 그 달 칸은 0
  const line = (r: CostRow) => ({ code: r.code, name: r.name, month: at >= 0 ? r.months[at]! : 0, ytd: r.total });
  const parents = t.groups.flatMap((g) => g.parents);
  // 묶음 제목이 없는 한 줄 목록: 같은 이름 계정이 있으면 구분을 붙이고(행사진행비 64300 원가·85200 판관비),
  // 구분까지 같으면 계정 코드를 붙인다.
  const secOf = (p: CostParent) => plSection(p.code) ?? GROUP_LABEL[p.group];
  const count = (k: (p: CostParent) => string) => { const m = new Map<string, number>(); for (const p of parents) m.set(k(p), (m.get(k(p)) ?? 0) + 1); return m; };
  const byName = count((p) => p.name), bySec = count((p) => `${p.name}|${secOf(p)}`);
  const nameOf = (p: CostParent) => byName.get(p.name)! < 2 ? p.name
    : bySec.get(`${p.name}|${secOf(p)}`)! < 2 ? `${p.name}(${secOf(p)})` : `${p.name}(${secOf(p)} ${p.code})`;
  return parents.map((p) => ({
    ...line(p), name: nameOf(p),
    subs: hasSubs(p) ? p.subs.map(line).sort((a, b) => (a.code === p.code ? 1 : 0) - (b.code === p.code ? 1 : 0) || b.ytd - a.ytd) : [],
  })).sort((a, b) => b.ytd - a.ytd);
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

/** 그 칸(계정 또는 묶음, 달)의 근거 전표 줄. code 가 'XXX00' 묶음이면 세목까지. ym 이 null 이면 기간 전체. */
export function evidenceOf(lines: JournalLine[], t: CostTable, code: string, ym: string | null, parent: boolean): JournalLine[] {
  const g = groupOf(code);
  return lines.filter((l) => {
    if (!isExpense(l.account)) return false;
    if (parent ? groupOf(l.account) !== g : l.account !== code) return false;
    const lm = l.date.slice(0, 6);
    if (ym ? lm !== ym : !t.months.includes(lm)) return false;
    return t.dept === null || (l.deptCode ?? "") === t.dept;
  }).sort((a, b) => a.date.localeCompare(b.date) || a.voucher.localeCompare(b.voucher));
}

export interface TrialCheck { asOf: string; status: "ok" | "fail" | "unknown"; checked: number; diffs: { code: string; name: string; journal: number; trial: number | null }[] }

/** 위하고 시산표(올해 1/1~기준일 누계)와 비용 계정 묶음별 원 단위 대조. 비용 계정은 초기이월이 없다. */
export function trialCheck(lines: JournalLine[], trial: { rows: RawRow[]; asOf: string | null } | null): TrialCheck | null {
  if (!trial?.asOf) return null;
  const year = trial.asOf.slice(0, 4);
  const j = new Map<string, number>(), t = new Map<string, number | null>(), names = new Map<string, string>();
  for (const [p, v] of plSum(lines, { from: `${year}0101`, to: trial.asOf, secs: EXPENSE_SECS, key: (x) => `${groupOf(x.line.account)}00` })) j.set(p, v);
  for (const r of trial.rows) {
    const code = String(r.cd_acctit ?? "").trim();
    if (!/^\d{5}$/.test(code) || !isExpense(code)) continue;
    const p = `${groupOf(code)}00`, v = readPair(r.llp, r.rrp);
    const prev = t.get(p);
    t.set(p, "error" in v || prev === null ? null : (prev ?? 0) + v.debit - v.credit);
    names.set(p, String(r.nm_acctitpr ?? code));
  }
  const diffs: TrialCheck["diffs"] = [];
  let unknown = false;
  for (const p of [...new Set([...j.keys(), ...t.keys()])].sort()) {
    const a = round(j.get(p) ?? 0), b = t.has(p) ? t.get(p)! : 0;
    if (b === null) { unknown = true; diffs.push({ code: p, name: names.get(p) ?? p, journal: a, trial: null }); continue; }
    if (round(b) !== a) diffs.push({ code: p, name: names.get(p) ?? p, journal: a, trial: round(b) });
  }
  return { asOf: trial.asOf, status: diffs.some((d) => d.trial !== null) ? "fail" : unknown ? "unknown" : "ok", checked: new Set([...j.keys(), ...t.keys()]).size, diffs };
}

function round(v: number) { return Math.round(v); }

// 배당 계산에 쓸 주주. 칸으로 넣고, 회사 급여는 장부 급여 줄의 사원 코드(nm_emp '[0001]이름')로 골라 금액을 장부에서 읽는다(이름으로 맞추지 않음).
import type { JournalLine } from "../calc/journal";
import { plValue } from "../calc/profit";
import type { Shareholder } from "./dividend";
import { inAny, OFFICER_STAFF_PAY } from "../calc/accounts";
import { empKey, sameEmp } from "./headcount";

export interface Employee { code: string; name: string; paid: number; year: number }
export const NO_WAGE = "받지 않음", OWN_WAGE = "직접 입력";

/** 장부 급여 줄(801 임원급여·802 직원급여 등 사원 코드가 붙은 줄)에서 사원별 올해 급여 합 × 1년 배수. */
export function employeesFrom(lines: JournalLine[], year: number, until: string, factor: number, from = `${year}0101`): Employee[] {
  const m = new Map<string, Employee>(), now = new Set<string>();
  for (const l of lines) {
    if (!l.empCode || !inAny(l.account, OFFICER_STAFF_PAY) || l.date < from || l.date > until) continue;
    // 사람 묶기 열쇠는 직원 수 세기와 같은 empKey(앞 0 뗌). 보여 주는 코드는 처음 본 그대로.
    const k = empKey(l.empCode), e = m.get(k) ?? { code: l.empCode, name: l.empName ?? "", paid: 0, year };
    e.paid += plValue(l);
    m.set(k, e);
    if (l.date >= `${year}0101`) now.add(k);
  }
  // 최근 1년으로 셀 때(1월) 올해 급여가 없는 사람(작년에 그만둔 사람)은 뺀다.
  return [...m.values()].filter((e) => now.has(empKey(e.code))).map((e) => ({ ...e, paid: Math.round(e.paid * factor) })).sort((a, b) => a.code.localeCompare(b.code));
}

/** 답 sh_N_* 의 줄 번호(0부터, 빈 번호 없이 앞에서부터). */
export const shareholderRows = (a: Record<string, unknown>) =>
  [...new Set(Object.keys(a).map((k) => /^sh_(\d+)_/.exec(k)?.[1]).filter((x): x is string => !!x).map(Number))].sort((x, y) => x - y);

/** 주주 칸(sh_N_*)의 번호를 화면 순서대로 0부터 빈 번호 없이 다시 매긴다(나머지 칸은 그대로).
 *  줄을 뺀 뒤 번호가 비면 화면(0부터)과 저장 번호가 어긋나 다른 주주 칸에 값이 옮겨 붙는다(코덱스 검토 결산 H14). */
export function renumberShareholders(entries: [string, string][]): [string, string][] {
  const map = new Map<string, number>();
  return entries.map(([k, v]) => {
    const m = /^sh_(\d+)_(.+)$/.exec(k);
    if (!m) return [k, v];
    if (!map.has(m[1]!)) map.set(m[1]!, map.size);
    return [`sh_${map.get(m[1]!)}_${m[2]}`, v];
  });
}

/** 답 → 주주. 회사 급여: 받지 않음 → 0, 사원 코드 → 장부 급여, 직접 입력 → 넣은 금액, 비움 → 모름(null). */
export function shareholdersFrom(a: Record<string, unknown>, emps: Employee[]): { people: Shareholder[]; warnings: string[] } {
  const num = (v: unknown) => (typeof v === "number" && Number.isFinite(v) ? v : null);
  const people: Shareholder[] = [];
  const warnings: string[] = [];
  for (const i of shareholderRows(a)) {
    const name = String(a[`sh_${i}_name`] ?? "").trim();
    if (!name) continue;
    const w = String(a[`sh_${i}_wage`] ?? "");
    const emp = emps.find((e) => sameEmp(e.code, w));
    if (w && w !== NO_WAGE && w !== OWN_WAGE && !emp) warnings.push(`${name}: 선택한 사원(${w})의 급여 행이 올해 장부에 없습니다.`);
    const wage = w === NO_WAGE ? 0 : emp ? emp.paid : w === OWN_WAGE ? num(a[`sh_${i}_wageAmt`]) : null;
    people.push({ name, share: (num(a[`sh_${i}_share`]) ?? 0) / 100, minor: a[`sh_${i}_minor`] === "예", wage, otherFinancial: num(a[`sh_${i}_fin`]), otherIncome: num(a[`sh_${i}_other`]) });
  }
  const total = Math.round(people.reduce((s, p) => s + p.share, 0) * 10000) / 100;
  if (people.length && total !== 100) warnings.push(`지분율 합이 ${total}%입니다(100%가 되어야 함).`);
  return { people, warnings };
}

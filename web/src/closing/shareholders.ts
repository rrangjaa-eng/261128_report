// 배당 계산에 쓸 주주. 칸으로 넣고, 회사 급여는 장부 급여 줄의 사원 코드(nm_emp '[0001]이름')로 골라 금액을 장부에서 읽는다(이름으로 맞추지 않음).
import type { JournalLine } from "../calc/journal";
import type { Shareholder } from "./dividend";

export interface Employee { code: string; name: string; paid: number; year: number }
export const NO_WAGE = "받지 않음", OWN_WAGE = "직접 입력";

/** 장부 급여 줄(801 임원급여·802 직원급여 등 사원 코드가 붙은 줄)에서 사원별 올해 급여 합 × 1년 배수. */
export function employeesFrom(lines: JournalLine[], year: number, until: string, factor: number): Employee[] {
  const m = new Map<string, Employee>();
  for (const l of lines) {
    if (!l.empCode || !/^80[12]/.test(l.account) || l.date < `${year}0101` || l.date > until) continue;
    const e = m.get(l.empCode) ?? { code: l.empCode, name: l.empName ?? "", paid: 0, year };
    e.paid += l.debit - l.credit;
    m.set(l.empCode, e);
  }
  return [...m.values()].map((e) => ({ ...e, paid: Math.round(e.paid * factor) })).sort((a, b) => a.code.localeCompare(b.code));
}

/** 답 sh_N_* 의 줄 번호(0부터, 빈 번호 없이 앞에서부터). */
export const shareholderRows = (a: Record<string, unknown>) =>
  [...new Set(Object.keys(a).map((k) => /^sh_(\d+)_/.exec(k)?.[1]).filter((x): x is string => !!x).map(Number))].sort((x, y) => x - y);

/** 답 → 주주. 회사 급여: 받지 않음 → 0, 사원 코드 → 장부 급여, 직접 입력 → 넣은 금액, 비움 → 모름(null). */
export function shareholdersFrom(a: Record<string, unknown>, emps: Employee[]): { people: Shareholder[]; warnings: string[] } {
  const num = (v: unknown) => (typeof v === "number" && Number.isFinite(v) ? v : null);
  const people: Shareholder[] = [];
  const warnings: string[] = [];
  for (const i of shareholderRows(a)) {
    const name = String(a[`sh_${i}_name`] ?? "").trim();
    if (!name) continue;
    const w = String(a[`sh_${i}_wage`] ?? "");
    const emp = emps.find((e) => e.code === w);
    if (w && w !== NO_WAGE && w !== OWN_WAGE && !emp) warnings.push(`${name}: 선택한 사원(${w})의 급여 행이 올해 장부에 없습니다.`);
    const wage = w === NO_WAGE ? 0 : emp ? emp.paid : w === OWN_WAGE ? num(a[`sh_${i}_wageAmt`]) : null;
    people.push({ name, share: (num(a[`sh_${i}_share`]) ?? 0) / 100, minor: a[`sh_${i}_minor`] === "예", wage, otherFinancial: num(a[`sh_${i}_fin`]), otherIncome: num(a[`sh_${i}_other`]) });
  }
  const total = Math.round(people.reduce((s, p) => s + p.share, 0) * 10000) / 100;
  if (people.length && total !== 100) warnings.push(`지분율 합이 ${total}%입니다(100%가 되어야 함).`);
  return { people, warnings };
}

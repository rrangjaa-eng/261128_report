// 배당 계산에 쓸 주주. 칸으로 넣고, 회사 급여는 장부 급여 줄의 사원 코드(nm_emp '[0001]이름')로 골라 금액을 장부에서 읽는다(이름으로 맞추지 않음).
import type { JournalLine } from "../calc/journal";
import type { Shareholder } from "./dividend";
import { pctPtT } from "../calc/money";
import { officerStaffPayOf, sameEmp } from "./headcount";

export interface Employee { code: string; name: string; paid: number; year: number }
export const NO_WAGE = "받지 않음", OWN_WAGE = "직접 입력";

/** 장부 급여 줄(801 임원급여·802 직원급여 등 사원 코드가 붙은 줄)에서 사원별 올해 급여 합 × 1년 배수.
 *  booked: 넣은 그해 장부(끝날 to) — 진행 중인 달에 이미 넣은 급여가 더 크면 그 값(세무조정 비용 속도와 같은 규칙, 장부보다 작게 보지 않음). */
export function employeesFrom(lines: JournalLine[], year: number, until: string, factor: number, from = `${year}0101`, booked?: { lines: JournalLine[]; to: string }): Employee[] {
  // 사람 묶기는 직원 수 세기 한 곳(headcount.ts StaffPay). 최근 1년으로 셀 때(1월) 올해 급여가 없는 사람(작년에 그만둔 사람)은 뺀다.
  const pace = officerStaffPayOf(lines, from, until).people(`${year}01`).map((e) => ({ ...e, paid: e.paid * factor }));
  const now = booked ? officerStaffPayOf(booked.lines, `${year}0101`, booked.to).people() : [];
  const all = [...pace, ...now.filter((n) => !pace.some((e) => sameEmp(e.code, n.code)))].sort((a, b) => a.code.localeCompare(b.code));
  return all.map((e) => ({ ...e, paid: Math.round(Math.max(e.paid, now.find((n) => sameEmp(n.code, e.code))?.paid ?? 0)), year }));
}

/** 주주 칸 열쇠 sh_<줄 이름>_<칸> 의 줄 이름. 주주 칸이 아니면 undefined.
 *  줄 이름은 한 번 정하면 바뀌지 않는다: 순서 번호로 다시 매기면 두 기기에서 더하고 뺀 줄이 같은 번호로 겹쳐 다른 주주의 값이 섞인다.
 *  예전에 저장한 번호(0·1·…)는 그대로 그 줄의 이름이다. */
export const shareholderRowOf = (key: string): string | undefined => /^sh_([^_]+)_/.exec(key)?.[1];

/** 답에 든 주주 줄 이름: 예전 번호가 먼저(번호 차례), 그다음 새 이름(더한 차례). */
export function shareholderRows(a: Record<string, unknown>): string[] {
  const ids = [...new Set(Object.keys(a).map(shareholderRowOf).filter((x): x is string => !!x))], old = (x: string) => /^\d+$/.test(x);
  return ids.sort((x, y) => (old(x) && old(y) ? Number(x) - Number(y) : old(x) ? -1 : old(y) ? 1 : x < y ? -1 : 1));
}

/** 새 줄 틀에서 줄 이름이 들어갈 자리(사원 이름 등 다른 글과 겹치지 않는 글자). */
export const NEW_ROW = "@새줄@";

/** 새 주주 줄 n 개의 이름. 어느 기기에서 만들어도 겹치지 않고, 글자 차례가 더한 차례다. */
export function newShareholderIds(n: number): string[] {
  const at = Date.now().toString(36);
  return Array.from({ length: n }, (_, i) => `${at}-${String(i).padStart(3, "0")}-${crypto.randomUUID().slice(0, 8)}`);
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
  if (people.length && total !== 100) warnings.push(`지분율 합이 ${pctPtT(total, 4)}입니다(100%가 되어야 함).`);
  return { people, warnings };
}

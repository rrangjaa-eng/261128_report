// 코드에 든 계산표(근로소득공제·근로소득세액공제·통합고용 1명당 금액)도 조문과 대조한다(사용자 2026-12-02:
// 「1명당 금액표는 자료확인인데 왜 통합고용 금액은 확인 안 됐다고 해?」 → 표에 쓰는 숫자를 조문 숫자와 견준다).
// 표의 숫자가 법률·시행령·시행규칙에 하나라도 안 보이면 그 표는 「확인 필요」(lawwatch.ts flagsOf).
import { creditLaws } from "./creditlaw";
import { WAGE_DED_YEARS, byYear } from "./dividend";
import { WAGE_CREDIT_YEARS } from "./payout";
import type { RuleKey } from "./rules";

export interface TableNums { won: number[]; ratio: number[] }
const fin = (v: number[]) => [...new Set(v.filter((x) => Number.isFinite(x) && x > 0))];

/** 표가 쓰는 숫자(조문에 그대로 적혀 있어야 하는 것). 표가 아니면 null. year: 결산 해. */
export function tableNumbers(key: RuleKey, year: number): TableNums | null {
  if (key === "근로소득공제") {
    const { table, cap } = byYear(WAGE_DED_YEARS, year);
    return { won: fin([...table.map(([hi]) => hi), ...table.map(([, , base]) => base), cap]), ratio: fin(table.map(([, r]) => r)) };
  }
  if (key === "근로소득세액공제") {
    const t = byYear(WAGE_CREDIT_YEARS, year);
    return { won: fin([t.split, t.base, ...t.caps.flatMap(([hi, start, , floor]) => [hi, start, floor])]), ratio: fin([t.low, t.high, ...t.caps.map(([, , cut]) => cut)]) };
  }
  if (key === "통합고용공제액") {
    const c = creditLaws(year).find((x) => x.id === "employment")!;
    return { won: [...c.won], ratio: [...c.ratio] };
  }
  return null;
}

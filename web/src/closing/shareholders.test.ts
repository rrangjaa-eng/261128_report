import { describe, it, expect } from "vitest";
import type { JournalLine } from "../calc/journal";
import { line } from "../calc/testdata";
import { employeesFrom, shareholdersFrom } from "./shareholders";

const pay = (date: string, emp: string, amt: number): JournalLine => ({ ...line(date, "1", "80200", amt, 0), empCode: emp, empName: "갑" });

describe("주주 칸", () => {
  const emps = employeesFrom([pay("20260125", "0001", 3_000_000), pay("20260225", "0001", 3_000_000), pay("20251225", "0001", 9)], 2026, "20260630", 2);
  it("사원별 올해 급여 × 1년 배수(작년 줄은 뺌)", () => {
    expect(emps).toEqual([{ code: "0001", name: "갑", paid: 12_000_000, year: 2026 }]);
  });
  it("회사 급여: 사원 코드 → 장부 급여, 받지 않음 → 0, 직접 입력 → 넣은 값, 비움 → 모름", () => {
    const a = { sh_0_name: "가", sh_0_share: 60, sh_0_wage: "0001", sh_1_name: "나", sh_1_share: 30, sh_1_wage: "받지 않음", sh_1_minor: "예",
      sh_2_name: "다", sh_2_share: 5, sh_2_wage: "직접 입력", sh_2_wageAmt: 7, sh_3_name: "라", sh_3_share: 5 };
    const r = shareholdersFrom(a, emps);
    expect(r.people.map((p) => p.wage)).toEqual([12_000_000, 0, 7, null]);
    expect(r.people[1]).toMatchObject({ minor: true, share: 0.3 });
    expect(r.warnings).toEqual([]);
  });
  it("지분율 합이 100이 아니면 알린다", () => {
    expect(shareholdersFrom({ sh_0_name: "가", sh_0_share: 60 }, emps).warnings[0]).toContain("60%");
  });
});

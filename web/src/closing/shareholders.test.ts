import { describe, it, expect } from "vitest";
import type { JournalLine } from "../calc/journal";
import { line } from "../calc/testdata";
import { employeesFrom, shareholdersFrom, shareholderRows, newShareholderIds } from "./shareholders";

const pay = (date: string, emp: string, amt: number): JournalLine => ({ ...line(date, "1", "80200", amt, 0), empCode: emp, empName: "갑" });

describe("주주 칸", () => {
  const emps = employeesFrom([pay("20260125", "0001", 3_000_000), pay("20260225", "0001", 3_000_000), pay("20251225", "0001", 9)], 2026, "20260630", 2);
  it("사원별 올해 급여 × 1년 배수(작년 줄은 뺌)", () => {
    expect(emps).toEqual([{ code: "0001", name: "갑", paid: 12_000_000, year: 2026 }]);
  });
  it("사원 코드 앞 0 이 달라도 한 사람(직원 수 세기와 같은 열쇠)", () => {
    const e2 = employeesFrom([pay("20260125", "0001", 3_000_000), pay("20260225", "1", 3_000_000)], 2026, "20260630", 1);
    expect(e2).toEqual([{ code: "0001", name: "갑", paid: 6_000_000, year: 2026 }]);
    const r = shareholdersFrom({ sh_0_name: "가", sh_0_share: 100, sh_0_wage: "1" }, e2);
    expect(r.people[0]!.wage).toBe(6_000_000);
    expect(r.warnings).toEqual([]);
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

describe("주주 줄 이름", () => {
  it("저장된 번호 줄이 먼저(번호 차례), 새 줄은 더한 차례로", () => {
    const ids = newShareholderIds(12);
    const a = Object.fromEntries([...[...ids].reverse(), "10", "2"].map((i) => [`sh_${i}_name`, i]));
    expect(shareholderRows(a)).toEqual(["2", "10", ...ids]);
  });
  it("새 이름은 겹치지 않고, 칸 이름·저장 주소를 가르는 글자(_ /)가 없다", () => {
    const ids = [...newShareholderIds(50), ...newShareholderIds(50)];
    expect(new Set(ids).size).toBe(100);
    for (const i of ids) expect(i).toMatch(/^[0-9a-z-]*[a-z-][0-9a-z-]*$/);
  });
  it("새 이름 줄도 배당 계산에 그대로 쓴다", () => {
    const [i] = newShareholderIds(1);
    expect(shareholdersFrom({ [`sh_${i}_name`]: "가", [`sh_${i}_share`]: 100, [`sh_${i}_wage`]: "받지 않음" }, []).people).toMatchObject([{ name: "가", share: 1, wage: 0 }]);
  });
});

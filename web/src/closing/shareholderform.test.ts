import { describe, expect, it } from "vitest";
import type { ClosingModel } from "./build";
import { shareholderHtml } from "./view";

const wageSelect = (wage: string) => {
  const m = { employees: [{ code: "0001", name: "가상", paid: 1, year: 2026 }], shareholderForm: [{ id: "0", saved: true, name: "가", share: 100, minor: "", wage, wageAmt: null, fin: null, other: null }], shareholderWarnings: [], st: { year: 2026 } } as unknown as ClosingModel;
  return /<select data-q="sh_0_wage">.*?<\/select>/s.exec(shareholderHtml(m))![0];
};

describe("주주 회사 급여 칸", () => {
  it.each(["받지 않음", "직접 입력", "0001", ""])("고를 수 있는 값(%s)은 「목록에 없음」을 붙이지 않는다", (v) => {
    expect(wageSelect(v)).not.toContain("목록에 없음");
  });
  it.each(["받지 않음", "직접 입력", "0001"])("저장된 값(%s) 하나만 골라져 있다", (v) => {
    expect(wageSelect(v).match(/<option value="([^"]*)" selected>/g)).toEqual([`<option value="${v}" selected>`]);
  });
  it("장부에 없는 사원 코드는 그대로 보인다", () => {
    expect(wageSelect("9999")).toContain('<option value="9999" selected>목록에 없음(9999)</option>');
  });
});

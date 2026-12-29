import { describe, expect, it } from "vitest";
import { isRough, projectFourWeeks } from "./derive";

describe("확실한 예상은 확정에, 어림 예상만 「예상까지」(사용자 2026-12-04)", () => {
  it("어림 = 프로젝트 남은 예산·자금계획에 없는 미수·예정일 지난 자금계획 입금", () => {
    expect(isRough({ cat: "프로젝트 남은 예산", kind: "나감" })).toBe(true);
    expect(isRough({ cat: "자금계획에 없는 미수", direction: "in" })).toBe(true);
    expect(isRough({ cat: "들쭉날쭉한 지출", direction: "out" })).toBe(true);   // 4-4
    expect(isRough({ cat: "예정일 지난 자금계획", kind: "들어옴" })).toBe(true);
    expect(isRough({ cat: "예정일 지난 자금계획", kind: "나감" })).toBe(false);
    for (const c of ["고정 지출", "카드 대금", "세금", "지급 요청(장부에 없음)", "차입금 분할 상환", "직접 넣은 예정 출금"]) expect(isRough({ cat: c, kind: "나감" })).toBe(false);
  });
  it("주: 확실한 예상은 출금 예정·주말 잔액에, 어림은 예상까지에만", () => {
    const fw = { opening: 1000, payDate: "2026-12-04", weeks: [{ from: "2026-11-30", to: "2026-12-06" }], flows: [{ date: "2026-12-01", in: 0, out: 100 }],
      expected: [
        { id: "a", date: "2026-12-02", kind: "나감" as const, label: "고정", amount: 50, cat: "고정 지출" },
        { id: "b", date: "2026-12-03", kind: "나감" as const, label: "예산", amount: 30, cat: "프로젝트 남은 예산" },
      ] };
    const w = projectFourWeeks(fw as never, []).weeks[0];
    expect([w.out, w.end, w.expOut, w.endExp]).toEqual([150, 850, 30, 820]);
  });
  it("체크해 금요일 출금에 넣은 지급 요청은 두 번 세지 않음", () => {
    const fw = { opening: 1000, payDate: "2026-12-04", weeks: [{ from: "2026-11-30", to: "2026-12-06" }], flows: [],
      expected: [{ id: "req_q1", date: "2026-12-04", kind: "나감" as const, label: "요청", amount: 40, cat: "지급 요청(장부에 없음)" }] };
    const w = projectFourWeeks(fw as never, [{ id: "q1", client: "x", amount: 40, checked: true } as never]).weeks[0];
    expect(w.end).toBe(960);
  });
});

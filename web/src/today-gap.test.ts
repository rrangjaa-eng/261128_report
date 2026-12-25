import { describe, expect, it } from "vitest";
import { invoiceTodo } from "./today";

describe("계산서 미발행: 일부만 낸 것도 한 줄로(사용자 2026-12-04)", () => {
  const t = "2026-12-04";
  it("계산서 미발행 한 줄: 안 낸 금액과 경과 일수", () => {
    const inv = invoiceTodo({ code: "P1", client: "[P1] 행사", date: "2026-11-20", amount: 400 }, "inv-P1", t);
    expect(inv.grp).toBe("계산서 미발행");
    expect(inv.amt).toBe(400);
    expect(inv.sub).toContain("14일 경과");
  });
});

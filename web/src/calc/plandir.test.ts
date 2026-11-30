import { describe, it, expect } from "vitest";
import { withPlanDirection } from "./plandir";
import type { Captures } from "../localstore";

const at = "2026-11-30T00:00:00Z";
describe("withPlanDirection: 자금계획 상세에 입금·지급을 자금항목 코드로 붙임", () => {
  const c = {
    wehago_plan: { label: "목록", parts: {
      "gisu=2&date=202612": { at, rows: [{ cd_fitem: "601", yn_inout: "입금", nm_fitem: "외상대금 회수" }, { cd_fitem: "102", yn_inout: "지급", nm_fitem: "미지급금 지급" }] },
    } },
    wehago_plan_detail: { label: "상세", parts: {
      "gisu=2&date=202612&cd_fitem=601": { at, rows: [{ cd_fitem: "601", da_fplan: "24", mn_fplan: 100 }] },
      "gisu=3&date=202701&cd_fitem=102": { at, rows: [{ cd_fitem: "102", da_fplan: "04", mn_fplan: 50 }] },   // 그 달 목록 없음 → 다른 달 값(하나뿐)
      "gisu=3&date=202701&cd_fitem=999": { at, rows: [{ cd_fitem: "999", da_fplan: "04", mn_fplan: 7 }] },    // 어디에도 없는 코드 → 그대로
    } },
  } as unknown as Captures;
  const out = withPlanDirection(c).wehago_plan_detail!.parts;
  it("같은 달 목록의 같은 코드", () => {
    expect(out["gisu=2&date=202612&cd_fitem=601"]!.rows[0]).toMatchObject({ yn_inout: "입금", nm_fitem: "외상대금 회수" });
  });
  it("그 달 목록이 없으면 다른 달 같은 코드", () => {
    expect(out["gisu=3&date=202701&cd_fitem=102"]!.rows[0]).toMatchObject({ yn_inout: "지급" });
  });
  it("모르는 코드는 붙이지 않음", () => {
    expect(out["gisu=3&date=202701&cd_fitem=999"]!.rows[0]).not.toHaveProperty("yn_inout");
  });
});

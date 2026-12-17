import { describe, expect, it } from "vitest";
import { leadDate, normDate } from "../ymd.mjs";
import { planDirection, planDue, planItemIndex, planLines, planMonthOf, planOriginKey, planRowItem } from "../planrow.mjs";

describe("날짜 칸 읽기(ymd.mjs)", () => {
  it("normDate: 꼴 네 가지, 달력에 없는 날은 null", () => {
    expect(["20261201", "2026-12-01", "2026.12.01", "2026/12/01"].map(normDate)).toEqual(Array(4).fill("20261201"));
    expect([normDate("20260231"), normDate("2026-13-01"), normDate(""), normDate(null), normDate("2026-12-01 10:00")]).toEqual([null, null, null, null, null]);
  });
  it("leadDate: 시각이 붙은 칸의 앞 날짜", () => {
    expect(leadDate("2026-12-01 10:20")).toBe("20261201");
    expect(leadDate("2026.12.01")).toBe("20261201");
    expect(leadDate("20261201103000")).toBe("20261201");
    expect(leadDate("2026-02-31 10:00")).toBeNull();
    expect(leadDate("")).toBeNull();
  });
});

describe("자금계획 줄 규칙(planrow.mjs)", () => {
  it("계획월·예정일: 달력에 없는 날(2월 31일)은 못 읽음", () => {
    expect(planMonthOf("gisu=2&date=202602&cd_fitem=1")).toBe("202602");
    expect(planMonthOf("gisu=2")).toBeUndefined();
    expect(planDue({ da_fplan: "31" }, "202602")).toBeNull();
    expect(planDue({ da_fplan: "5" }, "202602")).toBe("20260205");
    expect(planDue({ da_fplan: "20260310" }, "202602")).toBe("20260310");
    expect(planDue({ date: "2026-03-01", da_fplan: "5" }, "202602")).toBe("20260301");
    expect(planDue({ date: "모름", da_fplan: "5" }, "202602")).toBeNull();
    expect(planDue({ da_fplan: "5" }, undefined)).toBeNull();
  });
  it("입금·지급: 빈 값·모르는 글은 모름(지급으로 짐작하지 않음)", () => {
    expect(["입금", "지급", "출금", "", "기타", null].map(planDirection)).toEqual(["in", "out", "out", null, null, null]);
  });
  it("자금항목 방향: 같은 달 목록 먼저, 없으면 모든 달에서 하나뿐일 때만", () => {
    const idx = planItemIndex({
      "date=202612": { rows: [{ cd_fitem: "1", yn_inout: "지급", nm_fitem: "가" }, { cd_fitem: "2", yn_inout: "입금" }] },
      "date=202701": { rows: [{ cd_fitem: "1", yn_inout: "입금" }, { cd_fitem: "3", yn_inout: "지급" }] },
    });
    expect(idx("202612", "1")).toEqual({ io: "지급", name: "가" });
    expect(idx("202701", "1")?.io).toBe("입금");
    expect(idx("202702", "1")).toBeNull();          // 달마다 다름
    expect(idx("202702", "3")?.io).toBe("지급");    // 하나뿐
    expect(idx("202612", "9")).toBeNull();
  });
  it("planLines: 다른 달 목록에만 있는 자금항목도 방향을 붙이고, 없는 날 줄은 세지 않음", () => {
    const rmk = (o) => `매입 - 0000000101-${o}-x`;
    const ext = {
      wehago_plan: { parts: { "date=202612": { at: "a", rows: [{ cd_fitem: "7", yn_inout: "지급" }] }, "date=202602": { at: "a", rows: [] } } },
      wehago_plan_detail: { parts: {
        "date=202701&cd_fitem=7": { at: "b", rows: [{ cd_trade: "101", cd_fitem: "7", da_fplan: "9", mn_fplan: "1,000", rmk_fplan: rmk("2026110101") }] },
        "date=202602&cd_fitem=7": { at: "b", rows: [{ cd_trade: "101", cd_fitem: "7", da_fplan: "31", mn_fplan: "1,000", rmk_fplan: rmk("2026110102") }] },
      } },
    };
    const s = planLines(ext);
    expect(s.lines).toEqual({ "101-2026110101": { t: "101", tn: "", f: "7", io: "지급", d: "20270109", a: 1000 } });
    expect(s.noKey).toBe(1);
    expect(planOriginKey(rmk("2026023101"), "101")).toBeNull();
  });
});

describe("planRowItem", () => {
  it("줄의 cd_fitem, 없으면 조각 열쇠의 것", () => {
    expect(planRowItem({ cd_fitem: "A1" }, "ym=202612&cd_fitem=B2")).toBe("A1");
    expect(planRowItem({}, "ym=202612&cd_fitem=B2")).toBe("B2");
    expect(planRowItem({}, "202612")).toBe("");
  });
});

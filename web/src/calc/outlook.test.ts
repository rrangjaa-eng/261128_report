// 올해 전망: 확정(장부) + 확보(인트라넷 등록 프로젝트의 남은 달 예상). 새 일감은 넣지 않는다(사용자 2026-12-17).
import { describe, it, expect } from "vitest";
import { yearOutlook, prevEstimate, teamYearEnd } from "./outlook";

describe("올해 전망 = 확정 + 확보(인트라넷에 등록된 프로젝트만, 사용자 2026-12-17 「새 일감은 넣지 마」)", () => {
  const base = { ytd: { revenue: 800, operating: 80 }, remain: { revenue: 100, cogs: 60, sga: 20 } };
  it("연말 = 확정 + 확보, 새 일감·세 안 없음", () => {
    const o = yearOutlook({ ...base, target: 1200 });
    expect(o.end).toEqual({ revenue: 900, operating: 100 });
    expect(o.toTarget).toBe(300);
    expect(Object.keys(o).sort()).toEqual(["end", "toTarget", "ytd"]);
  });
  it("목표가 없으면 null, 이미 넘었으면 0", () => {
    expect(yearOutlook({ ...base, target: null }).toTarget).toBeNull();
    expect(yearOutlook({ ...base, target: 500 }).toTarget).toBe(0);
  });
  it("모듈에 새 일감 어림(newWorkShare)이 없다", async () => {
    const mod = await import("./outlook");
    expect("newWorkShare" in mod).toBe(false);
  });
});

describe("확정 값과 지난달 전망", () => {
  it("결과에 확정(ytd)도 들어 있다(막대의 첫 칸)", () => {
    const o = yearOutlook({ ytd: { revenue: 800, operating: 80 }, remain: { revenue: 100, cogs: 60, sga: 20 }, target: null });
    expect(o.ytd).toEqual({ revenue: 800, operating: 80 });
  });
  it("지난달 전망 = 같은 해, 이번 달 앞의 마지막 기록(결산 연말 어림 기록)", () => {
    const log = [
      { year: 2026, month: "202609", revenue: 700 }, { year: 2026, month: "202610", revenue: 880 },
      { year: 2026, month: "202612", revenue: 910 }, { year: 2025, month: "202511", revenue: 1 },
    ];
    expect(prevEstimate(log, 2026, "202612")).toEqual({ month: "202610", revenue: 880, payable: null });
    expect(prevEstimate(log, 2026, "202609")).toBeNull();
  });
  it("예전 「늘림」(12달로 늘려 새 일감까지 넣은) 기록은 지난달 전망으로 쓰지 않음 — 2027년에도", () => {
    const log = [
      { year: 2027, month: "202703", revenue: 500, method: "예상" },
      { year: 2027, month: "202704", revenue: 990, method: "늘림" },
    ];
    expect(prevEstimate(log, 2027, "202705")).toEqual({ month: "202703", revenue: 500, payable: null });
  });
});

describe("팀 연말 예상 수익률", () => {
  it("확정 + 그 팀 프로젝트 확보만(새 일감 없음)", () => {
    const t = teamYearEnd({ revenue: 300, gp: 90 }, { revenue: 100, cost: 70 });
    expect(t.revenue).toBe(400);
    expect(t.gp).toBe(120);
    expect(t.rate).toBeCloseTo(30, 6);
  });
  it("매출이 없으면 수익률 null", () => {
    expect(teamYearEnd({ revenue: 0, gp: 0 }, { revenue: 0, cost: 0 }).rate).toBeNull();
  });
});

// 대표 보고 막기·바뀐 일정·팀 이익 칸(예전 프로그램 대비 빠진 기능, 2026-11-30).
import { describe, it, expect } from "vitest";
import { reportBlocks } from "./gate";
import { planChanges } from "./changes";
import { renderCeoMonth, renderCeoWeek } from "./docs";
import { makeSample as sampleModel } from "../mock/sample";
import type { Captures } from "../localstore";
import type { PlanFlow } from "./model";

const plan = (at: string): Captures => ({ wehago_plan_detail: { label: "", parts: { a: { at, rows: [{ x: 1 }] } } } });

describe("reportBlocks", () => {
  it("자금계획이 없으면 대표 보고를 막고 팀장 보고는 둔다", () => {
    expect(reportBlocks({}, "2026-11-30", "20261130", "ceo")).toHaveLength(1);
    expect(reportBlocks({}, "2026-11-30", "20261130", "team")).toHaveLength(0);
  });
  it("7일 넘게 지난 자금계획·분개장은 막는다", () => {
    expect(reportBlocks(plan("2026-11-23T09:00:00+09:00"), "2026-11-30", "20261130", "ceo")).toHaveLength(0);
    expect(reportBlocks(plan("2026-11-22T09:00:00+09:00"), "2026-11-30", "20261130", "ceo")[0]).toContain("8일");
    expect(reportBlocks(plan("2026-11-30T09:00:00+09:00"), "2026-11-20", "20261130", "team")[0]).toContain("분개장");
  });
  it("받은 시각(UTC)은 서울 날짜로 센다(코덱스 검토 보고 M14, 해 넘김 포함)", () => {
    expect(reportBlocks(plan("2026-12-08T15:30:00Z"), "2026-12-16", "20261216", "ceo")).toHaveLength(0);   // 서울 12/9 00:30 → 7일
    expect(reportBlocks(plan("2027-12-31T15:30:00Z"), "2028-01-08", "20280108", "ceo")).toHaveLength(0);   // 서울 2028-01-01
    expect(reportBlocks(plan("2029-12-31T14:59:00Z"), "2030-01-07", "20300108", "ceo")[0]).toContain("8일");
  });
});

describe("planChanges", () => {
  const f = (key: string, date: string, kind: PlanFlow["kind"], amount: number): PlanFlow => ({ key, date, kind, label: key, amount });
  it("같은 기간끼리, 잔액 쪽 차이가 큰 순", () => {
    const prev = [f("t:1", "2026-12-04", "나감", 100), f("t:2", "2026-12-11", "들어옴", 500), f("t:9", "2026-11-27", "나감", 999), f("t:3", "2026-12-18", "나감", 50)];
    const cur = [f("t:1", "2026-12-04", "나감", 130), f("t:2", "2026-12-18", "들어옴", 200), f("t:4", "2026-12-10", "나감", 70), f("t:3", "2026-12-18", "나감", 50), f("t:5", "2027-01-01", "나감", 5)];
    const r = planChanges(prev, cur, "2026-12-01", "2026-12-25");
    expect(r.map((x) => [x.key, x.diff])).toEqual([["t:2", -300], ["t:4", -70], ["t:1", -30]]);
  });
});

describe("대표 보고에 붙인 칸", () => {
  const m = sampleModel();
  it("팀 이익이 있으면 월간 2항에 팀별 이익 표", () => {
    const withP = { ...m, teams: m.teams.map((t, i) => ({ ...t, profitYtd: 1_000_000 * (i + 1) })) };
    // 부서 손익(deptPL)까지 있어야 팀 총이익 표. 없으면 팀 매출 표만.
    const pl = { revenue: 10, cost: 4, sga: 1 };
    const withPL = { ...withP, deptPL: withP.teams.map((t) => ({ id: t.id, name: t.name, team: true, month: pl, ytd: pl })) };
    expect(renderCeoMonth(withPL, { added: new Set() })).toContain("팀 총이익</p>");
    expect(renderCeoMonth(m, { added: new Set() })).not.toContain("팀 총이익</p>");
    expect(renderCeoMonth(m, { added: new Set() })).toContain("팀별 매출</p>");
  });
  it("바뀐 일정이 있으면 주간 2항에 표", () => {
    const html = renderCeoWeek({ ...m, planChanges: [{ kind: "나감", label: "가나", before: 0, after: 3_000_000, diff: -3_000_000 }] }, { added: new Set() });
    expect(html).toContain("지난주 보고보다 바뀐 일정");
    expect(html).toContain("가나 새로 생김");
    expect(renderCeoWeek(m, { added: new Set() })).not.toContain("지난주 보고보다 바뀐 일정");
  });
});

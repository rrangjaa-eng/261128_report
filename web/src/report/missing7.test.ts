// 대표 보고 막기·바뀐 일정·팀 이익 칸(예전 프로그램 대비 빠진 기능, 2026-11-30).
import { describe, it, expect } from "vitest";
import { reportBlocks, planReceivedOn } from "./gate";
import { planChanges } from "./changes";
import { renderCeoMonth, renderCeoWeek } from "./docs";
import { renderMgmtWeek } from "./mgmtDocs";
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
  // 사용자 2026-12-17: 입금 예정이 예정보다 일찍 실제로 들어와 자금계획에서 빠지면 잔액에 마이너스가 아니다(이미 오늘 잔액에 들어 있음). 출금도 같다.
  const s = (key: string, date: string, kind: PlanFlow["kind"], amount: number) => ({ key, date, kind, amount });
  it("지난 보고 뒤 장부에 일찍 들어온·나간 몫은 잔액 차이에서 뺀다", () => {
    const prev = [f("t:2", "2026-12-31", "들어옴", 500), f("t:5", "2026-12-30", "나감", 300), f("t:6", "2026-12-28", "들어옴", 400)];
    const cur = [f("t:6", "2026-12-28", "들어옴", 400)];
    const r = planChanges(prev, cur, "2026-12-18", "2027-01-07", { since: "2026-12-10", moves: [s("t:2", "2026-12-15", "들어옴", 500), s("t:5", "2026-12-16", "나감", 300), s("t:6", "2026-12-09", "들어옴", 400)] });
    expect(r.map((x) => [x.key, x.diff, x.early])).toEqual([["t:2", 0, 500], ["t:5", 0, 300]]);
  });
  it("일부만 일찍 들어오면 나머지만 빠짐으로 센다", () => {
    const r = planChanges([f("t:2", "2026-12-31", "들어옴", 500)], [], "2026-12-18", "2027-01-07", { since: "2026-12-10", moves: [s("t:2", "2026-12-15", "들어옴", 200)] });
    expect(r.map((x) => [x.diff, x.early])).toEqual([[-300, 200]]);
  });
  it("지난 보고에 이미 그 사이 날짜로 잡혀 있던 몫이 제때 들어온 것은 일찍 들어온 것이 아니다", () => {
    const prev = [f("t:3", "2026-12-12", "들어옴", 100), f("t:3", "2026-12-24", "들어옴", 400)];
    const r = planChanges(prev, [], "2026-12-18", "2027-01-07", { since: "2026-12-10", moves: [s("t:3", "2026-12-12", "들어옴", 100)] });
    expect(r.map((x) => [x.diff, x.early])).toEqual([[-400, 0]]);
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
  it("바뀐 일정이 있으면 주간 보고에 표", () => {
    const html = renderCeoWeek({ ...m, planChanges: [{ key: "t:1", kind: "나감", label: "가나", before: 0, after: 3_000_000, diff: -3_000_000, early: 0 }] }, { added: new Set() });
    expect(html).toContain("전주 보고 대비 변동 내역");
    expect(html).toContain("가나 신규");
    expect(renderCeoWeek(m, { added: new Set() })).not.toContain("전주 보고 대비 변동 내역");
  });
  it("일찍 들어온 입금은 「일찍 들어옴」, 잔액에 0", () => {
    const html = renderCeoWeek({ ...m, planChanges: [{ key: "t:2", kind: "들어옴", label: "다라", before: 3_000_000, after: 0, diff: 0, early: 3_000_000 }] }, { added: new Set() });
    expect(html).toContain("다라 일찍 들어옴");
    expect(html).not.toContain("다라 제외");
  });
});

describe("자금계획 받은 날(받은 때 한 곳)", () => {
  it("「진단」 조각은 받은 날이 아니고, 줄 없는 자료 조각은 받은 것", () => {
    const c: Captures = { wehago_plan_detail: { label: "자금계획", parts: {
      "date=202612": { at: "2026-12-01T00:00:00Z", rows: [] },
      진단: { at: "2026-12-09T00:00:00Z", rows: [] },
    } } };
    expect(planReceivedOn(c)).toBe("20261201");
    expect(planReceivedOn({ wehago_plan_detail: { label: "x", parts: { 진단: { at: "2026-12-09T00:00:00Z", rows: [] } } } })).toBeNull();
    expect(planReceivedOn({})).toBeNull();
  });
});

// 전주 보고 대비 변동 내역의 순서(사용자 2026-12-30 「그렇게 바꿔」): 입금 예정을 먼저, 출금 예정을 다음에, 그 안에서 큰 순.
describe("전주 보고 대비 변동 내역 순서", () => {
  const ch = (key: string, kind: "들어옴" | "나감", diff: number) => ({ key, kind, label: `곳${key}`, before: 0, after: Math.abs(diff), diff, early: 0 });
  // planChanges 가 주는 차례(증감 큰 순): 출금 90 · 입금 80 · 출금 70 · 입금 60 · 출금 50 · 입금 40 · 입금 30
  const xs = [ch("1", "나감", -90e6), ch("2", "들어옴", 80e6), ch("3", "나감", -70e6), ch("4", "들어옴", 60e6), ch("5", "나감", -50e6), ch("6", "들어옴", 40e6), ch("7", "들어옴", 30e6)];
  const order = (html: string) => [...html.matchAll(/곳(\d)/g)].map((v) => v[1]).filter((v, i, a) => a.indexOf(v) === i).join("");
  const st = { added: new Set<string>() };
  it("대표 보고: 증감이 큰 5건을 고른 뒤 입금, 출금 순으로 묶는다(큰 출금이 밀려나지 않음)", () => {
    const html = renderCeoWeek({ ...sampleModel(), planChanges: xs }, st), t = html.slice(html.indexOf("전주 보고 대비 변동 내역"));
    expect(order(t.slice(0, t.indexOf("7건 계")))).toBe("24135");
  });
  it("경영관리 보고 근거: 같은 순서로 모두", () => {
    const html = renderMgmtWeek({ ...sampleModel(), planChanges: xs }, st, { ceo: new Map(), edits: [], missing: [] } as never).html, t = html.slice(html.indexOf('data-basis="w-changes"') >= 0 ? html.lastIndexOf("지난주 보고보다 바뀐 일정") : 0);
    expect(order(t)).toBe("2467135");
  });
});

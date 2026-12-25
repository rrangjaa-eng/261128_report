// 현황 한 화면(사용 편의성 2단계, 사용자 카드 2026-12-17 「한 화면으로 합치기」):
// 위 3단계(수집·확인할 것·보고), 왼쪽 「확인할 것」 한 목록(묶음 머리 줄, 프로젝트 차이가 첫 묶음), 오른쪽 대표 보고·법인세·이번 주 자금.
import { describe, expect, it } from "vitest";
import { groupKey, HOME_GROUPS, projectGapTodos, renderToday, type TodayItem } from "./today";
import { gapNote, renderSteps } from "./summary";
import { routeOf } from "./shell";
import type { ProfitGapModel } from "./report/model";

const row = (id: string, iProfit: number, bProfit: number, parts: [string, number][]) => ({ id, code: id, name: `프로젝트 ${id}`, quote: 0, budget: 0, revenue: 0, cost: 0, iProfit, bProfit, diff: bProfit - iProfit, parts: parts.map(([name, amount]) => ({ key: name, name, amount })), note: "", closed: false, approval: "승인 전", clues: [] });
const gap = { rows: [row("A", 100, 100, []), row("B", 100, 400, [["매출 다름", 500], ["원가 많음", -200]]), row("C", 900, 100, [["원가 많음", -800]])],
  summary: [{ key: "r", name: "매출 다름", n: 1, amount: 500 }, { key: "c", name: "원가 많음", n: 2, amount: -1000 }] } as unknown as ProfitGapModel;
const t = "2026-12-01";

describe("현황 「확인할 것」 한 목록", () => {
  it("프로젝트 차이는 다른 프로젝트마다 한 줄, 차이 큰 순, 근거는 그 프로젝트 차이 줄", () => {
    const xs = projectGapTodos(gap);
    expect(xs.map((x) => x.title)).toEqual(["[C] 프로젝트 C", "[B] 프로젝트 B"]);
    expect(xs[0]!.sub).toContain("차이 −800원");
    expect(xs[0]!.sub).toContain("원가 많음");
    expect(xs[0]!.sub).toContain("인트라넷 이익 900원 · 장부 이익 100원");
    expect(xs[0]!.acts[0]).toMatchObject({ hash: "#own/gap-C" });
    expect(groupKey(xs[0]!)).toBe("프로젝트 차이");
  });
  it("계산서 미발행에 있는 프로젝트는 계산서 쪽 원인만이면 프로젝트 차이에 다시 넣지 않는다(2026-12-04 「한 줄로만」)", () => {
    const g2 = { ...gap, rows: [...gap.rows, { ...row("D", 500, 0, []), parts: [{ key: "revenue_not_yet", name: "매출 아직", amount: -500 }] },
      { ...row("E", 500, 100, []), parts: [{ key: "revenue_diff", name: "매출 다름", amount: -300 }, { key: "cost_over", name: "원가 많음", amount: -100 }] }] } as unknown as ProfitGapModel;
    const xs = projectGapTodos(g2, new Set(["D", "E"]));
    expect(xs.map((x) => x.id)).not.toContain("pgap-D");
    expect(xs.map((x) => x.id)).toContain("pgap-E");   // 다른 원인도 있으면 남김
    expect(projectGapTodos(g2).map((x) => x.id)).toContain("pgap-D");
    expect(gapNote(g2, 1).replace(/<[^>]+>/g, "")).toContain("계산서 미발행 1개는 그 묶음에");
  });
  it("묶음 머리 줄로 한 목록, 프로젝트 차이가 첫 묶음, 묶음 이름에 건수", () => {
    const items: TodayItem[] = [{ id: "j", kind: "일지", title: "증빙 받기", due: "2026-11-28", acts: [] }, { id: "s", kind: "세금", title: "원천세 납부", due: "2026-12-10", acts: [] }, ...projectGapTodos(gap)];
    const h = renderToday(items, t, 0, 0, 0, { "프로젝트 차이": "합계 줄" });
    const order = ["프로젝트 차이 <b>2건</b>", "보고·세금 <b>1건</b>", "내 할 일 <b>1건</b>"].map((s) => h.indexOf(s));
    expect(order.every((i) => i >= 0)).toBe(true);
    expect([...order].sort((a, b) => a - b)).toEqual(order);
    expect(h).toContain("합계 줄");
    expect(h).not.toContain("data-tf");   // 분류 탭 없음(한 목록)
    expect(HOME_GROUPS[0]).toBe("프로젝트 차이");
  });
  it("쪽을 나누면 쪽 첫 줄에 묶음 머리를 다시 단다(이어서)", () => {
    const items: TodayItem[] = ["1", "2", "3"].map((i) => ({ id: i, kind: "점검" as const, title: `점검 ${i}`, acts: [] }));
    const h = renderToday(items, t, 0, 1, 2);
    expect(h).toMatch(/<tr class="today-g no-print"[^>]*><th colspan="3">점검 <b>3건<\/b> <small>이어서<\/small>/);   // 이어서 머리는 화면만
    expect(h).toContain("점검 3");
    expect(h).toContain("2 / 2쪽");
    // 다른 쪽 줄도 그려 두고 화면에서만 숨긴다(인쇄 = 모든 줄, 사용자 카드 Q9): 첫 묶음 머리·1·2번 줄은 pg-off
    expect(h).toMatch(/<tr class="pg-off"><td class="today-t"><b>점검 1<\/b>/);
    expect(h).toMatch(/<tr class="pg-off"><td class="today-t"><b>점검 2<\/b>/);
    expect(h).not.toMatch(/<tr class="pg-off"><td class="today-t"><b>점검 3<\/b>/);
    expect(h).toMatch(/<tr class="today-g pg-off"[^>]*><th colspan="3">점검 <b>3건<\/b><\/th>/);
  });
  it("할 일이 없으면 안내", () => {
    expect(renderToday([], t, 0)).toContain("지금 확인할 것이 없습니다");
  });
});

describe("위 3단계와 프로젝트 차이 합계", () => {
  it("합계는 견준 프로젝트 전체, 사유는 금액 큰 순 두 개", () => {
    const n = gapNote(gap);
    expect(n).toContain("3개 중 2개 다름");
    // 요약 줄 금액은 억·만 꼴 하나(calc/money eok, 3-나 2026-12-17). 1만 원 아래는 「N원」.
    expect(n).toContain("인트라넷 이익 1,100원");
    expect(n).toContain("차이 −500원");
    expect(n.indexOf("원가 많음 −1,000원")).toBeLessThan(n.indexOf("매출 다름 +500원"));
    expect(gapNote({ ...gap, rows: [row("A", 3e8, 1.5e8, [["원가 많음", -1.5e8]])], summary: [{ key: "c", name: "원가 많음", n: 1, amount: -1.5e8 }] } as unknown as ProfitGapModel))
      .toContain("인트라넷 이익 3억 · 장부 이익 1억 5,000만 · 차이 −1억 5,000만 · 사유 원가 많음 −1억 5,000만");
    expect(n).toContain('href="#own/gap-rows">차이 표 전부');   // 프로젝트별 차이 표 전체는 그 줄로(2026-12-17 1단계 링크 유지)
    expect(gapNote({ ...gap, rows: [gap.rows[0]!] } as ProfitGapModel)).toContain('href="#results/proj"');
  });
  it("수집·확인할 것·주간 보고 세 칸, 칸마다 그 일을 하는 곳으로", () => {
    const h = renderSteps({ have: 7, total: 9, at: "2026-12-17T00:12:00Z", stale: false,
      groups: [["프로젝트 차이", 5], ["점검", 2]], week: { period: "12월 3주차", status: "제출 전", tone: "warn", open: "#report/week" } });
    expect(h).toContain("자료 수집");
    expect(h).toContain("7/9");
    expect(h).toContain('href="#data/sources"');
    expect(h).toMatch(/확인할 것 <span[^>]*>7건<\/span>/);
    expect(h).toContain("12/17 09:12 기준");
    expect(h.replace(/<[^>]+>/g, "")).toContain("프로젝트 차이 5 · 점검 2");
    expect(h).toContain('data-home-group="점검"');
    expect(h).toContain('href="#report/week"');
    expect(h).toContain("제출 전");
  });
  it("현황은 한 화면: #today/todo 도 같은 화면", () => {
    expect(routeOf("#today/todo")).toEqual(routeOf("#today"));
  });
  it("목록의 #own/<항목>(확인할 것 부분)도 현황 한 화면 그대로(돌아가기 줄 없음)", () => {
    expect(routeOf("#own/gap-A", () => "todo")).toEqual(routeOf("#today"));
    expect(routeOf("#own/x")).toEqual(routeOf("#today"));
  });
});

describe("쪽 나누기는 잰 줄 높이로(묶음 머리 줄 몫까지, 2026-12-17)", () => {
  it("묶음이 바뀌면 머리 줄 높이를 더하고, 넘치면 다음 쪽", async () => {
    const { cutPages } = await import("./pager");
    const rows = [{ g: "가", h: 30 }, { g: "가", h: 30 }, { g: "나", h: 30 }, { g: "나", h: 30 }, { g: "다", h: 30 }];
    // 머리 20 + 30 + 30 = 80, 「나」 머리 20 + 30 = 130 > 120 → 둘째 쪽은 「나」부터(이어서 머리 20)
    expect(cutPages(rows, () => 20, 120)).toEqual([0, 2, 4]);
    expect(cutPages(rows, () => 20, 1000)).toEqual([0]);
    expect(cutPages(rows, () => 20, 10)).toEqual([0, 1, 2, 3, 4]);   // 한 줄도 안 들어가도 쪽마다 한 줄은
    expect(cutPages([], () => 20, 100)).toEqual([0]);
  });
  it("쪽 시작 줄 목록으로 그린다", () => {
    const items: TodayItem[] = ["1", "2", "3"].map((i) => ({ id: i, kind: "점검" as const, title: `점검 ${i}`, acts: [] }));
    const h = renderToday(items, t, 0, 1, [0, 2]);
    expect(h).toContain("점검 3");
    expect(h).toMatch(/<tr class="pg-off"><td class="today-t"><b>점검 2<\/b>/);   // 다른 쪽 줄은 화면에서만 숨김
    expect(h).toContain("2 / 2쪽");
  });
});

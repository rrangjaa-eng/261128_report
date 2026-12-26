import { readWatchNotes } from "../calc/watch";
import { describe, expect, it } from "vitest";
import { detailHtml, flagCount, listHtml, periodText, unitText } from "./view";
import { labelOf, routeOf } from "../shell";
import type { WatchDetail, WatchRow } from "../calc/watch";

const row = (o: Partial<WatchRow>): WatchRow => ({ key: "k", group: "비용", label: "항목", now: 1, prev: 1, unit: "원", flag: null, ...o });

describe("경영 살핌 메뉴 자리", () => {
  it("손익·세금 메뉴의 부분, 주소 #watch·#watch/<항목>", () => {
    expect(routeOf("#watch")).toEqual({ page: "watch", pane: null });
    expect(routeOf("#watch/cost-save").page).toBe("watch");
    expect(labelOf("#watch/cost-save")).toBe("경영 살핌");
  });
});

describe("경영 살핌 그리기(계산은 calc/watch.ts, 이 파일은 꼴만)", () => {
  it("단위별 꼴은 money.ts: 요약의 원은 억·만, 표 칸의 원은 원 단위, %는 비율 값", () => {
    expect(unitText(4_520_000_000, "원", "sum")).toBe("45억 2,000만");   // 요약 꼴은 금액 꼴 기준(eok) 그대로 — 시안의 「45.2억」 아님
    expect(unitText(1_234_567, "원", "cell")).toBe("1,234,567");
    expect(unitText(0.65, "%", "sum")).toBe("65.0%");
    expect(unitText(74, "일", "sum")).toBe("74일");
    expect(unitText(null, "곳", "sum")).toBe("—");
  });
  it("목록: 묶음 머리줄 아래 항목 줄, 고른 줄 표시, 주의 꼬리표", () => {
    const rows = [row({ key: "a", group: "비용", label: "아낄 곳", flag: "주의" }), row({ key: "b", group: "사람·운영과 자금", label: "미수 회수", unit: "일", now: 74, prev: 60 })];
    const h = listHtml(rows, "a");
    expect(h.match(/<tr class="grp">/g)).toHaveLength(2);
    expect(h).toMatch(/<tr class="w-row pick is-sel" data-w="a">.*아낄 곳.*<span class="tag">주의<\/span>/);
    expect(h).toContain('href="#watch/b"');
    expect(h).toContain(">74일<");
    expect(flagCount(rows)).toBe(1);
  });
  it("자료가 없으면 목록 대신 한 줄 안내", () => {
    expect(listHtml([], null)).toContain("분개장");
  });
  it("자세히: 줄을 고르기 전엔 안내, 고르면 그 줄의 왜 늘었나 표(거래처·팀·프로젝트별)", () => {
    const d: WatchDetail = {
      cols: [{ label: "계정", unit: null }, { label: "올해", unit: "원" }, { label: "늘어난 비율", unit: "%" }],
      rows: [{ key: "831", cells: ["지급수수료", 1_000_000, 0.25], flag: "주의" }],
      pickWhy: { hint: "줄을 누르면 거래처·팀·프로젝트별로 왜 늘었는지 봅니다.", title: "왜 늘었나" },
      why: [{ by: "거래처", cols: [{ label: "거래처", unit: null }, { label: "올해", unit: "원" }], rows: [{ key: "t1", cells: ["가상거래처", 500_000], flag: null }] }],
      how: "작년 같은 기간과 견줌",
    };
    const r = row({ key: "cost-save", label: "아낄 곳" });
    const before = detailHtml(r, d, null);
    expect(before).toContain('class="w-pick pick" data-pick="831"');
    expect(before).toContain("줄을 누르면");
    expect(before).not.toContain("w-why");
    const after = detailHtml(r, d, "831");
    expect(after).toContain('class="w-pick pick is-sel" data-pick="831"');
    expect(after).toContain("지급수수료 · 왜 늘었나");
    expect(after).toContain('<section data-by="거래처">');   // 거래처·팀·프로젝트별은 작은 탭(secTabs)으로 나뉨
    expect(after).toContain("500,000");
    expect(after).toContain("25.0%");
    expect(after).toMatch(/<details class="w-how meta"><summary>계산 방법<\/summary>작년 같은 기간과 견줌<\/details>/);   // 계산식은 늘 볼 수 있게(접어 둠)
  });
  it("원인 표가 없는 항목(pickWhy 없음)은 줄을 고를 수 없고 「줄을 누르면」 안내도 없다", () => {
    const d: WatchDetail = { cols: [{ label: "거래처", unit: null }, { label: "올해 매출", unit: "원" }], rows: [{ key: "t1", cells: ["가상거래처", 1_000] , flag: null }], how: "매출을 거래처로 나눔" };
    const h = detailHtml(row({ key: "sales-conc", label: "매출 쏠림" }), d, null);
    expect(h).not.toContain("w-pick");
    expect(h).not.toContain("줄을 누르면");
    expect(h).toContain('<tr data-ft-row>');
  });
  it("먼저 알아야 할 것(caution)은 접지 않고 표 바로 위에 보인다", () => {
    const d: WatchDetail = { cols: [{ label: "계정", unit: null }], rows: [{ key: "1", cells: ["임차료"], flag: null }], how: "계산", caution: "작년 금액은 2월부터입니다." };
    expect(detailHtml(row({}), d, null)).toContain('</h2><p class="meta">작년 금액은 2월부터입니다.</p><div class="ft-stack">');
    expect(detailHtml(row({}), { ...d, caution: undefined }, null)).toContain('</h2><div class="ft-stack">');
  });
  it("덧붙는 표(extra)는 자세히 표 아래에 제목과 함께, 계산 방법보다 앞", () => {
    const d: WatchDetail = { cols: [{ label: "달", unit: null }, { label: "직원 수", unit: "명" }], rows: [{ key: "m", cells: ["11월", 12], flag: null }],
      extra: [{ title: "직접 넣은 지원금 조건", cols: [{ label: "지원금", unit: null }, { label: "남은 날", unit: "일" }], rows: [{ key: "s", cells: ["가상 지원금", 30], flag: null }] }], how: "직원 수" };
    const h = detailHtml(row({ key: "subsidy", label: "정부지원금" }), d, null);
    expect(h).toMatch(/<h3 class="w-h3">직접 넣은 지원금 조건<\/h3><div class="ft-stack"><table class="w-extra">/);
    expect(h).toContain("30일");
    expect(h.indexOf("w-extra")).toBeLessThan(h.indexOf("w-how"));
  });
  it("글 칸도 둘째 칸부터는 칸 이름(data-l)을 달아 휴대폰에서 무슨 칸인지 보인다(첫 칸 = 줄 이름은 빼고)", () => {
    const d: WatchDetail = { cols: [{ label: "지원금", unit: null }, { label: "조건", unit: null }, { label: "남은 날", unit: "일" }], rows: [{ key: "s", cells: ["가상 지원금", "고용 유지", 30], flag: null }], how: "x" };
    const h = detailHtml(row({ key: "subsidy", label: "정부지원금" }), d, null);
    expect(h).toContain('<td class="c-name" title="가상 지원금">가상 지원금');
    expect(h).toContain('<td class="c-name" data-l="조건">고용 유지');
  });
  it("머리 줄: 기간 끝 달 말일 마감 기준", () => {
    expect(periodText({ year: "2026", to: 11 })).toMatch(/2026-11-30 마감 기준$/);
    expect(periodText({ year: "2028", to: 2 })).toMatch(/2028-02-29 마감 기준$/);
  });
});

describe("직접 넣는 칸(종류마다 입력 표)", () => {
  const E = readWatchNotes(null);
  const d: WatchDetail = { cols: [{ label: "달", unit: null }], rows: [], how: "", notes: [{ kind: "subsidy" }] };
  it("자세히에 notes 가 있는 항목만 입력 표를 붙이고, 넣은 값이 칸에 들어 있다", () => {
    const h = detailHtml(row({ key: "subsidy" }), d, null, { ...E, subsidy: [{ name: "청년 일자리", start: "202603", until: "", terms: "" }] });
    expect(h).toContain("data-wn-form");
    expect(h).toContain('value="청년 일자리"');
    expect(detailHtml(row({}), { ...d, notes: undefined }, null, E)).not.toContain("data-wn-form");
  });
  it("한 항목에 입력 표가 여럿이면 종류마다 하나씩, 쓰던 값(draft)·저장 알림은 그 종류 표에만", () => {
    const g: WatchDetail = { ...d, notes: [{ kind: "giftAcct", options: [{ value: "84801", label: "상품권" }] }, { kind: "giftStock" }] };
    const h = detailHtml(row({ key: "gift" }), g, null, E, { giftStock: { draft: [{ asOf: "2026-12-01", amount: "500", memo: "쓰던 것" }] } });
    expect((h.match(/data-wn-kind=/g) ?? []).length).toBe(2);
    expect(h).toContain('<option value="84801">상품권</option>');
    const stock = h.slice(h.indexOf('data-wn-kind="giftStock"'));
    expect(stock).toContain('value="쓰던 것"');
    expect(h.slice(0, h.indexOf('data-wn-kind="giftStock"'))).not.toContain("쓰던 것");
  });
  it("두 입력 표를 다 고치던 중이면 둘 다 되살리고, 막 저장한 표의 알림도 함께", () => {
    const g: WatchDetail = { ...d, notes: [{ kind: "giftAcct", options: [{ value: "84801", label: "상품권" }] }, { kind: "giftStock" }] };
    const h = detailHtml(row({ key: "gift" }), g, null, E, { giftAcct: { draft: [{ code: "84801" }], msg: "저장했습니다." }, giftStock: { draft: [{ asOf: "2026-12-01", amount: "", memo: "둘째 것" }] } });
    const acct = h.slice(h.indexOf('data-wn-kind="giftAcct"'), h.indexOf('data-wn-kind="giftStock"'));
    expect(acct).toContain('value="84801" selected');
    expect(acct).toContain("저장했습니다.");
    expect(h.slice(h.indexOf('data-wn-kind="giftStock"'))).toContain('value="둘째 것"');
  });
});

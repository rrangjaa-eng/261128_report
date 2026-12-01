import { describe, it, expect } from "vitest";
import { renderOverview, ALL_SOURCES } from "./view";
import type { Summary } from "./profile";

const s: Summary = {
  source: "wehago_journal", label: "위하고 분개장", rows: 1234, parts: 2, updatedAt: "2026-11-30T02:00:00Z",
  dateRange: { column: "da_date", from: "2026-01-05", to: "2026-11-20" },
  columns: [{ name: "nm_<b>", filled: 2 / 3, kind: "글자" }],
};

describe("자료 살펴보기 화면", () => {
  it("모은 자료는 줄 수·기간·칸 표를 보인다", () => {
    const html = renderOverview([s]);
    expect(html).toContain("위하고 분개장");
    expect(html).toContain("1,234줄");
    expect(html).toContain("2026-01-05 ~ 2026-11-20");
    expect(html).toContain("67%");
  });
  it("칸 이름의 글자는 그대로 보이게 바꾼다(태그로 해석하지 않음)", () => {
    expect(renderOverview([s])).toContain("nm_&lt;b&gt;");
  });
  it("객체 기본 이름(toString 등)의 자료도 빠뜨리지 않는다", () => {
    const html = renderOverview([{ ...s, source: "toString", label: "이상한 이름" }]);
    expect(html).toContain("이상한 이름");
  });
  it("아직 안 모은 자료도 목록에 '아직 없음'으로 보인다", () => {
    const html = renderOverview([s]);
    for (const label of Object.values(ALL_SOURCES)) expect(html).toContain(label);
    expect(html.match(/아직 없음/g)?.length).toBe(Object.keys(ALL_SOURCES).length - 1);
  });
});

import { renderRun } from "./view";

describe("지금 모으기 진행 표시", () => {
  const st = { running: true, finishedAt: "", steps: [
    { label: "위하고 분개장", state: "끝", note: "14,951줄" },
    { label: "위하고 자금계획", state: "받는 중", note: "2026년 12월 받는 중" },
    { label: "인트라넷 프로젝트 목록", state: "못 함", note: "<b>로그인</b> 필요" },
  ] };
  it("단계마다 한 줄: 이름·상태·설명", () => {
    const h = renderRun(st);
    expect(h.match(/<li/g)?.length).toBe(3);
    expect(h).toContain("위하고 분개장");
    expect(h).toContain("14,951줄");
    expect(h).toContain('class="step 받는-중"');
  });
  it("설명 글자는 태그로 해석하지 않는다", () => {
    expect(renderRun(st)).toContain("&lt;b&gt;로그인");
  });
  it("아직 돌린 적 없으면 빈 글자", () => {
    expect(renderRun({ running: false, finishedAt: "", steps: [] })).toBe("");
  });
});

describe("올린 자료도 살펴보기에 보인다", () => {
  it("기본 5가지 밖의 자료(엑셀로 올린 것)는 뒤에 붙는다", () => {
    const up = { ...s, source: "upload_journal", label: "위하고 분개장(엑셀)" };
    const h = renderOverview([up]);
    expect(h).toContain("위하고 분개장(엑셀)");
    expect(h.indexOf("인트라넷 지급 요청")).toBeLessThan(h.indexOf("위하고 분개장(엑셀)"));
  });
});

describe("자료 종류 목록(확장 0.4.0)", () => {
  it("확장 SOURCES 와 같은 이름·이름표", async () => {
    // @ts-expect-error 확장 쪽은 JS
    const { SOURCES } = await import("../../extension/src/lib.js");
    expect(Object.entries(ALL_SOURCES)).toEqual(Object.entries(SOURCES as Record<string, { label: string }>).map(([k, v]) => [k, v.label]));
    expect(ALL_SOURCES.wehago_trial_balance).toBe("위하고 합계잔액시산표");
  });
});

import { renderSources } from "./view";
describe("현황: 모은 자료 표", () => {
  it("자료마다 한 줄, 모은 개수, 문제 있는 자료(없음·오래됨)를 먼저(시안)", () => {
    const h = renderSources([s], Date.parse(s.updatedAt));
    expect(h.match(/<tr/g)?.length).toBe(Object.keys(ALL_SOURCES).length + 1);
    expect(h).toContain(`1 / ${Object.keys(ALL_SOURCES).length}`);
    expect(h).toContain("1,234</td>");
    expect(h.match(/아직 없음/g)?.length).toBe(Object.keys(ALL_SOURCES).length - 1);
    expect(h.indexOf("아직 없음")).toBeLessThan(h.indexOf("1,234</td>"));
    expect(renderSources([s], Date.parse(s.updatedAt) + 5 * 86_400_000)).toContain("5일째 미수집");
  });
});

import { homeFigures, renderHomeFigures, renderIntegrity } from "./view";
describe("현황 맨 위 숫자 줄", () => {
  it("모은 자료 수·점검 문제 수·더 낼 돈", () => {
    const f = homeFigures([s], { checks: [{ id: "a", status: "fail", title: "", detail: "" }, { id: "b", status: "unknown", title: "", detail: "" }],
      mismatches: [], flip: null, duplicates: 0, unreadable: [{ source: "x", reason: "y" }], meta: { asOf: null, asOfFrom: "", openingPart: "", journalLines: 0 } } as never, 1_500_000);
    expect(f).toMatchObject({ have: 1, problems: 2, unknown: 1, payable: 1_500_000 });
    const h = renderHomeFigures(f);
    expect(h).toContain("2건");
    expect(h).toContain("1,500,000원");
  });
  it("점검 문제 수는 정합성 점검 칸 머리와 같다(못 이은 키·계정 이름 엇갈림 포함)", () => {
    const r = { checks: [{ id: "a", status: "ok", title: "", detail: "" }], mismatches: [], flip: null, duplicates: 0, unreadable: [],
      links: [{ title: "이음", key: "k", ok: 9, of: 10, misses: ["x"] }, { title: "없음", key: "k", ok: 0, of: 0, misses: [] }, { title: "다 이음", key: "k", ok: 3, of: 3, misses: [] }],
      nameChecks: [{ code: "1", name: "n", problem: "p" }], meta: { asOf: null, asOfFrom: "", openingPart: "", journalLines: 0 } } as never;
    const f = homeFigures([s], r, null);
    expect(f).toMatchObject({ problems: 2, unknown: 1 });
    expect(renderIntegrity(r)).toContain("문제 2 · 확인 못 함 1");
  });
  it("모은 자료 수는 「모은 자료」 표와 같다(정해 둔 자료 밖에 올린 자료 포함)", () => {
    const extra = { ...s, source: "그밖에_올린_자료", label: "그 밖" };
    const f = homeFigures([s, extra], null, null);
    expect(renderSources([s, extra])).toContain(`${f.have} / ${f.total}`);
  });
  it("점검할 자료가 없으면 —", () => {
    expect(renderHomeFigures(homeFigures([], null, null))).toContain("점검할 자료 없음");
  });
});

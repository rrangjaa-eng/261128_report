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

import { homeFigures, renderIntegrity } from "./view";
describe("현황 맨 위 숫자 줄", () => {
  it("모은 자료 수·점검 문제 수·더 낼 돈", () => {
    const f = homeFigures([s], { checks: [{ id: "a", status: "fail", title: "", detail: "" }, { id: "b", status: "unknown", title: "", detail: "" }],
      mismatches: [], flip: null, duplicates: 0, unreadable: [{ source: "x", reason: "y" }], meta: { asOf: null, asOfFrom: "", openingPart: "", journalLines: 0 } } as never, 1_500_000);
    expect(f).toMatchObject({ have: 1, problems: 2, unknown: 1, payable: 1_500_000 });
  });
  it("점검 문제 수는 정합성 점검 칸 머리와 같다(못 이은 키·계정 이름 엇갈림 포함)", () => {
    const r = { checks: [{ id: "a", status: "ok", title: "", detail: "" }], mismatches: [], flip: null, duplicates: 0, unreadable: [],
      links: [{ title: "이음", key: "k", ok: 9, of: 10, misses: ["x"] }, { title: "없음", key: "k", ok: 0, of: 0, misses: [] }, { title: "다 이음", key: "k", ok: 3, of: 3, misses: [] }],
      nameChecks: [{ code: "1", name: "n", problem: "p" }], meta: { asOf: null, asOfFrom: "", openingPart: "", journalLines: 0 } } as never;
    const f = homeFigures([s], r, null);
    expect(f).toMatchObject({ problems: 2, unknown: 1 });
    expect(renderIntegrity(r)).toContain("오류 2 · 미확인 1");
  });
  it("모은 자료 수는 자료별 항목과 같다(정해 둔 자료 밖에 올린 자료 포함)", () => {
    const extra = { ...s, source: "그밖에_올린_자료", label: "그 밖" };
    const f = homeFigures([s, extra], null, null);
    const h = renderOverview([s, extra]);
    expect([h.match(/<details/g)!.length, h.match(/class="src-cols/g)!.length]).toEqual([f.have, f.total]);
  });
});

import { stopNote } from "./view";
describe("수집 중단 뒤 한 줄(2026-12-08)", () => {
  it("끝난 단계와 멈춘 단계 수", () => {
    const st = (state: string) => ({ label: "x", state, note: "" });
    expect(stopNote([st("끝"), st("끝"), st("멈춤"), st("멈춤"), st("멈춤")])).toBe("수집을 멈췄습니다. 끝난 2단계는 새 자료로 바꿨고, 나머지 3단계는 예전 자료 그대로입니다.");
    expect(stopNote([st("멈춤")])).toBe("수집을 멈췄습니다. 나머지 1단계는 예전 자료 그대로입니다.");
    expect(stopNote([st("끝"), st("못 함")])).toBe("");
  });
});

// 제안서 2차 5-2 4번(2026-12-11): 위 줄 자료 기준 시각은 핵심 자료(분개장·자금계획·지급요청서) 중 가장 오래된 것.
describe("자료 기준 시각", () => {
  const sum = (source: string, updatedAt: string) => ({ ...s, source, updatedAt });
  it("핵심 자료 중 가장 오래된 시각을 기준으로, 자료별 시각도 남긴다", () => {
    const f = homeFigures([sum("wehago_journal", "2026-12-10T01:00:00Z"), sum("wehago_plan", "2026-12-08T01:00:00Z"), sum("intranet_payments", "2026-12-10T03:00:00Z"), sum("wehago_card", "2026-12-11T00:00:00Z")], null, null);
    expect(f.lastAt).toBe("2026-12-11T00:00:00Z");
    expect(f.coreAt).toBe("2026-12-08T01:00:00Z");
    expect(f.core.map((c) => c.label)).toEqual(["분개장", "자금계획", "지급요청서"]);
    expect(f.core[1].at).toBe("2026-12-08T01:00:00Z");
  });
  it("핵심 자료가 하나도 없으면 가장 최근 시각", () => {
    const f = homeFigures([sum("wehago_card", "2026-12-11T00:00:00Z")], null, null);
    expect(f.coreAt).toBe("2026-12-11T00:00:00Z");
    expect(f.core.every((c) => c.at === "")).toBe(true);
  });
});

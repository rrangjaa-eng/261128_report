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
describe("자료 수집: 받을 때 추천 표(2026-12-08 시안)", () => {
  const sum = (source: string, updatedAt: string, rows = 10): Summary => ({ ...s, source, label: source, rows, updatedAt });
  it("묶음마다 한 줄(12줄), 줄마다 받기 단추에 그 묶음 단계", () => {
    const h = renderSources([s], Date.parse("2026-11-30T03:00:00Z"));
    expect(h.match(/<tr class/g)?.length).toBe(12);
    expect(h).toContain('data-collect-steps="journal,trial_balance"');
    expect(h).toContain('data-collect-steps="intranet_payments,intranet_payment_details"');
  });
  it("올린 엑셀 줄에 자료별 한 줄(계산에 쓴 달)을 붙인다", () => {
    const h = renderSources([sum("upload_journal", "2026-12-08T00:30:00Z")], Date.parse("2026-12-08T03:00:00Z"), { upload_journal: "계산에 씀: 2026년 11월" });
    expect(h).toContain("계산에 씀: 2026년 11월");
  });
  it("묶음 자료가 다 있고 오늘 받았으면 최신, 하나라도 없으면 받을 때", () => {
    const t = "2026-12-08T00:30:00Z", now = Date.parse("2026-12-08T03:00:00Z");
    const h = renderSources([sum("wehago_journal", t, 1234), sum("wehago_trial_balance", t, 66)], now);
    const journalRow = h.split("<tr").slice(1).find((r) => r.includes("분개장 · 합계잔액시산표"))!;
    expect(journalRow).toContain("최신");
    expect(journalRow).toContain("1,300");   // 묶음 자료 행 합
    const planRow = h.split("<tr").slice(1).find((r) => r.includes("위하고 자금계획"))!;
    expect(planRow).toContain("받을 때");
    expect(planRow).toContain("아직 없음");
  });
  it("위에 받을 때 된 수와 「받을 때 된 것 받기」·매일·매주·매달 묶음 받기(「전부 받기」는 위 「자료 수집」과 겹쳐 뺌)", () => {
    const h = renderSources([], Date.parse("2026-12-08T03:00:00Z"));
    expect(h).toContain("받을 때 된 자료 12개");
    expect(h).toContain("data-collect-due");
    expect(h).toContain("받을 때 된 것 받기(12)");
    expect(h).not.toContain("data-collect-all");
    expect(h).not.toContain("전부 받기");
    expect(h).toContain(">매일 묶음(4)<");
    expect(h).toContain(">매주 묶음(6)<");
    expect(h).toContain(">매달 묶음(10)<");
    expect(h).toContain('data-collect-bundle="day" data-collect-steps="journal,trial_balance,plan,');
  });
  it("엑셀로 올린 자료처럼 확장 밖 자료는 받기 단추 없이 뒤에", () => {
    const extra = { ...s, source: "old_csv", label: "예전 인트라넷 프로젝트(CSV)" };
    const h = renderSources([extra], Date.parse("2026-12-08T03:00:00Z"));
    const row = h.split("<tr").find((r) => r.includes("예전 인트라넷 프로젝트(CSV)"))!;
    expect(row).not.toContain("data-collect-steps");
    expect(h.indexOf("예전 인트라넷")).toBeGreaterThan(h.indexOf("거래처별초기이월"));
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
    expect(renderIntegrity(r)).toContain("오류 2 · 미확인 1");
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

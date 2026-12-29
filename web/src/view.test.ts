import { describe, it, expect } from "vitest";
import { renderOverview, ALL_SOURCES } from "./view";
import { MOVED_SOURCES } from "./collectPlan";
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
    for (const [k, label] of Object.entries(ALL_SOURCES)) if (!MOVED_SOURCES.has(k)) expect(html).toContain(label);
    expect(html.match(/아직 없음/g)?.length).toBe(Object.keys(ALL_SOURCES).length - MOVED_SOURCES.size - 1);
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

import { homeFigures } from "./view";
describe("현황 맨 위 숫자 줄", () => {
  it("모은 자료 수는 자료별 항목과 같다(정해 둔 자료 밖에 올린 자료 포함)", () => {
    const extra = { ...s, source: "그밖에_올린_자료", label: "그 밖" };
    const f = homeFigures([s, extra], null);
    const h = renderOverview([s, extra]);
    expect([h.match(/<details/g)!.length, h.match(/class="src-cols/g)!.length]).toEqual([f.have, f.total]);
  });
});

import { statusHtml, STATUS, stopNote } from "./view";
// 사용자 2026-12-28 「맨 위에 자료에 설명은 한줄로 하게 해」: 쪽 제목 옆 글은 짧은 한 줄, 까닭·덧붙임은 따로(마우스를 올리면·휴대폰).
describe("자료 제목 옆 상태 글은 한 줄", () => {
  const err = "응답 없음", all = [STATUS.linked, STATUS.comparing, STATUS.merged, STATUS.compareFailed(err), STATUS.uploadsFailed(err), STATUS.extFailed(err, true), STATUS.extFailed(err, false), STATUS.oneNeedsNew(""), STATUS.noExt, STATUS.noLink(err), STATUS.oldExt, STATUS.notStarted(), STATUS.notStarted(err), STATUS.viewOnly("12월 28일 17:58"), STATUS.viewFailed(err)];
  it("보이는 글은 60자를 넘지 않고 줄을 나누지 않는다", () => {
    expect(all.filter((x) => x.line.length > 60 || /\n|<br/.test(x.line)).map((x) => x.line)).toEqual([]);
    const h = statusHtml(STATUS.viewOnly("12월 28일 17:58"));
    expect(h).not.toMatch(/class="say"|<br/);
    expect(h).toContain("읽기 전용 보기");
  });
  it("까닭과 덧붙임은 버리지 않고 따로 둔다(글자는 HTML 로 읽히지 않게)", () => {
    expect(statusHtml(STATUS.compareFailed("<b>"))).toMatch(/<span class="st-more"> .*까닭: &lt;b&gt;/);
    expect(statusHtml(STATUS.linked)).toBe("확장 연결됨");
  });
});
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
    const f = homeFigures([sum("wehago_journal", "2026-12-10T01:00:00Z"), sum("wehago_plan", "2026-12-08T01:00:00Z"), sum("intranet_payments", "2026-12-10T03:00:00Z"), sum("wehago_card", "2026-12-11T00:00:00Z")], null);
    expect(f.lastAt).toBe("2026-12-11T00:00:00Z");
    expect(f.coreAt).toBe("2026-12-08T01:00:00Z");
    expect(f.core.map((c) => c.label)).toEqual(["분개장", "자금계획", "지급요청서"]);
    expect(f.core[1].at).toBe("2026-12-08T01:00:00Z");
  });
  it("핵심 자료가 하나도 없으면 가장 최근 시각", () => {
    const f = homeFigures([sum("wehago_card", "2026-12-11T00:00:00Z")], null);
    expect(f.coreAt).toBe("2026-12-11T00:00:00Z");
    expect(f.core.every((c) => c.at === "")).toBe(true);
  });
});

describe("따로 받지 않는 자료(문제 분석 8-19)", () => {
  it("해가 바뀔 때 옮겨 두는 자리는 있을 때만 센다", () => {
    const one = (source: string): Summary => ({ ...s, source });
    const kinds = Object.keys(ALL_SOURCES), moved = [...MOVED_SOURCES];
    const now = homeFigures(kinds.filter((k) => !moved.includes(k)).map(one), null);
    expect([now.have, now.total]).toEqual([kinds.length - 3, kinds.length - 3]);
    const later = homeFigures(kinds.filter((k) => k !== "wehago_opening_trade").map(one), null);
    expect([later.have, later.total]).toEqual([kinds.length - 1, kinds.length - 1]);
  });
});

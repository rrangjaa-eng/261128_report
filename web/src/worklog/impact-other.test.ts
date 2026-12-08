import { describe, expect, it } from "vitest";
import { emptyWorklog, entryProblems, impactName, type Worklog } from "./model";
import { impactTag, newReport } from "./draft";
import { reportHtml } from "./paper";

// 「기타」 효과 직접 입력(사용자 2026-12-02). 테스트용 가상 자료.
const t = "2099-01-05T01:00:00Z";
const wl: Worklog = { ...emptyWorklog(), entries: [
  { id: "e1", kind: "이슈", date: "2099-01-05", area: "자금·지급", text: "거래처 문의 대응", qty: [], caseId: null, createdAt: t, updatedAt: t,
    detail: { result: "재거래 약속", resultDate: "2099-01-05", impact: { type: "기타", other: "거래처 신뢰 회복" } } },
] };
describe("효과 「기타」 직접 입력", () => {
  it("보이는 이름은 직접 적은 글", () => {
    expect(impactName({ type: "기타", other: "거래처 신뢰 회복" })).toBe("거래처 신뢰 회복");
    expect(impactName({ type: "기타", other: "[a] · b" })).toBe("a, b");
    expect(impactName({ type: "돈을 지킴" })).toBe("오지급 방지");
    expect(impactTag({ type: "기타", other: "거래처 신뢰 회복" })).toBe("[기타: 거래처 신뢰 회복] ");
  });
  it("비우면 적으라고 알림", () => {
    const e = { ...wl.entries[0]!, detail: { ...wl.entries[0]!.detail, impact: { type: "기타" as const } } };
    expect(entryProblems(e).join()).toContain("「기타」 효과를 직접 입력하세요");
    expect(entryProblems(wl.entries[0]!).join()).not.toContain("「기타」");
  });
  it("업무 보고 주요 성과 「구분」에 직접 적은 글이 나옴", () => {
    const h = reportHtml(newReport(wl, "week", "2099-01-05", "r1", t), wl, "2099-01-07");
    expect(h).toContain('<td data-l="구분">거래처 신뢰 회복</td>');
    expect(h).not.toContain("기타: ");
  });
});

import { dayFlow, flowHtml } from "./flow";
describe("하루 흐름 「처리」 줄: 따로 지우기 단추 없음, 「안 씀」이면 빠짐(사용자 2026-12-08)", () => {
  const ev = { id: "v1", type: "보고 인쇄", date: "2099-01-05", at: "2099-01-05T01:00:00Z", label: "대표 보고 인쇄" } as never;
  it("지우기 단추가 없고, 안 씀(예전 지운 것 포함)은 빠짐", () => {
    const w: Worklog = { ...emptyWorklog(), events: [ev] };
    expect(dayFlow(w, null, "2099-01-05").items.some((x) => x.kind === "처리")).toBe(true);
    expect(flowHtml(w, null, "2099-01-05", "2099-01-05")).not.toContain("data-evdel");
    expect(dayFlow({ ...w, dismissed: ["v1"] }, null, "2099-01-05").items.some((x) => x.kind === "처리")).toBe(false);
  });
});

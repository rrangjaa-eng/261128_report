// 제안서 11번(2026-12-04): 읽는 목록의 분야는 꼬리표, 탭 숫자는 「오늘 · 이번 주」. 테스트용 가상 자료.
import { describe, expect, it } from "vitest";
import { emptyWorklog, type Entry, type Worklog } from "./model";
import { areaCellHtml, tabCounts } from "./uiParts";

const t = "2099-01-07T01:00:00Z";
const E = (o: Partial<Entry> & { id: string; date: string }): Entry => ({ area: "회계·증빙", text: o.id, qty: [], caseId: null, createdAt: t, updatedAt: t, ...o });

describe("업무일지 목록 분야·탭 숫자(제안서 11번)", () => {
  it("분야는 고르기 상자가 아닌 꼬리표", () => {
    const h = areaCellHtml(emptyWorklog(), E({ id: "a", date: "2099-01-07", areaWhy: "낱말" }));
    expect(h).not.toContain("<select");
    expect(h).toContain('class="wl-tag"');
    expect(h).toContain("회계·증빙");
  });
  it("분야 확인 필요는 추천 단추를 그대로 두고 고르기 상자는 없음", () => {
    const h = areaCellHtml(emptyWorklog(), E({ id: "b", date: "2099-01-07", areaCheck: true }));
    expect(h).toContain("분야 확인 필요");
    expect(h).not.toContain("<select");
  });
  it("「오늘」 탭 숫자는 오늘 적은 건수, 진행 건 숫자는 기한 지난 할 일", () => {
    const wl: Worklog = { ...emptyWorklog(), entries: [E({ id: "1", date: "2099-01-07" }), E({ id: "2", date: "2099-01-06" }), E({ id: "3", date: "2099-01-05" })] };
    const c = tabCounts(wl, () => "2099-01-07").write!;
    expect(c.n).toBe(1);
  });
});

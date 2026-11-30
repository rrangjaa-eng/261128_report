import { describe, expect, it } from "vitest";
import { emptyWorklog, type Worklog } from "./model";
import { confirm, newReport } from "./draft";
import { buildHtml, reportHtml } from "./paper";

const t = "2099-01-05T01:00:00Z"; // 테스트용 가상 자료
const wl: Worklog = { ...emptyWorklog(), entries: [
  { id: "e1", kind: "이슈", date: "2099-01-05", area: "자금·출납", text: "중복 지급 요청 발견", qty: [], caseId: null, createdAt: t, updatedAt: t,
    detail: { result: "지급 전 취소", resultDate: "2099-01-05", evidence: [{ label: "메일", url: "https://mail.example/secret" }] } },
  { id: "e2", date: "2099-01-06", area: "회계·마감", text: "전표 검토", qty: [{ item: "전표", amount: 100, unit: "건" }], caseId: null, createdAt: t, updatedAt: t },
] };
describe("업무 성과 보고 문서(테스트 자료)", () => {
  it("성과가 요지 첫 줄, 초안 표시, 증빙 주소는 안 나감", () => {
    const r = newReport(wl, "week", "2099-01-05", "r1", t);
    const h = reportHtml(r, wl, "2099-01-07");
    expect(h).toContain("초안");
    expect(h.indexOf("확인된 성과")).toBeLessThan(h.indexOf("지킨 것"));
    expect(h.indexOf("지킨 것")).toBeLessThan(h.indexOf("대표께 필요한 것"));
    expect(h).toContain("전표 100건");
    expect(h).not.toContain("mail.example");
  });
  it("확정본은 얼린 문서 그대로", () => {
    const r = newReport(wl, "month", "2099-01-05", "r2", t);
    const c = confirm(r, buildHtml(r, wl, "2099-02-01", false), t);
    const changed = { ...wl, entries: [...wl.entries, { ...wl.entries[1]!, id: "e3" }] };
    expect(reportHtml(c, changed, "2099-02-02")).toBe(c.confirmed!.html);
    expect(c.confirmed!.html).not.toContain("wl-draft");
  });
  it("빈 기간도 보고서가 된다", () => {
    const r = newReport(wl, "week", "2099-03-02", "r3", t);
    expect(reportHtml(r, wl, "2099-03-03")).toContain("이 기간 기록 없음");
  });
});

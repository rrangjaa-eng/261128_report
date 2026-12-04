import { describe, expect, it } from "vitest";
import { emptyWorklog } from "./model";
import { approvalDates, payReviewCount, payReviewsFrom, recordPayApprovals } from "./payreview";
import { mergeWorklog } from "./store";

// 테스트용 가상 자료
const row = (no: string, reg: string, st = "수락완료", del = "") => ({ 번호: no, 등록일: `${reg} 10:00:00`, 관리팀승인: st, 삭제: del });
describe("지급요청 승인 확인일(사용자 2026-12-01 「승인 확인한 날로 세기」)", () => {
  it("처음 기록은 등록일, 그 뒤 새로 수락완료가 된 번호는 수집한 날로 센다", () => {
    const p1 = payReviewsFrom([row("1", "2099-01-02"), row("2", "2099-01-03", "대기"), row("3", "2099-01-03", "승인", "Y")] as never);
    let wl = recordPayApprovals(emptyWorklog(), p1, "2099-01-04");
    expect(wl.payApproved).toEqual({ "1": "2099-01-02" });
    const p2 = payReviewsFrom([row("1", "2099-01-02"), row("2", "2099-01-03")] as never);
    wl = recordPayApprovals(wl, p2, "2099-01-06");
    expect(wl.payApproved).toEqual({ "1": "2099-01-02", "2": "2099-01-06" });
    expect(recordPayApprovals(wl, p2, "2099-01-07")).toBe(wl);
    expect(approvalDates(p2, wl.payApproved)).toEqual(["2099-01-02", "2099-01-06"]);
    expect(payReviewCount(p2, "2099-01-05", "2099-01-11", wl.payApproved)).toBe(1);   // 등록은 지난주, 승인 확인은 이번 주
    expect(payReviewCount(p2, "2099-01-05", "2099-01-11")).toBe(0);                     // 예전 기준(등록일)
  });
  it("관리팀 칸 「반려」(단추 글자, 삭제 칸 Y)는 관리팀 승인으로 센다. 「승인」은 아직 안 함(2026-12-04)", () => {
    const p = payReviewsFrom([row("1", "2099-01-02", "반려", "Y"), row("2", "2099-01-03", "승인", "Y")] as never);
    expect(p.regs).toEqual({ "1": "2099-01-02" });
  });
  it("합칠 때 먼저 확인한 날이 이김", () => {
    const a = { ...emptyWorklog(), payApproved: { "2": "2099-01-06" } }, b = { ...emptyWorklog(), payApproved: { "2": "2099-01-05", "9": "2099-01-07" } };
    expect(mergeWorklog(a, b).payApproved).toEqual({ "2": "2099-01-05", "9": "2099-01-07" });
  });
});

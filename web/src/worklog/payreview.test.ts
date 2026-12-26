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
    expect(wl.payApproved).toEqual({ n1: "2099-01-02" });
    const p2 = payReviewsFrom([row("1", "2099-01-02"), row("2", "2099-01-03")] as never);
    wl = recordPayApprovals(wl, p2, "2099-01-06");
    expect(wl.payApproved).toEqual({ n1: "2099-01-02", n2: "2099-01-06" });
    expect(recordPayApprovals(wl, p2, "2099-01-07")).toBe(wl);
    expect(approvalDates(p2, wl.payApproved)).toEqual(["2099-01-02", "2099-01-06"]);
    expect(payReviewCount(p2, "2099-01-05", "2099-01-11", wl.payApproved)).toBe(1);   // 등록은 지난주, 승인 확인은 이번 주
    expect(payReviewCount(p2, "2099-01-05", "2099-01-11")).toBe(0);                     // 예전 기준(등록일)
  });
  it("관리팀 칸 「반려」(단추 글자, 삭제 칸 Y)는 관리팀 승인으로 센다. 「승인」은 아직 안 함(2026-12-04)", () => {
    const p = payReviewsFrom([row("1", "2099-01-02", "반려", "Y"), row("2", "2099-01-03", "승인", "Y")] as never);
    expect(p.regs).toEqual({ n1: "2099-01-02" });
  });
  it("합칠 때 먼저 확인한 날이 이김", () => {
    const a = { ...emptyWorklog(), payApproved: { "2": "2099-01-06" } }, b = { ...emptyWorklog(), payApproved: { "2": "2099-01-05", "9": "2099-01-07" } };
    expect(mergeWorklog(a, b).payApproved).toEqual({ "2": "2099-01-05", "9": "2099-01-07" });
  });
  it("요청은 quo_num 으로 센다: 목록 번호가 바뀌어도 다시 세지 않고, 예전에 번호로 남긴 날은 한 번 옮긴다(2026-12-17)", () => {
    const q = (no: string, quo: string, reg: string) => ({ ...row(no, reg), quo_num: quo, 목록연도: "2026" });
    const old = { ...emptyWorklog(), payApproved: { "5": "2026-12-01", "6": "2026-12-02", "77": "2026-11-01" } };
    const p = payReviewsFrom([q("5", "4836", "2026-11-30"), q("6", "4900", "2026-11-30"), q("7", "4950", "2026-12-10")] as never);
    const wl = recordPayApprovals(old, p, "2026-12-17");
    // 5·6번은 옮기고, 7번(새로 승인)은 오늘, 지금 목록에 없는 77번은 그대로 둔다.
    expect(wl.payApproved).toEqual({ q4836: "2026-12-01", q4900: "2026-12-02", q4950: "2026-12-17", "77": "2026-11-01" });
    // 번호가 바뀌어도(5→4) 같은 요청은 다시 세지 않는다.
    const p2 = payReviewsFrom([q("4", "4836", "2026-11-30"), q("5", "4900", "2026-11-30"), q("6", "4950", "2026-12-10")] as never);
    expect(recordPayApprovals(wl, p2, "2026-12-18")).toBe(wl);
  });
  it("요청마다 그 해 목록을 받은 날로 남긴다(내년 목록을 어제 받고 올해 목록을 오늘 받은 때)", () => {
    const y = (no: string, year: string) => ({ 번호: no, quo_num: `9${no}`, 등록일: "2099-01-02 10:00:00", 관리팀승인: "수락완료", 사장님승인: "수락완료", 삭제: "", 목록연도: year });
    const p = payReviewsFrom([y("1", "2099"), y("2", "2100")] as never, null, { "2099": "2099-01-06T01:00:00.000Z", "2100": "2099-01-04T16:00:00.000Z" });
    const [a, b] = Object.keys(p.regs!), wl = recordPayApprovals({ ...emptyWorklog(), payApproved: {}, paidSeen: {} }, p, "2099-01-06");
    expect([a, b].map((k) => [wl.payApproved![k!], wl.paidSeen![k!]])).toEqual([["2099-01-06", "2099-01-06"], ["2099-01-05", "2099-01-05"]]);
  });
});

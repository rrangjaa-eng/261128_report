import { describe, it, expect } from "vitest";
import { isProjectApproved, isPaidApproval, isCeoRejected, payStage, oddPayApproval } from "./approval";

describe("승인 판단 한 곳", () => {
  it("프로젝트 승인 칸: '승인…'만 승인", () => {
    expect(isProjectApproved("승인완료")).toBe(true);
    expect(isProjectApproved(" 승인완료(예전 인트라넷)")).toBe(true);
    expect(isProjectApproved("미승인")).toBe(false);
    expect(isProjectApproved("")).toBe(false);
    expect(isProjectApproved(undefined)).toBe(false);
  });
  it("지급요청 대표 칸", () => {
    expect(isPaidApproval({ 사장님승인: "수락완료" })).toBe(true);
    expect(isCeoRejected({ 사장님승인: " 반려 " })).toBe(true);
    expect(isPaidApproval({ 사장님승인: "미승인" })).toBe(false);
  });
  it("관리팀 칸은 단추 글자: 반려·수락완료 = 승인함, 승인·빈칸 = 승인 전", () => {
    expect(payStage({ 사장님승인: "수락완료", 관리팀승인: "승인" })).toBe("승인 끝남");
    expect(payStage({ 사장님승인: "미승인", 관리팀승인: "반려" })).toBe("관리팀 승인함");
    expect(payStage({ 사장님승인: "미승인", 관리팀승인: "승인" })).toBe("관리팀 승인 전");
    expect(payStage({ 사장님승인: "미승인", 관리팀승인: "미승인" })).toBe("모름");
  });
  it("처음 보는 글자 점검은 결재 단계가 모르는 글자와 같은 표로 정한다", () => {
    // 결재 단계가 「모름」이면 점검에도 반드시 나온다(예전엔 관리팀 「미승인」이 모름인데 점검엔 안 나왔음).
    expect(oddPayApproval({ 사장님승인: "미승인", 관리팀승인: "미승인" })).toEqual(["미승인"]);
    expect(oddPayApproval({ 사장님승인: "수락요청중", 관리팀승인: "승인" })).toEqual(["수락요청중"]);
    expect(oddPayApproval({ 사장님승인: "미승인", 관리팀승인: "반려" })).toEqual([]);
    expect(oddPayApproval({ 사장님승인: "", 관리팀승인: "" })).toEqual([]);
  });
});

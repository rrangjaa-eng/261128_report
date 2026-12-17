import { describe, expect, it } from "vitest";
import { dropTotalRows, listNo } from "./listgaps";
import { sameYearList } from "./parts";

// 확장과 화면이 같은 함수(중복 계산 묶음 11). 손으로 만든 값.
describe("인트라넷 목록 줄 번호·합계 줄", () => {
  it("번호는 1부터의 정수만: 합계가 0원이면 합계 줄 번호 칸이 0", () => {
    expect(listNo({ 번호: "0" })).toBe(null);
    expect(listNo({ 번호: "1,234" })).toBe(null);
    expect(listNo({ 번호: " 12 " })).toBe(12);
    expect(listNo(undefined)).toBe(null);
    expect(dropTotalRows([{ 번호: "0" }, { 번호: "1", pro_num: "9" }])).toEqual([{ 번호: "1", pro_num: "9" }]);
  });
  it("다른 해 목록이 올해 목록과 같은 줄뿐인지(합계 줄 빼고 열쇠로)", () => {
    const base = [{ 번호: "0" }, { 번호: "2", pro_num: "5" }, { 번호: "1", pro_num: "6" }];
    expect(sameYearList([{ 번호: "0" }, { 번호: "1", pro_num: "5" }], base, "project")).toBe(true);
    expect(sameYearList([{ 번호: "0" }], base, "project")).toBe(false);
    // 고유번호를 못 읽은 지급요청 목록: 번호 1..k 가 올해 1..M 안에 들어도 같은 목록이 아니다(리뷰 지적).
    expect(sameYearList([{ 번호: "1", quo_num: "" }], [{ 번호: "2", quo_num: "" }, { 번호: "1", quo_num: "" }], "payment")).toBe(false);
    expect(sameYearList([{ 번호: "0" }], [{ 번호: "0" }], "project")).toBe(false);
  });
});

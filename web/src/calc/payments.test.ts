import { describe, it, expect } from "vitest";
import { payProject } from "./payments";

const projects = [{ code: "P1", proNum: "101" }, { code: "P2", proNum: "102" }];

describe("payProject: 지급 요청 → 프로젝트 코드", () => {
  it("pro_num 으로 찾은 프로젝트 코드가 먼저", () => {
    expect(payProject({ pro_num: "102", 행사명: "" }, projects)).toEqual({ code: "P2", conflict: false });
    expect(payProject({ pro_num: "101", 행사명: "[P1]a" }, projects)).toEqual({ code: "P1", conflict: false });
  });
  it("pro_num 이 없거나 목록에 없으면 행사명 [코드]", () => {
    expect(payProject({ 행사명: "[P9]a" }, projects)).toEqual({ code: "P9", conflict: false });
    expect(payProject({ pro_num: "999", 행사명: "[P9]a" }, projects)).toEqual({ code: "P9", conflict: false });
  });
  it("pro_num 프로젝트와 행사명 [코드]가 다르면 코드 없음 + 확인 필요", () => {
    expect(payProject({ pro_num: "101", 행사명: "[P2]a" }, projects)).toEqual({ code: null, conflict: true });
  });
});

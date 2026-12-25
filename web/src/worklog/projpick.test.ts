import { describe, it, expect } from "vitest";
import { findProjects, projectValue, recentProjects } from "./projpick";

const ps = [
  { id: "26120", name: "가나 행사", client: "다라상사", team: "기획1팀" },
  { id: "26111", name: "마바 박람회", client: "가나상사", team: "기획2팀" },
  { id: "25998", name: "사아 송년회", client: "자차", team: "기획1팀" },
  { id: "12611", name: "옛 행사", client: "", team: "" },
];

describe("업무일지 관련 프로젝트 찾기", () => {
  it("번호·이름·거래처·팀 어디에 있든 찾는다", () => {
    expect(findProjects(ps, "박람").map((p) => p.id)).toEqual(["26111"]);
    expect(findProjects(ps, "다라").map((p) => p.id)).toEqual(["26120"]);
    expect(findProjects(ps, "기획1").map((p) => p.id)).toEqual(["26120", "25998"]);
  });
  it("띄어 쓴 말은 모두 들어 있어야 한다", () => {
    expect(findProjects(ps, "기획1 송년").map((p) => p.id)).toEqual(["25998"]);
  });
  it("번호가 친 글자로 시작하는 것을 먼저, 나머지는 원래 순서", () => {
    expect(findProjects(ps, "2611").map((p) => p.id)).toEqual(["26111", "12611"]);
    expect(findProjects(ps, "611").map((p) => p.id)).toEqual(["26111", "12611"]);
  });
  it("대소문자·앞뒤 빈칸은 따지지 않고, 빈 말이면 모두", () => {
    expect(findProjects([{ id: "A1", name: "Expo", client: "", team: "" }], "  expo ").length).toBe(1);
    expect(findProjects(ps, "").length).toBe(4);
  });
  it("보이는 개수를 줄일 수 있다", () => {
    expect(findProjects(ps, "", 2).length).toBe(2);
  });
});

describe("최근 쓴 프로젝트", () => {
  it("최근 날짜의 일지부터, 같은 프로젝트는 한 번, 목록에 없는 번호도 남긴다", () => {
    const entries = [
      { date: "2026-12-01", project: "26111", createdAt: "a" },
      { date: "2026-12-03", project: "26120", createdAt: "b" },
      { date: "2026-12-02", project: "26111", createdAt: "c" },
      { date: "2026-12-04" },
      { date: "2026-11-30", project: "99999", createdAt: "d" },
    ];
    expect(recentProjects(entries, ps, 5).map((p) => p.id)).toEqual(["26120", "26111", "99999"]);
    expect(recentProjects(entries, ps, 1).map((p) => p.id)).toEqual(["26120"]);
  });
  it("찾는 글자만 치고 고르지 않으면 전 프로젝트를 지키고, 칸을 비워야 지운다", () => {
    expect([projectValue("", "없는 이름", "26001"), projectValue("", " ", "26001"), projectValue("26002", "26002 행사", "26001")]).toEqual(["26001", "", "26002"]);
  });
});

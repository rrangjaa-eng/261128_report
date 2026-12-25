import { describe, expect, it } from "vitest";
import { readLine } from "./oneline";

const T = "2026-12-28";   // 월요일
const ps = [
  { id: "1203", name: "고객 초청 행사", client: "하늘전자", team: "1팀" },
  { id: "1210", name: "고객 초청 행사 앙코르", client: "하늘전자", team: "1팀" },
  { id: "1300", name: "시승", client: "별빛자동차", team: "2팀" },
  { id: "1301", name: "시승", client: "나루무역", team: "2팀" },
];
const due = (s: string, today = T) => readLine(s, today, ps).due;

describe("한 줄에서 기한 읽기", () => {
  it("「까지」가 붙은 말만 기한으로 읽고 글에서 뺀다", () => {
    expect(readLine("내일까지 온빛조명 계산서 받기", T, ps)).toEqual({ text: "온빛조명 계산서 받기", due: "2026-12-29" });
    expect(readLine("온빛조명 계산서 금요일까지 받기", "2026-12-21", ps).text).toBe("온빛조명 계산서 받기");
    expect(readLine("1월 전표 정리", T, ps)).toEqual({ text: "1월 전표 정리" });
    expect(readLine("내일 회의 자료 준비", T, ps)).toEqual({ text: "내일 회의 자료 준비" });
  });
  it("오늘·모레·요일·이번 주·다음 주·날짜", () => {
    expect(due("오늘까지 회신")).toBe("2026-12-28");
    expect(due("모레까지 회신")).toBe("2026-12-30");
    expect(due("수요일까지 회신")).toBe("2026-12-30");
    expect(due("월요일까지 회신")).toBe("2026-12-28");
    expect(due("일요일까지 회신", "2026-12-30")).toBe("2027-01-03");
    expect(due("다음 주 화요일까지 회신")).toBe("2027-01-05");
    expect(due("1월 8일까지 신고")).toBe("2027-01-08");   // 지난 달은 다음 해
    expect(due("12/30까지 신고")).toBe("2026-12-30");
    expect(due("2027-02-10까지 신고")).toBe("2027-02-10");
  });
  it("이번 주·다음 주는 기한 칩과 같은 날(공휴일이면 그 전 영업일)", () => {
    expect(due("이번 주까지 회신")).toBe("2026-12-31");
    expect(due("다음 주까지 회신")).toBe("2027-01-08");
  });
  it("없는 날짜는 읽지 않고 글도 그대로", () => {
    expect(readLine("2월 30일까지 신고", T, ps)).toEqual({ text: "2월 30일까지 신고" });
  });
  it("기한 말만 있으면 할 일이 비지 않게 글을 그대로 둔다", () => {
    expect(readLine("내일까지", T, ps)).toEqual({ text: "내일까지" });
  });
});

describe("한 줄에서 프로젝트 읽기", () => {
  it("이름이 글에 들어 있으면 잇고, 겹치면 긴 이름", () => {
    expect(readLine("고객 초청 행사 잔금 요청", T, ps).project).toBe("1203");
    expect(readLine("고객초청행사 앙코르 잔금 요청", T, ps).project).toBe("1210");
  });
  it("같은 이름이 둘이면 잇지 않는다(엉뚱한 프로젝트를 적지 않게)", () => {
    expect(readLine("시승 견적 회신", T, ps).project).toBeUndefined();
  });
  it("번호는 따로 떨어져 있거나 #이 붙었을 때만", () => {
    expect(readLine("#1300 견적 회신", T, ps).project).toBe("1300");
    expect(readLine("전표 1300건 입력", T, ps).project).toBeUndefined();
    expect(readLine("1300 견적 회신", T, ps).project).toBeUndefined();
  });
});

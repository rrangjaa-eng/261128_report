import { expect, it } from "vitest";
import { josaRo, str } from "./str";

it("자료 칸은 앞뒤 공백만 떼고 숫자 0과 코드 앞의 0은 유지한다", () => {
  expect([null, undefined, "   ", " 001 A ", 0, false].map(str)).toEqual(["", "", "", "001 A", "0", "false"]);
});

it("이름 뒤 「으로·로」: 받침이 있으면 으로, 없거나 ㄹ이면 로(「현황으로」·「할 일로」)", () => {
  expect(["현황", "할 일", "지급 요청", "자료"].map(josaRo)).toEqual(["으로", "로", "으로", "로"]);
});

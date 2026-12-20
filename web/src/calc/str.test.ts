import { expect, it } from "vitest";
import { str } from "./str";

it("자료 칸은 앞뒤 공백만 떼고 숫자 0과 코드 앞의 0은 유지한다", () => {
  expect([null, undefined, "   ", " 001 A ", 0, false].map(str)).toEqual(["", "", "", "001 A", "0", "false"]);
});

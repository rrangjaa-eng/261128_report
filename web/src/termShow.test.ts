import { describe, expect, it } from "vitest";
import { termShow } from "./termShow";
describe("termShow", () => {
  it("상태 키를 업무 용어로 보인다", () => {
    expect(termShow("낼 것")).toBe("납부 예정");
    expect(termShow("냄")).toBe("납부 완료");
    expect(termShow("쌓음")).toBe("설정");
    expect(termShow("승인 끝남")).toBe("승인 완료");
  });
  it("표에 없는 글자는 그대로", () => expect(termShow("확인 필요")).toBe("확인 필요"));
});

import { describe, expect, it } from "vitest";
import { adviceKind } from "./today";

describe("그 밖의 할 일 줄", () => {
  it("확인할 것의 ref로 종류를 정한다", () => {
    expect(adviceKind("ar-x").kind).toBe("미수");
    expect(adviceKind("fw-low").kind).toBe("자금");
    expect(adviceKind("o-check").kind).toBe("점검");
    expect(adviceKind("chk-장부-합계").act).toBe("해당 행 보기");
    expect(adviceKind("proj-26014").kind).toBe("손익·프로젝트");
  });
});

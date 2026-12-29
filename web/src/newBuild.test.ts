import { describe, expect, it } from "vitest";
import { isNewer } from "./newBuild";
describe("켜 둔 창보다 새 판이 올라갔는지", () => {
  it("서버의 판과 이 창의 판이 다르면 새 판", () => { expect(isNewer("/assets/index-AAAA1111.js", "/assets/index-BBBB2222.js")).toBe(true); });
  it("같거나, 어느 한쪽을 모르면 알리지 않는다", () => {
    expect(isNewer("/assets/index-AAAA1111.js", "/assets/index-AAAA1111.js")).toBe(false);
    expect(isNewer("/assets/index-AAAA1111.js", "")).toBe(false);
    expect(isNewer("", "/assets/index-AAAA1111.js")).toBe(false);
    expect(isNewer("/assets/index-AAAA1111.js", undefined)).toBe(false);
  });
});

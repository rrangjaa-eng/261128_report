import { describe, expect, it } from "vitest";
import { chkRedrawOn } from "./ownPage";

// 점검 탭: 오른쪽 건별 칸 안의 체크(고르기·모두 고르기)는 오른쪽 칸을 다시 그리게 하지 않는다(다시 그리면 체크가 풀림).
const node = (inside: string[]) => ({ closest: (sel: string) => (inside.includes(sel) ? {} : null) }) as unknown as Element;
describe("점검 오른쪽 칸 다시 그리기", () => {
  it("목록의 거르기·찾기 칸은 다시 그린다", () => expect(chkRedrawOn(node([".chk-md"]))).toBe(true));
  it("오른쪽 칸 안의 체크는 다시 그리지 않는다", () => expect(chkRedrawOn(node([".chk-md", ".chk-detail"]))).toBe(false));
  it("점검 밖의 입력은 다시 그리지 않는다", () => { expect(chkRedrawOn(node([]))).toBe(false); expect(chkRedrawOn(null)).toBe(false); });
});

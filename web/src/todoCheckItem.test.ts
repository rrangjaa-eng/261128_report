// 점검 줄 → 할 일 한 줄(homeJudge.ts checkItem): 걸린 금액·근거·줄 이름.
import { describe, expect, it } from "vitest";
import { checkItem, uniqueIds } from "./homeJudge";
import type { Check } from "./report/model";

const c = (over: Partial<Check> = {}): Check => ({ status: "warn", title: "점검", detail: "첫 줄\n둘째 줄", ...over }) as Check;
const of = (r: Record<string, unknown>, over: Partial<Check> = {}) => checkItem(c(over), { ...r, _seen: "k", _sig: "s" } as never, "seen", new Set());

describe("점검 줄로 만든 할 일", () => {
  it("걸린 금액: 차이가 있으면 차이, 없으면 첫 금액 칸. 모르면 빈칸", () => {
    expect(of({ "금액(원)": 100 }).amt).toBe(100);
    expect(of({ "자금계획에 없는 금액(원)": 300 }).amt).toBe(300);
    expect(of({ "마이너스 금액(원)": -40 }).amt).toBe(40);
    expect(of({ "견적(원)": 70 }).amt).toBe(70);
    expect(of({ "요청서 금액(원)": 100, "원장 금액(원)": 90, "차이(원)": -10 }).amt).toBe(10);
    expect(of({ 거래처: "가", "후보 수": 3 }).amt).toBeUndefined();
    expect(of({ "견적(원)": "모름" }).amt).toBeUndefined();
  });
  it("점검 전체 한 줄은 펴면 까닭 전문", () => {
    expect(of({ 내용: "이 점검 전체" }).facts).toEqual([["까닭", "첫 줄"], ["까닭", "둘째 줄"]]);
  });
  it("열쇠가 같은 줄이 둘이어도 줄 이름은 다르다(하나를 누르면 하나만 펴짐)", () => {
    const x = of({ 거래처: "가" });
    expect(uniqueIds([x, x, { ...x, id: "b" }]).map((y) => y.id)).toEqual([x.id, `${x.id}~2`, "b"]);
  });
});

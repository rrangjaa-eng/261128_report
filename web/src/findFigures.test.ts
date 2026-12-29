import { describe, expect, it } from "vitest";
import { figureFindItems } from "./findFigures";
import { findHits } from "./shell";

// 2026-12-04 제안서 13번: 찾기에서 핵심 숫자(법인세·현재 잔액·이번 금요일 출금)를 바로 답한다. 값은 이미 계산한 것을 옮겨 적기만.
const tax = { nowPretax: 1000, yearPretax: 3000, nowPay: 120, yearPay: 450 };
const cash = { opening: 5000, payDate: "2026-12-11", payTotal: 777, low: { date: "2026-12-18", balance: 2100 } };

describe("찾기 핵심 숫자", () => {
  it("법인세·현재 잔액·이번 금요일 출금을 금액과 함께", () => {
    const xs = figureFindItems({ tax, cash });
    expect(xs.map((x) => x.title)).toEqual(["법인세 예상", "현재 잔액", "이번 금요일 출금"]);
    const t = xs[0]!;
    expect(t.ans).toBe("연말 예상 추가 납부 450원");
    expect(t.hash).toBe("#closing/tax");   // 마지막 본 결산 단계가 아니라 법인세 계산표로(2026-12-17)
    expect(t.detail).toEqual([["세전이익(지금까지)", "1,000원"], ["세전이익(연말 예상)", "3,000원"], ["추가 납부(지금까지)", "120원"], ["추가 납부(연말 예상)", "450원"]]);
    expect(xs[1]!.ans).toBe("5,000원");
    expect(xs[1]!.detail).toContainEqual(["가장 적은 날(확정)", "12/18 · 2,100원"]);
    expect(xs[2]!.ans).toBe("12/11 · 777원");
    expect(xs[2]!.hash).toBe("#own/pay");
  });
  it("금액 못 읽은 지급 요청이 있으면 금요일 출금 답에 「금액 모름 N건」", () => {
    const x = figureFindItems({ tax: null, cash: { ...cash, payNote: " · 금액 모름 2건" } })[1]!;
    expect(x.ans).toBe("12/11 · 777원 · 금액 모름 2건");
    expect(x.detail).toContainEqual(["출금 예정 합계", "777원 · 금액 모름 2건"]);
  });
  it("자주 쓰는 다른 말로도 찾는다(세금·잔액·출금·지급)", () => {
    const xs = figureFindItems({ tax, cash });
    expect(findHits(xs, "세금")[0]?.title).toBe("법인세 예상");
    expect(findHits(xs, "잔액")[0]?.title).toBe("현재 잔액");
    expect(findHits(xs, "지급")[0]?.title).toBe("이번 금요일 출금");
  });
  it("자료가 없으면 그 줄은 내지 않고, 모르는 납부액은 「미확인」", () => {
    expect(figureFindItems({ tax: null, cash: null })).toEqual([]);
    expect(figureFindItems({ tax: { ...tax, yearPay: null }, cash: null })[0]!.ans).toBe("연말 예상 추가 납부 미확인");
  });
});

describe("정한 값 찾기", () => {
  it("이름에 없는 질문 속 낱말로도 찾는다", async () => {
    const { findHits } = await import("./shell");
    const items = [{ kind: "정한 값", title: "큰 지출", hash: "#closing/vals/dv_big", more: "내년에 큰 지출 계획이 있나요? 장비 이전 큰지출" }];
    expect(findHits(items, "장비")).toHaveLength(1);
    expect(findHits(items, "큰지출")).toHaveLength(1);
    expect(findHits(items, "없는말")).toHaveLength(0);
  });
});

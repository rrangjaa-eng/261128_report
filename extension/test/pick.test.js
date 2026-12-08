import { describe, it, expect } from "vitest";
import { STEPS, pickSteps } from "../src/auto-lib.js";

describe("항목별 받기(0.11.0): 받을 단계 고르기", () => {
  it("목록이 없으면 전부(예전 「지금 모으기」와 같음)", () => {
    expect(pickSteps(undefined)).toEqual(STEPS);
    expect(pickSteps(null)).toEqual(STEPS);
  });
  it("고른 단계만, 순서는 STEPS 순서(분개장 뒤에 시산표)", () => {
    expect(pickSteps(["trial_balance", "journal"]).map((s) => s.id)).toEqual(["journal", "trial_balance"]);
  });
  it("지급 요청 상세는 목록 다음", () => {
    expect(pickSteps(["intranet_payment_details", "intranet_payments"]).map((s) => s.id)).toEqual(["intranet_payments", "intranet_payment_details"]);
  });
  it("모르는 이름은 버리고, 하나도 안 남으면 빈 목록(전부 받지 않음)", () => {
    expect(pickSteps(["journal", "없는것"]).map((s) => s.id)).toEqual(["journal"]);
    expect(pickSteps(["없는것"])).toEqual([]);
    expect(pickSteps([])).toEqual([]);
  });
});

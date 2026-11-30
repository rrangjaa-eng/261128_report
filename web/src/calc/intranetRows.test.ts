import { describe, it, expect } from "vitest";
import { paymentRow } from "./intranetRows";

describe("paymentRow: 지급 요청 머리글 별칭", () => {
  it("'파트너(페이먼트)' → '파트너'", () => {
    expect(paymentRow({ 번호: "1", "파트너(페이먼트)": "가상업체" })).toMatchObject({ 파트너: "가상업체" });
  });
  it("'파트너'가 이미 있으면 그대로", () => {
    expect(paymentRow({ 파트너: "가", "파트너(페이먼트)": "나" }).파트너).toBe("가");
  });
});

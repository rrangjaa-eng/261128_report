import { describe, it, expect } from "vitest";
import { intranetSourceOf, previewQuery, splitAccount, previewRow, pickDetails } from "../src/lib.js";

describe("인트라넷 지급 요청 상세(가상 자료)", () => {
  it("상세 쪽 주소를 알아본다", () => {
    expect(intranetSourceOf("/preview/paymentwrite")).toBe("intranet_payment_details");
    expect(intranetSourceOf("/payment/index/")).toBe("intranet_payments");
  });
  it("목록 링크에서 보기(cmd=check) 주소만 뽑는다", () => {
    expect(previewQuery("javascript:payment_pop('/preview/paymentwrite?pro_num=12&amp;quo_num=345,346&amp;cmd=check')"))
      .toBe("pro_num=12&quo_num=345,346&cmd=check");
    expect(previewQuery("/preview/paymentwrite?pro_num=12&quo_num=345&cmd=check")).toBe("pro_num=12&quo_num=345&cmd=check");
    expect(previewQuery("/preview/paymentwrite?pro_num=12&quo_num=345&cmd=print")).toBeNull();
    expect(previewQuery("/confirm/del?num=1")).toBeNull();
    expect(previewQuery("")).toBeNull();
  });
  it("계좌는 은행 이름과 끝 4자리만 남긴다", () => {
    expect(splitAccount("가상은행 123-456-789012")).toEqual({ bank: "가상은행", tail: "9012" });
    expect(splitAccount("가상은행 (예금주 가상상사) 1234567890")).toEqual({ bank: "가상은행", tail: "7890" });
    expect(splitAccount("")).toEqual({ bank: "", tail: "" });
    expect(splitAccount("12")).toEqual({ bank: "", tail: "" });      // 4자리가 안 되면 남기지 않음
  });
  it("상세 쪽 값 → 한 줄(계좌 원문은 남기지 않음, 품목·세부사항은 남김)", () => {
    const r = previewRow({
      query: "pro_num=12&quo_num=345&cmd=check",
      inputs: { pro_num: "12", quo_company: "가상상사", pay_money: "1,650,000", pay_date: "2026.11.13", pay_account: "가상은행 000-111-2222", pay_remark: "비밀" },
      cells: ["업체명", "가상상사 (주)", "금액(부가세포함)", "", "프로젝트 명 :", "[26101] 가상 전시 부스"],
      items: [{ 품목: "목공", 단가: "1,500,000" }],
    });
    expect(r).toEqual({ 상세: "pro_num=12&quo_num=345&cmd=check", pro_num: "12", quo_num: "345", 프로젝트: "26101", 프로젝트명: "가상 전시 부스",
      업체명: "가상상사 (주)", 금액: 1650000, 지급희망일: "2026.11.13", 은행: "가상은행", 번호끝4: "2222",
      품목: [{ 품목: "목공", 단가: "1,500,000" }], 세부사항: "비밀" });
    expect(JSON.stringify(r)).not.toContain("000-111");
  });
  it("세부사항: 빈 줄을 빼고 1,000자까지, 주민번호 모양은 가린다", () => {
    const r = previewRow({ query: "q", inputs: { pay_remark: "\n\n  잔금 & 설치\n\n둘째 줄 900101-1234567\n" }, cells: [], items: [] });
    expect(r.세부사항).toBe("잔금 & 설치\n둘째 줄 900101-1******");
    expect(previewRow({ query: "q", inputs: { pay_remark: "가".repeat(1500) }, cells: [], items: [] }).세부사항).toHaveLength(1000);
  });
  it("상세를 읽을 줄: 지급요청일이 기준일 90일 전부터인 것, 링크 있는 것만", () => {
    const rows = [
      { pro_num: "1", quo_num: "10", 지급요청일: "2026.11.20" }, { pro_num: "2", quo_num: "20", 지급요청일: "2026-08-01" },
      { pro_num: "", quo_num: "", 지급요청일: "2026.11.20" }, { pro_num: "3", quo_num: "30,31", 지급요청일: "" },
      { pro_num: "1", quo_num: "10", 지급요청일: "2026.11.21" },
    ];
    expect(pickDetails(rows, "20261130")).toEqual(["pro_num=1&quo_num=10&cmd=check", "pro_num=3&quo_num=30,31&cmd=check"]);   // 날짜 모르면 읽는다, 같은 주소는 한 번
  });
});

// 코덱스 검토 확장 M11(2026-12-16): 지급요청 비고(자유 입력)에 적힌 계좌 모양 숫자는 끝 4자리만 남긴다.
describe("지급요청 비고의 계좌 모양 숫자", () => {
  const row = (remark) => previewRow({ query: "pro_num=1&quo_num=2", inputs: { pay_remark: remark }, cells: [] });
  it.each([
    ["입금 계좌 110-123-456789 로 보내 주세요", "입금 계좌 ****6789 로 보내 주세요"],
    ["가상은행 1002 123 456789", "가상은행 ****6789"],
    ["계좌 12345678901234", "계좌 ****1234"],
    ["계좌 110-123-456789.", "계좌 ****6789."],
    ["계좌 110-123-456789, 확인", "계좌 ****6789, 확인"],
  ])("%s", (a, b) => { expect(row(a).세부사항).toBe(b); });
  it.each([
    "2027 1200000 송금", "500000 300000", "1500000000원 지급", "사업자 123-45-67890", "연락처 010-1234-5678", "02-123-4567",
  ])("계좌가 아닌 숫자는 그대로: %s", (a) => { expect(row(a).세부사항).toBe(a); });
  it("날짜·금액·짧은 번호는 그대로", () => {
    expect(row("2027-03-05 지급, 1,650,000원, 견적 26101").세부사항).toBe("2027-03-05 지급, 1,650,000원, 견적 26101");
  });
});

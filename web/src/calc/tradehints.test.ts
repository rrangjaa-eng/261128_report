// 지급 요청 거래처 연결 후보(계좌 일치). 모두 가짜 자료(가상 이름·가상 계좌).
import { describe, it, expect } from "vitest";
import { tradeHints, hintText, bankMatch } from "./tradehints";

const pay = (no: string, name: string, pro: string, quo: string) => ({ 번호: no, 파트너: name, pro_num: pro, quo_num: quo });
const det = (pro: string, quo: string, bank: string, last4: string) => ({ pro_num: pro, quo_num: quo, 업체명: "아무 이름", 은행: bank, 번호끝4: last4, 금액: 1000, 지급희망일: "2026.12.04" });
const acc = (code: string, bank: string, number: string, extra: Record<string, unknown> = {}) => ({ code, bank, number, name: `계좌이름${code}`, ...extra });

describe("은행 같음은 은행 코드표로만", () => {
  it("표기가 달라도 코드표로 같은 은행이면 같음, 다르면 다름, 코드표에 없으면 모름", () => {
    expect(bankMatch("국민", "KB국민은행")).toBe("same");
    expect(bankMatch("농협", "NH농협")).toBe("same");
    expect(bankMatch("국민", "신한")).toBe("diff");
    expect(bankMatch("가상은행", "가상은행")).toBe("unknown");
    expect(bankMatch("", "국민")).toBe("unknown");
    // 저축은행은 코드가 하나(050)라 코드가 같아도 같은 은행이라 할 수 없다.
    expect(bankMatch("SBI저축은행", "OK저축은행")).toBe("unknown");
    expect(bankMatch("OK 저축은행", "OK저축은행")).toBe("same");
  });
});

describe("tradeHints", () => {
  const payments = [pay("1", "가상상사", "10", "100"), pay("2", "가상상사", "10", "101"), pay("3", "나라기획", "11", "110"), pay("4", "다다", "12", "120")];
  it("(은행, 끝 4자리)가 같은 거래처코드를 후보로, 근거(몇 건 중 몇 건, 요청 번호)와 함께", () => {
    const h = tradeHints([det("10", "100", "국민", "1234"), det("10", "101", "국민", "1234")], payments, [acc("00501", "KB국민은행", "111-22-331234")], new Map([["501", "장부이름"]]));
    expect([...h.keys()]).toEqual(["가상상사"]);
    expect(h.get("가상상사")).toEqual([{ code: "501", name: "장부이름", bank: "KB국민은행", reqBank: "국민", last4: "1234", bankSure: true, multi: false, of: 2, matched: 2, refs: ["1번", "2번"] }]);
    expect(hintText(h.get("가상상사")![0]!)).toBe("장부이름 (501) · KB국민은행 끝 1234 · 요청 상세 2건 중 2건 일치");
  });
  it("계좌번호 원문은 돌려주지 않는다(끝 4자리만)", () => {
    const h = tradeHints([det("10", "100", "국민", "1234")], payments, [acc("501", "국민", "111-22-331234")]);
    expect(JSON.stringify([...h])).not.toContain("33123");
    expect(JSON.stringify([...h])).not.toContain("111");
  });
  it("은행이 코드표로 다르면 후보가 아니다. 끝 4자리가 다르면 후보가 아니다", () => {
    expect(tradeHints([det("10", "100", "국민", "1234")], payments, [acc("501", "신한", "9991234"), acc("502", "국민", "9995678")]).size).toBe(0);
  });
  it("코드표로 은행을 알 수 없으면 「은행 표기 다름」(bankSure=false)으로, 확인된 후보 뒤에", () => {
    const h = tradeHints([det("10", "100", "가상은행", "1234")], payments, [acc("501", "가상은행", "1234"), acc("502", "국민", "001234")]).get("가상상사")!;
    expect(h.map((x) => [x.code, x.bankSure, x.multi])).toEqual([["501", false, true], ["502", false, true]]);
    expect(hintText(h[0]!)).toContain("은행 표기 다름");
    const h2 = tradeHints([det("10", "100", "국민", "1234")], payments, [acc("501", "가상은행", "1234"), acc("502", "국민", "001234")]).get("가상상사")!;
    expect(h2.map((x) => [x.code, x.bankSure])).toEqual([["502", true], ["501", false]]);
  });
  it("같은 (은행, 끝 4자리)에 거래처코드가 여럿이면 모두 후보, 「여러 곳」", () => {
    const h = tradeHints([det("11", "110", "우리", "4321")], payments, [acc("7", "우리은행", "1-4321"), acc("8", "우리", "2-4321")]).get("나라기획")!;
    expect(h.map((x) => [x.code, x.multi])).toEqual([["7", true], ["8", true]]);
    expect(hintText(h[0]!)).toContain("여러 곳");
  });
  it("이름은 쓰지 않는다: 업체명·계좌 이름이 같아도 계좌가 안 맞으면 후보 없음", () => {
    expect(tradeHints([det("12", "120", "국민", "0000")], payments, [acc("9", "국민", "1111", { name: "다다" })]).size).toBe(0);
  });
  it("목록 줄과 pro_num·quo_num 으로 못 이은 상세, 끝 4자리 없는 상세, 지운 계좌는 쓰지 않는다", () => {
    expect(tradeHints([det("99", "999", "국민", "1234")], payments, [acc("501", "국민", "1234")]).size).toBe(0);
    expect(tradeHints([det("10", "100", "국민", "")], payments, [acc("501", "국민", "1234")]).size).toBe(0);
    expect(tradeHints([det("10", "100", "국민", "1234")], payments, [acc("501", "국민", "1234", { deleted: true })]).size).toBe(0);
    expect(tradeHints([det("10", "100", "국민", "1234")], payments, []).size).toBe(0);
  });
  it("같은 상세가 두 번 들어와도 한 번만 센다. 그 이름의 상세 중 일부만 맞으면 그 건수", () => {
    const h = tradeHints([det("10", "100", "국민", "1234"), det("10", "100", "국민", "1234"), det("10", "101", "하나", "5555")], payments, [acc("501", "국민", "1234")]).get("가상상사")!;
    expect(h[0]).toMatchObject({ of: 2, matched: 1, refs: ["1번"] });
  });
});

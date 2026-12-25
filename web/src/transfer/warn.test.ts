// 이체 파일 계좌 「확인 필요」 표시(사용자 카드 2026-12-16): 은행별 자릿수·최근 바뀐 계좌·다른 거래처와 같은 계좌.
// 걸려도 파일에서 빼지 않고 표시만 한다.
import { describe, expect, it } from "vitest";
import { accountLengthOk } from "./bank";
import { addAccount, editAccount, emptyAccounts, setMain, type SavedAccount } from "./book";
import { accountWarnings } from "./warn";

const T0 = "2026-11-01T00:00:00.000Z";
const NOW = "2026-12-16T01:00:00.000Z";
const acc = (o: Partial<SavedAccount>): SavedAccount => ({ id: "x", code: "101", name: "가상무대", bank: "신한", number: "100000000001", holder: "", updatedAt: T0, ...o });

describe("은행별 계좌번호 자릿수", () => {
  it("표에 있는 은행은 쓰이는 자릿수만 통과", () => {
    expect(accountLengthOk("신한", "100000000001")).toBe(true);        // 12
    expect(accountLengthOk("신한", "1000000000")).toBe(false);         // 10
    expect(accountLengthOk("카카오뱅크", "3333000000001")).toBe(true); // 13
    expect(accountLengthOk("카카오뱅크", "333300000001")).toBe(false); // 12
    expect(accountLengthOk("088", "100-000-000001")).toBe(true);        // 코드·하이픈도
  });
  it("표에 없는 은행(증권사 등)은 점검하지 않음(null)", () => {
    expect(accountLengthOk("키움증권", "1")).toBeNull();
    expect(accountLengthOk("없는은행", "1")).toBeNull();
  });
});

describe("바뀐 날짜(changedAt)", () => {
  it("새로 넣으면 changedAt, 은행·번호를 고치면 새로, 예금주·기본만 바꾸면 그대로", () => {
    const { file, id } = addAccount(emptyAccounts(), { code: "101", name: "가", bank: "신한", number: "100000000001", holder: "" }, T0);
    expect(file.accounts[0]!.changedAt).toBe(T0);
    const holderOnly = editAccount(file, file.accounts[0]!, { bank: "신한", number: "", holder: "새이름" }, NOW);
    expect(holderOnly.accounts[0]!.changedAt).toBe(T0);
    const sameNumber = editAccount(file, file.accounts[0]!, { bank: "신한", number: "100-000-000001", holder: "" }, NOW);
    expect(sameNumber.accounts[0]!.changedAt).toBe(T0);
    expect(editAccount(file, file.accounts[0]!, { bank: "신한", number: "100000000002", holder: "" }, NOW).accounts[0]!.changedAt).toBe(NOW);
    expect(editAccount(file, file.accounts[0]!, { bank: "국민", number: "", holder: "" }, NOW).accounts[0]!.changedAt).toBe(NOW);
    expect(setMain(file, id, NOW).accounts[0]!.changedAt).toBe(T0);
  });
});

describe("확인 필요 사유", () => {
  it("문제 없으면 빈 목록", () => {
    expect(accountWarnings(acc({}), [acc({})], NOW)).toEqual([]);
  });
  it("자릿수가 은행과 맞지 않음", () => {
    expect(accountWarnings(acc({ number: "1000000000" }), [], NOW)).toEqual(["신한 계좌번호는 보통 11·12·13·14자리(지금 10자리)"]);
  });
  it("30일 안에 바뀐 계좌는 날짜(한국 시각)와 함께, 예전 계좌(changedAt 없음)는 표시 안 함", () => {
    expect(accountWarnings(acc({ changedAt: "2026-12-14T16:00:00.000Z" }), [], NOW)).toEqual(["12.15 바뀐 계좌"]);
    expect(accountWarnings(acc({ changedAt: "2026-11-15T00:00:00.000Z" }), [], NOW)).toEqual([]);
    expect(accountWarnings(acc({}), [], NOW)).toEqual([]);
  });
  it("은행·번호가 같은데 거래처코드가 다른 계좌(지운 것은 빼고, 같은 거래처는 괜찮음)", () => {
    const me = acc({ id: "a" });
    const all = [me, acc({ id: "b", code: "202", name: "가상다른곳", number: "100-000-000001" }), acc({ id: "c", code: "303", deleted: true }), acc({ id: "d", code: "101" })];
    expect(accountWarnings(me, all, NOW)).toEqual(["다른 거래처와 같은 계좌: 가상다른곳(202)"]);
    expect(accountWarnings(me, [me, acc({ id: "b", code: "202", bank: "국민" })], NOW)).toEqual([]);
  });
});

describe("만든 날 꼴 한 곳(중복 계산 묶음 10, M18)", () => {
  it("서울 날짜로 MM.DD(서울 0~9시도 그날)", async () => {
    const { kstMmDd } = await import("./warn");
    expect(kstMmDd("2099-12-16T16:30:00.000Z")).toBe("12.17");
  });
});

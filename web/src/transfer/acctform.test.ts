import { describe, it, expect } from "vitest";
import { acctDigits, acctNumberOk, holderOk } from "./bank";
import { accountProblem } from "./build";
import { checkInput } from "./ui";

describe("계좌 칸 꼴(한 곳: bank.ts)", () => {
  it("숫자만 남김·16자리 이하·예금주 글자", () => {
    expect(acctDigits(" 123-45 67 ")).toBe("1234567");
    expect(acctNumberOk("1234567890123456")).toBe(true);
    expect(acctNumberOk("12345678901234567")).toBe(false);
    expect(acctNumberOk("12a4")).toBe(false);
    expect(holderOk("가나다")).toBe(true);
    expect(holderOk("가나다라마바사아자차카")).toBe(false);
    expect(holderOk("가★")).toBe(false);
  });
  it("파일 만들 때 검사와 입력 칸 검사가 같은 판단", () => {
    for (const [num, holder] of [["123-456", "가나"], ["12345678901234567", "가나"], ["123", "가★"], ["123", ""]] as const) {
      expect(!!accountProblem({ bank: "국민은행", number: num, holder } as never, 1000)).toBe(!!checkInput("국민은행", num, holder, true));
    }
  });
});

describe("이체 기록 보관 기간은 한 곳(중복 계산 묶음 12-나)", () => {
  it("저장(addLog)과 합치기(mergeLogs)가 같은 logCut 으로 자른다", async () => {
    const { logCut, mergeLogs, addLog, readLog } = await import("./history");
    const last = "2026-12-17T00:00:00.000Z";
    const cut = logCut(last);
    const old = { madeAt: "2025-11-01T00:00:00.000Z", payDate: "20251101", file: "o.xlsx", items: [] };
    const keep = { madeAt: cut, payDate: "20251113", file: "k.xlsx", items: [] };
    const now = { madeAt: last, payDate: "20261217", file: "n.xlsx", items: [] };
    expect(mergeLogs([old, keep], [now]).merged.map((e) => e.file)).toEqual(["k.xlsx", "n.xlsx"]);
    const store = new Map<string, unknown>();
    const b = { get: async (k: string) => store.get(k), set: async (k: string, v: unknown) => { store.set(k, v); } } as never;
    await addLog(b, old); await addLog(b, keep); await addLog(b, now);
    expect((await readLog(b)).map((e) => e.file)).toEqual(["k.xlsx", "n.xlsx"]);
  });
});

import { describe, it, expect } from "vitest";
import { memoryBackend } from "./localstore";
import { seedOld, OLD_SEED } from "./oldseed";
import { readLoanDue } from "./calc/loans";
import { tradeKey } from "./calc/keys";

describe("예전 프로그램 값 한 번 옮기기", () => {
  it("값이 없으면 최소 보유현금과 차입금 만기일(거래처코드)을 넣는다", async () => {
    const b = memoryBackend();
    expect(await seedOld(b, "20261201")).toEqual(["minCash", "loanDue"]);
    expect(await b.get("minCash")).toBe(OLD_SEED.minCash);
    expect(readLoanDue(await b.get("loanDue"))[tradeKey("256")]).toBe("20270417");
  });
  it("이미 정한 값은 덮지 않고, 한 번 돈 뒤에는 지운 값도 다시 넣지 않는다", async () => {
    const b = memoryBackend();
    await b.set("minCash", 50_000_000);
    await b.set("loanDue", { [tradeKey("256")]: "20280101", [tradeKey("1107")]: "20270601" });
    expect(await seedOld(b, "20261201")).toEqual([]);
    expect(await b.get("minCash")).toBe(50_000_000);
    expect(readLoanDue(await b.get("loanDue"))).toEqual({ [tradeKey("256")]: "20280101", [tradeKey("1107")]: "20270601" });
    await b.set("minCash", null);
    expect(await seedOld(b, "20261202")).toEqual([]);
    expect(await b.get("minCash")).toBeNull();
  });
});

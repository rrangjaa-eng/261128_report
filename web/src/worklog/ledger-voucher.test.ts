// 근거 전표 찾기(사용자 2026-11-30). 테스트용 가짜 분개장만.
import { describe, expect, it } from "vitest";
import type { RawRow } from "../calc/journal";
import { checkVoucher, ledgerFrom, voucherKey } from "./ledger";

const row = (no: string, side: "차변" | "대변", acct: string, amt: number, trade = "가나상사"): RawRow =>
  ({ da_date: "20991103", no_acct: no, dt_insert: "2099-11-03T10:00:00", nm_yuh: "매입전표", no_exter2: "86", nm_gubun_bungae: side, nm_acctit: acct, nm_trade: trade, mn_bungae1: side === "차변" ? amt : 0, mn_bungae2: side === "대변" ? amt : 0, nm_remark: "" }) as unknown as RawRow;
const rows = [row("00012", "차변", "행사외주비(도)", 1_000_000), row("00012", "차변", "부가세대급금", 100_000), row("00012", "대변", "미지급금", 1_100_000)];

describe("근거 전표", () => {
  it("날짜와 번호를 함께 적어야 찾는다", () => {
    expect(voucherKey("2099-11-03-12")).toBe("20991103-00012");
    expect(voucherKey("20991103 12번")).toBe("20991103-00012");
    expect(voucherKey("12")).toBeNull();
  });
  it("장부 값: 대표 계정·거래처·차변 합계", () => {
    const c = checkVoucher(ledgerFrom(rows), "2099-11-03-12");
    expect([c.state, c.text]).toEqual(["있음", "전표 11. 3. 12번 · 행사외주비(도) · 가나상사 · 1,100,000원"]);
  });
  it("처음 본 값과 다르면 장부 바뀜, 사라지면 삭제됨, 처음부터 없으면 장부에 없음", () => {
    const seen = { text: "전표 11. 3. 12번 · 행사외주비(도) · 가나상사 · 990,000원" };
    expect(checkVoucher(ledgerFrom(rows), "2099-11-03-12", seen)).toMatchObject({ state: "바뀜", note: expect.stringContaining("장부 바뀜") });
    const other = ledgerFrom([row("00013", "차변", "지급수수료(판)", 5000)]);
    expect(checkVoucher(other, "2099-11-03-12", seen).state).toBe("삭제됨");
    expect(checkVoucher(other, "2099-11-03-12")).toMatchObject({ state: "없음", note: "장부에 없음" });
    expect(checkVoucher(other, "2098-11-03-12").state).toBe("장부 없음");   // 그해 장부를 받지 않음
  });
});

describe("전표 열쇠 한 곳(중복 계산 묶음 10, M24)", () => {
  it("점 날짜·하이픈 날짜·번호 앞 0 이 달라도 같은 열쇠", async () => {
    const { ledgerVoucherId } = await import("./ledger");
    expect(ledgerVoucherId("2099.11.03", "12")).toBe("20991103-00012");
    expect(ledgerVoucherId("2099-11-03", "00012")).toBe("20991103-00012");
    expect(ledgerVoucherId("", "12")).toBeNull();
    const dotted = rows.map((r) => ({ ...r, da_date: "2099.11.03" }) as RawRow);
    expect(checkVoucher(ledgerFrom(dotted), "2099-11-03-12").state).toBe("있음");
  });
});

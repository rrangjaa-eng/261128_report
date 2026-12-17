import { describe, expect, it } from "vitest";
import { tradeKey, planOriginKey } from "./keys";
// 서버 자금계획 줄 기록(server/planlog.mjs)은 화면 계산(keys.ts)과 같은 열쇠를 써야 한다. 서버는 TS 를 못 읽어 따로 적혀 있으므로 같은지 여기서 막는다.
// @ts-expect-error 서버 .mjs(타입 없음)
import { tradeKey as serverTradeKey, lineKey as serverLineKey, parseAmount as serverParseAmount } from "../../../server/planlog.mjs";
import { parseAmount } from "./money";

const codes = ["", "0", "00123", "123", "A01", " 0042 ", 42, null, undefined, "12a"];
const rmks = ["", "아무 글", "-0000012345-2026120501-", "- 0000012345 - 2026120502 -", "-0000099999-2026120501-", "-0000012345-2026010103- 지급예정일:2026.02.01",
  // 읽을 수 없는 날짜(13월·0일·32일·2월 31일): 서버도 화면도 열쇠를 만들지 않는다.
  "-0000012345-2026133101-", "-0000012345-2026120001-", "-0000012345-2026123201-", "-0000012345-2026023101-"];

describe("자금계획 열쇠: 서버 기록 = 화면 계산", () => {
  it("거래처코드 비교(tradeKey)", () => {
    for (const c of codes) expect(serverTradeKey(c), String(c)).toBe(tradeKey(c));
  });
  it("원전표 열쇠(planOriginKey 와 같은 값, 읽을 수 없는 날짜는 둘 다 없음)", () => {
    for (const t of ["12345", "0000012345", "99999", ""]) for (const rmk of rmks)
      expect(serverLineKey({ rmk_fplan: rmk, cd_trade: t }), `${t} ${rmk}`).toBe(planOriginKey(rmk, t));
  });
});

describe("서버 금액 읽기 = 화면 금액 읽기", () => {
  const xs: unknown[] = [0, 1500, -3, 1.5, NaN, Infinity, "1,000", "(1,000)", "-1,000", " 2,500 ", "1,00", "12a", "", null, undefined, "1000000", "( 300 )", "- 7", "--1", "1,000.50", {}];
  it.each(xs.map((x) => [x]))("%s", (x) => { expect(serverParseAmount(x)).toEqual(parseAmount(x)); });
});

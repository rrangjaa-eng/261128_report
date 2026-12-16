import { describe, expect, it } from "vitest";
import { tradeKey, planOrigin } from "./keys";
// 서버 자금계획 줄 기록(server/planlog.mjs)은 화면 계산(keys.ts)과 같은 열쇠를 써야 한다. 서버는 TS 를 못 읽어 따로 적혀 있으므로 같은지 여기서 막는다.
// @ts-expect-error 서버 .mjs(타입 없음)
import { tradeKey as serverTradeKey, lineKey as serverLineKey } from "../../../server/planlog.mjs";

const codes = ["", "0", "00123", "123", "A01", " 0042 ", 42, null, undefined, "12a"];
const rmks = ["", "아무 글", "-0000012345-2026120501-", "- 0000012345 - 2026120502 -", "-0000099999-2026120501-", "-0000012345-2026010103- 지급예정일:2026.02.01"];

describe("자금계획 열쇠: 서버 기록 = 화면 계산", () => {
  it("거래처코드 비교(tradeKey)", () => {
    for (const c of codes) expect(serverTradeKey(c), String(c)).toBe(tradeKey(c));
  });
  it("원전표 열쇠(올바른 날짜)", () => {
    for (const t of ["12345", "0000012345", "99999", ""]) for (const rmk of rmks) {
      const o = planOrigin(rmk, t);
      expect(serverLineKey({ rmk_fplan: rmk, cd_trade: t }), `${t} ${rmk}`).toBe(o.ok ? `${tradeKey(t)}-${o.date}${o.seq}` : null);
    }
  });
});

// 인트라넷 거래처 이름이 바뀌면 예전에 이은 코드를 먼저 권한다(문제 분석 2026-12-29 8-17).
import { describe, expect, it } from "vitest";
import { tradeOptionsOf, type TradeOpt } from "./fromCalcParts";
import { tradeKey } from "../calc/keys";

const t = (name: string) => ({ name, n: 3, last: "20261201", acct: "외주비", memo: "적요", plan: 0 });
const opt: TradeOpt = new Map([["00001", t("가나상사")], ["00002", t("하늘기획")], ["00003", t("바다무대")]].map(([k, v]) => [tradeKey(k as string), v] as [string, ReturnType<typeof t>]));

describe("거래처 고르기 창의 차례", () => {
  it("지금 요청에 없는 이름으로 이어 둔 거래처를 맨 위에 두고 까닭을 적는다", () => {
    const xs = tradeOptionsOf(opt, { "하늘 기획사": { code: "00002" }, "바다무대㈜": { code: "00003" } }, ["바다무대㈜", "하늘컴퍼니"]);
    expect(xs.map((x) => x.v)).toEqual(["00002", "00001", "00003"].map(tradeKey));
    expect(xs[0]!.sub).toContain("전에 「하늘 기획사」 이름으로 이은 거래처");
    expect(xs[1]!.sub).toBe("장부 3줄 · 마지막 2026-12-01 외주비 · 적요");
  });
  it("이은 것이 없으면 이름 차례 그대로", () => expect(tradeOptionsOf(opt, {}, []).map((x) => x.v)).toEqual(["00001", "00003", "00002"].map(tradeKey)));
});

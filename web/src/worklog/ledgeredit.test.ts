import { describe, expect, it } from "vitest";
import { emptyWorklog, addLedgerEdit } from "./model";
import { ledgerEditsOf, ledgerFrom } from "./ledger";
import { dayFlow } from "./flow";
import { mergeWorklog } from "./store";

// 테스트용 가상 자료(실제 금액·이름 아님).
const ln = (no: string, side: "차변" | "대변", acct: string, amt: number, x: Record<string, string> = {}) => ({
  da_date: "20990305", no_acct: no, dt_insert: "2099-03-05T09:00:00", nm_yuh: "일반전표", no_exter2: "0", nm_gubun_bungae: side,
  cd_acctit: acct, nm_acctit: `계정${acct}`, mn_bungae1: side === "차변" ? String(amt) : "0", mn_bungae2: side === "대변" ? String(amt) : "0", cd_trade: "T1", nm_trade: "거래처가", ...x });
const v = (no: string, amt: number, x: Record<string, string> = {}) => [ln(no, "차변", "811", amt, x), ln(no, "대변", "253", amt, x)];
const AT = "2099-03-09T02:07:00Z";   // 서울 11:07

describe("분개장 고친·지운 전표(사용자 2026-12-09 카드)", () => {
  const before = [...v("1", 1000), ...v("2", 2000), ...v("3", 3000), ...v("4", 4000)];
  const after = [...v("1", 1000), ...v("2", 2500), ...v("4", 4000, { nm_project: "[P1][26001] 행사" }), ...v("5", 5000)];
  it("받기 전·후를 전표일+번호로 견줘 고친 것과 지운 것만(새 전표는 입력 일시로 따로 세므로 뺌)", () => {
    const e = ledgerEditsOf(before as never, after as never, AT)!;
    expect(e.changed.map((x) => x.key)).toEqual(["20990305-00002", "20990305-00004"]);
    expect(e.changed[0]!.was).toContain("2,000원");
    expect(e.changed[0]!.now).toContain("2,500원");
    expect(e.removed.map((x) => x.key)).toEqual(["20990305-00003"]);
    expect(e.removed[0]!.was).toContain("3,000원");
  });
  it("바뀐 것이 없으면 null, 받은 자료에 그 해 장부가 없으면 지움으로 보지 않음", () => {
    expect(ledgerEditsOf(before as never, before as never, AT)).toBeNull();
    const other = v("9", 10).map((r) => ({ ...r, da_date: "20980101" }));
    expect(ledgerEditsOf([...before, ...other] as never, before as never, AT)).toBeNull();
    expect(ledgerEditsOf([] as never, after as never, AT)).toBeNull();   // 앞 자료가 없으면 견주지 않음
  });
  it("고친·지운 전표는 받은 시각이라 하루 기록(업무 시간·처리 시각)에는 넣지 않는다", () => {
    const wl = addLedgerEdit(emptyWorklog(), ledgerEditsOf(before as never, after as never, AT)!);
    expect(dayFlow(wl, ledgerFrom(after as never), "2099-03-09")).toEqual([]);
  });
  it("같은 수집은 한 번만, 서버본과 합칠 때도 받은 시각으로 하나", () => {
    const e = ledgerEditsOf(before as never, after as never, AT)!;
    const a = addLedgerEdit(addLedgerEdit(emptyWorklog(), e), e);
    expect(a.ledgerEdits).toHaveLength(1);
    const b = addLedgerEdit(emptyWorklog(), { ...e, at: "2099-03-10T01:00:00Z" });
    expect(mergeWorklog(a, b).ledgerEdits?.map((x) => x.at)).toEqual([AT, "2099-03-10T01:00:00Z"]);
  });
  it("같은 고침을 두 PC가 저마다 찾아도 한 번만 남고, 다시 고치면 새로 남는다(매시간 자동 수집)", () => {
    const e = ledgerEditsOf(before as never, after as never, AT)!, L = "2099-03-10T01:00:00Z";
    const a = addLedgerEdit(emptyWorklog(), e);
    expect(addLedgerEdit(a, { ...e, at: L })).toBe(a);
    const again = { at: L, changed: [e.changed[0]!, { ...e.changed[1]!, now: "또 고침" }], removed: e.removed };
    expect(addLedgerEdit(a, again).ledgerEdits?.[1]).toEqual({ at: L, changed: [again.changed[1]], removed: [] });
    // 고쳤다가 되돌린 뒤 다시 같은 값으로 고친 것은 새 고침이다
    const back = addLedgerEdit(a, { at: L, changed: [{ key: e.changed[0]!.key, was: e.changed[0]!.now, now: e.changed[0]!.was }], removed: [] });
    expect(addLedgerEdit(back, { at: "2099-03-11T01:00:00Z", changed: [e.changed[0]!], removed: [] }).ledgerEdits).toHaveLength(3);
  });
});

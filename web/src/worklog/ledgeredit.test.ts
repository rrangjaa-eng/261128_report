import { describe, expect, it } from "vitest";
import { emptyWorklog, addLedgerEdit, type Worklog } from "./model";
import { ledgerEditsOf, ledgerFrom } from "./ledger";
import { dayFlow, flowHtml } from "./flow";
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
  it("하루 흐름에 받은 시각으로 한 줄, 펼치면 전표별 전·후", () => {
    const e = ledgerEditsOf(before as never, after as never, AT)!;
    const wl: Worklog = addLedgerEdit(emptyWorklog(), e);
    const f = dayFlow(wl, ledgerFrom(after as never), "2099-03-09");
    const x = f.items.find((i) => i.kind === "전표 고침")!;
    expect(x.time).toBe("11:07");
    expect(x.text).toBe("장부 전표 고침 2건 · 지움 1건(분개장 받을 때 앞 자료와 견줌)");
    const h = flowHtml(wl, ledgerFrom(after as never), "2099-03-09", "2099-03-09");
    expect(h).toContain("전표 3건 보기");
    expect(h).toContain("3. 5. 3번");
    expect(h).toContain("지움");
    expect(h).toContain("장부 전표 고침·지움");
  });
  it("같은 수집은 한 번만, 서버본과 합칠 때도 받은 시각으로 하나", () => {
    const e = ledgerEditsOf(before as never, after as never, AT)!;
    const a = addLedgerEdit(addLedgerEdit(emptyWorklog(), e), e);
    expect(a.ledgerEdits).toHaveLength(1);
    const b = addLedgerEdit(emptyWorklog(), { ...e, at: "2099-03-10T01:00:00Z" });
    expect(mergeWorklog(a, b).ledgerEdits?.map((x) => x.at)).toEqual([AT, "2099-03-10T01:00:00Z"]);
  });
});

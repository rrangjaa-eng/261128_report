import { describe, expect, it } from "vitest";
import { cardByUseMonth, ledgerCount, ledgerFrom } from "./ledger";

const row = (da_date: string, no_acct: string, dt_insert: string, nm_yuh = "일반전표") => ({ da_date, no_acct, dt_insert, nm_yuh });

describe("장부 전표 건수", () => {
  it("전표 1건 = 전표일자+전표번호, 줄 수가 아니다. 입력일은 가장 이른 입력 일시", () => {
    const l = ledgerFrom([
      row("20261103", "00001", "2026-11-04T10:00:00"), row("20261103", "00001", "2026-11-04T10:00:00"),
      row("20261103", "00001", "2026-11-20T09:00:00"),            // 나중에 더한 줄
      row("20261103", "00002", "2026-11-05T10:00:00", "매입전표"),
      row("20261104", "00001", "2026-11-05T11:00:00", "매입전표"),  // 번호는 같아도 날짜가 다르면 다른 전표
    ]);
    expect(l.vouchers).toHaveLength(3);
    expect(ledgerCount(l, "2026-11-04", "2026-11-04")).toEqual({ n: 1, byType: [{ type: "일반전표", n: 1 }] });
    expect(ledgerCount(l, "2026-11-01", "2026-11-30")).toEqual({ n: 3, byType: [{ type: "매입전표", n: 2 }, { type: "일반전표", n: 1 }] });
  });
  it("결산전표·잉여금관련전표는 빼고, 입력 일시가 없으면 세지 않고 따로 센다", () => {
    const l = ledgerFrom([
      row("20251231", "00019", "2026-03-16T11:02:29", "결산전표"), row("20251231", "00027", "2026-03-16T17:56:31", "잉여금관련전표"),
      row("20260310", "00001", "", "매입전표"), row("20260311", "00001", "2026-03-11T09:00:00", "매출전표"),
    ]);
    expect(l.excluded).toBe(2);
    expect(l.noInsert).toBe(1);
    expect(ledgerCount(l, "2026-03-01", "2026-03-31").n).toBe(1);
  });
  it("복사·이동·복구전표[일반]은 일반전표로 센다", () => {
    const l = ledgerFrom([row("20261102", "00001", "2026-11-02T09:00:00", "복사전표[일반]"), row("20261102", "00002", "2026-11-02T09:00:00", "이동전표[일반]"), row("20261102", "00003", "2026-11-02T09:00:00")]);
    expect(ledgerCount(l, "2026-11-01", "2026-11-30").byType).toEqual([{ type: "일반전표", n: 3 }]);
  });
});

describe("카드 전표 미리 입력(테스트 자료)", () => {
  it("외부자료 코드 88 = 카드, 사용 월별 사용 월 안 입력·자료 받기 전 입력", () => {
    const row = (date: string, no: string, ins: string, ex: string) => ({ da_date: date, no_acct: no, dt_insert: ins, nm_yuh: "매입전표", no_exter2: ex });
    const l = ledgerFrom([row("20990310", "1", "2099-03-20T10:00:00", "88"), row("20990311", "1", "2099-04-11T10:00:00", "88"), row("20990312", "1", "2099-04-13T10:00:00", "88"), row("20990312", "2", "2099-04-13T10:00:00", "0")] as never);
    expect(cardByUseMonth(l, "2099-04-01", "2099-04-30", (ym) => (ym === "2099-03" ? "2099-04-12" : null))).toEqual([{ ym: "2099-03", n: 3, inMonth: 1, got: "2099-04-12", beforeGot: 2, inPeriod: 2 }]);
  });
});

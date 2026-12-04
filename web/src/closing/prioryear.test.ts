import { describe, it, expect } from "vitest";
import { buildClosing } from "./build";
import type { Captures } from "../localstore";

// 손자료(실제 금액 아님). 1월이 되면 확장은 올해 분개장만 새로 모으고 작년 것은 「작년 분개장」으로 둔다.
const j = (da_date: string, no_acct: string, cd_acctit: string, nm_acctit: string, mn_bungae1: number, mn_bungae2: number) =>
  ({ da_date, no_acct, cd_acctit, nm_acctit, mn_bungae1, mn_bungae2, nm_remark: "" });
const rows2026 = [
  j("20260105", "1", "10800", "외상매출금", 500_000_000, 0), j("20260105", "1", "40100", "용역매출", 0, 500_000_000),
  j("20260110", "2", "81300", "접대비", 10_000_000, 0), j("20260110", "2", "10300", "보통예금", 0, 10_000_000),
];
const prevOnly: Captures = { wehago_journal: { label: "분개장", parts: { a: { at: "x", rows: rows2026 } } } };
const jan = (rows: unknown[]): Captures => ({
  wehago_journal: { label: "분개장", parts: { a: { at: "x", rows: rows as never[] } } },
  wehago_journal_prev: { label: "작년 분개장", parts: { a: { at: "x", rows: rows2026 } } },
});
const cur2027 = [j("20270105", "1", "81300", "접대비", 1_000_000, 0), j("20270105", "1", "10300", "보통예금", 0, 1_000_000)];
const ids = (m: { schedule: { id: string; paid: boolean }[] } | null) => (m?.schedule ?? []).filter((x) => !x.paid).map((x) => x.id);

describe("1~5월: 작년 법인세·지방소득세 납부를 예상에서 빠뜨리지 않는다(사용자 2026-12-04)", () => {
  // 기준: 작년 분개장만 있는 자료로 2026년을 다 끝난 해로 결산한 값.
  const dec = buildClosing(prevOnly, { closingYear: 2026 }, "20270115")!;
  const final = dec.schedule.find((x) => x.id === "tax:corp:final:2026")!;
  it("작년 법인세(3/31)·지방소득세(4/30)가 1월에도 남는다(작년 분개장으로 다시 계산)", () => {
    const m = buildClosing(jan(cur2027), {}, "20270115")!;
    expect(ids(m)).toEqual(expect.arrayContaining(["tax:corp:final:2026", "tax:corp:local:2026"]));
    expect(m.schedule.find((x) => x.id === "tax:corp:final:2026")).toMatchObject({ date: "20270331", amount: final.amount });
  });
  it("올해 분개장이 아직 비어 있어도(1월 초) 작년으로 계산한다", () => {
    const m = buildClosing(jan([]), {}, "20270102")!;
    expect(m).not.toBeNull();
    expect(ids(m)).toEqual(expect.arrayContaining(["tax:corp:final:2026", "tax:corp:local:2026"]));
  });
  it("올해 장부에 미지급세금(261)을 낸 전표가 있으면 그만큼 낸 것으로 본다(법인세 먼저)", () => {
    const paid = [...cur2027, j("20270330", "9", "26100", "미지급세금", final.amount, 0), j("20270330", "9", "10300", "보통예금", 0, final.amount)];
    const m = buildClosing(jan(paid), {}, "20270405")!;
    expect(ids(m)).not.toContain("tax:corp:final:2026");
    expect(ids(m)).toContain("tax:corp:local:2026");
  });
  it("6월부터는 더하지 않는다", () => {
    const m = buildClosing(jan(cur2027), {}, "20270610")!;
    expect(ids(m).some((x) => x.endsWith(":2026") && !x.includes("interim"))).toBe(false);
  });
});

describe("작년 초기이월 = 작년 시산표 − 작년 분개장", () => {
  it("시산표 기준일 뒤 전표는 빼지 않는다(분개장에 미리 넣은 뒤 날짜 전표가 있을 때)", async () => {
    const { priorOpeningRows } = await import("./prioryear");
    const trial = [{ cd_acctit: "10300", nm_acctit: "보통예금", llp: 900, rrp: 0 }];
    const journal = [j("20260110", "1", "10300", "보통예금", 0, 100), j("20261220", "2", "10300", "보통예금", 0, 50)];
    expect(priorOpeningRows(trial, journal, "20261204")).toEqual([{ cd_acctit: "10300", nm_acctit: "보통예금", mn_amt: 1000 }]);
  });
});

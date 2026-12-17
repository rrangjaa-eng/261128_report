import { describe, expect, it } from "vitest";
import { payableEvidence } from "./unplannedpay";
import type { JournalLine } from "./journal";

const L = (date: string, voucher: string, debit: number, credit: number, remark = ""): JournalLine => ({
  date, voucher, seq: null, account: "25300", accountName: "미지급금", debit, credit, tradeCode: "0000000101", tradeName: "갑", remark,
  project: "", projectCode: null, wehagoProject: null, dept: "", deptCode: null, deptName: "",
});

describe("payableEvidence: 자금계획에 없는 몫이 어느 전표인지", () => {
  // 작년: 세 건 생기고 한 건만 냄. 올해: 두 건 생기고 한 건 냄, 남은 한 건은 자금계획에 있음.
  const prev = [L("20251010", "50001", 0, 300), L("20251020", "50002", 0, 500), L("20251101", "50003", 0, 700), L("20251130", "00001", 500, 0)];
  const cur = [L("20260110", "50001", 0, 200), L("20260210", "00002", 200, 0, "매입 - 0000000101-00000001012026011001-[지급"), L("20260301", "50002", 0, 400)];
  const plan = [{ id: "p1", date: "20260401", amount: 400, label: "갑", linked: [cur[2]!] }];

  it("잔액을 작년 말 이월·올해 생김·올해 냄으로 나눈다", () => {
    const e = payableEvidence({ lines: cur, prevLines: prev, opening: 1000, plan });
    expect(e.split).toEqual({ opening: 1000, credit: 600, debit: 200, balance: 1400, prepaid: 0, planned: 400, gap: 1000 });
  });

  it("자금계획 줄마다 이어진 원전표를 보인다", () => {
    const e = payableEvidence({ lines: cur, prevLines: prev, opening: 1000, plan });
    expect(e.planRows).toEqual([{ id: "p1", date: "20260401", amount: 400, label: "갑", origin: "2026-03-01 50002" }]);
  });

  it("같은 금액 출금이 없는 전표 중 차이와 딱 맞는 조합이 하나면 그 전표들을 고른다", () => {
    const e = payableEvidence({ lines: cur, prevLines: prev, opening: 1000, plan });
    expect(e.gapLines.status).toBe("one");
    expect(e.gapLines.lines.map((l) => l.voucher)).toEqual(["50001", "50003"]);
  });

  it("딱 맞는 조합이 없으면 후보만 보이고 정하지 않는다", () => {
    const e = payableEvidence({ lines: cur, prevLines: prev, opening: 1000, plan: [] });
    expect(e.split.gap).toBe(1400);
    expect(e.gapLines.status).toBe("one");
    const f = payableEvidence({ lines: cur, prevLines: prev, opening: 1000, plan: [{ ...plan[0]!, amount: 390 }] });
    expect(f.gapLines.status).toBe("none");
    expect(f.gapLines.lines.map((l) => l.voucher)).toEqual(["50001", "50003"]);
  });

  it("선급금 대체를 기다리는 증빙 미지급금은 이미 낸 것: 차이에서 빼고 후보에도 넣지 않는다(prepaid.ts)", () => {
    const ls = [L("20260501", "1", 0, 500), L("20260502", "2", 0, 300), L("20260503", "3", 0, 200)];
    const e = payableEvidence({ lines: ls, prevLines: [], opening: 0, plan: [], prepaid: [ls[0]!] });
    expect(e.split).toMatchObject({ balance: 1000, prepaid: 500, planned: 0, gap: 500 });
    expect(e.gapLines).toEqual({ status: "one", lines: [ls[1], ls[2]] });
  });

  it("작년 분개장이 없으면 작년 이월은 한 덩어리로 두고 후보에서 뺀다", () => {
    const e = payableEvidence({ lines: cur, prevLines: null, opening: 1000, plan });
    expect(e.gapLines.status).toBe("none");
    expect(e.gapLines.lines).toEqual([]);
  });
});

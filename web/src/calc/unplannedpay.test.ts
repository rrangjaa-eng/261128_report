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
    expect(e.split).toEqual({ opening: 1000, credit: 600, debit: 200, balance: 1400, planned: 400, gap: 1000 });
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

  it("작년 분개장이 없으면 작년 이월은 한 덩어리로 두고 후보에서 뺀다", () => {
    const e = payableEvidence({ lines: cur, prevLines: null, opening: 1000, plan });
    expect(e.gapLines.status).toBe("none");
    expect(e.gapLines.lines).toEqual([]);
  });

  it("세운 전표보다 먼저 들어온 지급도 뒤에 세운 같은 금액 전표를 지운다(작년 분개장이 있을 때)", () => {
    const early = [L("20260110", "1", 70, 0), L("20260131", "2", 0, 70), L("20260601", "3", 0, 70)];
    const e = payableEvidence({ lines: early, prevLines: [], opening: 0, plan: [] });
    expect(e.gapLines).toMatchObject({ status: "one", lines: [{ voucher: "3" }] });
  });

  it("작년 초부터 있던 미지급이 있으면 먼저 들어온 지급은 그것을 낸 것이라 뒤 전표를 지우지 않는다", () => {
    const e = payableEvidence({ lines: [L("20260110", "1", 100, 0), L("20260210", "2", 0, 100)], prevLines: [], opening: 100, plan: [] });
    expect(e.gapLines).toMatchObject({ status: "one", lines: [{ voucher: "2" }] });
  });

  it("앞 전표를 나눠 낸 지급은 먼저 들어온 지급이 아니라 뒤에 세운 같은 금액 전표를 지우지 않는다", () => {
    const ls = [L("20260110", "1", 0, 100), L("20260120", "2", 40, 0), L("20260125", "3", 60, 0), L("20260210", "4", 0, 40), L("20260211", "5", 0, 60)];
    const e = payableEvidence({ lines: ls, prevLines: [], opening: 0, plan: [] });
    expect(e.gapLines.status).toBe("many");
    expect(e.gapLines.lines.map((l) => l.voucher)).toEqual(["1", "4", "5"]);
  });
});

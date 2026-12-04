import { describe, expect, it } from "vitest";
import { accuracy, addSnap, causes, sameSnap, type FcLog, type FcSnap } from "./fclog";

const snap = (asOf: string, opening: number, fc: Record<string, number>, plan?: FcSnap["plan"]): FcSnap => ({ asOf, at: `${asOf}T09:00:00Z`, opening, fc, ...(plan ? { plan } : {}) });

describe("예상 기록", () => {
  it("같은 장부일은 새 것으로 바꾸고, 400일 넘은 것은 버리고, 40일 넘은 자금계획 줄은 뺀다", () => {
    let log: FcLog = {};
    log = addSnap(log, snap("2025-01-01", 1, {}, []));
    log = addSnap(log, snap("2026-10-01", 2, {}, [{ key: "t:1", date: "2026-10-05", kind: "들어옴", label: "가", amount: 10 }]));
    log = addSnap(log, snap("2026-12-01", 3, {}, []));
    log = addSnap(log, snap("2026-12-01", 4, {}, []));
    expect(Object.keys(log)).toEqual(["2026-10-01", "2026-12-01"]);
    expect(log["2026-12-01"]!.opening).toBe(4);
    expect(log["2026-10-01"]!.plan).toBeUndefined();
    expect(log["2026-12-01"]!.plan).toEqual([]);
  });

  it("남긴 시각만 다르면 같은 기록으로 본다", () => {
    const a = snap("2026-12-01", 5, { "2026-12-02": 6 });
    expect(sameSnap(a, { ...a, at: "x" })).toBe(true);
    expect(sameSnap(a, { ...a, opening: 7 })).toBe(false);
    expect(sameSnap(undefined, a)).toBe(false);
  });

  it("1·2·4주 전 예상과 오늘 실제를 견준다(없으면 최대 3일 더 앞 기록)", () => {
    const log: FcLog = {
      "2026-11-24": snap("2026-11-24", 900, { "2026-12-01": 1000 }),          // 7일 전
      "2026-11-15": snap("2026-11-15", 800, { "2026-12-01": 1200 }),          // 16일 전(14일 전이 없어 2일 더 앞)
    };
    const rows = accuracy(log, "2026-12-01", 1100);
    expect(rows[0]).toMatchObject({ days: 7, made: "2026-11-24", predicted: 1000, actual: 1100, diff: 100, pct: 10 });
    expect(rows[1]).toMatchObject({ days: 14, made: "2026-11-15", predicted: 1200, diff: -100 });
    expect(rows[2]).toMatchObject({ days: 28, made: null, predicted: null, diff: null, pct: null, avgPct: null, n: 0 });
  });

  it("평균 오차율은 실제 잔액을 아는 모든 날로 낸다", () => {
    const log: FcLog = {
      "2026-11-17": snap("2026-11-17", 500, { "2026-11-24": 1000 }),           // 11-24 실제 900 → 10%
      "2026-11-24": snap("2026-11-24", 900, { "2026-12-01": 1000 }),           // 12-01 실제 1300 → 30%
    };
    const r = accuracy(log, "2026-12-01", 1300)[0]!;
    expect(r.n).toBe(2);
    expect(r.avgPct).toBeCloseTo(20);
  });

  it("장부가 다 들어온 날만 채점(사용자 2026-12-04): 실제 잔액을 아는 날이 주어지면 7일 지난 날을 지금 장부 잔액으로 견준다", () => {
    const log: FcLog = {
      "2026-11-17": snap("2026-11-17", 500, { "2026-11-24": 1000, "2026-11-28": 1000 }),
      "2026-11-21": snap("2026-11-21", 700, { "2026-11-28": 1000 }),
      "2026-11-28": snap("2026-11-28", 999, { "2026-12-05": 1000 }),   // 그때 장부가 덜 들어와 opening 은 쓰지 않음
    };
    const cashAt = { "2026-11-24": 900, "2026-11-28": 1200, "2026-12-05": 5000 };
    const rows = accuracy(log, "2026-12-05", 1, cashAt);
    expect(rows[0]).toMatchObject({ on: "2026-11-28", made: "2026-11-21", predicted: 1000, actual: 1200, diff: 200 });
    // 평균: 11-24(10%)·11-28(20%)만. 12-05는 7일이 안 지나 빼고, 기록의 opening 은 쓰지 않는다.
    expect(rows[0]!.n).toBe(2);
    expect(rows[0]!.avgPct).toBeCloseTo(15);
  });

  it("원인: 뒤로 밀린 입금·출금과 그 밖의 합이 차이와 같다", () => {
    const s = snap("2026-11-24", 0, { "2026-12-01": 1000, "2026-12-21": 1000 }, [
      { key: "t:A", date: "2026-11-27", kind: "들어옴", label: "가", amount: 300 },   // 밀림
      { key: "t:B", date: "2026-11-28", kind: "나감", label: "나", amount: 100 },     // 밀림
      { key: "t:C", date: "2026-11-28", kind: "들어옴", label: "다", amount: 50 },    // 그대로 들어옴
    ]);
    const cur = [
      { key: "t:A", date: "2026-12-05", kind: "들어옴" as const, label: "가", amount: 300 },
      { key: "t:B", date: "2026-12-03", kind: "나감" as const, label: "나", amount: 100 },
    ];
    const c = causes(s, cur, "2026-12-01", -250)!;
    expect(c.map((x) => x.amount)).toEqual([-300, 100, -50]);
    expect(c.reduce((a, x) => a + x.amount, 0)).toBe(-250);
  });

  it("원인: 그때도 오늘 뒤에 잡혀 있던 금액은 밀린 것으로 보지 않는다", () => {
    const s = snap("2026-11-24", 0, {}, [
      { key: "t:A", date: "2026-11-27", kind: "들어옴", label: "가", amount: 300 },
      { key: "t:A", date: "2026-12-05", kind: "들어옴", label: "가", amount: 300 },
    ]);
    const cur = [{ key: "t:A", date: "2026-12-05", kind: "들어옴" as const, label: "가", amount: 300 }];
    expect(causes(s, cur, "2026-12-01", 0)![0]!.amount).toBe(-0);
    expect(causes(snap("2026-11-24", 0, {}), cur, "2026-12-01", 0)).toBeNull();
  });
});

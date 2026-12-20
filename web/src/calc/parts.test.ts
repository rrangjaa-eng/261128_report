import { describe, it, expect } from "vitest";
import { dedupeAcrossParts, planFromParts } from "./parts";

describe("dedupeAcrossParts: 조각끼리 겹친 같은 줄은 한 번만", () => {
  const k = (x: string) => x;
  it("다른 조각에 또 있는 줄은 뺀다", () => {
    const r = dedupeAcrossParts([{ key: "1", at: "a", rows: ["x", "y"] }, { key: "2", at: "a", rows: ["y", "z"] }], k);
    expect(r.rows.sort()).toEqual(["x", "y", "z"]);
    expect(r.dropped).toBe(1);
  });
  it("한 조각 안에서 같은 줄이 두 번이면 두 번 둔다(정말 같은 줄이 둘일 수 있음)", () => {
    const r = dedupeAcrossParts([{ key: "1", at: "a", rows: ["x", "x"] }, { key: "2", at: "a", rows: ["x"] }], k);
    expect(r.rows).toEqual(["x", "x"]);
    expect(r.dropped).toBe(1);
  });
  it("번호가 같으면 늦게 받은 조각 것을 남긴다", () => {
    const r = dedupeAcrossParts([{ key: "old", at: "2026-11-01", rows: [{ no: 1, v: "old" }] }, { key: "new", at: "2026-11-30", rows: [{ no: 1, v: "new" }] }], (x) => String(x.no));
    expect(r.rows).toEqual([{ no: 1, v: "new" }]);
  });
});

describe("planFromParts", () => {
  it("일만 있는 줄(da_fplan)은 계획월이 다르면 다른 줄", () => {
    const row = { da_fplan: "4", yn_inout: "지급", cd_trade: "2", mn_fplan: "300" };
    const r = planFromParts([{ key: "date=202611", at: "a", rows: [row] }, { key: "date=202612", at: "a", rows: [row] }]);
    expect(r.items.map((x) => x.date).sort()).toEqual(["20261104", "20261204"]);
    expect(r.dropped).toBe(0);
  });
});

it("같은 지급의 거래처 코드 앞 0은 조각끼리 비교할 때만 무시하고 한 조각 안의 복수 지급은 보존", () => {
  const row = { date: "20260109", yn_inout: "지급", cd_trade: "1", mn_fplan: 100, cd_fitem: "102" };
  const recent = { key: "date=202601", at: "b", rows: [row] };
  const older = { key: "date=202601&cd_fitem=102", at: "a", rows: [{ ...row, cd_trade: "0001" }] };
  expect(planFromParts([older, recent]).items.map((x) => x.tradeCode)).toEqual(["1"]);
  expect(planFromParts([older, { ...recent, rows: [row, row] }]).items).toHaveLength(2);
});

it("거래처 코드가 비었거나 0일 때 다른 거래처의 같은 금액을 한 건으로 줄이지 않는다", () => {
  const row = { date: "20260109", yn_inout: "지급", mn_fplan: 100, cd_fitem: "102" };
  const a = { key: "date=202601", at: "a", rows: [{ ...row, cd_trade: "", nm_trade: "예시 가" }] };
  const b = { key: "date=202601&cd_fitem=102", at: "b", rows: [{ ...row, cd_trade: "000", nm_trade: "예시 나" }] };
  expect(planFromParts([a, b]).items).toHaveLength(2);
  expect(planFromParts([a, { ...b, rows: a.rows }]).items).toHaveLength(1);
});

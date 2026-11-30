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

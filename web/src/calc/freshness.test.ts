// 자료 나이 판정은 calc/freshness.ts 한 곳(2026-12-25 판단 구조 1단계, 사용자 카드 「7일」).
import { describe, expect, it } from "vitest";
import { heldBy, heldNames, partFor, sourceHolds, type AgeInput } from "./freshness";

const ok: AgeInput = { today: "20261224", book: "20261223", plan: "20261224", requests: "20261224", projects: "20261224" };
const ids = (x: Partial<AgeInput>) => sourceHolds({ ...ok, ...x }).map((h) => h.id);

describe("자료마다 판단에 써도 되는지", () => {
  it("모두 새 자료면 보류가 없다", () => expect(ids({})).toEqual([]));
  it("7일까지는 쓰고 8일째부터 보류한다", () => {
    expect(ids({ book: "20261217", plan: "20261217", requests: "20261217", projects: "20261217" })).toEqual([]);
    expect(ids({ book: "20261216", plan: "20261216", requests: "20261216", projects: "20261216" })).toEqual(["book", "plan", "requests", "projects"]);
  });
  it("해가 바뀌어도 날수로 센다", () => {
    expect(ids({ today: "20280104", book: "20271228", plan: "20280104", requests: "20280104", projects: "20280104" })).toEqual([]);
    expect(ids({ today: "20280105", book: "20271228", plan: "20280104", requests: "20280104", projects: "20280104" })).toEqual(["book"]);
  });
  it("자금계획은 없어도 보류, 지급 요청·프로젝트는 아예 안 받았으면 대상이 아니다", () => {
    expect(ids({ plan: null, requests: null, projects: null })).toEqual(["plan"]);
  });
  it("받은 날을 모르면 보류한다", () => expect(ids({ plan: "", requests: "" })).toEqual(["plan", "requests"]));
  it("일부만 받은 자료는 새 자료여도 보류한다", () => {
    const h = sourceHolds({ ...ok, partial: ["requests"] });
    expect(h.map((x) => [x.id, x.state])).toEqual([["requests", "일부"]]);
    expect(h[0]!.why).toContain("빠진 행");
  });
});

describe("판단마다 기대는 자료", () => {
  const held = (k: Parameters<typeof heldBy>[0], x: Partial<AgeInput>) => heldBy(k, sourceHolds({ ...ok, ...x })).map((h) => h.id);
  const old = "20261201";
  it("장부만 보는 판단은 자금계획이 오래돼도 한다", () => {
    expect(held("aging", { plan: old })).toEqual([]);
    expect(held("aging", { book: old })).toEqual(["book"]);
  });
  it("계획과 견주는 판단은 어느 하나만 오래돼도 보류한다", () => {
    expect(held("unplanned-payables", { plan: old })).toEqual(["plan"]);
    expect(held("unplanned-requests", { requests: old, plan: old })).toEqual(["plan", "requests"]);
    expect(held("gap", { projects: old })).toEqual(["projects"]);
    expect(held("invoice", { projects: old })).toEqual(["projects"]);
    expect(held("cash-low", { plan: old })).toEqual(["plan"]);
    expect(held("loan", { book: old })).toEqual(["book"]);
    expect(held("loan", { plan: old })).toEqual([]);
  });
  it("4주 잔액 부족은 자료 일부만 빠졌으면 끄지 않고 표시를 단다(모자란다는 경고를 숨기지 않는다). 오래되면 보류한다", () => {
    const part = sourceHolds({ ...ok, partial: ["requests"] }), aged = sourceHolds({ ...ok, requests: old });
    expect(heldBy("cash-low", part)).toEqual([]);
    expect(partFor("cash-low", part).map((h) => h.id)).toEqual(["requests"]);
    expect(heldNames(part[0]!)).not.toContain("4주 잔액 부족");
    expect(heldNames(aged[0]!)).toContain("4주 잔액 부족");
    expect(partFor("cash-low", aged)).toEqual([]);
    expect(heldBy("unplanned-requests", part)).toHaveLength(1);
  });
});

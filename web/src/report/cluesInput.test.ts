// 차이 원인 추정(gapclues)의 날짜 조건은 모은 자료의 행사 시작일·요청 등록일을 받아야 걸린다(사용자 카드 2026-12-28).
import { expect, it, vi } from "vitest";
import type { ClueInput } from "../calc/gapclues";

const seen: ClueInput[] = [];
vi.mock("../calc/gapclues", async (orig) => { const m = await orig<typeof import("../calc/gapclues")>(); return { ...m, gapClues: (i: ClueInput) => { seen.push(i); return m.gapClues(i); } }; });
const { buildOwn } = await import("./fromCalc");
const { caps } = await import("./judge.test.data");

it("행사 시작일과 요청 등록일을 추정에 넘긴다", () => {
  const c = caps();
  Object.assign(c.intranet_projects!.parts.p!.rows[0] as Record<string, unknown>, { 행사일: "2026-11-08 ~ 2026-11-10" });
  c.intranet_payments = { label: "지급요청", parts: { p: { at: "2026-12-01T00:00:00Z", rows: [{ 번호: "1", quo_num: "9", pro_num: "77", 파트너: "B", 금액: "220", 등록일: "2026-11-05" }] } } } as never;
  buildOwn(c, "20261201", { minCash: null });
  expect(seen[0]!.projects[0]!.start).toBe("20261108");
  expect(seen[0]!.pays[0]!.reg).toBe("20261105");
});

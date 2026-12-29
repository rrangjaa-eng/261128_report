import { describe, expect, it } from "vitest";
import { line } from "../calc/testdata";
import { clientRows, payeeProjects } from "./clients";

const id = (k: string) => k;
describe("clientRows", () => {
  const rows = clientRows({
    sales: [{ tradeCode: "0010", tradeName: "가", amount: 100, byProject: [{ code: "P1", amount: 60 }, { code: "", amount: 40 }] }, { tradeCode: "", tradeName: "코드없음", amount: 5, byProject: [] }],
    purchases: [{ tradeCode: "10", tradeName: "가", amount: 30, byProject: [{ code: "P1", amount: 30 }] }, { tradeCode: "20", tradeName: "나", amount: 70, byProject: [{ code: "P2", amount: 70 }] }],
    ar: [{ tradeCode: "10", tradeName: "가", balance: 40 }, { tradeCode: "30", tradeName: "다", balance: 9 }],
    ap: [{ tradeCode: "20", tradeName: "나", balance: 50 }],
    late: [{ tradeCode: "010", amount: 15 }, { tradeCode: "99", amount: 1 }],
    planIn: [{ key: "t:10", client: "가", due: "2026-12-20", amount: 7 }, { key: "t:10", client: "가", due: "2026-12-10", amount: 3 }, { key: "item:9", client: "가", due: "2026-12-01", amount: 1 }],
    planOut: [{ tradeCode: "20", tradeName: "나", date: "2026-12-31", amount: 30, projects: [{ code: "P1", name: "행사" }] }, { tradeCode: "20", tradeName: "나", date: "2026-12-25", amount: 5, projects: [] }, { tradeCode: "", tradeName: "나", date: "2026-12-01", amount: 1, projects: [] }],
    habits: [{ tradeCode: "10", avgDays: 61.6 }], projectName: (c) => (c === "P1" ? "행사" : ""),
  }, id);
  const by = (c: string) => rows.find((r) => r.client === c)!;
  it("거래처코드(앞 0 뗌)로 매출·매입·미수·미지급을 한 줄에 모은다", () => {
    expect(by("가")).toEqual({ id: "10", key: "t:10", client: "가", sales: 100, purchases: 30, ar: 40, arLate: 15, ap: 0, nextIn: { date: "2026-12-10", amount: 3 }, outs: [], avgDays: 62,
      projects: [{ code: "P1", name: "행사", sales: 60, purchases: 30 }, { code: "", name: "", sales: 40, purchases: 0 }] });
    expect(by("나")).toMatchObject({ purchases: 70, ap: 50, ar: 0 });
  });
  it("다음 입금일이 같은 여러 건은 합쳐 보인다(다른 날 것은 넣지 않음)", () => {
    const base = { sales: [], purchases: [], ar: [], ap: [], late: [], planOut: [], habits: [], projectName: () => "" }, p = (due: string, amount: number) => ({ key: "t:10", client: "가", due, amount });
    expect(clientRows({ ...base, planIn: [p("2026-12-20", 7), p("2026-12-10", 3), p("2026-12-10", 4)] }, id)[0]!.nextIn).toEqual({ date: "2026-12-10", amount: 7 });
  });
  it("앞으로 낼 것은 자금계획 출금을 날짜 순으로, 코드로만 잇는다", () => {
    expect(by("나").outs.map((o) => [o.date, o.amount])).toEqual([["2026-12-25", 5], ["2026-12-31", 30]]);
    expect(by("나").outs[1]!.projects).toEqual([{ code: "P1", name: "행사" }]);
    expect(rows.flatMap((r) => r.outs)).toHaveLength(2);
  });
  it("자금계획에만 있는 거래처도 줄이 생기고, 매출과 취소가 상쇄된 프로젝트는 적지 않는다", () => {
    const base = { sales: [], purchases: [], ar: [], ap: [], late: [], planIn: [], planOut: [], habits: [], projectName: () => "" };
    const r = clientRows({ ...base, sales: [{ tradeCode: "1", tradeName: "가", amount: 5, byProject: [{ code: "P1", amount: 0 }, { code: "P2", amount: 5 }] }],
      planIn: [{ key: "t:8", client: "입", due: "2026-12-20", amount: 7 }, { key: "item:3", client: "항목", due: "2026-12-20", amount: 7 }], planOut: [{ tradeCode: "007", tradeName: "은행", date: "2026-12-31", amount: 9, projects: [] }] }, id);
    expect(r.map((x) => [x.client, x.key, x.outs.length, x.nextIn?.amount ?? null])).toEqual([["가", "t:1", 0, null], ["입", "t:8", 0, 7], ["은행", "t:7", 1, null]]);
    expect(r[0]!.projects.map((p) => p.code)).toEqual(["P2"]);
  });
  it("올해 거래가 없어도 미수가 남은 거래처는 줄이 생긴다", () => { expect(by("다")).toMatchObject({ sales: 0, ar: 9 }); });
  it("코드 없는 줄은 이름으로만 묶고, 모르는 코드의 지난 미수는 버리지 않고 잇지도 않는다", () => {
    expect(by("코드없음")).toMatchObject({ sales: 5, ar: 0 });
    expect(rows.length).toBe(4);
  });
  it("합은 넣은 값과 같다", () => {
    expect(rows.reduce((s, r) => s + r.sales, 0)).toBe(105);
    expect(rows.reduce((s, r) => s + r.ar, 0)).toBe(49);
    expect(rows[0]!.client).toBe("가");
  });
});

describe("payeeProjects", () => {
  it("매입 전표에서 그 거래처의 줄에 적힌 프로젝트만, 겹치면 한 번", () => {
    const l = (tradeCode: string, projectCode: string | null) => ({ ...line("20261105", "3", "45500", 10, 0), tradeCode, projectCode });
    expect(payeeProjects([l("0000000002", "P1"), l("0000000002", "P1"), l("0000000002", "P2"), l("0000000003", "P9"), l("0000000002", null)], "2")).toEqual(["P1", "P2"]);
  });
});

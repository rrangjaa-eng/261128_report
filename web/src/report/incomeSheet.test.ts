import { describe, it, expect } from "vitest";
import { makeSample } from "../mock/sample";
import { incomeRows, renderIncome } from "./incomeSheet";
import type { InvoiceInfo, ReportModel } from "./model";

const info = (key: string): InvoiceInfo => ({ invoice: "2026-10-01", net: 1_000, vat: 100, projects: [{ code: "101", name: "봄 행사" }], key });
const flow = (key: string, date: string, amount: number) => ({ key, date, kind: "들어옴" as const, label: "", amount });
function model(): ReportModel {
  const m = makeSample();
  m.asOf = "2026-12-10"; m.overdue = [];
  const row = (id: string, key: string, due: string, amount: number, in4w = true) => ({ id, key, client: `${key} 상사`, due, amount, in4w });
  m.incoming = { rows: [row("a", "A", "2026-12-20", 1_100), row("b", "B", "2026-12-21", 500), row("c", "C", "2027-01-02", 700), row("d", "D", "2027-02-01", 900, false)],
    of: { a: info("A"), b: info("B"), c: info("C"), d: info("D") }, paid: {} };
  m.lastWeek = { payTotal: 0, opening: 0, low: 0, end4w: 0, overdue: 0, sales: 0, asOf: "2026-12-03", plan: [flow("A", "2026-12-15", 1_100)] } as unknown as ReportModel["lastWeek"];
  return m;
}
const by = (m: ReportModel) => new Map(incomeRows(m).map((r) => [r.id, r]));

describe("입금 예정: 지난 보고와 달라진 까닭", () => {
  it("미뤄진 것·새로 잡힌 것·4주 안으로 들어온 것, 4주 뒤는 견줄 것이 없어 비운다", () => {
    const r = by(model());
    expect([r.get("r-in-a")!.was, r.get("r-in-a")!.why]).toEqual(["2026-12-15", "5일 미뤄졌습니다."]);
    expect([r.get("r-in-b")!.was, r.get("r-in-b")!.why]).toEqual([null, "새로 잡혔습니다."]);
    expect(r.get("r-in-c")!.why).toBe("한 주가 지나 4주 안에 들어왔습니다.");
    expect([r.get("r-in-d")!.g, r.get("r-in-d")!.why]).toEqual([2, ""]);
  });
  it("지난 보고가 없으면 까닭을 적지 않는다", () => {
    const m = model(); m.lastWeek = null;
    expect([...by(m).values()].every((r) => r.why === "" && r.was === null)).toBe(true);
  });
  it("같은 거래처 일정이 여럿 바뀌면 어느 것인지 짐작하지 않는다", () => {
    const m = model();
    m.incoming!.rows.push({ id: "a2", key: "A", client: "A 상사", due: "2026-12-22", amount: 300, in4w: true });
    m.incoming!.of.a2 = info("A");
    m.lastWeek!.plan = [flow("A", "2026-12-15", 5), flow("A", "2026-12-16", 6)];
    expect(by(m).get("r-in-a2")!.why).toContain("하나로 정하지 못했습니다");
  });
  it("계산서를 못 이은 줄은 「—」, 표 밖 문장의 합은 줄의 합", () => {
    const m = model(); m.incoming!.rows.forEach((r) => { r.amount *= 10_000; }); m.incoming!.of.b = { invoice: null, net: null, vat: null, projects: [], key: "B" };
    const h = renderIncome(m);
    expect(h.match(/id="r-in-b"[\s\S]*?<\/tr>/)![0]).toContain('data-l="계산서">—');
    expect(h).toContain("4주 안에 3건, 23,000,000원이 들어옵니다");
  });
});

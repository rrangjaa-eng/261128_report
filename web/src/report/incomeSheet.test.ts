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

describe("연체 외상매출금을 누르면 늦은 곳의 목록(문제 분석 7-1)", () => {
  const tpl = (m: ReturnType<typeof makeSample>) => renderIncome(m).match(/<template class="proof-t" data-key="ar"[\s\S]*?<\/template>/)?.[0] ?? "";
  const r = (id: string, daysLate: number, amount: number) => ({ id, key: id, client: id, amount, dueDate: "2026-10-01", daysLate });
  it("늦은 곳마다 한 줄, 오래 늦은 것부터, 합계는 보고서의 연체 금액과 같다. 「화면에서 보기」는 맨 위 줄로", () => {
    const m = makeSample(); m.overdue = [r("늦은곳", 5, 100), r("오래된곳", 61, 2_000), r("한달넘은곳", 31, 30)];
    const h = tpl(m), body = h.slice(h.indexOf("<tbody>"));
    expect([...body.matchAll(/<tr[^>]*><td>([^<]+)/g)].map((x) => x[1])).toEqual(["오래된곳", "한달넘은곳", "늦은곳"]);
    expect(body).toContain("<b>61일</b>"); expect(body).toContain("<td class=\"n\">5일</td>");
    expect(h).toContain("합계 3건"); expect(h).toContain("2,130");
    expect(h).toContain('data-go="#own/ar-오래된곳"');
    expect(renderIncome(m)).toMatch(/<tr id="r-ar"><td>늦은 날수/);   // 표의 합계(입금 예정 전부)를 연체라고 보이지 않는다
  });
  it("자금계획에 입금 날짜가 없는 오래된 미수(조언이 말한 곳)도 함께 보인다", () => {
    const m = makeSample(); m.judged = [{ topic: "미수", target: "1", name: "계획없는곳", rule: "ar-late", state: "물어볼 것", why: "계획없는곳 미수 5원이 60일 넘게 남아 있습니다." }, { topic: "미수", target: "2", name: "답한곳", rule: "ar-late", state: "끝남", why: "" }];
    expect(tpl(m)).toContain("계획없는곳 미수 5원이 60일 넘게 남아 있습니다."); expect(tpl(m)).not.toContain("답한곳");
  });
  it("늦은 것이 없으면 없다고 말한다", () => { const m = makeSample(); m.overdue = []; m.judged = []; expect(tpl(m)).toContain("약속한 날이 지난 입금이 없습니다."); });
});

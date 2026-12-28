import { describe, expect, it } from "vitest";
import { invoiceGap } from "./invoicegap";
import { parseProjects } from "./projects";
import { lineId } from "./util";
import type { JournalLine } from "./journal";

let n = 0;
/** 가짜 전표 한 줄. rev = 매출, adv = 선수금(둘 다 대변이 +), cost = 원가. */
const L = (kind: "rev" | "adv" | "cost", code: string | null, amt: number, date = "20261110"): JournalLine => {
  const plus = kind === "cost" ? amt > 0 : amt < 0;
  return { date, voucher: `v${++n}`, seq: `${n}`, account: { rev: "40100", adv: "25900", cost: "45500" }[kind], accountName: { rev: "용역매출", adv: "선수금", cost: "외주용역비" }[kind],
    debit: plus ? Math.abs(amt) : 0, credit: plus ? 0 : Math.abs(amt), tradeCode: "1", tradeName: "가상거래처", remark: "", project: code ? `[1][${code}] 가상` : "", projectCode: code, wehagoProject: null, dept: "", deptCode: null, deptName: "" };
};
const P = (code: string, 계산서: string, 행사일 = "2026-10-01", 클라이언트 = "가상거래처") => ({ 행사명: `[${code}] 행사 ${code}`, 클라이언트, 행사일, 계산서, 견적금액: "1,000", 실행가: "500" });
const run = (ps: Record<string, string>[], lines: JournalLine[], prev: JournalLine[] = [], old: string[] | null = null) => {
  const { items } = parseProjects(ps);
  return invoiceGap(items, [...prev, ...lines], "20261231", old && new Set(old));
};

describe("인트라넷 계산서 금액과 장부 매출이 다른 프로젝트", () => {
  it("차이 = 장부 − 인트라넷 계산서. 같은 곳은 줄 없이 수만 센다", () => {
    const g = run([P("A", "1,000"), P("B", "700"), P("C", "300")], [L("rev", "A", 1000), L("rev", "B", 500), L("rev", "C", 450)]);
    expect(g.rows.map((r) => [r.code, r.invoiced, r.revenue, r.diff])).toEqual([["B", 700, 500, -200], ["C", 300, 450, 150]]);
    expect(g.n).toBe(3);
  });
  it("행사 시작 전이라도 계산서가 나갔는데 장부 매출이 다르면 보인다", () => {
    expect(run([P("A", "900", "2027-02-01")], [L("rev", "A", 400)]).rows.map((r) => [r.code, r.diff])).toEqual([["A", -500]]);
    expect(run([P("A", "0", "2027-02-01")], []).rows).toEqual([]);
  });
  it("행사 전 계산서가 이 코드의 선수금으로 잡혀 있으면 맞는 것이고, 다른 코드에 잡혀 있으면 다른 것이다", () => {
    expect(run([P("A", "900", "2027-02-01")], [L("adv", "A", 900)]).rows).toEqual([]);
    expect(run([P("A", "900", "2027-02-01")], [L("adv", "Z", 900)]).rows.map((r) => [r.code, r.advance, r.diff])).toEqual([["A", 0, -900]]);
  });
  it("선수금을 매출로 바꾼 뒤에는 두 번 세지 않는다", () => {
    expect(run([P("A", "900")], [L("adv", "A", 900, "20261001"), L("adv", "A", -900), L("rev", "A", 900)]).rows).toEqual([]);
  });
  it("해를 넘긴 프로젝트는 작년 장부 매출도 더한다", () => {
    expect(run([P("A", "900")], [L("rev", "A", 400)], [L("rev", "A", 500, "20251220")]).rows).toEqual([]);
  });
  it("세 해에 걸친 프로젝트도 첫해 매출과 선수금부터 센다(2028년에 보아도 맞다)", () => {
    const at = (ls: JournalLine[]) => invoiceGap(parseProjects([P("A", "900")]).items, ls, "20281231", null).rows;
    expect(at([L("rev", "A", 200, "20261220"), L("rev", "A", 500, "20270301"), L("rev", "A", 200, "20280110")])).toEqual([]);
    expect(at([L("adv", "A", 900, "20261220"), L("adv", "A", -900, "20270301"), L("rev", "A", 900, "20270301")])).toEqual([]);
  });
  it("끝 날 뒤로 미리 넣은 전표는 매출도 선수금도 근거도 세지 않는다", () => {
    const ls = [L("adv", "A", 900, "20261220"), L("adv", "A", -900, "20270105"), L("rev", "A", 900, "20270105")];
    expect(run([P("A", "900")], ls).rows).toEqual([]);
    expect(run([P("A", "0")], ls).rows.map((r) => [r.advance, r.revenue, r.lines.length])).toEqual([[900, 0, 1]]);
  });
  it("근거 전표는 매출과 선수금 줄뿐이고 합이 장부 금액과 같다", () => {
    const ls = [L("rev", "A", 400), L("rev", "A", -100), L("adv", "A", 50), L("cost", "A", 77), L("rev", "B", 9)], r = run([P("A", "900")], ls).rows[0]!;
    expect(r.lines).toEqual(ls.slice(0, 3).map(lineId));
    expect([r.revenue, r.advance, r.diff]).toEqual([300, 50, -550]);
  });
  it("빈 계산서 칸은 0원이고, 못 읽은 칸은 0원으로 세지 않고 따로 알린다", () => {
    const g = run([P("A", ""), P("B", "발행")], [L("rev", "A", 400), L("rev", "B", 400)]);
    expect(g.rows.map((r) => [r.code, r.diff])).toEqual([["A", 400]]);
    expect(g.unread).toEqual(["B"]);
  });
  it("인트라넷에 같은 번호가 둘이면 계산서 금액을 더해 견준다", () => {
    expect(run([P("A", "300"), P("A", "200")], [L("rev", "A", 500)]).rows).toEqual([]);
  });
  it("올해 장부에 매출·선수금이 있는데 지금·예전 인트라넷 목록에 모두 없는 코드도 보인다", () => {
    const ls = [L("adv", "Z", 900), L("rev", "OLD", 300), L("rev", "A", 100)];
    expect(run([P("A", "100")], ls, [], ["OLD"]).rows.map((r) => [r.code, r.name, r.client, r.listed, r.invoiced, r.advance, r.diff])).toEqual([["Z", "가상", "가상거래처", false, 0, 900, 900]]);
    expect(run([P("A", "100")], ls).rows).toEqual([]);   // 예전 목록이 없으면 예전 프로젝트인지 몰라 묻지 않는다
  });
  it("작년 전표만 있거나 매출·선수금 합이 0원인 목록 밖 코드는 보이지 않는다", () => {
    expect(run([P("A", "")], [L("adv", "Z", 900), L("adv", "Z", -900)], [L("rev", "Y", 500, "20251220")], []).rows).toEqual([]);
    expect(run([P("A", "")], [L("adv", "Z", 200)], [L("rev", "Z", 500, "20251220")], []).rows.map((r) => [r.revenue, r.advance])).toEqual([[500, 200]]);
  });
});

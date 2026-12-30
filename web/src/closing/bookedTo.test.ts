// 결산·세금 「지금까지」는 장부에 넣은 올해 전표 전부(기준일 뒤 날짜로 미리 넣은 것도, 사용자 카드 2026-12-17).
// 위하고 결산자료입력 당기순이익과 같게. 연말 예상도 그 장부에서 시작해 아직 없는 몫만 더한다(사용자 카드 2026-12-24).
import { describe, it, expect } from "vitest";
import { buildClosing } from "./build";
import { renderClosing } from "./sheet";
import type { Captures } from "../localstore";

const j = (da_date: string, no_acct: string, cd_acctit: string, nm_acctit: string, mn_bungae1: number, mn_bungae2: number) =>
  ({ da_date, no_acct, cd_acctit, nm_acctit, mn_bungae1, mn_bungae2, nm_remark: "", nm_project: "" });
const rows = (y: number, future: boolean) => [
  j(`${y}1105`, "1", "10800", "외상매출금", 100_000_000, 0), j(`${y}1105`, "1", "40100", "용역매출", 0, 100_000_000),
  j(`${y}1110`, "2", "80200", "직원급여", 10_000_000, 0), j(`${y}1110`, "2", "10300", "보통예금", 0, 10_000_000),
  j(`${y}1210`, "3", "83100", "지급수수료", 1_000_000, 0), j(`${y}1210`, "3", "10300", "보통예금", 0, 1_000_000),
  ...(future ? [
    j(`${y}1218`, "1", "80600", "퇴직급여", 5_000_000, 0), j(`${y}1218`, "1", "26200", "미지급비용", 0, 5_000_000),
    j(`${y}1221`, "1", "93100", "이자비용", 300_000, 0), j(`${y}1221`, "1", "10300", "보통예금", 0, 300_000),
  ] : []),
];
const cap = (y: number, future: boolean): Captures => ({ wehago_journal: { label: "분개장", parts: { a: { at: "x", rows: rows(y, future) as never[] } } } });

describe("결산 「지금까지」 = 넣은 올해 전표 전부", () => {
  for (const y of [2026, 2027, 2028, 2029, 2030]) {
    const m = buildClosing(cap(y, true), {}, `${y}1217`)!;
    const base = buildClosing(cap(y, false), {}, `${y}1217`)!;
    it(`${y}: 12/18·12/21 날짜 전표도 지금까지 손익에 든다`, () => {
      expect(m.st.pretax).toBe(100_000_000 - 10_000_000 - 1_000_000 - 5_000_000 - 300_000);
      expect(m.now.pretax).toBe(m.st.pretax);
    });
    it(`${y}: 기준일(지난 기간)은 오늘까지 마지막 전표 날 그대로`, () => {
      expect(m.asOf).toBe(`${y}1210`);
      expect(m.st.asOf).toBe(`${y}1210`);
      expect(m.st.to).toBe(`${y}1221`);
      expect(m.st.months).toBe(12);
      expect(m.st.elapsed).toBeCloseTo(11 + 21 / 31, 6);   // 지난 기간도 센 마지막 날(12/21)까지(한도 나누기와 센 전표 기간이 같게)
    });
    it(`${y}: 재무상태도 넣은 전표 전부(미지급비용)`, () => {
      expect(m.st.balances.get("26200")?.balance).toBe(5_000_000);
    });
    it(`${y}: 연말 예상은 지금까지 장부 전부 + 남은 몫(판관비 = 11월 실제 − 12월에 이미 넣은 것)`, () => {
      expect(m.remain.sga).toBe(10_000_000 - 1_000_000 - 5_000_000);
      expect(m.yearEnd.pretax).toBe(m.st.pretax - 4_000_000);
      expect(base.remain.sga).toBe(10_000_000 - 1_000_000);
      // 판관비는 미리 넣으면 남은 몫이 그만큼 줄어 연말 예상이 그대로, 예상하지 않는 영업외비용(이자)만 더 빠진다.
      expect(m.yearEnd.pretax).toBe(base.yearEnd.pretax - 300_000);
    });
  }
});

// 사용자 카드 2026-12-24 「12월 장부까지 반영」: 진행 중인 달에 낸 계산서가 연말 예상에서 빠지면 안 된다.
describe("연말 예상은 진행 중인 달 장부까지 반영한다", () => {
  const p = (y: number, day: string, v: string, code: string, amt: number) => [
    { ...j(`${y}${day}`, v, "10800", "외상매출금", amt, 0), nm_project: `[W${v}][${code}] 행사` }, { ...j(`${y}${day}`, v, "40100", "용역매출", 0, amt), nm_project: `[W${v}][${code}] 행사` }];
  const pj = (n: string, code: string, y: number, quote: number) => ({ 번호: n, 행사명: `[${code}] 행사`, 클라이언트: "A", 팀: "1팀", 행사일: `${y}-12-05`, 계산서: "", 견적금액: String(quote), 실행가: "" });
  const mk = (y: number, extra: unknown[]): Captures => ({
    wehago_journal: { label: "분개장", parts: { a: { at: "x", rows: [...rows(y, false), ...extra] as never[] } } },
    intranet_projects: { label: "프로젝트", parts: { p: { at: "x", rows: [pj("1", "P1", y, 30_000_000), pj("2", "P2", y, 20_000_000)] as never[] } } },
  });
  for (const y of [2026, 2027, 2028, 2029, 2030]) {
    // P1 은 12월에 다 냄, P2 는 견적보다 많이 냄, 코드 없는 매출도 있음.
    const inv = [...p(y, "1207", "21", "P1", 30_000_000), ...p(y, "1208", "22", "P2", 23_000_000), j(`${y}1209`, "23", "10800", "외상매출금", 7_000_000, 0), j(`${y}1209`, "23", "40100", "용역매출", 0, 7_000_000)];
    const m = buildClosing(mk(y, inv), {}, `${y}1217`)!, before = buildClosing(mk(y, []), {}, `${y}1217`)!;
    it(`${y}: 계산서를 내기 전에는 견적이 남은 매출, 낸 뒤에는 장부 매출(두 번 세지 않음)`, () => {
      expect(before.remain.revenue).toBe(50_000_000);
      expect(m.remain.revenue).toBe(0);
      expect(m.outlook.end.revenue).toBe(100_000_000 + 30_000_000 + 23_000_000 + 7_000_000);
    });
    it(`${y}: 연말 예상 매출은 지금까지 장부 매출보다 작지 않고, 법인세 예상·올해 전망·신용평가가 같은 값`, () => {
      expect(m.outlook.end.revenue).toBeGreaterThanOrEqual(m.st.revenue);
      expect(m.outlook.ytd).toEqual({ revenue: m.st.revenue, operating: m.st.operating });
      expect(m.yearEnd.steps[0]!.amount).toBe(m.outlook.end.revenue);
      expect(m.credit.ratios.find((r) => r.key === "size")!.value).toBe(m.outlook.end.revenue);
      expect(m.outlook.basis).toBe(m.st.to);
      // 대표 보고 연말 전망의 근거(사용자 2026-12-30): 확정·남은 몫의 줄을 함께 넘기고, 더하면 전망과 같다.
      const f = m.outlook.from!;
      expect(f.revenue + f.remain.projects.reduce((s, p) => s + p.revenue, 0)).toBe(m.outlook.end.revenue);
      expect(f.revenue - f.cogs - f.sga + f.remain.revenue - f.remain.projects.reduce((s, p) => s + p.cost, 0) - f.remain.sga).toBeCloseTo(m.outlook.end.operating, 0);
    });
    // 문제 분석 5-7: 예산 서류의 「올해 예상」은 팀을 모르는 프로젝트까지 넣어 법인세 서류의 연말 예상과 같다.
    it(`${y}: 내년 예산 서류의 올해 예상 = 올해 전망(매출·영업이익)`, () => {
      for (const x of [m, before]) {
        expect(x.plan.base.revenue).toBeCloseTo(x.outlook.end.revenue, 0);
        expect(x.plan.base.profit).toBeCloseTo(x.outlook.end.operating, 0);
      }
    });
    // 12/31 날짜로 미리 넣은 전표가 있어도 12월 31일 당일은 아직 안 끝난 달: 남은 몫이 하루 만에 사라지면 안 된다.
    const eve = [j(`${y}1231`, "31", "83100", "지급수수료", 1_000, 0), j(`${y}1231`, "31", "10300", "보통예금", 0, 1_000)];
    it(`${y}: 12월 31일 당일에도 아직 장부에 없는 몫은 그대로 남는다(12/30 과 같음)`, () => {
      const a = buildClosing(mk(y, eve), {}, `${y}1230`)!, b = buildClosing(mk(y, eve), {}, `${y}1231`)!;
      expect(b.yearBasis).toEqual({ date: `${y}1130`, closedOnly: true });
      expect([b.remain.revenue, b.remain.cogs, b.remain.sga]).toEqual([50_000_000, 0, 10_000_000 - 1_000_000 - 1_000]);
      expect(b.yearEnd.pretax).toBe(a.yearEnd.pretax);
    });
    it(`${y}: 12월이 지나면(다음 해 1월) 남은 몫 없이 장부 그대로`, () => {
      const e = buildClosing(mk(y, [...inv, ...eve]), {}, `${y + 1}0105`)!;
      expect(e.remain.method).toBe("없음");
      expect(e.yearEnd.pretax).toBe(e.st.pretax);
      expect(e.outlook.end.revenue).toBe(e.st.revenue);
    });
  }
  it("감가상각비: 한 해 금액을 모르면 끝난 달까지 속도로 한 해를 세고, 이번 달에 이미 넣은 것은 두 번 빼지 않는다", () => {
    const d = (day: string, v: string, amt: number) => [j(`2026${day}`, v, "81800", "감가상각비", amt, 0), j(`2026${day}`, v, "10300", "보통예금", 0, amt)];
    const m = buildClosing(mk(2026, [...d("1120", "41", 11_000_000), ...d("1212", "42", 1_000_000)]), {}, "20261217")!;
    expect(m.yearEnd.dep).toMatchObject({ booked: 12_000_000, year: 12_000_000, adj: 0 });
    const more = buildClosing(mk(2026, [...d("1120", "41", 11_000_000), ...d("1212", "42", 5_000_000)]), {}, "20261217")!;
    expect(more.yearEnd.dep).toMatchObject({ booked: 16_000_000, year: 16_000_000, adj: 0 });   // 장부보다 작게 되돌리지 않음
  });
  it("세무조정(접대비 등 비용 속도)은 끝난 달까지 속도로 세되 지금까지 장부보다 작지 않다", () => {
    const m = buildClosing(mk(2026, [j("20261212", "51", "93300", "기부금", 9_000_000, 0), j("20261212", "51", "10300", "보통예금", 0, 9_000_000)]), {}, "20261217")!;
    expect(m.adjYear.find((a) => a.id === "donation")?.amount).toBe(9_000_000);
  });
  it("주주 급여도 끝난 달 속도로 세되 지금까지 장부보다 작지 않다", () => {
    const w = (day: string, v: string, code: string, amt: number) => ({ ...j(`2026${day}`, v, "80200", "직원급여", amt, 0), nm_emp: `[${code}]갑` });
    const m = buildClosing(mk(2026, [w("1125", "61", "0001", 11_000_000), w("1212", "62", "0001", 30_000_000), w("1212", "63", "0002", 2_000_000)]), {}, "20261217")!;
    expect(m.employees.map((e) => [e.code, e.paid])).toEqual([["0001", 41_000_000], ["0002", 2_000_000]]);
  });
  it("예산 화면의 달 표시는 금액을 센 달(12월)까지", () => {
    const h = renderClosing(buildClosing(mk(2026, p(2026, "1207", "21", "P1", 30_000_000)), {}, "20261217")!, { part: "budget" });
    expect(h).toContain("2026년 1~12월 매출");
    expect(h).not.toContain("2026년 1~11월 매출");
  });
  it("신용평가 매출액증가율: 미리 넣은 전표까지 세면 작년도 같은 날까지", () => {
    const pl = (d: string, v: string, amt: number) => [j(d, v, "10800", "외상매출금", amt, 0), j(d, v, "40100", "용역매출", 0, amt)];
    const months = (y: number) => Array.from({ length: 12 }, (_, k) => pl(`${y}${String(k + 1).padStart(2, "0")}10`, "1", 10_000_000)).flat();
    const prev = [...months(2025), ...pl("20251220", "2", 50_000_000)];
    const cur = [...months(2026), ...pl("20261220", "72", 50_000_000)];
    const c = { wehago_journal: { label: "분개장", parts: { a: { at: "x", rows: cur as never[] } } }, wehago_journal_prev: { label: "작년", parts: { a: { at: "x", rows: prev as never[] } } } } as Captures;
    const m = buildClosing(c, {}, "20261217")!;
    expect(m.st.to).toBe("20261220");
    expect(m.credit.ratios.find((r) => r.key === "growth")?.value).toBe(0);
  });
  it("신용평가 매출액증가율: 기준일 뒤 날짜는 올해도 작년도 세지 않는다(2026-12-24 전수 조사)", () => {
    const pl = (d: string, v: string, amt: number) => [j(d, v, "10800", "외상매출금", amt, 0), j(d, v, "40100", "용역매출", 0, amt)];
    const months = (y: number) => Array.from({ length: 12 }, (_, k) => pl(`${y}${String(k + 1).padStart(2, "0")}10`, "1", 10_000_000)).flat();
    const c = { wehago_journal: { label: "분개장", parts: { a: { at: "x", rows: [...months(2026), ...pl("20261231", "72", 1_000_000)] as never[] } } },
      wehago_journal_prev: { label: "작년", parts: { a: { at: "x", rows: [...months(2025), ...pl("20251228", "2", 50_000_000)] as never[] } } } } as Captures;
    expect(buildClosing(c, {}, "20261217")!.credit.ratios.find((r) => r.key === "growth")?.value).toBe(0);
  });
  it("신용평가 매출액증가율: 작년 장부는 견주는 달(기준 달)까지만 있으면 된다(미리 넣은 달까지 찾지 않음)", () => {
    const pl = (d: string, v: string, amt: number) => [j(d, v, "10800", "외상매출금", amt, 0), j(d, v, "40100", "용역매출", 0, amt)];
    const months = (y: number) => Array.from({ length: 11 }, (_, k) => pl(`${y}${String(k + 1).padStart(2, "0")}10`, "1", 10_000_000)).flat();
    const c = { wehago_journal: { label: "분개장", parts: { a: { at: "x", rows: [...months(2026), ...pl("20261231", "72", 1_000_000)] as never[] } } },
      wehago_journal_prev: { label: "작년", parts: { a: { at: "x", rows: months(2025) as never[] } } } } as Captures;
    expect(buildClosing(c, {}, "20261117")!.credit.ratios.find((r) => r.key === "growth")?.value).toBe(0);
  });
  it("대손충당금은 지금까지 장부의 매출채권으로 센다(연말 예상 매출과 같은 끝날)", () => {
    const m = buildClosing(mk(2026, p(2026, "1207", "21", "P1", 30_000_000)), {}, "20261217")!;
    expect(m.badDebt.receivables).toBe(130_000_000);
  });
});

// 2026-12-24 전수 조사: 12/31 날짜로 미리 넣은 전표가 있는 장부를 12/24 에 받고 그 뒤 다시 받지 않으면, 기준일이 받은 날보다 뒤로 가 남은 몫이 사라지던 것.
describe("기준일은 장부를 받은 날보다 뒤로 가지 않는다", () => {
  for (const y of [2026, 2027, 2028, 2029, 2030]) {
    const c: Captures = { wehago_journal: { label: "분개장", parts: { a: { at: `${y}-12-24T01:00:00Z`, rows: [...rows(y, true), j(`${y}1231`, "9", "83100", "지급수수료", 1_000, 0), j(`${y}1231`, "9", "26200", "미지급비용", 0, 1_000)] as never[] } } } };
    const at = (day: string) => buildClosing(c, {}, day)!;
    it(`${y}: 12/24 에 받은 장부는 언제 열어도 같은 기준일·같은 연말 예상`, () => {
      const a = at(`${y}1224`);
      for (const day of [`${y}1231`, `${y + 1}0105`]) {
        const b = at(day);
        expect(b.asOf).toBe(`${y}1221`);
        expect(b.remain.method).toBe("예상");
        expect(b.yearEnd.pretax).toBe(a.yearEnd.pretax);
      }
    });
    it(`${y}: 다음 해에 다시 받으면 한 해가 끝난 장부`, () => {
      const c2: Captures = { wehago_journal: { label: "분개장", parts: { a: { ...c.wehago_journal!.parts.a!, at: `${y + 1}-01-04T01:00:00Z` } } } };
      expect(buildClosing(c2, {}, `${y + 1}0105`)!.remain.method).toBe("없음");
    });
  }
});

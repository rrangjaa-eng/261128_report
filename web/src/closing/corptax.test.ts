import { describe, it, expect } from "vitest";
import { statementsFrom } from "./statements";
import { taxAdjustments, estimateTax, depreciationInput, rateLabel } from "./corptax";
import { baseRule, setRuleState } from "./rules";
import type { JournalLine } from "../calc/journal";
import { line } from "../calc/testdata";

// 손자료(실제 금액 아님). 6월 말 기준 = 반년.
const L = (date: string, v: string, account: string, d: number, c: number, accountName = "", remark = ""): JournalLine =>
  ({ ...line(date, v, account, d, c), accountName, remark });
const lines = [
  L("20260105", "1", "10800", 1_000_000_000, 0), L("20260105", "1", "40100", 0, 1_000_000_000, "용역매출"),
  L("20260110", "2", "81300", 30_000_000, 0, "접대비"), L("20260110", "2", "10300", 0, 30_000_000),
  L("20260111", "3", "81700", 200_000, 0, "세금과공과", "주정차 과태료"), L("20260111", "3", "10300", 0, 200_000),
  L("20260112", "4", "93300", 1_000_000, 0, "기부금"), L("20260112", "4", "10300", 0, 1_000_000),
  L("20260113", "5", "13400", 10_000_000, 0, "가지급금"), L("20260113", "5", "10300", 0, 10_000_000),
];
const st = statementsFrom([], lines, "20260630");

describe("세무조정 어림", () => {
  const adj = taxAdjustments(st, lines, {});
  const by = (id: string) => adj.find((a) => a.id === id)!;
  it("기업업무추진비: 반년 한도(기본 1,800만 + 매출의 0.3%)를 넘는 몫을 더한다", () => {
    expect(by("entertain").amount).toBe(30_000_000 - (18_000_000 + 3_000_000));
    expect(by("entertain").include).toBe(true);
    expect(by("entertain").lines[0]!.voucher).toBe("2");
    expect(by("entertain").ref.law).toBe("법인세법");
  });
  it("벌금·과태료는 적요로 찾아 더한다", () => {
    expect(by("penalty").amount).toBe(200_000);
    expect(by("penalty").lines).toHaveLength(1);
  });
  it("기부금은 한도 계산을 세무사에게 — 확인 필요, 합계에 안 넣음", () => {
    expect(by("donation").status).toBe("확인 필요");
    expect(by("donation").include).toBe(false);
  });
  it("가지급금 인정이자: 답이 없으면 확인 필요, '예'면 넣음", () => {
    expect(by("officer-loan").include).toBe(false);
    const yes = taxAdjustments(st, lines, { officerLoan: "예" }).find((a) => a.id === "officer-loan")!;
    expect(yes.include).toBe(true);
    expect(yes.amount).toBe(Math.round(10_000_000 * 0.046 * 6 / 12));
  });
  it("가지급금 관련 지급이자: 이자비용 × 가지급금 ÷ 차입금, '예'일 때만 넣음", () => {
    // 손계산: 차입금 5,000만, 이자비용 200만, 가지급금 1,000만 → 200만 × 1,000/5,000 = 40만.
    const more = [...lines,
      L("20260102", "6", "10300", 50_000_000, 0), L("20260102", "6", "26000", 0, 50_000_000, "단기차입금"),
      L("20260620", "7", "93100", 2_000_000, 0, "이자비용"), L("20260620", "7", "10300", 0, 2_000_000)];
    const s2 = statementsFrom([], more, "20260630");
    const none = taxAdjustments(s2, more, {}).find((a) => a.id === "officer-loan-interest")!;
    expect(none.include).toBe(false);
    expect(none.status).toBe("확인 필요");
    const yes = taxAdjustments(s2, more, { officerLoan: "예" }).find((a) => a.id === "officer-loan-interest")!;
    expect(yes.include).toBe(true);
    expect(yes.amount).toBe(400_000);
    // 차입금이 없으면 항목 자체가 없다.
    expect(by("officer-loan-interest")).toBeUndefined();
  });
  it("달 중간 기준일이면 그달을 다 지난 것으로 보지 않는다(12월 2일 = 11.06달, 12달 아님)", () => {
    const s3 = statementsFrom([], lines, "20261202");
    expect(s3.months).toBe(12);
    expect(s3.elapsed).toBeCloseTo(11 + 2 / 31, 10);
    // 연말 어림은 남은 달 예상이 없으면 장부 그대로(12달로 늘리지 않음, 2026-12-17).
    const e = estimateTax(s3, [], { yearEnd: true });
    expect(e.pretax).toBe(s3.pretax);
    // 달 끝이면 예전과 같다.
    expect(statementsFrom([], lines, "20260630").elapsed).toBe(6);
  });
  it("세전이익 위에 매출·원가·판관비·영업외 손익을 보인다(연말 어림도 늘리지 않음)", () => {
    const amt = (e: ReturnType<typeof estimateTax>, l: string) => e.steps.find((x) => x.label === l)?.amount;
    const now = estimateTax(st, [], {}), ye = estimateTax(st, [], { yearEnd: true });
    expect(now.steps.map((x) => x.label).slice(0, 9)).toEqual(["매출", "− 매출원가", "− 판관비", "= 영업이익", "+ 영업외수익", "− 영업외비용", "± 감가상각비(결산 때 반영할 것)", "− 대손상각비(충당금 설정)", "= 세전이익"]);
    expect(amt(now, "매출")).toBe(1_000_000_000);
    expect(amt(now, "− 판관비")).toBe(-30_200_000);
    expect(amt(now, "− 영업외비용")).toBe(-1_000_000);
    expect(amt(ye, "매출")).toBe(1_000_000_000);       // 남은 달 예상이 없으면 장부 그대로(× 2 하지 않음)
    expect(amt(ye, "= 세전이익")).toBe(ye.pretax);
  });
  const dl = [...lines, L("20260630", "9", "81800", 3_000_000, 0, "감가상각비"), L("20260630", "9", "20900", 0, 3_000_000)];
  const ds = statementsFrom([], dl, "20260630");
  const depRow = (e: ReturnType<typeof estimateTax>) => e.steps.find((x) => x.label.startsWith("± 감가상각비"))!.amount;
  it("감가상각비: 한 해 금액(대장·장부 계산)을 알면 연말 = max(한 해, 올해 장부), 장부에 넣은 값과의 차이를 한 줄로", () => {
    const dep = depreciationInput(ds, dl, { annual: 24_000_000, source: "고정자산관리대장", why: "대장" });
    expect(dep).toMatchObject({ booked: 3_000_000, annual: 24_000_000 });
    const ye = estimateTax(ds, [], { yearEnd: true, dep });
    expect(depRow(ye)).toBe(3_000_000 - 24_000_000);           // 장부에 넣은 300만 → 한 해 2,400만
    expect(ye.pretax).toBe(estimateTax(ds, [], { yearEnd: true }).pretax - 21_000_000);
    expect(ye.dep.year).toBe(24_000_000);
  });
  it("감가상각비: 지금까지 칸은 한 해 금액 × 지난 달/12 까지 채운다(장부가 더 크면 그대로)", () => {
    const dep = depreciationInput(ds, dl, { annual: 24_000_000, source: "장부로 계산", why: "" });
    expect(depRow(estimateTax(ds, [], { dep }))).toBe(3_000_000 - 12_000_000);
    const small = depreciationInput(ds, dl, { annual: 2_000_000, source: "장부로 계산", why: "" });
    expect(depRow(estimateTax(ds, [], { dep: small }))).toBe(0);
  });
  it("감가상각비: 작년 장부만 알면 max(지금 속도로 1년, 작년, 올해 장부), 지금까지 칸은 그대로", () => {
    const dep = depreciationInput(ds, dl, { annual: 10_000_000, source: "작년 장부", why: "" });
    expect(depRow(estimateTax(ds, [], { yearEnd: true, dep }))).toBe(3_000_000 - 10_000_000);
    expect(depRow(estimateTax(ds, [], { dep }))).toBe(0);
    const low = depreciationInput(ds, dl, { annual: 1_000_000, source: "작년 장부", why: "" });
    expect(depRow(estimateTax(ds, [], { yearEnd: true, dep: low }))).toBe(3_000_000 - 6_000_000);   // 지금 속도(300만 × 2)가 가장 큼
  });
  it("대손충당금: 지금까지와 연말 어림 모두 같은 금액을 이익에서 뺀다(사용자 2026-12-28)", () => {
    const now0 = estimateTax(st, []), now = estimateTax(st, [], { badDebt: 5_000_000 }), ye0 = estimateTax(st, [], { yearEnd: true });
    const ye = estimateTax(st, [], { yearEnd: true, badDebt: 5_000_000 });
    const amt = (e: ReturnType<typeof estimateTax>) => e.steps.find((x) => x.label.startsWith("− 대손상각비(충당금 설정)"))!.amount;
    expect(amt(ye)).toBe(-5_000_000);
    expect(amt(now)).toBe(-5_000_000);
    expect(now.pretax).toBe(now0.pretax - 5_000_000);
    expect(ye.pretax).toBe(ye0.pretax - 5_000_000);
    for (const e of [now, ye]) expect(e.steps.find((x) => x.key === "baddebt")!.note).toContain("결산 때 쌓기로 고름");
    expect(now.steps.find((x) => x.key === "pretax")!.note).toContain("대손상각비 줄");
    expect(now0.steps.find((x) => x.key === "baddebt")!.note).toContain("쌓지 않음으로 계산");
  });
  it("감가상각비: 한 해 금액을 모르면 늘린 값 그대로(줄은 0)", () => {
    const dep = depreciationInput(st, lines, { annual: null, source: "없음", why: "없음" });
    expect(dep).toMatchObject({ booked: 0, annual: null });
    const ye = estimateTax(st, [], { yearEnd: true, dep });
    expect(ye.pretax).toBe(estimateTax(st, [], { yearEnd: true }).pretax);
  });
  it("중소기업이 아니라고 답하면 기본 한도가 1,200만(연)", () => {
    const a = taxAdjustments(st, lines, { sme: false }).find((x) => x.id === "entertain")!;
    expect(a.amount).toBe(30_000_000 - (6_000_000 + 3_000_000));
  });
});

describe("법인세 예상", () => {
  const adj = taxAdjustments(st, lines, {});
  it("과세표준 = 세전이익 + 넣은 세무조정 − 이월결손금", () => {
    const e = estimateTax(st, adj, { carryLoss: 100_000_000 });
    const added = 9_000_000 + 200_000;
    expect(e.base).toBe(st.pretax + added - 100_000_000);
    expect(e.computed).toBeGreaterThan(0);
    expect(e.local).toBe(Math.floor(e.computed * 0.1 / 10) * 10);
  });
  it("지방소득세는 감면·공제 전 산출세액의 10%(감면을 받아도 줄지 않음)", () => {
    const plain = estimateTax(st, adj, {});
    const cut = estimateTax(st, adj, { credits: [{ id: "x", amount: 10_000_000, minTax: false }] });
    expect(cut.afterCredits).toBe(plain.afterCredits - 10_000_000);
    expect(cut.local).toBe(plain.local);
    expect(cut.payable).toBe(plain.payable - 10_000_000);
  });
  it("이월결손금: 중소기업은 소득 전부, 그 밖은 소득의 80%까지만 뺀다", () => {
    const income = st.pretax + 9_200_000;
    expect(estimateTax(st, adj, { carryLoss: 1e12 }).base).toBe(0);
    const big = estimateTax(st, adj, { carryLoss: 1e12, sme: false });
    expect(big.carryLoss).toBe(Math.floor(income * 0.8));
    expect(big.base).toBe(income - Math.floor(income * 0.8));
  });
  it("감면·공제 뒤에도 최저한세(7%)보다 적게 내지 않는다", () => {
    const e = estimateTax(st, adj, { credits: [{ id: "x", amount: 10e9, minTax: true }] });
    expect(e.afterCredits).toBe(Math.round(e.base * 0.07));
  });
  it("최저한세 대상이 아닌 공제는 그 아래로도 뺀다", () => {
    const e = estimateTax(st, adj, { credits: [{ id: "r", amount: 10e9, minTax: false }] });
    expect(e.afterCredits).toBe(0);
  });
  it("선납세금을 빼고 낼 돈을 보인다", () => {
    const withPrepaid = statementsFrom([], [...lines, L("20260831", "9", "13600", 1_000_000, 0, "선납세금"), L("20260831", "9", "10300", 0, 1_000_000)], "20260930");
    const e = estimateTax(withPrepaid, taxAdjustments(withPrepaid, lines, {}), {});
    expect(e.prepaid).toBe(1_000_000);
    expect(e.payable).toBe(e.afterCredits + e.local - 1_000_000);
  });
  it("연말 어림: 비용은 지금 속도로 1년, 한도는 1년치, 매출은 늘리지 않음(새 일감 어림 금지 2026-12-17)", () => {
    // 매출 기준 한도는 연 매출(확정 + 확보, build.ts revenueYear)로. 주지 않으면 장부 매출 그대로(12달로 늘리지 않음).
    const y = taxAdjustments(st, lines, {}, { yearEnd: true }).find((a) => a.id === "entertain")!;
    expect(y.amount).toBe(60_000_000 - (36_000_000 + 3_000_000));
    const y2 = taxAdjustments(st, lines, {}, { yearEnd: true, revenueYear: 1_200_000_000 }).find((a) => a.id === "entertain")!;
    expect(y2.amount).toBe(60_000_000 - (36_000_000 + 3_600_000));
    // 남은 달 예상(remain)이 없으면 장부 손익 그대로 — 12달로 늘리지 않는다.
    const e = estimateTax(st, [], { yearEnd: true });
    expect(e.pretax).toBe(st.pretax);
  });
  it("일반 기업 최저한세는 과세표준 100억까지 10%", () => {
    const e = estimateTax(st, adj, { sme: false, credits: [{ id: "x", amount: 10e9, minTax: true }] });
    expect(e.afterCredits).toBe(Math.round(e.base * 0.1));
  });
});

describe("감면·공제 순서·최저한세·농특세(손자료)", () => {
  // 세전이익 3억 → 산출세액 2억×9%+1억×19% = 3,700만(2026 구간), 최저한세 7% = 2,100만
  const big = statementsFrom([], [L("20261231", "1", "10800", 300_000_000, 0), L("20261231", "1", "40100", 0, 300_000_000, "용역매출")], "20261231");
  it("감면 먼저, 넘어온 공제는 최저한세까지만 쓰고 남은 것은 다음 해로, 쓴 공제의 20%는 농특세", () => {
    const e = estimateTax(big, [], { credits: [
      { id: "carry", amount: 50_000_000, minTax: true, nong: true },
      { id: "sme-special", amount: 4_000_000, minTax: true, reduction: true },
    ] });
    const room = e.computed - e.minTaxFloor;
    expect(e.creditLines.map((c) => [c.id, c.used])).toEqual([["sme-special", 4_000_000], ["carry", room - 4_000_000]]);
    expect(e.afterCredits).toBe(e.minTaxFloor);
    expect(e.carryNext).toBe(50_000_000 - (room - 4_000_000));
    expect(e.nong).toBe(Math.floor((room - 4_000_000) * 0.2));
    expect(e.nong).toBeGreaterThan(0);
    expect(e.taxTotal).toBe(e.afterCredits + e.local + e.nong);   // 법인세 등에 농특세도 들어간다
    expect(e.netIncome).toBe(e.pretax - e.taxTotal);
    expect(e.payable % 10).toBe(0);   // 낼 금액은 10원 아래 버림(국고금관리법 47조), 법인세·농특세 따로
    expect(e.payable).toBe(Math.floor((e.afterCredits - e.prepaid) / 10) * 10 + Math.floor(e.nong / 10) * 10 + e.local);
  });
  it("최저한세 대상이 아닌 공제는 최저한세 아래로도 뺀다", () => {
    const e = estimateTax(big, [], { credits: [{ id: "rnd", amount: 1_000_000_000, minTax: false }] });
    expect(e.afterCredits).toBe(0);
    expect(e.carryNext).toBe(1_000_000_000 - e.computed);
  });
});

describe("업무용 승용차", () => {
  const car = statementsFrom([], [...lines, L("20260105", "7", "20800", 100_000_000, 0, "차량운반구"), L("20260105", "7", "10300", 0, 100_000_000)], "20261231");
  const adj = (c: Parameters<typeof taxAdjustments>[2]["car"]) => taxAdjustments(car, [], { car: c }, { yearEnd: true }).find((a) => a.id === "car")!;
  it("운행기록부가 있으면 감가상각비 800만 원 넘는 몫만 더한다(가진 달만큼 한도)", () => {
    expect(adj({ dep: 20_000_000, months: [12], kind: "승용차", log: "예" })).toMatchObject({ amount: 12_000_000, include: true, status: "넣음" });
    expect(adj({ dep: 5_000_000, months: [3], kind: "승용차", log: "예" }).amount).toBe(3_000_000);
  });
  it("운행기록부가 없으면 차 비용 1,500만 원 넘는 비율만큼 업무용이 아니다", () => {
    const a = adj({ dep: 30_000_000, months: [12], kind: "승용차", log: "아니오" });
    // 업무용 비율 1,500만/3,000만 = 50% → 업무 외 1,500만 + 업무용 상각 1,500만 − 800만 = 700만
    expect(a.amount).toBe(15_000_000 + 7_000_000);
  });
  it("한도가 남으면 넘어온 감가상각비를 비용으로 돌린다", () => {
    expect(adj({ dep: 5_000_000, months: [12], kind: "승용차", log: "예", carryIn: 4_000_000 }).amount).toBe(-3_000_000);
  });
  it("답이 없어도 작년 신고서(과세표준 − 장부 이익 = 상각 초과)면 승용차·운행기록부 있음으로 넣는다", () => {
    expect(adj({ dep: 20_000_000, months: [12], prior: { base: 110, bookPretax: 100, carOver: 10 } })).toMatchObject({ amount: 12_000_000, include: true });
    expect(adj({ dep: 20_000_000, months: [12] })).toMatchObject({ include: false, status: "확인 필요" });
    expect(adj({ dep: 20_000_000, months: [12], kind: "승용차 아님" }).amount).toBe(0);
  });
  it("표 끝에 법인세 등(법인세 + 지방소득세 + 농어촌특별세)을 뺀 당기순이익이 나온다", () => {
    const e = estimateTax({ ...st, pretax: 300_000_000, prepaidTax: 5_000_000 }, []);
    expect(e.taxTotal).toBe(e.afterCredits + e.local + e.nong);
    expect(e.netIncome).toBe(e.pretax - e.afterCredits - e.local - e.nong);
    expect(e.payable).toBe(e.taxTotal - e.prepaid);
    expect(e.steps.at(-2)).toMatchObject({ label: "− 법인세 등(법인세 + 지방소득세 + 농어촌특별세)", amount: -e.taxTotal });
    expect(e.steps.at(-1)).toMatchObject({ label: "= 당기순이익(세전이익 − 법인세 등)", amount: e.netIncome });
    expect(e.steps.find((x) => x.label === "= 추가 납부세액")!.amount).toBe(e.payable);
  });
  it("적용한 세율 구간은 산출세액 줄 이름에만 나온다(2026년 10%·20%)", () => {
    const e = estimateTax({ ...st, pretax: 300_000_000 }, []);
    const c = e.steps.find((x) => x.label.startsWith("산출세액"))!, l = e.steps.find((x) => x.label.startsWith("+ 지방소득세"))!;
    expect(c.label).toBe("산출세액(2억 이하 10%, 넘는 금액 20%)");
    expect(c.amount).toBe(40_000_000);
    expect(l.label).toBe("+ 지방소득세");
    expect(e.steps.every((x) => !("how" in x))).toBe(true);
    expect(rateLabel([[2e8, 0.1], [200e8, 0.2], [3000e8, 0.22], [Infinity, 0.25]], 250e8)).toBe("2억 이하 10%, 200억까지 20%, 넘는 금액 22%");
  });
});

describe("세법 값은 기준표(rules.ts)에서 읽는다", () => {
  const ok = (value: number) => ({ value, by: "자료" as const, src: "시험", who: "시험", effective: "", at: "20261201" });
  const with2026 = (c: Record<string, number>, f: () => void) => {
    setRuleState({ 2026: Object.fromEntries(Object.entries(c).map(([k, v]) => [k, ok(v)])) }, null, null);
    try { f(); } finally { setRuleState(null, null, null); }
  };
  const car = statementsFrom([], [...lines, L("20260105", "7", "20800", 100_000_000, 0, "차량운반구"), L("20260105", "7", "10300", 0, 100_000_000)], "20261231");
  const carAdj = (c: Parameters<typeof taxAdjustments>[2]["car"]) => taxAdjustments(car, [], { car: c }, { yearEnd: true }).find((a) => a.id === "car")!;
  it("업무용 승용차 감가상각비 한도·운행기록부 없을 때 비용 한도", () => {
    expect(baseRule("승용차감가상각한도", 2025).value).toBe(8_000_000);
    expect(baseRule("승용차비용한도_기록없음", 2025).value).toBe(15_000_000);
    with2026({ 승용차감가상각한도: 10_000_000 }, () => expect(carAdj({ dep: 20_000_000, months: [12], kind: "승용차", log: "예" }).amount).toBe(10_000_000));
  });
  it("일반 기업 이월결손금 공제 한도율", () => {
    expect(baseRule("이월결손금공제율_일반", 2025).value).toBe(0.8);
    const adj = taxAdjustments(st, lines, {});
    const income = st.pretax + 9_200_000;
    with2026({ 이월결손금공제율_일반: 0.6 }, () => expect(estimateTax(st, adj, { carryLoss: 1e12, sme: false }).carryLoss).toBe(Math.floor(income * 0.6)));
  });
  it("농어촌특별세율(감면·공제 사용액 대비)", () => {
    expect(baseRule("농어촌특별세율", 2025).value).toBe(0.2);
    const big = statementsFrom([], [L("20261231", "1", "10800", 300_000_000, 0), L("20261231", "1", "40100", 0, 300_000_000, "용역매출")], "20261231");
    with2026({ 농어촌특별세율: 0.1 }, () => {
      const e = estimateTax(big, [], { credits: [{ id: "carry", amount: 1_000_000, minTax: true, nong: true }] });
      expect(e.nong).toBe(100_000);
    });
  });
});

// 코덱스 검토 H01: 수입배당금 익금불산입은 세액공제가 아니라 과세표준에서 뺀다(법인세법 18조의2).
describe("익금불산입은 과세표준에서", () => {
  it.each([2027, 2029, 2030])("%i년: 익금불산입 금액은 이월결손금 앞에서 과세표준을 줄이고, 감면·공제 줄에 들어가지 않는다", (Y) => {
    const ls = [L(`${Y}0105`, "1", "10800", 500_000_000, 0), L(`${Y}0105`, "1", "40100", 0, 500_000_000, "용역매출")];
    const s = statementsFrom([], ls, `${Y}1231`);
    const plain = estimateTax(s, [], {});
    const e = estimateTax(s, [], { credits: [{ id: "dividend-in", amount: 10_000_000, minTax: false, exclusion: true }], carryLoss: 495_000_000 });
    expect(e.base).toBe(0);                         // 500,000,000 − 10,000,000 − 이월결손금(한도 490,000,000)
    expect(e.carryLoss).toBe(490_000_000);
    expect(e.creditLines.map((c) => c.id)).not.toContain("dividend-in");
    const f = estimateTax(s, [], { credits: [{ id: "dividend-in", amount: 10_000_000, minTax: false, exclusion: true }] });
    expect(f.base).toBe(plain.base - 10_000_000);
    expect(f.credits).toBe(0);
    expect(f.steps.find((x) => x.label.includes("익금불산입"))!.amount).toBe(-10_000_000);
  });
});

// 코덱스 검토 M04: 승용차 감가상각 한도는 1대마다 본다(합계로 보면 한도 안 쓴 차가 넘은 차를 가려 줌).
describe("승용차 감가상각 한도는 차마다", () => {
  it.each([2027, 2029, 2030])("%i년: 한 대가 넘고 다른 한 대가 남아도 넘은 몫을 더한다", (Y) => {
    const ls = [L(`${Y}0105`, "1", "10800", 1_000_000_000, 0), L(`${Y}0105`, "1", "40100", 0, 1_000_000_000, "용역매출"),
      L(`${Y}0105`, "7", "20800", 100_000_000, 0, "차량운반구"), L(`${Y}0105`, "7", "10300", 0, 100_000_000)];
    const cs = statementsFrom([], ls, `${Y}1231`);
    const a = (car: Parameters<typeof taxAdjustments>[2]["car"]) => taxAdjustments(cs, [], { car }, { yearEnd: true }).find((x) => x.id === "car")!;
    // 차 A 연 12,000,000(한도 8,000,000 넘음 4,000,000), 차 B 연 2,000,000(6,000,000 남음). 합계로 보면 0
    const per = a({ dep: 14_000_000, months: [12, 12], perCar: [{ dep: 12_000_000, months: 12 }, { dep: 2_000_000, months: 12 }], kind: "승용차", log: "예" });
    expect(per.amount).toBe(4_000_000);
    expect(per.why).toContain("차마다");
    // 6달만 가진 차: 한도 4,000,000 → 5,000,000 중 1,000,000 넘음
    expect(a({ dep: 5_000_000, months: [6], perCar: [{ dep: 5_000_000, months: 6 }], kind: "승용차", log: "예" }).amount).toBe(1_000_000);
    // 2027년 1월 1일부터 산 차는 한도 7,000,000(법인세법 27조의2, 부칙 7조)
    const after = a({ dep: 12_000_000, months: [12], perCar: [{ dep: 12_000_000, months: 12, acquired: "20270101" }], kind: "승용차", log: "예" });
    expect(after.amount).toBe(5_000_000);
    expect(after.why).toContain("7,000,000원");
    // 차별 목록이 없으면(직접 입력·묶음) 예전처럼 합계
    expect(a({ dep: 14_000_000, months: [12, 12], kind: "승용차", log: "예" }).amount).toBe(0);
  });
});

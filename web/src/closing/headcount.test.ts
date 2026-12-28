import { describe, it, expect } from "vitest";
import { headcountOf, hireCredit, perHead, readStaff, staffPayOf, staffYear } from "./headcount";
import type { JournalLine } from "../calc/journal";

// 손자료: 실제 회사·사원 아님
const w = (date: string, empCode: string | undefined, account = "80200"): JournalLine =>
  ({ date, voucher: date, seq: null, account, accountName: "", debit: 3_000_000, credit: 0, tradeCode: "", tradeName: "", remark: "", project: "", projectCode: null, ...(empCode ? { empCode } : {}) }) as unknown as JournalLine;

describe("상시근로자 수", () => {
  const lines = [w("20260125", "0001"), w("20260125", "0002"), w("20260125", "0003"), w("20260225", "0001"), w("20260225", "0002"), w("20260225", "0003"), w("20260225", "0004"),
    w("20260225", "0009", "80100")]; // 임원급여 계정은 세지 않음
  it("장부 급여 전표의 사원 코드를 달마다 세고, 주주 코드는 뺀다", () => {
    const h = headcountOf({ year: 2026, lines, payroll: null, uptoMonth: 2, excludeCodes: ["0001"] })!;
    expect(h.months).toEqual([{ ym: "202601", n: 2, from: "장부" }, { ym: "202602", n: 3, from: "장부" }]);
    expect(h.avg).toBe(2.5);
    expect(h.excluded).toBe(1);
  });
  it("전표에 사원 코드가 없는 달은 급여 화면의 달별 인원에서 뺄 인원 수를 뺀다", () => {
    const h = headcountOf({ year: 2025, lines: [w("20250225", undefined)], payroll: [{ 월: "02", 인원: 4 }, { 월: "03", 인원: 6 }], uptoMonth: 3, firstMonth: 2, excludeCodes: ["0001"], other: 1 })!;
    expect(h.months).toEqual([{ ym: "202502", n: 2, from: "급여 화면" }, { ym: "202503", n: 4, from: "급여 화면" }]);
    expect(h.avg).toBe(3);
  });
  it("월평균은 0.01 미만을 버린다(조특법 시행령 23조)", () => {
    expect(headcountOf({ year: 2025, lines: [], payroll: [{ 월: "01", 인원: 4 }, { 월: "02", 인원: 4 }, { 월: "03", 인원: 6 }], uptoMonth: 3, excludeCodes: [] })!.avg).toBe(4.66);
  });
  it("자료가 없는 달이 있으면 세지 않는다(null)", () => {
    expect(headcountOf({ year: 2026, lines, payroll: null, uptoMonth: 3, excludeCodes: [] })).toBeNull();
    expect(headcountOf({ year: 2025, lines: [], payroll: null, uptoMonth: 12, excludeCodes: [] })).toBeNull();
    // 급여 화면 인원을 못 읽는 달은 0명으로 채우지 않고 빈 달로 본다(금액 읽기 한 규칙).
    expect(headcountOf({ year: 2025, lines: [], payroll: [{ 월: "01", 인원: "4" }, { 월: "02", 인원: "" }], uptoMonth: 2, excludeCodes: [] })).toBeNull();
    expect(headcountOf({ year: 2025, lines: [], payroll: [{ 월: "01", 인원: "4" }, { 월: "02", 인원: "1,2" }], uptoMonth: 2, excludeCodes: [] })).toBeNull();
  });
});

describe("통합고용 세액공제 금액", () => {
  it("2025년까지 늘어난 인원은 3년 같은 금액, 2026년부터는 1·2·3년차가 다르다", () => {
    expect(perHead("수도권", 2025, 2, false)).toBe(8_500_000);
    expect(perHead("수도권", 2025, 1, true)).toBe(14_500_000);
    expect([1, 2, 3].map((n) => perHead("수도권", 2026, n as 1, false))).toEqual([4_000_000, 9_000_000, 10_000_000]);
    expect(perHead("지방", 2026, 3, true)).toBe(20_000_000);
  });
  const h = (old: number, fresh: number | null = old, youth?: { old?: number; fresh?: number }) => ({ old, fresh, oldYouth: youth?.old ?? null, freshYouth: youth?.fresh ?? null });
  it("2026년: 올해 늘어난 몫(새 규정) + 작년에 늘어난 몫(종전 규정, 올해 인원이 줄지 않았을 때만)", () => {
    const c = hireCredit({ year: 2026, zone: "수도권", heads: [h(7.5), h(5), h(0)] });
    expect(c.lines.map((x) => [x.cohort, x.nth, x.amount])).toEqual([[2026, 1, 10_000_000], [2025, 2, 42_500_000]]);
    expect(hireCredit({ year: 2026, zone: "수도권", heads: [h(4), h(5), h(0)] })).toMatchObject({ amount: 0, kept: false });
    expect(hireCredit({ year: 2026, zone: "수도권", heads: [h(6), h(5), null] }).amount).toBe(4_000_000);
  });
  it("2026년부터의 공제는 근로기간 1년 이상 인원으로 세고, 2025년에 이미 센 사람은 다시 늘어난 것으로 세지 않는다", () => {
    // 옛 기준 5명 → 9명, 1년 이상 기준 0명 → 6명: 작년에 센 5명을 넘는 1명만 올해 늘어난 몫.
    const c = hireCredit({ year: 2026, zone: "수도권", heads: [h(9, 6), h(5, 0), h(0)] });
    expect(c.lines.map((x) => [x.cohort, x.people])).toEqual([[2026, 1], [2025, 5]]);
    // 1년 이상 인원을 모르면 올해 몫은 넣지 않는다(작년 몫은 옛 기준이라 그대로).
    const u = hireCredit({ year: 2026, zone: "수도권", heads: [h(9, null), h(5, null), h(0)] });
    expect(u.lines.map((x) => x.cohort)).toEqual([2025]);
    expect(u.freshUnknown).toBe(true);
  });
  it("청년 등과 그 밖은 따로 늘어난 만큼 세고, 전체 늘어난 인원을 넘지 않는다", () => {
    // 전체 5 → 7(+2), 청년 1 → 4(+3) → 청년 몫 2명, 그 밖은 줄어 0명
    const c = hireCredit({ year: 2026, zone: "수도권", heads: [h(7, 7, { fresh: 4, old: 4 }), h(5, 5, { fresh: 1, old: 1 }), h(0, 0, { old: 0, fresh: 0 })] });
    expect(c.lines.map((x) => [x.cohort, x.youth, x.people])).toEqual([[2026, 2, 2], [2025, 1, 5]]);
    expect(c.lines[0]!.amount).toBe(14_000_000);
    expect(c.lines[1]!.amount).toBe(14_500_000 + 4 * 8_500_000);
  });
  it("여러 해(2027~2030): 1·2·3년 전보다 늘어 유지된 인원마다, 2024년과는 견주지 않고 2025년 증가분은 종전 금액", () => {
    for (const y of [2027, 2028, 2029, 2030]) {
      const c = hireCredit({ year: y, zone: "지방", heads: [h(8), h(7), h(6), h(4)] });
      expect(c.lines.map((x) => [x.cohort, x.nth, x.people])).toEqual([[y, 1, 1], [y - 1, 2, 1], [y - 2, 3, 2]]);
      expect(c.lines[2]!.amount).toBe(2 * (y === 2027 ? 9_500_000 : 13_000_000));
    }
    // 줄었어도 남아 있는 만큼은 센다(새 규정: 해마다 가장 적은 인원 − 견주는 해). 2025년 증가분은 종전대로 줄면 없음.
    expect(hireCredit({ year: 2028, zone: "수도권", heads: [h(5), h(7), h(6), h(4)] }).lines.map((x) => [x.nth, x.people])).toEqual([[3, 1]]);
    expect(hireCredit({ year: 2027, zone: "수도권", heads: [h(5), h(7), h(6), h(4)] }).lines).toEqual([]);
  });
});

describe("사원별 공제 조건(위하고 사원등록 판정)으로 세기", () => {
  // 손자료: 실제 사원 아님
  const f = (사원코드: string, 일년된달: string, x: object = {}) => ({ 사원코드, 일년된달, 마지막달: "", 임원: 0, 청년끝: "", 고령: 0, 병역확인: 0, ...x });
  const facts = (rows: object[], at = "2026-12-28T00:00:00Z") => readStaff({ "year=2026": { at, rows: rows as never } })!;
  const o = { year: 2026, upto: 12, exclude: ["0001"] };
  it("1년이 된 달부터 월말에 근무한 달만 세어 달 수로 나누고, 0.01 미만은 버린다", () => {
    const s = staffYear(facts([f("0001", "202601"), f("0002", "202601"), f("0003", "202605"), f("0004", "202702"), f("0005", "202512", { 마지막달: "202607" }), f("0006", "202501", { 임원: 1 })]), o);
    expect(s.rows.map((r) => [r.code, r.months])).toEqual([["0001", 0], ["0002", 12], ["0003", 8], ["0004", 0], ["0005", 7], ["0006", 0]]);
    expect(s.avg).toBe(2.25);
    expect(s.rows.map((r) => r.why)).toEqual(["주주라 뺌", "모두 셈", "2026년 5월에 1년이 됨", "아직 1년이 안 됨(2027년 2월에 됨)", "2026년 7월까지 근무", "임원이라 뺌"]);
    expect(staffYear(facts([f("0002", "202612"), f("0003", "202612")]), o).avg).toBe(0.16);
  });
  it("청년은 끝나는 달까지, 60세 이상은 내내 우대 인원으로 센다", () => {
    const s = staffYear(facts([f("0002", "202601", { 청년끝: "202606" }), f("0003", "202601", { 고령: 1 }), f("0004", "202601", { 청년끝: "999912" }), f("0005", "202601", { 청년끝: null }), f("0006", "202601", { 병역확인: 1 })]), o);
    expect(s.avg).toBe(5);
    expect(s.youth).toBe(2.5);
    expect(s.rows.map((r) => r.youth)).toEqual(["청년(2026년 6월까지)", "60세 이상", "청년", "생년월일을 몰라 일반", "군 복무 기간을 빼면 청년일 수 있음"]);
  });
  it("설립한 해는 사업한 달 수로 나누고, 옛 기준 청년은 1년이 안 되어도 센다", () => {
    const s = staffYear(facts([f("0002", "202601", { 청년끝: "999912" })]), { year: 2025, upto: 12, first: 2, exclude: [] });
    expect(s).toMatchObject({ avg: 0, youth: 0, oldYouth: 1 });
  });
  it("새로 받은 명단에 없는 사원은 예전 명단을 받은 달까지만 근무한 것으로 본다", () => {
    const all = readStaff({ "year=2026": { at: "2026-08-10T00:00:00Z", rows: [f("0002", "202601"), f("0003", "202601")] as never }, "year=2027": { at: "2027-02-10T00:00:00Z", rows: [f("0002", "202601")] as never } })!;
    expect(all.map((x) => [x.code, x.last])).toEqual([["0002", ""], ["0003", "202608"]]);
    expect(readStaff({ "year=2026": { at: "", rows: [{ 진단: 1 }] as never } })).toBeNull();
    expect(readStaff(undefined)).toBeNull();
  });
  it("옛 기준에서도 임원은 입사한 달부터 뺀다", () => {
    const hc = headcountOf({ year: 2025, lines: [], payroll: [{ 월: "11", 인원: 4 }, { 월: "12", 인원: 5 }], uptoMonth: 12, firstMonth: 11, excludeCodes: [], officers: [{ code: "0009", from: "202512", last: "" }] })!;
    expect(hc.months.map((m) => m.n)).toEqual([4, 4]);
  });
});

describe("StaffPay 달 직원 수·1인당(모름은 null)", () => {
  const sp = staffPayOf([w("20260125", "0001"), w("20260125", "0002"), w("20260225", "0001"), w("20260225", undefined)]);
  it("heads: 급여 줄이 없는 달·사원 코드 없는 급여가 있는 달은 모름(null), 아니면 직원 수", () => {
    expect([sp.heads("202601"), sp.heads("202602"), sp.heads("202603")]).toEqual([2, null, null]);
  });
  it("perHead: 직원 급여 합 ÷ 직원 수, 모르는 달은 null", () => {
    expect([sp.perHead("202601"), sp.perHead("202602"), sp.perHead("202603")]).toEqual([3_000_000, null, null]);
  });
});

describe("종전 규정의 청년 등 감소·받은 달", () => {
  const H = (old: number, oldYouth: number) => ({ old, fresh: 0, oldYouth, freshYouth: 0 });
  it("청년 등이 처음 공제받은 해보다 줄면 청년 등 몫은 그해부터 없다(전체는 유지)", () => {
    expect(hireCredit({ year: 2026, zone: "수도권", heads: [H(6, 1), H(6, 2), H(4, 0), H(4, 0)] })).toMatchObject({ amount: 0, youthFell: true });
    expect(hireCredit({ year: 2026, zone: "수도권", heads: [H(6, 0), H(6, 1), H(4, 0), H(4, 0)] })).toMatchObject({ amount: 8_500_000, youthFell: true });
    expect(hireCredit({ year: 2026, zone: "수도권", heads: [H(6, 1), H(6, 1), H(4, 0), H(4, 0)] }).amount).toBe(8_500_000 + 14_500_000);
  });
  it("「계속 청년」은 받은 해의 12월까지만 믿고, 예전 명단의 마지막 달은 서울 날짜로", () => {
    const row = (code: string) => ({ 사원코드: code, 일년된달: "202401", 마지막달: "", 임원: 0, 청년끝: "999912", 고령: 0, 병역확인: 0 });
    const s = readStaff({ a: { at: "2026-12-31T20:00:00Z", rows: [row("1")] }, b: { at: "2027-03-01T00:00:00Z", rows: [row("2")] } })!;
    expect(s.find((x) => x.code === "2")!.youthEnd).toBe("202712");
    expect(s.find((x) => x.code === "1")).toMatchObject({ last: "202701", youthEnd: "202712" });
  });
});

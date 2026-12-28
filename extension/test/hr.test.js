// 인사 화면(0.9.6): 달별 합계만 남기고 사원·소득자 이름과 번호는 저장하지 않는다.
import { describe, it, expect } from "vitest";
import { wehagoSourceOf, wehagoRows, payrollMonthly, incomeMonthly, HR_SOURCES, SOURCES } from "../src/lib.js";
import { HR_SCREENS, hrYears, smartaScreenUrl, STEPS } from "../src/auto-lib.js";

const SRC = "https://smarta.wehago.com/#/smarta/account/SABK0113?cno=123&cd_com=abc&gisu=2&yminsa=2026&searchDate=20261130";

describe("인사 화면 응답 알아보기", () => {
  it("응답 주소로 네 화면을 알아본다(예전 확장과 같은 주소)", () => {
    expect(wehagoSourceOf("https://smarta.wehago.com/smarta/swsa0105/total")).toBe("wehago_payroll");
    expect(wehagoSourceOf("https://smarta.wehago.com/smarta/swbu0103/tab1/?x=1")).toBe("wehago_biz_income");
    expect(wehagoSourceOf("https://smarta.wehago.com/smarta/swet0107/other/tab01")).toBe("wehago_other_income");
    expect(wehagoSourceOf("https://smarta.wehago.com/smarta/swta0101/sglist")).toBe("wehago_wht_filings");
    expect(wehagoSourceOf("https://smarta.wehago.com/smarta/swbu0103/tab2")).toBe(null);
    for (const s of HR_SOURCES) expect(SOURCES[s]).toBeTruthy();
    for (const s of Object.values(HR_SCREENS)) expect(HR_SOURCES).toContain(s.source);
  });
  it("화면 주소는 humanresource 로 연다. 작년은 기수·연도를 바꾼다", () => {
    expect(smartaScreenUrl(SRC, "SWSA0105", undefined, "humanresource")).toBe("https://smarta.wehago.com/#/smarta/humanresource/SWSA0105?cno=123&cd_com=abc&gisu=2&yminsa=2026&searchDate=20261130");
    expect(smartaScreenUrl(SRC, "SWBU0103", 2025, "humanresource")).toBe("https://smarta.wehago.com/#/smarta/humanresource/SWBU0103?cno=123&cd_com=abc&gisu=1&yminsa=2025");
  });
  it("1~3월에는 작년도 받는다", () => {
    expect(hrYears(new Date(2026, 11, 1))).toEqual([2026]);
    expect(hrYears(new Date(2027, 0, 5))).toEqual([2027, 2026]);
    expect(hrYears(new Date(2027, 3, 1))).toEqual([2027]);
    expect(hrYears(new Date(2026, 11, 1), "payroll")).toEqual([2026, 2025]); // 급여 달별 인원은 늘 작년도
    expect(hrYears(new Date(2026, 11, 1), "biz_income")).toEqual([2026]);
  });
  it("인사 단계는 자금계획 뒤, 인트라넷 앞", () => {
    const ids = STEPS.map((s) => s.id);
    expect(ids.slice(ids.indexOf("plan") + 1, ids.indexOf("intranet_projects"))).toEqual(["payroll", "staff", "biz_income", "other_income", "wht_filings"]);
  });
});

describe("급여 달별 합계", () => {
  const rows = [
    { nm_krname: "가나다", cd_emp: "1001", cd_code: "1001", no_res: "9001011234567", mon_01_jigub: 3000000, mon_01_gong: "300,000", mon_02_jigub: 3000000, mon_02_gong: 310000 },
    { nm_krname: "라마바", cd_emp: "1002", cd_code: "1002", mon_01_jigub: 2000000, mon_01_gong: 200000, mon_02_jigub: 0, mon_02_gong: 0 },
    { nm_krname: "", cd_emp: "", mon_01_jigub: 5000000, mon_01_gong: 500000 },                       // 합계 줄
    { nm_krname: "부서 소계", cd_emp: "1002", cd_code: "D01", mon_01_jigub: 5000000 },               // 소계 줄
  ];
  it("사원 줄만 달마다 더하고 인원을 센다", () => {
    expect(payrollMonthly(rows)).toEqual([
      { 월: "01", 인원: 2, jigub: 5000000, gong: 500000 },
      { 월: "02", 인원: 1, jigub: 3000000, gong: 310000 },
    ]);
  });
  it("이름·사원번호·주민번호는 어디에도 남지 않는다", () => {
    const out = JSON.stringify(wehagoRows(JSON.stringify(rows), "wehago_payroll"));
    for (const secret of ["가나다", "라마바", "1001", "1002", "9001011234567"]) expect(out).not.toContain(secret);
  });
  it("줄은 왔는데 칸 이름이 다르면 칸 이름만 남긴다(값 없음)", () => {
    const out = payrollMonthly([{ nm_name: "가나다", pay_01: 100 }]);
    expect(out).toEqual([{ 진단: 1, 줄수: 1, 칸: "nm_name,pay_01" }]);
    expect(payrollMonthly([])).toEqual([]);
  });
});

describe("사업·기타소득 달별 합계", () => {
  const up = [
    { ym_pay: "202610", cd_sodukja: "00001", nm_sodukja: "홍길동", am_pay: 1000000, am_income: 30000, am_inhabit: 3000 },
    { ym_pay: "202610", cd_sodukja: "00001", nm_sodukja: "홍길동", am_pay: 500000, am_income: 15000, am_inhabit: 1500 },
    { ym_pay: "202610", cd_sodukja: "00002", nm_sodukja: "김철수", am_pay: 2000000, am_income: 60000, am_inhabit: 6000 },
    { ym_pay: "2026-11", cd_sodukja: "00002", nm_sodukja: "김철수", am_pay: "2,000,000", am_income: "60,000", am_inhabit: "6,000" },
    { ym_pay: "", am_income: 999 },
  ];
  it("지급 달마다 건수·인원(같은 소득자는 한 명)·금액 합", () => {
    expect(incomeMonthly(up)).toEqual([
      { ym: "202610", 건수: 3, 인원: 2, 인원기준: "소득자", am_pay: 3500000, am_income: 105000, am_inhabit: 10500 },
      { ym: "202611", 건수: 1, 인원: 1, 인원기준: "소득자", am_pay: 2000000, am_income: 60000, am_inhabit: 6000 },
    ]);
  });
  it("소득자 칸이 없으면 인원은 건수로 센다", () => {
    expect(incomeMonthly([{ ym_pay: "202601", am_income: 10 }, { ym_pay: "202601", am_income: 20 }])).toEqual([{ ym: "202601", 건수: 2, 인원: 2, 인원기준: "건수", am_income: 30 }]);
  });
  it("사업소득은 data.tab1_up, 기타소득은 data.data 에서 읽고 이름·코드는 남기지 않는다", () => {
    const biz = wehagoRows(JSON.stringify({ data: { tab1_up: up, tab1_down: [{ am_income: 1 }] } }), "wehago_biz_income");
    expect(biz).toHaveLength(2);
    const other = wehagoRows(JSON.stringify({ data: { data: up } }), "wehago_other_income");
    expect(other).toHaveLength(2);
    for (const secret of ["홍길동", "김철수", "00001", "00002"]) expect(JSON.stringify([biz, other])).not.toContain(secret);
    expect(wehagoRows(JSON.stringify({ data: { other: [] } }), "wehago_biz_income")).toBe(null);
    expect(wehagoRows(JSON.stringify({ data: { tab1_up: [] } }), "wehago_biz_income")).toEqual([]);
  });
});

describe("원천세 신고 목록", () => {
  it("기간·금액·구분 칸만 남긴다", () => {
    const rows = wehagoRows(JSON.stringify([{ ym_payfrom: "202601", ym_payto: "202606", am_incomrtntax: 1234560, mon_gu: "반기", nm_ceo: "대표자", no_biz: "1234567890", obj: { a: 1 } }]), "wehago_wht_filings");
    expect(rows).toEqual([{ ym_payfrom: "202601", ym_payto: "202606", am_incomrtntax: 1234560, mon_gu: "반기" }]);
  });
});

it("사업소득 식별자가 일부 월·일부 줄에만 있으면 그 달 인원은 모름", () => {
  const out = incomeMonthly([{ ym_pay: "202601", cd_emp: "X", am_pay: 100 }, { ym_pay: "202602", am_pay: 200 },
    { ym_pay: "202603", cd_emp: "X", am_pay: 100 }, { ym_pay: "202603", am_pay: 100 }]);
  expect(out.map((x) => [x.인원, x.인원기준])).toEqual([[1, "소득자"], [null, "미확인"], [null, "미확인"]]);
});

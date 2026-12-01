import { describe, it, expect } from "vitest";
import { budgetValuesCsvAnswers, depCsvAnswers, generalSettingsAnswers, loanDueCsvAnswers, teamTargetCsvAnswers, creditSettingsAnswers, dividendSettingsAnswers, oldFileKind, readCsv, corpTaxCsvAnswers, shareholderCsvAnswers, fixedAssetCsvAnswers, priorFrom } from "./oldinput";

// 손자료(실제 금액 아님). 예전 프로그램 파일과 같은 칸.
const TAX = "﻿연도,구분,과세표준,장부세전이익,산출세액,특별감면,고용공제,공제이월,총부담세액,기납부세액,실제납부,승용차상각초과\n" +
  "2025,확정,1000,900,90,10,5,300,60,2,,100\n2026,중간예납,,,,,,,,,29,\n";

describe("예전 프로그램 파일", () => {
  it("따옴표 안 쉼표를 안다", () => {
    expect(readCsv('a,b\n"1,000",x\n')).toEqual([{ a: "1,000", b: "x" }]);
  });
  it("법인세신고: 작년 확정 줄 → pr_*, 올해 중간예납 실제납부 → pr_interim", () => {
    const r = corpTaxCsvAnswers(TAX, 2026);
    expect(r.answers).toMatchObject({ pr_base: 1000, pr_bookPretax: 900, pr_computed: 90, pr_reduction: 10, pr_empCredit: 5, pr_carry: 300, pr_total: 60, pr_paid: 2, pr_carOver: 100, pr_interim: 29 });
    expect(priorFrom(r.answers)).toMatchObject({ carry: 300, carOver: 100 });
    expect(corpTaxCsvAnswers(TAX, 2028).answers).toEqual({});
  });
  it("주주: 회사 급여 '예'는 사원을 고르게 비워 둔다", () => {
    const r = shareholderCsvAnswers("이름,지분율,미성년자,회사급여,다른금융소득,그밖소득\n가,50,아니오,예,,\n나,0.5,예,아니오,100,\n");
    expect(r.answers).toEqual({ sh_0_name: "가", sh_0_share: 50, sh_0_minor: "아니오", sh_1_name: "나", sh_1_share: 50, sh_1_minor: "예", sh_1_wage: "받지 않음", sh_1_fin: 100 });
    expect(r.note).toContain("1명은 사원 목록에서");
  });
  it("고정자산: 그해 당기 상각비 합과 차량 몫", () => {
    const r = fixedAssetCsvAnswers("기준연도,자산,계정,당기상각\n2026,차,차량운반구,24\n2026,책상,비품,3\n2025,차,차량운반구,6\n", 2026);
    expect(r.answers).toEqual({ depAnnual: 27, depCar: 24 });
  });
  it("배당설정: 배당 판단·감면 물음·승용차·최소 보유현금으로 가른다", () => {
    const r = dividendSettingsAnswers("항목,값\n큰지출,있음\n큰지출금액,\"1,000\"\n큰지출시기,2027-03-01\n주식증여,모름\n과밀억제,아니오\n수도권,예\n청년창업,아니오\n연구전담,예\n벤처,모름\n승용차기록,안 씀\n최소보유현금,500\n자본금,100\n");
    expect(r.answers).toEqual({ dv_big: "있음", dv_bigAmt: 1000, dv_bigDate: "2027-03-01", region: "수도권 안(과밀억제권역 밖)", youngFounder: "아니오", labApproved: "예", carKind: "승용차", carLog: "아니오" });
    expect(r.store).toEqual({ minCash: 500 });
    expect(r.skipped).toEqual(["주식증여", "벤처", "자본금"]);
    expect(dividendSettingsAnswers("항목,값\n과밀억제,예\n승용차기록,승용차 없음\n").answers).toEqual({ region: "수도권 과밀억제권역", carKind: "승용차 아님" });
    expect(dividendSettingsAnswers("항목,값\n과밀억제,모름\n수도권,예\n").answers).toEqual({});
  });
  it("신용평가: 고르는 값·숫자·날짜를 답으로, 대출만기일은 넣지 않는다", () => {
    const r = creditSettingsAnswers("항목,값\n설립일,2025-02-01\n대표신용점수,900 이상\n대표동종경력,18.5년\n작년_부채비율,120.5%\n작년_등급,BB+\n작년_매출액,\"1,000\"\n대출만기일,2027-01-01\n금융연체,글쎄\n");
    expect(r.answers).toEqual({ founded: "2025-02-01", cr_ceo: "900 이상", cr_exp: 18.5, cr_lastDebt: 120.5, cr_lastGrade: "BB+", cr_lastRevenue: 1000 });
    expect(r.skipped).toEqual(["대출만기일", "금융연체"]);
  });
  it("파일 이름으로 종류를 가르고, 사람별 자료는 가져오지 않는다", () => {
    expect(oldFileKind("C:\\입력\\배당설정.csv")).toEqual({ kind: "divset" });
    expect(oldFileKind("신용평가.csv")).toEqual({ kind: "creditset" });
    expect(oldFileKind("사원급여.csv")).toHaveProperty("why");
    expect(oldFileKind("세금예상.csv")).toHaveProperty("why");
  });
  const DEPTS = [{ code: "1000", name: "기획1팀" }, { code: "2000", name: "기획2팀" }, { code: "3000", name: "같은 이름" }, { code: "4000", name: "같은 이름" }];
  it("설정: 최소 보유현금만 넣고 나머지는 까닭을 적는다", () => {
    const r = generalSettingsAnswers("항목,값\n회사명,가나다\n위험_최소보유현금,100000000\n위험_미수경과일,30\n");
    expect(r.store).toEqual({ minCash: 100000000 });
    expect(r.note).toContain("위험_미수경과일");
  });
  it("대출만기: 거래처코드와 새 만기일이 있는 줄만, 이미 든 다른 차입처는 그대로", () => {
    const r = loanDueCsvAnswers("거래처코드,차입처,새만기일,매년연장,메모\n256,가,2027-04-17,예,\n1107,나,,예,\n,다,2027-01-01,,\n");
    expect(r.patch).toHaveLength(1);
    expect(r.patch![0]![0]).toBe("loanDue");
    expect(r.patch![0]![1]({ "679": "20270101" })).toEqual({ "679": "20270101", "256": "20270417" });
    expect(r.note).toMatch(/1곳의 만기일.*빈 1곳.*없는 1줄/);
    expect(loanDueCsvAnswers("거래처코드,새만기일\n").patch).toEqual([]);
  });
  it("감가상각비: 그해 줄만", () => {
    expect(depCsvAnswers("연도,연간감가상각비\n2025,10\n2026,\"24,000\"\n", 2026).answers).toEqual({ depAnnual: 24000 });
    expect(depCsvAnswers("연도,연간감가상각비\n2025,10\n", 2026).answers).toEqual({});
  });
  it("팀목표: 장부 부서 하나와 이름이 글자 그대로 같을 때만 부서 코드로 넣는다", () => {
    const r = teamTargetCsvAnswers("연도,팀,매출목표,목표수익률\n2026,기획1팀,900000000,30\n2026,기획 2팀,1,2\n2026,같은 이름,5,5\n2027,기획2팀,,25%\n", DEPTS);
    expect(r.patch![0]![1]({ "2026": { d9: 1 } })).toEqual({ "2026": { d9: 1, d1000: 900000000, "d1000:rate": 30 }, "2027": { "d2000:rate": 25 } });
    expect(r.note).toContain("기획 2팀·같은 이름");
  });
  it("예산값: 예산 해 줄만, 회사 값과 팀 값(부서 코드)으로", () => {
    const r = budgetValuesCsvAnswers("연도,구분,대상,값\n2027,급여인상률,회사 전체,5%\n2027,물가인상률,,3\n2027,성장률,기획1팀,+10\n2027,늘릴인원,기획2팀,1명\n2027,입사월,기획2팀,3월\n2027,성장률,없는 팀,7\n2026,성장률,기획1팀,99\n", 2027, DEPTS);
    expect(r.answers).toEqual({ bg_raise: 5, bg_inflation: 3, bg_g_1000: 10, bg_h_2000: 1, bg_hm_2000: 3 });
    expect(r.note).toContain("없는 팀");
  });
  it("새로 가져오는 파일과 가져오지 않는 파일의 까닭", () => {
    for (const [f, k] of [["설정.csv", "general"], ["대출만기.csv", "loandue"], ["감가상각비.csv", "dep"], ["팀목표.csv", "teamtarget"], ["예산값.csv", "budgetvalues"]]) expect(oldFileKind(f!)).toEqual({ kind: k });
    for (const f of ["예산확정.csv", "거래처계좌.csv", "카드결제일.csv", "프로젝트연결.csv", "확인결정.csv", "자금일정.csv", "손익.csv"]) expect(oldFileKind(f)).toHaveProperty("why");
  });
});

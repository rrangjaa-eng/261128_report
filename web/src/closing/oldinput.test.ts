import { describe, it, expect } from "vitest";
import { creditSettingsAnswers, dividendSettingsAnswers, oldFileKind, readCsv, corpTaxCsvAnswers, shareholderCsvAnswers, fixedAssetCsvAnswers, priorFrom } from "./oldinput";
import { shareholderRows } from "./shareholders";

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
    const r = shareholderCsvAnswers("이름,지분율,미성년자,회사급여,다른금융소득,그밖소득\n가,50,아니오,예,,\n나,50,예,아니오,100,\n");
    const ids = shareholderRows(r.answers), named = Object.fromEntries(Object.entries(r.answers).map(([k, v]) => [k.replace(/^sh_([^_]+)_/, (_, i) => `sh_${ids.indexOf(i)}_`), v]));
    expect(named).toEqual({ sh_0_name: "가", sh_0_share: 50, sh_0_minor: "아니오", sh_1_name: "나", sh_1_share: 50, sh_1_minor: "예", sh_1_wage: "받지 않음", sh_1_fin: 100 });
    expect(r.note).toContain("1명은 사원 목록에서");
  });
  it("지분율의 단위는 파일 전체로 정한다: 1%를 100%로 읽지 않는다(6-5)", () => {
    const shares = (t: string) => Object.entries(shareholderCsvAnswers(`이름,지분율\n${t}`).answers).filter(([k]) => k.endsWith("_share")).map(([, v]) => v);
    expect(shares("가,98.5\n나,1\n다,0.5\n")).toEqual([98.5, 1, 0.5]);
    expect(shares("가,0.6\n나,0.39\n다,0.01\n")).toEqual([60, 39, 1]);
    expect(shares("가,60%\n나,40%\n")).toEqual([60, 40]);
  });
  it("같은 주주.csv 를 두 기기에서 가져와도 줄 이름이 같아 합쳐도 두 벌이 되지 않는다. 줄 차례는 파일 차례", () => {
    const text = "이름,지분율\n나,50\n가,30\n가,20\n", a = shareholderCsvAnswers(text).answers;
    expect(shareholderCsvAnswers(text).answers).toEqual(a);
    expect(shareholderRows(a).map((id) => [a[`sh_${id}_name`], a[`sh_${id}_share`]])).toEqual([["나", 50], ["가", 30], ["가", 20]]);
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
});

import { describe, it, expect } from "vitest";
import { readCsv, corpTaxCsvAnswers, shareholderCsvAnswers, fixedAssetCsvAnswers, priorFrom } from "./oldinput";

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
});

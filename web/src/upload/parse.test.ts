import { describe, it, expect } from "vitest";
import { parseSheets, mergeUpload, UploadError } from "./parse";

// 모두 만든 가짜 자료다(실제 회사 자료 아님).
const J_HEAD = ["전표일자", "전표\n번호", "구분", "Code", "계정과목", "차변", "대변", "거래처", "Code", "적요"];

describe("분개장(엑셀)", () => {
  it("머리글로 알아보고 줄을 머리글 이름으로 만든다", () => {
    const r = parseSheets([[J_HEAD, ["2026-10-01", "00001", "차변", "81100", "복리후생비", 1000, "", "가상상사", "000001", "점심"]]], "a.xlsx");
    expect(r.kind).toBe("upload_journal");
    expect(r.rows).toEqual([{ 전표일자: "2026-10-01", 전표번호: "00001", 구분: "차변", Code: "81100", 계정과목: "복리후생비",
      차변: 1000, 대변: "", 거래처: "가상상사", Code_2: "000001", 적요: "점심" }]);
  });
  it("머리글이 위쪽 몇 줄 아래에 있어도 찾는다", () => {
    const r = parseSheets([[["분개장"], [], ["회사명 : 가상회사"], J_HEAD, ["2026-10-01", "1", "", "", "x", 1, "", "", "", ""]]], "a.xlsx");
    expect(r.rows.length).toBe(1);
  });
  it("빈 줄과 합계·소계·월계·누계 줄은 버린다", () => {
    const r = parseSheets([[J_HEAD,
      ["2026-10-01", "1", "", "", "x", 1, "", "", "", ""],
      ["", "", "", "", "", "", "", "", "", ""],
      ["", "", "", "", "[ 월      계 ]", 1, 1, "", "", ""],
      ["", "", "", "", "누계", 1, 1, "", "", ""],
      ["합 계", "", "", "", "", 1, 1, "", "", ""],
      ["소계", "", "", "", "", 1, 1, "", "", ""],
    ]], "a.xlsx");
    expect(r.rows.length).toBe(1);
  });
  it("일자가 비어 있는 이어지는 줄은 적요가 '합계'로 시작해도 남긴다", () => {
    const r = parseSheets([[J_HEAD,
      ["2026-10-01", "12", "차변", "", "x", 1, "", "", "", "첫 줄"],
      ["", "12", "대변", "", "y", "", 5000, "", "", "합계표 수수료"],
    ]], "a.xlsx");
    expect(r.rows.length).toBe(2);
  });
  it("날짜가 있는 줄은 적요가 '합계'로 시작해도 남긴다", () => {
    const r = parseSheets([[J_HEAD, ["2026-10-01", "1", "", "", "x", 1, "", "", "", "합계 정리"]]], "a.xlsx");
    expect(r.rows.length).toBe(1);
  });
  it("인쇄 저장 분개장: 쪽마다 되풀이되는 머리글·회사명은 빼고, MM/DD 일자에 기간의 해를 붙인다", () => {
    const head = ["일자", "전표번호", "계정코드", "계정과목", "적요", "차변", "대변", "구분", "거래처코드", "거래처명", "유형"];
    const period = "기 간  : 2026년 03월 01일 ~ 2027년 02월 28일";
    const r = parseSheets([[["분개장"], ["회사명 : 가상회사", period], head,
      ["12/31", "00001", "81100", "복리후생비", "", 1, "", "차변", "", "", "일반전표"],
      ["회사명 : 가상회사", period], head,
      ["01/02", "00002", "81100", "복리후생비", "", 1, "", "차변", "", "", "일반전표"],
      ["합 계", "", "", "", "", 2, 0, "", "", "", ""],
    ]], "b.xls");
    expect(r.kind).toBe("upload_journal");
    expect(r.rows.map((x) => x["일자"])).toEqual(["2026-12-31", "2027-01-02"]);
  });
});

describe("매입매출장(엑셀)", () => {
  const head = ["구분", "전표일자", "번호", "거래처", "사업자(주민)번호", "품명", "공급가액", "부가세", "합계", "신고월",
    "전자세금", "11일\n이내", "매입/매출\n유형", "분개유형"];
  it("알아보고, 구분(매입/매출)은 그대로 두며 주민번호 칸은 버린다", () => {
    const r = parseSheets([[head, ["매출", "2026-10-27", "9", "가상고객", "900101-1234567", "가상 매출", 100, 10, 110, "", "", "", "과세", ""]]], "c.xlsx");
    expect(r.kind).toBe("upload_sales_purchase");
    expect(r.rows[0]["구분"]).toBe("매출");
    expect(r.rows[0]["합계"]).toBe(110);
    expect(Object.keys(r.rows[0])).not.toContain("사업자(주민)번호");
  });
});

describe("전자세금계산서(엑셀)", () => {
  const head = ["일자", "Code", "거래처", "유형", "품명", "공급가액", "부가세", "합계", "차변계정", "대변계정", "관리", "전표상태"];
  const row = ["10-28", "000001", "가상상사", "과세", "가상 물품", 100, 10, 110, "외주비", "미지급금", "", "승인"];
  it("알아보고, 위쪽 제목줄의 '매출'로 구분을 붙인다", () => {
    const r = parseSheets([[["전자세금계산서 매출 조회"], head, row]], "x.xlsx");
    expect(r.kind).toBe("upload_tax_invoice");
    expect(r.rows[0]["구분"]).toBe("매출");
  });
  it("제목줄에 없으면 파일 이름으로 구분을 붙인다", () => {
    expect(parseSheets([[head, row]], "전자세금계산서(매입)_20261031.xlsx").rows[0]["구분"]).toBe("매입");
  });
  it("알 수 없으면 구분 칸을 만들지 않는다", () => {
    expect(Object.keys(parseSheets([[head, row]], "x.xlsx").rows[0])).not.toContain("구분");
  });
});

describe("자금계획서(.xls)", () => {
  it("지출입금현황: 자금구분 머리글을 쪽마다 새로 읽고, ▶구분을 줄에 붙이고, '계' 줄은 버린다", () => {
    const r = parseSheets([[
      ["", "", "", "자 금 계 획 서"], ["", "", "", "계획기간 : 2026년 11월"], ["회사명 :가상회사", "", "", "단위(원)"],
      ["자금구분", "1일", "2일"],
      ["▶지급계획", "", ""],
      ["예정일:2026.11.02-가상상사[000001]", "", 5],
      ["계", "", 5],
      ["회사명 :가상회사", "", "", "단위(원)"],
      ["자금구분", "8일", "9일"],
      ["▶입금계획", "", ""],
      ["예정일:2026.11.09-가상고객[000900]", "", 7],
    ]], "자금계획서_지출입금.xls");
    expect(r.kind).toBe("upload_fundplan");
    expect(r.rows).toEqual([
      { 계획기간: "2026-11", 구분: "지급계획", 자금구분: "예정일:2026.11.02-가상상사[000001]", "1일": "", "2일": 5 },
      { 계획기간: "2026-11", 구분: "입금계획", 자금구분: "예정일:2026.11.09-가상고객[000900]", "8일": "", "9일": 7 },
    ]);
  });
  it("현금대비잔액: 일자·항목명·입금액·지출액 머리글로 알아보고 [합계] 줄은 버린다", () => {
    const head = ["일자", "항목명", "입금액", "지출액", "현금잔액"];
    const r = parseSheets([[["계획기간 : 2026년11월"], head,
      ["", "  [전   월   이   월]", 9, "", ""],
      ["06", "미지급금 지급", "", 3, ""],
      ["", "예정일:2026.11.20261106-가상상사[000001]", "", 3, 6],
      ["", "  [합      계]", 0, 3, 6],
    ]], "자금계획서_현금대비.xls");
    expect(r.kind).toBe("upload_fundplan");
    expect(r.rows.length).toBe(3);
    expect(r.rows[1]).toMatchObject({ 계획기간: "2026-11", 일자: "06", 항목명: "미지급금 지급", 지출액: 3 });
  });
});

describe("알아볼 수 없는 파일", () => {
  it("예상한 머리글을 알려 주는 오류를 낸다", () => {
    let err: unknown;
    try { parseSheets([[["이름", "나이"], ["가", 1]]], "z.xlsx"); } catch (e) { err = e; }
    expect(err).toBeInstanceOf(UploadError);
    const msg = (err as Error).message;
    expect(msg).toContain("z.xlsx");
    expect(msg).toContain("전표번호");
    expect(msg).toContain("공급가액");
    expect(msg).toContain("자금구분");
  });
  it("여러 시트 중 알아보는 시트를 쓴다", () => {
    const r = parseSheets([[["메모"]], [J_HEAD, ["2026-10-01", "1", "", "", "x", 1, "", "", "", ""]]], "a.xlsx");
    expect(r.kind).toBe("upload_journal");
  });
});

describe("개인정보", () => {
  it("연락처·전화·계좌·주소·이메일 칸은 버리고 주민번호 모양 글자는 가린다", () => {
    const head = [...J_HEAD, "연락처", "전화번호", "계좌번호", "주소", "이메일"];
    const r = parseSheets([[head, ["2026-10-01", "1", "", "", "x", 1, "", "", "", "홍길동 800101-1234567", "a", "b", "c", "d", "e"]]], "a.xlsx");
    expect(Object.keys(r.rows[0])).toEqual(J_HEAD.map((h) => h.replace(/\s/g, "")).map((h, i) => (i === 8 ? "Code_2" : h)));
    expect(r.rows[0]["적요"]).toBe("홍길동 800101-1******");
  });
});

describe("저장 모양으로 합치기", () => {
  it("파일 이름을 칸 이름으로 해서 기존 자료에 더한다(같은 이름이면 바꾼다)", () => {
    const a = mergeUpload(undefined, "upload_journal", "a.xlsx", [{ x: 1 }], "2026-11-30T00:00:00Z");
    expect(a).toEqual({ label: "위하고 분개장(엑셀)", parts: { "a.xlsx": { at: "2026-11-30T00:00:00Z", rows: [{ x: 1 }] } } });
    const b = mergeUpload(a, "upload_journal", "b.xlsx", [{ x: 2 }], "t2");
    expect(Object.keys(b.parts)).toEqual(["a.xlsx", "b.xlsx"]);
    const c = mergeUpload(b, "upload_journal", "a.xlsx", [{ x: 3 }], "t3");
    expect(c.parts["a.xlsx"].rows).toEqual([{ x: 3 }]);
  });
});

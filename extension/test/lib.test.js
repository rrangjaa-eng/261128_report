import { describe, it, expect } from "vitest";
import { wehagoSourceOf, intranetSourceOf, scrub, wehagoRows, wehagoKey, tableRows, bodyText, intranetKey, rowIds } from "../src/lib.js";
import { setRange } from "../src/lib.js";

describe("자료 종류 알아보기", () => {
  it("위하고 응답 주소", () => {
    expect(wehagoSourceOf("https://smarta.wehago.com/smarta/sabk0113?x=1")).toBe("wehago_journal");
    expect(wehagoSourceOf("/smarta/safm0102")).toBe("wehago_plan");
    expect(wehagoSourceOf("/smarta/safm0102/detail?date=20261130")).toBe("wehago_plan_detail");
    expect(wehagoSourceOf("/smarta/sabk0114")).toBe(null);
  });
  it("인트라넷 쪽 주소", () => {
    expect(intranetSourceOf("/project/index")).toBe("intranet_projects");
    expect(intranetSourceOf("/project/index/3")).toBe("intranet_projects");
    expect(intranetSourceOf("/payment/index/")).toBe("intranet_payments");
    expect(intranetSourceOf("/project/payment")).toBe(null);
    expect(intranetSourceOf("/payment/confirm")).toBe(null);
  });
});

describe("개인정보 빼기", () => {
  it("연락처·계좌 칸은 버리고 주민번호는 가린다", () => {
    expect(scrub({ nm_trade: "가나", tel_no: "010", no_acnum: "123", nm_remark: "주민 900101-1234567 건" }))
      .toEqual({ nm_trade: "가나", nm_remark: "주민 900101-1****** 건" });
  });
});

describe("위하고 응답", () => {
  it("{data:[...]} 와 [...] 를 모두 받는다", () => {
    expect(wehagoRows('{"data":[{"a":1}],"tot":1}')).toEqual([{ a: 1 }]);
    expect(wehagoRows('[{"a":1},2]')).toEqual([{ a: 1 }]);
    expect(wehagoRows("not json")).toBe(null);
    expect(wehagoRows('{"x":1}')).toBe(null);
  });
  it("조회 열쇠는 기간·날짜만", () => {
    expect(wehagoKey("/smarta/sabk0113?start_date=20260101&end_date=20261130&sig=abc", "")).toBe("start_date=20260101&end_date=20261130");
    expect(wehagoKey("/smarta/safm0102/detail", "date=20261130&cd_fitem=12&token=z")).toBe("date=20261130&cd_fitem=12");
    expect(wehagoKey("/x", "")).toBe("전체");
  });
});

describe("인트라넷 표", () => {
  it("합계·빈 줄을 빼고 겹친 머리글에 번호를 붙인다", () => {
    const rows = tableRows(["번호", "담당자", "견적금액", "담당자", ""],
      [["1", "김", "1,000", "이", "x"], ["", "", "", "", ""], ["합계", "", "1,000", "", ""]]);
    expect(rows).toEqual([{ 번호: "1", 담당자: "김", 견적금액: "1,000", 담당자_2: "이", 칸5: "x" }]);
  });
});

describe("리뷰에서 나온 빈틈", () => {
  it("인트라넷 한글 머리글의 연락처·계좌·주소·이메일 칸은 버린다", () => {
    const rows = tableRows(["번호", "거래처", "계좌번호", "연락처", "휴대폰", "이메일", "주소", "금액"],
      [["1", "가나상사", "110-123-456789", "02-123-4567", "010-1234-5678", "a@b.c", "서울", "1,000"]]);
    expect(rows).toEqual([{ 번호: "1", 거래처: "가나상사", 금액: "1,000" }]);
  });
  it("숫자로 온 주민번호도 가리고, 날짜가 아닌 13자리는 그대로 둔다", () => {
    expect(scrub({ x: 9001011234567 })).toEqual({ x: "900101-1******" });
    expect(scrub("ref 2026113012345")).toBe("ref 2026113012345");
  });
  it("요청 본문이 URLSearchParams·FormData여도 기간 열쇠를 만든다", () => {
    const p = new URLSearchParams({ start_date: "20260101", end_date: "20260630", sid: "x" });
    expect(wehagoKey("/smarta/sabk0113", bodyText(p))).toBe("start_date=20260101&end_date=20260630");
    const f = new FormData(); f.append("gisu", "12");
    expect(wehagoKey("/smarta/sabk0113", bodyText(f))).toBe("gisu=12");
    expect(bodyText(undefined)).toBe("");
  });
  it("인트라넷 열쇠는 쪽 번호뿐 아니라 검색 조건도 담는다(세션 값은 뺌)", () => {
    expect(intranetKey("/project/index", "?status=done&page=2&token=abc")).toBe("page=2&status=done");
    expect(intranetKey("/project/index/3", "")).toBe("page=3");
    expect(intranetKey("/project/index", "")).toBe("page=1");
  });
});

describe("분개장 조회 기간 바꾸기(「지금 모으기」 때만)", () => {
  it("쿼리 글자의 start_date·end_date 만 바꾸고 나머지는 그대로", () => {
    expect(setRange("start_date=20260101&end_date=20261130&gisu=2", "20260101", "20261231"))
      .toBe("start_date=20260101&end_date=20261231&gisu=2");
  });
  it("JSON 글자도 바꾼다", () => {
    expect(setRange('{"start_date":"20260301","end_date":"20261130","gisu":"2"}', "20260101", "20261231"))
      .toBe('{"start_date":"20260101","end_date":"20261231","gisu":"2"}');
  });
  it("주소의 ? 뒤도 바꾼다", () => {
    expect(setRange("/smarta/sabk0113?gisu=2&start_date=20260101&end_date=20261130", "20260101", "20261231"))
      .toBe("/smarta/sabk0113?gisu=2&start_date=20260101&end_date=20261231");
  });
  it("기간이 없으면 그대로", () => {
    expect(setRange("gisu=2", "20260101", "20261231")).toBe("gisu=2");
  });
});

describe("위하고 요청 열쇠(JSON 본문)", () => {
  it("JSON 본문에서도 기간을 뽑는다", () => {
    expect(wehagoKey("/smarta/sabk0113", '{"start_date":"20260101","end_date":"20261231","gisu":"2","token":"x"}'))
      .toBe("start_date=20260101&end_date=20261231&gisu=2");
  });
});

describe("rowIds: 인트라넷 줄 링크 속 고유번호", () => {
  it("프로젝트 줄의 /project/payment?pro_num", () => {
    expect(rowIds("project", ["/project/view/9", "/project/payment?pro_num=1234"])).toEqual({ pro_num: "1234" });
  });
  it("지급 요청 줄의 onclick 미리보기에서 pro_num·quo_num(&amp; 포함)", () => {
    const onclick = "window.open('/preview/paymentwrite?pro_num=77&amp;quo_num=5,6&amp;cmd=check')";
    expect(rowIds("payment", [onclick])).toEqual({ pro_num: "77", quo_num: "5,6" });
  });
  it("다른 주소의 pro_num 은 보지 않고, 없으면 빈 글자", () => {
    expect(rowIds("payment", ["/payment/index?pro_num=5"])).toEqual({ pro_num: "", quo_num: "" });
    expect(rowIds("project", [])).toEqual({ pro_num: "" });
  });
  it("한 줄에 서로 다른 pro_num 이면 비우고 확인 필요", () => {
    const r = rowIds("project", ["/project/payment?pro_num=1", "/project/payment?pro_num=2"]);
    expect(r.pro_num).toBe("");
    expect(r.고유번호확인).toMatch(/서로 다른/);
  });
  it("tableRows 가 줄마다 고유번호를 붙이고, 합계 줄을 버려도 짝이 어긋나지 않음", () => {
    const rows = tableRows(["번호", "행사명"], [["합계", ""], ["1", "[A1]행사"]], [{ pro_num: "9" }, { pro_num: "10" }]);
    expect(rows).toEqual([{ pro_num: "10", 번호: "1", 행사명: "[A1]행사" }]);
  });
});

import { replacedSource } from "../src/lib.js";
import { mergeSource } from "../../server/source-merge.mjs";
describe("자료 통째로 바꾸기: 뺀 조각을 적는다(땜빵 조사 묶음 1)", () => {
  const AT = "2026-12-17T00:00:00.000Z";
  it("새 조각에 없는 옛 조각은 그 조각의 받은 시각으로 removed 에 남고, 다시 받으면 지운다", () => {
    const old = { label: "카드", parts: { a: { at: "2026-12-10T00:00:00Z", rows: [1] }, b: { at: "2026-12-11T00:00:00Z", rows: [2] } } };
    const s = replacedSource(old, { a: [9] }, AT, "카드");
    expect(s).toEqual({ label: "카드", at: AT, parts: { a: { at: AT, rows: [9] } }, removed: { b: "2026-12-11T00:00:00Z" } });
    const s2 = replacedSource(s, { a: [9], b: { rows: [3] } }, AT, "카드");
    expect(s2.removed).toBeUndefined();
  });
  it("못 받아 옛 조각에 진단만 붙이면 통째로 받은 때는 그대로다: 클라우드의 새 조각과 함께 옛 조각이 되살아나거나, 새 PC가 클라우드 것을 지우지 않게(2026-12-28 검토)", () => {
    const diag = { rows: [], info: { 오류: "못 받음" } }, p = (at) => ({ at, rows: [1] });
    const cloud = { label: "카드", at: "2026-12-03T00:00:00Z", parts: { new: p("2026-12-03T00:00:00Z") } };
    const old = { label: "카드", at: "2026-12-01T00:00:00Z", parts: { old: p("2026-12-01T00:00:00Z") }, removed: { x: "2026-11-01T00:00:00Z" } };
    const failed = replacedSource(old, { old: old.parts.old, 진단: diag }, AT, "카드");
    expect(failed.at).toBe(old.at);
    expect(Object.keys(mergeSource(failed, cloud).source.parts).sort()).toEqual(["new", "진단"]);
    const fresh = replacedSource(undefined, { 진단: diag }, AT, "카드");
    expect(fresh.at).toBeUndefined();
    expect(Object.keys(mergeSource(fresh, cloud).source.parts).sort()).toEqual(["new", "진단"]);
    expect(replacedSource(old, { old: { rows: [2] }, 진단: diag }, AT, "카드").at).toBe(AT);   // 일부라도 새로 받음
    expect(replacedSource(old, { 진단: diag }, AT, "카드").at).toBe(AT);                        // 옛 조각을 뺌
    expect(replacedSource(old, {}, AT, "카드").at).toBe(AT);
  });
  it("처음 받는 자료는 removed 가 없다", () => expect(replacedSource(undefined, { a: [1] }, AT, "카드").removed).toBeUndefined());
});

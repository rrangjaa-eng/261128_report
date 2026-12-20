import { describe, it, expect } from "vitest";
import { pickYearSelect, nextPagerIndex, planMonths, smartaScreenUrl, intranetPageUrl, pageSig, pageGap, listNo, monthLabel, monthsByYear } from "../src/auto-lib.js";
import { sameYearList } from "../../web/src/calc/parts.ts";

const SRC = "https://smarta.wehago.com/#/smarta/account/SABK0113?cno=123&cd_com=abc&gisu=2&yminsa=2026&searchDate=20261130";

describe("자금계획 달 목록", () => {
  it("지난달 + 이번 달부터 6개월(해 넘김 포함)", () => {
    expect(planMonths(new Date(2026, 10, 30), 6)).toEqual(["202610", "202611", "202612", "202701", "202702", "202703", "202704"]);
  });
  it("지난달 + 이번 달 + 3개월 뒤 달까지(사용자 결정 2026-12-02: ahead = 3 + 1)", () => {
    expect(planMonths(new Date(2026, 11, 2), 4)).toEqual(["202611", "202612", "202701", "202702", "202703"]);
  });
  it("1월이면 지난달은 작년 12월", () => {
    expect(planMonths(new Date(2027, 0, 5), 1)).toEqual(["202612", "202701"]);
  });
  it("해마다 나눈다(기수가 해마다 다름)", () => {
    expect(monthsByYear(["202612", "202701", "202702"])).toEqual([[2026, ["202612"]], [2027, ["202701", "202702"]]]);
  });
  it("달 목록에서 누를 글자", () => {
    expect(monthLabel("202701")).toBe("2027년 01월");
  });
});

describe("위하고 화면 주소", () => {
  it("연도 없이: 화면 번호만 바꾸고 나머지 주소는 그대로(예전 확장과 같음, 분개장)", () => {
    expect(smartaScreenUrl(SRC, "SABK0113")).toBe("https://smarta.wehago.com/#/smarta/account/SABK0113?cno=123&cd_com=abc&gisu=2&yminsa=2026&searchDate=20261130");
  });
  it("연도를 주면: 기수·연도를 그해로, 날짜(searchDate)는 뺀다(자금계획 계획월 보기)", () => {
    expect(smartaScreenUrl(SRC, "SAFM0102", 2026)).toBe("https://smarta.wehago.com/#/smarta/account/SAFM0102?cno=123&cd_com=abc&gisu=2&yminsa=2026");
    expect(smartaScreenUrl(SRC, "SAFM0102", 2027)).toBe("https://smarta.wehago.com/#/smarta/account/SAFM0102?cno=123&cd_com=abc&gisu=3&yminsa=2027");
  });
  it("searchData 가 있으면 그해 1/1~12/31로 바꾼다", () => {
    const src = SRC + "&searchData=2026010120261130";
    expect(smartaScreenUrl(src, "SAFM0102", 2027)).toContain("searchData=2027010120271231");
  });
  it("연도를 주었는데 주소에 기수·연도가 없으면 null", () => {
    expect(smartaScreenUrl("https://smarta.wehago.com/#/smarta/account/SABK0113?cno=1", "SAFM0102", 2026)).toBe(null);
  });
  it("회계 화면이 아닌 탭이면 null", () => {
    expect(smartaScreenUrl("https://smarta.wehago.com/#/main", "SABK0113", 2026)).toBe(null);
  });
});

describe("인트라넷 쪽 넘기기", () => {
  it("쪽 주소: 프로젝트는 건너뛸 줄 수, 지급 요청은 쪽 번호", () => {
    // 실제(2026-11-30): 프로젝트 ?page=11 → 152번 다음 11줄 건너뜀, 지급 요청 ?page=10 → 10쪽(732−90=642번부터).
    expect(intranetPageUrl("project", 1, 0)).toBe("https://intranet.plant8.co.kr/project/index/");
    expect(intranetPageUrl("project", 2, 10)).toBe("https://intranet.plant8.co.kr/project/index/?page=10");
    expect(intranetPageUrl("payment", 1, 0)).toBe("https://intranet.plant8.co.kr/payment/index/");
    expect(intranetPageUrl("payment", 2, 10)).toBe("https://intranet.plant8.co.kr/payment/index/?page=2");
    expect(intranetPageUrl("payment", 3, 20)).toBe("https://intranet.plant8.co.kr/payment/index/?page=3");
    // 내년 프로젝트 목록: 연도 조건 gyear
    expect(intranetPageUrl("project", 1, 0, 2027)).toBe("https://intranet.plant8.co.kr/project/index/?gyear=2027");
    expect(intranetPageUrl("project", 2, 10, 2027)).toBe("https://intranet.plant8.co.kr/project/index/?page=10&gyear=2027");
    // 0.9.2: 받은 내년 목록이 올해 목록과 같은지는 내용(pro_num)으로 본다. 합계 줄은 빼고, 빈 목록은 같지 않다.
    const R = (no, id) => ({ 번호: no, pro_num: id });
    const year = [R("9,000", ""), R("2", "12"), R("1", "11")];
    expect(sameYearList([R("9,000", ""), R("2", "12"), R("1", "11")], year, "project")).toBe(true);
    expect(sameYearList([R("1", "21")], year, "project")).toBe(false);
    expect(sameYearList([R("2", "12"), R("1", "21")], year, "project")).toBe(false);
    expect(sameYearList([], year, "project")).toBe(false);
    // 0.9.2: 연도는 화면의 고르는 칸으로 바꾼다. 이름이 gyear 인 칸이 먼저, 없으면 연도 보기가 둘 이상인 칸 하나.
    const yo = (...ys) => ys.map((y) => ({ value: String(y), text: `${y}년` }));
    const team = { name: "team", value: "", options: [{ value: "", text: "팀" }, { value: "3", text: "1팀" }] };
    expect(pickYearSelect([team, { name: "gyear", value: "2026", options: yo(2025, 2026, 2027) }], 2027)).toEqual({ index: 1, value: "2027", now: "2026" });
    expect(pickYearSelect([{ name: "y", value: "2027", options: yo(2026, 2027) }, team], 2027)).toEqual({ index: 0, value: "2027", now: "2027" });
    expect(pickYearSelect([team], 2027)).toBeNull();
    expect(pickYearSelect([{ name: "gyear", value: "2026", options: yo(2025, 2026) }], 2027)).toBeNull();
    expect(pickYearSelect([{ name: "a", value: "2026", options: yo(2026, 2027) }, { name: "b", value: "2026", options: yo(2026, 2027) }], 2027)).toBeNull();
    // 다음 쪽 링크: 주소의 page 값이 맞는 링크가 먼저, 없으면 글자가 쪽 번호인 링크. 없으면 끝.
    const pg = [{ href: "/project/index/?page=10", text: "2" }, { href: "/project/index/?page=20", text: "3" }, { href: "#", text: "2" }];
    expect(nextPagerIndex(pg, 20, 3)).toBe(1);
    expect(nextPagerIndex([{ href: "javascript:go(2)", text: "2" }], 10, 2)).toBe(0);
    expect(nextPagerIndex(pg, 30, 4)).toBe(-1);
  });
  it("합계 줄은 번호가 아님", () => {
    expect(listNo({ 번호: "1,234,567,890" })).toBe(null);
    expect(listNo({ 번호: "152" })).toBe(152);
  });
  it("쪽 사이 번호가 끊기거나 겹치면 알린다", () => {
    const pg = (...ns) => ns.map((n) => ({ 번호: String(n) }));
    expect(pageGap(null, pg(152, 151, 150))).toBe("");
    expect(pageGap(150, pg(149, 148))).toBe("");
    expect(pageGap(143, pg(141, 140))).toMatch(/빠짐/);        // 0.7.1 프로젝트: 합계 줄을 세어 한 줄씩 빠짐
    expect(pageGap(723, pg(642, 641))).toMatch(/빠짐/);        // 0.7.1 지급 요청: 9쪽씩 빠짐
    expect(pageGap(150, pg(150, 149))).toMatch(/겹침/);
    expect(pageGap(null, [{ 이름: "가" }])).toBe("");         // 번호 칸 없는 목록은 보지 않음
  });
  it("같은 줄이 다시 나오면 같은 쪽으로 본다(끝쪽 다음)", () => {
    const a = [{ 번호: "1", 이름: "가" }], b = [{ 번호: "1", 이름: "가" }], c = [{ 번호: "2", 이름: "나" }];
    expect(pageSig(a)).toBe(pageSig(b));
    expect(pageSig(a)).not.toBe(pageSig(c));
    expect(pageSig([])).toBe("");
  });
});

import { pageShape } from "../src/auto-lib.js";
it("연도 보기는 값이 먼저이고 값에 연도가 없으면 글자를 읽는다", async () => {
  const { hasYearSelect, passiveIntranetKey } = await import("../src/auto-lib.js");
  const selects = [{ name: "period", value: "next", options: [
    { value: " 2026", text: "2025년" }, { value: "next", text: " 2027년" },
  ] }];
  expect(hasYearSelect(selects)).toBe(true);
  expect(pickYearSelect(selects, 2026)).toEqual({ index: 0, value: " 2026", now: "2027" });
  expect(pageShape({ selects }, 2026).고른연도).toBe("2027");
  expect(passiveIntranetKey({ source: "intranet_projects", selects }, new Date("2026-02-01"))).toBeNull();
});

describe("pageShape (0.9.3 진단)", () => {
  it("자료 값은 빼고 화면 짜임만 남긴다. 연도 칸만 보기를 적는다", () => {
    const m = { key: "page=1", rows: [{ 번호: "12", 행사명: "비밀" }, { 번호: "11", 행사명: "비밀2" }],
      selects: [{ name: "gyear", value: "2026", form: true, onchange: false, options: [{ value: "2026", text: "2026" }, { value: "2027", text: "2027" }] },
        { name: "who", value: "kim", options: [{ value: "kim", text: "김아무개" }, { value: "lee", text: "이아무개" }] }],
      pager: [{ href: "?page=10", text: "2" }], shape: { forms: [{ method: "post", action: "/project", fields: ["select=gyear"] }], buttons: ["input:조회"] } };
    const s = pageShape(m, 2027);
    expect(s.줄수).toBe(2); expect(s.번호).toBe("12~11"); expect(s.고른연도).toBe("2026");
    expect(s.칸[0].보기).toEqual(["2026|2026", "2027|2027"]);
    expect(s.칸[1]).toEqual({ 이름: "who", 양식안: false, 바꾸면동작: false, 보기수: 2 });
    expect(JSON.stringify(s)).not.toMatch(/비밀|아무개/);
    expect(s.단추).toEqual(["input:조회"]);
  });
});

import { listNo as listNo094, pageGap as pageGap094 } from "../src/auto-lib.js";
describe("합계가 0원인 목록 (0.9.4)", () => {
  it("번호 칸이 0 인 합계 줄은 줄이 아니다(2026-12-01 실제 2027년 목록: 합계 줄 0 + 프로젝트 1줄)", () => {
    expect(listNo094({ 번호: "0" })).toBe(null);
    expect(listNo094({ 번호: "1" })).toBe(1);
    const rows = [{ 번호: "0" }, { 번호: "1", pro_num: "9" }];
    const kept = rows.filter((r) => listNo094(r) !== null);
    expect(kept).toEqual([{ 번호: "1", pro_num: "9" }]);
    expect(pageGap094(null, kept)).toBe("");
  });
});

import { keepMissingOpening } from "../src/auto-lib.js";
describe("계정별 거래처 값: 못 받은 계정은 예전 것 그대로(코덱스 검토 확장 M03)", () => {
  it.each([2027, 2030])("%i년: 받은 계정은 새것, 못 받은 계정은 예전 조각과 받은 시각을 남긴다", (Y) => {
    const old = { 10800: { at: `${Y - 1}-12-01T00:00:00Z`, rows: [{ cd_trade: "1" }], info: { 계정코드: "10800" } }, 진단: { at: "x", rows: [] }, 25100: { at: "o", rows: [{ cd_trade: "9" }] } };
    const got = keepMissingOpening({ 25100: { rows: [{ cd_trade: "2" }] } }, old, ["10800"]);
    expect(got[10800]).toEqual(old[10800]);
    expect(got[25100].rows).toEqual([{ cd_trade: "2" }]);
    expect(got.진단).toBeUndefined();
  });
});

describe("올해 ± 1년 인트라넷 목록(0.11.19, 2026-12-17 사용자: 1월에 기본 연도가 바뀌어도 작년 것이 계속 보이게)", () => {
  it("내년 = 올해 + 1, 작년 = 올해 − 1(새 인트라넷 첫 해 2026 이전은 없음). 서울 날짜 기준", async () => {
    const { intranetYears } = await import("../src/auto-lib.js");
    expect(intranetYears(new Date("2026-12-17T02:00:00Z"))).toEqual({ prev: null, now: 2026, next: 2027 });
    // 서울은 이미 1월 1일(UTC 12/31 15시 넘음)
    expect(intranetYears(new Date("2026-12-31T15:30:00Z"))).toEqual({ prev: 2026, now: 2027, next: 2028 });
    expect(intranetYears(new Date("2027-01-02T00:00:00Z"))).toEqual({ prev: 2026, now: 2027, next: 2028 });
    expect(intranetYears(new Date("2028-12-31T14:59:00Z"))).toEqual({ prev: 2027, now: 2028, next: 2029 });
    expect(intranetYears(new Date("2029-06-30T00:00:00Z"))).toEqual({ prev: 2028, now: 2029, next: 2030 });
    expect(intranetYears(new Date("2030-01-01T00:00:00Z"))).toEqual({ prev: 2029, now: 2030, next: 2031 });
  });
  it("연도 고르는 칸이 화면에 있는지(그 연도 보기가 없어도)", async () => {
    const { hasYearSelect } = await import("../src/auto-lib.js");
    const yo = (...ys) => ys.map((y) => ({ value: String(y), text: String(y) }));
    expect(hasYearSelect([{ name: "gyear", value: "2027", options: yo(2027, 2028) }])).toBe(true);
    expect(hasYearSelect([{ name: "x", value: "2027", options: yo(2026, 2027) }])).toBe(true);
    expect(hasYearSelect([{ name: "team", value: "", options: [{ value: "a", text: "가팀" }] }])).toBe(false);
    expect(hasYearSelect([])).toBe(false);
  });
  it("작년 목록도 올해 목록과 같으면 다른 해 목록이 아님", () => {
    expect(sameYearList([{ 번호: "1", pro_num: "5" }], [{ 번호: "2", pro_num: "5" }, { 번호: "1", pro_num: "6" }], "project")).toBe(true);
    expect(sameYearList([{ 번호: "1", pro_num: "7" }], [{ 번호: "1", pro_num: "5" }], "project")).toBe(false);
  });
});

describe("지급요청 다른 해 목록이 올해와 같은지(0.11.19)", () => {
  it("지급요청은 요청 고유번호 quo_num 으로 본다(같은 프로젝트 요청이 두 해에 걸칠 수 있음)", () => {
    const thisY = [{ 번호: "2", pro_num: "5", quo_num: "100" }, { 번호: "1", pro_num: "5", quo_num: "101" }];
    expect(sameYearList([{ 번호: "1", pro_num: "5", quo_num: "200" }], thisY, "payment")).toBe(false);
    expect(sameYearList([{ 번호: "1", pro_num: "5", quo_num: "101" }], thisY, "payment")).toBe(true);
  });
});

describe("본인이 인트라넷에서 다른 해를 골라 볼 때(0.11.19)", () => {
  it("올해가 아닌 해를 고른 목록 화면은 올해 목록 자리에 저장하지 않고, 저장하는 목록 조각 열쇠에는 그 해(gyear)를 붙인다", async () => {
    const { passiveIntranetKey } = await import("../src/auto-lib.js");
    const sel = (v) => [{ name: "gyear", value: String(v), options: [2026, 2027, 2028].map((y) => ({ value: String(y), text: String(y) })) }];
    const now = new Date("2027-01-05T00:00:00Z");
    expect(passiveIntranetKey({ source: "intranet_payments", key: "page=2", selects: sel(2027) }, now)).toBe("page=2&gyear=2027");
    expect(passiveIntranetKey({ source: "intranet_payments", key: "page=1", selects: sel(2026) }, now)).toBeNull();
    expect(passiveIntranetKey({ source: "intranet_projects", key: "page=1", selects: sel(2028) }, now)).toBeNull();
    // 연도 칸이 없는 화면도 목록이면 그때의 올해(서울)를 붙인다. 다른 자료는 열쇠 그대로.
    expect(passiveIntranetKey({ source: "intranet_projects", key: "page=1", selects: [] }, now)).toBe("page=1&gyear=2027");
    expect(passiveIntranetKey({ source: "wehago_journal", key: "start_date=20270101" }, now)).toBe("start_date=20270101");
    // 연도 칸을 못 찾았어도 주소에 다른 해가 적혀 있으면 그 해 목록이므로 올해 자리에 두지 않는다.
    expect(passiveIntranetKey({ source: "intranet_payments", key: "page=1&gyear=2025", selects: [] }, now)).toBeNull();
    expect(passiveIntranetKey({ source: "intranet_payments", key: "page=1&gyear=2027", selects: [] }, now)).toBe("page=1&gyear=2027");
  });
  it("목록 조각 열쇠의 해는 하나만: 이미 붙은 gyear 는 바꾼다", async () => {
    const { intranetPartKey } = await import("../src/auto-lib.js");
    expect(intranetPartKey("page=1", 2026)).toBe("page=1&gyear=2026");
    expect(intranetPartKey("page=1&gyear=2025&x=1", 2026)).toBe("page=1&x=1&gyear=2026");
    expect(intranetPartKey("gyear=2025&page=1", 2026)).toBe("page=1&gyear=2026");
  });
});

import { describe, it, expect } from "vitest";
import { captureKey, wehagoSourceOf, wehagoRows, CLOSE_SOURCES, SOURCES } from "../src/lib.js";
import { CLOSE_SCREENS, closeYears, seoulYearOf, smartaScreenUrl, STEPS } from "../src/auto-lib.js";

// 0.10.0 결산 화면(재무상태표·이익잉여금처분계산서). 값은 가짜.
describe("결산 화면 자료", () => {
  it("응답 주소로 알아본다(예전 프로그램이 읽던 주소)", () => {
    expect(wehagoSourceOf("https://smarta.wehago.com/smarta/sacl0105/main/?gisu=5")).toBe("wehago_bs");
    expect(wehagoSourceOf("https://smarta.wehago.com/smarta/sacl0108/plusforw?gisu=5")).toBe("wehago_surplus");
    expect(wehagoSourceOf("https://smarta.wehago.com/smarta/sacl0105/other/")).toBeNull();
    expect(CLOSE_SOURCES.every((k) => SOURCES[k])).toBe(true);
  });
  it("재무상태표는 main 칸의 계정 줄", () => {
    const rows = wehagoRows(JSON.stringify({ data: { main: [{ cd_acctit: "10300", nm_acctit: "보통예금", mn_bungae_left: 100, mn_bungae_right: 0 }] } }), "wehago_bs");
    expect(rows).toEqual([{ cd_acctit: "10300", nm_acctit: "보통예금", mn_bungae_left: 100, mn_bungae_right: 0 }]);
    expect(wehagoRows(JSON.stringify({ data: { other: [] } }), "wehago_bs")).toBeNull();
  });
  it("처분계산서는 g_list 줄에 전기 연도(g_date da_tdatey)를 붙인다", () => {
    const rows = wehagoRows(JSON.stringify({ data: { g_date: [{ da_tdatey: "2025" }], g_list: [{ nm_sq: "Ⅰ. 미처분이익잉여금", ty_depth: "1", mn_sqc: 0, mn_calc: 700, mn_sq: 0, mn_cal: 500 }] } }), "wehago_surplus");
    expect(rows).toEqual([{ nm_sq: "Ⅰ. 미처분이익잉여금", ty_depth: "1", mn_sqc: 0, mn_calc: 700, mn_sq: 0, mn_cal: 500, da_tdatey: "2025" }]);
  });
  it("요청의 기수가 조각 정보에 남아 해 확인에 쓰인다", () => {
    expect(captureKey("wehago_surplus", "https://smarta.wehago.com/smarta/sacl0108/plusforw?gisu=1&token=x", "")).toBe("gisu=1");
  });
  it("처분계산서 모양이 다르면 칸 이름만 남긴 진단 줄", () => {
    const rows = wehagoRows(JSON.stringify({ data: { list: [], g_date: [] } }), "wehago_surplus");
    expect(rows).toEqual([{ 진단: 1, 줄수: 0, 칸: "g_date,list" }]);
  });
  it("화면 번호·해·단계 순서", () => {
    expect(CLOSE_SCREENS.bs).toMatchObject({ code: "SACL0105", source: "wehago_bs" });
    expect(CLOSE_SCREENS.surplus).toMatchObject({ code: "SACL0108", source: "wehago_surplus" });
    expect(closeYears(new Date(2026, 11, 1))).toEqual([2026, 2025]);
    const ids = STEPS.map((s) => s.id);
    expect(ids.indexOf("close_bs")).toBe(ids.indexOf("trial_balance") + 1);
    expect(STEPS.find((s) => s.id === "close_surplus")?.wehago).toBe(true);
  });
  it("작년 화면 주소는 기수·연도를 바꾼다", () => {
    const from = "https://smarta.wehago.com/#/smarta/account/SABK0113?gisu=5&yminsa=2026&searchData=2026010120261231";
    expect(smartaScreenUrl(from, CLOSE_SCREENS.bs.code, 2025)).toBe("https://smarta.wehago.com/#/smarta/account/SACL0105?gisu=4&yminsa=2025&searchData=2025010120251231");
  });
});

describe("받은 시각의 해는 서울 기준(코덱스 검토 확장 M02)", () => {
  it.each([2027, 2028, 2030])("%i년 1월 1일 0시 30분(서울)에 받은 것은 그해", (y) => {
    expect(seoulYearOf(`${y - 1}-12-31T15:30:00.000Z`)).toBe(String(y));
    expect(seoulYearOf(`${y - 1}-12-31T14:59:00.000Z`)).toBe(String(y - 1));
  });
  it("읽을 수 없으면 앞 네 자리", () => { expect(seoulYearOf("2027년")).toBe("2027"); expect(seoulYearOf(undefined)).toBe(""); });
});

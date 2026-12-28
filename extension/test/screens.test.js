// 확장 0.4.0: 위하고 화면 3개(합계잔액시산표·차입금현황·거래처별초기이월) 더 받기
import { describe, it, expect } from "vitest";
import { SOURCES, wehagoSourceOf, wehagoRows, wehagoTotal, captureKey, condNote, scrub, AUTO_ONLY_SOURCES } from "../src/lib.js";
import { STEPS, WEHAGO_SCREENS, CARD_SCREEN, checkCardRows, checkExcelCardRows, pickExcelCapture, excelResult, excelCardKey, cardYearOf, cardCapturesOfYear, splitCardCaptures, pickFailNote, cardStatusProblem, isStatusAllItem, isStatusOption, statusPickFailNote, cardDiagParts, cardCapturesNote, hasCompanyList, thisYearScreenUrl, smartaScreenUrl, baseDate, screenInfo, openingAccounts, openingAccountOf } from "../src/auto-lib.js";
import { checkRestore } from "../src/restore-lib.js";

const SRC = "https://smarta.wehago.com/#/smarta/account/SABK0113?cno=123&cd_com=abc&gisu=2&yminsa=2026&searchDate=20261130";

describe("새 자료 종류 알아보기(응답 주소, 예전 확장 NEED 규칙)", () => {
  it("합계잔액시산표 /sacl0104/account", () => {
    expect(wehagoSourceOf("https://smarta.wehago.com/smarta/sacl0104/account/")).toBe("wehago_trial_balance");
    expect(wehagoSourceOf("/smarta/sacl0104/account?x=1")).toBe("wehago_trial_balance");
    expect(wehagoSourceOf("/smarta/sacl0104/account/detail")).toBe(null);
    expect(wehagoSourceOf("/smarta/sacl0104/init")).toBe(null);
  });
  it("차입금현황 /safm0109 (끝)", () => {
    expect(wehagoSourceOf("/smarta/safm0109/")).toBe("wehago_loans");
    expect(wehagoSourceOf("/smarta/safm0109")).toBe("wehago_loans");
    expect(wehagoSourceOf("/smarta/safm0109/condition")).toBe(null);
  });
  it("거래처별초기이월 /sabm0109/bsflist (뒤에 _01 등이 붙음)", () => {
    expect(wehagoSourceOf("/smarta/sabm0109/bsflist_01/")).toBe("wehago_opening");
    expect(wehagoSourceOf("/smarta/sabm0109/bsflist")).toBe("wehago_opening");
    // 0.9.7: sabm0109 아래 다른 응답은 계정별 거래처 값 후보(relay 가 계정을 차례로 누르는 동안만 받음)
    expect(wehagoSourceOf("/smarta/sabm0109/init")).toBe("wehago_opening_trade");
    expect(wehagoSourceOf("/smarta/sabm0110/x")).toBe(null);
  });
  it("예전 종류는 그대로", () => {
    expect(wehagoSourceOf("/smarta/sabk0113")).toBe("wehago_journal");
    expect(wehagoSourceOf("/smarta/safm0102/detail?date=1")).toBe("wehago_plan_detail");
  });
  it("SOURCES 이름표", () => {
    expect(SOURCES.wehago_trial_balance.label).toBe("위하고 합계잔액시산표");
    expect(SOURCES.wehago_loans.label).toBe("위하고 차입금현황");
    expect(SOURCES.wehago_opening.label).toBe("위하고 거래처별초기이월");
  });
});

describe("새 화면 응답 → 줄", () => {
  it("시산표는 main_rows 를 줄로 쓴다({data:{...}} 로 싸여 와도)", () => {
    const body = { bigclass_rows: [{ x: 1 }], main_rows: [{ cd_acctit: "10300", llp: 5, rrp: 0 }, { cd_acctit: null, nm_acctitpr: "<자산>" }] };
    expect(wehagoRows(JSON.stringify(body), "wehago_trial_balance")).toEqual(body.main_rows);
    expect(wehagoRows(JSON.stringify({ data: body }), "wehago_trial_balance")).toEqual(body.main_rows);
    expect(wehagoRows('{"bigclass_rows":[]}', "wehago_trial_balance")).toBe(null);
  });
  it("차입금현황은 group01 을 줄로 쓰고, 계좌번호 칸은 버리고 이름 끝 계좌번호도 지운다", () => {
    const body = { group01: [{ nm_trade: "신한대출_기술보증기금_987654321098", no_acnum: "110-123", mn_janac: 300000000, da_expire: "20270421" }], group02: {} };
    expect(wehagoRows(JSON.stringify(body), "wehago_loans")).toEqual([{ nm_trade: "신한대출_기술보증기금", mn_janac: 300000000, da_expire: "20270421" }]);
    expect(wehagoRows('{"group01":[],"group02":{}}', "wehago_loans")).toEqual([]);
  });
  it("거래처별초기이월은 목록 그대로", () => {
    expect(wehagoRows('[{"cd_acctit":"10800","mn_amt":7000000}]', "wehago_opening")).toEqual([{ cd_acctit: "10800", mn_amt: 7000000 }]);
  });
  it("예전 종류는 종류를 안 줘도 그대로", () => {
    expect(wehagoRows('{"data":[{"a":1}]}')).toEqual([{ a: 1 }]);
  });
  it("화면이 알려 주는 전체 건수(있을 때만)", () => {
    expect(wehagoTotal('{"data":[],"totalCount":12}')).toBe(12);
    expect(wehagoTotal('{"data":{"main_rows":[],"total_count":"7"}}')).toBe(7);
    expect(wehagoTotal('{"main_rows":[]}')).toBe(null);
    expect(wehagoTotal('[{"a":1}]')).toBe(null);
    expect(wehagoTotal("x")).toBe(null);
  });
});

describe("이름 끝 계좌번호 지우기(scrub)", () => {
  it("밑줄 뒤 10자리 넘는 숫자는 지우고, 날짜 같은 8자리는 둔다", () => {
    expect(scrub({ nm_trade: "국민은행_123-456-78901234" })).toEqual({ nm_trade: "국민은행" });
    expect(scrub({ nm_remark: "급여_20261125" })).toEqual({ nm_remark: "급여_20261125" });
    expect(scrub({ dt_insert: "20261113120000" })).toEqual({ dt_insert: "20261113120000" });
  });
});

describe("조회 열쇠", () => {
  it("시산표는 요청의 날짜 값을 남긴다(세션 값은 버림)", () => {
    expect(captureKey("wehago_trial_balance", "/smarta/sacl0104/account", '{"da_from":"20260101","da_to":"20261130","token":"z"}'))
      .toBe("da_from=20260101&da_to=20261130");
  });
  it("거래처별초기이월은 응답 주소 끝(bsflist_01 등)을 열쇠에 넣는다", () => {
    expect(captureKey("wehago_opening", "/smarta/sabm0109/bsflist_02/", "")).toBe("bsflist_02");
    expect(captureKey("wehago_opening", "/smarta/sabm0109/bsflist?gisu=2", "")).toBe("bsflist&gisu=2");
  });
  it("그 밖은 예전 열쇠", () => {
    expect(captureKey("wehago_loans", "/smarta/safm0109/", "")).toBe("전체");
    expect(captureKey("wehago_journal", "/smarta/sabk0113?start_date=20260101&end_date=20261231", "")).toBe("start_date=20260101&end_date=20261231");
  });
});

describe("단계 순서", () => {
  it("분개장 바로 다음이 시산표(같은 때 받은 것끼리 맞춰 봄)", () => {
    const ids = STEPS.map((s) => s.id);
    expect(ids[0]).toBe("journal");
    expect(ids[1]).toBe("trial_balance");
    expect(ids).toEqual(["journal", "trial_balance", "close_bs", "close_surplus", "loans", "opening", "fixed_assets", "card", "journal_prev", "plan", "payroll", "staff", "biz_income", "other_income", "wht_filings", "intranet_projects", "intranet_projects_next", "intranet_projects_prev", "intranet_payments", "intranet_payments_next", "intranet_payments_prev", "intranet_payment_details"]);
  });
  it("위하고 단계는 위하고 회계 탭이 있어야 한다", () => {
    expect(STEPS.filter((s) => s.wehago).map((s) => s.id)).toEqual(["journal", "trial_balance", "close_bs", "close_surplus", "loans", "opening", "fixed_assets", "card", "journal_prev", "plan", "payroll", "staff", "biz_income", "other_income", "wht_filings"]);
  });
  it("화면 단계는 화면 번호·자료 이름이 맞다", () => {
    expect(WEHAGO_SCREENS.trial_balance).toMatchObject({ code: "SACL0104", source: "wehago_trial_balance" });
    expect(WEHAGO_SCREENS.loans).toMatchObject({ code: "SAFM0109", source: "wehago_loans" });
    expect(WEHAGO_SCREENS.opening).toMatchObject({ code: "SABM0109", source: "wehago_opening" });
    expect(WEHAGO_SCREENS.fixed_assets).toMatchObject({ code: "SAAS0107", source: "wehago_fixed_assets" });
    for (const s of Object.values(WEHAGO_SCREENS)) expect(SOURCES[s.source]).toBeTruthy();
  });
});

describe("고정자산관리대장(0.9.5)", () => {
  it("응답 주소 /smarta/saas0107/allfixlist 로 알아보고, 줄 목록을 그대로 읽는다", () => {
    expect(wehagoSourceOf("https://smarta.wehago.com/smarta/saas0107/allfixlist/?gisu=2")).toBe("wehago_fixed_assets");
    expect(wehagoSourceOf("https://smarta.wehago.com/smarta/saas0107/other")).toBe(null);
    const rows = wehagoRows(JSON.stringify([{ cd_fixast: "000001", mn_ctdepre1: 200 }, { cd_fixast: null, nm_fixast: "소계" }]), "wehago_fixed_assets");
    expect(rows).toHaveLength(2);
  });
  it("받은 해를 남긴다(결산할 해와 맞을 때만 법인세 어림에 씀)", () => {
    expect(screenInfo({ id: "fixed_assets", key: "전체", rows: 1, total: null, at: "x", journalAt: "", now: new Date(2026, 11, 1) }).기준연도).toBe("2026");
  });
});

describe("새 화면 주소", () => {
  it("열린 회계 탭 주소에서 화면 번호만 바꾼다", () => {
    for (const code of ["SACL0104", "SAFM0109", "SABM0109"]) {
      expect(smartaScreenUrl(SRC, code)).toBe(`https://smarta.wehago.com/#/smarta/account/${code}?cno=123&cd_com=abc&gisu=2&yminsa=2026&searchDate=20261130`);
    }
  });
});

describe("시산표 기준일", () => {
  const now = new Date(2026, 10, 30, 13, 5);
  it("조회 조건의 끝 날짜를 쓴다", () => {
    expect(baseDate("da_from=20260101&da_to=20261130", now)).toEqual({ date: "2026-11-30", from: "조회 조건(da_to)" });
    expect(baseDate("start_date=20260101&end_date=20261031", now)).toEqual({ date: "2026-10-31", from: "조회 조건(end_date)" });
  });
  it("달(YYYYMM)만 있으면 그 달 마지막 날", () => {
    expect(baseDate("ym_to=202610", now)).toEqual({ date: "2026-10-31", from: "조회 조건(ym_to)" });
  });
  it("날짜가 없으면 오늘", () => {
    expect(baseDate("전체", now)).toEqual({ date: "2026-11-30", from: "오늘(조회 조건에 날짜 없음)" });
  });
});

describe("받은 자료 설명(info)", () => {
  it("받은 시각·줄 수·전체 건수·기준일·같은 때 분개장을 남긴다", () => {
    const info = screenInfo({ id: "trial_balance", key: "da_to=20261130", rows: 3, total: 5, at: "2026-11-30T04:00:10Z", journalAt: "2026-11-30T04:00:00Z", now: new Date(2026, 10, 30) });
    expect(info).toEqual({ 받은시각: "2026-11-30T04:00:10Z", 받은줄수: 3, 전체건수: 5, 기준일: "2026-11-30", 기준일근거: "조회 조건(da_to)", 같은때분개장: "2026-11-30T04:00:00Z" });
  });
  it("전체 건수가 없으면 넣지 않고, 시산표가 아니면 기준일도 없다", () => {
    expect(screenInfo({ id: "loans", key: "전체", rows: 2, total: null, at: "t", journalAt: "", now: new Date() })).toEqual({ 받은시각: "t", 받은줄수: 2 });
  });
});

describe("되살리기 허용 목록(새 종류)", () => {
  it("새 종류도 받고 info 를 지킨다", () => {
    const c = { wehago_trial_balance: { label: "x", parts: { k: { at: "t", rows: [{ a: 1 }], info: { 기준일: "2026-11-30", 받은줄수: 1 } } } } };
    const r = checkRestore(c);
    expect(r.ok).toBe(true);
    expect(r.captures.wehago_trial_balance).toEqual({ label: "위하고 합계잔액시산표", parts: { k: { at: "t", rows: [{ a: 1 }], info: { 기준일: "2026-11-30", 받은줄수: 1 } } } });
    expect(checkRestore({ wehago_loans: { label: "x", parts: {} } }).ok).toBe(true);
    expect(checkRestore({ wehago_opening: { label: "x", parts: {} } }).ok).toBe(true);
  });
  it("info 모양이 틀리면 거절", () => {
    expect(checkRestore({ wehago_loans: { label: "x", parts: { k: { at: "t", rows: [], info: [] } } } }).ok).toBe(false);
    expect(checkRestore({ wehago_loans: { label: "x", parts: { k: { at: "t", rows: [], info: { a: { b: 1 } } } } } }).ok).toBe(false);
  });
});

import { isQueryLabel } from "../src/auto-lib.js";
describe("isQueryLabel", () => {
  it("[조회] 글자와 단축키가 붙은 모양을 알아본다", () => {
    expect(isQueryLabel("조회")).toBe(true);
    expect(isQueryLabel(" 조회(F12) ")).toBe(true);
    expect(isQueryLabel("조회 F12")).toBe(true);
  });
  it("다른 단추는 고르지 않는다", () => {
    expect(isQueryLabel("조회조건")).toBe(false);
    expect(isQueryLabel("거래처조회")).toBe(false);
    expect(isQueryLabel("저장")).toBe(false);
  });
});

describe("신용카드(카드사 매입) 0.8.0", () => {
  it("목록 응답 주소만 카드 자료로 본다(한 건 상세·건수·중복 확인은 아님)", () => {
    expect(wehagoSourceOf("https://api.wehago.com/smarta/saac0105/15/")).toBe("wehago_card");
    expect(wehagoSourceOf("https://api.wehago.com/smarta/saac0105/15/2575/")).toBeNull();
    expect(wehagoSourceOf("https://api.wehago.com/smarta/saac0105/15/chk_count/")).toBeNull();
    expect(wehagoSourceOf("https://api.wehago.com/smarta/saac0105/link/checkDuple/")).toBeNull();
  });
  it("조건은 구분 2.매입·자료 2.카드사, 전표상태 전체", () => {
    expect(CARD_SCREEN.code).toBe("SAAC0105");
    expect(CARD_SCREEN.pick.구분.test("2. 매입")).toBe(true);
    expect(CARD_SCREEN.pick.자료.test("2.  카드사")).toBe(true);
    expect(CARD_SCREEN.pick.자료.test("1.  국세청")).toBe(false);
  });
  it("열쇠는 조회 기간(dt_from·dt_to), 세션 값은 버림", () => {
    expect(captureKey("wehago_card", "https://api.wehago.com/smarta/saac0105/15/", "dt_from=20260101&dt_to=20261231&is_fix=0&timestamp=1&wehago_s=abc")).toBe("dt_from=20260101&dt_to=20261231");
  });
  it("전표상태·카드 거래처코드가 없는 줄이 있으면 받지 않는다", () => {
    const ok = { ty_jungstat: 1, cd_ctrade: "0000000139", da_sbook: "20261102", mn_total: 1000 };
    expect(checkCardRows([ok])).toBe("");
    expect(checkCardRows([])).not.toBe("");
    expect(checkCardRows([ok, { cd_ctrade: "1", da_sbook: "20261102" }])).toContain("1줄");
    expect(checkCardRows([{ ty_jungstat: 2, da_sbook: "20261102" }])).toContain("1줄");
  });
  it("카드사 목록(조회 조건 값 ty_trade 15)이 아닌 줄이 있으면 받지 않는다(2026-12-08: 다른 조건 목록이 저장돼 확정 대기가 2천 건으로 보임)", () => {
    const ok = { ty_jungstat: 2, cd_ctrade: "0000000139", da_sbook: "20261102", mn_total: 1000, ty_trade: 15 };
    expect(CARD_SCREEN.trade).toBe("15");
    expect(checkCardRows([ok])).toBe("");
    expect(checkCardRows([ok, { ...ok, ty_trade: "15" }])).toBe("");
    expect(checkCardRows([ok, { ...ok, ty_trade: 6 }])).toContain("카드사 목록이 아닙니다");
    expect(checkCardRows([{ ...ok, ty_trade: 6 }])).toContain("카드사 목록이 아닙니다");
  });
  it("카드 목록은 「지금 모으기」가 누른 조회만 받는다(위하고에서 직접 조건을 걸어 본 일부 목록이 전체 목록을 덮지 않게)", () => {
    expect(AUTO_ONLY_SOURCES).toContain("wehago_card");
    expect(AUTO_ONLY_SOURCES).not.toContain("wehago_journal");
  });
  it("엑셀로 올린 카드 자료(0.11.2, 사용자 2026-12-08 롯데카드): 자료 칸에서 이름에 엑셀이 든 항목", () => {
    expect(CARD_SCREEN.excel.test("3. 엑셀")).toBe(true);
    expect(CARD_SCREEN.excel.test("2. 카드사")).toBe(false);
    expect(CARD_SCREEN.excel.test("1. 국세청")).toBe(false);
    // 2026-12-08 실제 화면의 「자료」 항목: 1.국세청 2.카드사 3.화물복지 4.엑셀 5.엑셀(국세청) 6.엑셀(화물복지) — 「엑셀」 항목만 고른다
    expect(CARD_SCREEN.excel.test("4. 엑셀")).toBe(true);
    expect(CARD_SCREEN.excel.test("4.엑셀")).toBe(true);
    expect(CARD_SCREEN.excel.test("5. 엑셀(국세청)")).toBe(false);
    expect(CARD_SCREEN.excel.test("6. 엑셀(화물복지)")).toBe(false);
  });
  it("엑셀 목록은 조회 조건 값이 엑셀 값(206, 2026-12-16 실제 116줄 모두)일 때만 받는다(빼는 목록이 아니라 받는 값으로)", () => {
    const row = (t) => ({ ty_jungstat: 1, cd_ctrade: "0000000963", da_sbook: "20261102", ty_trade: t });
    expect(checkExcelCardRows([row(206), row("206")])).toBe("");
    expect(checkExcelCardRows([row(15)])).toContain("카드사 목록");
    expect(checkExcelCardRows([row(206), row(6)])).toContain("섞여");
    expect(checkExcelCardRows([row(6)])).toContain("엑셀 목록이 아닙니다");   // 2026-12-01·12-07 에 잘못 저장됐던 목록의 값
    expect(checkExcelCardRows([row(7)])).toContain("엑셀 목록이 아닙니다");   // 본 적 없는 값도 받지 않는다
    expect(checkExcelCardRows([{ cd_ctrade: "1", da_sbook: "20261102", ty_trade: 206 }])).toContain("1줄");
    const a = { rows: [row(15)] }, b = { rows: [row(206)] };
    expect(pickExcelCapture([a, b, a])).toBe(b);
    expect(pickExcelCapture([a])).toBeNull();
    expect(pickExcelCapture([])).toBeNull();
  });
  it("엑셀 조회 결과: 목록이 오면 그것, 빈 목록이 오면 0줄, 아무것도 안 오거나 엑셀 목록이 아니면 오류(이전 자료를 지우지 않게)", () => {
    const row = (t) => ({ ty_jungstat: 1, cd_ctrade: "0000000963", da_sbook: "20261102", ty_trade: t });
    const b = { rows: [row(206)] };
    expect(excelResult([b])).toEqual({ capture: b });
    expect(excelResult([{ rows: [] }])).toEqual({ capture: null });
    expect(excelResult([]).error).toContain("응답이 오지 않았습니다");
    expect(excelResult([{ rows: [row(6)] }]).error).toContain("엑셀 목록이 아닙니다");
    expect(excelResult([{ rows: [row(15)] }]).error).toContain("카드사 목록");
  });
  it("올해 기간으로 조회한 응답만 쓴다(2026-12-08: 위하고 탭이 작년 기수로 열려 있어 2025년 목록이 저장됨)", () => {
    expect(cardYearOf("dt_from=20260101&dt_to=20261231&gisu=2")).toBe(2026);
    expect(cardYearOf("dt_from=20250101&dt_to=20251231&gisu=1")).toBe(2025);
    expect(cardYearOf("전체")).toBeNull();
    const a = { key: "dt_from=20250101&dt_to=20251231&gisu=1", rows: [] }, b = { key: "dt_from=20260101&dt_to=20261231&gisu=2", rows: [] };
    expect(cardCapturesOfYear([a, b], 2026)).toEqual({ got: [b], other: [2025] });
    expect(cardCapturesOfYear([a], 2026)).toEqual({ got: [], other: [2025] });
  });
  it("카드사 목록이 다른 목록보다 늦게 와도 받는다(2026-12-08: 조건 값 6 목록이 먼저 와 카드사 목록을 기다리지 않고 실패)", () => {
    const K = "dt_from=20260101&dt_to=20261231&gisu=2";
    const row = (t) => ({ ty_jungstat: 1, cd_ctrade: "0000000139", da_sbook: "20261102", ty_trade: t });
    const six = { key: K, rows: [row(6), row(6)] }, co = { key: K, rows: [row(15)] }, xl = { key: K, rows: [row(206)] }, old = { key: "dt_from=20250101&dt_to=20251231&gisu=1", rows: [row(15)] };
    // 카드사 목록이 엑셀 항목을 고른 뒤(자리 1 뒤)에 왔어도 카드사 목록으로 쓰고, 엑셀 후보에는 넣지 않는다
    expect(splitCardCaptures([six, co], 1, 2026)).toEqual({ company: co, excel: [], other: [] });
    expect(splitCardCaptures([six, co, xl], 1, 2026)).toEqual({ company: co, excel: [xl], other: [] });
    expect(splitCardCaptures([co, six, xl], 2, 2026)).toEqual({ company: co, excel: [xl], other: [] });
    // 엑셀 항목을 고르기 전에 온 다른 목록은 엑셀 후보가 아니다
    expect(splitCardCaptures([co, xl], 2, 2026).excel).toEqual([]);
    // 올해 카드사 목록이 없으면 company 없음(작년 것은 쓰지 않는다)
    expect(splitCardCaptures([six, old], 2, 2026)).toEqual({ company: null, excel: [], other: [2025] });
    expect(hasCompanyList([six])).toBe(false);
    expect(hasCompanyList([six, co])).toBe(true);
    expect(hasCompanyList([{ key: K, rows: [] }])).toBe(false);
    // 못 받았을 때 알림에 붙일 요약: 응답마다 조회 연도·조건 값·줄 수(금액·이름 없음)
    expect(cardCapturesNote([six, old])).toBe("2026년 조건 값 6 2줄 / 2025년 조건 값 15 1줄");
    expect(cardCapturesNote([])).toBe("없음");
  });
  it("조회 조건을 못 고르면 지금 값과 목록에 보인 항목을 알린다(2026-12-08: 「자료」 목록에서 카드사를 못 찾음 — 화면을 볼 수 없어 항목 이름이 필요)", () => {
    expect(pickFailNote("자료", "1. 국세청", ["1. 국세청", "3. 엑셀"])).toBe("'자료' 목록에서 고를 값을 찾지 못했습니다(지금 값: 1. 국세청 / 목록에 보인 항목: 1. 국세청, 3. 엑셀)");
    expect(pickFailNote("자료", null, [])).toBe("'자료' 목록에서 고를 값을 찾지 못했습니다(지금 값: 못 읽음 / 목록에 보인 항목: 없음 — 목록이 열리지 않았을 수 있음)");
    expect(pickFailNote("자료", "x", Array.from({ length: 30 }, (_, i) => "가".repeat(40) + i)).length).toBeLessThan(700);
  });
  it("전표상태가 걸러져 있으면 받지 않는다(2026-12-08 실제: 「확정가능 외 2 건」으로 걸린 채 받아 확정된 사용이 빠진 171줄이 저장됨)", () => {
    expect(cardStatusProblem("전체")).toBe("");
    expect(cardStatusProblem("0. 전체")).toBe("");
    expect(cardStatusProblem(null)).toBe("");   // 칸을 못 읽으면 막지 않는다(단계 알림에 못 읽었다고 적는다)
    expect(cardStatusProblem("")).toBe("");
    expect(cardStatusProblem("확정가능 외 2 건")).toContain("전표상태가 '확정가능 외 2 건'");
    expect(cardStatusProblem("확정가능 외 2 건")).toContain("전체");
    expect(cardStatusProblem("전표확정")).not.toBe("");
    // 다른 글자가 섞여 「전체」가 들어 있기만 한 것은 통과시키지 않는다(닫힌 목록 항목·「전체선택」 단추 글자)
    expect(cardStatusProblem("확정가능 외 2 건 전체 확정가능 전표확정")).not.toBe("");
    expect(cardStatusProblem("on")).not.toBe("");
    // 0.11.8: 목록의 항목을 모두 고른 꼴(「확정가능 외 5 건」, 항목 6개)도 전체로 본다
    expect(cardStatusProblem("확정가능 외 5 건", 6)).toBe("");
    expect(cardStatusProblem("확정가능 외 2 건", 6)).not.toBe("");
    expect(cardStatusProblem("확정가능 외 5 건")).not.toBe("");
    expect(cardStatusProblem("확정가능 외 5 건", 0)).not.toBe("");
    // 걸러진 꼴을 전체로 잘못 넘기지 않는다: 항목 수가 꼭 맞아야 한다
    expect(cardStatusProblem("확정가능 외 2 건", 3)).toBe("");   // 항목이 정말 3개면 전체
    expect(cardStatusProblem("확정가능 외 2 건", 2)).not.toBe("");
    expect(cardStatusProblem("확정가능 외 5 건", 7)).not.toBe("");
    expect(cardStatusProblem("x 확정가능 외 5 건 y", 6)).not.toBe("");
    // 확장이 목록을 누른 뒤(strict)에는 못 읽거나 빈 글자면 막는다(모두 풀린 채 조회하지 않게)
    expect(cardStatusProblem(null, 6, true)).not.toBe("");
    expect(cardStatusProblem("", 6, true)).not.toBe("");
    expect(cardStatusProblem("전체", 6, true)).toBe("");
    expect(cardStatusProblem("확정가능 외 5 건", 6, true)).toBe("");
  });
  it("못 받은 까닭을 「진단」 조각으로 남긴다(0.11.9): 전에 받은 조각은 그대로, 옛 진단은 바꾼다", () => {
    const old = { k1: { at: "a1", rows: [{ x: 1 }], info: { 자료: "카드사" }, 딴것: 1 }, "k1&자료=엑셀": { at: "a2", rows: [{ y: 1 }], info: { 자료: "엑셀" } }, 진단: { at: "a0", rows: [], info: { 오류: "옛" } } };
    const p = cardDiagParts(old, { version: "0.11.9", error: "새 오류", trail: ["0s 숨음 화면 열림", "3s 숨음 전표상태"] });
    expect(Object.keys(p)).toEqual(["k1", "k1&자료=엑셀", "진단"]);
    expect(p.k1).toEqual({ at: "a1", rows: [{ x: 1 }], info: { 자료: "카드사" } });
    expect(p.진단).toEqual({ rows: [], info: { 버전: "0.11.9", 오류: "새 오류", 한일: "0s 숨음 화면 열림 / 3s 숨음 전표상태" } });
    expect(cardDiagParts(undefined, { version: "v", error: "e" }).진단.info.한일).toBe("");
    expect(cardDiagParts({}, { version: "v", error: "e", trail: Array(5000).fill("가나다라마바사") }).진단.info.한일.length).toBeLessThanOrEqual(8000);
  });
  it("전표상태 목록 항목 이름(0.11.8: 확장이 직접 「전체」를 고른다)", () => {
    for (const t of ["전체", "0. 전체", "전체선택", "전체 선택", " 전체 "]) expect(isStatusAllItem(t)).toBe(true);
    for (const t of ["전체거래처", "확정가능", "확정가능 외 2 건", ""]) expect(isStatusAllItem(t)).toBe(false);
    for (const t of ["확정가능", "1. 전표확정", "확정제외", "중복전표", "미추천", "삭제"]) expect(isStatusOption(t)).toBe(true);
    for (const t of ["전체", "확정가능 외 2 건", "조회", ""]) expect(isStatusOption(t)).toBe(false);
    expect(statusPickFailNote("확정가능 외 2 건", ["전체", "확정가능"])).toBe("전표상태를 「전체」로 바꾸지 못했습니다(지금: 확정가능 외 2 건 / 목록에 보인 항목: 전체, 확정가능). 위하고 신용카드 화면에서 전표상태를 「전체」로 바꿔 조회한 뒤 다시 받아 주세요");
    expect(statusPickFailNote(null, [])).toContain("목록에 보인 항목: 없음");
  });
  it("카드 요청의 조회 조건을 조각에 남긴다(전표상태가 요청의 어느 값인지 버킷 자료로 확인하려고). 세션·회사·사용자 값과 긴 값은 버린다", () => {
    expect(condNote("https://api.wehago.com/smarta/saac0105/15/", "dt_from=20260101&dt_to=20261231&is_fix=0&ty_x=1,5&timestamp=1&wehago_s=abc&cno=123&user_id=u&token=t")).toBe("dt_from=20260101&dt_to=20261231&is_fix=0&ty_x=1,5");
    expect(condNote("https://api.wehago.com/x/", "a=" + "1".repeat(50))).toBe("");
    expect(condNote("https://api.wehago.com/x/", Array.from({ length: 80 }, (_, i) => `k${i}=v`).join("&")).length).toBeLessThanOrEqual(400);
  });
  it("신용카드 화면은 올해 기수·연도로 맞춘 주소로 연다(열린 탭이 작년 기수여도)", () => {
    const src = "https://smarta.wehago.com/#/smarta/account/SABK0113?cno=123&cd_com=abc&gisu=1&yminsa=2025&searchDate=20251231";
    expect(thisYearScreenUrl(src, "SAAC0105", new Date(2026, 11, 8))).toBe("https://smarta.wehago.com/#/smarta/account/SAAC0105?cno=123&cd_com=abc&gisu=2&yminsa=2026");
    // 기수·연도를 못 읽는 주소면 열린 탭 그대로(받은 뒤 기간 확인이 거른다)
    expect(thisYearScreenUrl("https://smarta.wehago.com/#/smarta/account/SABK0113?cno=123", "SAAC0105", new Date(2026, 11, 8))).toBe("https://smarta.wehago.com/#/smarta/account/SAAC0105?cno=123");
  });
  it("엑셀 목록은 카드사 목록과 다른 열쇠로 둔다(기간이 같아도 덮지 않게)", () => {
    expect(excelCardKey("dt_from=20260101&dt_to=20261231")).toBe("dt_from=20260101&dt_to=20261231&자료=엑셀");
  });
  it("줄에서 카드번호 칸은 버리고 전표상태·카드 거래처코드는 남긴다", () => {
    const body = { data: [{ ty_jungstat: 1, cd_ctrade: "0000000139", card_no: "1234", no_bisocial_ai: "1138521083", mn_total: 5 }], total: 1, result: 1 };
    expect(wehagoRows(JSON.stringify(body), "wehago_card")).toEqual([{ ty_jungstat: 1, cd_ctrade: "0000000139", mn_total: 5 }]);
  });
});

describe("거래처별초기이월 계정별 거래처 값(0.9.7)", () => {
  const list = [
    { cd_acctit: "10300", nm_acctit: "보통예금", key_acctit: "200701011101010300", mn_amt: 1 },
    { cd_acctit: "10800", nm_acctit: "외상매출금", key_acctit: "200701011101010800", mn_amt: 2 },
    { cd_acctit: "10800", nm_acctit: "외상매출금", key_acctit: "200701011101010800", mn_amt: 2 },
    { cd_acctit: "25300", nm_acctit: "미지급금", mn_amt: 3 },
  ];
  const accts = openingAccounts(list);
  it("누를 계정은 계정코드마다 한 번, 화면 순서", () => {
    expect(accts.map((a) => a.code)).toEqual(["10300", "10800", "25300"]);
    expect(accts[1]).toEqual({ code: "10800", name: "외상매출금", key: "200701011101010800", forw: "" });
  });
  it("요청 값의 계정코드·계정 열쇠로 어느 계정 것인지 안다", () => {
    expect(openingAccountOf("bsflist_02&gisu=2&cd_acctit=10800", [], accts)).toBe("10800");
    expect(openingAccountOf("tradelist&key_acctit=200701011101010300", [], accts)).toBe("10300");
  });
  it("실제 응답(0.9.9): 요청 bsforw_key = 목록 줄 key_forw, 줄의 key_forw", () => {
    const a = openingAccounts([{ cd_acctit: "10300", key_forw: 199 }, { cd_acctit: "10800", key_forw: 201 }]);
    expect(openingAccountOf("bsfdetail_01&gisu=2&bsforw_key=199&ty_year=0&cd_bjoh=0", [], a)).toBe("10300");
    expect(openingAccountOf("bsfdetail_01&gisu=2", [{ key_forw: 201, cd_trade: "1", mn_tr: 5 }], a)).toBe("10800");
    expect(openingAccountOf("bsfdetail_01&bsforw_key=999", [], a)).toBe("");
    expect(captureKey("wehago_opening_trade", "/smarta/sabm0109/bsfdetail_01?gisu=2&bsforw_key=199&timestamp=1&cno_taxnum=4&cno=8&ccode=b&user_id=u&ym_insa=2026&oldview=0&wehago_s=123&locale=ko&menu_type=0", "")).toBe("bsfdetail_01&gisu=2&bsforw_key=199");
  });
  it("요청 값에 없으면 줄이 모두 한 계정일 때만", () => {
    expect(openingAccountOf("tradelist&gisu=2", [{ cd_acctit: "25300", cd_trade: "1" }], accts)).toBe("25300");
    expect(openingAccountOf("tradelist&gisu=2", [{ cd_acctit: "25300" }, { cd_acctit: "10800" }], accts)).toBe("");
    expect(openingAccountOf("tradelist&gisu=2", [{ cd_trade: "1" }], accts)).toBe("");
    expect(openingAccountOf("tradelist&gisu=2", [{ cd_acctit: "99999" }], accts)).toBe("");
  });
  it("열쇠는 경로와 요청 값(세션 값 빼고)", () => {
    expect(captureKey("wehago_opening_trade", "/smarta/sabm0109/tradelist/?gisu=2&token=z", '{"cd_acctit":"10800","_t":1}')).toBe("tradelist&cd_acctit=10800&gisu=2");
  });
  it("응답 모양을 몰라도 처음 나오는 줄 목록을 쓴다", () => {
    expect(wehagoRows('{"data":{"grid":[{"cd_trade":"1","mn_amt":5}],"x":1}}', "wehago_opening_trade")).toEqual([{ cd_trade: "1", mn_amt: 5 }]);
    expect(wehagoRows('{"data":[{"cd_trade":"1"}]}', "wehago_opening_trade")).toEqual([{ cd_trade: "1" }]);
    expect(wehagoRows('{"data":{"x":1}}', "wehago_opening_trade")).toEqual([]);
  });
});

import { cardListProblem } from "../src/auto-lib.js";
describe("카드 목록이 전표상태 「전체」로 받은 것인가(땜빵 조사 묶음 1, 2026-12-17)", () => {
  const r = (st) => ({ ty_jungstat: st });
  it("전표상태 칸을 「전체」로 읽었으면 받는다", () => expect(cardListProblem("전체", [r(2)])).toBe(""));
  it("칸을 못 읽었으면 받은 줄로 본다: 장부 반영 줄과 미반영 줄이 함께 있어야 받는다", () => {
    expect(cardListProblem(null, [r(2), r(1), r(5)])).toBe("");
    expect(cardListProblem(null, [r(2), r(2)])).toContain("걸러진");   // 확정 줄만 = 확정만 고른 목록일 수 있음
    expect(cardListProblem(null, [r(1), r(5)])).toContain("걸러진");   // 미확정만
  });
  it("「확정가능 외 5 건」처럼 항목을 낱개로 모두 고른 칸은 위하고 화면에서 센 항목 수(6)를 받아 「전체」로 본다(사후 검토 2026-12-17)", () => {
    expect(cardListProblem("확정가능 외 5 건", [r(2), r(1)], false, 6)).toBe("");
    expect(cardListProblem("확정가능 외 3 건", [r(2), r(1)], false, 6)).toContain("걸러져");
    expect(cardListProblem("확정가능 외 5 건", [r(2), r(1)])).toContain("걸러져");   // 항목 수를 모르면 막는다
  });
});

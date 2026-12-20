// 엑셀로 올린 분개장을 계산에 잇기(제안서 2차 5-2 3번, 사용자 카드 2026-12-11 「확장 자료가 더 오래됐을 때만」).
import { describe, it, expect } from "vitest";
import { journalWithExcel } from "./excelJournal";

const ext = (at: string, rows: Record<string, unknown>[]) => ({ label: "분개장", parts: { p: { at, rows } } });
const xl = (at: string, rows: Record<string, unknown>[]) => ({ label: "위하고 분개장(엑셀)", parts: { "a.xlsx": { at, rows } } });
const E = (d: string, no: string, acct: string, dr: number, cr: number, more = {}) => ({ da_date: d, no_acct: no, cd_acctit: acct, nm_acctit: "x", mn_bungae1: dr, mn_bungae2: cr, ...more });

describe("엑셀 분개장 잇기", () => {
  it("엑셀이 확장보다 늦게 받은 것이면 엑셀에 든 달만 엑셀 줄로 바꾼다", () => {
    const e = ext("2026-12-01T00:00:00Z", [E("20261015", "1", "81100", 100, 0), E("20261115", "2", "81100", 200, 0)]);
    const x = xl("2026-12-05T00:00:00Z", [
      { 전표일자: "2026-11-15", 전표번호: "2", Code: "81100", 계정과목: "복리후생비", 차변: "250", 대변: "", 거래처: "가상상사", Code_2: "000001", 적요: "점심" },
      { 전표일자: "2026-11-20", 전표번호: "3", Code: "81100", 계정과목: "복리후생비", 차변: 50, 대변: "" },
    ]);
    const r = journalWithExcel(e, x);
    expect(r.months).toEqual(["202611"]);
    expect(r.rows.map((x) => [x.da_date, x.no_acct, x.mn_bungae1])).toEqual([["20261015", "1", 100], ["20261115", "2", "250"], ["20261120", "3", 50]]);
    expect(r.rows[1]).toMatchObject({ cd_acctit: "81100", nm_acctit: "복리후생비", nm_trade: "가상상사", cd_trade: "000001", nm_remark: "점심" });
  });
  it("확장 분개장의 「진단」 조각(못 받은 까닭)은 받은 때가 아니다: 그보다 늦게 올린 엑셀은 쓴다", () => {
    const e = { label: "분개장", parts: { p: { at: "2026-12-01T00:00:00Z", rows: [E("20261115", "2", "81100", 200, 0)] }, 진단: { at: "2026-12-09T00:00:00Z", rows: [] } } };
    const r = journalWithExcel(e, xl("2026-12-05T00:00:00Z", [{ 전표일자: "2026-11-15", 전표번호: "2", Code: "81100", 계정과목: "x", 차변: 250, 대변: "" }]));
    expect(r.months).toEqual(["202611"]);
    expect(r.at).toBe("2026-12-05T00:00:00Z");
  });
  it("확장이 더 새것이면 엑셀은 쓰지 않는다", () => {
    const e = ext("2026-12-06T00:00:00Z", [E("20261115", "2", "81100", 200, 0)]);
    const r = journalWithExcel(e, xl("2026-12-05T00:00:00Z", [{ 전표일자: "2026-11-15", 전표번호: "2", Code: "81100", 계정과목: "x", 차변: 1, 대변: "" }]));
    expect(r.months).toEqual([]);
    expect(r.rows).toBe(e.parts.p.rows);
  });
  it("같은 전표·계정·금액의 확장 줄에서 프로젝트·부서를 이어받는다", () => {
    const e = ext("2026-12-01T00:00:00Z", [E("20261115", "2", "81100", 200, 0, { nm_project: "[1][2] 행사", nm_dept: "[0002]기획1팀", sq_acttax2: "9" })]);
    const r = journalWithExcel(e, xl("2026-12-05T00:00:00Z", [{ 일자: "2026-11-15", 전표번호: "00002", 계정코드: "81100", 계정과목: "x", 차변: "200", 대변: "", 거래처명: "가" }]));
    expect(r.rows[0]).toMatchObject({ nm_project: "[1][2] 행사", nm_dept: "[0002]기획1팀", nm_trade: "가", no_acct: "2" });
    expect(r.rows[0]!.sq_acttax2).not.toBe("9");
  });
  it("일자가 빈 이어지는 줄은 앞 줄 날짜를 쓰고, 확장 자료가 없어도 쓴다", () => {
    const r = journalWithExcel(undefined, xl("2026-12-05T00:00:00Z", [
      { 전표일자: "2026-11-15", 전표번호: "2", Code: "81100", 계정과목: "x", 차변: 1, 대변: "" },
      { 전표일자: "", 전표번호: "2", Code: "10300", 계정과목: "y", 차변: "", 대변: 1 },
    ]));
    expect(r.rows.map((x) => x.da_date)).toEqual(["20261115", "20261115"]);
  });
  it("날짜를 못 읽는 엑셀 줄만 있으면 아무 달도 바꾸지 않는다", () => {
    const e = ext("2026-12-01T00:00:00Z", [E("20261115", "2", "81100", 200, 0)]);
    const r = journalWithExcel(e, xl("2026-12-05T00:00:00Z", [{ 전표일자: "모름", 전표번호: "2", Code: "1", 계정과목: "x", 차변: 1, 대변: "" }]));
    expect(r.months).toEqual([]);
  });
  it("전표번호는 확장 자료 모양(자릿수)에 맞춘다", () => {
    const e = ext("2026-12-01T00:00:00Z", [E("20261015", "00007", "81100", 1, 0)]);
    const r = journalWithExcel(e, xl("2026-12-05T00:00:00Z", [{ 전표일자: "2026-11-15", 전표번호: "12", Code: "81100", 계정과목: "x", 차변: 1, 대변: "" }]));
    expect(r.rows.at(-1)!.no_acct).toBe("00012");
    const e2 = ext("2026-12-01T00:00:00Z", [E("20261015", "7", "81100", 1, 0)]);
    const r2 = journalWithExcel(e2, xl("2026-12-05T00:00:00Z", [{ 전표일자: "2026-11-15", 전표번호: "00012", Code: "81100", 계정과목: "x", 차변: 1, 대변: "" }]));
    expect(r2.rows.at(-1)!.no_acct).toBe("12");
  });
  it("한 전표 안의 똑같은 두 줄도 따로 남도록 줄마다 고유값을 붙인다", () => {
    const row = { 전표일자: "2026-11-15", 전표번호: "2", Code: "81100", 계정과목: "x", 차변: 10, 대변: "", 적요: "같음" };
    const r = journalWithExcel(ext("2026-12-01T00:00:00Z", []), xl("2026-12-05T00:00:00Z", [row, { ...row }]));
    const sq = r.rows.map((x) => x.sq_acttax2);
    expect(sq[0]).toMatch(/^x:/);
    expect(new Set(sq).size).toBe(2);
  });
  it("엑셀이 그달 일부 날짜만 담으면 그 날짜 사이의 확장 줄만 바꾼다", () => {
    const e = ext("2026-12-01T00:00:00Z", [E("20261103", "1", "81100", 1, 0), E("20261110", "2", "81100", 2, 0), E("20261125", "3", "81100", 3, 0)]);
    const r = journalWithExcel(e, xl("2026-12-05T00:00:00Z", [
      { 전표일자: "2026-11-01", 전표번호: "9", Code: "81100", 계정과목: "x", 차변: 9, 대변: "" },
      { 전표일자: "2026-11-15", 전표번호: "8", Code: "81100", 계정과목: "x", 차변: 8, 대변: "" },
    ]));
    expect(r.rows.map((x) => x.no_acct).sort()).toEqual(["3", "8", "9"]);
  });
  it("확장 분개장에 없는 해(작년 등)의 엑셀 줄은 쓰지 않는다", () => {
    const e = ext("2026-12-01T00:00:00Z", [E("20261103", "1", "81100", 1, 0)]);
    const r = journalWithExcel(e, xl("2026-12-05T00:00:00Z", [{ 전표일자: "2025-11-15", 전표번호: "8", Code: "81100", 계정과목: "x", 차변: 8, 대변: "" }]));
    expect(r.months).toEqual([]);
    expect(r.rows).toBe(e.parts.p.rows);
  });
  it("두 엑셀 파일이 같은 달을 담으면 늦게 올린 파일을 쓰고, 쓴 시각(at)은 그 파일 시각", () => {
    const e = ext("2026-12-01T00:00:00Z", [E("20261103", "1", "81100", 1, 0)]);
    const x = { label: "엑셀", parts: {
      "a.xlsx": { at: "2026-12-05T00:00:00Z", rows: [{ 전표일자: "2026-11-03", 전표번호: "5", Code: "81100", 계정과목: "x", 차변: 5, 대변: "" }] },
      "b.xlsx": { at: "2026-12-07T00:00:00Z", rows: [{ 전표일자: "2026-11-03", 전표번호: "6", Code: "81100", 계정과목: "x", 차변: 6, 대변: "" }] },
    } };
    const r = journalWithExcel(e, x);
    expect(r.rows.map((x) => x.no_acct)).toEqual(["6"]);
    expect(r.at).toBe("2026-12-07T00:00:00Z");
  });
});


describe("파일 단위 반영 보류", () => {
  const row = (일자: string, 거래처코드 = "1") => ({ 일자, 거래처코드, 전표번호: "1", 계정코드: "83100", 차변: 100, 대변: 0 });
  const dates = ["20260110", "20260111", "20260112"];
  const original = ext("a", dates.flatMap((d) => [E(d, "1", "83100", 100, 0), E(d, "1", "10300", 0, 100)]));
  it("중간 두 행 날짜를 못 읽으면 해당 파일의 다른 달까지 보류하고 확장 장부 여섯 줄을 지킨다", () => {
    const rows = ["20260110", "날짜 오류", "20260112", "20260201"].flatMap((d) => [row(d), { ...row(d), 계정코드: "10300", 차변: 0, 대변: 100 }]);
    const x = journalWithExcel(original, xl("b", rows));
    expect(x.rows).toBe(original.parts.p.rows);
    expect(x.months).toEqual([]);
    expect(x.at).toBe("a");
    expect(x.issues.join(" ")).toMatch(/a\.xlsx.*3.*4.*날짜/);
  });
  it("계정코드·금액을 못 읽는 줄도 보류하고 다른 파일은 그대로 쓴다", () => {
    const bad = [{ ...row(dates[0]!), 계정코드: "" }, { ...row(dates[1]!), 차변: "?" }];
    const x = journalWithExcel(original, { parts: { ...xl("b", bad).parts, other: { at: "c", rows: [row("20260201")] } } });
    expect(x.months).toEqual(["202602"]);
    expect(x.rows).toHaveLength(7);
    expect(x.issues.join(" ")).toMatch(/계정.*금액/);
  });
  const dept = (cd_trade: string, nm_dept: string) => E("20260110", "1", "83100", 100, 0, { cd_trade, nm_dept });
  it("같은 금액이라도 거래처 코드로 소속을 이어받아 엑셀 줄 순서에 따라 소속이 바뀌지 않는다", () => {
    const e = ext("a", [dept("01", "[01]"), dept("2", "[02]")]);
    for (const codes of [["1", "2"], ["2", "1"]]) {
      const x = journalWithExcel(e, xl("b", codes.map((c) => row("20260110", c))));
      expect(x.rows.map((r) => r.nm_dept)).toEqual(codes.map((c) => "[0" + c + "]"));
      expect(x.months).toEqual(["202601"]);
    }
  });
  it("엑셀에 부서 코드가 있으면 같은 거래처 안에서도 그 부서의 프로젝트를 잇는다", () => {
    const e = ext("a", ["01", "02"].map((code) => ({ ...dept("1", "[" + code + "]"), nm_project: "[" + code + "]" })));
    const x = journalWithExcel(e, xl("b", ["02", "01"].map((code) => ({ ...row("20260110"), 부서: "[" + code + "]부서" }))));
    expect(x.issues).toEqual([]);
    expect(x.rows.map((r) => r.nm_project)).toEqual(["[02]", "[01]"]);
  });
  it("같은 거래처에 서로 다른 부서 후보가 남으면 소속 확인 전까지 파일을 반영하지 않는다", () => {
    const e = ext("a", [dept("01", "[01]"), dept("1", "[02]")]);
    const x = journalWithExcel(e, xl("b", [row("20260110"), row("20260110")]));
    expect(x.rows).toBe(e.parts.p.rows);
    expect(x.issues.join(" ")).toMatch(/1.*소속/);
  });
});

it("부서를 적은 줄과 비운 줄이 섞여도 분개장 순서만 바뀌어야 한다", () => {
  const e = ext("a", ["01", "02"].map(code => E("20260110", "1", "83100", 100, 0, {
    cd_trade: "1", nm_dept: "[" + code + "]", nm_project: "[" + code + "]",
  })));
  const base = { 일자: "20260110", 전표번호: "1", 거래처코드: "1", 계정코드: "83100", 차변: 100, 대변: 0 };
  const typed = { ...base, 부서: "[01]" };
  for (const rows of [[typed, base], [base, typed]]) {
    const result = journalWithExcel(e, xl("b", rows));
    expect(result.issues).toEqual([]);
    expect(result.rows.map(r => [r.nm_dept, r.nm_project])).toEqual(rows.map(r => r === typed ? ["[01]", "[01]"] : ["[02]", "[02]"]));
  }
});

it("확장 줄이 한 건뿐이면 부서가 일치하는 줄에 먼저 연결한다", () => {
  const e = ext("a", [E("20260110", "1", "83100", 100, 0, { cd_trade: "1", nm_dept: "[01]", nm_project: "[02]" })]);
  const base = { 일자: "20260110", 전표번호: "1", 거래처코드: "1", 계정코드: "83100", 차변: 100, 대변: 0 };
  const typed = { ...base, 부서: "[01]" };
  for (const rows of [[typed, base], [base, typed]]) {
    const result = journalWithExcel(e, xl("b", rows));
    expect(result.rows.map(r => r.nm_project)).toEqual(rows.map(r => r === typed ? "[02]" : undefined));
  }
});

describe("엑셀과 확장 장부의 전표 식별", () => {
  const base = { 일자: "2026-01-10", 전표번호: "7", 계정코드: "83100", 차변: "1,000", 대변: "" };
  const source = (trade: string, dept: string) => E("20260110", "00007", "83100", 1000, 0,
    { cd_trade: trade, nm_dept: "[" + dept + "]", nm_project: "[3][4]" });

  it("부서만 적은 줄과 거래처만 적은 줄이 한 후보를 놓고 동률이면 어느 쪽도 임의로 채우지 않는다", () => {
    const original = ext("a", [source("1", "01")]);
    const byTrade = { ...base, 거래처코드: "0001" }, byDept = { ...base, 부서: "[01]" };
    for (const rows of [[byTrade, byDept], [byDept, byTrade]]) {
      const result = journalWithExcel(original, xl("b", rows));
      expect(result.rows).toBe(original.parts.p.rows);
      expect(result.issues.join(" ")).toMatch(/1, 2.*소속/);
    }
  });

  it("같은 소속을 받을 수 있는 줄이 더 많아도 확장 한 줄을 두 번 쓰거나 첫 줄에 임의 배정하지 않는다", () => {
    const original = ext("a", [source("1", "01")]);
    const result = journalWithExcel(original, xl("b", [{ ...base, 적요: "A" }, { ...base, 적요: "B" }]));
    expect(result.months).toEqual([]);
    expect(result.issues.join(" ")).toMatch(/1, 2.*소속/);
  });

  it("양쪽 줄 순서를 바꿔도 거래처·부서·프로젝트의 명시된 코드를 모두 지킨다", () => {
    const sources = [source("1", "01"), source("2", "02"), { ...source("2", "03"), nm_project: "[3][5]" }];
    const rows = [base, { ...base, 거래처코드: "02", 프로젝트: "[3][5]" }, { ...base, 부서: "[02]" }];
    for (const a of [sources, [...sources].reverse()]) for (const b of [rows, [...rows].reverse()]) {
      const result = journalWithExcel(ext("a", a), xl("b", b));
      expect(result.issues).toEqual([]);
      expect(result.rows.map(r => r.nm_dept)).toEqual(b.map(r => ["[01]", "[03]", "[02]"][rows.indexOf(r)]));
    }
  });
});

it("같은 전표에 반복 줄이 많아도 거래처 코드를 매번 다시 읽지 않고 모든 줄을 보존한다", () => {
  let reads = 0;
  const count = 600;
  const sources = Array.from({ length: count }, () => ({
    ...E("20260110", "1", "83100", 100, 0), nm_dept: "[02]", get cd_trade() { reads++; return "1"; },
  }));
  const row = { 일자: "20260110", 전표번호: "1", 거래처코드: "0001", 계정코드: "83100", 차변: 100 };
  const result = journalWithExcel(ext("a", sources), xl("b", Array(count).fill(row)));
  expect(result.issues).toEqual([]);
  expect(result.rows.filter(r => r.nm_dept === "[02]")).toHaveLength(count);
  expect(new Set(result.rows.map(r => r.sq_acttax2)).size).toBe(count);
  expect(reads).toBeLessThan(count * 5);
});

it("같은 거래처·부서 코드에서 원문 두 개가 다르면 앞선 지정 줄이 남긴 소속을 임의로 물려주지 않는다", () => {
  const sources = ["[01]첫째", "[01]둘째"].map(nm_dept => E("20260110", "1", "83100", 100, 0, { cd_trade: "1", nm_dept }));
  const row = { 일자: "20260110", 전표번호: "1", 거래처코드: "1", 계정코드: "83100", 차변: 100 };
  for (const a of [sources, [...sources].reverse()]) {
    const result = journalWithExcel(ext("a", a), xl("b", [{ ...row, 부서: "[01]" }, row]));
    expect(result.issues.join(" ")).toMatch(/2.*소속/);
  }
});

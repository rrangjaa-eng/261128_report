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


// 2026-11-30 실제 자료 전수 점검에서 찾은 오류들. 손자료로 다시 생기지 않게 막는다.
import { describe, it, expect } from "vitest";
import { line } from "./testdata";
import type { JournalLine } from "./journal";
import { duplicateVouchers } from "./dupvouchers";
import { dropTotalRows, listGaps } from "./listgaps";
import { inputsFromCaptures } from "./fromCaptures";
import { freshness } from "./checks";
import { planFromParts } from "./parts";

const L = (d: string, v: string, acct: string, dr: number, cr: number, x: Partial<JournalLine> = {}): JournalLine => ({ ...line(d, v, acct, dr, cr), ...x });

describe("중복 입력 의심: 마이너스(취소) 전표로 지운 것은 중복이 아님", () => {
  const G = { tradeCode: "00913", tradeName: "구" };
  const sale = (d: string, v: string, s = 1) => [L(d, v, "10800", s * 110, 0, G), L(d, v, "41200", 0, s * 100, G), L(d, v, "25500", 0, s * 10, G)];
  it("같은 날 3장 + 취소 2장 = 1장 → 묶음 없음 (실제 1/6 구글 3장)", () => {
    const r = duplicateVouchers([...sale("20260106", "3"), ...sale("20260106", "4"), ...sale("20260106", "5", -1), ...sale("20260106", "6"), ...sale("20260106", "7", -1)], "20260101", "20261130");
    expect(r.groups).toHaveLength(0);
  });
  it("취소가 다음 날이어도 앞 묶음에서 뺀다", () => {
    const r = duplicateVouchers([...sale("20260408", "7"), ...sale("20260408", "13"), ...sale("20260409", "5", -1)], "20260101", "20261130");
    expect(r.groups).toHaveLength(0);
  });
  it("취소보다 많이 남으면 그대로 알린다", () => {
    const r = duplicateVouchers([...sale("20260408", "1"), ...sale("20260408", "2"), ...sale("20260408", "3"), ...sale("20260408", "9", -1)], "20260101", "20261130");
    expect(r.groups).toHaveLength(1);
  });
});

describe("인트라넷 목록: 합계 줄 빼기, 빠진 번호", () => {
  const rows = [{ 번호: "1,234,567,890", 칸1: "최종완료건(관리팀 승인)" }, { 번호: "3" }, { 번호: "1" }];
  it("합계 줄(번호에 금액)은 뺀다", () => expect(dropTotalRows(rows)).toEqual([{ 번호: "3" }, { 번호: "1" }]));
  it("1..가장 큰 번호 중 없는 번호", () => expect(listGaps(rows)).toEqual({ max: 3, have: 2, missing: [2] }));
  it("번호 칸이 없으면 볼 수 없음", () => expect(listGaps([{ 이름: "가" }])).toBe(null));
  it("inputsFromCaptures 가 빠진 번호와 합계 줄을 다룬다", () => {
    const e = inputsFromCaptures({
      intranet_projects: { label: "인트라넷 프로젝트 목록", parts: { "page=1": { at: "t", rows: [{ 번호: "9,999", 칸1: "합계같은 줄" }, { 번호: "2", pro_num: "5", 행사명: "[1] 가" }] } } },
    } as never);
    expect(e.projectRows).toHaveLength(1);
    expect(e.listGaps).toEqual([{ source: "intranet_projects", label: "인트라넷 프로젝트 목록", max: 2, have: 1, missing: [1] }]);
  });
});

describe("분개장 최신 여부: 오늘 뒤 날짜 전표는 빼고 본다", () => {
  it("12/31 복사전표가 있어도 11월 자료가 끊기면 알린다", () => {
    const r = freshness([L("20261110", "1", "80200", 1, 0), L("20261231", "2", "83100", 1, 0)], "20261130");
    expect(r.status).toBe("fail");
    expect(r.detail).toContain("2026-11-10");
  });
});

describe("자금계획 id: 같은 달 다른 자금항목 조각끼리 겹치지 않음", () => {
  const row = (amt: number) => ({ da_fplan: "20261204", mn_fplan: amt, cd_trade: "1", nm_trade: "가", cd_fitem: "102", rmk_fplan: "", yn_inout: "지급" });
  it("plan_0 이 두 조각에서 같은 id 가 되지 않는다", () => {
    const r = planFromParts([
      { key: "gisu=2&date=202612&cd_fitem=102", at: "t", rows: [row(100)] },
      { key: "gisu=2&date=202612&cd_fitem=601", at: "t", rows: [{ ...row(200), cd_fitem: "601" }] },
    ] as never);
    expect(r.items).toHaveLength(2);
    expect(new Set(r.items.map((x) => x.id)).size).toBe(2);
  });
});

describe("중복 입력 의심: 프로젝트가 다르면 다른 건", () => {
  it("같은 날·거래처·금액이라도 nm_project 가 다르면 묶지 않음", () => {
    const G = { tradeCode: "7", tradeName: "인" };
    const buy = (v: string, pj: string) => [L("20260401", v, "63300", 100, 0, { ...G, project: pj }), L("20260401", v, "25300", 0, 100, G)];
    expect(duplicateVouchers([...buy("6", "[1][26049] 가"), ...buy("9", "[2][26020] 나")], "20260101", "20261130").groups).toHaveLength(0);
    expect(duplicateVouchers([...buy("6", "[1][26049] 가"), ...buy("9", "[1][26049] 가")], "20260101", "20261130").groups).toHaveLength(1);
  });
});

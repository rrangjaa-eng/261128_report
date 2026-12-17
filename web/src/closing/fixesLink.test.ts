// 결산 계산에도 점검에서 직접 이은 프로젝트를 쓴다(사용자 2026-12-02).
import { describe, it, expect } from "vitest";
import { buildClosing } from "./build";
import { emptyFixes, setFix } from "../calc/fixes";
import type { Captures } from "../localstore";

const at = "2026-11-30T00:00:00Z";
const jj = (d: string, no: string, seq: string, acct: string, nm: string, dr: number, cr: number, pj = "") =>
  ({ da_date: d, no_acct: no, sq_acttax2: seq, cd_acctit: acct, nm_acctit: nm, mn_bungae1: dr, mn_bungae2: cr, nm_project: pj, nm_remark: "" });
const caps = {
  wehago_journal: { label: "분개장", parts: { a: { at, rows: [
    jj("20260105", "1", "1", "10800", "외상매출금", 500_000_000, 0, "[W1][P1] 행사"), jj("20260105", "1", "2", "40100", "용역매출", 0, 500_000_000, "[W1][P1] 행사"),
    jj("20260110", "2", "3", "45500", "외주용역비", 200_000_000, 0, "[W1][P1] 행사"), jj("20260110", "2", "4", "10300", "보통예금", 0, 200_000_000),
    jj("20261130", "3", "5", "81300", "접대비", 1_000, 0), jj("20261130", "3", "6", "10300", "보통예금", 0, 1_000),
  ] } } },
  // 인트라넷 행사명 코드(X9)가 장부 코드(P1)와 다르다: 이어 주기 전에는 장부 줄을 못 찾는다.
  intranet_projects: { label: "프로젝트", parts: { p: { at, rows: [
    { pro_num: "77", 행사명: "[X9] 행사", 클라이언트: "A", 팀: "1팀", 행사일: "2026-12-20", 계산서: "미발행", 견적금액: "1000000000", 실행가: "600000000" },
  ] } } },
} as unknown as Captures;

describe("결산: 직접 이은 프로젝트", () => {
  it("프로젝트 잇기를 넣으면 남은 달 예상의 프로젝트 줄이 장부 프로젝트로 바뀐다", () => {
    const a = buildClosing(caps, {}, "20261130")!;
    const fixes = setFix(emptyFixes(), "projects", "P1", { proNum: "77", at: "2026-12-02" });
    const b = buildClosing(caps, {}, "20261130", { fixes })!;
    expect(a.remain.projects.map((p) => p.code)).toEqual(["X9"]);
    expect(b.remain.projects.map((p) => p.code)).toEqual(["P1"]);
    expect(b.remain.projects[0]!.booked).toBe(500_000_000);
  });
});

describe("올해 전망은 결산 연말 어림과 같은 값(제안서 2차 3장)", () => {
  it("연말 전망 = 결산 연말 어림의 매출·영업이익, 팀 목표 합으로 더 따야 할 매출", () => {
    const m = buildClosing(caps, {}, "20261130", { teamTargets: { "2026": { d0002: 2_000_000_000, "d0002:rate": 30 } } })!;
    const rows = m.yearEnd.steps;
    const rev = rows.find((r: { label: string }) => r.label === "매출")?.amount;
    const op = rows.find((r: { label: string }) => r.label === "= 영업이익")?.amount;
    expect(m.outlook.end.revenue).toBeCloseTo(rev!, 0);
    expect(m.outlook.end.operating).toBeCloseTo(op!, 0);
    expect(m.outlook.target).toBe(2_000_000_000);
    expect(m.outlook.toTarget).toBeCloseTo(2_000_000_000 - m.outlook.end.revenue, 0);
  });
});

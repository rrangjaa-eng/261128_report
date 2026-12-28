import { describe, it, expect, vi } from "vitest";
import type { Captures } from "../localstore";
import { emptyFixes } from "../calc/fixes";

// 결산 「남은 달 예상」도 점검에서 직접 이은 거래처(fixes.trades)로 지급 요청을 장부에 맞춘다(사용자 카드 2026-12-16: 대표 보고와 같게).
const seen: unknown[][] = [];
vi.mock("../calc/projects", async (orig) => {
  const m = await orig<typeof import("../calc/projects")>();
  return { ...m, projectResults: (...a: Parameters<typeof m.projectResults>) => { seen.push(a); return m.projectResults(...a); } };
});
const { buildClosing } = await import("./build");

const j = (da_date: string, no_acct: string, cd_acctit: string, nm_acctit: string, mn_bungae1: number, mn_bungae2: number, nm_project = "") =>
  ({ da_date, no_acct, cd_acctit, nm_acctit, mn_bungae1, mn_bungae2, nm_remark: "", nm_project });
const caps: Captures = {
  wehago_journal: { label: "분개장", parts: { a: { at: "2026-11-30T00:00:00Z", rows: [
    j("20260105", "1", "10800", "외상매출금", 500, 0, "[P1]봄"), j("20260105", "1", "40100", "용역매출", 0, 500, "[P1]봄"),
    j("20261130", "2", "81300", "접대비", 10, 0), j("20261130", "2", "10300", "보통예금", 0, 10),
  ] } } },
  intranet_projects: { label: "프로젝트", parts: { a: { at: "2026-11-30T00:00:00Z", rows: [{ 번호: "1", 행사명: "[P1]봄", 팀: "가팀", 행사일: "2026-12-20", 사전견적: "900" }] } } },
};

describe("결산 남은 달 예상: 직접 이은 거래처", () => {
  it("projectResults 에 fixes.trades 를 넘긴다", () => {
    const fixes = { ...emptyFixes(), trades: { 가나: { code: "X1", name: "다라", at: "2026-12-01" } } };
    seen.length = 0;
    const m = buildClosing(caps, {}, "20261130", { fixes }); expect(m?.yearBasis.closedOnly).toBe(true);
    expect(seen.length).toBeGreaterThan(0);
    expect(seen.every((a) => (a[5] as Record<string, unknown> | undefined)?.가나)).toBe(true);
  });
});

describe("결산 남은 매출: 세 해에 걸친 프로젝트", () => {
  it("재작년 장부에 잡힌 매출까지 빼고 남은 매출을 센다(사용자 카드 2026-12-28)", () => {
    const at = "2026-11-30T00:00:00Z", past = (d: string) => [j(d, "1", "10800", "외상매출금", 1_000_000, 0, "[W1][P1] 봄"), j(d, "1", "40100", "용역매출", 0, 1_000_000, "[W1][P1] 봄")];
    const book = (d: string) => ({ label: "분개장", parts: { a: { at, rows: past(d) } } });
    const rest = (more: Captures) => buildClosing({ ...caps, intranet_projects: { label: "프로젝트", parts: { a: { at, rows: [{ 번호: "1", 행사명: "[P1]봄", 팀: "가팀", 행사일: "2026-12-20", 사전견적: "9,000,500" }] } } }, ...more }, {}, "20261130", {})!.remain.projects.map((p) => [p.code, p.booked, p.revenue]);
    const prev = { wehago_journal_prev: book("20251210") } as unknown as Captures;
    expect(rest(prev)).toEqual([["P1", 1_000_000, 8_000_500]]);
    expect(rest({ ...prev, wehago_journal_prev2: book("20241210") } as unknown as Captures)).toEqual([["P1", 2_000_000, 7_000_500]]);
  });
});

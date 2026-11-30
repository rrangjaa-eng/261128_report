import { describe, it, expect } from "vitest";
import { statementsFrom } from "./statements";
import { judgeCredits } from "./credits";
import type { JournalLine } from "../calc/journal";
import { line } from "../calc/testdata";

// 손자료(실제 금액 아님)
const L = (date: string, v: string, account: string, d: number, c: number, accountName = ""): JournalLine =>
  ({ ...line(date, v, account, d, c), accountName });
const base = [
  L("20260105", "1", "10800", 1_000_000_000, 0, "외상매출금"), L("20260105", "1", "40100", 0, 1_000_000_000, "용역매출"),
];
const rnd = [L("20260301", "2", "82300", 40_000_000, 0, "경상연구개발비"), L("20260301", "2", "10300", 0, 40_000_000, "보통예금")];
const invest = [L("20260401", "3", "21200", 30_000_000, 0, "비품"), L("20260401", "3", "10300", 0, 30_000_000, "보통예금")];
const machine = [L("20260401", "3", "20600", 30_000_000, 0, "기계장치"), L("20260401", "3", "10300", 0, 30_000_000, "보통예금")];
const run = (lines: JournalLine[], answers = {}, computedTax = 50_000_000) =>
  judgeCredits({ st: statementsFrom([], lines, "20261130"), lines, answers, computedTax });
const find = (r: ReturnType<typeof run>, id: string) => r.results.find((x) => x.id === id)!;

const startupOk = { founded: "2025-03-02", industry: "전시·행사 대행업", region: "수도권 안(과밀억제권역 밖)", youngFounder: "예", independent: "아니오" };

describe("감면·공제 판정 — 고정 목록이 아니라 회사 조건으로", () => {
  it("넓은 목록을 본다(10개 넘음), 결과마다 근거 조문", () => {
    const r = run(base);
    expect(r.results.length).toBeGreaterThan(10);
    for (const x of r.results) expect(x.ref.law).toBeTruthy();
  });
  it("모르는 조건은 '확인 필요' + 질문으로", () => {
    const r = run(base);
    expect(find(r, "startup").verdict).toBe("확인 필요");
    const keys = r.questions.map((q) => q.key);
    expect(keys).toEqual(expect.arrayContaining(["founded", "region", "youngFounder", "industry"]));
    expect(r.questions.find((q) => q.key === "founded")!.affects).toContain("창업중소기업 세액감면");
  });
  it("청년·과밀억제권역 밖 창업 5년 안이면 창업감면 100% 해당", () => {
    const s = find(run(base, startupOk), "startup");
    expect(s.verdict).toBe("해당");
    expect(s.amount).toBe(50_000_000);
    expect(s.ref).toEqual({ law: "조세특례제한법", jo: 6 });
  });
  it("청년 아님 + 과밀억제권역 안이면 창업감면 해당 없음", () => {
    expect(find(run(base, { ...startupOk, youngFounder: "아니오", region: "수도권 과밀억제권역" }), "startup").verdict).toBe("해당 없음");
  });
  it("창업감면과 중소기업 특별감면은 둘 중 큰 것 하나만 고른다", () => {
    const r = run(base, startupOk);
    expect(find(r, "sme-special").verdict).toBe("해당");
    expect(r.chosen.map((c) => c.id)).toContain("startup");
    expect(r.chosen.map((c) => c.id)).not.toContain("sme-special");
  });
  it("중소기업 특별감면: 소기업·수도권 밖·기타 업종 30%", () => {
    const s = find(run(base, { ...startupOk, region: "수도권 밖", founded: "2015-01-01" }), "sme-special");
    expect(s.verdict).toBe("해당");
    expect(s.amount).toBe(15_000_000);
  });
  it("상시근로자가 늘면 통합고용 공제 해당(금액은 세무사 확인), 줄면 '조건 되면 가능'", () => {
    const up = find(run(base, { headcountNow: 12, headcountPrev: 10 }), "employment");
    expect(up.verdict).toBe("해당");
    expect(up.amount).toBeNull();
    expect(find(run(base, { headcountNow: 9, headcountPrev: 10 }), "employment").verdict).toBe("조건 되면 가능");
  });
  it("연구개발비가 장부에 있는데 연구소 인정이 없으면 '조건 되면 가능', 있으면 25%", () => {
    const no = find(run([...base, ...rnd], { labApproved: "아니오" }), "rnd");
    expect(no.verdict).toBe("조건 되면 가능");
    expect(no.lines[0]!.voucher).toBe("2");
    const yes = find(run([...base, ...rnd], { ...startupOk, labApproved: "예" }), "rnd");
    expect(yes.verdict).toBe("해당");
    expect(yes.amount).toBe(10_000_000);
    expect(yes.minTax).toBe(false);
  });
  it("기계장치를 사면 통합투자 공제 후보(자산 확인 전이라 '확인 필요', 자동으로 세금에서 빼지 않음), 근거 줄은 그 전표", () => {
    const r = run([...base, ...machine], { ...startupOk });
    const inv = find(r, "investment");
    expect(inv.verdict).toBe("확인 필요");
    expect(inv.amount).toBe(3_000_000);
    expect(inv.lines.map((l) => l.voucher)).toEqual(["3"]);
    expect(r.chosen.map((c) => c.id)).not.toContain("investment");
  });
  it("비품·토지·건물은 통합투자 공제 대상이 아니라 금액에 넣지 않는다(과대 방지)", () => {
    const land = [L("20260402", "4", "20100", 500_000_000, 0, "토지"), L("20260402", "4", "10300", 0, 500_000_000, "보통예금")];
    const inv = find(run([...base, ...invest, ...land], { ...startupOk }), "investment");
    expect(inv.amount).toBeNull();
    expect(inv.verdict).toBe("조건 되면 가능");
  });
  it("감면과 통합투자 공제는 같은 해 함께 못 받는다 — 알림", () => {
    const r = run([...base, ...machine], startupOk);
    const ids = r.chosen.map((c) => c.id);
    expect(ids).toContain("startup");
    expect(ids).not.toContain("investment");
    expect(r.notes.join(" ")).toContain("127조");
  });
  it("판정 근거에 자료 값과 답이 구분돼 보인다", () => {
    const s = find(run(base, startupOk), "startup");
    expect(s.checks.some((c) => c.source === "답")).toBe(true);
    const sme = find(run(base, startupOk), "sme-special");
    expect(sme.checks.some((c) => c.source === "자료")).toBe(true);
  });
});

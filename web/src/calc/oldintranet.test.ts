import { describe, it, expect } from "vitest";
import { applyOldProjects, oldProjectRow, oldProjectRows } from "./oldintranet";
import { parseProjects, projectResults } from "./projects";
import { line } from "./testdata";
import type { JournalLine } from "./journal";

// 모두 만든 가짜 자료다(실제 회사 자료 아님).
const L = (d: string, acct: string, dr: number, cr: number, code: string): JournalLine => ({ ...line(d, "1", acct, dr, cr), projectCode: code });
// 예전 목록 줄(올린 CSV 를 parse.ts 가 머리글 이름으로 만든 모양: 공백 빠짐, 이름 없는 칸은 칸N)
const old = (code: string, name: string, inv: string, quote: string, budget: string) => ({
  내부번호: "9", 칸2: "", 번호: "1", 클라이언트: "갑사", "행사일▲": "2026-02-01~2026-02-03", 행사명: `[${code}] ${name}`, 국: "기획팀", 팀: "가팀",
  계산서: inv, 사전견적: quote, 견적금액: quote, 실행가: budget, 수익율: "10%", 대표이사: "반려",
});

describe("예전 인트라넷 줄 모양", () => {
  it("행사일 범위는 시작과 끝 날짜를 모두 남기고, 수익율은 수익률, pro_num 은 비우고 끝난 것으로", () => {
    const r = oldProjectRow(old("001", "가", "110", "110", "90"));
    expect(r).toMatchObject({ 수익률: "10%", pro_num: "", 대표이사: "승인완료(예전 인트라넷)" });
    expect(parseProjects([r]).items[0]).toMatchObject({ code: "001", eventStart: "20260201", eventDate: "20260203", quote: 110, budget: 90, ceoApproved: true });
  });
  it("올린 자료가 없으면 null", () => {
    expect(oldProjectRows({})).toBeNull();
    expect(oldProjectRows({ upload_old_projects: { label: "x", parts: { "a.csv": { at: "t", rows: [old("001", "가", "", "1", "1")] } } } })!.length).toBe(1);
  });
});

describe("applyOldProjects", () => {
  const cur = parseProjects([{ 행사명: "[26100] 지금 행사", 견적금액: "500", 실행가: "400" }]).items;
  const lines = [
    L("20260110", "40100", 0, 110, "001"), L("20260110", "45100", 80, 0, "001"),   // 예전 001: 매출 110 = 계산서 110
    L("20260115", "40100", 0, 70, "002"),                                          // 예전 002: 매출 70 ≠ 계산서 60
    L("20260120", "40100", 0, 50, "003"),                                          // 예전 목록에 같은 코드 둘
    L("20260125", "40100", 0, 30, "009"),                                          // 예전 목록에 없음
    L("20261001", "40100", 0, 500, "26100"),                                       // 지금 인트라넷
  ];
  const prev = [L("20251220", "40100", 0, 0, "001")];
  const rows = [old("001", "봄", "110", "110", "90"), old("002", "여름", "60", "60", "50"), old("003", "가", "1", "1", "1"), old("003", "나", "1", "1", "1"),
    old("26100", "예전 이름", "1", "999", "999")].map(oldProjectRow);

  it("지금 인트라넷에 없는 코드에만 예전 계획·이름·클라이언트를 붙인다(같은 코드 둘은 붙이지 않음)", () => {
    const res = projectResults(lines, cur, [], "20261130", prev);
    const chk = applyOldProjects(res, rows, cur, lines, prev);
    const by = new Map(res.projects.map((r) => [r.code, r]));
    expect(by.get("001")).toMatchObject({ name: "봄", plan: { quote: 110, budget: 90, profit: 20 }, old: { client: "갑사", eventDate: "20260203" }, budgetUse: null });
    expect(by.get("003")!.plan.quote).toBeNull();
    expect(by.get("003")!.old).toBeUndefined();
    expect(by.get("26100")).toMatchObject({ inIntranet: true, plan: { quote: 500, budget: 400 } });   // 지금 것 그대로
    expect(chk.status).toBe("fail");
    expect(chk.detail).toContain("2/4");                     // 001·002 이음 / 001·002·003·009
    expect(chk.detail).toContain("장부 매출 = 예전 계산서 금액 1/2");
    expect(chk.rows!.map((r) => [r.코드, r.상태])).toEqual([
      ["003", "예전 목록에 같은 코드가 둘 이상(붙이지 않음)"], ["009", "예전 목록에 없음"], ["002", "장부 매출과 예전 계산서 금액이 다름"]]);
  });
  it("해를 두 번 넘긴 프로젝트는 재작년 매출까지 더해 예전 계산서와 견주고, 재작년에만 있는 코드는 늘리지 않는다", () => {
    const older = [L("20241220", "40100", 0, 40, "001"), L("20241220", "40100", 0, 5, "777")], full = [old("001", "봄", "150", "150", "90"), ...["002", "003", "009"].map((c) => old(c, c, "1", "1", "1"))].map(oldProjectRow);
    const chk = applyOldProjects(projectResults(lines, cur, [], "20261130", prev, {}, undefined, undefined, older), full, cur, lines, prev, older);
    expect(chk.rows!.map((r) => r.코드)).toEqual(["002", "003", "009"]);   // 001 은 110 + 40 = 계산서 150
    expect(chk.detail).toContain("4/4");
  });
  it("올린 자료가 없으면 아무것도 바꾸지 않고 '모름'", () => {
    const res = projectResults(lines, cur, [], "20261130", prev);
    expect(applyOldProjects(res, null, cur, lines, prev).status).toBe("unknown");
    expect(res.projects.every((r) => !r.old)).toBe(true);
  });
});

describe("예전 목록에 같은 코드가 둘 이상일 때", () => {
  const cur = parseProjects([]).items;
  const rows = [old("129", "가", "533,850", "533,850", "241,770"), old("129", "나", "11,000,000", "11,000,000", "10,000,000")].map(oldProjectRow);
  it("계산서 금액이 그 코드의 장부 매출과 같은 줄이 꼭 하나면 그 줄로 잇는다(코드 + 금액)", () => {
    const lines = [L("20260115", "41200", 0, 11_000_000, "129")];
    const res = projectResults(lines, cur, [], "20261130", []);
    const chk = applyOldProjects(res, rows, cur, lines, []);
    expect(res.projects.find((r) => r.code === "129")).toMatchObject({ name: "나", plan: { quote: 11_000_000, budget: 10_000_000 } });
    expect(chk.status).toBe("ok");
    expect(chk.detail).toContain("계산서 금액 = 장부 매출인 행으로 이음 129");
  });
  it("금액이 같은 줄이 없거나 둘이면 붙이지 않는다", () => {
    const lines = [L("20260115", "41200", 0, 777, "129")];
    const res = projectResults(lines, cur, [], "20261130", []);
    const chk = applyOldProjects(res, rows, cur, lines, []);
    expect(res.projects.find((r) => r.code === "129")!.old).toBeUndefined();
    expect(chk.status).toBe("fail");
  });
});

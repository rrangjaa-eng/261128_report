import { describe, it, expect } from "vitest";
import { closingSelfCheck } from "./selfcheck";
import { statementsFrom } from "./statements";
import { line } from "../calc/testdata";

// 손자료: 실제 회사 금액 아님
const opening = [
  { account: "10300", name: "보통예금", amount: 1000 },
  { account: "33100", name: "자본금", amount: 1000 },
];
const lines = [
  line("20260110", "1", "10800", 1100, 0), line("20260110", "1", "40100", 0, 1000), line("20260110", "1", "25500", 0, 100),
  line("20260120", "2", "81300", 300, 0), line("20260120", "2", "10300", 0, 300),
  line("20260131", "3", "93100", 10, 0), line("20260131", "3", "10300", 0, 10),
  line("20260201", "4", "90100", 0, 5), line("20260201", "4", "10300", 5, 0),
  line("20260210", "6", "99800", 50, 0), line("20260210", "6", "10300", 0, 50),
];
// 시산표 줄: 손익 계정은 올해 누계(차변 llp / 대변 rrp)
const trialOk = [
  { cd_acctit: "40100", llp: "0", rrp: "1000" }, { cd_acctit: "81300", llp: "300", rrp: "0" },
  { cd_acctit: "93100", llp: "10", rrp: "0" }, { cd_acctit: "90100", llp: "0", rrp: "5" },
  { cd_acctit: "99800", llp: "50", rrp: "0" }, { cd_acctit: "10300", llp: "645", rrp: "0" },
  { cd_acctit: "", llp: "9999", rrp: "0" },   // 합계 줄은 안 봄
];
const byId = (r: ReturnType<typeof closingSelfCheck>) => Object.fromEntries(r.map((c) => [c.id, c]));

describe("결산 자체 점검", () => {
  const st = statementsFrom(opening, lines, "20260228");
  it("자료가 맞으면 세 가지 모두 통과", () => {
    const r = byId(closingSelfCheck(st, opening, lines, { rows: trialOk, asOf: "20260228" }));
    expect(r["balance"].status).toBe("ok");
    expect(r["trial-pl"].status).toBe("ok");
    expect(r["unknown"].status).toBe("ok");
  });
  it("대차: 자산 ≠ 부채 + 자본 + 올해 이익이면 차이 금액을 알린다", () => {
    const bad = statementsFrom([...opening, { account: "10300", name: "보통예금", amount: 7 }], lines, "20260228");
    const r = byId(closingSelfCheck(bad, opening, lines, null));
    expect(r["balance"].status).toBe("fail");
    expect(r["balance"].detail).toContain("7");
  });
  it("시산표 손익과 다르면 어긋난 묶음을 알린다", () => {
    const trial = trialOk.map((t) => (t.cd_acctit === "81300" ? { ...t, llp: "330" } : t));
    const r = byId(closingSelfCheck(st, opening, lines, { rows: trial, asOf: "20260228" }));
    expect(r["trial-pl"].status).toBe("fail");
    expect(r["trial-pl"].detail).toContain("판관비");
  });
  it("시산표 기준일에 맞춰 다시 세어 비교한다(결산 기준일과 달라도)", () => {
    const trial = trialOk.filter((t) => t.cd_acctit !== "99800");
    const r = byId(closingSelfCheck(st, opening, lines, { rows: trial, asOf: "20260205" }));
    expect(r["trial-pl"].status).toBe("ok");
  });
  it("시산표가 없거나 기준일을 모르거나 다른 해면 판단 못 함", () => {
    expect(byId(closingSelfCheck(st, opening, lines, null))["trial-pl"].status).toBe("unknown");
    expect(byId(closingSelfCheck(st, opening, lines, { rows: trialOk, asOf: null }))["trial-pl"].status).toBe("unknown");
    expect(byId(closingSelfCheck(st, opening, lines, { rows: trialOk, asOf: "20251231" }))["trial-pl"].status).toBe("unknown");
  });
  it("시산표 금액을 못 읽은 묶음은 어긋남이 아니라 판단 못 함", () => {
    const trial = trialOk.map((t) => (t.cd_acctit === "81300" ? { ...t, llp: "1,00" } : t));
    const r = byId(closingSelfCheck(st, opening, lines, { rows: trial, asOf: "20260228" }));
    expect(r["trial-pl"].status).toBe("unknown");
  });
  it("시산표에 손익 계정 줄이 하나도 없으면 판단 못 함", () => {
    const trial = [{ cd_acctit: "10300", llp: "645", rrp: "0" }];
    expect(byId(closingSelfCheck(st, opening, lines, { rows: trial, asOf: "20260228" }))["trial-pl"].status).toBe("unknown");
  });
  it("분개장이 시산표 기준일까지 없고 다르면 판단 못 함(분개장이 덜 모였을 수 있음)", () => {
    const trial = trialOk.map((t) => (t.cd_acctit === "40100" ? { ...t, rrp: "1500" } : t));
    const r = byId(closingSelfCheck(st, opening, lines, { rows: trial, asOf: "20260331" }));
    expect(r["trial-pl"].status).toBe("unknown");
    expect(r["trial-pl"].detail).toContain("2026-02-10");
  });
  it("대차 차이는 부호 없이 많음·적음으로", () => {
    const bad = statementsFrom([...opening, { account: "33100", name: "자본금", amount: 7 }], lines, "20260228");
    expect(byId(closingSelfCheck(bad, opening, lines, null))["balance"].detail).toMatch(/ 7원 적음/);
  });
  it("묶음을 모르는 계정이 있으면 코드를 알린다", () => {
    const st2 = statementsFrom(opening, [...lines, line("20260115", "9", "00500", 1, 0)], "20260228");
    const r = byId(closingSelfCheck(st2, opening, lines, null));
    expect(r["unknown"].status).toBe("fail");
    expect(r["unknown"].detail).toContain("00500");
  });
});

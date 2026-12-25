// 「지급 요청 · 원장 금액과 다름」: [금액 확인]으로 「이 금액으로 확인함」을 남긴다(장부·요청서·계산은 그대로).
import { describe, it, expect } from "vitest";
import { buildOwn } from "./fromCalc";
import { renderOwn } from "./views";
import { emptyFixes, readFixes, setFix, type CheckFixes } from "../calc/fixes";
import type { Captures } from "../localstore";

const at = "2026-12-02T00:00:00Z";
const j = (d: string, no: string, seq: string, acct: string, nm: string, dr: number, cr: number, t = "", tn = "", pj = "", rm = "") =>
  ({ da_date: d, no_acct: no, sq_acttax2: seq, cd_acctit: acct, nm_acctit: nm, mn_bungae1: dr, mn_bungae2: cr, cd_trade: t, nm_trade: tn, nm_project: pj, nm_remark: rm });
const caps = (): Captures => ({
  wehago_journal: { label: "분개장", parts: { a: { at, rows: [
    // 매입 전표: 공급가 1,000 + 부가세 100 = 외상매입금 1,100. 요청서에는 1,000 이 적혀 있다.
    j("20261101", "5", "1", "45500", "외주용역비", 1_000, 0, "0000000009", "사", "[W1][P1] 행사"), j("20261101", "5", "2", "13500", "부가세대급금", 100, 0, "0000000009", "사", "[W1][P1] 행사"),
    j("20261101", "5", "3", "25300", "외상매입금", 0, 1_100, "0000000009", "사", "[W1][P1] 행사"),
    j("20261110", "1", "4", "10800", "외상매출금", 500, 0, "1", "A", "[W1][P1] 행사"), j("20261110", "1", "5", "40100", "용역매출", 0, 500, "1", "A", "[W1][P1] 행사"),
  ] } } },
  wehago_trial_balance: { label: "시산표", parts: { t: { at, rows: [{ cd_acctit: "10300", nm_acctit: "보통예금", llp: 800, rrp: 0 }], info: { 기준일: "20261130" } } } },
  wehago_opening: { label: "초기이월", parts: { bsflist_01: { at, rows: [{ cd_acctit: "10300", nm_acctit: "보통예금", mn_amt: 1000 }] } } },
  wehago_plan_detail: { label: "자금계획", parts: { "date=202612&cd_fitem=1": { at, rows: [
    { date: "20261204", yn_inout: "지급", nm_fitem: "외주비", cd_trade: "0000000009", nm_trade: "사", mn_fplan: "1,100", rmk_fplan: "매입 - 0000000009-2026110101-[지급예정일:2026.12.04]" },
  ] } } },
  intranet_projects: { label: "프로젝트", parts: { p: { at, rows: [{ 행사명: "[P1] 행사", 클라이언트: "A", 팀: "1팀", 행사일: "2026-11-10", 계산서: "발행", 견적금액: "500", 실행가: "300", pro_num: "77" }] } } },
  intranet_payments: { label: "지급", parts: { p: { at, rows: [
    { 번호: "1", 파트너: "사", 금액: "1,000", 지급요청일: "2026.12.04", 등록일: "2026-11-25 10:00:00", 행사명: "[P1] 행사", pro_num: "77", quo_num: "1" },
  ] } } },
} as Captures);
const TITLE = "지급 요청 · 원장 금액과 다름";
const build = (fixes?: CheckFixes) => buildOwn(caps(), "20261130", { minCash: null, fixes })!;
const diff = (d: ReturnType<typeof build>) => d.model.checks.find((c) => c.title === TITLE)!;

describe("금액 다름: 「이 금액으로 확인함」", () => {
  it("저장 형태가 맞는 것만 읽는다", () => {
    const r = readFixes({ amounts: { "pay:9": { side: "request", request: 1000, ledger: 1100, at }, "pay:8": { side: "x", request: 1, ledger: 2 }, "pay:7": { side: "ledger" } } });
    expect(Object.keys(r.amounts)).toEqual(["pay:9"]);
    expect(emptyFixes().amounts).toEqual({});
  });
  it("고치기 전: 금액 다름 줄에 [금액 확인] 버튼과 두 금액이 든 고르기 창 자료", () => {
    const d = build();
    expect(diff(d).status).toBe("fail");
    expect(diff(d).rows?.[0]).toMatchObject({ "요청서 금액(원)": 1_000, "원장 금액(원)": 1_100, _fix: "amounts|pay:q1" });
    expect(d.fixOptions.amounts).toEqual({ "pay:q1": { request: 1_000, ledger: 1_100 } });
    expect(d.fixOptions.subjects["amounts|pay:q1"]!.facts.slice(0, 2)).toEqual([["요청서 금액", "1,000원"], ["장부(원장) 금액", "1,100원"]]);
    expect(renderOwn(d.model, { added: new Set() }, "check")).toContain(`data-fix="amounts" data-key="pay:q1">금액 확인</button>`);
  });
  it("확인함을 남기면 점검에서 내려가고 「직접 정한 것」에 남으며 계산은 그대로다", () => {
    const before = build();
    for (const side of ["ledger", "request"] as const) {
      const fixes = setFix(emptyFixes(), "amounts", "pay:q1", { side, request: 1_000, ledger: 1_100, at });
      const d = build(fixes);
      expect(diff(d).status).toBe("ok");
      expect(diff(d).detail).toContain("직접 확인함 1건");
      const mine = d.model.checks.find((c) => c.title === "직접 정한 것")!;
      expect(mine.rows).toEqual([{ 종류: "금액 다른 지급 요청 확인", 대상: "요청 1번", "설정값": `${side === "ledger" ? "장부 금액 1,100원" : "요청서 금액 1,000원"}`, 상태: "점검에서 내림", _undo: "amounts|pay:q1" }]);
      expect(d.model.fourWeeks).toEqual(before.model.fourWeeks);
      expect(d.model.profit).toEqual(before.model.profit);
    }
  });
  it("확인한 뒤 두 금액이 바뀌면 다시 점검에 나온다", () => {
    const fixes = setFix(emptyFixes(), "amounts", "pay:q1", { side: "request", request: 900, ledger: 1_100, at });
    const d = build(fixes);
    expect(diff(d).status).toBe("fail");
    expect(d.model.checks.find((c) => c.title === "직접 정한 것")!.rows?.[0]).toMatchObject({ 상태: "금액이 바뀌어 다시 확인 필요" });
  });
});

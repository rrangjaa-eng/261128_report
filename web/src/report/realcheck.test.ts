// 실제 자료 대조 검사(realcheck.ts): 고치기 전·후 화면과 점검 결과를 견준다.
// 회사 자료는 저장소에 두지 않으므로 여기서는 손자료로 함수만 확인한다. 실제 자료는 scripts/real-check.mjs.
import { describe, it, expect } from "vitest";
import { snapshot, compare, keyRows, safeLabel, type Snapshot } from "./realcheck";

const at = "2026-11-30T00:00:00Z";
const j = (d: string, no: string, seq: string, acct: string, nm: string, dr: number, cr: number, t = "", tn = "", pj = "") =>
  ({ da_date: d, no_acct: no, sq_acttax2: seq, cd_acctit: acct, nm_acctit: nm, mn_bungae1: dr, mn_bungae2: cr, cd_trade: t, nm_trade: tn, nm_project: pj, nm_remark: "", nm_dept: "[0001]1팀" });
const extension = {
  wehago_journal: { label: "분개장", parts: { a: { at, rows: [
    j("20261110", "1", "1", "10800", "외상매출금", 500, 0, "1", "A", "[P1] 행사"), j("20261110", "1", "2", "40100", "용역매출", 0, 500, "1", "A", "[P1] 행사"),
    j("20261120", "2", "3", "45500", "외주용역비", 200, 0, "2", "B", "[P1] 행사"), j("20261120", "2", "4", "10300", "보통예금", 0, 200, "2", "B"),
  ] } } },
  wehago_trial_balance: { label: "시산표", parts: { t: { at, rows: [
    { cd_acctit: "10300", nm_acctit: "보통예금", llp: 800, rrp: 0 }, { cd_acctit: "10800", nm_acctit: "외상매출금", llp: 500, rrp: 0 },
    { cd_acctit: "40100", nm_acctit: "용역매출", llp: 0, rrp: 500 }, { cd_acctit: "45500", nm_acctit: "외주용역비", llp: 200, rrp: 0 }, { cd_acctit: "33100", nm_acctit: "자본금", llp: 0, rrp: 1000 },
  ], info: { 기준일: "2026-11-30" } } } },
  wehago_opening: { label: "초기이월", parts: { bsflist_01: { at, rows: [{ cd_acctit: "10300", nm_acctit: "보통예금", mn_amt: 1000 }, { cd_acctit: "33100", nm_acctit: "자본금", mn_amt: 1000 }] } } },
  intranet_projects: { label: "프로젝트", parts: { p: { at, rows: [{ 번호: "1", 행사명: "[P1] 행사", 클라이언트: "A", 팀: "1팀", 행사일: "2026-11-10", 계산서: "발행", 견적금액: "500", 실행가: "300" }] } } },
};
const backup = { kind: "report-261128-backup", extension, uploads: {}, checkFixes: {}, settings: { minCash: 100 } };
const snap = (pages: Record<string, string>, audit: Record<string, string> = {}): Snapshot => ({ pages, audit });

describe("실제 자료 대조 검사", () => {
  it("백업 파일로 모든 화면과 점검 결과를 만든다", () => {
    const s = snapshot(backup, "20261130")!;
    expect(Object.keys(s.pages)).toEqual(expect.arrayContaining(["대표 주간", "대표 월간", "대표 연간", "결산-tax", "본인-proj"]));
    expect(Object.keys(s.audit).length).toBeGreaterThan(60);
  });
  it("1월에 아직 작년 장부로 보일 때는 팀 목표도 그 장부의 해 것을 쓴다(사이트 ownPage goalYear 와 같게)", () => {
    const b = { ...backup, settings: { teamTargets: { 2026: { "0001": 777_000_000 }, 2027: { "0001": 333_000_000 } } } };
    const all = Object.values(snapshot(b, "20270106")!.pages).join("");
    expect(all).toMatch(/777,000,000|7억 7,700만/);
    expect(all).not.toMatch(/333,000,000|3억 3,300만/);
  });
  it("자료가 없는 백업이면 null", () => {
    expect(snapshot({ kind: "report-261128-backup", extension: {}, uploads: {} }, "20261130")).toBeNull();
  });
  it("같으면 다른 곳이 없다", () => {
    const s = snapshot(backup, "20261130")!;
    expect(compare(s, snapshot(backup, "20261130")!)).toEqual([]);
  });
  it("화면 글자가 바뀌거나 화면이 없어지면 알려 준다", () => {
    expect(compare(snap({ 가: "<b>1</b>", 나: "x" }), snap({ 가: "<b>2</b>" }))).toEqual([
      { kind: "화면", key: "가", before: "<b>1</b>", after: "<b>2</b>" },
      { kind: "화면", key: "나", before: "x", after: undefined },
    ]);
  });
  it("점검 결과가 바뀌면 알려 준다", () => {
    expect(compare(snap({}, { "표 / 규칙": "통과|1" }), snap({}, { "표 / 규칙": "실패|2", "새 / 규칙": "통과|" }))).toEqual([
      { kind: "점검", key: "새 / 규칙", before: undefined, after: "통과|" },
      { kind: "점검", key: "표 / 규칙", before: "통과|1", after: "실패|2" },
    ]);
  });
  it("같은 표·규칙 이름이 여러 줄이면 번호를 붙여 모두 남긴다(뒤 줄이 앞 줄을 덮지 않음)", () => {
    const r = (detail: string) => ({ table: "가", rule: "근거 (A)", status: "통과" as const, detail });
    expect(keyRows([r("1"), r("2"), r("3")])).toEqual({ "가 / 근거 (A)": "통과|1", "가 / 근거 (A) #2": "통과|2", "가 / 근거 (A) #3": "통과|3" });
  });
  it("찍는 이름에는 거래처·팀 이름이 나오지 않는다", () => {
    expect(safeLabel({ kind: "점검", key: "본인·자금 / 연체 매출채권 / 근거 전표 합 = 금액 (갑회사) #2", before: "", after: "" })).toBe("[점검] 본인·자금 / 연체 매출채권 / 근거 전표 합 = 금액 (…) #2");
    expect(safeLabel({ kind: "화면", key: "팀-영업1팀", before: "", after: undefined })).toBe("[화면] 팀-… (없어짐)");
    expect(safeLabel({ kind: "점검", key: "화면 / 팀-영업1팀 / 그림", before: undefined, after: "" })).toBe("[점검] 화면 / 팀-… / 그림 (새로 생김)");
  });
});

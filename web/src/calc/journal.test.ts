import { describe, it, expect } from "vitest";
import { normalizeJournal, projectCode, journalProjectCodes, deptOf } from "./journal";

const row = (o: Record<string, unknown> = {}) => ({
  da_date: "20260105", no_acct: "1", sq_acttax2: "A1", cd_acctit: "11100", nm_acctit: "현금",
  mn_bungae1: "1,000", mn_bungae2: "0", cd_trade: "T1", nm_trade: "가상거래처", nm_remark: "시험",
  nm_project: "[25001][26218]가상공사", nm_dept: "[0002]공무팀", ...o,
});

describe("projectCode", () => {
  it("[코드]이름 에서 코드", () => {
    expect(projectCode("[26218]가상공사")).toBe("26218");
    expect(projectCode(" [ AB-1 ] 이름")).toBe("AB-1");
  });
  it("없으면 null", () => {
    for (const v of [undefined, null, "", "가상공사", "[]이름", "이름[26218]"]) expect(projectCode(v)).toBeNull();
  });
});

describe("journalProjectCodes: 분개장 프로젝트 칸 '[위하고][인트라넷] 이름'", () => {
  it("두 번째 대괄호가 인트라넷 코드", () => {
    expect(journalProjectCodes("[25168][26036] 가상행사")).toEqual({ wehago: "25168", intranet: "26036" });
    expect(journalProjectCodes(" [25110] [109]가상")).toEqual({ wehago: "25110", intranet: "109" });
  });
  it("대괄호가 하나면 위하고 코드뿐, 없으면 둘 다 null", () => {
    expect(journalProjectCodes("[25998]가상")).toEqual({ wehago: "25998", intranet: null });
    for (const v of [undefined, "", "가상", "가상[26036]"]) expect(journalProjectCodes(v)).toEqual({ wehago: null, intranet: null });
  });
});

describe("deptOf: 부서 칸 '[0002]기획1팀'", () => {
  it("코드와 이름", () => {
    expect(deptOf("[0002]기획1팀")).toEqual({ code: "0002", name: "기획1팀" });
    expect(deptOf("공무팀")).toEqual({ code: null, name: "공무팀" });
    expect(deptOf("")).toEqual({ code: null, name: "" });
  });
});

describe("normalizeJournal", () => {
  it("원문 키를 읽어 줄로 바꾼다", () => {
    const r = normalizeJournal([row()]);
    expect(r.duplicates).toBe(0);
    expect(r.unreadable).toEqual([]);
    expect(r.lines).toEqual([{
      date: "20260105", voucher: "1", seq: "A1", account: "11100", accountName: "현금",
      debit: 1000, credit: 0, tradeCode: "T1", tradeName: "가상거래처", remark: "시험",
      project: "[25001][26218]가상공사", projectCode: "26218", wehagoProject: "25001",
      dept: "[0002]공무팀", deptCode: "0002", deptName: "공무팀",
    }]);
  });
  it("숫자로 온 날짜·코드도 읽는다", () => {
    const r = normalizeJournal([row({ da_date: 20260105, cd_acctit: 11100, no_acct: 3, mn_bungae1: 500 })]);
    expect(r.lines[0]).toMatchObject({ date: "20260105", account: "11100", voucher: "3", debit: 500 });
  });
  it("sq_acttax2 가 같으면 하나만", () => {
    const r = normalizeJournal([row(), row({ nm_remark: "다른 적요" }), row({ sq_acttax2: "A2" })]);
    expect(r.lines.map((l) => l.seq)).toEqual(["A1", "A2"]);
    expect(r.duplicates).toBe(1);
  });
  it("sq_acttax2 가 없으면 날짜+전표+계정+차변+대변+적요로 본다", () => {
    const r = normalizeJournal([
      row({ sq_acttax2: "" }),
      row({ sq_acttax2: undefined, mn_bungae1: "1000" }),   // 금액 표기만 다름 → 같은 줄
      row({ sq_acttax2: "", nm_remark: "다른 적요" }),
      row({ sq_acttax2: "", mn_bungae1: "2,000" }),
    ]);
    expect(r.lines.length).toBe(3);
    expect(r.duplicates).toBe(1);
    expect(r.lines[0]!.seq).toBeNull();
  });
  it("금액을 못 읽는 줄은 버리지 않고 unreadable 로", () => {
    const bad = row({ sq_acttax2: "B", mn_bungae1: "1,0x0" });
    const empty = row({ sq_acttax2: "C", mn_bungae1: "", mn_bungae2: "" });
    const r = normalizeJournal([row(), bad, empty]);
    expect(r.lines.length).toBe(1);
    expect(r.unreadable.map((u) => u.row)).toEqual([bad, empty]);
    for (const u of r.unreadable) expect(u.reason).toMatch(/금액/);
  });
  it("날짜·계정을 못 읽는 줄도 unreadable", () => {
    const r = normalizeJournal([row({ sq_acttax2: "D", da_date: "2026-13-01" }), row({ sq_acttax2: "E", cd_acctit: "" })]);
    expect(r.lines).toEqual([]);
    expect(r.unreadable.map((u) => u.reason)).toEqual([expect.stringMatching(/날짜/), expect.stringMatching(/계정/)]);
  });
  it("한쪽만 빈 금액은 0", () => {
    const r = normalizeJournal([row({ mn_bungae1: "", mn_bungae2: "700" })]);
    expect(r.lines[0]).toMatchObject({ debit: 0, credit: 700 });
  });
});

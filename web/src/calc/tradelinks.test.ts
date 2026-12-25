// 거래처 저절로 잇기(사용자 카드 2026-12-25 「스스로 끝내기」 (나)): 같은 프로젝트 코드·같은 금액의 장부 원가 줄이 2건 이상이고 모두 한 거래처코드일 때만.
import { describe, expect, it } from "vitest";
import { autoTradeLinks, type AutoTradeInput } from "./tradelinks";
import type { JournalLine } from "./journal";

let no = 0;
const line = (project: string, amount: number, tradeCode: string, o: Partial<JournalLine> = {}) =>
  ({ date: "20261110", voucher: ++no, account: "45300", accountName: "행사원가", tradeCode, tradeName: `거래처${tradeCode}`, projectCode: project, projectName: "", debit: amount, credit: 0, remark: "", ...o }) as unknown as JournalLine;
const req = (code: string, amount: number, name = "새봄", o: Record<string, string> = {}) => ({ 파트너: name, 행사명: `[${code}] 행사`, 금액: String(amount), ...o });
const run = (o: Partial<AutoTradeInput>) => autoTradeLinks({ payments: [], projects: [], lines: [], prevLines: null, plan: [], links: {}, year: 2026, ...o });
const two = { payments: [req("P1", 1000), req("P2", 2000)], lines: [line("P1", 1000, "00101"), line("P2", 2000, "00101")] };

describe("거래처 저절로 잇기", () => {
  it("서로 다른 요청 두 건이 모두 한 거래처코드 원가 줄과 맞으면 잇고, 근거 건수를 남긴다", () => {
    expect(run(two)["새봄"]).toMatchObject({ code: "101", n: 2 });
  });
  it("작년 원가 줄도 근거로 센다", () => {
    expect(run({ ...two, lines: [two.lines[0]!], prevLines: [two.lines[1]!] })["새봄"]).toMatchObject({ code: "101" });
  });
  it("근거가 1건이면 잇지 않는다(요청 두 건이 전표 한 줄을 함께 가리켜도 1건)", () => {
    expect(run({ payments: [req("P1", 1000)], lines: two.lines })).toEqual({});
    expect(run({ payments: [req("P1", 1000), req("P1", 1000)], lines: [two.lines[0]!] })).toEqual({});
  });
  it("근거의 거래처코드가 갈리거나, 후보 여럿인 요청에 그 코드가 없으면 잇지 않는다", () => {
    expect(run({ payments: [...two.payments, req("P3", 3000)], lines: [...two.lines, line("P3", 3000, "00202")] })).toEqual({});
    expect(run({ payments: [...two.payments, req("P3", 3000)], lines: [...two.lines, line("P3", 3000, "00202"), line("P3", 3000, "00303")] })).toEqual({});
    expect(run({ payments: [...two.payments, req("P3", 3000)], lines: [...two.lines, line("P3", 3000, "00101"), line("P3", 3000, "00303")] })["새봄"]).toMatchObject({ code: "101" });
  });
  it("프로젝트 코드가 다르거나 금액이 다르거나 원가 계정이 아니거나 거래처코드가 비면 근거가 아니다", () => {
    expect(run({ ...two, payments: [req("P1", 1000), req("P9", 2000)] })).toEqual({});
    expect(run({ ...two, payments: [req("P1", 1000), req("P2", 2001)] })).toEqual({});
    expect(run({ ...two, lines: [two.lines[0]!, line("P2", 2000, "00101", { account: "81100" })] })).toEqual({});
    expect(run({ ...two, lines: [line("P1", 1000, ""), line("P2", 2000, "")] })).toEqual({});
  });
  it("다른 거래처의 요청이 설명하는 전표는 근거가 아니다(이름을 아는 거래처든 모르는 거래처든)", () => {
    const b = [req("P1", 1000, "거래처00101"), req("P2", 2000, "거래처00101")];
    expect(run({ ...two, payments: [...two.payments, ...b] })).toEqual({});
    expect(run({ ...two, payments: [...two.payments, req("P1", 1000, "딴사람")] })).toEqual({});
    expect(run({ payments: [...two.payments, ...b, req("P3", 3000), req("P4", 4000)], lines: [...two.lines, line("P3", 3000, "00101"), line("P4", 4000, "00101")] })["새봄"]).toMatchObject({ code: "101", n: 2 });
    // 근거에서 뺀 전표라도 거래처코드가 다르면 갈린 것이다(뺐다고 남은 것만으로 잇지 않는다).
    expect(run({ payments: [...two.payments, req("P3", 3000), req("P3", 3000, "딴사람")], lines: [...two.lines, line("P3", 3000, "00202")] })).toEqual({});
    // 다른 코드로 이름이 정해진 거래처의 요청은 이 전표를 설명하지 않는다.
    expect(run({ payments: [...two.payments, req("P1", 1000, "거래처00909")], lines: [...two.lines, line("P9", 5, "00909")] })["새봄"]).toMatchObject({ code: "101" });
  });
  it("여러 사람을 한 코드로 묶은 거래처(사업소득·기타소득)로는 잇지 않는다", () => {
    expect(run({ ...two, lines: two.lines.map((l) => ({ ...l, tradeName: "사업소득" })) })).toEqual({});
  });
  it("법인카드로 결제한 요청은 근거로 세지 않는다", () => {
    expect(run({ ...two, payments: [req("P1", 1000, "법인카드(새봄)"), req("P2", 2000, "법인카드(새봄)")] })).toEqual({});
  });
  it("이름으로 코드가 하나로 정해진 거래처와 본인이 이은 거래처는 건드리지 않는다", () => {
    expect(run({ ...two, plan: [{ tradeCode: "00777", tradeName: "새봄" }] })).toEqual({});
    expect(run({ ...two, links: { "(주)새봄": { code: "00555" } } })).toEqual({});
  });
  it("이름이 코드 여럿이면 그 코드들 가운데 하나일 때만 잇는다", () => {
    const plan = (b: string) => [{ tradeCode: "00777", tradeName: "새봄" }, { tradeCode: b, tradeName: "새봄" }];
    expect(run({ ...two, plan: plan("00101") })["새봄"]).toMatchObject({ code: "101" });
    expect(run({ ...two, plan: plan("00888") })).toEqual({});
  });
  it("작년 장부에만 다른 코드로 있는 이름이면 잇지 않는다", () => {
    expect(run({ ...two, prevLines: [line("PX", 1, "00999", { tradeName: "새봄" })] })).toEqual({});
  });
});

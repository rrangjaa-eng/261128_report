// 작년부터 그대로인 미지급비용(사용자 카드 2026-12-29 「예상에서 빼고 한 번 묻기」): 점검에서 한 번 묻고, 답하면 내려가며, 「직접 정한 것」에서 되돌린다.
import { describe, expect, it } from "vitest";
import { emptyFixes, readFixes, setFix, type CheckFixes } from "../calc/fixes";
import type { Captures } from "../localstore";
import { buildOwn } from "./fromCalc";
import { renderOwn } from "./views";

const at = "2026-12-01T00:00:00Z";
const j = (d: string, no: string, seq: string, acct: string, nm: string, dr: number, cr: number, t = "") =>
  ({ da_date: d, no_acct: no, sq_acttax2: `${d}-${no}-${seq}`, cd_acctit: acct, nm_acctit: nm, mn_bungae1: dr, mn_bungae2: cr, cd_trade: t, nm_trade: t ? "가상용역" : "", nm_project: "", nm_remark: "" });
const month = (m: string) => [
  j(`2026${m}01`, "1", "1", "80500", "잡급", 800_000, 0), j(`2026${m}01`, "1", "2", "26200", "미지급비용", 0, 800_000, "7"),
  j(`2026${m}25`, "2", "1", "26200", "미지급비용", 800_000, 0, "7"), j(`2026${m}25`, "2", "2", "10300", "보통예금", 0, 800_000)];
const caps = (): Captures => ({
  wehago_journal: { label: "분개장", parts: { a: { at, rows: [...["08", "09", "10", "11"].flatMap(month), j("20261130", "9", "1", "80500", "잡급", 300_000, 0), j("20261130", "9", "2", "26200", "미지급비용", 0, 300_000, "7")] } } },
  wehago_opening: { label: "초기이월", parts: { bsflist_01: { at, rows: [{ cd_acctit: "10300", nm_acctit: "보통예금", mn_amt: 9_000_000 }, { cd_acctit: "26200", nm_acctit: "미지급비용", mn_amt: 500_000, cd_trade: "7", nm_trade: "가상용역" }] } } },
} as Captures);
const build = (fixes?: CheckFixes) => buildOwn(caps(), "20261130", { minCash: null, fixes })!;
const TITLE = "작년부터 그대로인 미지급비용";
const check = (d: ReturnType<typeof build>) => d.model.checks.find((c) => c.title === TITLE);
const mine = (d: ReturnType<typeof build>) => d.model.checks.find((c) => c.title === "직접 정한 것")?.rows?.[0];
const said = (answer: "pay" | "not", sig = "500000") => setFix(emptyFixes(), "oldPays", "7", { answer, sig, at });
const outText = (d: ReturnType<typeof build>) => JSON.stringify([d.model.fourWeeks, d.model.expectedAll]);   // 12/25은 쉬는 날이라 12/28로 옮겨져 4주 밖이다

describe("작년부터 그대로인 미지급비용 묻기", () => {
  it("저장 형태가 맞는 것만 읽는다", () => {
    expect(Object.keys(readFixes({ oldPays: { 7: { answer: "pay", sig: "1", at }, 8: { answer: "x", sig: "1", at }, 9: { answer: "not", at } } }).oldPays)).toEqual(["7"]);
  });
  it("점검에 한 줄, 답하기 단추와 근거 전표가 든 창", () => {
    const d = build();
    expect(check(d)?.rows).toEqual([expect.objectContaining({ 거래처: "가상용역", "그대로인 금액(원)": 500_000, "장부 잔액(원)": 800_000, _fix: "oldPays|7" })]);
    expect(d.fixOptions.subjects["oldPays|7"]).toMatchObject({ sig: "500000" });
    expect(d.fixOptions.subjects["oldPays|7"]!.table!.rows.length).toBeGreaterThan(0);
    expect(renderOwn(d.model, { added: new Set() }, "check")).toContain('data-fix="oldPays" data-key="7">답하기</button>');
    expect(d.model.judged?.find((x) => x.topic === "묵은 미지급비용")).toMatchObject({ state: "물어볼 것", rule: "old-ask" });
  });
  it("답하면 점검에서 내려가고 「직접 정한 것」에 남는다. 줄 금액일 때만 예상이 바뀐다", () => {
    const before = build(), pay = build(said("pay")), not = build(said("not"));
    for (const d of [pay, not]) expect(check(d)).toBeUndefined();
    expect(mine(pay)).toMatchObject({ 종류: "묵은 미지급비용 답", 대상: "가상용역", 설정값: "줄 금액", 상태: "적용 중", _undo: "oldPays|7" });
    expect(mine(not)).toMatchObject({ 설정값: "줄 금액 아님", 상태: "적용 중" });
    expect(outText(not).replace(/줄 금액[^"]*/g, "")).toBe(outText(before).replace(/줄 금액[^"]*/g, ""));
    expect(outText(pay)).not.toBe(outText(before));
  });
  // 화면은 같은 자료로 답만 바꿔 다시 계산한다: 월별·4주 예상이 앞서 계산해 둔 값으로 남지 않아야 한다.
  it("같은 자료에서 답을 바꾸면 월별 예상도 바뀐다", () => {
    const c = caps(), at2 = (fixes?: CheckFixes) => buildOwn(c, "20261130", { minCash: null, fixes })!.model;
    const dec = (m: ReturnType<typeof at2>) => m.sixMonths.find((x) => x.month === "2026-12")!.out, before = at2(), pay = at2(said("pay"));
    expect(dec(pay) - dec(before)).toBe(500_000);
    expect(JSON.stringify(pay.fourWeeks)).toBe(JSON.stringify(build(said("pay")).model.fourWeeks));
  });
  it("금액이 바뀌면 다시 묻는다", () => {
    const d = build(said("pay", "400000"));
    expect(check(d)).toBeTruthy();
    expect(mine(d)).toMatchObject({ 상태: "금액이 바뀌어 다시 확인 필요" });
  });
});

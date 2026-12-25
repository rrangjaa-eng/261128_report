// 계산서 미발행의 반대 근거(2026-12-25 판단 구조 1단계): 같은 거래처 매출이 코드 없이·다른 코드로 들어가 있거나 견적을 부가세 포함으로 적었으면
// 「안 낸 계산서」라고 하지 않고 전표 코드·견적을 확인하라고 한다. 예전에는 첫 화면은 「미발행」, 차이 표는 「코드 빠짐」이라고 서로 반대로 말했다.
import { describe, expect, it } from "vitest";
import { billedElsewhere, type Clue } from "../calc/gapclues";
import { buildOwn } from "./fromCalc";
import { renderOwn } from "./views";
import { caps, j } from "./judge.test.data";
import { adviceTodos, gapToJudge, projectGapTodos } from "../today";

const M = 1_000_000;
/** 견적 1,000만, [P1] 매출 400만 + 같은 거래처 매출 nocode(코드 없음). */
const make = (nocode: number, rev = 4 * M, stale = false) => {
  const c = caps();
  const rows = c.wehago_journal!.parts.a!.rows as Record<string, unknown>[];
  rows.splice(0, 2, j("20261110", "1", "1", "10800", "외상매출금", rev, 0, "1", "A", "[W1][P1] 행사"), j("20261110", "1", "2", "40100", "용역매출", 0, rev, "1", "A", "[W1][P1] 행사"));
  if (nocode) rows.push(j("20261112", "8", "1", "10800", "외상매출금", nocode, 0, "0001", "A"), j("20261112", "8", "2", "40100", "용역매출", 0, nocode, "0001", "A"));
  (c.intranet_projects!.parts.p!.rows[0] as Record<string, unknown>).견적금액 = String(10 * M);
  if (stale) c.intranet_payments!.parts.p!.at = "2026-11-20T00:00:00Z";
  return buildOwn(c, "20261201", { minCash: null })!.model;
};
const inv = (m: ReturnType<typeof make>) => m.advice.find((a) => a.ref.startsWith("inv-"));
const screen = (m: ReturnType<typeof make>) => { const a = adviceTodos(m, "2026-12-01"); return [...a.items, ...projectGapTodos(gapToJudge(m), a.invoiced)].filter((x) => x.title.includes("[P1]")); };

describe("계산서 미발행의 반대 근거", () => {
  it("반대 근거가 없으면 지금처럼 미발행으로 본다", () => {
    const m = make(0);
    expect(inv(m)!.text).toContain("계산서 미발행으로 보임");
    expect(screen(m).map((x) => x.grp)).toContain("계산서 미발행");
  });
  it("모자란 금액이 모두 코드 없는 매출에 있으면 미발행이라 하지 않고, 첫 화면은 프로젝트 차이 한 줄이다", () => {
    const m = make(6 * M);
    expect(inv(m)!.text).not.toContain("미발행으로 보임");
    expect(inv(m)!.text).toContain("코드 없이");
    const s = screen(m);
    expect(s).toHaveLength(1);
    // 본인 확인표의 「계산서 낼 것」 줄에도 같은 근거를 단다.
    expect(renderOwn(m, { added: new Set() }, "pl").match(/<tr id="r-inv-[\s\S]*?<\/tr>/)![0]).toContain("코드 없이");
    expect(s[0]).toMatchObject({ grp: "프로젝트 차이", sub: expect.stringContaining("코드 없이") });
  });
  it("일부만 설명되면 미발행으로 두고 그 몫을 함께 알린다", () => {
    const m = make(2 * M), s = screen(m).filter((x) => x.grp === "계산서 미발행");
    expect(inv(m)!.text).toContain("계산서 미발행으로 보임");
    expect(s).toHaveLength(1);
    expect(s[0]!.sub).toContain("코드 없이");
  });
  it("견적을 부가세 포함으로 적은 것이면 미발행이 아니다", () => {
    const m = make(0, Math.round((10 * M) / 1.1));
    expect(inv(m)!.text).not.toContain("미발행으로 보임");
    expect(inv(m)!.text).toContain("부가세");
  });
  it("지급 요청이 오래돼 차이 판단이 보류여도 코드 확인 줄은 사라지지 않는다", () => {
    const m = make(6 * M, 4 * M, true), s = screen(m);
    expect(gapToJudge(m)).toBeNull();
    expect(s).toHaveLength(1);
    expect(s[0]!.grp).toBe("프로젝트 차이");
  });
  it("다른 프로젝트 쪽에서 찾은 근거도 받는 프로젝트에 붙이고, 같은 계산서를 두 번 세지 않는다", () => {
    const c = (rule: Clue["rule"], amount: number, to?: string): Clue => ({ rule, amount, text: "", lines: [], reqs: [], ...(to ? { to } : {}) });
    const b = billedElsewhere(new Map([["B", [c("rev_other_quote", 5, "A")]], ["A", [c("rev_othercode", 5), c("rev_partial", 9)]]]));
    expect([...b.keys()]).toEqual(["A"]);
    expect(b.get("A")!.amount).toBe(5);
  });
});

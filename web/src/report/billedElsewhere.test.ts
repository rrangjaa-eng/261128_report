// 계산서 미발행의 반대 근거(2026-12-25 판단 구조 1단계): 같은 거래처 매출이 코드 없이·다른 코드로 들어가 있거나 견적을 부가세 포함으로 적었으면
// 「안 낸 계산서」라고 하지 않고 전표 코드·견적을 확인하라고 한다. 예전에는 첫 화면은 「미발행」, 차이 표는 「코드 빠짐」이라고 서로 반대로 말했다.
import { describe, expect, it } from "vitest";
import { billedElsewhere, type Clue } from "../calc/gapclues";
import { buildOwn } from "./fromCalc";
import { renderOwn } from "./views";
import { renderCeoWeek } from "./docs";
import { renderMgmtWeek } from "./mgmtDocs";
import { caps, j } from "./judge.test.data";
import { adviceTodos, gapToJudge, projectGapTodos } from "../today";

const M = 1_000_000;
/** 견적 1,000만, [P1] 매출 400만 + 같은 거래처 매출 nocode(코드 없음). */
const make = (nocode: number, rev = 4 * M, stale = false, more: [string, number][] = [], proj: Record<string, string> = {}, projAt = "") => {
  const c = caps();
  const rows = c.wehago_journal!.parts.a!.rows as Record<string, unknown>[];
  rows.splice(0, 2, ...(rev ? [] : [j("20261110", "1", "1", "45500", "외주용역비", 10, 0, "2", "B", "[W1][P1] 행사"), j("20261110", "1", "2", "25300", "미지급금", 0, 10, "2", "B")]));
  if (rev) rows.unshift(j("20261110", "1", "1", "10800", "외상매출금", rev, 0, "1", "A", "[W1][P1] 행사"), j("20261110", "1", "2", "40100", "용역매출", 0, rev, "1", "A", "[W1][P1] 행사"));
  if (nocode) rows.push(j("20261112", "8", "1", "10800", "외상매출금", nocode, 0, "0001", "A"), j("20261112", "8", "2", "40100", "용역매출", 0, nocode, "0001", "A"));
  more.forEach(([d, x], i) => rows.push(j(d, `9${i}`, "1", "10800", "외상매출금", x, 0, "1", "A"), j(d, `9${i}`, "2", "40100", "용역매출", 0, x, "1", "A")));
  Object.assign(c.intranet_projects!.parts.p!.rows[0] as Record<string, unknown>, { 견적금액: String(10 * M), 행사일: "2026-10-20" }, proj);
  if (projAt) c.intranet_projects!.parts.p!.at = projAt;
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
  it("금액이 맞지 않으면 모두 설명된 것이라 하지 않고 실제 합을 적는다", () => {
    const m = make(6 * M + 200_000), a = inv(make(5 * M))!;   // 600만 모자란데 500만뿐
    expect(a.text).toContain("계산서 미발행으로 보임"); expect(a.text).toContain("5,000,000원");
    expect(inv(m)!.text).toContain("계산서 미발행으로 보임");
  });
  it("후보가 여럿이면 모두 합쳐 맞거나 한 장만 맞을 때 설명된 것이다", () => {
    const two = (x: number, y: number) => make(x, 4 * M, false, [["20261113", y]]);
    expect(inv(two(4 * M, 2 * M))!.text).not.toContain("미발행으로 보임");
    expect(inv(two(6 * M, 3 * M))!.text).not.toContain("미발행으로 보임");
    const t = inv(two(5 * M, 3 * M))!.text;   // 합 800만, 한 장도 안 맞음
    expect(t).toContain("미발행으로 보임"); expect(t).toContain("8,000,000원");
  });
  it("매출이 하나도 없으면 인트라넷 클라이언트의 거래처코드로 찾되 금액이 맞을 때만 근거로 삼는다", () => {
    expect(inv(make(10 * M, 0))!.text).toContain("코드 없이");
    expect(inv(make(10 * M, 0))!.text).not.toContain("미발행으로 보임");
    expect(inv(make(7 * M, 0))!.text).not.toContain("코드 없이");
  });
  it("차이 표의 줄에 실린 근거를 첫 화면이 그대로 읽는다", () => {
    const m = make(6 * M);
    expect(m.profitGap!.rows[0]!.billed).toEqual(m.monthSales.invoicesOther![0]!.billed);
    expect(m.profitGap!.rows[0]!.billed!.all).toBe(true);
  });
  // 대표·경영관리 보고 건수도 첫 화면과 같게(사용자 카드 2026-12-25 「첫 화면과 맞추기」): 같은 판정 한 번(calc/unbilled.ts).
  it("모두 설명된 것·행사 뒤 30일 안·끝난 프로젝트는 보고서에서도 미발행으로 세지 않고, 뺀 까닭을 남긴다(기준일 11/30)", () => {
    const due = (m: ReturnType<typeof make>) => [m.monthSales.invoicesDue.length, (m.monthSales.invoicesOther ?? []).map((x) => x.why)];
    expect(due(make(0))).toEqual([1, []]);
    expect(due(make(2 * M))).toEqual([1, []]);
    expect(due(make(6 * M))).toEqual([0, ["billed"]]);
    expect(due(make(0, 4 * M, false, [], { 행사일: "2026-10-31" }))).toEqual([0, ["wait"]]);
    expect(due(make(0, 4 * M, false, [], { 행사일: "2026-10-30" }))).toEqual([1, []]);
    expect(due(make(0, 4 * M, false, [], { 관리팀: "승인완료" }))).toEqual([0, []]);
    for (const m of [make(0), make(2 * M), make(6 * M), make(0, 4 * M, false, [], { 행사일: "2026-11-24" })])
      expect(screen(m).filter((x) => x.grp === "계산서 미발행")).toHaveLength(m.monthSales.invoicesDue.length);
  });
  it("대표·경영관리 주간 보고에 찍힌 건수가 첫 화면 줄 수와 같다. 기대는 자료가 보류면 셋 다 세지 않는다", () => {
    const count = (h: string) => Number(h.replace(/<[^>]+>/g, "").match(/계산서 미발행\s*(\d+)건/)?.[1] ?? 0);
    for (const [m, want] of [[make(0), 1], [make(2 * M), 1], [make(6 * M), 0]] as const) {
      expect(count(renderCeoWeek(m, { added: new Set() }))).toBe(want);
      expect(screen(m).filter((x) => x.grp === "계산서 미발행")).toHaveLength(want);
      expect(renderMgmtWeek(m, { added: new Set() }, { ceo: [], edits: [], missing: [] }).html).toContain(`계산서 미발행 ${want}건`);
    }
    const m = make(0, 4 * M, false, [], {}, "2026-11-20T00:00:00Z");
    expect(m.holds!.map((h) => h.id)).toContain("projects");
    expect(screen(m).filter((x) => x.grp === "계산서 미발행")).toHaveLength(0);
    const ceo = renderCeoWeek(m, { added: new Set() }), mg = renderMgmtWeek(m, { added: new Set() }, { ceo: [], edits: [], missing: [] }).html;
    expect(count(ceo)).toBe(0); expect(ceo).toMatch(/계산서 미발행<\/th><td colspan="3"[^>]*>판단 보류\(/);
    expect(mg).toContain("계산서 미발행 판단 보류"); expect(mg).not.toContain("계산서 미발행 1건");
  });
  it("본인 확인표에 뺀 프로젝트와 까닭이 남는다", () => {
    const h = renderOwn(make(0, 4 * M, false, [], { 행사일: "2026-11-24" }), { added: new Set() }, "pl");
    expect(h).toContain("미발행으로 세지 않은 것 1건"); expect(h).toContain("행사 뒤 30일 안");
  });
  it("다른 프로젝트 쪽에서 찾은 근거도 받는 프로젝트에 붙이고, 같은 계산서를 두 번 세지 않는다. 다 맞는 근거가 먼저다", () => {
    const c = (code: string, amount: number, all: boolean): Clue => ({ rule: "rev_nocode", amount, text: "", lines: [], reqs: [], billed: { code, amount, all, text: `${amount}` } });
    const b = billedElsewhere(new Map([["B", [c("A", 5, true)]], ["A", [c("A", 7, false), { rule: "rev_partial" as const, amount: 9, text: "", lines: [], reqs: [] }]]]));
    expect([...b.keys()]).toEqual(["A"]);
    expect(b.get("A")).toEqual({ amount: 5, all: true, text: "5" });
  });
});

// 오래된 자료로는 판단하지 않고 「판단 보류」 한 줄로 알린다(2026-12-25 판단 구조 1단계, 사용자 카드 「7일」).
import { describe, expect, it } from "vitest";
import { buildOwn } from "./fromCalc";
import { caps } from "./judge.test.data";
import { reportBlocks } from "./gate";
import { adviceTodos, gapToJudge, heldCheck } from "../today";
import { gapNote } from "../summary";
import type { Captures } from "../localstore";

const at = (iso: string, c: Captures = caps(), only?: string[]) => { for (const [k, s] of Object.entries(c)) if (!only || only.includes(k)) for (const p of Object.values(s.parts)) p.at = iso; return c; };
const own = (c: Captures, today = "20261201") => buildOwn(c, today, { minCash: 100000 })!.model;
const refs = (m: ReturnType<typeof own>) => m.advice.map((a) => a.ref);

describe("자료가 7일 넘게 오래되면", () => {
  it("새 자료면 지금처럼 결론을 낸다", () => {
    const m = own(caps());
    expect(m.holds).toEqual([]);
    expect(refs(m)).toEqual(expect.arrayContaining(["ap", "req", "fw-low"]));
    expect(refs(m).some((r) => r.startsWith("hold-"))).toBe(false);
  });
  it("모든 자료가 오래되면 결론은 없고 자료마다 보류 한 줄만 있다", () => {
    const m = own(caps(), "20261220");
    expect(refs(m).filter((r) => r !== "mincash").sort()).toEqual(["hold-book", "hold-plan", "hold-projects", "hold-requests"]);
    for (const a of m.advice.filter((x) => x.ref.startsWith("hold-"))) { expect(a.text).toContain("판단 보류"); expect(a.level).toBe("주의"); }
    // 해마다 한 번 받는 자료(작년 분개장·초기이월)를 보는 점검은 날수로 보류하지 않는다.
    expect(m.checks.filter((c) => c.status !== "ok" && !c.held).map((c) => c.title)).toEqual(m.checks.filter((c) => c.status !== "ok" && /최신 여부|수집 행 수|빠진 행|작년 (분개장|말)|→ 거래처코드/.test(c.title)).map((c) => c.title));
    expect(gapToJudge(m)).toBeNull();
  });
  it("자금계획만 오래되면 계획과 견주는 판단만 보류한다", () => {
    const m = own(at("2026-11-20T00:00:00Z", caps(), ["wehago_plan_detail"]));
    expect(refs(m)).toContain("hold-plan");
    for (const r of ["ap", "req", "fw-low"]) expect(refs(m)).not.toContain(r);
    expect(m.checks.find((c) => c.title.startsWith("장부의 미지급 채무"))!.held).toBeTruthy();
    expect(m.checks.find((c) => c.title === "중복 입력 의심 전표")!.held).toBeUndefined();
  });
  it("결론이 없던 때도 보류는 알린다(없음과 모름은 다르다)", () => {
    const c = caps(); delete c.wehago_plan_detail;
    expect(refs(own(c))).toContain("hold-plan");
  });
  it("지난 달 보고에는 적용하지 않는다", () => {
    const m = buildOwn(caps(), "20261220", { minCash: null, until: "20261115" })!.model;
    expect(m.holds).toEqual([]);
  });
  it("대표 보고 막기와 같은 기준이다", () => {
    for (const d of ["20261207", "20261208", "20261209"]) {
      const m = own(caps(), d), hold = m.holds!.map((h) => h.id).filter((x) => x === "book" || x === "plan");
      expect(reportBlocks(caps(), m.asOf, d, "ceo")).toHaveLength(hold.length);
    }
  });
});

describe("첫 화면 목록", () => {
  it("프로젝트 차이를 보류하면 묶음 설명도 자료가 없다고 하지 않고 보류라고 한다", () => {
    expect(gapNote(null, 0, true)).toContain("판단 보류");
    expect(gapNote(null)).toContain("수집하면 나옵니다");
  });
  it("지급 요청에 빠진 번호가 있으면(일부만 받음) 그 자료에 기대는 판단만 보류한다", () => {
    const c = caps(); (c.intranet_payments!.parts.p!.rows as Record<string, string>[]).splice(1, 1);
    const m = own(c);
    expect(m.holds!.map((h) => [h.id, h.state])).toEqual([["requests", "일부"]]);
    expect(refs(m)).toContain("ap"); expect(refs(m)).not.toContain("req");
    expect(gapToJudge(m)).toBeNull();
  });
  it("보류 줄에는 「지금 모으기」 단추가 있다", () => {
    const { items } = adviceTodos(own(caps(), "20261220"), "2026-12-20");
    const h = items.filter((x) => x.title.startsWith("판단 보류"));
    expect(h).toHaveLength(4);
    for (const x of h) expect(x.acts[0]).toMatchObject({ label: "지금 모으기", own: { act: "collect" } });
  });
  it("보류한 점검의 줄은 내지 않지만, 다시 모으기·파일 올리기 줄은 남긴다", () => {
    expect(heldCheck({ held: "x" }, { _seen: "dup:1" })).toBe(true);
    expect(heldCheck({ held: "x" }, { _collect: 1 })).toBe(false);
    expect(heldCheck({ held: "x" }, { _upload: "u" })).toBe(false);
    expect(heldCheck({}, { _seen: "dup:1" })).toBe(false);
  });
});

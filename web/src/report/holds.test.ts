// 오래된 자료로는 판단하지 않고 「판단 보류」 한 줄로 알린다(2026-12-25 판단 구조 1단계, 사용자 카드 「7일」).
import { describe, expect, it } from "vitest";
import { buildOwn } from "./fromCalc";
import { caps } from "./judge.test.data";
import { reportBlocks } from "./gate";
import { adviceTodos, gapToJudge } from "../today";
import { checkBadge, heldCheck, knownFails, newFails } from "./checkActs";
import { renderChecks } from "./checkSheet";
import { monthCheck, weekCheck } from "./readiness";
import { renderOwn } from "./views";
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
    // 모자란다는 경고는 끄지 않고 일부가 빠진 값이라고 적는다.
    expect(m.advice.find((a) => a.ref === "fw-low")!.text).toContain("지급 요청 일부가 빠진 값");
  });
  it("작년·내년 목록이나 시산표가 모자란 것은 올해 판단을 막지 않는다", () => {
    const c = caps(), rows = c.intranet_payments!.parts.p!.rows as Record<string, string>[];
    c.intranet_payments_prev = { label: "작년 지급", parts: { p: { at: "2026-12-01T00:00:00Z", rows: [{ ...rows[0]!, 번호: "1", quo_num: "901", 지급요청일: "2025.12.01", 등록일: "2025-11-25 10:00:00" }, { ...rows[0]!, 번호: "4", quo_num: "904", 지급요청일: "2025.12.01", 등록일: "2025-11-25 10:00:00" }] } } } as never;
    (c.wehago_trial_balance!.parts.t!.info as Record<string, unknown>).전체건수 = 9;
    expect(own(c).holds).toEqual([]);
  });
  it("분개장은 원본보다 적게 받았을 때만 일부다. 더 받은 것은 빠진 것이 아니다", () => {
    const n = caps().wehago_journal!.parts.a!.rows.length;
    const at = (all: number) => { const c = caps(); c.wehago_journal!.parts.a!.info = { 전체건수: all } as never; return own(c).holds!.map((h) => [h.id, h.state]); };
    expect(at(n + 1)).toEqual([["book", "일부"]]);
    expect(at(n)).toEqual([]); expect(at(n - 1)).toEqual([]);
  });
  it("숨긴 줄이 있으면 보류 줄이 점검 수와 처리할 건수를 말하고 점검 화면으로 이어 준다", () => {
    const m = own(caps(), "20261220");
    for (const h of m.holds!) {
      const held = m.checks.filter((c) => c.held?.includes(h.why)), rows = held.flatMap((c) => (c.rows ?? []).filter((r) => (r._fix || r._seen) && heldCheck(c, r)));
      expect([h.checks, h.rows]).toEqual([held.length, rows.length]);
      if (held.length) expect(m.advice.find((a) => a.ref === `hold-${h.id}`)!.text).toContain(`점검 ${held.length}개${rows.length ? `(처리할 것 ${rows.length}건)` : ""}도 보류`);
    }
    expect(m.holds!.find((h) => h.id === "book")!.rows).toBeGreaterThan(0);
    const { items } = adviceTodos(m, "2026-12-20");
    expect(items.find((x) => x.id === "hold-book")!.acts.map((a) => a.hash)).toContain("#own/o-check");
  });
  it("해가 바뀐 뒤 여는 12월 보고에는 보류가 없고, 1월의 지금 화면은 나이를 센다", () => {
    expect(buildOwn(caps(), "20270115", { minCash: null, until: "20261231" })!.model.holds).toEqual([]);
    expect(own(caps(), "20270115").holds!.map((h) => h.id)).toContain("book");
  });
  it("더 넓은 점검의 일부만 다시 보는 점검은 불일치 수에 또 세지 않는다: 메뉴·새 불일치·보고 전 확인표·점검 표가 같은 수", () => {
    const whole = { status: "fail", title: "넓은 것", detail: "" } as const, part = { status: "fail", title: "좁은 것", detail: "", partOf: "넓은 것" } as const, m = own(caps());
    expect(checkBadge([whole, part]).text).toBe("불일치 1개");
    expect(checkBadge([{ ...whole, status: "ok" }, part]).text).toBe("불일치 1개");   // 넓은 점검이 말하지 않으면 그 점검이 말한다
    expect(newFails([whole, part], new Set())).toBe(1);
    expect(newFails([whole, part], new Set(["넓은 것"]))).toBe(1);   // 넓은 점검은 전부터 어긋났고 좁은 점검만 새로 어긋남: 새 문제로 알린다
    expect(newFails([whole, part], new Set(["넓은 것", "좁은 것"]))).toBe(0);
    const both = { ...m, checks: [whole, part] };
    expect([weekCheck(both, { added: new Set() }).failed, monthCheck(both, null).failed]).toEqual([1, 1]);
    expect(renderChecks(both)).toContain("확인할 것 1가지(그중 불일치 1개)");
    // 「결과」로 묶었을 때 소계(줄 수)도 같은 수: 넓은 점검에 든 줄은 제 묶음으로.
    expect(renderChecks(both).match(/data-by-result="[^"]*"/g)).toEqual(['data-by-result="0|불일치"', 'data-by-result="2|다른 점검에 포함"']);
    expect(renderOwn(both, { added: new Set() }, "check")).toContain('점검 <span class="seg-n">1</span>');
  });
  it("보류가 풀려 다시 나온 옛 불일치는 새 문제로 세지 않고, 메뉴 설명은 보류 수를 함께 말한다", () => {
    const old = own(caps(), "20261220").checks, now = own(caps()).checks, known = knownFails(old);
    expect(old.some((c) => c.held)).toBe(true);
    expect(now.filter((c) => c.status === "fail").length).toBeGreaterThan(0);
    expect(newFails(now, known)).toBe(0);
    expect(newFails([...now, { status: "fail", title: "처음 보는 점검", detail: "" }], known)).toBe(1);
    // 원래 모르던 것(미확인)이 보류였다가 어긋난 것으로 밝혀지면 새 문제다.
    expect(newFails([{ status: "fail", title: "가", detail: "" }], knownFails([{ status: "unknown", title: "가", detail: "", held: "x" }]))).toBe(1);
    const n = old.filter((c) => c.held).length;
    expect(checkBadge(old).title).toContain(`판단 보류 ${n}개`);
    expect(checkBadge([{ status: "unknown", title: "가", detail: "", held: "x" }]).text).toBe("보류 1개");
    expect(checkBadge([{ status: "ok", title: "가", detail: "" }])).toEqual({ text: "", title: "" });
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

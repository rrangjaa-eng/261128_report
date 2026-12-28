// 마이너스로 30일 넘게 남은 채무·60일 넘게 원가로 안 바뀐 선급금(판단 구조 4단계 후속, 사용자 카드 2026-12-25): 판단·점검 줄·보기·확인함이 한 판정을 읽는다.
import { describe, expect, it } from "vitest";
import type { Captures } from "../localstore";
import { emptyFixes, type CheckFixes } from "../calc/fixes";
import { buildOwn } from "./fromCalc";
import { caps, j } from "./judge.test.data";
import { WATCHING } from "./checkActs";

const MINUS = "마이너스로 30일 넘게 남은 채무", PRE = "60일 넘게 원가로 안 바뀐 선급금";
const data = (rows: ReturnType<typeof j>[], event = "2026-10-20"): Captures => {
  const c = caps(); (c.wehago_journal!.parts.a!.rows as unknown[]).push(...rows);
  Object.assign(c.intranet_projects!.parts.p!.rows[0] as object, { 행사일: event }); return c;
};
const old = (dr = 5_000) => [j("20261001", "91", "1", "25300", "미지급금", dr, 0, "9", "갑"), j("20261001", "91", "2", "10300", "보통예금", 0, dr)];
const pre = [j("20260901", "92", "1", "13100", "선급금", 7_000, 0, "8", "을", "[W1][P1] 행사"), j("20260901", "92", "2", "10300", "보통예금", 0, 7_000)];
const build = (c: Captures, fixes: CheckFixes = emptyFixes(), o: object = {}) => buildOwn(c, "20261201", { minCash: null, fixes, ...o })!;
const rows = (d: ReturnType<typeof build>, title: string) => d.model.checks.find((c) => c.title === title)?.rows ?? [];
const of = (d: ReturnType<typeof build>, topic: string) => d.model.judged!.filter((x) => x.topic === topic).map((x) => [x.target, x.rule, x.state]);

describe("마이너스로 남은 채무", () => {
  it("30일이 넘으면 점검 줄로 묻고, 그 거래처 장부 줄을 볼 수 있다. 미지급에서 또 말하지 않는다", () => {
    const d = build(data(old())), r = rows(d, MINUS);
    expect(of(d, "마이너스 잔액")).toEqual([["minus:ap:9", "minus-old", "물어볼 것"]]);
    expect(r).toHaveLength(1); expect(r[0]).toMatchObject({ 계정: "미지급금", 거래처: "갑", "마이너스 금액(원)": 5_000, "시작한 날": "2026-10-01", _seen: "minus:ap:9", _sig: "5000:20261001", _look: "minus:ap:9" });
    const look = d.fixOptions.subjects["look|minus:ap:9"]!;
    expect(JSON.stringify(look)).toContain("2026-10-01"); expect(JSON.stringify(look)).toContain("갑");
    expect(d.model.judged!.find((x) => x.topic === "미지급" && x.target === "9")).toMatchObject({ rule: "minus", state: "끝남" });
  });
  it("확인함으로 내리고, 금액이 바뀌면 다시 묻는다", () => {
    const f = { ...emptyFixes(), seen: { "minus:ap:9": { at: "x", sig: "5000:20261001" } } };
    expect(rows(build(data(old()), f), MINUS)).toEqual([]);
    expect(of(build(data(old()), f), "마이너스 잔액")[0]![2]).toBe("끝남");
    expect(rows(build(data(old(6_000)), f), MINUS)).toHaveLength(1);
  });
});

describe("오래 남은 선급금", () => {
  it("60일이 넘고 행사가 끝났으면 점검 줄로 묻고 전표를 볼 수 있다", () => {
    const d = build(data(pre)), r = rows(d, PRE);
    expect(of(d, "선급금").map((x) => x.slice(1))).toEqual([["prepaid-old", "물어볼 것"]]);
    expect(r).toHaveLength(1); expect(r[0]).toMatchObject({ 거래처: "을", 프로젝트: "[P1] 행사", "낸 전표": "2026-09-01 92", "남은 금액(원)": 7_000, _sig: "7000" });
    expect(JSON.stringify(d.fixOptions.subjects[`look|${r[0]!._look}`])).toContain("2026-09-01");
    expect(rows(build(data(pre), { ...emptyFixes(), seen: { [String(r[0]!._seen)]: { at: "x", sig: "7000" } } }), PRE)).toEqual([]);
  });
  it("같은 날 같은 금액으로 따로 낸 선급금은 전표번호로 갈라 보인다(같은 줄이 되풀이된 것처럼 보이지 않게)", () => {
    const two = [...pre, ...pre.map((x) => ({ ...x, no_acct: "93", sq_acttax2: `${x.sq_acttax2}b` }))], show = (rs: object[]) => rs.map((r) => JSON.stringify(Object.entries(r).filter(([k]) => !k.startsWith("_"))));
    const d = build(data(two)), r = rows(d, PRE), w = rows(build(data(two, "2026-12-20")), WATCHING).filter((x) => x.분야 === "선급금");
    expect(r).toHaveLength(2); expect(new Set(show(r)).size).toBe(2); expect(new Set(r.map((x) => x._todo)).size).toBe(2);
    expect(w).toHaveLength(2); expect(new Set(show(w)).size).toBe(2);
  });
  it("행사가 안 끝난 프로젝트 것은 묻지 않고 지켜보는 까닭을 남긴다", () => {
    const d = build(data(pre, "2026-12-20"));
    expect(rows(d, PRE)).toEqual([]);
    expect(rows(d, WATCHING)).toContainEqual(expect.objectContaining({ 분야: "선급금", 대상: "을 [P1] · 2026-09-01 92", 상태: "지켜보는 중" }));
  });
});

describe("두 판단 공통", () => {
  it("지난 보고에는 만들지 않고, 분개장이 오래되면 판단하지 않는다", () => {
    const p = build(data([...old(), ...pre]), emptyFixes(), { until: "20261125" });
    expect([rows(p, MINUS), rows(p, PRE)]).toEqual([[], []]);
    const h = buildOwn(data([...old(), ...pre]), "20261220", { minCash: null })!;
    for (const t of ["마이너스 잔액", "선급금"]) { const xs = h.model.judged!.filter((x) => x.topic === t); expect(xs.length, t).toBe(1); expect(xs[0]!.rule, t).toBe("held"); }
  });
  it("보고서 숫자는 바꾸지 않는다: 확인함을 해도 잔액·예상이 그대로", () => {
    const pick = (d: ReturnType<typeof build>) => JSON.stringify([d.model.fourWeeks, d.model.sixMonths, d.model.unplannedPayables]);
    const a = build(data([...old(), ...pre])), seen = Object.fromEntries([MINUS, PRE].flatMap((t) => rows(a, t)).map((r) => [String(r._seen), { at: "x", sig: String(r._sig) }]));
    expect(Object.keys(seen)).toHaveLength(2);
    expect(pick(build(data([...old(), ...pre]), { ...emptyFixes(), seen }))).toBe(pick(a));
  });
  it("해가 바뀌어도 작년 분개장에서 시작한 날을 찾고, 앞선 해에서 넘어온 선급금은 판단 못 함으로 남긴다", () => {
    const c = data([]), at = "2027-01-12T00:00:00Z";
    c.wehago_journal_prev = { label: "작년 분개장", parts: { a: { at, rows: old() } } } as never;
    c.wehago_journal = { label: "분개장", parts: { a: { at, rows: [j("20270105", "1", "1", "81300", "접대비", 10, 0), j("20270105", "1", "2", "10300", "보통예금", 0, 10)] } } } as never;
    (c.wehago_opening!.parts.bsflist_01!.rows as unknown[]).push({ cd_acctit: "25300", nm_acctit: "미지급금", mn_amt: -5_000 }, { cd_acctit: "13100", nm_acctit: "선급금", mn_amt: 300 });
    for (const d of Object.values(c)) for (const p of Object.values((d as { parts: Record<string, { at: string }> }).parts)) p.at = at;
    const d = buildOwn(c, "20270112", { minCash: null })!;
    expect(rows(d, MINUS)[0]).toMatchObject({ "시작한 날": "2026-10-01" });
    expect(of(d, "선급금")).toEqual([["prepaid-carried", "prepaid-carried", "판단 못 함"]]);
    expect(rows(d, WATCHING)).toContainEqual(expect.objectContaining({ 분야: "선급금", 상태: "판단 못 함" }));
  });
  it("자료가 오래되면 점검 줄도 판단 보류로 표시한다", () => {
    const h = buildOwn(data([...old(), ...pre]), "20261220", { minCash: null })!;
    for (const t of [MINUS, PRE]) expect(h.model.checks.find((c) => c.title === t)?.held, t).toBeTruthy();
  });
});

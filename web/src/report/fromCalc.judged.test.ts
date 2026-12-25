// 판단 구조 2단계: 넣은 대상은 하나도 빠지지 않고 모두 상태와 까닭을 갖는다. 새 갈래에서 대상을 말없이 빼면 여기서 실패한다.
import { describe, expect, it } from "vitest";
import { WATCHING } from "./checkActs";
import { buildOwn } from "./fromCalc";
import { caps } from "./judge.test.data";
import { payIdOf } from "../calc/payreq";
import { parseProjects } from "../calc/projects";
import { tradeKey } from "../calc/keys";
import type { RawRow } from "../calc/journal";

const own = (today = "20261201", c = caps(), o: object = {}) => buildOwn(c, today, { minCash: 100000, ...o })!.model;
const rowsOf = (c: ReturnType<typeof caps>, s: string) => Object.values((c as Record<string, { parts: Record<string, { rows: unknown[] }> }>)[s]?.parts ?? {}).flatMap((p) => p.rows as RawRow[]);
const targets = (m: ReturnType<typeof own>, topic: string) => m.judged!.filter((j) => j.topic === topic).map((j) => j.target).sort();

describe("모델의 판단(judged)은 대상 전부", () => {
  for (const today of ["20261201", "20261220"]) it(`${today}: 지급 요청·프로젝트·점검이 받은 것 수와 같다`, () => {
    const c = caps(), m = own(today, c);
    expect(targets(m, "지급 요청")).toEqual([...new Set(rowsOf(c, "intranet_payments").map(payIdOf))].sort());
    const inv = targets(m, "계산서"), listed = parseProjects(rowsOf(c, "intranet_projects")).items.map((p) => p.code);
    expect(listed.length).toBeGreaterThan(0);
    expect(inv).toEqual([...new Set(listed)].sort());
    expect(targets(m, "점검")).toEqual(m.checks.map((k) => k.title).filter((t) => t !== WATCHING).sort());   // 판단 목록 그 자체인 줄은 판단 대상이 아니다
    for (const x of m.unplannedPayables ?? []) expect(m.judged!.some((j) => j.topic === "미지급" && x.id.includes(tradeKey(j.target)))).toBe(true);
    for (const j of m.judged!) expect(j.why, `${j.topic} ${j.target}`).toBeTruthy();
    expect(new Set(m.judged!.map((j) => `${j.topic}|${j.target}`)).size).toBe(m.judged!.length);
  });
  it("자료가 오래되면 그 자료에 기대는 주제는 전부 「판단 못 함」", () => {
    const m = own("20261220");
    for (const t of ["4주 잔액", "4주 뒤 잔액", "계산서", "지급 요청", "미지급"]) { const xs = m.judged!.filter((j) => j.topic === t); expect(xs.length, t).toBeGreaterThan(0); expect(xs.every((j) => j.state === "판단 못 함"), t).toBe(true); }
  });
  it("금요일 출금 후보·계산서 목록·확인할 것 문장이 같은 판단에서 나온다", () => {
    const m = own(), n = (t: string, rule: string) => m.judged!.filter((j) => j.topic === t && j.rule === rule).length;
    expect(m.unplannedRequests).toHaveLength(n("지급 요청", "unplanned"));
    expect(m.monthSales.invoicesDue).toHaveLength(n("계산서", "unbilled"));
    expect(m.advice.filter((a) => a.ref.startsWith("inv-"))).toHaveLength(m.judged!.filter((j) => j.topic === "계산서" && j.state === "물어볼 것").length);
  });
  it("4주 뒤~6개월 안에 월말 잔액이 모자라면 한 줄, 그 달 자리로", () => {
    const m = own("20261201", caps(), { minCash: 10 ** 12 }), low = m.advice.filter((a) => a.ref.startsWith("flow-"));
    expect(low).toHaveLength(1);
    const worst = m.sixMonths.filter((x) => m.judged!.some((j) => j.topic === "4주 뒤 잔액" && j.target === x.month)).reduce((a, b) => (b.end < a.end ? b : a));
    expect(low[0]).toMatchObject({ ref: `flow-${worst.month}`, figure: worst.end });
  });
  it("지난 달 보고는 할 일을 판단하지 않는다", () => { expect(own("20261220", caps(), { until: "20261115" }).judged).toEqual([]); });
});

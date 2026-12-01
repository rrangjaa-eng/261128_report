import { afterEach, describe, expect, it } from "vitest";
import { creditLawMissing, creditLawState, creditLaws, creditMiss, setCreditLaw } from "./creditlaw";
import { checkAll, numbers, watchList } from "./lawwatch";
import type { ArticleResult } from "./lawcheck";

const art = (text: string): ArticleResult => ({ ok: true, status: 200, law: "", jo: 0, sub: 0, title: "", mst: "", effective: "20260101", text, hash: text, fetchedAt: "" });
afterEach(() => setCreditLaw(null));

describe("감면·공제 조문 대조", () => {
  it("모든 후보의 조문이 지켜보는 목록에 들어간다", () => {
    const ids = watchList(2026).flatMap((w) => w.credits.map((c) => c.id));
    expect(ids.sort()).toEqual(creditLaws(2026).map((c) => c.id).sort());
    expect(watchList(2026).find((w) => w.tag === "조세특례제한법 제29조의8")?.credits[0]?.won).toContain(4_000_000);
    expect(watchList(2025).find((w) => w.tag === "조세특례제한법 제29조의8")?.credits[0]?.won).toEqual([8_500_000, 14_500_000, 9_500_000, 15_500_000]);
  });
  it("계산에 쓰는 값이 조문 숫자에 없으면 그 값을 알린다", () => {
    const rnd = creditLaws(2026).find((c) => c.id === "rnd")!;
    expect(creditMiss(rnd, numbers("중소기업은 100분의 25를 공제한다"))).toBe("");
    expect(creditMiss(rnd, numbers("중소기업은 100분의 20을 공제한다"))).toBe("25%");
    const sme = creditLaws(2026).find((c) => c.id === "sme-special")!;
    expect(creditMiss(sme, numbers("100분의 5 100분의 10 100분의 15 100분의 20 100분의 30, 1억원, 1명당 500만원"))).toBe("");
  });
  it("대조를 켜지 않으면 null, 켜고 기록이 없으면 대조 전", () => {
    expect(creditLawState("rnd", 2026)).toBeNull();
    setCreditLaw(undefined);
    expect(creditLawState("rnd", 2026)).toMatchObject({ ok: false });
    expect(creditLawMissing(2026)).toBe(true);
  });
  it("전부 받으면 후보마다 맞음·값 다름이 갈린다", async () => {
    const r = await checkAll(2026, "20261201", undefined, async (ref) => art(ref.jo === 10 ? "100분의 20" : ref.jo === 24 ? "100분의 10" : "글"));
    setCreditLaw(r.store);
    expect(creditLawState("investment", 2026)).toMatchObject({ ok: true });
    expect(creditLawState("rnd", 2026)!.ok).toBe(false);
    expect(creditLawState("rnd", 2026)!.text).toContain("25%");
    expect(creditLawState("carry", 2026)).toMatchObject({ ok: true }); // 숫자를 쓰지 않는 후보는 받았는지만
    expect(creditLawState("investment", 2027)!.ok).toBe(false);          // 다른 해 값으로 대조한 것은 다시
    expect(creditLawMissing(2026)).toBe(false);
  });
});

describe("조문 대조와 판정", () => {
  it("대조하지 못한 후보는 「해당」이어도 「확인 필요」로 낮아져 계산에 스스로 들어가지 않는다", async () => {
    const { judgeCredits } = await import("./credits");
    const st = { year: 2026, months: 12, asOf: "20261231", revenue: 1e9 } as never;
    const ctx = { st, lines: [], answers: {}, computedTax: 10_000_000, prior: { carry: 1_000_000 } };
    expect(judgeCredits(ctx).results.find((r) => r.id === "carry")).toMatchObject({ verdict: "해당", inCalc: true });
    setCreditLaw(undefined);
    const r = judgeCredits(ctx).results.find((x) => x.id === "carry")!;
    expect(r).toMatchObject({ verdict: "확인 필요", inCalc: false });
    expect(r.checks.at(-1)).toMatchObject({ label: "조문 대조", ok: null });
  });
});

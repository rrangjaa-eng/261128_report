import { describe, it, expect } from "vitest";
import { applyPlan, dateProblem, inTurn, readFiles, revert, savedText, valuesPlan, storeBack } from "./valuesui";
import type { ValueItem } from "./values";

const v = (key: string, name: string, x: Partial<ValueItem> = {}) => ({ key, name, group: "fact", part: "credit", value: "", text: "", sys: "", eff: "", q: "", kind: "text", unit: "", need: false, ...x }) as ValueItem;
const vs = [v("cr_ceo", "대표 개인 신용점수"), v("pr_base", "과세표준", { kind: "number", unit: "원" }), v("dv_bigAmt", "큰 지출 금액", { kind: "number", unit: "원" })];
const model = (amount: number, payable: number) => ({ advice: { amount }, yearEnd: { payable } });

describe("저장했다는 한 줄", () => {
  it("권장 배당이나 더 낼 법인세가 달라지면 전후 금액을 말한다", () => {
    expect(savedText(model(100, 5) as never, model(40, 5) as never, "큰 지출", "있음", null)).toBe("저장했습니다. 권장 배당이 100원에서 40원으로 바뀌었습니다.");
    expect(savedText(model(100, 5000) as never, model(100, 3000) as never, "큰 지출", "있음", null)).toBe("저장했습니다. 더 낼 법인세가 5,000원에서 3,000원으로 바뀌었습니다.");
  });
  it("달라진 결과가 없으면 정한 값을, 금액이 비었으면 적을 것을 말한다", () => {
    expect(savedText(model(1, 1) as never, model(1, 1) as never, "대표 급여 변경", "", null)).toBe("저장했습니다. 대표 급여 변경: 비움");
    expect(savedText(model(1, 1) as never, model(1, 1) as never, "큰 지출", "있음", "큰 지출 금액")).toBe("저장했습니다. 큰 지출 금액을 적으면 다시 계산합니다.");
  });
});

describe("값 파일(CSV) 올리기", () => {
  const files = [{ name: "신용평가 (1).csv", text: "항목,값\n대표신용점수,900 이상\n" }, { name: "사원.csv", text: "" }];
  it("받은 파일 이름 뒤에 (1)이 붙어도 읽고, 못 쓰는 파일은 까닭을 말한다", () => {
    const got = readFiles(files, 2026);
    expect(got.files.map((f) => [f.name, f.used])).toEqual([["신용평가 (1).csv", true], ["사원.csv", false]]);
    expect(got.files[1]!.note).toMatch(/개인별 자료/);
  });
  it("지금과 다른 값만 전후로 보이고, 넣어야 바뀐다", () => {
    const got = readFiles(files, 2026), now = { cr_ceo: "800 미만", other: 1 } as Record<string, unknown>;
    const plan = valuesPlan(got, now, {}, vs);
    expect(plan).toEqual([{ key: "cr_ceo", name: "대표 개인 신용점수", now: "800 미만", next: "900 이상" }]);
    expect(now.cr_ceo).toBe("800 미만");
    applyPlan(got, now);
    expect(now).toEqual({ cr_ceo: "900 이상", other: 1 });
    expect(valuesPlan(got, now, {}, vs)).toEqual([]);
  });
  it("배당설정 파일의 최소 보유현금도 전후 표에 보인다", () => {
    const got = readFiles([{ name: "배당설정.csv", text: "항목,값\n최소보유현금,300000000\n" }], 2026);
    expect(got.store).toEqual({ minCash: 300000000 });
    expect(valuesPlan(got, {}, { minCash: 200000000 }, vs)).toEqual([{ key: "minCash", name: "최소 보유현금", now: "200,000,000", next: "300,000,000" }]);
  });
  it("되돌리기는 바뀐 값만 앞으로 돌린다", () => {
    const now: Record<string, unknown> = { cr_ceo: "900 이상", late: 3 };
    revert(now, { cr_ceo: "800 미만" }, ["cr_ceo", "pr_base"], { ...now });
    expect(now).toEqual({ cr_ceo: "800 미만", late: 3 });
  });
  it("그사이 다른 창에서 다시 고친 값은 되돌리기가 덮지 않는다", () => {
    const now: Record<string, unknown> = { cr_ceo: "1000 이상", pr_base: 5 };
    expect(revert(now, { cr_ceo: "800 미만" }, ["cr_ceo", "pr_base"], { cr_ceo: "900 이상", pr_base: 5 })).toBe(1);
    expect(now).toEqual({ cr_ceo: "1000 이상" });
    expect(revert(now, { cr_ceo: "800 미만" }, ["cr_ceo"], { cr_ceo: "900 이상" })).toBe(0);
  });
});

describe("답이 아닌 저장 값(최소 보유현금) 되돌리기", () => {
  it("그사이 다른 창에서 다시 고쳤으면 덮지 않는다", async () => {
    const at = (v: unknown) => async () => v;
    expect(await storeBack(at(300), { minCash: 300 }, { minCash: 200 })).toEqual({ minCash: 200 });
    expect(await storeBack(at(500), { minCash: 300 }, { minCash: 200 })).toEqual({});
    expect(await storeBack(at(undefined), { minCash: null }, { minCash: 200 })).toEqual({ minCash: 200 });
  });
});

describe("적은 값을 저장하는 때", () => {
  it("덜 적은 날짜와 연도를 적는 중의 날짜는 저장하지 않고, 비운 것은 저장한다", () => {
    expect(dateProblem("", true)).toContain("끝까지");
    expect(dateProblem("0002-03-25", false)).toContain("네 자리");
    expect(dateProblem("2028-03-25", false)).toBeNull();
    expect(dateProblem("", false)).toBeNull();
  });
  it("저장은 차례대로 하고, 하나가 실패해도 다음 것을 한다", async () => {
    const log: string[] = [], go = inTurn(), job = (n: string, ms: number, bad = false) => async () => { log.push(`${n} 시작`); await new Promise((r) => setTimeout(r, ms)); log.push(`${n} 끝`); if (bad) throw new Error(n); };
    const a = go(job("가", 20, true)).catch(() => {}), b = go(job("나", 0));
    await Promise.all([a, b]);
    expect(log).toEqual(["가 시작", "가 끝", "나 시작", "나 끝"]);
  });
});

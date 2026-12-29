// 「정한 값」 한 장(시안 승인 2026-12-28): 결산이 쓰는 값의 목록 하나를 화면·통합 찾기·값 파일이 함께 쓴다.
import { describe, it, expect } from "vitest";
import { answerScope, buildClosing, type ClosingAnswers } from "./build";
import { CREDIT_QUESTIONS } from "./credits";
import { closingDocs } from "./docs";
import { DIV_QUESTIONS } from "./divadvice";
import { PRIOR_FIELDS } from "./oldinput";
import { closingValues, findValues, oddValue, setValue, addHolder, dropHolder, valuesDiff, missingAmount } from "./values";
import { valuesHtml, valuesTools } from "./valuesview";
import type { Captures } from "../localstore";

const j = (da_date: string, no_acct: string, cd_acctit: string, nm_acctit: string, mn_bungae1: number, mn_bungae2: number) => ({ da_date, no_acct, cd_acctit, nm_acctit, mn_bungae1, mn_bungae2 });
const caps: Captures = { wehago_journal: { label: "분개장", parts: { a: { at: "x", rows: [
  j("20260105", "1", "10300", "보통예금", 500_000_000, 0), j("20260105", "1", "40100", "용역매출", 0, 500_000_000),
  j("20261120", "3", "10800", "외상매출금", 22_000_000, 0), j("20261120", "3", "40100", "용역매출", 0, 20_000_000), j("20261120", "3", "25500", "부가세예수금", 0, 2_000_000),
] } } }, wehago_opening: { label: "초기이월", parts: { bsflist_01: { at: "x", rows: [{ cd_acctit: "37500", nm_acctit: "이월이익잉여금", mn_amt: 100_000_000 }] } } } };
const A = { sh_0_name: "가", sh_0_share: 60, sh_1_name: "나", sh_1_share: 40, dv_big: "없음", pr_base: 90_000_000 } as ClosingAnswers;
const m = buildClosing(caps, A, "20261130")!;
const vs = closingValues(m, A as never), by = (k: string) => vs.find((v) => v.key === k)!;

describe("새 칸은 해마다 새로 물을지 꼭 정한다(1-6)", () => {
  it("정한 값의 모든 칸이 해별·이어 쓰는 것 가운데 하나로 적혀 있다", () => {
    const B = { ...A, dv_big: "있음", dv_retire: "있음", officerLoan: "예" } as unknown as ClosingAnswers;
    const keys = closingValues(buildClosing(caps, B, "20261130")!, B as never).map((v) => v.key);
    expect(keys.filter((k) => answerScope(k) === null)).toEqual([]);
    expect(Object.keys(CREDIT_QUESTIONS).filter((k) => answerScope(k) === null)).toEqual([]);
    expect(DIV_QUESTIONS.map((q) => q.key).filter((k) => answerScope(k) === null)).toEqual([]);
    expect(answerScope("새로만든칸")).toBeNull();
  });
});

describe("감면·공제의 「자동」", () => {
  // 고르기 전 이름이 고른 뒤 결과와 반대로 보여 안내까지 잘못 나간 일(2026-12-28): 저장된 상태가 아니라 골랐을 때의 결과를 적는다.
  it("무엇을 골라 두었든 자동을 고르면 되는 결과를 적는다", () => {
    const rs = m.credits.results.filter((x) => x.verdict !== "해당 없음" && (x.kind === "감면" || x.kind === "공제"));
    expect(rs.length).toBeGreaterThan(0);
    for (const r of rs) for (const mode of ["넣음", "안 넣음"]) {
      const B = { ...A, [`cu_${r.id}`]: mode } as unknown as ClosingAnswers, v = closingValues(buildClosing(caps, B, "20261130")!, B as never).find((x) => x.key === `cu_${r.id}`)!;
      const want = `자동(${r.inCalc ? "반영" : "제외"})`;
      expect([v.sys, v.options![0]]).toEqual([want, ["", want]]);
    }
  });
  it("고르는 글은 모두 화면 용어로 적는다(대손충당금 미설정·설정)", () => {
    expect(by("badDebtBook").options!.map(([, t]) => t)).toEqual(["미설정", "설정"]);
    expect(by("badDebtBook").sys).toBe("미설정");
  });
});

describe("값 목록", () => {
  it("예전 입력 칸이 하나도 빠지지 않고 한 번씩만 있다", () => {
    const keys = vs.map((v) => v.key);
    expect(new Set(keys).size).toBe(keys.length);
    for (const k of ["remainCost", "depAnnual", "depCar", "badDebtBook", "carryLoss", "pr_interim", "cashDividend", "bg_growth", "bg_raise", "bg_inflation", "prevRevenue", "founded", "industry", "region", "venture", "cr_ceo", "cr_delinq", "cr_tax", "cr_suit", "cr_exp", "cr_cert", "cr_audit", "cr_site",
      "cr_lastAgency", "cr_lastDate", "cr_lastYear", "cr_lastGrade", "cr_lastCR", "cr_lastDebt", "cr_lastEquity", "cr_lastBorrow", "cr_lastCurrent", "cr_lastOpm", "cr_lastIcr", "cr_lastRevenue", "cr_lastNote",
      ...DIV_QUESTIONS.map((q) => q.key).filter((k) => !["dv_bigAmt", "dv_bigDate", "dv_retireAmt"].includes(k)), ...PRIOR_FIELDS.map(([k]) => `pr_${k}`), ...["name", "share", "minor", "wage", "fin", "other"].map((k) => `sh_1_${k}`)]) expect(keys, k).toContain(k);
    for (const r of m.credits.results.filter((x) => x.verdict !== "해당 없음" && (x.kind === "감면" || x.kind === "공제"))) expect(keys).toContain(`cu_${r.id}`);
    for (const q of m.credits.questions) expect(keys, q.key).toContain(q.key);
  });
  it("서류의 줄이 가리키는 값은 모두 목록에 있다", () => {
    const C = { ...A, dv_big: "있음", dv_retire: "있음" } as unknown as ClosingAnswers, mc = buildClosing(caps, C, "20261130")!, vs = closingValues(mc, C as never), docs = closingDocs(mc, {});
    const use = Object.values(docs).flatMap((d) => [...d.panes.flatMap((x) => x.lines), ...d.more]).flatMap((l) => l.use ?? []);
    expect(use.length).toBeGreaterThan(8);
    // 권장 배당을 바꾸는 값은 그 줄에서 모두 갈 수 있다(정관 두 가지는 퇴직금·보수 한도에 쓴다)
    const div = docs.credit.panes.flatMap((x) => x.lines).find((l) => l.id === "cl-credit-surplus")!.use;
    expect(div).toEqual(DIV_QUESTIONS.filter((q) => q.group !== "정관").map((q) => q.key));
    for (const k of use) expect(vs.some((v) => v.key === k || v.set === k), k).toBe(true);
  });
  it("큰 지출의 시기가 지났으면 시기 칸이 확인할 것이 된다(2026-12-29 문제 분석 4-9)", () => {
    const B = { ...A, dv_big: "있음", dv_bigAmt: 1000, dv_bigDate: "2026-02-01" } as unknown as ClosingAnswers, mb = buildClosing(caps, B, "20261130")!;
    const at = (bigPast: string | null) => closingValues({ ...mb, advice: { ...mb.advice, bigPast } }, B as never).find((v) => v.key === "dv_bigDate")!;
    expect(at("2026-02-01").need).toBe(true); expect(at("2026-02-01").q).toContain("시기가 지났습니다");
    expect(at(null).need).toBe(false); expect(at(null).q).not.toContain("시기가 지났습니다");
  });
  it("있음을 고른 큰 지출은 금액과 시기 칸이 생기고, 비면 확인할 것이 된다", () => {
    const B = { ...A, dv_big: "있음" } as unknown as ClosingAnswers, w = closingValues(buildClosing(caps, B, "20261130")!, B as never);
    expect(w.map((v) => v.key)).toEqual(expect.arrayContaining(["dv_bigAmt", "dv_bigDate"]));
    expect(w.find((v) => v.key === "dv_bigAmt")!.need).toBe(true);
    expect(vs.map((v) => v.key)).not.toContain("dv_bigAmt");
    expect(by("dv_big").need).toBe(false);
    expect(by("dv_gift").need).toBe(true);
  });
  it("해당 없음이 아닌 후보는 종류와 상관없이 계산에 넣을지 정할 수 있다(받은 배당의 익금불산입)", () => {
    const got: Captures = { ...caps, wehago_journal: { label: "분개장", parts: { a: { at: "x", rows: [...(caps.wehago_journal!.parts.a!.rows as object[]), j("20260601", "9", "10300", "보통예금", 3_000_000, 0), j("20260601", "9", "90300", "배당금수익", 0, 3_000_000)] } } } } as never;
    const B = { ...A, "cu_dividend-in": "넣음", "ca_dividend-in": 900_000 } as unknown as ClosingAnswers, mc = buildClosing(got, B, "20261130")!, w = closingValues(mc, B as never), d = closingDocs(mc, {});
    expect(w.find((v) => v.key === "cu_dividend-in")?.text).toBe("반영");
    expect(d.credits.panes[0]!.lines.find((l) => l.id === "cl-credits-dividend-in")!.use).toEqual(["cu_dividend-in", "ca_dividend-in"]);
    expect(d.tax.panes[1]!.lines.find((l) => l.name === "익금불산입")!.use).toEqual(["cu_dividend-in", "ca_dividend-in"]);
  });
  it("비워 둔 현금배당에는 화면의 권장 배당과 같은 금액이 보인다(세율 선 최대 금액이 아니라)", () => {
    expect(by("cashDividend").sys).toBe("보류");   // 판단에 꼭 필요한 값이 비어 있다
    const B = { ...A, dv_wage: "없음", dv_gift: "없음", dv_retire: "없음" } as unknown as ClosingAnswers, mc = buildClosing(caps, B, "20261130", { forecast: null } as never)!;
    expect(closingValues(mc, B as never).find((v) => v.key === "cashDividend")!.sys).toBe(mc.advice.verdict === "보류" ? "보류" : `${mc.advice.amount.toLocaleString("en-US")}원`);
  });
  it("예전 입력 칸 밑에 있던 도움말이 질문에 남아 있다", () => {
    for (const q of DIV_QUESTIONS) if (q.hint && by(q.key)) expect(by(q.key).q, q.key).toContain(q.hint);
    for (const q of m.credits.questions) expect(by(q.key).q, q.key).toContain(q.affects.join(", "));
    expect(by("remainCost").q).toContain("99.8%");
    expect(by("carryLoss").q).toContain("13조");
  });
  it("비우면 쓰는 값을 보여 준다", () => {
    expect(by("remainCost").sys).toBe("실행가");
    expect(by("dv_meet").sys).not.toBe("");
    expect(by("cashDividend").sys).toMatch(/원$|^보류$/);
  });
  it("이름과 질문에서 찾는다(띄어쓰기 무시)", () => {
    expect(findValues(vs, "큰지출").map((v) => v.key)).toContain("dv_big");
    expect(findValues(vs, "지출 큰").map((v) => v.key)).toContain("dv_big");
    expect(findValues(vs, "장비 이전").map((v) => v.key)).toContain("dv_big");
    expect(findValues(vs, "")).toEqual([]);
  });
});

describe("지금 고를 목록에 없는 저장값(그만둔 사원 등)", () => {
  const at = (k: string, v: string) => { const B = { ...A, [k]: v } as unknown as ClosingAnswers; return closingValues(buildClosing(caps, B, "20261130")!, B as never).find((x) => x.key === k)!; };
  it("무엇이 저장돼 있는지 보이고 그 값이 골라져 있다", () => {
    const v = at("sh_0_wage", "9999");
    expect([v.value, v.text]).toEqual(["9999", "목록에 없음(9999)"]);
    expect(valuesHtml([v])).toContain('<option value="9999" selected>목록에 없음(9999)</option>');
  });
  it("고를 수 있는 값과 시스템 값에는 붙이지 않는다", () => {
    for (const [k, x] of [["sh_0_wage", "받지 않음"], ["sh_0_wage", "직접 입력"], ["sh_0_wage", ""], ["badDebtBook", "안 쌓음"], ["remainCost", "실행가"]] as const) expect(at(k, x).options!.map(([, t]) => t).join(), `${k} ${x}`).not.toContain("목록에 없음");
  });
});

describe("값 하나 바꾸기", () => {
  const run = (a: Record<string, unknown>, f: (x: Record<string, unknown>) => unknown) => { const x = { ...a }; f(x); return x; };
  it("그 칸만 바꾸고, 비우면 지운다", () => {
    expect(run(A as never, (x) => setValue(x, vs, "dv_big", "있음"))).toEqual({ ...A, dv_big: "있음" });
    expect(run(A as never, (x) => setValue(x, vs, "pr_base", ""))).not.toHaveProperty("pr_base");
    expect(run(A as never, (x) => setValue(x, vs, "pr_base", "1,234.5원"))).toMatchObject({ pr_base: 1234.5 });
  });
  it("숫자가 아니면 저장하지 않는다", () => {
    const x = { ...A } as Record<string, unknown>;
    expect(setValue(x, vs, "pr_base", "구천")).toBe(false);
    expect(x).toEqual(A);
  });
  it("주주는 다른 주주 줄을 건드리지 않고, 더하고 뺀다", () => {
    expect(run(A as never, (x) => setValue(x, vs, "sh_1_share", "35"))).toEqual({ ...A, sh_1_share: 35 });
    const more = run(A as never, (x) => addHolder(x, vs)), ids = Object.keys(more).filter((k) => k.startsWith("sh_") && !(k in A));
    expect(ids).toHaveLength(1);
    expect(run(A as never, (x) => dropHolder(x, vs, "0"))).toEqual({ sh_1_name: "나", sh_1_share: 40, dv_big: "없음", pr_base: 90_000_000 });
  });
  it("예전 글로 적은 주주를 고치면 칸 답으로 모두 옮겨 적는다", () => {
    const old = { shareholders: "가 / 60 / 아니오 / 5000 / 0\n나 / 40 / 예 / 0 / 0" } as ClosingAnswers, w = closingValues(buildClosing(caps, old, "20261130")!, old as never);
    const x = run(old as never, (y) => setValue(y, w, "sh_0_share", "50"));
    expect(x).toMatchObject({ sh_0_name: "가", sh_0_share: 50, sh_1_name: "나", sh_1_share: 40, sh_1_minor: "예" });
    expect(x).not.toHaveProperty("shareholders");
  });
  it("금액 칸이 비어 있으면 알려 준다", () => {
    expect(missingAmount({ dv_big: "있음" })).toBe("dv_bigAmt");
    expect(missingAmount({ dv_big: "있음", dv_bigAmt: 1, dv_retire: "있음" })).toBe("dv_retireAmt");
    expect(missingAmount(A as never)).toBeNull();
  });
});

describe("값 파일의 전과 후", () => {
  it("지금과 다른 값만 이름·지금·파일로 적는다", () => {
    const d = valuesDiff(A as never, { ...A, pr_base: 80_000_000, dv_big: "없음", cr_lastGrade: "BB+" } as never, vs);
    expect(d).toEqual([{ key: "pr_base", name: by("pr_base").name, now: "90,000,000원", next: "80,000,000원" }, { key: "cr_lastGrade", name: by("cr_lastGrade").name, now: "—", next: "BB+" }]);
  });
  it("목록에 없는 새 주주 줄도 이름을 붙인다", () => {
    const d = valuesDiff(A as never, { ...A, "sh_new-1_name": "다" } as never, vs);
    expect(d).toEqual([{ key: "sh_new-1_name", name: "주주 이름", now: "—", next: "다" }]);
  });
});

describe("화면", () => {
  const h = valuesTools() + valuesHtml(vs, {});
  expect(h).toMatch(/<tr class="val no-print" data-in="shareholders"/);   // 「주주 더하기」 줄은 종이에 없다
  it("값마다 고치는 칸이 하나 있고, 많은 묶음은 접힌 한 줄로 시작한다", () => {
    for (const v of vs) expect(h.split(`data-v="${v.key}"`).length - 1, v.key).toBe(1);
    expect(h).toMatch(/<tr[^>]*data-v="founded"[^>]* hidden/);
    expect(h).not.toMatch(/<tr[^>]*data-v="dv_big"[^>]* hidden/);
  });
  it("접힌 묶음은 단추로 편다", () => {
    expect(h).toMatch(/<tr class="kid[^>]*data-fold="credit"[^>]*><td><button type="button" class="fold-b" aria-expanded="false">/);
  });
  it("찾아온 값은 묶음을 펴고 표시한다", () => {
    const x = valuesHtml(vs, { hit: "founded" });
    expect(x).toMatch(/<tr class="[^"]*hit[^"]*" data-v="founded"(?![^>]* hidden)/);
  });
  it("파일 올리는 단추는 하나뿐이다", () => { expect(h.split("data-csv-open").length - 1).toBe(1); });
});

describe("있을 법하지 않은 값은 그 칸 옆에서 되묻는다(문제 분석 6-2)", () => {
  const odd = (k: string, v: string | number) => oddValue(k, String(v), 2026);
  it("음수·다른 단위·다른 해를 되묻는다", () => {
    expect(odd("carryLoss", -5_000_000)).toContain("음수");
    expect(odd("dv_netIncome", 350)).toContain("350원");
    expect(odd("bg_growth", 0.1)).toContain("0.1%");
    expect(odd("bg_g_1", 1000)).toContain("1,000%");
    expect(odd("dv_meet", "2026-03-31")).toContain("2027년");
    expect(odd("dv_pay", "2026-04-30")).toContain("2027년");
    expect(odd("sh_a_share", -50)).toContain("0%와 100%");
    expect(odd("sh_a_share", 150)).toContain("0%와 100%");
    expect(odd("bg_hm_1", 13)).toContain("1월부터 12월");
  });
  it("있을 만한 값·빈 칸·고르는 값은 묻지 않는다", () => {
    for (const [k, v] of [["carryLoss", 0], ["dv_netIncome", -30_000_000], ["bg_growth", -5], ["bg_raise", 3.5], ["bg_raise", 0.9], ["bg_inflation", 0.5], ["dv_meet", "2027-03-31"], ["dv_pay", "2027-04-30"], ["sh_a_share", 1], ["sh_a_other", -1_000_000], ["cr_lastOpm", -3.2], ["pr_heads", 21.5], ["dv_big", "있음"], ["carryLoss", ""]] as const) expect([k, odd(k, v)]).toEqual([k, ""]);
  });
  it("표에서 그 줄 옆에 보이고, 접힌 묶음에도 몇 개인지 적는다", () => {
    const B = { ...A, carryLoss: -5, sh_0_share: -50, bg_growth: 0.1 } as unknown as ClosingAnswers, b = buildClosing(caps, B, "20261130")!, xs = closingValues(b, B as never);
    expect(xs.filter((v) => v.odd).map((v) => v.key).sort()).toEqual(["bg_growth", "carryLoss", "sh_0_share"]);
    const h = valuesHtml(xs);
    expect(h).toMatch(/<tr class="val nd" data-v="carryLoss">.*?음수/s);
    expect(h).toMatch(/data-fold="budget".*?1개 확인해 주세요/s);
  });
});

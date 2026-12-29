import { afterEach, describe, expect, it } from "vitest";
import { creditLawMissing, creditLawState, creditLaws, creditMiss, creditNeedsConfirm, setCreditLaw } from "./creditlaw";
import { lawModel, renderLaw } from "./lawview";
import { setRuleState } from "./rules";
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
    const ctx = { st, lines: [], answers: {}, computedTax: 10_000_000, prior: { carry: 1_000_000 }, revenueYear: { amount: 1e9, detail: "장부 매출" } };
    expect(judgeCredits(ctx).results.find((r) => r.id === "carry")).toMatchObject({ verdict: "해당", inCalc: true });
    setCreditLaw(undefined);
    const r = judgeCredits(ctx).results.find((x) => x.id === "carry")!;
    expect(r).toMatchObject({ verdict: "확인 필요", inCalc: false });
    expect(r.checks.at(-1)).toMatchObject({ label: "조문 대조", ok: null });
  });
});

// 시행령까지 대조 + 「값 확인하고 저장」 근거(사용자 2026-12-02).
describe("시행령까지 대조와 확인 근거", () => {
  const deleg = (items: { law: string; title: string; text: string }[]) => async () =>
    ({ ok: true as const, items: items.map((a) => ({ ...a, jo: 0, sub: 0, effective: "20260918" })), none: [], cut: false, hash: items.map((a) => a.text).join("|") });
  const DECREE = "법 제29조의8제1항에서 정하는 금액: 수도권 1년차 400만원 2년차 900만원 3년차 1천만원, 청년 등 700만원 1천600만원 1천700만원; 수도권 밖 700만원 1천200만원 1천300만원, 청년 등 1천만원 1천900만원 2천만원";
  const run = (prev?: Parameters<typeof checkAll>[2], decree = DECREE) => checkAll(2026, "20261202", prev, async (ref) => art(ref.jo === 29 ? "법률 본문(금액은 대통령령으로)" : "글"),
    undefined, async (ref) => (ref.jo === 29 && ref.sub === 8 ? deleg([{ law: "조세특례제한법 시행령", title: "제26조의8", text: decree }])() : deleg([])()));

  it("법률에 없고 시행령에 있는 금액은 「있음」이고, 어느 조문에 있는지 보인다", async () => {
    const r = await run();
    setCreditLaw(r.store);
    const s = creditLawState("employment", 2026)!;
    expect(s.ok).toBe(true);
    expect(s.text).toContain("조세특례제한법 시행령 제26조의8");
    expect(s.text).toContain("4,000,000원");
    expect(r.store.items["조세특례제한법 제29조의8"]!.deleg).toEqual(["조세특례제한법 시행령 제26조의8"]);
  });
  it("시행령에도 없으면 확인 필요, 「값 확인하고 저장」에서 근거를 남기면 확인함(근거)·계산에 들어감", async () => {
    const { setRuleState } = await import("./rules");
    const r = await run(undefined, "법 제29조의8 다른 글");
    setCreditLaw(r.store);
    const s = creditLawState("employment", 2026)!;
    expect(s.ok).toBe(false);
    expect(s.text).toContain("법률·시행령·시행규칙 어디에도");
    expect(s.text).toContain("값 확인하고 저장");
    setRuleState({ "2026": { "credit:employment": { value: true, by: "세무사", src: "○○세무회계", who: "담당 세무사", effective: "", at: "20261202", memo: "별표 금액 같음" } } });
    const t = creditLawState("employment", 2026)!;
    expect(t).toMatchObject({ ok: true, confirmed: true });
    expect(t.text).toContain("세무사 확인 · 2026-12-02 · ○○세무회계(담당 세무사) · 메모: 별표 금액 같음");
    setRuleState();
  });
  it("확인 뒤 조문이 바뀌면 다시 확인 필요", async () => {
    const { setRuleState } = await import("./rules");
    const first = await run(undefined, "법 제29조의8 다른 글");
    const r = await checkAll(2026, "20261210", first.store, async (ref) => art(ref.jo === 29 ? "바뀐 법률 본문" : "글"), undefined, deleg([]));
    setCreditLaw(r.store);
    setRuleState({ "2026": { "credit:employment": { value: true, by: "세무사", src: "곳", who: "사람", effective: "", at: "20261205" } } });
    expect(creditLawState("employment", 2026)!.ok).toBe(false);
    setRuleState();
  });
  it("옛 기록(시행령 해시 없음)은 처음 시행령을 받아도 「개정됨」이 아니고, 시행령을 아직 안 봤으면 스스로 다시 확인", async () => {
    const r = await checkAll(2026, "20261201", undefined, async () => art("글"));
    for (const it of Object.values(r.store.items)) { delete it.deleg; delete it.dhash; }
    setCreditLaw(r.store);
    expect(creditLawMissing(2026)).toBe(true);
    const r2 = await checkAll(2026, "20261202", r.store, async () => art("글"), undefined, deleg([{ law: "조세특례제한법 시행령", title: "제1조", text: "새 글" }]));
    expect(r2.rows.every((x) => x.state === "같음")).toBe(true);
    const r3 = await checkAll(2026, "20261203", r2.store, async () => art("글"), undefined, deleg([{ law: "조세특례제한법 시행령", title: "제1조", text: "바뀐 시행령" }]));
    expect(r3.rows.every((x) => x.state === "개정됨")).toBe(true);
  });
  it("시행령을 못 받으면 그 조문은 실패(다음에 다시)", async () => {
    const r = await checkAll(2026, "20261202", undefined, async () => art("글"), undefined, async () => ({ ok: false, reason: "막힘" }));
    expect(r.rows[0]!.state).toBe("실패");
    expect(r.rows[0]!.note).toContain("시행령·시행규칙을 받지 못함: 막힘");
    expect(r.store.last).toBeUndefined();
  });
});

// 적용기한(일몰): 조문 글의 「YYYY년 12월 31일 이전에 끝나는 과세연도까지」를 읽어, 그 해가 지난 결산 해에는 스스로 넣지 않는다(코덱스 검토, 몇 년 뒤에도 맞게).
it("적용기한 문구 읽기", async () => {
  const { sunsetYear } = await import("./lawwatch");
  expect(sunsetYear("2027년 12월 31일 이전에 끝나는 과세연도까지 … 2025년 12월 31일 이전에 끝나는 과세연도까지")).toBe(2027);
  expect(sunsetYear("2028년 12월 31일이 속하는 과세연도까지")).toBe(2028);
  expect(sunsetYear("2027년 12월 31일 이전에 창업한")).toBeNull();
  const { lastDayYear } = await import("./lawwatch");
  expect(lastDayYear("2024년 12월 31일 이전에 창업한 … 2027년 12월 31일 이전에 창업한")).toBe(2027);
  expect(lastDayYear("2028년 12월 31일까지 지급하는 경우")).toBe(2028);
  expect(lastDayYear("2026년 12월 31일(제2호는 2029년 12월 31일)까지 발생한")).toBe(2029);
  expect(lastDayYear("2023년 12월 31일이 속하는 과세연도의 임금")).toBeNull();
});
describe("「…까지 지급」·「…이전에 창업」 꼴 기한과 못 읽은 기한(문제 분석 1-13)", () => {
  const at = async (year: number, text: string) => { setCreditLaw((await checkAll(year, `${year}0110`, undefined, async () => art(text))).store); return (id: string) => creditLawState(id, year)!; };
  it("기한이 지난 결산 해는 확인 필요, 기한 안이면 그대로", async () => {
    const T = "2027년 12월 31일까지 경영성과급을 지급하는 경우";
    expect((await at(2027, T))("profit-share").ok).toBe(true);
    const s = (await at(2028, T))("profit-share");
    expect(s.ok).toBe(false);
    expect(s.text).toContain("2027년 12월 31일");
  });
  it("기한이 있는 혜택인데 조문에서 못 읽으면 「적용기한을 읽지 못함」이라 적고, 기한이 없는 혜택에는 적지 않는다", async () => {
    const s = await at(2027, "글");
    expect(s("profit-share").text).toContain("적용기한을 조문에서 읽지 못했습니다");
    expect(s("carry").text).not.toContain("적용기한");
    const t = await at(2030, "2029년 12월 31일까지 국가전략기술사업화시설에 투자하는 경우 100분의 10");
    expect(t("investment").text).not.toContain("적용기한");   // 일반 투자에는 기한이 없다
  });
});
describe.each([2027, 2028, 2030])("%i년 결산의 적용기한", (year) => {
  const SME7 = "100분의 5 100분의 10 100분의 15 100분의 20 100분의 30, 1억원, 1명당 500만원. 2027년 12월 31일 이전에 끝나는 과세연도까지 감면한다.";
  const run = () => checkAll(year, `${year}0110`, undefined, async (ref) => art(ref.jo === 7 && !ref.sub ? SME7 : "글"));
  it("기한 안이면 그대로, 지났으면 확인 필요(기한 해를 알림)", async () => {
    setCreditLaw((await run()).store);
    const s = creditLawState("sme-special", year)!;
    if (year <= 2027) expect(s.ok).toBe(true);
    else { expect(s.ok).toBe(false); expect(s.text).toContain("2027년"); }
  });
  it("기한 문구가 없는 조문은 기한을 따지지 않는다", async () => {
    setCreditLaw((await run()).store);
    expect(creditLawState("investment", year)!.text).not.toContain("적용기한");
  });
});

describe("법령 대조를 해마다 따로 남긴다(연도 넘어갈 때 점검 17)", () => {
  // 통합고용 1명당 금액은 늘어난 해마다 다르다: 2026년·2027년 값이 모두 든 조문 글.
  const hire = (y: number) => creditLaws(y).find((c) => c.id === "employment")!.won;
  const both = [...new Set([...hire(2026), ...hire(2027)])].map((v) => `${v.toLocaleString("ko-KR")}원`).join(", ");
  const fetch = async (ref: { jo: number }) => art(ref.jo === 29 ? both : "글");
  for (const [py, cy] of [[2026, 2027], [2028, 2029]] as const) {
    it(`${cy}년 1월 대조가 ${py}년 대조를 지우지 않는다(두 해를 한 번에)`, async () => {
      const dec = await checkAll(py, `${py}1210`, undefined, fetch);
      const jan = await checkAll([py, cy], `${cy}0105`, dec.store, fetch);
      setCreditLaw(jan.store);
      expect(creditLawState("employment", py)).toMatchObject({ ok: true });
      expect(creditLawState("employment", cy)).toMatchObject({ ok: true });
      expect(creditLawMissing(py)).toBe(false);
    });
    it(`${cy}년만 대조해도 ${py}년 기록은 남는다`, async () => {
      const dec = await checkAll(py, `${py}1210`, undefined, fetch);
      const jan = await checkAll(cy, `${cy}0105`, dec.store, fetch);
      setCreditLaw(jan.store);
      expect(creditLawState("employment", py)).toMatchObject({ ok: true });
    });
  }
  it("기록은 최근 세 해만 둔다", async () => {
    let s = (await checkAll(2026, "20261210", undefined, fetch)).store;
    for (const y of [2027, 2028, 2029]) s = (await checkAll(y, `${y}0105`, s, fetch)).store;
    expect(Object.keys(s.byYear ?? {}).sort()).toEqual(["2027", "2028", "2029"]);
  });
});

describe("세법 기준 알림·조문 확인도 해마다(연도 넘어갈 때 점검 17)", () => {
  it("두 해의 알림을 함께 넣으면 해마다 제 것을 본다", async () => {
    const { setRuleState, rule } = await import("./rules");
    setRuleState({}, [{ 법인세율: { year: 2026, since: "20261201", why: "가", cause: "조문 바뀜" } }, { 법인세율: { year: 2027, since: "20270105", why: "나", cause: "조문 바뀜" } }]);
    expect(rule("법인세율", 2026).note).toContain("가");
    expect(rule("법인세율", 2027).note).toContain("나");
    setRuleState();
  });
});

// 검토 지적(2026-12-29): 창업·벤처 감면의 기한은 「창업한 날」의 기한이지 감면을 받는 해의 기한이 아니다.
describe("창업·벤처 감면의 기한은 창업한 해와 견준다", () => {
  const T = "2027년 12월 31일 이전에 창업한 중소기업 100분의 50 100분의 100 100분의 75";
  const at = async (year: number, id: string, founded?: number) => { setCreditLaw((await checkAll(year, `${year}0110`, undefined, async () => art(T))).store); return creditLawState(id, year, founded)!; };
  it.each([2028, 2030])("%i년 결산에서도 2027년까지 창업한 회사는 그대로", async (y) => {
    expect((await at(y, "startup", 2026)).ok).toBe(true);
    expect((await at(y, "startup", 2028)).ok).toBe(false);
    expect((await at(y, "startup", 2028)).text).toContain("2028년에 설립");
  });
  it("벤처 확인을 기한 뒤에 받았을 수 있으면 확인 필요", async () => {
    expect((await at(2028, "venture", 2024)).ok).toBe(true);    // 늦어도 2027년에 확인받음
    const s = await at(2030, "venture", 2026);                    // 2029년까지 확인받을 수 있음
    expect(s.ok).toBe(false);
    expect(s.text).toContain("벤처기업 확인");
  });
  it("설립 해를 모르면 지났다고 하지 않고 기한만 알린다", async () => {
    const s = await at(2030, "startup");
    expect(s.ok).toBe(true);
    expect(s.text).toContain("2027년 12월 31일");
  });
});

// 다시 검토 지적(2026-12-29): 기한이 지나 멈춘 감면·공제는 「값 확인하고 저장」에서 확인하라고 적으면서 그 칸에 없었다. 설립한 해도 몰라 창업·벤처는 아예 표시되지 않았다.
describe("기한이 지난 감면·공제도 확인하는 칸에 있다", () => {
  const T = "2027년 12월 31일까지 경영성과급을 지급하는 경우";
  it("확인하는 칸·확인할 수에 들고, 확인하면 빠진다", async () => {
    const { store } = await checkAll(2028, "20280110", undefined, async () => art(T));
    setCreditLaw(store);
    const m = lawModel(2028, store), c = m.credits.find((x) => x.id === "profit-share")!;
    expect(c).toMatchObject({ ok: false, ended: true });
    expect(renderLaw(m)).toContain('data-rk="credit:profit-share"');
    expect(creditNeedsConfirm(2028)).toBe(m.credits.filter((x) => !x.ok && (x.missing || x.ended)).length);
    const n = creditNeedsConfirm(2028);
    setRuleState({ "2028": { "credit:profit-share": { value: true, by: "세무사", src: "곳", who: "사람", effective: "", at: "20280111" } } });
    expect(creditNeedsConfirm(2028)).toBe(n - 1);
    setRuleState();
  });
  it("창업 감면은 설립한 해를 알면 확인하는 칸에 든다", async () => {
    const { store } = await checkAll(2028, "20280110", undefined, async () => art("2027년 12월 31일 이전에 창업한 중소기업 100분의 50 100분의 75 100분의 100 100분의 25 100분의 30"));
    setCreditLaw(store);
    const id = creditLaws(2028).find((c) => c.from === "창업")!.id;
    // 기준표 한 줄로 보이는 통합고용도 기한이 지났으면 여기서 센다(고친 부분 검토 2026-12-29).
    const past = structuredClone(store) as typeof store;
    for (const its of [past.items, ...Object.values(past.byYear ?? {})]) for (const it of Object.values(its)) (it as { until?: number }).until = 2027;
    const hire = (m: ReturnType<typeof lawModel>) => [m.rows.filter((r) => r.key === "통합고용공제액" && r.status === "확인 필요").length, m.credits.filter((c) => c.id === "employment" && c.ended).length];
    expect(hire(lawModel(2028, store))).toEqual([1, 0]);
    setCreditLaw(past);
    expect(hire(lawModel(2028, past))).toEqual([1, 0]);   // 표 한 줄에서 이미 묻는다
    setRuleState(null, null, { 통합고용공제액: { year: 2028, at: "20280110", where: "조문", effective: "20280101" } });
    expect(hire(lawModel(2028, past))).toEqual([0, 1]);   // 표는 맞는데 기한이 지났으면 여기서 묻는다
    expect(creditNeedsConfirm(2028)).toBe(lawModel(2028, past).credits.filter((c) => !c.ok && (c.missing || c.ended)).length);
    // 표 금액을 직접 확인한 것도 기한을 확인한 것은 아니다(마지막 부분 검토 2026-12-29).
    const seen = { value: null, by: "세무사" as const, src: "곳", who: "담당", effective: "", at: "20280111" };
    setRuleState({ "2028": { 통합고용공제액: seen } });
    expect(hire(lawModel(2028, past))).toEqual([0, 1]);
    expect(creditLawState("employment", 2028)!.ok).toBe(false);
    setRuleState({ "2028": { 통합고용공제액: seen, "credit:employment": { ...seen, value: true } } });
    expect(hire(lawModel(2028, past))).toEqual([0, 0]);
    setRuleState();
    // 과세연도로 적힌 기한도 창업은 결산하는 해가 아니라 설립한 해로 본다.
    expect(creditLawState("startup", 2028, 2020)!.ended).toBeFalsy();
    setCreditLaw(store);
    const of = (foundedYear: number | null) => lawModel(2028, store, undefined, { foundedYear }).credits.find((c) => c.id === id)!;
    expect(of(2028)).toMatchObject({ ok: false, ended: true });
    expect(of(2020).ended).toBe(false);
    expect(creditNeedsConfirm(2028, 2028)).toBeGreaterThan(creditNeedsConfirm(2028, 2020));
  });
});

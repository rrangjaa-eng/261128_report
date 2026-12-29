import { describe, it, expect, afterEach } from "vitest";
import { korAmount, numbers, valueInText, watchList, checkAll, flagsOf, watchDue, type WatchStore } from "./lawwatch";
import { rule, setRuleState, parseRule, showRule, ruleKind, RULE_KEYS } from "./rules";
import { confirmRules, loadRuleState } from "./ui";
import { lawModel, renderLaw } from "./lawview";
import { memoryBackend } from "../localstore";
import type { ArticleRef, ArticleResult } from "./lawcheck";

afterEach(() => setRuleState());

const art = (ref: ArticleRef, text: string, hash = text): ArticleResult =>
  ({ ok: true, status: 200, law: ref.law, jo: ref.jo, sub: ref.sub ?? 0, title: "", mst: "1", effective: "20260101", text, hash, fetchedAt: "" });
/** 모든 조문에 "지금 값이 다 있는" 글을 돌려주는 가짜. */
const TEXTS: Record<string, string> = {
  "법인세법 제63조": "중간예납세액이 50만원 미만인 내국법인은 중간예납세액을 납부할 의무가 없다",
  "법인세법 제55조": "2억원 이하 100분의 10, 2억원 초과 200억원 이하 100분의 20, 200억원 초과 3천억원 이하 100분의 22, 3천억원 초과 100분의 25",
  "조세특례제한법 제132조": "100분의 7, 100억원 이하 100분의 10, 100억원 초과 1천억원 이하 100분의 12, 1천억원 초과 100분의 17",
  "법인세법 시행령 제61조": "100분의 1",
  "법인세법 제25조": "3천600만원, 1천200만원, 100억원 이하 1만분의 30, 500억원 이하 1만분의 20, 1만분의 3",
  "법인세법 시행규칙 제43조": "연간 1,000분의 46",
  "소득세법 제14조": "2천만원",
  "소득세법 제129조": "나. 그 밖의 배당소득에 대해서는 100분의 14 3. 원천징수대상 사업소득에 대해서는 100분의 3 다. 그 밖의 기타소득에 대해서는 100분의 20",
  "소득세법 시행령 제87조": "지급받은 금액의 100분의 60",
  "소득세법 제17조": "해당 과세기간의 총수입금액에 그 배당소득의 100분의 10에 해당하는 금액을 더한 금액",
  "소득세법 제55조": "1,400만원 이하 6퍼센트, 5,000만원 15퍼센트, 8,800만원 24퍼센트, 1억5천만원 35퍼센트, 3억원 38퍼센트, 5억원 40퍼센트, 10억원 42퍼센트, 45퍼센트",
  "소득세법 제50조": "1명당 연 150만원",
  "국민건강보험법 시행령 제44조": "1만분의 719",
  "노인장기요양보험법 시행령 제4조": "1만분의 94.48",
  "국민건강보험법 시행령 제41조": "연간 2,000만원",
  "상법 제458조": "이익배당액의 10분의 1 이상",
  "소득세법 제47조": "500만원 이하 100분의 70, 1천500만원 이하 350만원 + 100분의 40, 4천500만원 이하 750만원 + 100분의 15, 1억원 이하 1천200만원 + 100분의 5, 1억원 초과 1천475만원 + 100분의 2, 2천만원을 초과하면 2천만원",
  "소득세법 제59조": "130만원 이하 100분의 55, 130만원 초과 71만5천원 + 100분의 30, 3천300만원 이하 74만원, 7천만원 이하 1천분의 8 66만원, 1억2천만원 이하 2분의 1 50만원, 20만원",
  "법인세법 제27조의2": "감가상각비가 800만원을 초과하는 경우, 1천500만원",
  "법인세법 제13조": "100분의 80",
  "농어촌특별세법 제5조": "감면세액의 100분의 20",
  "조세특례제한법 제29조의8": "400만원, 900만원, 1천만원, 700만원, 1천600만원, 1천700만원, 1천200만원, 1천300만원, 1천900만원, 2천만원",
};
const good = async (ref: ArticleRef) => {
  const tag = `${ref.law} 제${ref.jo}조${ref.sub ? "의" + ref.sub : ""}`;
  return art(ref, TEXTS[tag] ?? "표");
};

describe("조문 속 숫자 읽기", () => {
  it("한글 금액", () => {
    expect(korAmount("1천450만원")).toBe(14_500_000);
    expect(korAmount("3천600만원")).toBe(36_000_000);
    expect(korAmount("2억원")).toBe(200_000_000);
    expect(korAmount("1,400만원")).toBe(14_000_000);
    expect(korAmount("1억5천만원")).toBe(150_000_000);
    expect(korAmount("1.5억 원")).toBe(150_000_000);
    for (const [x, n] of [["1천5백만원", 15_000_000], ["2천5백3십만 원", 25_300_000], ["천만원", 10_000_000], ["3십억원", 3_000_000_000], ["800만원", 8_000_000], ["5백원", 500], ["천백원", 1_100]] as const) expect([x, korAmount(x)]).toEqual([x, n]);
  });
  it("금액과 비율을 모은다", () => {
    const n = numbers("연 3천600만원, 1,500,000원, 100분의 7, 1만분의 719, 10분의 1, 15퍼센트");
    expect(n.won).toEqual([1_500_000, 36_000_000]);
    expect(n.ratio).toEqual([0.07, 0.0719, 0.1, 0.15]);
  });
  it("장기요양은 조문의 소득 대비 요율과 견준다", () => {
    expect(valueInText("장기요양보험료비율", 0.1314, numbers("1만분의 94.48"), 2026)).toBe(true);
    expect(valueInText("장기요양보험료비율", 0.1295, numbers("1만분의 94.48"), 2026)).toBe(false);
  });
  it("표와 어림 비율은 숫자 대조를 하지 않는다", () => {
    expect(valueInText("근로소득공제", true, numbers(""), 2026)).toBe(true);
    expect(valueInText("지방소득세비율", 0.1, numbers(""), 2026)).toBe(true);
  });
});

describe("전부 확인", () => {
  it("기준 표의 모든 값이 어느 조문엔가 묶인다", () => {
    expect(watchList().flatMap((w) => w.keys).sort()).toEqual([...RULE_KEYS].sort());
  });
  it("값이 다 있으면 알림 없음, 전부 받은 날을 남긴다", async () => {
    const { store, rows } = await checkAll(2026, "20261201", undefined, good);
    expect(rows.filter((r) => r.state !== "처음 받음")).toEqual([]);
    expect(Object.values(store.items).flatMap((i) => Object.keys(i.miss))).toEqual([]);
    expect(store.last).toBe("20261201");
    expect(flagsOf(store, 2026)).toEqual({});
  });
  it("하나라도 못 받으면 받은 날을 남기지 않고 이유를 남긴다", async () => {
    const { store, rows } = await checkAll(2026, "20261201", undefined, async (ref) => (ref.law === "상법" ? { ok: false, reason: "LAW_OC 없음" } : good(ref)));
    expect(store.last).toBeUndefined();
    expect(store.lastTry?.fails).toEqual(["상법 제458조: LAW_OC 없음"]);
    expect(rows.find((r) => r.tag === "상법 제458조")?.state).toBe("실패");
    expect(watchDue(store, "20261201", 2026, true)).toBe(false); // 오늘은 이미 해 봄
    expect(watchDue(store, "20261202", 2026, true)).toBe(true);  // 다음 날 다시
  });
  it("글이 바뀌면 그 조문을 쓰는 값이 확인 필요가 되고, 확인하면 풀린다", async () => {
    const first = await checkAll(2026, "20261201", undefined, good);
    const second = await checkAll(2026, "20270105", first.store, async (ref) => (ref.law === "법인세법" && ref.jo === 55 ? art(ref, TEXTS["법인세법 제55조"]! + " (개정)") : good(ref)));
    expect(second.rows.find((r) => r.tag === "법인세법 제55조")?.state).toBe("개정됨");
    setRuleState({}, flagsOf(second.store, 2026));
    expect(rule("법인세율", 2026).status).toBe("확인 필요");
    const c = { value: rule("법인세율", 2026).value, by: "세무사" as const, src: "세무사", who: "나", effective: "", at: "20270106" };
    setRuleState({ "2026": { 법인세율: c } }, flagsOf(second.store, 2026));
    expect(rule("법인세율", 2026).status).toBe("세무사 확인");
  });
  it("한 번 확인한 값은 조문 글이 그대로면 뒤에 새 「안 보임」이 나와도 유지, 글이 바뀌면 다시 확인 필요(사용자 2026-12-04)", async () => {
    const bad = async (ref: ArticleRef) => (ref.law === "조세특례제한법" && ref.jo === 29 && ref.sub === 8 ? art(ref, "200만원, 900만원, 1천300만원") : good(ref));
    const c = { value: true, by: "자료" as const, src: "법령정보", who: "본인", effective: "", at: "20261202" };
    const later = await checkAll(2026, "20261203", undefined, bad);   // 확인한 다음 날 처음 대조해 「안 보임」
    setRuleState({ "2026": { 통합고용공제액: c } }, flagsOf(later.store, 2026));
    expect(rule("통합고용공제액", 2026).status).toBe("자료확인");
    const again = await checkAll(2026, "20261210", later.store, bad);  // 글 그대로 다시 받음
    setRuleState({ "2026": { 통합고용공제액: c } }, flagsOf(again.store, 2026));
    expect(rule("통합고용공제액", 2026).status).toBe("자료확인");
    const changed = await checkAll(2026, "20261215", again.store, async (ref) => (ref.law === "조세특례제한법" && ref.jo === 29 && ref.sub === 8 ? art(ref, "200만원, 900만원, 1천300만원 (개정)") : good(ref)));
    setRuleState({ "2026": { 통합고용공제액: c } }, flagsOf(changed.store, 2026));
    expect(rule("통합고용공제액", 2026).status).toBe("확인 필요");
  });
  it("값이 조문에 안 보이면 확인 필요", async () => {
    const { store } = await checkAll(2026, "20261201", undefined, async (ref) => (ref.jo === 129 ? art(ref, "100분의 15") : good(ref)));
    setRuleState({}, flagsOf(store, 2026));
    expect(rule("배당원천세율", 2026).status).toBe("확인 필요");
    expect(rule("배당원천세율", 2026).note).toMatch(/조문에 안 보임/);
  });
});

describe("스스로 확인할 때", () => {
  const done: WatchStore = { items: {}, last: "20261201", lastYear: 2026, lastTry: { day: "20261201", year: 2026, got: 1, total: 1, fails: [] } };
  it("1월·7월에 이번 달 아직 안 받았으면", () => {
    expect(watchDue(done, "20270102", 2026, false)).toBe(true);
    expect(watchDue({ ...done, last: "20270102", lastTry: { ...done.lastTry!, day: "20270102" } }, "20270115", 2026, false)).toBe(false);
    expect(watchDue(done, "20270215", 2026, false)).toBe(false);
  });
  it("결산 해 값이 비었는데 그 해로 받은 적이 없으면", () => {
    expect(watchDue(undefined, "20261201", 2026, true)).toBe(true);
    expect(watchDue(done, "20261215", 2026, true)).toBe(false);
    expect(watchDue(done, "20271215", 2027, true)).toBe(true);
  });
});

describe("화면에서 확인한 값", () => {
  it("값 글을 읽고 다시 보인다", () => {
    expect(parseRule("최저한세율", "8%")).toBe(0.08);
    expect(parseRule("최저한세율", "0.08")).toBeNull();
    expect(parseRule("금융소득기준", "25,000,000원")).toBe(25_000_000);
    const b = parseRule("법인세율", "200,000,000원까지 10% / 그 위 21%") as [number, number][];
    expect(b).toEqual([[200_000_000, 0.1], [Infinity, 0.21]]);
    expect(parseRule("법인세율", "200,000,000원까지 10%")).toBeNull();
    for (const k of RULE_KEYS) if (ruleKind(k) !== "표") expect(parseRule(k, showRule(k, rule(k, 2026).value))).toEqual(rule(k, 2026).value);
  });
  it.each([2027, 2030])("저장된 확인 값을 못 읽으면 덮어쓰지 않는다(%i)", async (y) => {
    const b = memoryBackend();
    const meta = { by: "세무사" as const, src: "세무회계", who: "나", effective: "", at: `${y}0105` };
    await confirmRules(b, y, [["최저한세율", "8%"]], meta);
    const before = JSON.stringify(await b.get("closing-rules"));
    let sets = 0;
    const broken = { ...b, get: async () => { throw new Error("읽기 실패"); }, set: async (k: string, v: unknown) => { sets++; return b.set(k, v); } };
    expect(await confirmRules(broken, y, [["근로소득공제", null]], meta)).toMatchObject({ ok: false });
    expect(sets).toBe(0);
    expect(JSON.stringify(await b.get("closing-rules"))).toBe(before);
  });
  it("저장한 값이 계산에 쓰이고(코드 수정 없이), 누구에게 확인했는지 구분한다", async () => {
    const b = memoryBackend();
    expect(rule("최저한세율", 2026).status).toBe("확인 필요");
    const meta = { by: "세무사" as const, src: "세무회계", who: "나", effective: "", at: "20261201" };
    expect(await confirmRules(b, 2026, [["최저한세율", "8%"]], { ...meta, src: "" })).toMatchObject({ ok: false });
    expect(await confirmRules(b, 2026, [["최저한세율", "8"]], meta)).toMatchObject({ ok: false });
    expect(await confirmRules(b, 2026, [["최저한세율", "8%"], ["근로소득공제", null]], meta)).toEqual({ ok: true, n: 2 });
    await confirmRules(b, 2026, [["법인세율", "200,000,000원까지 10% / 그 위 21%"]], { ...meta, by: "자료" });
    // 저장소를 거치면 무한대가 null 이 된다(JSON).
    const saved = JSON.parse(JSON.stringify(await b.get("closing-rules")));
    await b.set("closing-rules", saved);
    await loadRuleState(b);
    expect(rule("최저한세율", 2026)).toMatchObject({ value: 0.08, status: "세무사 확인" });
    expect(rule("법인세율", 2026).status).toBe("자료확인");
    expect(rule<[number, number][]>("법인세율", 2026).value.at(-1)).toEqual([Infinity, 0.21]);
    expect(rule("최저한세율", 2027)).toMatchObject({ value: 0.07, status: "자료확인" }); // 다른 해에는 번지지 않음
  });
  it("화면: 확인 필요 개수와 못 받은 이유", async () => {
    const { store, rows } = await checkAll(2026, "20261201", undefined, async (ref) => (ref.law === "상법" ? { ok: false, reason: "LAW_OC 없음" } : good(ref)));
    const m = lawModel(2026, store, rows);
    expect(m.needs).toBe(m.rows.filter((r) => r.status === "확인 필요").length);
    const html = renderLaw(m);
    expect(html).toContain("지금 전부 확인");
    expect(html).toContain("상법 제458조: LAW_OC 없음");
    expect(html).toContain(`가운데 ${m.needs}개를 확인해야 합니다`);
  });
});

// 2026년인데 2025년 값을 빌려 쓰던 것(사용자 2026-12-02): 결산 해로 받은 최신 조문에 같은 값이 있으면 그해 값으로 확인.
describe("최신 조문으로 그해 값 확인", () => {
  it("코드에 2026년 값이 없어도 2026년으로 받은 조문(시행령 포함)에 같은 값이 있으면 자료확인, 찾은 곳을 적는다", async () => {
    const { proofsOf } = await import("./lawwatch");
    expect(rule("인정이자율", 2026).status).toBe("확인 필요");
    const r = await checkAll(2026, "20261202", undefined, good, undefined, async (ref) => ({ ok: true, none: [], cut: false, hash: "d",
      items: ref.law === "지방세법" ? [{ law: "지방세법 시행령", jo: 1, sub: 0, title: "제1조", effective: "20260101", text: "법 제103조의20 1천분의 10 1천분의 20 1천분의 22 1천분의 25" }] : [] }));
    setRuleState({}, flagsOf(r.store, 2026), proofsOf(r.store, 2026));
    const x = rule("인정이자율", 2026);
    expect(x.status).toBe("자료확인");
    expect(x.note).toContain("2026년 값");
    expect(x.note).toContain("법인세법 시행규칙 제43조");
    // 법인지방소득세 비율(어림 10%)은 그해 법인세율 × 10% 구간이 시행령에 모두 있을 때만
    expect(rule("지방소득세비율", 2026)).toMatchObject({ status: "자료확인" });
    expect(rule("지방소득세비율", 2026).note).toContain("지방세법 시행령 제1조");
    // 다른 해에는 쓰지 않는다
    expect(rule("인정이자율", 2027).status).toBe("확인 필요");
  });
  it("최신 조문에 값이 없으면 그대로 확인 필요", async () => {
    const { proofsOf } = await import("./lawwatch");
    const r = await checkAll(2026, "20261202", undefined, async (ref) => art(ref, ref.jo === 43 ? "연간 1,000분의 45" : TEXTS[`${ref.law} 제${ref.jo}조${ref.sub ? "의" + ref.sub : ""}`] ?? "표"));
    setRuleState({}, flagsOf(r.store, 2026), proofsOf(r.store, 2026));
    expect(rule("인정이자율", 2026).status).toBe("확인 필요");
  });
  it("「값 확인하고 저장」은 메모와 감면·공제 근거도 남긴다", async () => {
    const b = memoryBackend();
    const r = await confirmRules(b, 2026, [["credit:employment", null], ["인정이자율", null]], { by: "세무사", src: "○○세무회계", who: "담당", effective: "", at: "20261202", memo: "시행규칙 별표" });
    expect(r).toEqual({ ok: true, n: 2 });
    const saved = (await b.get("closing-rules")) as Record<string, Record<string, { memo?: string; value: unknown }>>;
    expect(saved["2026"]!["credit:employment"]).toMatchObject({ value: true, memo: "시행규칙 별표" });
    expect(saved["2026"]!["인정이자율"]!.memo).toBe("시행규칙 별표");
    expect(await confirmRules(b, 2026, [["credit:nope", null]], { by: "세무사", src: "a", who: "b", effective: "", at: "20261202" })).toMatchObject({ ok: false });
  });
});

describe("계산표도 조문과 대조(사용자 2026-12-02: 1명당 금액표는 자료확인인데 왜 통합고용은 확인 안 됨?)", () => {
  const bad = async (ref: ArticleRef) => (ref.law === "조세특례제한법" && ref.jo === 29 && ref.sub === 8 ? art(ref, "200만원, 900만원, 1천300만원") : good(ref));
  it("표의 숫자가 조문에 다 있으면 자료확인과 찾은 곳, 하나라도 없으면 확인 필요와 못 찾은 숫자", async () => {
    const { proofsOf } = await import("./lawwatch");
    const ok = await checkAll(2026, "20261202", undefined, good);
    expect(ok.store.items["소득세법 제47조"]!.tmiss).toEqual({});
    expect(ok.store.items["소득세법 제47조"]!.where!["근로소득공제"]).toContain("소득세법 제47조");
    setRuleState({}, flagsOf(ok.store, 2026), proofsOf(ok.store, 2026));
    for (const k of ["근로소득공제", "근로소득세액공제", "통합고용공제액"] as const) expect(rule(k, 2026).status).toBe("자료확인");
    expect(rule("근로소득세액공제", 2026).note).toContain("최신 조문(소득세법 제59조");
    const ng = await checkAll(2026, "20261202", undefined, bad);
    expect(ng.store.items["조세특례제한법 제29조의8"]!.tmiss!["통합고용공제액"]).toContain("4,000,000원");
    expect(ng.store.items["조세특례제한법 제29조의8"]!.tmiss!["통합고용공제액"]).not.toMatch(/(^|, )9,000,000원/);
    setRuleState({}, flagsOf(ng.store, 2026), proofsOf(ng.store, 2026));
    expect(rule("통합고용공제액", 2026).status).toBe("확인 필요");
    expect(rule("통합고용공제액", 2026).note).toContain("표의 값 4,000,000원");
  });
  it("조문과 아직 대조하지 않은 표(옛 기록)는 자료확인이라 하지 않는다", async () => {
    const { store } = await checkAll(2026, "20261202", undefined, good);
    const { byYear: _b, ...before } = store;   // 옛 기록: 해별 칸도 없음
    const old: WatchStore = { ...before, items: Object.fromEntries(Object.entries(store.items).map(([k, v]) => { const { tmiss: _t, ...rest } = v; return [k, rest]; })) };
    setRuleState({}, flagsOf(old, 2026));
    expect(rule("근로소득공제", 2026).status).toBe("확인 필요");
    expect(rule("근로소득공제", 2026).note).toContain("아직 대조하지 않은 표");
    expect(rule("근로소득공제", 2026).note).not.toContain("조문 확인)");
    const { tablesUnchecked } = await import("./lawwatch");
    expect(tablesUnchecked(old, 2026)).toBe(true);
    expect(tablesUnchecked(store, 2026)).toBe(false);
  });
  it("통합고용: 표와 감면·공제는 한 줄로 보이고, 한쪽을 확인하면 둘 다 확인된다", async () => {
    const { setCreditLaw, creditLawState, creditNeedsConfirm } = await import("./creditlaw");
    const { store, rows } = await checkAll(2026, "20261202", undefined, bad);
    setCreditLaw(store);
    setRuleState({}, flagsOf(store, 2026));
    let html = renderLaw(lawModel(2026, store, rows));
    expect(html).not.toContain('data-rk="credit:employment"');
    expect(html).toContain('data-rk="통합고용공제액"');
    expect(html).toContain("data-law-memo");
    const m = lawModel(2026, store, rows);
    expect(m.credits.map((c) => c.id)).not.toContain("employment"); // 표 한 줄로만 보이고 센다
    expect(creditNeedsConfirm(2026)).toBe(m.credits.filter((c) => !c.ok && /어디에도 보이지 않습니다/.test(c.text)).length);
    expect(creditLawState("employment", 2026)?.ok).toBe(false);
    const c = { value: true, by: "세무사" as const, src: "곳", who: "사람", effective: "", at: "20261203" };
    setRuleState({ "2026": { 통합고용공제액: c } }, flagsOf(store, 2026));
    expect(rule("통합고용공제액", 2026).status).toBe("세무사 확인");
    expect(creditLawState("employment", 2026)).toMatchObject({ ok: true, confirmed: true });
    setRuleState({ "2026": { "credit:employment": c } }, flagsOf(store, 2026)); // 예전에 감면·공제 쪽에서 확인한 것도 이어진다
    expect(rule("통합고용공제액", 2026).status).toBe("세무사 확인");
    html = renderLaw(lawModel(2026, store, rows));
    expect(html).toContain("세무사 확인");
    setCreditLaw(null);
  });
});

// 땜빵 조사 묶음 5: 화면이 글자(「조문이 바뀜」)로 세던 것을 까닭 칸으로 센다 — 글이 「조문이 변경」이라 바뀐 조문이 0개로 보였다.
describe("확인 필요 까닭은 글자가 아니라 까닭 칸으로 센다", () => {
  it("조문 글이 바뀌면 「조문이 바뀐 것」으로 세고, 대조 안 한 표는 따로 센다", async () => {
    const first = await checkAll(2026, "20261201", undefined, good);
    const next = await checkAll(2026, "20261210", first.store, async (ref) => (ref.law === "법인세법" && ref.jo === 55 ? art(ref, TEXTS["법인세법 제55조"]! + " 개정", "새") : good(ref)));
    setRuleState({}, flagsOf(next.store, 2026));
    expect(rule("법인세율", 2026)).toMatchObject({ status: "확인 필요", cause: "조문 바뀜" });
    const m = lawModel(2026, next.store, next.rows);
    expect(m.rows.find((r) => r.key === "법인세율")!.cause).toBe("조문 바뀜");
    const changed = m.rows.filter((r) => r.status === "확인 필요" && r.cause === "조문 바뀜").length;
    expect(changed).toBeGreaterThan(0);
    expect(renderLaw(m)).toContain(`조문이 바뀐 것 ${changed}개`);
    const { byYear: _b, ...firstOld } = first.store;   // 옛 꼴 기록(해별 칸 없음)
    const old: WatchStore = { ...firstOld, items: Object.fromEntries(Object.entries(first.store.items).map(([k, v]) => { const { tmiss: _t, ...rest } = v; return [k, rest]; })) };
    setRuleState({}, flagsOf(old, 2026));
    expect(rule("근로소득공제", 2026).cause).toBe("대조 안 함");
    expect(renderLaw(lawModel(2026, old))).toMatch(/아직 대조하지 않은 표 \d+개/);
  });
});

describe("개인지방소득세 비율 조문 대조", () => {
  it("그해 소득세율 × 비율이 92조 세율 구간에 모두 있으면 확인됨", () => {
    const t = "1천분의 6, 1천분의 15, 1천분의 24, 1천분의 35, 1천분의 38, 1천분의 40, 1천분의 42, 1천분의 45";
    expect(valueInText("개인지방소득세비율", 0.1, numbers(t), 2026, true)).toBe(true);
    expect(valueInText("개인지방소득세비율", 0.1, numbers("1천분의 6"), 2026, true)).toBe(false);
  });
});


// 한 조문에 비율이 여럿이면 어느 항목의 비율인지까지 본다(문제 분석 1-12). 2027년 제129조에는 2%(인적용역)와 3%(의료보건·모집수당)가 함께 있다.
describe("조문에 비율이 여럿일 때 그 항목의 비율로만 확인한다", () => {
  const T129 = "2. 배당소득에 대해서는 다음에 규정하는 세율 가. 출자공동사업자의 배당소득에 대해서는 100분의 25 나. 그 밖의 배당소득에 대해서는 100분의 14 3. 원천징수대상 사업소득에 대해서는 100분의 2. 다만, 다음 각 목의 소득에 대해서는 해당 목에서 정하는 세율로 한다. 가. 의료보건 용역: 100분의 3 다. 그 밖의 기타소득에 대해서는 100분의 20";
  const T17 = "총수입금액에 그 배당소득의 100분의 11에 해당하는 금액을 더한 금액으로 한다. 다른 문장 100분의 10";
  const get = (effective: string, t129 = T129) => async (ref: ArticleRef) => {
    const r = await good(ref);
    return { ...r, effective, ...(ref.law === "소득세법" && ref.jo === 129 ? { text: t129, hash: t129 } : ref.law === "소득세법" && ref.jo === 17 ? { text: T17, hash: T17 } : {}) } as ArticleResult;
  };
  const nodeleg = async () => ({ ok: true as const, items: [], none: [], cut: false, hash: "" });
  it("2027년 값(사업소득 2%·배당가산 11%)은 확인되고, 옛 값이면 안 보임", async () => {
    const { store } = await checkAll(2027, "20270104", undefined, get("20270101"), undefined, nodeleg);
    const it129 = store.items["소득세법 제129조"]!;
    expect(it129.miss).toEqual({});
    expect(store.items["소득세법 제17조"]!.miss).toEqual({});
    expect(rule<number>("배당가산율", 2027).value).toBe(0.11);
    expect(rule<number>("배당가산율", 2026).value).toBe(0.1);
    const old = await checkAll(2027, "20270104", undefined, get("20270101", T129.replace("100분의 2.", "100분의 3.").replace("용역: 100분의 3", "용역: 100분의 2")), undefined, nodeleg);
    expect(Object.keys(old.store.items["소득세법 제129조"]!.miss)).toEqual(["사업소득원천세율"]);
  });
  it("새해 조문으로 작년 결산을 함께 볼 때, 새해 값이 그 조문에 있으면 작년 값을 「안 보임」이라 하지 않는다", async () => {
    const { store } = await checkAll([2027, 2026], "20270104", undefined, get("20270101"), undefined, nodeleg);
    expect(store.byYear!["2026"]!["소득세법 제129조"]!.miss).toEqual({});
    expect(store.byYear!["2026"]!["소득세법 제17조"]!.miss).toEqual({});
  });
});

// 다시 검토 지적(2026-12-29): 배당 세금은 지급하는 해 세법으로 세는데 「세법 기준」은 결산하는 해 값만 보이고 그 해로만 저장했다.
describe("배당 기준은 지급하는 해 값", () => {
  const pay = (y: number, p: number) => lawModel(y, undefined, undefined, { payYear: p });
  it("주주 세금 기준은 지급하는 해, 회사 세금 기준은 결산하는 해로 보인다", () => {
    setRuleState({}, null);
    const m = pay(2026, 2027), of = (k: string) => m.rows.filter((r) => r.key === k).map((r) => r.year);
    expect(of("배당가산율")).toEqual([2027]);
    expect(of("장기요양보험료비율")).toEqual([2027]);
    expect(of("근로소득공제")).toEqual([2027]);
    expect(of("법인세율")).toEqual([2026]);
    expect(of("개인지방소득세비율")).toEqual([2026, 2027]);   // 원천세(결산하는 해)와 배당(지급하는 해) 두 곳에서 씀
    expect(m.rows.find((r) => r.key === "배당가산율")!.value).toBe(0.11);
    expect(pay(2026, 2026).rows.map((r) => r.year)).toEqual(RULE_KEYS.map(() => 2026));
  });
  it("확인하면 지급하는 해로 저장돼 배당 계산이 그 값을 쓴다", async () => {
    const html = renderLaw(pay(2026, 2027));
    expect(html).toContain('data-rk="배당가산율@2027"');
    expect(html).toContain("2027년에 지급하는 배당");
    const db = new Map<string, unknown>();
    const b = { get: async (k: string) => db.get(k), set: async (k: string, v: unknown) => { db.set(k, v); } } as never;
    expect(await confirmRules(b, 2026, [["배당가산율@2027", "12%"], ["법인세율", null]], { by: "세무사", src: "곳", who: "사람", effective: "", at: "20270105" })).toEqual({ ok: true, n: 2 });
    await loadRuleState(b);
    expect(rule("배당가산율", 2027).value).toBe(0.12);
    expect(rule("배당가산율", 2026).value).toBe(0.10);
    expect(rule("법인세율", 2026).status).toBe("세무사 확인");
    setRuleState({}, null);
  });
  it.each([2026, 2027, 2028, 2030])("아직 오지 않은 해의 값은 확인할 수에 넣지 않고 그해에 확인한다고 적는다(오늘 %i년)", async (y) => {
    const { lawNeedsOf } = await import("./creditlaw");
    setRuleState({}, null);
    const m = lawModel(y, undefined, undefined, { payYear: y + 1, thisYear: y }), html = renderLaw(m);
    expect(m.rows.filter((r) => r.status === "확인 필요" && r.year <= y).length).toBe(m.needs);
    expect(lawNeedsOf(y, y + 1, null, y)).toBe(m.needs);
    if (m.rows.some((r) => r.later)) expect(html).toContain(`${y + 1}년에 확인`);
    expect(lawNeedsOf(y, y + 1, null, y + 1)).toBeGreaterThanOrEqual(m.needs);
  });
  it("확인할 수는 화면 줄과 결산이 같은 셈을 쓴다", async () => {
    const { lawNeedsOf } = await import("./creditlaw");
    setRuleState({}, null);
    for (const [y, p] of [[2026, 2027], [2027, 2028], [2029, 2030]] as const) expect(lawNeedsOf(y, p, null, p)).toBe(pay(y, p).needs);
  });
});

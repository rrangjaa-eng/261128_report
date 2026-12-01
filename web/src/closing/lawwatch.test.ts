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
  "법인세법 제55조": "2억원 이하 100분의 10, 2억원 초과 200억원 이하 100분의 20, 200억원 초과 3천억원 이하 100분의 22, 3천억원 초과 100분의 25",
  "조세특례제한법 제132조": "100분의 7, 100억원 이하 100분의 10, 100억원 초과 1천억원 이하 100분의 12, 1천억원 초과 100분의 17",
  "법인세법 시행령 제61조": "100분의 1",
  "법인세법 제25조": "3천600만원, 1천200만원, 100억원 이하 1만분의 30, 500억원 이하 1만분의 20, 1만분의 3",
  "법인세법 시행규칙 제43조": "연간 1,000분의 46",
  "소득세법 제14조": "2천만원",
  "소득세법 제129조": "100분의 14",
  "소득세법 제17조": "100분의 10",
  "소득세법 제55조": "1,400만원 이하 6퍼센트, 5,000만원 15퍼센트, 8,800만원 24퍼센트, 1억5천만원 35퍼센트, 3억원 38퍼센트, 5억원 40퍼센트, 10억원 42퍼센트, 45퍼센트",
  "소득세법 제50조": "1명당 연 150만원",
  "국민건강보험법 시행령 제44조": "1만분의 719",
  "노인장기요양보험법 시행령 제4조": "1만분의 94.48",
  "국민건강보험법 시행령 제41조": "연간 2,000만원",
  "상법 제458조": "이익배당액의 10분의 1 이상",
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
    expect(rule("최저한세율", 2027).status).toBe("확인 필요"); // 다른 해에는 번지지 않음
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

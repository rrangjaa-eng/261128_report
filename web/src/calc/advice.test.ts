import { describe, it, expect } from "vitest";
import { adviseFrom, judgeBook, type AdviceInput } from "./advice";
import { ask, done, JUDGE_STATES, watch } from "./judge";

const advise = (inp: AdviceInput, r: { minCash: number | null }) => { const x = { ...inp, minCash: r.minCash }; return adviseFrom(judgeBook(x), x); };

describe("advise (규칙 조언, PC 안에서)", () => {
  const base = {
    weeks: { lowest: { date: "20261210", balance: -200 } },
    months: { lowest: { date: "20270215", balance: 5_000 } },
    suspense: 1_000,
    projects: [
      { code: "P1", name: "봄", cost: 950, budgetUse: 0.95, plan: { budget: 1_000 }, v: done("same", "같음") },
      { code: "P2", name: "여름", cost: 1_200, budgetUse: 1.2, plan: { budget: 1_000 }, v: watch("differs", "다름") },
      { code: "P3", name: "가을", cost: 10, budgetUse: 0.01, plan: { budget: 1_000 }, v: done("same", "같음") },
    ],
    receivables: [{ tradeCode: "0000000007", tradeName: "갑", open: [{ date: "20260801", amount: 300, ageDays: 121 }, { date: "20261101", amount: 9, ageDays: 29 }] }],
    invoices: [{ code: "P1", name: "봄", days: 60, rest: 5, v: ask("unbilled", "행사 뒤 60일") }, { code: "P9", name: "겨울", days: 3, rest: 5, v: watch("wait", "7일 안") }],
    requests: [{ payId: "pay:2", partner: "마", amount: 700, v: ask("unplanned", "계획에 없음") }, { payId: "pay:3", partner: "바", amount: 900, v: done("unplanned", "확인함") }, { payId: "pay:4", partner: "사", amount: 40, v: ask("past", "지남") }],
    checks: [{ id: "trial-balance", status: "fail", title: "시산표와 계정 잔액", detail: "" }],
  };
  const r = advise(base as never, { minCash: 0 });
  const ids = r.map((a) => a.id);
  it("문구: 계산서는 「미발행」, 점검 이름 뒤 조사는 받침에 맞게(2026-12-07 제안서 20번)", () => {
    expect(r.find((a) => a.id === "invoice:P1")!.text).toContain("(계산서 미발행으로 보임)");
    expect(r.find((a) => a.id === "check:시산표와 계정 잔액")!.text).toContain("「시산표와 계정 잔액」이 맞지 않습니다");
    const v = advise({ ...base, checks: [{ id: "x", status: "fail", title: "잇는 키 · 거래처", detail: "" }] } as never, { minCash: 0 });
    expect(v.find((a) => a.id === "check:잇는 키 · 거래처")!.text).toContain("「잇는 키 · 거래처」가 맞지 않습니다");
  });
  it("4주 최저 잔액이 기준 아래면 주의", () => {
    expect(r.find((a) => a.id === "cash-low")).toMatchObject({ level: "주의" });
  });
  it("예산(실행가) 넘음은 조언하지 않는다(예산은 어림값)", () => {
    expect(ids.some((i) => i.startsWith("budget:"))).toBe(false);
  });
  it("미수 60일 넘음, 계산서 미발행(7일 판정은 calc/unbilled.ts)", () => {
    expect(r.find((a) => a.id === "aging:7")!.text).toMatch(/300/);
    expect(ids).toContain("invoice:P1");
  });
  it("가수금을 갚아도 6개월 최저가 기준 위면 참고로 알림", () => {
    expect(r.find((a) => a.id === "suspense")).toMatchObject({ level: "참고" });
  });
  it("정합성 점검이 어긋나면 맨 앞에 주의", () => {
    expect(r[0]!.id).toBe("check:시산표와 계정 잔액");
  });
  it("자금계획에 없는 지급 요청은 확인", () => {
    expect(ids).toContain("unplanned-requests");
    expect(r.find((a) => a.id === "unplanned-requests")).toMatchObject({ figure: 700, text: expect.stringContaining("확인함으로 내린 1건은 뺐습니다") });   // 지난 요청(past)은 점검에서
  });
  it("최소 보유현금을 정하지 않았으면(빈칸) 「정하지 않음」을 알리고, 잔액이 0 아래로 갈 때만 경고(보고서 「부족」과 같은 기준, 사용자 카드 2026-12-17)", () => {
    const r2 = advise(base as never, { minCash: null });
    expect(r2.find((a) => a.id === "min-cash-unset")).toMatchObject({ level: "참고" });
    expect(r2.find((a) => a.id === "cash-low")).toMatchObject({ level: "주의" });   // base 의 4주 최저 −200
    expect(r2.find((a) => a.id === "cash-low")!.text).toContain("모자랍니다");
    const r4 = advise({ ...base, weeks: { lowest: { date: "20261210", balance: 0 } } } as never, { minCash: null });
    expect(r4.find((a) => a.id === "cash-low")).toBeUndefined();
  });
  it("잔액을 모르면 잔액 규칙을 건너뛴다(0 으로 보지 않음)", () => {
    const r3 = advise({ ...base, weeks: { lowest: null }, months: { lowest: null } } as never, { minCash: 0 });
    expect(r3.map((a) => a.id)).not.toContain("cash-low");
    expect(r3.map((a) => a.id)).not.toContain("suspense");
  });
  it("7일 안(지켜보는 중)인 계산서는 문장이 없다", () => { expect(ids).not.toContain("invoice:P9"); });
  it("모든 대상이 상태와 까닭을 갖고, 문장은 「물어볼 것」에서만", () => {
    const j = judgeBook({ ...base, minCash: 0 } as never);
    expect(j.length).toBeGreaterThan(6);
    for (const x of j) { expect(JUDGE_STATES).toContain(x.state); expect(x.why).toBeTruthy(); }
    expect(new Set(j.map((x) => `${x.topic}|${x.target}`)).size).toBe(j.length);
    expect(adviseFrom(j.map((x) => ({ ...x, state: "끝남" as const })), { ...base, minCash: 0 } as never)).toEqual([]);
  });
  describe("4주 뒤~6개월 자금 부족은 한 줄(사용자 카드 2026-12-25 「한 줄로 알림」)", () => {
    const later = [{ month: "2027-01", end: 500, complete: true }, { month: "2027-04", end: -300, complete: true }, { month: "2027-05", end: -900, complete: false }];
    const run = (o: object, minCash: number | null = 100) => advise({ later, ...o } as never, { minCash }).filter((a) => a.id.startsWith("later-low:"));
    it("모자란 달이 여럿이어도 한 줄, 가장 적은 달의 금액과 자리", () => {
      expect(run({})).toHaveLength(1);
      expect(run({})[0]).toMatchObject({ level: "확인", figure: -900, id: "later-low:2027-05" });
      expect(run({})[0]!.text).toContain("2개월"); expect(run({})[0]!.text).toContain("2027년 5월"); expect(run({})[0]!.text).toContain("자금계획이 다 들어오지 않");
    });
    it("최소 보유현금을 안 정했으면 0원 아래일 때만, 기준 위면 없음", () => {
      expect(run({ later: [{ month: "2027-04", end: 50, complete: true }] }, null)).toEqual([]);
      expect(run({ later: [{ month: "2027-04", end: 50, complete: true }] })).toHaveLength(1);
      expect(run({ later: [{ month: "2027-04", end: 100, complete: true }] })).toEqual([]);
    });
    it("점검 이름은 화면에 보이는 이름(label)으로 말한다", () => {
      const j = judgeBook({ minCash: 0, checks: [{ title: "잇는 키 · 넓은 것", label: "장부 줄 → 코드", status: "fail", detail: "" }, { title: "잇는 키 · 좁은 것", label: "매출 줄 → 코드", status: "fail", detail: "", partOf: "잇는 키 · 넓은 것" }] } as never).filter((x) => x.topic === "점검");
      expect(j.map((x) => x.why).join()).toContain("「장부 줄 → 코드」 점검이 같은 줄을 이미 묻습니다.");
      expect(j.map((x) => x.why).join()).not.toContain("잇는 키 ·");
    });
    it("자금 자료가 보류면 하지 않고, 일부만 왔으면 적고 낸다", () => {
      const h = (state: string) => ({ holds: [{ id: "plan", name: "자금계획", state, why: "w" }] });
      expect(run(h("오래됨"))).toEqual([]);
      expect(run(h("일부"))[0]!.text).toContain("일부가 빠진 값");
    });
  });
  it("다른 점검의 일부만 다시 보는 점검은 그 점검이 이미 물을 때 또 묻지 않는다", () => {
    const run = (part: string, whole: string) => judgeBook({ minCash: 0, checks: [{ title: "매출·원가", status: whole, detail: "" }, { title: "매출", status: part, detail: "", partOf: "매출·원가" }] } as never).filter((j) => j.topic === "점검").map((j) => j.state);
    expect(run("fail", "fail")).toEqual(["물어볼 것", "끝남"]);
    expect(run("fail", "ok")).toEqual(["끝남", "물어볼 것"]);
  });
  it("자료 보류 줄이 이미 말한 점검은 또 묻지 않는다(같은 자료·같은 까닭일 때만)", () => {
    const run = (state: string, id = "requests") => judgeBook({ minCash: 0, holds: [{ id, name: "지급 요청", state, why: "w" }], checks: [{ title: "빠진 행", status: "fail", detail: "", holdOf: { id: "requests", state: "일부" } }] } as never).find((j) => j.topic === "점검")!.state;
    expect(run("일부")).toBe("판단 못 함"); expect(run("오래됨")).toBe("물어볼 것"); expect(run("일부", "projects")).toBe("물어볼 것");
  });
  it("점검: 통과 끝남, 보류·처리할 줄 없는 미확인은 판단 못 함, 어긋남·처리할 줄은 물어볼 것", () => {
    const c = (o: object) => ({ title: "점검", detail: "", status: "unknown", ...o });
    const st = (o: object) => judgeBook({ minCash: 0, checks: [c(o)] } as never).find((x) => x.topic === "점검")!.state;
    expect(st({ status: "ok" })).toBe("끝남"); expect(st({ status: "fail" })).toBe("물어볼 것"); expect(st({})).toBe("판단 못 함");
    expect(st({ rows: [{ _seen: "a:1" }] })).toBe("물어볼 것"); expect(st({ held: "오래됨", rows: [{ _seen: "a:1" }] })).toBe("판단 못 함");
  });
});

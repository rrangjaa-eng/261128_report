// 주제마다 대상 하나의 판정(판단 구조 2단계): 규칙마다 맞는 경우와 경계. 대상은 어느 갈래로 가도 상태와 까닭을 얻는다.
import { describe, expect, it } from "vitest";
import { heldVerdict, JUDGE_STATES, judgeAll, seenDone, ask, watch } from "./judge";
import { judgeInvoice, type InvoiceFacts } from "./unbilled";
import { judgeRequest, type RequestFacts } from "./requestjudge";
import { payablesNotInPlan } from "./unplannedpay";
import { judgeGaps, type ProfitGap } from "./profitgap";
import type { PlanItem } from "./cashflow";

describe("공통", () => {
  it("넣은 대상 수 = 판단 수, 보류면 모두 판단 못 함", () => {
    const held = heldVerdict("dup", [{ id: "book", name: "분개장", state: "오래됨", why: "오래됨." }]);
    expect(judgeAll("t", [1, 2], (n) => ({ target: String(n), name: "" }), () => ask("a", "b"))).toHaveLength(2);
    expect(judgeAll("t", [1, 2], (n) => ({ target: String(n), name: "" }), () => ask("a", "b"), held).every((j) => j.state === "판단 못 함" && j.rule === "held")).toBe(true);
    expect(heldVerdict("dup", [])).toBeNull();
  });
  it("확인함은 물어볼 것만 끝남으로 바꾸고 규칙 이름은 남긴다", () => {
    expect(seenDone(ask("r", "w"), true)).toMatchObject({ rule: "r", state: "끝남" });
    expect(seenDone(ask("r", "w"), false).state).toBe("물어볼 것");
    expect(seenDone(watch("r", "w"), true).state).toBe("지켜보는 중");
  });
});

describe("계산서 미발행", () => {
  const f = (o: Partial<InvoiceFacts> = {}): InvoiceFacts => ({ known: true, closed: false, eventDate: "20261101", asOf: "20261201", quote: 1_000_000, revenue: 0, rest: 1_000_000, ...o });
  const st = (o: Partial<InvoiceFacts>) => { const v = judgeInvoice(f(o)); return [v.rule, v.state]; };
  it("규칙마다", () => {
    expect(st({})).toEqual(["unbilled", "물어볼 것"]);
    expect(st({ closed: true })).toEqual(["closed", "끝남"]);
    expect(st({ known: false })).toEqual(["not-listed", "판단 못 함"]);
    expect(st({ eventDate: null })).toEqual(["no-event", "판단 못 함"]);
    expect(st({ eventDate: "20261201" })).toEqual(["before", "지켜보는 중"]);
    expect(st({ quote: null, rest: null })).toEqual(["unbilled", "물어볼 것"]);
    expect(st({ quote: null, revenue: 5, rest: 0 })).toEqual(["no-quote", "판단 못 함"]);
  });
  it("경계: 10만 원까지는 끝남, 7일까지는 지켜봄, 모두 다른 곳에 있으면 견적 확인", () => {
    expect(st({ rest: 100_000 })).toEqual(["enough", "끝남"]); expect(st({ rest: 100_001 })[0]).toBe("unbilled");
    expect(st({ eventDate: "20261124" })).toEqual(["wait", "지켜보는 중"]); expect(st({ eventDate: "20261123" })[0]).toBe("unbilled");
    expect(st({ billed: { all: true, text: "x" } as never })).toEqual(["billed", "물어볼 것"]);
    expect(st({ billed: { all: false, text: "x" } as never })[0]).toBe("unbilled");
  });
});

describe("지급 요청", () => {
  const f = (o: Partial<RequestFacts> = {}): RequestFacts => ({ approval: "before", booked: false, stale: false, amount: 100, plan: "none", due: "20261203", reg: "20261120", asOf: "20261201", payDate: "20261204", ...o });
  const st = (o: Partial<RequestFacts>) => { const v = judgeRequest(f(o)); return [v.rule, v.state]; };
  it("승인 끝난 요청은 이미 나간 것: 장부에 있으면 끝남, 없으면 묻고, 못 정하면 판단 못 함", () => {
    expect(st({ approval: "rejected" })).toEqual(["rejected", "끝남"]);
    expect(st({ approval: "paid", booked: true })).toEqual(["booked", "끝남"]);
    expect(st({ approval: "paid", stale: true })).toEqual(["paid-unbooked", "물어볼 것"]);
    expect(st({ approval: "paid" })).toEqual(["paid-unclear", "판단 못 함"]);
  });
  it("승인 전: 자금계획에 있으면 지켜보고, 이번 금요일까지면 묻고, 날짜가 지났으면 출금 여부를 묻는다", () => {
    expect(st({ booked: true })).toEqual(["booked", "끝남"]);
    expect(st({ plan: "in" })).toEqual(["planned", "지켜보는 중"]);
    expect(st({ plan: "many" })).toEqual(["plan-many", "물어볼 것"]);
    expect(st({})).toEqual(["unplanned", "물어볼 것"]);
    expect(st({ due: "20261201" })[0]).toBe("unplanned"); expect(st({ due: "20261204" })[0]).toBe("unplanned");
    expect(st({ due: "20261205" })).toEqual(["later", "지켜보는 중"]);
    expect(st({ due: "20261130" })).toEqual(["past", "물어볼 것"]);
  });
  it("지급요청일이 없으면 등록일로: 2주 안이면 이번 금요일 후보, 더 오래되면 판단 못 함(예전엔 말없이 빠짐)", () => {
    expect(st({ due: null, reg: "20261117" })[0]).toBe("unplanned");
    expect(st({ due: null, reg: "20261116" })).toEqual(["no-date-old", "판단 못 함"]);
    expect(st({ due: null, reg: null })).toEqual(["no-date-old", "판단 못 함"]);
    expect(st({ due: null, reg: "20261205" })).toEqual(["later", "지켜보는 중"]);
  });
  it("금액을 못 읽으면 견줄 수 없다: 이번 금요일 후보와 나머지를 가른다", () => {
    expect(st({ amount: null })).toEqual(["unread-now", "판단 못 함"]);
    expect(st({ amount: null, due: "20261230" })).toEqual(["unread", "판단 못 함"]);
    expect(st({ amount: null, booked: true })[0]).toBe("booked");
  });
});

describe("계획에 없는 미지급", () => {
  it("모든 거래처가 판단을 얻고, 모자란 곳만 items", () => {
    const plan = [{ id: "p", date: "20261204", direction: "out", amount: 100, tradeCode: "2" }] as PlanItem[];
    const pays = [["1", 500], ["2", 100], ["3", 80], ["가나", 50], ["4", -30], ["5", 0]].map(([c, b]) => ({ tradeCode: String(c), tradeName: String(c), balance: Number(b) }));
    const r = payablesNotInPlan(pays, plan, new Set<string>(), new Set(["3"]));
    expect(r.judged.map((x) => [x.tradeCode, x.v.rule, x.v.state])).toEqual([["1", "short", "물어볼 것"], ["2", "planned", "지켜보는 중"], ["3", "monthly", "지켜보는 중"], ["가나", "no-code", "판단 못 함"], ["4", "minus", "판단 못 함"], ["5", "none", "끝남"]]);
    expect(r.items.map((x) => x.tradeCode)).toEqual(["1"]);
  });
});

describe("프로젝트 차이", () => {
  it("장부·인트라넷 프로젝트마다", () => {
    const row = (code: string, diff: number) => ({ code, name: code, diff, parts: [{ key: "cost_more", amount: diff }] });
    const gap = { rows: [], uncompared: [["b", "행사 시작 전"], ["c", "장부에 전표 없음"], ["d", "인트라넷 견적금액·사전견적 없음"], ["e", "인트라넷 목록에 없음"]].map(([code, reason]) => ({ code: code!, name: code!, reason: reason! })) } as unknown as ProfitGap;
    const j = judgeGaps([..."abcdefgh"].map((code) => ({ code, name: code })), gap, { kept: [row("a", 5), row("f", 0)], excluded: [row("g", 3)] } as never);
    expect(j.map((x) => [x.code, x.v.state])).toEqual([["a", "물어볼 것"], ["b", "지켜보는 중"], ["c", "지켜보는 중"], ["d", "판단 못 함"], ["e", "판단 못 함"], ["f", "끝남"], ["g", "끝남"], ["h", "끝남"]]);
    for (const x of j) { expect(JUDGE_STATES).toContain(x.v.state); expect(x.v.why).toBeTruthy(); }
  });
});

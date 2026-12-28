// 주제마다 대상 하나의 판정(판단 구조 2단계): 규칙마다 맞는 경우와 경계. 대상은 어느 갈래로 가도 상태와 까닭을 얻는다.
import { describe, expect, it } from "vitest";
import { REOPENED, heldVerdict, JUDGE_STATES, judgeAll, seenDone, ask, watch } from "./judge";
import { INVOICE_DUE, invoiceSig, judgeInvoice, SHORT_RULES, type InvoiceFacts } from "./unbilled";
import { judgeRequest, type RequestFacts } from "./requestjudge";
import { payablesNotInPlan } from "./unplannedpay";
import { gapSig, invoiceOnly, judgeGaps, noVoucherKey, noVoucherSig, type GapFacts, type ProfitGap } from "./profitgap";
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
  const f = (o: Partial<InvoiceFacts> = {}): InvoiceFacts => ({ known: true, closed: false, eventDate: "20261001", asOf: "20261201", quote: 1_000_000, revenue: 0, rest: 1_000_000, ...o });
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
  it("경계: 10만 원까지는 끝남, 30일까지는 지켜봄(사용자 2026-12-25 「기준을 한달로 바꿔」), 모두 다른 곳에 있으면 견적 확인", () => {
    expect(st({ rest: 100_000 })).toEqual(["enough", "끝남"]); expect(st({ rest: 100_001 })[0]).toBe("unbilled");
    expect(st({ eventDate: "20261101" })).toEqual(["wait", "지켜보는 중"]); expect(st({ eventDate: "20261031" })[0]).toBe("unbilled");
    expect(st({ billed: { all: true, text: "x" } as never })).toEqual(["billed", "물어볼 것"]);
    expect(st({ billed: { all: false, text: "x" } as never })[0]).toBe("unbilled");
  });
  // 「더 끊을 것 / 이 금액으로 끝났음」(사용자 2026-12-25): 답은 그때의 견적·장부 매출에만 맞고, 「더 끊을 것」은 30일 뒤 다시 묻는다.
  const ans = (answer: "more" | "done", at: string, o: Partial<InvoiceFacts> = {}) => ({ answer: { answer, at, sig: invoiceSig(f(o)) } });
  it("더 끊을 것: 30일 동안 지켜보고, 넘으면 까닭과 함께 다시 묻는다(답한 날은 한국 날짜)", () => {
    expect(st(ans("more", "2026-11-20T03:00:00.000Z"))).toEqual(["more", "지켜보는 중"]);
    expect(st(ans("more", "2026-10-31T15:00:00.000Z"))).toEqual(["more", "지켜보는 중"]);   // 한국 11/1 = 30일
    expect(st(ans("more", "2026-10-31T14:59:00.000Z"))).toEqual(["again", "물어볼 것"]);    // 한국 10/31 = 31일
    expect(judgeInvoice(f(ans("more", "2026-10-31T14:59:00.000Z"))).why).toContain("31일");
    expect(st(ans("more", "2026-12-05T00:00:00.000Z"))[0]).toBe("more");
  });
  it("이 금액으로 끝났음: 끝남. 행사일을 몰라도 답은 듣는다", () => {
    expect(st(ans("done", "2026-01-01T00:00:00.000Z"))).toEqual(["inv-done", "끝남"]);
    expect(st({ ...ans("done", "2026-01-01T00:00:00.000Z"), eventDate: null })).toEqual(["inv-done", "끝남"]);
  });
  it("답한 뒤 견적이나 장부 매출이 바뀌면 답을 쓰지 않고 다시 묻는다", () => {
    for (const a of ["more", "done"] as const) {
      expect(st({ ...ans(a, "2026-11-20T03:00:00.000Z"), revenue: 300_000, rest: 700_000 })).toEqual(["unbilled", "물어볼 것"]);
      expect(st({ ...ans(a, "2026-11-20T03:00:00.000Z"), quote: 2_000_000, rest: 2_000_000 })).toEqual(["unbilled", "물어볼 것"]);
    }
  });
  it("「더 끊을 것」이어도 모자란 금액이 모두 다른 곳에서 나오면 견적을 묻고, 다 끊기면 끝남", () => {
    expect(st({ ...ans("more", "2026-11-20T03:00:00.000Z"), billed: { all: true, text: "x" } as never })).toEqual(["billed", "물어볼 것"]);
    expect(st({ ...ans("more", "2026-11-20T03:00:00.000Z"), revenue: 1_000_000, rest: 0 })).toEqual(["enough", "끝남"]);
  });
  // 사용자 카드 2026-12-28 「미발행에서도 빼기」: 팀장 승인 = 정산 끝.
  it("팀장 승인된 프로젝트는 묻지 않고 끝남(「더 끊을 것」이라 답했어도), 다른 코드에 들어간 계산서와 행사일 모름은 그대로 알린다", () => {
    expect(st({ leadDone: true })).toEqual(["lead", "끝남"]);
    expect(st({ leadDone: true, eventDate: "20261115" })).toEqual(["lead", "끝남"]);
    expect(st({ leadDone: true, quote: null, rest: null })).toEqual(["lead", "끝남"]);
    expect(st({ leadDone: true, ...ans("more", "2026-10-01T00:00:00.000Z") })).toEqual(["lead", "끝남"]);
    expect(st({ leadDone: true, ...ans("done", "2026-10-01T00:00:00.000Z") })).toEqual(["inv-done", "끝남"]);
    expect(st({ leadDone: true, billed: { all: true, text: "x" } as never })).toEqual(["billed", "물어볼 것"]);
    expect(st({ leadDone: true, billed: { all: false, text: "x" } as never })).toEqual(["lead", "끝남"]);
    expect(st({ leadDone: true, eventDate: "20261201" })).toEqual(["before", "지켜보는 중"]);
    expect(st({ leadDone: true, eventDate: null })).toEqual(["no-event", "판단 못 함"]);
    expect(st({ leadDone: true, rest: 0, revenue: 1_000_000 })).toEqual(["enough", "끝남"]);
    expect(INVOICE_DUE.has("lead")).toBe(false); expect(SHORT_RULES.has("lead")).toBe(true);
  });
  it("보고서 미발행으로 세는 규칙: 물은 것과 「더 끊을 것」, 끝났다고 답한 것은 뺀다", () => {
    expect([...INVOICE_DUE].sort()).toEqual(["again", "more", "unbilled"]);
    for (const r of INVOICE_DUE) expect(SHORT_RULES.has(r)).toBe(true);
    expect(SHORT_RULES.has("inv-done")).toBe(false);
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
    // 원가가 장부에 있어도 자금계획에 지급이 남았으면 아직 안 낸 것(위하고 자금계획은 출금이 끝나면 줄이 없어진다, 사용자 카드 2026-12-27)
    expect(st({ booked: true, plan: "in" })).toEqual(["planned", "지켜보는 중"]);
    expect(st({ booked: true, plan: "many" })).toEqual(["plan-many", "물어볼 것"]);   // 남은 지급이 여럿이어도 낸 것은 아니다
    expect(st({ booked: true, plan: "unknown" })).toEqual(["booked", "끝남"]);   // 거래처를 못 정해 견주지 못한 것
    expect(st({ plan: "unknown" })).toEqual(["plan-many", "물어볼 것"]);
    expect(st({ approval: "paid", booked: true, plan: "in" })).toEqual(["booked", "끝남"]);
    expect(st({ plan: "many" })).toEqual(["plan-many", "물어볼 것"]);
    expect(st({})).toEqual(["unplanned", "물어볼 것"]);
    expect(st({ due: "20261201" })[0]).toBe("unplanned"); expect(st({ due: "20261204" })[0]).toBe("unplanned");
    expect(st({ due: "20261205" })).toEqual(["later", "지켜보는 중"]);
    expect(st({ due: "20261130" })).toEqual(["past", "물어볼 것"]);
  });
  it("지급요청일이 없으면 등록일로: 2주 안이면 이번 금요일 후보, 더 오래되면 날짜를 묻는다(예전엔 말없이 빠짐)", () => {
    expect(st({ due: null, reg: "20261117" })[0]).toBe("unplanned");
    expect(st({ due: null, reg: "20261116" })).toEqual(["no-date-old", "물어볼 것"]);
    expect(st({ due: null, reg: null })).toEqual(["no-date-old", "물어볼 것"]);
    expect(st({ due: null, reg: "20261116", amount: null })).toEqual(["no-date-old", "물어볼 것"]);   // 금액을 못 읽어도 날짜는 물을 수 있다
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
    expect(r.judged.map((x) => [x.tradeCode, x.v.rule, x.v.state])).toEqual([["1", "short", "물어볼 것"], ["2", "planned", "지켜보는 중"], ["3", "monthly", "지켜보는 중"], ["가나", "no-code", "판단 못 함"], ["4", "minus", "끝남"], ["5", "none", "끝남"]]);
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
  // 사용자 카드 2026-12-25 「스스로 끝내기」 (가): 관리팀 승인 끝 + 전표 단서 없음 → 끝냄, 금액이 바뀌면 다시 엶.
  const r = { code: "a", name: "a", diff: 5, quote: 100, budget: 40, revenue: 100, cost: 35, parts: [{ key: "cost_less", amount: 5 }] };
  const one = (facts: Partial<GapFacts> | null, seen: Record<string, { at: string; sig?: string }> = {}, row: object = r, closed: Record<string, { at: string; sig: string }> = {}) => {
    const v = judgeGaps([{ code: "a", name: "a" }], { uncompared: [] }, { kept: [row], excluded: [] } as never,
      { facts: new Map(facts ? [["a", { approved: true, clue: false, unread: false, ...facts }]] : []), seen, closed })[0]!.v;
    return [v.rule, v.state];
  };
  const sig = gapSig(r);
  it("승인 끝·전표 단서 없음이면 스스로 끝내고, 하나라도 모자라면 묻는다", () => {
    expect(one({})).toEqual(["settled", "끝남"]);
    expect(one({ approved: false })).toEqual(["differs", "물어볼 것"]);
    expect(one({ clue: true })).toEqual(["differs", "물어볼 것"]);
    expect(one({ unread: true })).toEqual(["differs", "물어볼 것"]);
    expect(one(null)).toEqual(["differs", "물어볼 것"]);
    expect(one({}, {}, { ...r, parts: [{ key: "unknown", amount: 5 }] })).toEqual(["differs", "물어볼 것"]);
  });
  it("끝낸 뒤 네 금액 중 하나라도 바뀌면 다시 열고, 차이가 같아도 연다", () => {
    const auto = { "gap:a": { at: "x", sig } };
    expect(one({}, {}, r, auto)).toEqual(["settled", "끝남"]);
    expect(one({}, {}, { ...r, revenue: 110, cost: 45 }, auto)).toEqual(["changed", "물어볼 것"]);
    expect(one({ clue: true }, {}, r, auto)).toEqual(["differs", "물어볼 것"]);
    expect(one({ approved: false }, {}, r, auto)).toEqual(["differs", "물어볼 것"]);
  });
  it("본인이 다시 연 것은 저절로 닫지 않고, 확인함을 누르면 그 금액 동안만 끝남", () => {
    expect(one({}, { "gap:a": { at: "x", sig: REOPENED } })).toEqual(["reopened", "물어볼 것"]);
    expect(one({}, { "gap:a": { at: "x", sig } })).toEqual(["gap-seen", "끝남"]);
    expect(one({ clue: true }, { "gap:a": { at: "x", sig } })).toEqual(["gap-seen", "끝남"]);
    expect(one({}, { "gap:a": { at: "x", sig } }, { ...r, cost: 36 })).toEqual(["changed", "물어볼 것"]);
    const auto = { "gap:a": { at: "x", sig } }, now = { ...r, cost: 36 };   // 끝낸 뒤 바뀐 금액을 확인했다가 되돌리면 다시 묻는다(스스로 닫지 않음)
    expect(one({}, { "gap:a": { at: "y", sig: gapSig(now) } }, now, auto)).toEqual(["gap-seen", "끝남"]);
    expect(one({}, {}, now, auto)).toEqual(["changed", "물어볼 것"]);
    expect(one({}, { "gap:a": { at: "x", sig: REOPENED } }, r, auto)).toEqual(["reopened", "물어볼 것"]);
  });
  // 계산서 때문에 난 차이는 계산서 판정을 따른다: 같은 프로젝트를 한쪽은 기다리고 한쪽은 묻지 않게(2026-12-25).
  it("원인이 계산서뿐이면 계산서가 기다리는 동안 함께 기다리고, 끝났다고 답하면 함께 끝남", () => {
    const inv = { ...r, parts: [{ key: "revenue_not_yet", amount: -5 }] }, mixed = { ...r, parts: [...inv.parts, { key: "cost_less", amount: 10 }] };
    const by = (row: object, rule: string, seen: Record<string, { sig?: string }> = {}) => { const v = judgeGaps([{ code: "a", name: "a" }], { uncompared: [] }, { kept: [row], excluded: [] } as never,
      { facts: new Map(), seen, closed: {} }, { asOf: "20261201", of: new Map([["a", { rule, state: "물어볼 것", why: "까닭" }]]) })[0]!.v; return [v.rule, v.state]; };
    for (const w of ["wait", "more", "before"]) expect(by(inv, w)).toEqual(["invoice-wait", "지켜보는 중"]);
    expect(by(inv, "inv-done")).toEqual(["invoice-done", "끝남"]);
    for (const w of ["unbilled", "again", "billed", "closed"]) expect(by(inv, w)).toEqual(["differs", "물어볼 것"]);
    for (const w of ["wait", "more", "inv-done"]) expect(by(mixed, w)).toEqual(["differs", "물어볼 것"]);
    expect(by(inv, "wait", { "gap:a": { sig: REOPENED } })).toEqual(["reopened", "물어볼 것"]);
    // 팀장 승인으로 끝난 계산서: 잘못 입력된 단서가 없을 때만 함께 끝난다. 단서를 모르면(자료 보류) 묻고, 다시 열 수 있다.
    const lead = (row: object, f?: Partial<GapFacts>, seen: Record<string, { sig?: string }> = {}, closed: Record<string, { sig: string }> = {}) => { const v = judgeGaps([{ code: "a", name: "a" }], { uncompared: [] }, { kept: [row], excluded: [] } as never,
      { facts: new Map(f ? [["a", { approved: false, clue: false, unread: false, ...f }]] : []), seen, closed }, { asOf: "20261201", of: new Map([["a", { rule: "lead", state: "끝남", why: "까닭" }]]) })[0]!.v; return [v.rule, v.state]; };
    expect(lead(inv, {})).toEqual(["invoice-lead", "끝남"]);
    expect(lead(inv, { clue: true })).toEqual(["differs", "물어볼 것"]); expect(lead(inv)).toEqual(["differs", "물어볼 것"]);
    expect(lead(mixed, {})).toEqual(["differs", "물어볼 것"]); expect(lead(inv, {}, { "gap:a": { sig: REOPENED } })).toEqual(["reopened", "물어볼 것"]);
    // 끝낸 뒤 금액이 바뀌거나, 예전 금액으로 「확인함」을 눌렀던 것은 다시 묻는다(관리팀 승인으로 끝낸 것과 같은 규칙).
    expect(lead(inv, {}, {}, { "gap:a": { sig: gapSig(inv) } })).toEqual(["invoice-lead", "끝남"]);
    expect(lead({ ...inv, revenue: 1 }, {}, {}, { "gap:a": { sig: gapSig(inv) } })).toEqual(["changed", "물어볼 것"]);
    expect(lead({ ...inv, revenue: 1 }, {}, { "gap:a": { sig: gapSig(inv) } })).toEqual(["changed", "물어볼 것"]);
    // 승인 단계 때문에 지금 안 보는 금액(팀장 승인 전 원가 등)은 원인으로 세지 않는다.
    const early = { ...r, parts: [...inv.parts, { key: "out_lead", amount: -3 }] }, onlyLead = { ...r, parts: [{ key: "out_lead", amount: -3 }] };
    expect(by(early, "wait")).toEqual(["invoice-wait", "지켜보는 중"]); expect(by(early, "unbilled")).toEqual(["differs", "물어볼 것"]);
    expect(invoiceOnly(early)).toBe(true); expect(invoiceOnly(onlyLead)).toBe(false);
    expect(by(onlyLead, "enough")).toEqual(["lead-wait", "지켜보는 중"]);
    expect(invoiceOnly({ parts: [] })).toBe(false);
    expect(invoiceOnly({ parts: [{ key: "revenue_diff", amount: 5 }] })).toBe(false);   // 매출이 견적보다 많은 것은 계산서를 기다릴 일이 아니다
  });
  // 사용자 카드 2026-12-25 「30일 지나면 물어봄」: 행사 뒤 30일이 지나도록 장부에 전표가 하나도 없는 프로젝트.
  const nov = (end: string | null, rule: string | null, seen: Record<string, { at: string; sig?: string }> = {}) => {
    const u = { code: "a", name: "a", reason: "장부에 전표 없음", end, quote: 100 };
    const v = judgeGaps([{ code: "a", name: "a" }], { uncompared: [u] }, { kept: [], excluded: [] }, { facts: new Map(), seen, closed: {} },
      rule === null ? undefined : { asOf: "20261201", of: new Map([["a", { rule, state: "끝남", why: "까닭" }]]) })[0]!.v;
    return [v.rule, v.state];
  };
  it("전표 없음: 30일까지 지켜보고, 넘으면 묻는다. 계산서에서 이미 묻는 것은 두 번 묻지 않는다", () => {
    expect(nov("20261101", "closed")).toEqual(["no-vouchers-wait", "지켜보는 중"]);
    expect(nov("20261031", "closed")).toEqual(["no-vouchers", "물어볼 것"]);
    expect(nov("20261031", "enough")).toEqual(["no-vouchers", "물어볼 것"]);
    expect(nov("20261031", "lead")).toEqual(["no-vouchers", "물어볼 것"]);   // 팀장 승인이어도 전표가 하나도 없으면 묻는다
    for (const w of ["unbilled", "again", "more", "wait", "billed", "before"]) expect(nov("20261031", w)).toEqual(["no-vouchers-invoice", "지켜보는 중"]);
    expect(nov("20261031", "inv-done")).toEqual(["invoice-done", "끝남"]);
    expect(nov(null, "no-event")).toEqual(["no-event", "판단 못 함"]);
    expect(nov("20261031", null)).toEqual(["not-started", "지켜보는 중"]);   // 지난 보고
  });
  it("전표 없음을 확인함으로 내리면 견적·행사일이 그대로인 동안만 끝남", () => {
    const sig = noVoucherSig({ quote: 100, end: "20261031" });
    expect(nov("20261031", "closed", { [noVoucherKey("a")]: { at: "x", sig } })).toEqual(["no-vouchers", "끝남"]);
    expect(nov("20261030", "closed", { [noVoucherKey("a")]: { at: "x", sig } })).toEqual(["no-vouchers", "물어볼 것"]);
  });
});

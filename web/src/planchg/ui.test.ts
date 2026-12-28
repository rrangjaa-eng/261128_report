import { describe, it, expect } from "vitest";
import { fetchPlanLog, planLogSource } from "./log";
import { planBridge, renderPlanChanges, type PlanCtx, type WeekNow } from "./sheet";
import type { PlanLog } from "../calc/planchanges";
import { projection } from "../report/docs";
import { makeSample } from "../mock/sample";

const T0 = "2026-12-20T01:00:00Z", T1 = "2026-12-30T01:00:00Z";
const L = (t: string, io: string, h: [string, string, number][], x?: string) => ({ t, tn: `가상 ${t}`, f: "102", io, h, ...(x ? { x } : {}) });
const log: PlanLog = { version: 1, from: "2026-12-01T00:00:00Z", at: T1, last: "", lines: {
  "1-2026120101": L("1", "입금", [[T0, "20261224", 500]], T1),
  "2-2026120101": L("2", "지급", [[T0, "20261228", 100], [T1, "20270104", 130]]),
  "3-2026120101": L("3", "입금", [[T0, "20270125", 900]]),
  "4-2026122901": L("4", "지급", [[T1, "20270108", 70]]),
  "5-2026120101": L("5", "지급", [[T0, "20270105", 40], [T1, "20270315", 40]]),
  "6-2026120101": L("6", "지급", [[T0, "20270106", 60]]),
} };
const nowOf = () => ({ at: T1, lines: Object.fromEntries(Object.entries(log.lines).filter(([, v]) => !v.x).map(([k, v]) => { const e = v.h.at(-1)!; return [k, { t: v.t, tn: v.tn, f: v.f, io: v.io, d: e[1], a: e[2] }]; })) });
const paid = [{ date: "20261224", voucher: "9", account: "10800", accountName: "외상매출금", debit: 0, credit: 500 }, { date: "20261224", voucher: "9", account: "10300", accountName: "보통예금", debit: 500, credit: 0 }]
  .map((x) => ({ seq: null, tradeCode: "1", tradeName: "", remark: "", project: "", projectCode: null, wehagoProject: null, ...x })) as never;
const ctx = (today = "20261230"): PlanCtx => ({ log, now: nowOf(), journal: paid, today });
/** 지난 보고: 12/20 기준, 4주 끝 1/16. 지금: 12/30 기준, 4주 끝 1/30. */
function week(): NonNullable<WeekNow> {
  const s = makeSample(), st = { added: new Set<string>() }, plan = [["들어옴", "2026-12-24", 500, 1], ["나감", "2026-12-28", 100, 2], ["나감", "2027-01-05", 40, 5], ["나감", "2027-01-06", 60, 6]] as const;
  s.asOf = "2026-12-30"; s.fourWeeks.weeks = s.fourWeeks.weeks.slice(0, 4).map((w, i) => ({ ...w, ...(i === 3 ? { to: "2027-01-30" } : {}) }));
  delete s.fourWeeks.plan;
  s.lastWeek = { payTotal: 0, opening: s.fourWeeks.opening - 400, low: 0, end4w: projection(s, st).weeks.at(-1)!.end - 1000, overdue: 0, sales: 0, payDate: "2026-12-24", asOf: "2026-12-20", plan: plan.map(([kind, date, amount, t]) => ({ key: `t:${t}`, kind, date, amount, label: "" })) };
  return { m: s, st };
}

describe("지난 보고와 견주기: 4주 끝 잔액이 줄마다 이어진다", () => {
  const b = planBridge(ctx(), week())!, of = (k: string) => b.rows.find((r) => r.tradeCode === k)!;
  it("들어와 빠진 것·미뤄진 것·새로 든 것·4주 밖으로 나간 것", () => {
    expect(of("1")).toMatchObject({ effect: -500, gone: "입출금됨", open: false, why: "12월 24일 통장에 들어와 예정에서 빠졌습니다." });
    expect(of("2")).toMatchObject({ effect: -30, why: "7일 미뤄졌습니다.\n금액이 30원 늘었습니다." });
    expect(of("3")).toMatchObject({ effect: 900, kind: "그대로", why: "한 주가 지나 4주 안에 들어왔습니다." });
    expect(of("4")).toMatchObject({ effect: -70, why: "새로 잡혔습니다." });
    expect(of("5")).toMatchObject({ effect: 40, why: "69일 미뤄졌습니다.\n4주 밖으로 나갔습니다." });
    expect(of("6")).toBeUndefined();   // 양쪽 4주 안에서 그대로
  });
  it("시작 잔액 차이 + 줄마다의 변화 + 줄 없는 나머지 = 4주 끝 잔액 차이", () => {
    const sum = b.rows.reduce((s, r) => s + r.effect, 0);
    expect(sum).toBe(340);
    expect(b.now!.open - b.was!.open + sum + b.rest!).toBe(b.now!.end - b.was!.end);
    expect(b.rest).toBe(1000 - 400 - 340);
  });
  it("출금 날이 기준일과 같은 보고: 그날 출금도 4주 안이다", () => {
    const w = week(), l2: PlanLog = { ...log, lines: { ...log.lines, "7-2026120101": L("7", "지급", [[T0, "20261220", 25]]), "8-2026120101": L("8", "지급", [[T0, "20270301", 15], [T1, "20261230", 15]]) } };
    w.m.lastWeek!.payDate = "2026-12-20"; w.m.fourWeeks.payDate = "2026-12-30";
    const c = { ...ctx(), log: { ...l2, lines: { ...l2.lines, "7-2026120101": { ...l2.lines["7-2026120101"]!, x: T1 } } } };
    c.now = { ...c.now, lines: { ...c.now.lines, "8-2026120101": { t: "8", tn: "가상 8", f: "102", io: "지급", d: "20261230", a: 15 } } };
    const r = planBridge(c, w)!.rows, at = (k: string) => r.find((x) => x.tradeCode === k)!;
    expect(at("7")).toMatchObject({ in4: true, effect: 25 });
    expect(at("8")).toMatchObject({ in4: true, effect: -15 });
    expect(at("8").why).not.toContain("지났는데");
  });
  it("보고가 이미 끝난 것으로 빼 둔 줄은 그 보고에 없던 줄이다: 뒤에 사라져도 변화로 세지 않고, 지금 보고에 남으면 새로 든 것으로 센다", () => {
    const c = ctx(), lines = { ...log.lines, "7-2026120101": L("7", "지급", [[T0, "20270107", 25]], T1), "8-2026120101": L("8", "입금", [[T0, "20270108", 15]]) };
    const nowLines = { ...c.now.lines, "8-2026120101": { t: "8", tn: "가상 8", f: "102", io: "입금", d: "20270108", a: 15 } };
    const r = planBridge({ ...c, log: { ...log, lines }, now: { ...c.now, lines: nowLines } }, week())!.rows, at = (k: string) => r.find((x) => x.tradeCode === k);
    expect(at("7")).toBeUndefined();
    expect(at("8")).toMatchObject({ kind: "새로 생김", firstAmt: null, effect: 15 });
    expect(r.reduce((s, x) => s + x.effect, 0)).toBe(340 + 15);
  });
  it("지금 보고가 이미 끝난 것으로 뺀 줄은 자금계획에 남아 있어도 4주 안으로 세지 않는다", () => {
    const w = week(), plan = [["들어옴", "2027-01-25", 900, 3], ["나감", "2027-01-04", 130, 2], ["나감", "2027-01-08", 70, 4]] as const;
    w.m.fourWeeks.plan = plan.map(([kind, date, amount, t]) => ({ key: `t:${t}`, kind, date, amount, label: "" }));   // 6번(1/6 지급 60)이 빠짐
    const r = planBridge(ctx(), w)!.rows.find((x) => x.tradeCode === "6");
    expect(r).toMatchObject({ kind: "그대로", in4: true, effect: 60 });
    expect(r!.why).toBe("장부에서 이미 나간 것으로 확인되어 이번 보고 일정에서 뺐습니다.");
  });
  it("날짜와 금액이 같은 줄이 둘이면 보고 일정의 원전표(없으면 거래처)로 가려, 실제로 빠진 줄만 빠졌다고 한다", () => {
    for (const ref of [undefined, "0000000009-2026120101"]) {
      const c = ctx(), w = week(), one = (t: string) => ({ t, tn: `가상 ${t}`, f: "102", io: "지급", d: "20270108", a: 70 });
      const now = { ...c.now, lines: { ...c.now.lines, "9-2026120101": one("9") } };   // 4번과 9번이 같은 날 같은 금액, 보고에는 9번만 남음
      w.m.fourWeeks.plan = [{ key: "t:9", ...(ref ? { ref } : {}), kind: "나감", date: "2027-01-08", amount: 70, label: "" }];
      const at = (k: string) => planBridge({ ...c, now }, w)!.rows.find((x) => x.tradeCode === k);
      expect(at("9")).toMatchObject({ effect: -70, kind: "새로 생김" });
      expect(at("4")?.in4 ?? false).toBe(false);
    }
  });
  it("예정일이 장부 기준일과 같으면 지났다고 하지 않고, 하루라도 앞서면 지났다고 한다", () => {
    const c = ctx(), put = (d: string) => planBridge({ ...c, now: { ...c.now, lines: { ...c.now.lines, "2-2026120101": { ...c.now.lines["2-2026120101"]!, d } } } }, week())!.rows.find((x) => x.tradeCode === "2")!.why;
    expect(put("20261230")).not.toContain("지났는데"); expect(put("20261230")).toContain("장부 기준일");
    expect(put("20261229")).toContain("예정일이 지났는데 아직 나가지 않았습니다.");
  });
  it("입금인지 출금인지 모르는 줄은 잔액 변화 0, 들어온다·나간다고 쓰지 않는다", () => {
    const c = ctx(), k = "2-2026120101", lines = { ...log.lines, [k]: { ...log.lines[k]!, io: "" } };
    const r = planBridge({ ...c, log: { ...log, lines }, now: { ...c.now, lines: { ...c.now.lines, [k]: { ...c.now.lines[k]!, io: "", d: "20261229" } } } }, week())!.rows.find((x) => x.key === k)!;
    expect(r.dir).toBeNull(); expect(r.effect).toBe(0); expect(r.why).not.toMatch(/들어오지|나가지/); expect(r.why).toContain("입금인지 출금인지 몰라");
  });
  it("장부에서 까닭을 못 찾은 줄은 노란 줄과 한 줄 글로 알린다", () => {
    const html = renderPlanChanges({ ...ctx(), journal: [] }, week());
    expect(html).toContain("바뀐 5건 중 1건은 까닭을 찾지 못했습니다.");
    expect(html).toMatch(/class="csh-x kid nd" data-x="c-1-/);
    expect(renderPlanChanges(ctx(), week())).toContain("바뀐 5건 모두 까닭을 찾았습니다.");
  });
  it("견줄 지난 보고가 없으면 그 말만 하고, 처음 계획과 견주기는 그대로 보인다", () => {
    const html = renderPlanChanges(ctx(), null);
    expect(html).toContain("견줄 지난 주간 보고의 일정이 없습니다.");
    expect(html).toContain("처음 적힌 계획과 달라진 것");
  });
});

describe("처음 계획과 견주기", () => {
  it("없어진 것의 구분과 기록 시작일, 바뀐 횟수·원전표까지 보인다", () => {
    const html = renderPlanChanges(ctx(), null);
    expect(html).toContain("삭제됨 1건(입출금됨 1)");
    expect(html).toContain("12/01부터 남긴 기록");
    expect(html).toMatch(/data-l="바뀐 횟수">1번/);
    expect(html).toContain("원전표 2-2026120101");
  });
  it("오늘과 다른 해의 날짜에만 해를 붙인다(연도 넘어갈 때 점검 #32)", () => {
    const dec = renderPlanChanges(ctx(), null), jan = renderPlanChanges(ctx("20270102"), null);
    expect(dec).toContain("2027/01/04(월)"); expect(dec).toContain("12/28(월)");
    expect(jan).toContain("2026/12/28(월)"); expect(jan).toContain("2026/12/30");
  });
});

describe("서버가 기록을 끝까지 못 채웠을 때(사후 검토 2026-12-17)", () => {
  it("이미 채운 기록은 쓰고, 서버 알림을 함께 넘긴다", async () => {
    const log = { version: 1, from: "2026-12-01T00:00:00Z", at: "2026-12-01T00:00:00Z", last: "x", lines: {} };
    const orig = globalThis.fetch;
    globalThis.fetch = (async () => new Response(JSON.stringify({ status: 200, log, more: false, warn: "더 채우지 못했습니다" }), { status: 200 })) as typeof fetch;
    try { expect(await fetchPlanLog()).toEqual({ log, error: "더 채우지 못했습니다" }); } finally { globalThis.fetch = orig; }
  });
});

describe("줄 기록은 한 번 받아 함께 쓴다", () => {
  it("동시에 물으면 한 번만 받고, 5분 안에는 받은 것을 준다. 자료가 바뀌었으면 다시 받는다", async () => {
    let n = 0;
    const src = planLogSource(async () => ({ log: { version: 1, from: null, at: `${++n}`, last: "", lines: {} } }));
    expect(src.has()).toBe(false);
    const [a, b] = await Promise.all([src.get(), src.get()]);
    expect([a.log?.at, b.log?.at, n, src.has()]).toEqual(["1", "1", 1, true]);
    expect((await src.get()).log?.at).toBe("1");
    src.expire();
    expect((await src.get()).log?.at).toBe("2");
  });
  it("받는 사이 자료가 바뀌면 앞서 물은 곳도 새로 받은 것을 받는다", async () => {
    const answers: ((at: string) => void)[] = [];
    const src = planLogSource(() => new Promise((ok) => { answers.push((at) => ok({ log: { version: 1, from: null, at, last: "", lines: {} } })); }));
    const first = src.get();
    src.expire();
    const second = src.get();
    answers[1]!("새것"); answers[0]!("옛것");
    expect([(await first).log?.at, (await second).log?.at, (await src.get()).log?.at]).toEqual(["새것", "새것", "새것"]);
    expect(answers).toHaveLength(2);
  });
  it("새로 받기에 실패한 뒤 앞서 물은 답이 늦게 와도 또 받지 않고, 모두 같은 답을 받는다", async () => {
    const answers: ((r: { log: null; error: string } | { log: PlanLog }) => void)[] = [];
    const src = planLogSource(() => new Promise((ok) => { answers.push(ok); }));
    const first = src.get();
    src.expire();
    const second = src.get();
    answers[1]!({ log: null, error: "연결" });
    expect((await second).error).toBe("연결");
    answers[0]!({ log: { version: 1, from: null, at: "옛것", last: "", lines: {} } });
    expect((await first).error).toBe("연결");
    expect(answers).toHaveLength(2);
  });
  it("서버 기록이 새로 채워지면 듣고 있는 화면에 모두 알리고, 화면들은 한 번만 받아 함께 쓴다", async () => {
    let n = 0;
    const src = planLogSource(async () => ({ log: { version: 1, from: null, at: `${++n}`, last: "", lines: {} } }));
    await src.get();
    const heard: Promise<string | null | undefined>[] = [];
    for (let i = 0; i < 2; i++) src.onRenew(() => { heard.push(src.get().then((r) => r.log?.at)); });
    src.renew();
    expect(await Promise.all(heard)).toEqual(["2", "2"]);
  });
  it("못 받았거나 끝까지 못 채운 것은 두고 쓰지 않는다: 다시 물으면 다시 받는다", async () => {
    let n = 0;
    const src = planLogSource(async () => { n++; return { log: null, error: `${n}` }; });
    const [a, b] = await Promise.all([src.get(), src.get()]);
    expect([a.error, b.error]).toEqual(["1", "1"]);
    expect((await src.get()).error).toBe("2");
  });
});

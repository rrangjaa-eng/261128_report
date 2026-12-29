// 매시간 자동 수집(사용자 2026-12-29 「아침 9시부터 저녁 7시까지 한시간에 한번씩」): 언제, 무엇을, 언제 알리는지.
import { describe, it, expect, vi, afterEach } from "vitest";
import { AUTO, autoSteps, autoNotice, inHours, nextSlot } from "../src/autorun.js";
import { COLLECT_GROUPS, bundleSteps } from "../../web/src/collectPlan.ts";

const at = (kst) => Date.parse(`${kst}+09:00`), iso = (t) => new Date(t).toISOString();

describe("시각(서울)", () => {
  it.each([
    ["2026-12-29T08:59:59", "2026-12-29T09:00:00"], ["2026-12-29T09:00:00", "2026-12-29T10:00:00"], ["2026-12-29T14:20:00", "2026-12-29T15:00:00"],
    ["2026-12-29T18:59:59", "2026-12-29T19:00:00"], ["2026-12-29T19:00:00", "2026-12-30T09:00:00"], ["2026-12-31T23:30:00", "2027-01-01T09:00:00"], ["2027-01-01T00:10:00", "2027-01-01T09:00:00"],
  ])("%s 다음은 %s", (now, next) => expect(iso(nextSlot(at(now)))).toBe(iso(at(next))));
  it("하루에 11번", () => {
    let t = at("2026-12-29T00:00:00"), n = 0;
    while ((t = nextSlot(t)) < at("2026-12-30T00:00:00")) n++;
    expect(n).toBe(11);
  });
  it("컴퓨터가 잠들었다 깨어 늦게 울린 것은 그 시간 안이면 받고, 저녁 8시가 넘었으면 받지 않는다", () => {
    expect(inHours(at("2026-12-29T19:40:00"))).toBe(true);
    expect(inHours(at("2026-12-29T20:00:00"))).toBe(false);
    expect(inHours(at("2026-12-29T08:59:00"))).toBe(false);
  });
});

describe("받는 자료", () => {
  const now = at("2026-12-29T14:00:00");
  const got = (t, skip = []) => Object.fromEntries(COLLECT_GROUPS.flatMap((g) => g.sources).filter((s) => !skip.includes(s)).map((s) => [s, { parts: { "year=2026": { at: iso(t), rows: [] } } }]));
  const others = (xs) => xs.filter((x) => /^intranet_.*_(next|prev)$/.test(x)), daily = bundleSteps("day").filter((x) => !others([x]).length);
  it("매일 받는 자료는 방금 받았어도 매시간 다시 받는다. 인트라넷 작년·내년 목록은 그날 받았으면 뺀다", () => {
    expect(autoSteps(got(now - 60e3), now)).toEqual(daily);
    expect(others(bundleSteps("day"))).toHaveLength(3);   // 프로젝트 「내년」 목록은 매주 묶음
    expect(autoSteps(got(now - 24 * 3600e3), now)).toEqual(expect.arrayContaining(bundleSteps("day")));
  });
  it("매주·매달·해마다 받는 자료는 받을 때가 된 것만 더한다", () => {
    expect(autoSteps(got(now - 60e3, ["wehago_card"]), now)).toEqual([...daily, "card"]);
    expect(autoSteps({ ...got(now - 60e3), wehago_loans: { parts: { a: { at: "2026-11-20T00:00:00Z", rows: [] } } } }, now)).toContain("loans");
  });
  it("못 받은 까닭만 남은 자료는 받은 것으로 치지 않는다", () => expect(autoSteps({ ...got(now), wehago_card: { parts: { 진단: { at: iso(now), rows: [] } } } }, now)).toContain("card"));
});

describe("알림", () => {
  const ok = { id: "plan", label: "위하고 자금계획", state: "끝", note: "" }, bad = { ...ok, state: "못 함", note: "로그인" };
  it("다 받았으면 알리지 않는다", () => expect(autoNotice([ok], "")).toEqual({ told: "", notice: null }));
  it("못 받으면 처음 한 번만 알리고, 같은 것이 다음 시간에도 안 되면 다시 알리지 않는다", () => {
    const a = autoNotice([bad], "");
    expect(a.notice.title).toContain("받지 못했습니다");
    expect(autoNotice([bad], a.told)).toEqual({ told: a.told, notice: null });
  });
  it("다시 받은 뒤 또 안 되면 새로 알린다", () => { const a = autoNotice([bad], ""), b = autoNotice([ok], a.told); expect(autoNotice([bad], b.told).notice).not.toBeNull(); });
  it("못 받던 것 가운데 일부만 풀리면 다시 알리지 않고, 새로 안 되는 것이 있으면 알린다", () => {
    const b2 = { ...bad, id: "ledger" };
    expect(autoNotice([bad, { ...b2, state: "끝" }], "plan,ledger")).toEqual({ told: "plan", notice: null });
    expect(autoNotice([bad, b2], "plan").notice).not.toBeNull();
  });
  it("그 자료만 손으로 받아 풀리면 그 기록만 지운다", () => expect(autoNotice([ok], "plan,ledger").told).toBe("ledger"));
  it("멈춘 수집은 알린 기록을 바꾸지 않는다", () => expect(autoNotice([{ ...ok, state: "멈춤" }], "plan")).toEqual({ told: "plan", notice: null }));
});

describe("확장 배경", () => {
  async function boot(state = {}, now = at("2026-12-29T14:00:05"), alarm) {
    vi.useFakeTimers({ now, toFake: ["Date"] });
    vi.resetModules();
    let onAlarm, onExt, onStart; const alarms = alarm ? { [AUTO]: alarm } : {}, notes = [], tabsMade = [];
    globalThis.chrome = {
      runtime: { getManifest: () => ({ version: "0" }), getPlatformInfo: () => {}, onStartup: { addListener: (f) => { onStart = f; } }, onMessage: { addListener: () => {} }, onMessageExternal: { addListener: (f) => { onExt = f; } } },
      storage: { local: { get: async (k) => (typeof k === "string" ? { [k]: structuredClone(state[k]) } : structuredClone(state)), set: async (v) => { Object.assign(state, structuredClone(v)); }, remove: async () => {} }, onChanged: { addListener: () => {} } },
      alarms: { get: async (n) => alarms[n], create: async (n, o) => { alarms[n] = { name: n, scheduledTime: o.when }; }, clear: async (n) => { delete alarms[n]; }, onAlarm: { addListener: (f) => { onAlarm = f; } } },
      action: { setBadgeText: async () => {}, setTitle: async () => {} },
      notifications: { create: (id, o) => { notes.push(o); } },
      tabs: { query: async () => [], create: async (o) => { tabsMade.push(o); throw new Error("창 없음"); }, remove: async () => {}, onUpdated: { addListener: () => {}, removeListener: () => {} } },
      windows: { create: async () => { throw new Error("창 없음"); }, remove: async () => {} },
    };
    await import("../src/background.js");
    await new Promise((r) => setTimeout(r, 0));
    return { state, alarms, notes, fire: () => onAlarm({ name: AUTO }), startup: () => onStart(), sendExt: (m) => new Promise((ok) => { onExt(m, {}, ok); }) };
  }
  afterEach(() => { vi.useRealTimers(); delete globalThis.chrome; });
  const done = (b) => vi.waitFor(async () => { const s = await b.sendExt({ type: "status" }); expect(s.running).toBe(false); expect(s.steps.length).toBeGreaterThan(0); });

  it("켜지면 다음 정각을 맞추고, 이미 맞춰 둔 것은 건드리지 않는다", async () => {
    expect((await boot()).alarms[AUTO].scheduledTime).toBe(at("2026-12-29T15:00:00"));
    expect((await boot({}, undefined, { scheduledTime: 5 })).alarms[AUTO].scheduledTime).toBe(5);
  });
  it("크롬을 다시 켜면 지워진 시각을 다시 맞춘다", async () => {
    const b = await boot(); delete b.alarms[AUTO];
    await b.startup();
    expect(b.alarms[AUTO].scheduledTime).toBe(at("2026-12-29T15:00:00"));
  });
  it("울리면 다음 시각을 맞추고 받기를 시작한다. 받은 때를 남긴다", async () => {
    const { COMPANY_KEY } = await import("../src/auto-lib.js");
    const b = await boot({ [COMPANY_KEY]: "1", captures: {} });
    await b.fire(); await done(b);
    expect(b.alarms[AUTO].scheduledTime).toBe(at("2026-12-29T15:00:00"));
    const s = await b.sendExt({ type: "status" });
    expect(s.auto).toEqual({ on: true, next: iso(at("2026-12-29T15:00:00")), last: iso(at("2026-12-29T14:00:05")), ready: true });
    expect(s.byAuto).toBe(true);
    expect(b.notes).toHaveLength(1);
    await b.fire(); await done(b);
    expect(b.notes).toHaveLength(1);   // 같은 까닭으로 매시간 알리지 않는다
  });
  it("한 번도 모은 적이 없는 PC에서는 스스로 시작하지 않는다(다른 회사를 기억하지 않게)", async () => {
    const b = await boot({ captures: {} });
    await b.fire();
    const s = await b.sendExt({ type: "status" });
    expect(s.steps).toEqual([]); expect(s.auto.ready).toBe(false);
  });
  it("저녁 8시가 넘어 깨어났으면 받지 않고 다음 날 9시를 맞춘다", async () => {
    const { COMPANY_KEY } = await import("../src/auto-lib.js");
    const b = await boot({ [COMPANY_KEY]: "1" }, at("2026-12-29T21:10:00"));
    await b.fire();
    expect((await b.sendExt({ type: "status" })).steps).toEqual([]);
    expect(b.alarms[AUTO].scheduledTime).toBe(at("2026-12-30T09:00:00"));
  });
  it("끄면 시각을 지우고, 다시 켜면 다음 정각을 맞춘다. 끈 것은 확장이 다시 시작해도 남는다", async () => {
    const b = await boot();
    expect((await b.sendExt({ type: "auto", on: false })).auto).toMatchObject({ on: false, next: "" });
    expect(b.alarms[AUTO]).toBeUndefined();
    const c = await boot(b.state);
    expect(c.alarms[AUTO]).toBeUndefined();
    expect((await c.sendExt({ type: "auto", on: true })).auto).toMatchObject({ on: true, next: iso(at("2026-12-29T15:00:00")) });
  });
});

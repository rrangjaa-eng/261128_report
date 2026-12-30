import { describe, it, expect } from "vitest";
import { readInbox } from "./inbox";
import { applyAsk, askRun, lookAgain, NO_WATCH, runHtml, runStep, type InboxRun, type Watch } from "./inboxRun";

const T0 = Date.parse("2031-01-15T05:00:00.000Z"), at = (m: number) => new Date(T0 + m * 60_000).toISOString(), MIN = 60_000;
const run = (state: InboxRun["state"], m?: number): InboxRun => ({ on: true, state, ...(m === undefined ? {} : { askedAt: at(m) }) });
const x = (...ids: string[]) => ids.map((id) => ({ from: "메일" as const, id }));
const step = (w: Watch, r: InboxRun | undefined, ids: string[], readAt?: string, now = T0) => runStep(w, { run: r, items: x(...ids), readAt }, now);

describe("지금 읽기 상태 넘김", () => {
  const pressed = applyAsk({ ...NO_WATCH, run: run("idle") }, { run: run("reading", 0), msg: "" });
  it("누른 뒤 처음 본 목록과 견줘 새 줄만 센다(오래 켜 둔 창의 옛 목록과 견주지 않음)", () => {
    const a = step(pressed, run("reading", 0), ["a", "b"]), b = step(a, run("idle", 0), ["a", "b", "c"], at(1));
    expect(a.msg).toBe(""); expect(b.msg).toBe("새 줄 1건을 「확인할 줄」에 올렸습니다.");
    expect(step(a, run("idle", 0), ["a", "b"], at(1)).msg).toBe("새로 올릴 줄이 없었습니다.");
  });
  it("다른 기기에서 누른 읽기도 끝나면 알린다", () => {
    const a = step({ ...NO_WATCH, run: run("idle") }, run("reading", 0), ["a"]);
    expect(step(a, run("idle", 0), ["a", "b"], at(1)).msg).toContain("새 줄 1건");
  });
  it("상태를 못 읽은 것을 다 읽은 것으로 보지 않는다", () => {
    const a = step(pressed, run("reading", 0), ["a"]);
    for (const b of [runStep(a, null, T0 + MIN), step(a, undefined, ["a"], at(-9), T0 + MIN)]) { expect(b.run?.state).toBe("reading"); expect(b.msg).toBe(""); }
    expect(step(a, run("idle"), ["a"], at(-9)).msg).toBe("");   // 누른 때가 지워짐(시작 실패): 다 읽은 것이 아니다
  });
  it("계속 못 읽어도 끝없이 기다리지 않는다", () => {
    const a = step(pressed, run("reading", 0), ["a"]);
    expect(runStep(a, null, T0 + 19 * MIN).run?.state).toBe("reading");
    expect(runStep(a, null, T0 + 20 * MIN).run?.state).toBe("late");
  });
  it("20분이 지난 뒤에도 이따금 다시 보아, 늦게 끝난 읽기를 알린다", () => {
    const a = step(pressed, run("reading", 0), ["a"]), late = runStep(a, null, T0 + 20 * MIN);
    expect(lookAgain(a, T0)).toBe(20_000); expect(lookAgain(late, T0 + 20 * MIN)).toBe(60_000);
    expect(step(late, run("idle", 0), ["a", "b"], at(1)).msg).toContain("새 줄 1건");
    expect(lookAgain(late, T0 + 180 * MIN)).toBeNull(); expect(lookAgain({ ...NO_WATCH, run: run("idle") }, T0)).toBeNull();
    const opened = step(NO_WATCH, run("late", 0), ["a"]);   // 늦어진 뒤에 연 창
    expect(lookAgain(opened, T0 + 30 * MIN)).toBe(60_000); expect(step(opened, run("idle", 0), ["a", "b"], at(1)).msg).toContain("새 줄 1건");
  });
  it("늦어진 뒤 다시 눌러 실패해도 앞의 읽기가 끝나는지 계속 보고, 끝나면 알린다", () => {
    const late = step(step(pressed, run("reading", 0), ["a"]), run("late", 0), ["a"]), b = step(applyAsk(late, { run: null, msg: "까닭" }), run("late", 0), ["a"]);
    expect(b.msg).toBe("까닭"); expect(lookAgain(b, T0 + 25 * MIN)).toBe(60_000);
    expect(step(b, run("idle", 0), ["a", "b"], at(1)).msg).toContain("새 줄 1건");
  });
  it("적은 때가 지워졌는데 답만 끊겼어도 실패 까닭이 남는다", () => {
    expect(step(applyAsk(NO_WATCH, { run: run("reading", 0), msg: "까닭" }), run("idle"), ["a"], at(-9)).msg).toBe("까닭");
  });
  it("시작하지 못한 것을 지우지도 못했으면 까닭을 읽는 중 글로 덮지 않는다", () => {
    expect(step(applyAsk(NO_WATCH, { run: run("reading", 0), msg: "까닭" }), run("reading", 0), ["a"]).msg).toBe("까닭");
  });
  it("오래 걸려 다시 눌렀는데 시작하지 못하면 그 까닭이 남는다", () => {
    const late = step(step(pressed, run("reading", 0), ["a"]), run("late", 0), ["a"]), failed = applyAsk(late, { run: null, msg: "까닭" });
    expect(step(failed, run("idle"), ["a"], at(-9)).msg).toBe("까닭");
    expect(step(failed, run("late", 0), ["a"], at(-9)).msg).toBe("까닭");
  });
  it("시작하지 못했다고 들었지만 읽고 있으면 실패 글을 지운다", () => {
    expect(step(applyAsk({ ...NO_WATCH, run: run("idle") }, { run: null, msg: "까닭" }), run("reading", 0), ["a"]).msg).toBe("");
  });
  it("답을 못 받았다는 글은 읽는 동안만 남는다", () => {
    const a = step(applyAsk(NO_WATCH, { run: run("reading", 0), msg: "모름" }), run("reading", 0), ["a"]);
    expect(a.msg).toBe("모름"); expect(step(a, run("late", 0), ["a"]).msg).toBe("");
  });
});

describe("지금 읽기 줄", () => {
  const html = (r: InboxRun | null, o: { readAt?: string | undefined; busy?: boolean; msg?: string } = {}) => runHtml({ ...NO_WATCH, run: r, msg: o.msg ?? "" }, "readAt" in o ? o.readAt : at(0), !!o.busy);
  it("어디까지 읽었는지와 단추를 늘 보인다", () => {
    expect(html(run("idle"))).toContain("1. 15. 14:00까지 읽음"); expect(html(run("idle"))).toMatch(/<button[^>]*data-inboxrun[^>]*>지금 읽기/); expect(html(run("idle"))).not.toContain("disabled");
    expect(html(run("idle"), { readAt: undefined })).toContain("지금 읽기");
  });
  it("읽는 동안에는 다시 누를 수 없고 진행을 볼 수 있다", () => {
    const h = html({ ...run("reading", 0), url: "https://claude.ai/code/session_a" });
    expect(h).toContain("disabled"); expect(h).toContain("읽는 중"); expect(h).toContain('href="https://claude.ai/code/session_a"');
    expect(html(run("idle"), { busy: true })).toContain("disabled");
    expect(html(run("reading", 0), { msg: "모름" })).not.toContain("읽는 중");   // 두 글을 겹쳐 말하지 않는다
  });
  it("오래 걸리면 알리고 다시 누를 수 있다", () => {
    expect(html(run("late", 0))).toContain("아직 끝나지 않았습니다"); expect(html(run("late", 0))).not.toContain("disabled");
  });
  it("열쇠가 없으면 단추 대신 까닭을 보인다", () => {
    expect(html({ on: false, state: "idle" })).toContain("열쇠"); expect(html({ on: false, state: "idle" })).not.toContain("<button");
  });
  it("서버에서 이 기능을 알려 주지 않으면 읽은 때만 보인다", () => {
    expect(html(null)).not.toContain("열쇠"); expect(html(null)).toContain("까지 읽음"); expect(html(null, { readAt: undefined })).toBe("");
  });
});

describe("지금 읽기 누르기", () => {
  const server = (body: unknown, status = 200) => { const calls: [unknown, RequestInit | undefined][] = []; return { calls, f: (async (u: unknown, i?: RequestInit) => { calls.push([u, i]); return new Response(JSON.stringify(body), { status }); }) as unknown as typeof fetch }; };
  it("서버에 시작을 부탁한다(이미 읽는 중이어도 같은 줄이 말함)", async () => {
    const s = server({ status: 200, already: true, run: run("reading", 0) });
    expect(await askRun(s.f)).toEqual({ run: run("reading", 0), msg: "" });
    expect(s.calls[0]![0]).toBe("/api/worklog-inbox/run"); expect(s.calls[0]![1]).toMatchObject({ method: "POST", headers: { "x-report-save": "1" } });
  });
  it("답 없음과 실패를 가려 말한다", async () => {
    expect((await askRun(server({ status: 200, unsure: true, run: run("reading", 0) }).f)).msg).toContain("답을 받지 못");
    expect(await askRun(server({ status: 502, error: "열쇠가 맞지 않습니다" }, 502).f)).toEqual({ run: null, msg: "읽기를 시작하지 못했습니다. 열쇠가 맞지 않습니다." });
    expect(await askRun(server({ status: 502, error: "까닭", run: run("reading", 0) }, 502).f)).toEqual({ run: run("reading", 0), msg: "읽기를 시작하지 못했습니다. 까닭." });
    expect((await askRun((async () => { throw new TypeError("Failed to fetch"); }) as unknown as typeof fetch)).msg).toContain("인터넷");
  });
  it("초안과 함께 읽는 중인지도 읽고, 링크는 claude.ai 만", async () => {
    const f = (r: unknown) => readInbox(server({ status: 200, data: null, run: r }).f);
    expect((await f({ ...run("reading", 0), url: "https://claude.ai/code/session_a" }))!.run).toEqual({ ...run("reading", 0), url: "https://claude.ai/code/session_a" });
    expect((await f({ on: true, state: "idle", askedAt: "x", url: "javascript:1" }))!.run).toEqual(run("idle"));
    expect((await f(undefined))!.run).toBeUndefined(); expect((await f({ on: true, state: "?" }))!.run).toBeUndefined();
  });
});

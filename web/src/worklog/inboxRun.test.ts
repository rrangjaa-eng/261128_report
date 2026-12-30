import { describe, it, expect } from "vitest";
import { readInbox } from "./inbox";
import { askRun, newLines, runHtml, runState } from "./inboxRun";

const T0 = Date.parse("2031-01-15T05:00:00.000Z"), at = (m: number) => new Date(T0 + m * 60_000).toISOString();
const st = (m: number, askedAt?: string, readAt?: string) => runState({ on: true, ...(askedAt ? { askedAt } : {}) }, readAt, T0 + m * 60_000);

describe("지금 읽기 상태", () => {
  it("누른 때보다 뒤까지 읽었으면 끝, 아니면 20분까지 읽는 중", () => {
    expect(st(0)).toBe("idle");
    expect(st(5, at(0), at(-300))).toBe("reading");
    expect(st(5, at(0))).toBe("reading");
    expect(st(5, at(0), at(1))).toBe("idle");
    expect(st(20, at(0), at(-300))).toBe("late");
    expect(runState({ on: false }, at(0), T0)).toBe("off");
    expect(runState(null, at(0), T0)).toBe("off");
  });
});

describe("지금 읽기 줄", () => {
  const html = (o: Partial<Parameters<typeof runHtml>[0]>) => runHtml({ run: { on: true }, readAt: at(0), now: T0, busy: false, msg: "", ...o });
  it("어디까지 읽었는지와 단추를 늘 보인다", () => {
    expect(html({})).toContain("1. 15. 14:00까지 읽음"); expect(html({})).toMatch(/<button[^>]*data-inboxrun[^>]*>지금 읽기/); expect(html({})).not.toContain("disabled");
    expect(html({ readAt: undefined })).toContain("지금 읽기");
  });
  it("읽는 동안에는 다시 누를 수 없고 진행을 볼 수 있다", () => {
    const h = html({ readAt: at(-300), run: { on: true, askedAt: at(-2), url: "https://claude.ai/code/session_a" } });
    expect(h).toContain("disabled"); expect(h).toContain("읽는 중"); expect(h).toContain('href="https://claude.ai/code/session_a"');
    expect(html({ busy: true })).toContain("disabled");
  });
  it("오래 걸리면 알리고 다시 누를 수 있다", () => {
    const h = html({ readAt: at(-300), run: { on: true, askedAt: at(-30) } });
    expect(h).toContain("아직 끝나지 않았습니다"); expect(h).not.toContain("disabled");
  });
  it("열쇠가 없으면 단추 대신 까닭을 보인다", () => {
    expect(html({ run: { on: false } })).toContain("열쇠"); expect(html({ run: { on: false } })).not.toContain("<button");
  });
  it("서버에서 이 기능을 알려 주지 않으면(못 읽음) 읽은 때만 보인다", () => {
    expect(html({ run: null })).not.toContain("열쇠"); expect(html({ run: null })).toContain("까지 읽음"); expect(html({ run: null, readAt: undefined })).toBe("");
  });
});

describe("지금 읽기 누르기", () => {
  const server = (body: unknown, status = 200) => { const calls: [unknown, RequestInit | undefined][] = []; return { calls, f: (async (u: unknown, i?: RequestInit) => { calls.push([u, i]); return new Response(JSON.stringify(body), { status }); }) as unknown as typeof fetch }; };
  it("서버에 시작을 부탁한다", async () => {
    const s = server({ status: 200, run: { on: true, askedAt: at(0) } });
    expect(await askRun(s.f)).toEqual({ run: { on: true, askedAt: at(0) }, msg: "" });
    expect(s.calls[0]![0]).toBe("/api/worklog-inbox/run"); expect(s.calls[0]![1]).toMatchObject({ method: "POST", headers: { "x-report-save": "1" } });
  });
  it("이미 읽는 중·답 없음·실패를 가려 말한다", async () => {
    expect((await askRun(server({ status: 200, already: true, run: { on: true, askedAt: at(0) } }).f)).msg).toContain("이미");
    expect((await askRun(server({ status: 200, unsure: true, run: { on: true, askedAt: at(0) } }).f)).msg).toContain("답을 받지 못");
    expect(await askRun(server({ status: 502, error: "열쇠가 맞지 않습니다" }, 502).f)).toEqual({ run: null, msg: "읽기를 시작하지 못했습니다. 열쇠가 맞지 않습니다." });
    expect((await askRun((async () => { throw new TypeError("Failed to fetch"); }) as unknown as typeof fetch)).msg).toContain("인터넷");
  });
  it("새로 온 줄만 센다", () => {
    const x = (id: string) => ({ from: "메일" as const, id });
    expect(newLines([x("a")], [x("a"), x("b")])).toBe("새 줄 1건을 「확인할 줄」에 올렸습니다.");
    expect(newLines([x("a")], [x("a")])).toBe("새로 올릴 줄이 없었습니다.");
  });
  it("초안과 함께 읽는 중인지도 읽고, 링크는 claude.ai 만", async () => {
    const f = (run: unknown) => readInbox(server({ status: 200, data: null, run }).f);
    expect((await f({ on: true, askedAt: at(0), url: "https://claude.ai/code/session_a" }))!.run).toEqual({ on: true, askedAt: at(0), url: "https://claude.ai/code/session_a" });
    expect((await f({ on: true, askedAt: "x", url: "javascript:1" }))!.run).toEqual({ on: true });
    expect((await f(undefined))!.run).toBeUndefined();
  });
});

import { describe, expect, it } from "vitest";
import { askWith, GZIP_MARK, needsLogin, whyFailed } from "./askServer";

const RAW = import.meta.glob(["./**/*.ts", "!./**/*.test.ts"], { query: "?raw", import: "default", eager: true }) as Record<string, string>;
const caught = async (p: Promise<unknown>) => { try { await p; } catch (e) { return e; } throw new Error("실패하지 않음"); };

describe("서버에 말을 거는 한 곳", () => {
  it("로그인이 풀린 답(401)은 다시 로그인하라는 말로 알린다", async () => {
    const e = await caught(askWith(1000, async () => new Response("", { status: 401 }))("/api/me"));
    expect(needsLogin(e)).toBe(true);
    expect(whyFailed(e)).toBe("로그인이 풀렸습니다. 이 화면을 새로고침해 다시 로그인하세요");
  });
  it("로그인 확인(IAP)이 401을 주도록 화면이 부른 것임을 밝히고, 붙여 둔 머리글은 그대로 보낸다", async () => {
    let sent: RequestInit | undefined;
    await askWith(1000, async (_u, i) => { sent = i; return new Response("{}"); })("/api/x", { headers: { accept: "application/json" } });
    expect(sent!.headers).toEqual({ accept: "application/json", "x-requested-with": "XMLHttpRequest" });
    expect(sent!.credentials).toBe("same-origin");
  });
  it("연결이 안 되면 브라우저의 영어 글 대신 인터넷 연결을 보라고 알린다", async () => {
    for (const m of ["Failed to fetch", "Load failed", "NetworkError when attempting to fetch resource."]) {
      const e = await caught(askWith(1000, async () => { throw new TypeError(m); })("/api/x"));
      expect(whyFailed(e)).toBe("서버에 연결하지 못했습니다. 인터넷 연결을 확인하세요");
    }
  });
  it("답이 없으면 정한 시간 뒤 실패로 알린다", async () => {
    const e = await caught(askWith(5, (_u, i) => new Promise((_, no) => { i!.signal!.addEventListener("abort", () => no(i!.signal!.reason)); }))("/api/x"));
    expect(whyFailed(e)).toBe("오래 기다려도 답이 없습니다");
  });
  it("그 밖의 실패는 적힌 까닭 그대로", () => { expect(whyFailed(new Error("서버의 일지 모양이 이상합니다"))).toBe("서버의 일지 모양이 이상합니다"); });
  it("큰 글은 압축해 보내고 작은 글은 그대로 보낸다", async () => {
    const sent: RequestInit[] = [], ask = askWith(1000, async (_u, i) => { sent.push(i!); return new Response("{}"); });
    const big = JSON.stringify({ a: "가나다".repeat(50_000) });
    await ask("/api/worklog", { method: "PUT", body: big });
    await ask("/api/worklog", { method: "PUT", body: "{}" });
    expect((sent[0].headers as Record<string, string>)[GZIP_MARK]).toBe("1");
    const body = sent[0].body as Blob;
    expect(body.size).toBeLessThan(10_000);
    expect(await new Response(body.stream().pipeThrough(new DecompressionStream("gzip"))).text()).toBe(big);
    expect(sent[1].body).toBe("{}");
    expect((sent[1].headers as Record<string, string>)[GZIP_MARK]).toBeUndefined();
  });
  it("이 파일 말고는 서버를 직접 부르지 않는다(시간 제한·까닭 말이 빠지지 않게)", () => {
    // 주석과 따옴표 안의 글을 뺀 뒤 fetch 라는 이름이 남으면 직접 부르거나 넘긴 것이다(꼴을 적는 typeof fetch 는 뺀다).
    const code = (l: string) => l.replace(/"(?:[^"\\]|\\.)*"|\/\*.*?\*\/|\/\/.*$/g, "").replace(/typeof fetch/g, "");
    const bad = Object.entries(RAW).filter(([p]) => p !== "./askServer.ts").flatMap(([p, s]) => s.split("\n")
      .flatMap((l, i) => (/(?<![\w.])fetch\b(?!:)/.test(code(l)) ? [`${p}:${i + 1}`] : [])));
    expect(bad).toEqual([]);
  });
});

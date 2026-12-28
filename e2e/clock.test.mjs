import { readFileSync, readdirSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { installClock, noonOffset } from "./clock.mjs";

// 검사가 도는 사이 서울 자정을 넘으면 만들어 둔 가짜 자료(어제 입력)와 다시 연 화면(오늘)의 날짜가 어긋났다(2026-12-28 23:58 PC 화면 검사 실패).
const seoul = (ms) => new Date(ms + 9 * 3600e3).toISOString();
describe("화면 검사 시계", () => {
  it.each(["2026-12-28T14:58:45Z", "2026-12-28T15:01:55Z", "2026-12-31T14:59:59Z", "2026-12-28T03:00:00Z"])("%s 에 시작해도 같은 서울 날의 낮 12시부터라 검사하는 사이 날짜가 바뀌지 않음", (at) => {
    const t = Date.parse(at), from = t + noonOffset(t);
    expect(seoul(from)).toBe(`${seoul(t).slice(0, 10)}T12:00:00.000Z`);
    expect(seoul(from + 3 * 3600e3).slice(0, 10)).toBe(seoul(t).slice(0, 10));
  });
  it("Date 를 옮겨도 정한 날짜·종류 확인은 그대로, 지금만 옮겨짐", () => {
    const g = { Date }; installClock(3600e3, g);
    expect(Math.abs(g.Date.now() - Date.now() - 3600e3)).toBeLessThan(1000);
    expect(Math.abs(new g.Date().getTime() - g.Date.now())).toBeLessThan(1000);
    expect(new g.Date("2026-12-28T00:00:00Z").toISOString()).toBe("2026-12-28T00:00:00.000Z");
    expect(new g.Date() instanceof Date && new Date() instanceof g.Date).toBe(true);
    expect(g.Date.UTC(2026, 0, 1)).toBe(Date.UTC(2026, 0, 1));
    const once = g.Date; installClock(3600e3, g); expect(g.Date).toBe(once);   // 두 번 불러도 한 번만
  });
  it("가짜 자료를 쓰는 검사는 모두 이 시계를 켜는 server.mjs 를 자료보다 먼저 부른다", () => {
    const dir = new URL("./", import.meta.url), read = (f) => readFileSync(new URL(f, dir), "utf8");
    expect(read("server.mjs").match(/^import .*$/m)[0]).toContain("./clock-on.mjs");
    const bad = readdirSync(dir).filter((f) => f.endsWith(".mjs") && !f.endsWith(".test.mjs") && f !== "server.mjs").filter((f) => {
      const s = read(f), fx = s.indexOf('from "./fixtures.mjs"'), sv = s.indexOf('from "./server.mjs"'); return fx >= 0 && !(sv >= 0 && sv < fx);
    });
    expect(bad).toEqual([]);
  });
});

// 서울 시각 꼴 한 곳(전수 조사 묶음 8): 날짜·시각을 서울로 바꾸는 셈은 calc/util.ts(seoulClock 에서 자른 seoulIso·seoulHm·seoulWhen·seoulStamp)만 한다.
// 예전: 업무일지·백업·첫 화면·위 줄·이체 파일 이름이 저마다 Intl(Asia/Seoul)·「+9시간」을 따로 써서, 같은 시각이 「오후 01:09」·「13:09」·「12. 17. 오전 9:30」처럼 달랐다.
import { describe, expect, it } from "vitest";
import { seoulClock, seoulHm, seoulIso, seoulMidnight, seoulStamp, seoulWhen } from "./calc/util";

type Fs = { readFileSync(p: URL, e: "utf8"): string; readdirSync(p: URL): string[] };
const fs = (await import("node:" + "fs")) as Fs;
const src = new URL("./", import.meta.url);
const walk = (d: string): string[] => fs.readdirSync(new URL(d, src)).flatMap((f) =>
  f.endsWith(".ts") ? (f.endsWith(".test.ts") ? [] : [`${d}${f}`]) : /^[\w-]+$/.test(f) ? walk(`${d}${f}/`) : []);

describe("서울 시각 꼴 한 곳", () => {
  it("seoulClock 하나에서 자른다(24시간, 서머타임 없음)", () => {
    const t = "2026-12-24T04:09:56Z";
    expect(seoulClock(t)).toBe("2026-12-24T13:09:56");
    expect(seoulHm(t)).toBe("13:09");
    expect(seoulIso(t)).toBe("2026-12-24");
    expect(seoulWhen(t)).toBe("12월 24일 13:09");
    expect(seoulWhen("2026-01-01T00:05:00Z")).toBe("1월 1일 09:05");
    expect(seoulStamp(t)).toBe("20261224-1309");
    expect(seoulHm("말이 안 되는 값")).toBe("");
    expect(seoulWhen("x")).toBeNull();
    // 서울 그날 0시(두 꼴 모두)
    expect(seoulMidnight("2026-12-24")).toBe(Date.parse("2026-12-23T15:00:00Z"));
    expect(seoulMidnight("20261224")).toBe(Date.parse("2026-12-23T15:00:00Z"));
  });
  it("calc/util.ts 밖에서 서울 시간대·+9시간 셈을 따로 하지 않는다", () => {
    const hits = walk("").filter((f) => f !== "calc/util.ts").flatMap((f) => fs.readFileSync(new URL(f, src), "utf8").split("\n")
      .map((l, i) => (/Asia\/Seoul|9\s*\*\s*3_?600(e3|_?000)|\+09:00/.test(l) && !/^\s*(\/\/|\*|\/\*\*)/.test(l) ? `${f}:${i + 1}` : "")).filter(Boolean));
    expect(hits).toEqual([]);
  });
});

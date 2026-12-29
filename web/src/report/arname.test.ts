// 매출채권 이름 둘(전수 조사 묶음 7·Q8, 사용자 카드 2026-12-24): 숫자는 그대로 두고 이름만 나눈다.
// 108(외상매출금)만 세는 보고·본인 확인표·경영 살핌·회수 성적표는 「외상매출금」, 결산의 108·110·120 합(대손충당금·신용평가·현금흐름)은
// 「매출채권(외상매출금·받을어음·미수금)」. 예전에는 같은 「매출채권」이 화면마다 다른 금액이었다.
import { describe, expect, it } from "vitest";

type Fs = { readFileSync(p: URL, e: "utf8"): string; readdirSync(p: URL): string[] };
const fs = (await import("node:" + "fs")) as Fs;
const src = new URL("../", import.meta.url);
const read = (f: string) => fs.readFileSync(new URL(f, src), "utf8");
/** 결산(closing/) 밖 모든 화면·계산 코드: 결산만 108·110·120 합을 쓴다. worklog/model.ts 는 업무 분야 예시 낱말, findScreens.ts 는 찾기에서 함께 알아듣는 말(화면에 안 보임)이라 뺀다. */
const walk = (d: string): string[] => fs.readdirSync(new URL(d, src)).flatMap((f) =>
  f.endsWith(".ts") ? (f.endsWith(".test.ts") ? [] : [`${d}${f}`]) : /^[\w-]+$/.test(f) ? walk(`${d}${f}/`) : []);
const AR108 = walk("").filter((f) => !f.startsWith("closing/") && !["worklog/model.ts", "findScreens.ts"].includes(f));

describe("매출채권 이름 둘", () => {
  it("108 만 세는 화면·보고는 「매출채권」이라 부르지 않는다(외상매출금)", () => {
    const hits = AR108.flatMap((f) => read(f).split("\n").map((l, i) => (/매출채권/.test(l) && !/^\s*(\/\/|\*|\/\*\*)/.test(l) ? `${f}:${i + 1}` : "")).filter(Boolean));
    expect(hits).toEqual([]);
  });
  it("결산의 108·110·120 합은 「매출채권(외상매출금·받을어음·미수금)」으로 뜻을 밝힌다", () => {
    expect(read("closing/docs.ts")).toContain("매출채권(외상매출금·받을어음·미수금)");
    expect(read("calc/accounts.ts")).toMatch(/TRADE_RECEIVABLE: readonly CodeSet\[\] = \["receivable", "notesReceivable", "otherReceivable"\]/);
  });
});

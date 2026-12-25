import { describe, it, expect } from "vitest";
import { FIX_KINDS, FIX_NAMES } from "./fixes";
// 수정 종류 이름표는 calc/fixes.ts FIX_NAMES 하나(사용자 카드 2026-12-18 「첫 화면 할 일 이름으로」).
// 다른 파일이 종류 이름을 글자로 다시 적으면(첫 화면·저장점·고르기 창·「직접 정한 것」 표가 서로 다른 이름) 막는다.
type Dirent = { name: string; isDirectory(): boolean };
type Fs = { readFileSync(p: string, e: "utf8"): string; readdirSync(p: string, o: { withFileTypes: true }): Dirent[] };
const fs = (await import("node:" + "fs")) as Fs;
const path = (await import("node:" + "path")) as { join(...p: string[]): string };
const ROOT = new URL("../../../", import.meta.url).pathname;
const files: string[] = [];
const walk = (d: string) => { for (const e of fs.readdirSync(path.join(ROOT, d), { withFileTypes: true })) {
  const p = `${d}/${e.name}`;
  if (e.isDirectory()) walk(p); else if (/\.ts$/.test(e.name) && !/\.test\.ts$/.test(e.name)) files.push(p);
} };
walk("web/src");

describe("수정 종류 이름표 한 곳", () => {
  it("모든 종류에 이름과 단추 글자가 있다", () => {
    for (const k of FIX_KINDS) { expect(FIX_NAMES[k].name).toBeTruthy(); expect(FIX_NAMES[k].act).toBeTruthy(); }
    expect(FIX_NAMES.planPairs.name).toBe("자금계획 대응 전표 선택");
  });
  it("fixes.ts 밖에서 종류 이름표를 다시 적지 않는다", () => {
    // 옛 사본의 이름(짧은 이름·고르기 창 이름)과 「종류: 이름」 꼴 표, 「종류: "이름"」 표 줄
    const bad = /자금계획 짝|출금 전표 짝|확인 완료\(|금액 확인\(이 금액|중복 의심 전표 확인|\b(?:trades|planPairs|vouchers|payDates|amounts):\s*\[?"[^"]+"|종류: "/;
    const hits = files.filter((p) => p !== "web/src/calc/fixes.ts" && bad.test(fs.readFileSync(path.join(ROOT, p), "utf8")));
    expect(hits).toEqual([]);
  });
});

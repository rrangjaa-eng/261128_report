// 저장소에 셸 찌꺼기 파일이 들어가지 않게 막는다(2026-12-17: 「amt(」 빈 파일이 리디렉션 실수로 main 에 들어감).
// 파일 이름에 셸 특수 글자( ( ) < > | & ; $ ` ' " * ? \ 공백 )가 있거나, 맨 위에 빈 파일이 있으면 걸린다.
import { describe, expect, it } from "vitest";

type Cp = { execFileSync(c: string, a: string[], o: { cwd: string; encoding: "utf8" }): string };
type Fs = { statSync(p: string): { size: number } };
const cp = (await import("node:" + "child_process")) as Cp;
const fs = (await import("node:" + "fs")) as Fs;
const repo = new URL("../../", import.meta.url).pathname;

describe("저장소 파일", () => {
  it("셸 찌꺼기 이름·맨 위 빈 파일이 없다", () => {
    const files = cp.execFileSync("git", ["ls-files", "-z"], { cwd: repo, encoding: "utf8" }).split("\0").filter(Boolean);
    expect(files.length).toBeGreaterThan(50);
    const bad = files.filter((f) => /[()<>|&;$`'"*?\\ ]/.test(f) || (!f.includes("/") && !f.startsWith(".") && fs.statSync(repo + f).size === 0));
    expect(bad).toEqual([]);
  });
});

// 저장소에 셸 찌꺼기 파일이 들어가지 않게 막는다(2026-12-17: 「amt(」 빈 파일이 리디렉션 실수로 main 에 들어감).
// 같은 PR로 자기 자신을 가리키는 심볼릭 링크 「node_modules」도 들어감(.gitignore 의 「node_modules/」는 폴더만 막고 링크 파일은 못 막음) → .gitignore 는 「node_modules」, 링크 파일은 아래 검사가 막는다.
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
  it("심볼릭 링크를 올리지 않는다(node_modules 링크 등)", () => {
    const links = cp.execFileSync("git", ["ls-files", "-s", "-z"], { cwd: repo, encoding: "utf8" }).split("\0").filter((l) => l.startsWith("120000 ")).map((l) => l.split("\t")[1]);
    expect(links).toEqual([]);
  });
  // 화면 사진·받은 엑셀·pdf 에는 실제 회사 자료가 보일 수 있다. 2026-12-26 확인용 화면 사진이 커밋에 섞여 올라간 일을 다시 막는다.
  const KINDS = ["png", "jpg", "jpeg", "webp", "gif", "pdf", "xls", "xlsx", "csv"];
  it("화면 사진·자료 사본이 올라가 있지 않다", () => {
    const files = cp.execFileSync("git", ["ls-files", "-z"], { cwd: repo, encoding: "utf8" }).split("\0");
    expect(files.filter((f) => new RegExp(`\\.(${KINDS.join("|")})$`, "i").test(f) || /(^|\/)latest\.json/.test(f))).toEqual([]);
  });
  it("git add 로 통째로 담아도 화면 사진·자료 사본은 섞이지 않는다(.gitignore)", () => {
    const names = [...KINDS.map((k) => `v/shot.${k}`), "latest.json"];
    expect(cp.execFileSync("git", ["check-ignore", "--no-index", ...names], { cwd: repo, encoding: "utf8" }).trim().split("\n")).toEqual(names);
  });
});

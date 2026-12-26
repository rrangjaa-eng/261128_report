// 규칙 문서는 주제별 파일로 둔다(사용자 승인 2026-12-27). 한 파일이 187KB 까지 커져 일마다 전부 읽던 것을 막는다.
// 새 주제나 규칙을 첫 문서(docs/RULES.md)에 쌓거나, 차례에 없는 규칙 파일을 만들면 걸린다.
import { describe, expect, it } from "vitest";

type Fs = { readFileSync(p: string, e: "utf8"): string; readdirSync(p: string): string[] };
const fs = (await import("node:" + "fs")) as Fs;
const repo = new URL("../../", import.meta.url).pathname;
const index = fs.readFileSync(`${repo}docs/RULES.md`, "utf8");
const heads = (s: string) => s.split("\n").filter((l) => /^#{1,6} /.test(l));

describe("규칙 문서", () => {
  it("차례에 적힌 파일과 docs/rules 의 파일이 같다", () => {
    const listed = [...index.matchAll(/\]\(rules\/([^)]+)\)/g)].map((m) => m[1]);
    expect([...new Set(listed)].sort()).toEqual(fs.readdirSync(`${repo}docs/rules`).sort());
  });
  it("첫 문서가 짚은 규칙 이름이 그 파일에 있다", () => {
    const rows = [...index.matchAll(/^- \[[^\]]+\]\(rules\/([^)]+)\) (.+)$/gm)];
    expect(rows.length).toBeGreaterThan(0);
    for (const [, f, names] of rows) {
      const body = fs.readFileSync(`${repo}docs/rules/${f}`, "utf8");
      for (const n of names.replace(/\(.*\)$/, "").split("·「")) expect(body, `${f} ${n}`).toContain(`| ${n.replace(/^「|」$/g, "")}`);
    }
  });
  it("첫 문서에는 차례와 모든 일에 쓰는 규칙만 있다", () => {
    expect(heads(index)).toEqual(["# 규칙", "## 차례", "## 1. 쓰는 사람과 성공 기준", "## 9. 보안", "## 10. 정해 둔 기준값"]);
  });
  it("같은 절이 두 파일에 있지 않다", () => {
    const all = [index, ...fs.readdirSync(`${repo}docs/rules`).map((f) => fs.readFileSync(`${repo}docs/rules/${f}`, "utf8"))].flatMap(heads).filter((h) => h.startsWith("## "));
    expect(all.length).toBeGreaterThan(8);
    expect(all.filter((h, i) => all.indexOf(h) !== i)).toEqual([]);
  });
});

describe("자동 검사", () => {
  // push 와 pull_request 를 모든 가지에 걸면 PR 을 고칠 때마다 같은 검사가 두 번 돈다.
  it("가지는 PR 에서 한 번, main 은 합쳐질 때 한 번 검사한다", () => {
    const yml = fs.readFileSync(`${repo}.github/workflows/deploy.yml`, "utf8");
    const on = yml.slice(yml.indexOf("\non:"), yml.indexOf("\npermissions:")).trim();
    expect(on).toContain("  push:\n    branches: [main]\n");
    expect(on).toContain("  pull_request:");
    expect(yml).toContain("  deploy:\n    needs: check\n");
    expect(yml).toContain("if: github.event_name == 'push' && github.ref == 'refs/heads/main'");
  });
});

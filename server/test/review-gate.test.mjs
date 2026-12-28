// 자동 검토가 끝나기 전에 머지되는 일을 막는 검사(scripts/review-gate.mjs).
// 2026-12-28: 코덱스 지적을 보기 전에 PR 세 개가 머지돼, 지적을 배포 뒤에야 고쳤다.
import { describe, it, expect } from "vitest";
import { readFileSync, readdirSync } from "node:fs";
import { resolve } from "node:path";
import { allComments, gate, reviewOf, CONTEXT, REVIEWER_ID } from "../../scripts/review-gate.mjs";

const SHA = "a".repeat(40), OLD = "b".repeat(40);
const part = (status, commit_sha = SHA) => ({ commit_sha, status, has_any_findings: null, has_unresolved_findings: null });
const note = (code, security, id = REVIEWER_ID) => ({ user: { id },
  body: `<!-- codex-pull-request-review-summary -->\n<!-- codex-review-state:v1 ${JSON.stringify({ code_review: code, security_review: security })} -->\n표` });

describe("검토 상태 읽기", () => {
  it("이 커밋의 코드·보안 검토가 모두 끝나야 끝난 것이다", () => {
    expect(reviewOf([note(part("completed"), part("completed"))], SHA)).toBe("done");
    expect(reviewOf([note(part("completed"), part("running"))], SHA)).toBe("waiting");
    expect(reviewOf([note(part("running"), part("completed"))], SHA)).toBe("waiting");
  });
  it("보안 검토를 켜지 않은 때는 코드 검토만 본다", () => {
    expect(reviewOf([note(part("completed"), undefined)], SHA)).toBe("done");
  });
  it("보안 검토가 아직 시작하지 않은 때(빈 상태)는 기다린다", () => {
    expect(reviewOf([note(part("completed"), part(null, null))], SHA)).toBe("waiting");
  });
  it("댓글이 100개를 넘어도 끝까지 읽는다", async () => {
    const all = [...Array.from({ length: 200 }, (_, i) => ({ id: i })), note(part("completed"), part("completed"))], asked = [];
    const read = async (page) => { asked.push(page); return all.slice((page - 1) * 100, page * 100); };
    expect(reviewOf(await allComments(read), SHA)).toBe("done");
    expect(asked).toEqual([1, 2, 3]);
  });
  it("앞 커밋의 검토는 이 커밋의 검토가 아니다", () => {
    expect(reviewOf([note(part("completed", OLD), part("completed", OLD))], SHA)).toBe("waiting");
    expect(reviewOf([note(part("completed"), part("completed", OLD))], SHA)).toBe("waiting");
  });
  it("남이 같은 꼴로 쓴 댓글과 읽을 수 없는 댓글은 믿지 않는다", () => {
    expect(reviewOf([note(part("completed"), part("completed"), 1)], SHA)).toBe("waiting");
    expect(reviewOf([{ user: { id: REVIEWER_ID }, body: "<!-- codex-review-state:v1 {깨짐 -->" }], SHA)).toBe("waiting");
    expect(reviewOf([], SHA)).toBe("waiting");
  });
});

/** 가짜 GitHub: 읽을 때마다 pages 의 다음 댓글 목록을 준다. 시각은 기다린 만큼만 흐른다. */
function fake(pages) {
  const statuses = []; let at = 0, i = 0;
  return { statuses, waited: () => at, io: {
    comments: async () => { const p = pages[Math.min(i++, pages.length - 1)]; if (p instanceof Error) throw p; return p; },
    setStatus: async (state, description) => { statuses.push([state, description]); },
    sleep: async (ms) => { at += ms; }, now: () => at } };
}
const pr = (over = {}) => ({ action: "ready_for_review", draft: false, sha: SHA, ...over });

describe("머지 조건 표시", () => {
  it("검토가 끝날 때까지 막아 두었다가 끝나면 푼다", async () => {
    const f = fake([[], [note(part("running"), part("running"))], [note(part("completed"), part("completed"))]]);
    await gate(pr(), f.io);
    expect(f.statuses.map((s) => s[0])).toEqual(["pending", "success"]);
  });
  it("15분 동안 끝나지 않으면 「응답 없음」을 적고 푼다", async () => {
    const f = fake([[]]);
    await gate(pr(), f.io);
    expect(f.statuses.map((s) => s[0])).toEqual(["pending", "success"]);
    expect(f.statuses[1][1]).toContain("응답 없음");
    expect(f.waited()).toBeGreaterThanOrEqual(15 * 60_000);
    expect(f.waited()).toBeLessThan(16 * 60_000);
  });
  it("댓글을 잠깐 못 읽어도 이어서 본다", async () => {
    const f = fake([new Error("502"), [note(part("completed"), part("completed"))]]);
    await gate(pr(), f.io);
    expect(f.statuses.at(-1)[0]).toBe("success");
    expect(f.statuses.at(-1)[1]).not.toContain("응답 없음");
  });
  it("초안은 표시하지 않는다(표시가 없으면 머지가 막혀 있다)", async () => {
    const f = fake([[]]);
    await gate(pr({ action: "opened", draft: true }), f.io);
    expect(f.statuses).toEqual([]);
  });
  it("검토 뒤 올린 새 커밋은 다시 검토받기 전까지 막고, 시간이 지나도 풀지 않는다", async () => {
    const f = fake([[note(part("completed", OLD), part("completed", OLD))]]);
    await gate(pr({ action: "synchronize" }), f.io);
    expect(f.statuses.map((s) => s[0])).toEqual(["pending"]);
    expect(f.statuses[0][1]).toContain("초안");
    expect(f.waited()).toBe(0);
  });
  it("닫았다 다시 연 PR 은 검토가 시작되지 않으니, 시간이 지나도 풀지 않는다", async () => {
    const f = fake([[note(part("completed", OLD), part("completed", OLD))]]);
    await gate(pr({ action: "reopened" }), f.io);
    expect(f.statuses.map((s) => s[0])).toEqual(["pending"]);
    expect(f.waited()).toBe(0);
  });
  it("이미 검토받은 커밋이면 새 커밋·다시 열기 때도 바로 푼다", async () => {
    for (const action of ["reopened", "synchronize"]) {
      const f = fake([[note(part("completed"), part("completed"))]]);
      await gate(pr({ action }), f.io);
      expect(f.statuses.map((s) => s[0])).toEqual(["success"]);
    }
  });
  it("막는 표시를 적는 사이에 검토가 끝나 다른 실행이 풀었으면, 그 표시를 덮은 채 끝내지 않는다", async () => {
    for (const action of ["synchronize", "reopened"]) {
      const f = fake([[], [note(part("completed"), part("completed"))]]);
      await gate(pr({ action }), f.io);
      expect(f.statuses.map((s) => s[0])).toEqual(["pending", "success"]);
    }
  });
  it("표시를 적다 잠깐 실패해도 다시 적고, 계속 실패하면 오류로 끝난다", async () => {
    const f = fake([[note(part("completed"), part("completed"))]]);
    const write = f.io.setStatus; let fails = 2;
    f.io.setStatus = async (...a) => { if (a[0] === "success" && fails-- > 0) throw new Error("502"); return write(...a); };
    await gate(pr(), f.io);
    expect(f.statuses.at(-1)[0]).toBe("success");
    f.io.setStatus = async () => { throw new Error("403"); };
    await expect(gate(pr(), f.io)).rejects.toThrow("403");
  });
  it("표시 글은 GitHub 한도(140자) 안이다", async () => {
    for (const p of [pr(), pr({ action: "synchronize" })]) {
      const f = fake([[]]); await gate(p, f.io);
      for (const [, text] of f.statuses) expect(text.length).toBeLessThanOrEqual(140);
    }
  });
});

describe("설정", () => {
  const yml = readFileSync(resolve(import.meta.dirname, "../../.github/workflows/review-gate.yml"), "utf8");
  it("GitHub 이 공개 저장소에서 막는 계기(pull_request_target)를 어느 검사도 쓰지 않는다", () => {
    // 2026-12-28: 이 계기로 만든 검사가 시작도 못 해, 규칙을 켜자 모든 PR 의 머지가 막혔다.
    const dir = resolve(import.meta.dirname, "../../.github/workflows");
    for (const f of readdirSync(dir)) expect(readFileSync(resolve(dir, f), "utf8"), f).not.toMatch(/^\s*pull_request_target:/m);
    expect(yml).toMatch(/^ {2}pull_request:/m);
  });
  it("PR 이 고친 스크립트가 아니라 합칠 가지의 스크립트로 확인하고, 표시 말고는 쓰지 못한다", () => {
    expect(yml).toContain("ref: ${{ github.event.pull_request.base.ref }}");
    expect(yml.match(/: write/g)).toEqual([": write"]);
    expect(yml).toContain("statuses: write");
    expect(yml).not.toMatch(/npm /);
  });
  it("검토가 시작되거나 커밋이 바뀌는 때마다 돌고, 다른 커밋·다른 계기의 실행은 서로 멈추지 않는다", () => {
    expect(yml).toContain("types: [opened, reopened, ready_for_review, synchronize]");
    expect(yml).toContain("group: review-gate-${{ github.event.pull_request.head.sha }}-${{ github.event.action }}");
  });
  it("GitHub 규칙 파일이 요구하는 이름과 검사가 적는 이름이 같다", () => {
    const rule = JSON.parse(readFileSync(resolve(import.meta.dirname, "../../.github/main-ruleset.json"), "utf8"));
    const of = (t) => rule.rules.find((r) => r.type === t).parameters;
    expect(of("required_status_checks").required_status_checks.map((c) => c.context)).toEqual(["check", CONTEXT]);
    expect(of("pull_request").required_review_thread_resolution).toBe(true);
    expect(rule.bypass_actors).toEqual([]);
    expect(rule.enforcement).toBe("active");
  });
});

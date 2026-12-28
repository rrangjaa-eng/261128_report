// 자동 검사(deploy.yml)의 판정(scripts/ci-check.mjs)과 설정.
// 머지 규칙은 이름이 check 인 검사 하나만 본다. 검사를 나누거나 건너뛰어도 그 하나가 거짓으로 통과하거나 사라지지 않아야 한다.
import { describe, it, expect } from "vitest";
import { spawnSync } from "node:child_process";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { passedBefore, passName, verdict } from "../../scripts/ci-check.mjs";

const at = (p) => resolve(import.meta.dirname, "../..", p);
const YML = readFileSync(at(".github/workflows/deploy.yml"), "utf8");
const RUN = readFileSync(at("e2e/run.mjs"), "utf8");
const PKG = JSON.parse(readFileSync(at("package.json"), "utf8")).scripts;
/** 설정에서 일 하나의 글. */
const job = (name) => {
  const from = YML.indexOf(`\n  ${name}:\n`);
  expect(from, name).toBeGreaterThan(0);
  const next = YML.slice(from + 1).search(/\n {2}[a-z]+:\n/);
  return next < 0 ? YML.slice(from) : YML.slice(from, from + 1 + next);
};

describe("모으는 검사(check)의 판정", () => {
  const needs = (same, unit, screen, passed = "") => ({ same: { result: same, outputs: { passed } }, unit: { result: unit, outputs: {} }, screen: { result: screen, outputs: {} } });
  it("나눈 검사가 모두 성공해야 통과한다", () => {
    expect(verdict(needs("skipped", "success", "success"))).toBe(true);
    expect(verdict(needs("success", "success", "success", "false"))).toBe(true);
  });
  it("하나라도 실패·취소·건너뜀이면 막는다", () => {
    for (const bad of ["failure", "cancelled", "skipped"]) {
      expect(verdict(needs("skipped", bad, "success")), bad).toBe(false);
      expect(verdict(needs("skipped", "success", bad)), bad).toBe(false);
    }
    expect(verdict(needs("skipped", "skipped", "skipped"))).toBe(false);
  });
  it("같은 코드가 이미 통과했다고 확인했을 때만 건너뛴 것을 통과로 본다", () => {
    expect(verdict(needs("success", "skipped", "skipped", "true"))).toBe(true);
    expect(verdict(needs("success", "skipped", "skipped", "false"))).toBe(false);
    expect(verdict(needs("failure", "skipped", "skipped", "true"))).toBe(false);
    expect(verdict(needs("success", "failure", "skipped", "true"))).toBe(false);
  });
  it("같은 코드 확인이 실패해도 검사를 모두 돌려 성공했으면 통과한다", () => {
    expect(verdict(needs("failure", "success", "success"))).toBe(true);
  });
  it("명령으로 돌리면 막을 때 실패로 끝난다", () => {
    const run = (n) => spawnSync("node", [at("scripts/ci-check.mjs"), "verdict"], { env: { ...process.env, NEEDS: JSON.stringify(n) } }).status;
    expect(run(needs("skipped", "success", "success"))).toBe(0);
    expect(run(needs("skipped", "success", "cancelled"))).toBe(1);
  });
});

describe("같은 코드가 이미 통과했는지", () => {
  const TREE = "a".repeat(40), REPO = 7;
  const mark = (o = {}) => ({ name: passName(TREE), expired: false, workflow_run: { id: 1, repository_id: REPO, head_repository_id: REPO }, ...o });
  const good = { path: ".github/workflows/deploy.yml", event: "pull_request", status: "completed", conclusion: "success" };
  const ask = (marks, run = good) => passedBefore(TREE, REPO, { marks: async () => marks, run: async () => run });
  it("코드가 꼭 같고 그 검사가 끝까지 성공했을 때만 그렇다고 한다", async () => {
    expect(await ask([mark()])).toBe(true);
    expect(await ask([])).toBe(false);
    expect(await ask([mark({ name: passName("b".repeat(40)) })])).toBe(false);
  });
  it("지워진 표시와 실패하거나 끝나지 않은 검사는 믿지 않는다", async () => {
    expect(await ask([mark({ expired: true })])).toBe(false);
    expect(await ask([mark()], { ...good, conclusion: "failure" })).toBe(false);
    expect(await ask([mark()], { ...good, status: "in_progress", conclusion: null })).toBe(false);
  });
  it("다른 저장소에서 온 PR 과 다른 설정이 남긴 표시는 믿지 않는다", async () => {
    expect(await ask([mark({ workflow_run: { id: 1, repository_id: REPO, head_repository_id: 8 } })])).toBe(false);
    expect(await ask([mark()], { ...good, path: ".github/workflows/other.yml" })).toBe(false);
    expect(await ask([mark()], { ...good, event: "workflow_dispatch" })).toBe(false);
  });
  it("앞의 표시를 믿을 수 없으면 다음 표시를 본다", async () => {
    const runs = { 1: { ...good, conclusion: "cancelled" }, 2: good };
    const marks = [mark(), mark({ workflow_run: { id: 2, repository_id: REPO, head_repository_id: REPO } })];
    expect(await passedBefore(TREE, REPO, { marks: async () => marks, run: async (id) => runs[id] })).toBe(true);
  });
});

describe("검사 설정(deploy.yml)", () => {
  it("check 는 앞 검사가 어떻게 끝났든 돌아서 직접 판정한다(건너뛴 필수 검사는 GitHub 이 통과로 본다)", () => {
    const check = job("check");
    expect(check).toContain("    needs: [same, unit, screen]\n    if: always()\n");
    expect(check).toContain("NEEDS: ${{ toJSON(needs) }}");
    expect(check).toContain("node scripts/ci-check.mjs verdict");
    expect(check.slice(0, check.indexOf("통과 표시 남기기"))).not.toContain("continue-on-error");
  });
  it("통과 표시는 판정 뒤, 검사를 실제로 돌리는 PR 에서만 같은 이름으로 남긴다", () => {
    const check = job("check");
    expect(check.indexOf("upload-artifact")).toBeGreaterThan(check.indexOf("ci-check.mjs verdict"));
    expect(check).toMatch(/if: github\.event_name == 'pull_request'\n\s+continue-on-error: true\n\s+uses: actions\/upload-artifact/);
    expect(check).toContain(`name: ${passName("${{ steps.tree.outputs.tree }}")}\n`);
  });
  it("같은 코드 확인은 main 에서만 하고, 확인이 실패하면 검사를 돌린다", () => {
    expect(job("same")).toContain("    if: github.event_name == 'push'\n");
    for (const n of ["unit", "screen"]) expect(job(n)).toContain("    needs: same\n    if: ${{ !cancelled() && needs.same.outputs.passed != 'true' }}\n");
  });
  it("배포는 check 가 성공한 main 에서만 하고, 건너뛴 앞 검사 때문에 함께 건너뛰지 않는다", () => {
    expect(job("deploy")).toContain("    needs: check\n    if: ${{ !cancelled() && needs.check.result == 'success' && github.event_name == 'push' && github.ref == 'refs/heads/main' }}\n");
  });
  it("PR 에 새 커밋이 오면 옛 검사를 멈추고, main 은 멈추거나 줄 세우지 않는다", () => {
    const head = YML.slice(0, YML.indexOf("\njobs:"));
    expect(head).toContain("concurrency:\n  group: check-${{ github.event.pull_request.number || github.run_id }}\n  cancel-in-progress: ${{ github.event_name == 'pull_request' }}\n");
  });
  it("계산 시험과 화면 크기마다의 검사, 저장 흐름 검사가 빠짐없이 돈다", () => {
    for (const s of ["npm run typecheck", "npm test", "npm run build"]) expect(job("unit")).toContain(`- run: ${s}\n`);
    const names = [...RUN.slice(RUN.indexOf("const ALL_VIEWPORTS"), RUN.indexOf("const VIEWPORTS")).matchAll(/name: "(\w+)"/g)].map((m) => m[1]);
    expect(names).toEqual(["pc", "phone"]);
    const screen = job("screen");
    for (const n of names) expect(screen).toContain(`E2E_VP=${n} npm run e2e:screen`);
    expect(screen).toContain("npm run e2e:flow");
    expect(screen).toContain("      - run: ${{ matrix.run }}\n");
    // 실패를 삼키면 check 가 성공으로 읽는다.
    for (const n of ["unit", "screen"]) expect(job(n)).not.toContain("continue-on-error");
    expect(PKG.e2e).toBe("npm run e2e:screen && npm run e2e:text && npm run e2e:flow");
    expect(screen).toContain("npm run e2e:text");   // 그려진 화면의 긴 글 찾기
    for (const f of ["submission", "who", "concurrent", "cross-device", "other-pc", "settings-backup", "intranet-pages"]) expect(PKG["e2e:flow"]).toContain(`node e2e/${f}.mjs`);
  });
  it("없는 화면 크기를 적으면 0건으로 통과하지 않고 실패한다", () => {
    const r = spawnSync("node", [at("e2e/run.mjs")], { encoding: "utf8", env: { ...process.env, E2E_VP: "tablet", E2E_DIST: "/nonexistent" } });
    expect(r.status).toBe(2);
    expect(r.stderr).toContain("E2E_VP");
  });
});

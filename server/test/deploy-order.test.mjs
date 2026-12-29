// 배포 순서 검사(scripts/deploy-order.sh)를 가짜 gcloud 와 임시 git 저장소로 돌린다.
// 검사가 늦게 끝난 옛 판이 새 판을 덮은 일(2026-12-28)이 다시 생기지 않게 막는다.
import { describe, it, expect, beforeAll, afterAll } from "vitest";
import { execFileSync, spawnSync } from "node:child_process";
import { chmodSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";

const TOOL = resolve(import.meta.dirname, "../../scripts/deploy-order.sh");
const YML = readFileSync(resolve(import.meta.dirname, "../../.github/workflows/deploy.yml"), "utf8");
let dir, repo, older, newer, side;
const git = (...a) => execFileSync("git", ["-C", repo, "-c", "user.name=t", "-c", "user.email=t@example.com", "-c", "commit.gpgsign=false", ...a], { encoding: "utf8" }).trim();
const commit = (m) => { git("commit", "-q", "--allow-empty", "-m", m); return git("rev-parse", "HEAD"); };

beforeAll(() => {
  dir = mkdtempSync(join(tmpdir(), "deploy-order-"));
  repo = join(dir, "repo"); mkdirSync(repo); mkdirSync(join(dir, "bin"));
  git("init", "-q");
  const first = commit("처음"); older = commit("먼저 합친 판"); newer = commit("나중에 합친 판");
  git("checkout", "-q", first); side = commit("갈라진 판");
  // 서비스는 services.json, 리비전에 적힌 커밋은 <리비전>.commit 에서 읽는 가짜 gcloud.
  writeFileSync(join(dir, "bin/gcloud"), `#!/usr/bin/env bash
case "$*" in
  "run services describe svc --region r --project p --format json") ;;
  "run revisions describe "*" --region r --project p --format value(metadata.labels.commit)") ;;
  *) echo "모르는 명령: $*" >&2; exit 64 ;;
esac
if [ "$2" = services ]; then
  if [ -f "$FAKE/services.err" ]; then cat "$FAKE/services.err" >&2; exit 1; fi
  cat "$FAKE/services.json"
else cat "$FAKE/$4.commit"; fi
`);
  chmodSync(join(dir, "bin/gcloud"), 0o755);
});
afterAll(() => rmSync(dir, { recursive: true, force: true }));

let n = 0;
/** 지금 사이트가 보여 주는 판(traffic)의 커밋이 commits 일 때, sha 를 배포할지 묻는다. */
function ask(sha, { traffic = [], commits = {}, err = "" } = {}) {
  const fake = join(dir, `case-${n++}`); mkdirSync(fake);
  writeFileSync(join(fake, "services.json"), JSON.stringify({ status: { traffic } }));
  if (err) writeFileSync(join(fake, "services.err"), err);
  for (const [rev, commit] of Object.entries(commits)) writeFileSync(join(fake, `${rev}.commit`), `${commit}\n`);
  const out = join(fake, "out"); writeFileSync(out, "");
  const r = spawnSync("bash", [TOOL], { cwd: repo, encoding: "utf8",
    env: { ...process.env, PATH: `${join(dir, "bin")}:${process.env.PATH}`, FAKE: fake, GITHUB_OUTPUT: out, GITHUB_SHA: sha, SERVICE: "svc", REGION: "r", PROJECT: "p" } });
  const kv = Object.fromEntries(readFileSync(out, "utf8").trim().split("\n").filter(Boolean).map((l) => l.split("=")));
  return { code: r.status, out: kv.deploy ? `deploy=${kv.deploy}` : "", live: kv.live ?? "", log: r.stdout + r.stderr };
}
const live = (sha) => ({ traffic: [{ revisionName: "rev-1", percent: 100 }], commits: { "rev-1": sha } });

describe("배포 순서", () => {
  it("사이트에 더 새 판이 올라가 있으면 옛 판은 건너뛴다", () => {
    expect(ask(older, live(newer))).toMatchObject({ code: 0, out: "deploy=false" });
  });
  it("더 새 판과 같은 판(다시 돌리기)은 배포한다", () => {
    expect(ask(newer, live(older))).toMatchObject({ code: 0, out: "deploy=true" });
    expect(ask(newer, live(newer))).toMatchObject({ code: 0, out: "deploy=true" });
  });
  it("서로 앞뒤가 아닌 판은 배포한다", () => {
    expect(ask(newer, live(side))).toMatchObject({ code: 0, out: "deploy=true" });
  });
  it("마지막에 만든 판이 아니라 실제로 보여 주는 판과 견준다(되돌린 뒤)", () => {
    const traffic = [{ revisionName: "rev-2", percent: 0, tag: "x" }, { revisionName: "rev-1", percent: 100 }];
    expect(ask(newer, { traffic, commits: { "rev-1": older, "rev-2": newer } }).out).toBe("deploy=true");
    expect(ask(older, { traffic, commits: { "rev-1": newer, "rev-2": older } }).out).toBe("deploy=false");
  });
  it("되돌릴 곳으로 실제로 보여 주는 판을 알려 준다(준비됐지만 확인에 실패한 판이 아님)", () => {
    const traffic = [{ revisionName: "rev-2", percent: 0, tag: "x" }, { revisionName: "rev-1", percent: 100 }];
    expect(ask(newer, { traffic, commits: { "rev-1": older } }).live).toBe("rev-1");
    expect(ask(newer, { err: "Cannot find service [svc]" }).live).toBe("");
  });
  it("서비스가 아직 없으면(첫 배포) 배포한다", () => {
    expect(ask(newer, { err: "ERROR: (gcloud.run.services.describe) Cannot find service [svc]" })).toMatchObject({ code: 0, out: "deploy=true" });
  });
  it("지금 판을 읽지 못하면 견주지 못한 채 배포하지 않고 실패로 알린다", () => {
    const r = ask(newer, { err: "ERROR: PERMISSION_DENIED" });
    expect(r.code).not.toBe(0); expect(r.out).toBe(""); expect(r.log).toContain("PERMISSION_DENIED");
  });
  it("지금 판의 커밋을 알 수 없으면 경고를 남기고 배포한다", () => {
    for (const tag of ["", "0".repeat(40)]) {
      const r = ask(newer, live(tag));
      expect(r).toMatchObject({ code: 0, out: "deploy=true" }); expect(r.log).toContain("::warning::");
    }
  });
});

describe("배포 설정(deploy.yml)", () => {
  const deploy = YML.slice(YML.indexOf("\n  deploy:"));
  const steps = deploy.slice(deploy.indexOf("    steps:")).split(/\n      - /).slice(1);
  it("한 번에 하나씩 배포하고, 기다리는 새 판을 옛 판이 밀어내지 않는다", () => {
    expect(deploy).toContain("    concurrency:\n      group: deploy\n      queue: max\n");
  });
  it("앞뒤를 가릴 수 있게 커밋 기록을 모두 받는다", () => {
    expect(steps[0]).toContain("actions/checkout"); expect(steps[0]).toContain("fetch-depth: 0");
  });
  it("순서 확인 뒤의 모든 단계는 확인을 통과했을 때만 돈다", () => {
    const at = steps.findIndex((s) => s.includes("scripts/deploy-order.sh"));
    expect(at).toBeGreaterThan(0); expect(steps[at]).toMatch(/^\s+id: order$/m);
    expect(steps[at]).toMatch(/^\s+PROJECT: \$\{\{ vars\.GCP_PROJECT_ID \}\}$/m);
    const after = steps.slice(at + 1);
    expect(after.length).toBe(4);
    // 되돌리기 단계는 배포·확인이 실패했을 때만 도므로 건너뛴 배포에서는 돌지 않는다.
    for (const s of after) expect(s).toMatch(/^\s+if: (steps\.order\.outputs\.deploy == 'true'|failure\(\) && .*steps\.deploy\.outcome == 'failure')/m);
    expect(steps.slice(0, at).some((s) => s.includes("gcloud run deploy"))).toBe(false);
  });
  it("배포할 때 커밋 번호를 리비전에 적는다(순서 확인이 이것으로 지금 판을 안다)", () => {
    // 이미지 주소는 Cloud Run 이 sha256 꼴로 바꿀 수 있어 커밋을 알아내는 데 쓰지 않는다.
    expect(steps.find((s) => s.includes("gcloud run deploy"))).toContain('--labels "commit=${{ github.sha }}"');
    expect(steps.find((s) => s.includes("gcloud run deploy"))).toContain("--memory 1Gi");
  });
  it("실패했을 때 되돌릴 판은 순서 확인이 읽은 「보여 주던 판」 하나다", () => {
    expect(deploy).toContain("PREV_REVISION: ${{ steps.order.outputs.live }}");
    expect(deploy.slice(0, deploy.indexOf("id: verify"))).not.toContain("latestReadyRevisionName");
  });
});

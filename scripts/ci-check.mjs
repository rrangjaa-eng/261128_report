// 자동 검사(.github/workflows/deploy.yml)의 판정 두 가지.
//   node scripts/ci-check.mjs same     main 에 합쳐진 코드가 PR 검사에서 통과한 코드와 꼭 같으면 passed=true 를 적는다.
//   node scripts/ci-check.mjs verdict  나눠 돌린 검사의 결과(NEEDS)를 모아, 하나라도 성공하지 않았으면 실패로 끝난다.
// PR 검사는 main 과 합친 결과를 검사한다. 검사 뒤에 main 이 움직였으면 합쳐진 코드가 달라지므로 커밋이 아니라 파일 전체의 지문(git tree)으로 견준다.
import { execFileSync } from "node:child_process";
import { appendFileSync } from "node:fs";
import { pathToFileURL } from "node:url";

const WORKFLOW = ".github/workflows/deploy.yml";

/** 통과한 PR 검사가 남기는 표시(올린 파일)의 이름. */
export const passName = (tree) => `passed-${tree}`;

/** 같은 코드(tree)가 이 저장소의 PR 검사에서 끝까지 성공했으면 true. 저장소가 공개라 다른 저장소에서 온 PR 의 표시는 믿지 않는다. */
export async function passedBefore(tree, repoId, { marks, run }) {
  for (const m of await marks(passName(tree))) {
    const from = m.workflow_run;
    if (m.name !== passName(tree) || m.expired || from?.repository_id !== repoId || from.head_repository_id !== repoId) continue;
    const r = await run(from.id);
    if (r.path === WORKFLOW && r.event === "pull_request" && r.status === "completed" && r.conclusion === "success") return true;
  }
  return false;
}

/** 나눠 돌린 검사가 모두 성공했거나, 같은 코드가 이미 통과해서 모두 건너뛰었으면 true. */
export function verdict({ same, ...checks }) {
  const all = (want) => Object.values(checks).every((c) => c.result === want);
  return all("success") || (same.result === "success" && same.outputs.passed === "true" && all("skipped"));
}

async function main(what) {
  const env = process.env;
  if (what === "verdict") {
    const needs = JSON.parse(env.NEEDS);
    for (const [name, { result }] of Object.entries(needs)) console.log(`${name}: ${result}`);
    if (!verdict(needs)) { console.log("::error::성공하지 않은 검사가 있습니다."); process.exitCode = 1; }
    return;
  }
  if (what !== "same") throw new Error(`모르는 명령: ${what}`);
  const api = async (path) => {
    const r = await fetch(`${env.GITHUB_API_URL}/repos/${env.GITHUB_REPOSITORY}/actions/${path}`, { headers: { authorization: `Bearer ${env.GITHUB_TOKEN}`, accept: "application/vnd.github+json" } });
    if (!r.ok) throw new Error(`GitHub 응답 ${r.status}: ${path}`);
    return r.json();
  };
  const tree = execFileSync("git", ["rev-parse", "HEAD^{tree}"], { encoding: "utf8" }).trim();
  const passed = await passedBefore(tree, Number(env.GITHUB_REPOSITORY_ID), {
    marks: async (name) => (await api(`artifacts?per_page=100&name=${name}`)).artifacts,
    run: (id) => api(`runs/${id}`),
  });
  console.log(passed ? "같은 코드가 PR 검사를 통과했습니다. 검사를 다시 돌리지 않습니다." : "같은 코드가 통과한 기록이 없습니다. 검사를 모두 돌립니다.");
  appendFileSync(env.GITHUB_OUTPUT, `passed=${passed}\n`);
}

if (import.meta.url === pathToFileURL(process.argv[1] ?? "").href) await main(process.argv[2]);

#!/usr/bin/env node
// 실제 자료 대조 검사(2026-12-04). 머지 전에 Claude 가 돌린다.
// 버킷의 실제 자료(latest.json)로 기준 가지(기본 origin/main)와 지금 작업 트리에서 모든 화면·표 × 규칙 점검을 만들어 견준다.
// 숫자·화면 글자가 하나라도 다르면 다른 화면·규칙 이름을 보이고 실패(종료 코드 1)한다. 금액은 화면에 찍지 않는다.
// 쓰기: node scripts/real-check.mjs [기준 가지] [--data latest.json] [--detail 다른곳.json]
//   --data 가 없으면 scripts/read-cloud-data.sh 로 받고, 끝나면 지운다(회사 자료 사본을 남기지 않음).
//   --detail 을 주면 다른 곳의 전·후 내용(금액 포함)을 그 파일에 쓴다. 저장소 안 경로는 거절한다. 보고 나서 지운다.
// 종료 코드: 0 같음, 1 다름, 2 견주지 못함(기준 가지에 이 검사가 없음·자료 없음·오류).
// 기준 가지도 지금 저장소의 node_modules 로 묶는다(패키지 판이 바뀌는 고침은 그 차이를 잡지 못함).
import { execFileSync } from "node:child_process";
import { mkdtempSync, rmSync, readFileSync, writeFileSync, existsSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve, relative, isAbsolute } from "node:path";
import { pathToFileURL } from "node:url";
import { build } from "esbuild";

const root = resolve(import.meta.dirname, "..");
const args = process.argv.slice(2);
const opt = (k) => { const i = args.indexOf(k); return i >= 0 ? args.splice(i, 2)[1] : null; };
const dataArg = opt("--data"), detail = opt("--detail");
const base = args[0] ?? "origin/main";
const T = process.env.T ?? new Date(Date.now() + 9 * 3600e3).toISOString().slice(0, 10).replace(/-/g, ""); // 한국 날짜
const git = (...a) => execFileSync("git", ["-C", root, ...a], { encoding: "utf8" }).trim();
if (detail) { const r = relative(root, resolve(detail)); if (!r.startsWith("..") && !isAbsolute(r)) { console.error("--detail 은 저장소 밖 경로만 씁니다(금액이 들어 있음)."); process.exit(2); } }
const tmp = mkdtempSync(join(tmpdir(), "real-check-"));
let wt = null;
/** 회사 자료 사본과 꺼낸 작업 트리를 지운다. 중간에 끊겨도(Ctrl-C) 부른다. */
function cleanup() {
  if (wt) { try { git("worktree", "remove", "--force", wt); } catch {} wt = null; }
  rmSync(tmp, { recursive: true, force: true });
}
for (const sig of ["SIGINT", "SIGTERM", "SIGHUP"]) process.on(sig, () => { cleanup(); process.exit(2); });
try { git("worktree", "prune"); } catch {}

let n = 0;
/** dir 의 realcheck.ts 를 한 파일로 묶어 읽는다(기준 가지는 따로 꺼낸 작업 트리). */
async function load(dir) {
  const out = join(tmp, `realcheck-${n++}.mjs`);
  await build({
    entryPoints: [join(dir, "web/src/report/realcheck.ts")], bundle: true, platform: "node", format: "esm", outfile: out, logLevel: "error",
    nodePaths: [join(root, "node_modules")], define: { __EXPECTED_EXT_VERSION__: '"0"' },
  });
  return import(pathToFileURL(out).href);
}
/** 직접 쓴 안내 글. 이것만 그대로 찍고, 다른 오류 글은 자료가 섞일 수 있어 종류만 찍는다. */
class Say extends Error {}
const tally = (s) => Object.values(s.audit).reduce((m, v) => ((m[v.split("|")[0]] = (m[v.split("|")[0]] ?? 0) + 1), m), {});

try {
  let file = dataArg;
  if (!file) { execFileSync("bash", [join(root, "scripts/read-cloud-data.sh"), tmp], { stdio: ["ignore", "ignore", "inherit"] }); file = join(tmp, "latest.json"); }
  let backup;
  try { backup = JSON.parse(readFileSync(file, "utf8")); } catch { throw new Say("자료 파일을 읽지 못했습니다."); }
  const head = await load(root);
  const now = head.snapshot(backup, T);
  if (!now) throw new Say("자료가 없어 화면을 만들지 못했습니다.");
  console.log(`기준일 ${T} · 자료 ${backup.madeAt ?? "?"} · 화면 ${Object.keys(now.pages).length}개 · 점검 ${JSON.stringify(tally(now))}`);

  wt = join(tmp, "base");
  git("worktree", "add", "--detach", "--quiet", wt, base);
  if (!existsSync(join(wt, "web/src/report/realcheck.ts"))) {
    console.log(`${base} 에는 이 검사가 아직 없어 견주지 못했습니다(지금 작업 트리 결과만).`);
    process.exitCode = 2;
  } else {
    const before = (await load(wt)).snapshot(backup, T);
    if (!before) throw new Say(`${base} 에서 화면을 만들지 못했습니다.`);
    const d = head.compare(before, now);
    if (detail) writeFileSync(detail, JSON.stringify(d, null, 1));
    if (!d.length) console.log(`${base} 와 같음: 화면 ${Object.keys(now.pages).length}개, 점검 ${Object.keys(now.audit).length}줄 모두 같습니다.`);
    else {
      console.log(`${base} 와 다른 곳 ${d.length}곳:`);
      for (const x of d) console.log(`  ${head.safeLabel(x)}`);
      process.exitCode = 1;
    }
  }
} catch (e) {
  console.error(e instanceof Say ? e.message : `실행 중 오류(${e?.name ?? "알 수 없음"}). 자세한 글은 자료가 섞일 수 있어 찍지 않습니다.`);
  process.exitCode = 2;
} finally {
  cleanup();
}

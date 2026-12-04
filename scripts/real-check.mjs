#!/usr/bin/env node
// 실제 자료 대조 검사(2026-12-04). 머지 전에 Claude 가 돌린다.
// 버킷의 실제 자료(latest.json)로 기준 가지(기본 origin/main)와 지금 작업 트리에서 모든 화면·표 × 규칙 점검을 만들어 견준다.
// 숫자·화면 글자가 하나라도 다르면 다른 화면·규칙 이름을 보이고 실패(종료 코드 1)한다. 금액은 화면에 찍지 않는다.
// 쓰기: node scripts/real-check.mjs [기준 가지] [--data latest.json] [--detail 다른곳.json]
//   --data 가 없으면 scripts/read-cloud-data.sh 로 받고, 끝나면 지운다(회사 자료 사본을 남기지 않음).
//   --detail 을 주면 다른 곳의 전·후 내용(금액 포함)을 그 파일에 쓴다. 저장소 밖에 두고 보고 나서 지운다.
import { execFileSync } from "node:child_process";
import { mkdtempSync, rmSync, readFileSync, writeFileSync, existsSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { pathToFileURL } from "node:url";
import { build } from "esbuild";

const root = resolve(import.meta.dirname, "..");
const args = process.argv.slice(2);
const opt = (k) => { const i = args.indexOf(k); return i >= 0 ? args.splice(i, 2)[1] : null; };
const dataArg = opt("--data"), detail = opt("--detail");
const base = args[0] ?? "origin/main";
const T = process.env.T ?? new Date(Date.now() + 9 * 3600e3).toISOString().slice(0, 10).replace(/-/g, ""); // 한국 날짜
const tmp = mkdtempSync(join(tmpdir(), "real-check-"));
const git = (...a) => execFileSync("git", ["-C", root, ...a], { encoding: "utf8" }).trim();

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
const snap = async (dir, backup) => (await load(dir)).snapshot(backup, T);
const tally = (s) => Object.values(s.audit).reduce((m, v) => ((m[v.split("|")[0]] = (m[v.split("|")[0]] ?? 0) + 1), m), {});

let wt = null;
try {
  let file = dataArg;
  if (!file) { execFileSync("bash", [join(root, "scripts/read-cloud-data.sh"), tmp], { stdio: ["ignore", "ignore", "inherit"] }); file = join(tmp, "latest.json"); }
  const backup = JSON.parse(readFileSync(file, "utf8"));
  const now = await snap(root, backup);
  if (!now) throw new Error("자료가 없어 화면을 만들지 못했습니다.");
  console.log(`기준일 ${T} · 자료 ${backup.madeAt ?? "?"} · 화면 ${Object.keys(now.pages).length}개 · 점검 ${JSON.stringify(tally(now))}`);

  wt = join(tmp, "base");
  git("worktree", "add", "--detach", "--quiet", wt, base);
  if (!existsSync(join(wt, "web/src/report/realcheck.ts"))) {
    console.log(`${base} 에는 이 검사가 아직 없어 견주지 못했습니다(지금 작업 트리 결과만).`);
  } else {
    const { compare } = await load(root);
    const before = await snap(wt, backup);
    const d = compare(before, now);
    if (detail) writeFileSync(detail, JSON.stringify(d, null, 1));
    if (!d.length) console.log(`${base} 와 같음: 화면 ${Object.keys(now.pages).length}개, 점검 ${Object.keys(now.audit).length}줄 모두 같습니다.`);
    else {
      console.log(`${base} 와 다른 곳 ${d.length}곳:`);
      for (const x of d) console.log(`  [${x.kind}] ${x.key}${x.before === undefined ? " (새로 생김)" : x.after === undefined ? " (없어짐)" : ""}`);
      process.exitCode = 1;
    }
  }
} finally {
  if (wt) try { git("worktree", "remove", "--force", wt); } catch {}
  rmSync(tmp, { recursive: true, force: true });
}

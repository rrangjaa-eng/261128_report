#!/usr/bin/env node
// 업무일지 메일·드라이브 초안 칸(버킷 worklog/inbox.json)을 읽고 더한다. 매일 읽는 Claude 예약 작업이 쓴다.
// 정해진 칸(업무 한 줄·링크·시각)만 저장하고 나머지는 버린다. 칸 모양과 더하는 규칙은 web/src/worklog/inbox.ts 한 곳.
// 쓰기: node scripts/worklog-inbox.mjs show                       → 읽은 때(readAt)와 있는 줄
//       node scripts/worklog-inbox.mjs add <새 줄 목록.json> <읽은 때>  → 더하기. 새 줄이 없어도 [] 로 불러 읽은 때를 남긴다
// 종료 코드: 0 다 됨, 1 어긋난 줄을 빼고 저장(읽은 때는 안 옮김 → 고쳐서 다시), 2 아무것도 쓰지 않음.
import { execFileSync } from "node:child_process";
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { pathToFileURL } from "node:url";
import { build } from "esbuild";

const root = resolve(import.meta.dirname, "..");
const OBJ = `gs://${process.env.DATA_BUCKET || "report-516015-data"}/worklog/inbox.json`;
const gcloud = (...a) => execFileSync(join(root, "scripts/data-gcloud.sh"), a, { encoding: "utf8", stdio: ["ignore", "pipe", "pipe"] });
const [cmd, listFile, readAt] = process.argv.slice(2);

/** 적어 둔 칸과 그 세대 번호. 번호를 먼저 읽어, 읽는 사이 바뀌면 쓰기가 거절된다. */
function current() {
  const gen = gcloud("storage", "objects", "describe", OBJ, "--format=value(generation)").trim();
  if (!/^\d+$/.test(gen)) throw new Error("초안 칸의 세대 번호를 읽지 못했습니다.");
  return { gen, data: JSON.parse(gcloud("storage", "cat", OBJ)) };
}
async function add(tmp) {
  const list = JSON.parse(readFileSync(listFile, "utf8"));
  if (!Array.isArray(list)) throw new Error("새 줄 목록은 배열이어야 합니다.");
  const mod = join(tmp, "inbox.mjs");
  await build({ entryPoints: [join(root, "web/src/worklog/inbox.ts")], bundle: true, platform: "node", format: "esm", outfile: mod, logLevel: "error" });
  const { mergeInbox } = await import(pathToFileURL(mod).href);
  const { gen, data } = current(), r = mergeInbox(data, list, { now: new Date().toISOString(), readAt });
  const out = join(tmp, "out.json"); writeFileSync(out, JSON.stringify(r.file));
  gcloud("storage", "cp", out, OBJ, `--if-generation-match=${gen}`, "--content-type=application/json", "--quiet");
  console.log(`더함 ${r.added} · 까닭·방법 채움 ${r.filled} · 이미 있음 ${r.same} · 30일 지나 지움 ${r.expired} · 지금 ${r.file.items.length}줄`);
  if (r.rejected.length) { console.error(`${r.rejected.map((n) => `${n}번째`).join(", ")} 줄은 넣지 않았습니다(모양·링크·시각·기한이 어긋나거나 글에 메일 주소·금액·번호가 있음). 읽은 때를 옮기지 않았으니 그 줄을 고쳐 목록 전체를 다시 넣으세요.`); process.exitCode = 1; }
}

if (!(cmd === "show" && !listFile) && !(cmd === "add" && listFile && readAt)) { console.error("쓰기: worklog-inbox.mjs show | add <새 줄 목록.json> <읽은 때>"); process.exit(2); }
const tmp = mkdtempSync(join(tmpdir(), "wl-inbox-"));
try { if (cmd === "show") console.log(JSON.stringify(current().data, null, 1)); else await add(tmp); }
catch (e) { console.error(`쓰지 않았습니다: ${String(e.stderr || e.message).trim()}`); process.exitCode = 2; }
finally { rmSync(tmp, { recursive: true, force: true }); }

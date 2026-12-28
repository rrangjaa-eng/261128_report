#!/usr/bin/env node
// 업무일지 메일·드라이브 초안 칸(버킷 worklog/inbox.json)을 읽고 더한다. 매일 읽는 Claude 예약 작업이 쓴다.
// 정해진 칸(업무 한 줄·링크·시각)만 저장하고 나머지는 버린다. 칸 모양과 더하는 규칙은 web/src/worklog/inbox.ts 한 곳.
// 쓰기: node scripts/worklog-inbox.mjs show                       → 읽은 때(readAt)와 있는 줄
//       node scripts/worklog-inbox.mjs add <새 줄 목록.json> <읽은 때>  → 더하기. 새 줄이 없어도 [] 로 불러 읽은 때를 남긴다
//       node scripts/worklog-inbox.mjs need                       → 요약 글 초안을 쓸 월간·연간 업무 보고(초안이 없거나, 쓴 뒤 그 기간 일지가 바뀐 것)
//       node scripts/worklog-inbox.mjs source <month|year> <첫날> <받을 파일>  → 그 기간의 일지와 장부 적요 이름(회사 자료: 저장소 밖에 받고 끝나면 지운다)
//       node scripts/worklog-inbox.mjs brief <초안.json> <source 로 받은 파일>  → 요약 글 초안 하나 저장(같은 보고의 앞 초안은 바뀐다)
// 종료 코드: 0 다 됨, 1 어긋난 줄을 빼고 저장(읽은 때는 안 옮김 → 고쳐서 다시), 2 아무것도 쓰지 않음.
import { execFileSync } from "node:child_process";
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, relative, resolve } from "node:path";
import { pathToFileURL } from "node:url";
import { build } from "esbuild";

const root = resolve(import.meta.dirname, "..");
const gcloud = (...a) => execFileSync(join(root, "scripts/data-gcloud.sh"), a, { encoding: "utf8", maxBuffer: 1 << 28, stdio: ["ignore", "pipe", "pipe"] });
const [cmd, ...args] = process.argv.slice(2), [listFile, readAt] = args;
const BUCKET = `gs://${process.env.DATA_BUCKET || "report-516015-data"}`, OBJ = `${BUCKET}/worklog/inbox.json`;

/** 적어 둔 칸과 그 세대 번호. 번호를 먼저 읽어, 읽는 사이 바뀌면 쓰기가 거절된다. */
function current() {
  const gen = gcloud("storage", "objects", "describe", OBJ, "--format=value(generation)").trim();
  if (!/^\d+$/.test(gen)) throw new Error("초안 칸의 세대 번호를 읽지 못했습니다.");
  return { gen, data: JSON.parse(gcloud("storage", "cat", OBJ)) };
}
/** 사이트의 규칙을 그대로 쓴다. */
async function rules(tmp, name) {
  const mod = join(tmp, `${name}.mjs`);
  await build({ entryPoints: [join(root, `web/src/worklog/${name}.ts`)], bundle: true, platform: "node", format: "esm", outfile: mod, logLevel: "error" });
  return import(pathToFileURL(mod).href);
}
function save(tmp, file, gen) {
  const out = join(tmp, "out.json"); writeFileSync(out, JSON.stringify(file));
  gcloud("storage", "cp", out, OBJ, `--if-generation-match=${gen}`, "--content-type=application/json", "--quiet");
}
const worklog = () => JSON.parse(gcloud("storage", "cat", `${BUCKET}/worklog/worklog.json`));
async function need(tmp) {
  const { briefNeed, worklogOf } = await rules(tmp, "briefSource"), today = new Date(Date.now() + 9 * 3600e3).toISOString().slice(0, 10);
  console.log(JSON.stringify(briefNeed(current().data, worklogOf(worklog()), today)));
}
async function source(tmp, kind, start, to) {
  if (!relative(root, resolve(to)).startsWith("..")) throw new Error("받을 파일은 저장소 밖에 두세요.");
  const { briefSource, nonOpOf, worklogOf } = await rules(tmp, "briefSource");
  execFileSync(join(root, "scripts/read-cloud-data.sh"), [tmp], { stdio: ["ignore", "ignore", "pipe"] });
  const x = briefSource(worklogOf(worklog()), nonOpOf(JSON.parse(readFileSync(join(tmp, "latest.json"), "utf8"))), kind, start);
  writeFileSync(to, JSON.stringify(x, null, 1), { mode: 0o600 });
  console.log(`일지 ${x.entries.length}건 · 일지 없이 끝낸 할 일 ${x.todos.length}건 · 장부 적요 ${x.books.length}가지 · ${x.start}~${x.end}`);
}
async function brief(tmp, draft, from) {
  const { mergeBrief } = await rules(tmp, "inbox"), { gen, data } = current(), file = mergeBrief(data, JSON.parse(readFileSync(draft, "utf8")), JSON.parse(readFileSync(from, "utf8")), new Date().toISOString());
  save(tmp, file, gen); const b = file.briefs[0];
  console.log(`${b.start.slice(0, b.kind === "year" ? 4 : 7)} ${b.kind === "year" ? "연간" : "월간"} 업무 보고 초안을 저장했습니다: 과제 ${b.topics.length} · 절차 ${b.steps.length} · 미완료 업무 ${b.open.length}`);
}
async function add(tmp) {
  const list = JSON.parse(readFileSync(listFile, "utf8"));
  if (!Array.isArray(list)) throw new Error("새 줄 목록은 배열이어야 합니다.");
  const { mergeInbox } = await rules(tmp, "inbox");
  const { gen, data } = current(), r = mergeInbox(data, list, { now: new Date().toISOString(), readAt });
  save(tmp, r.file, gen);
  console.log(`더함 ${r.added} · 까닭·방법 채움 ${r.filled} · 이미 있음 ${r.same} · 30일 지나 지움 ${r.expired} · 지금 ${r.file.items.length}줄`);
  if (r.rejected.length) { console.error(`${r.rejected.map((n) => `${n}번째`).join(", ")} 줄은 넣지 않았습니다(모양·링크·시각·기한이 어긋나거나 글에 메일 주소·금액·번호가 있음). 읽은 때를 옮기지 않았으니 그 줄을 고쳐 목록 전체를 다시 넣으세요.`); process.exitCode = 1; }
}

const COUNT = { show: 0, add: 2, need: 0, source: 3, brief: 2 };
if (!Object.hasOwn(COUNT, cmd ?? "") || args.length !== COUNT[cmd] || (cmd === "source" && !["month", "year"].includes(args[0]))) { console.error("쓰기: worklog-inbox.mjs show | add <새 줄 목록.json> <읽은 때> | need | source <month|year> <첫날> <받을 파일> | brief <초안.json> <source 로 받은 파일>"); process.exit(2); }
const tmp = mkdtempSync(join(tmpdir(), "wl-inbox-"));
try { if (cmd === "show") console.log(JSON.stringify(current().data, null, 1)); else if (cmd === "need") await need(tmp); else if (cmd === "source") await source(tmp, ...args); else if (cmd === "brief") await brief(tmp, ...args); else await add(tmp); }
catch (e) { console.error(`쓰지 않았습니다: ${String(e.stderr || e.message).trim()}`); process.exitCode = 2; }
finally { rmSync(tmp, { recursive: true, force: true }); }

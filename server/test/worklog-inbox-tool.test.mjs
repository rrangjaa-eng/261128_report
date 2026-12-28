// 메일·드라이브 초안 저장 도구(scripts/worklog-inbox.mjs)를 가짜 gcloud 로 끝까지 돌린다. 가상 자료.
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { spawnSync } from "node:child_process";
import { chmodSync, mkdtempSync, readFileSync, rmSync, writeFileSync, readdirSync, mkdirSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";

const TOOL = resolve(import.meta.dirname, "../../scripts/worklog-inbox.mjs");
// 버킷 대신 폴더 하나. 세대 번호(gen)가 다르면 쓰기를 거절한다.
const FAKE = `#!/usr/bin/env bash
echo "$*" >> "$FAKE_DIR/log"
case "$*" in
  "auth activate-service-account"*) test -s "$4" ;;
  "storage objects describe"*) test -f "$FAKE_DIR/inbox.json" || exit 1; cat "$FAKE_DIR/gen" ;;
  "storage cat"*worklog/worklog.json) cat "$FAKE_DIR/worklog.json" ;;
  "storage cat"*) cat "$FAKE_DIR/inbox.json" ;;
  "storage cp"*latest.json.gz*) cp "$FAKE_DIR/latest.json" "$4" ;;
  "storage cp"*) test -f "$FAKE_DIR/race" && echo 9 > "$FAKE_DIR/gen"
    case "$*" in *"--if-generation-match=$(cat "$FAKE_DIR/gen")"*) cp "$3" "$FAKE_DIR/inbox.json" ;; *) echo "412" >&2; exit 1 ;; esac ;;
  *) exit 3 ;;
esac
`;
let dir;
const file = (n) => join(dir, n), saved = () => JSON.parse(readFileSync(file("inbox.json"), "utf8"));
const run = (...args) => spawnSync(process.execPath, [TOOL, ...args], { encoding: "utf8", env: { ...process.env, PATH: `${dir}/bin:${process.env.PATH}`, FAKE_DIR: dir, TMPDIR: file("tmp"), GCS_READER_KEY: Buffer.from("{}").toString("base64"), DATA_BUCKET: "b" } });
const at = new Date(Date.now() - 3600e3).toISOString();
const line = (o = {}) => ({ id: "m1", from: "메일", kind: "한 일", at, text: "정산 자료 회신", url: "https://mail.google.com/mail/u/0/#all/abc", ...o });
const add = (...items) => { writeFileSync(file("new.json"), JSON.stringify(items)); return run("add", file("new.json"), at); };

beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), "wl-inbox-test-")); mkdirSync(file("bin")); mkdirSync(file("tmp"));
  writeFileSync(file("bin/gcloud"), FAKE); chmodSync(file("bin/gcloud"), 0o755);
  writeFileSync(file("gen"), "7"); writeFileSync(file("inbox.json"), '{"version":1,"items":[]}');
});
afterEach(() => rmSync(dir, { recursive: true, force: true }));

describe("초안 저장 도구", () => {
  it("줄을 더하고, 다시 읽으면 읽은 때와 있는 줄이 나온다", () => {
    const r = add(line({ body: "비밀 본문" }));
    expect(r.stderr).toBe(""); expect(r.status).toBe(0);
    expect(saved()).toEqual({ version: 1, readAt: at, items: [line()] });
    expect(JSON.parse(run("show").stdout)).toEqual(saved());
    expect(readFileSync(file("log"), "utf8")).toContain("gs://b/worklog/inbox.json");
  });
  it("어긋난 줄이 있으면 나머지는 저장하고 몇 번째인지 알리며 1로 끝난다", () => {
    const r = add(line(), line({ id: "a|b" }));
    expect(r.status).toBe(1); expect(r.stderr).toContain("2번째"); expect(saved().items).toHaveLength(1);
  });
  it("어긋난 줄이 있으면 읽은 때는 옮기지 않는다: 다음에 다시 읽도록", () => {
    add(line({ id: "a|b" })); expect(saved().readAt).toBeUndefined();
  });
  it("그 사이 다른 곳에서 고쳤으면 덮어쓰지 않는다", () => {
    writeFileSync(file("race"), ""); const r = add(line());
    expect(r.status).toBe(2); expect(saved().items).toEqual([]);
  });
  it("적어 둔 칸을 못 읽거나 모양이 다르면 쓰지 않는다", () => {
    writeFileSync(file("inbox.json"), "깨짐"); expect(add(line()).status).toBe(2); expect(readFileSync(file("inbox.json"), "utf8")).toBe("깨짐");
    rmSync(file("inbox.json")); expect(add(line()).status).toBe(2);
  });
  it("끝나면 열쇠와 사본을 남기지 않는다", () => { add(line()); expect(readdirSync(file("tmp"))).toEqual([]); });
  it("요약 글 초안: 없는 기간을 알려 주고, 일지를 저장소 밖에 주고, 같은 보고의 초안을 바꿔 저장한다", () => {
    const now = new Date(Date.now() + 9 * 3600e3), first = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth() - 1, 1)).toISOString().slice(0, 10), day = `${first.slice(0, 8)}05`;
    writeFileSync(file("worklog.json"), JSON.stringify({ version: 1, cases: [], reports: [], todos: [], entries: [{ id: "a", date: day, area: "기타", kind: "정기", text: "가상 업무", qty: [], createdAt: at, updatedAt: at }], pad: "x".repeat(2 << 20) }));   // 실제 일지는 1MB 가 넘는다
    writeFileSync(file("latest.json"), '{"extension":{}}');
    add(line());
    expect(JSON.parse(run("need").stdout)).toContainEqual({ kind: "month", start: first });
    const r = run("source", "month", first, file("src.json")); expect(r.stderr).toBe(""); expect(JSON.parse(readFileSync(file("src.json"), "utf8")).entries).toEqual([{ id: "a", date: day, area: "기타", kind: "정기", text: "가상 업무" }]);
    expect(run("source", "month", first, resolve(import.meta.dirname, "x.json")).status).toBe(2);
    const put = (what) => { writeFileSync(file("b.json"), JSON.stringify({ kind: "month", start: first, sum: [what], topics: [{ name: "가상", ids: ["a"] }] })); return run("brief", file("b.json"), file("src.json")); };
    expect(put("첫 글입니다.").status).toBe(0); expect(put("새 글입니다.").stdout).toContain("과제 1");
    expect(saved().briefs.map((b) => b.sum)).toEqual([["새 글입니다."]]); expect(saved()).toMatchObject({ readAt: at, items: [line()] });
    expect(JSON.parse(run("need").stdout)).not.toContainEqual({ kind: "month", start: first });
    const log = JSON.parse(readFileSync(file("worklog.json"), "utf8")); writeFileSync(file("worklog.json"), JSON.stringify({ ...log, entries: [...log.entries, { ...log.entries[0], id: "b", text: "늦게 적은 업무" }] }));
    expect(JSON.parse(run("need").stdout)).toContainEqual({ kind: "month", start: first });   // 일지가 바뀌면 다시 쓴다
    expect(put("옛 자료로 쓴 글입니다.").status).toBe(0); expect(JSON.parse(run("need").stdout)).toContainEqual({ kind: "month", start: first });   // 쓰는 사이 바뀐 일지도 잡힌다
    run("source", "month", first, file("src.json")); expect(put("새 글입니다.").status).toBe(0); expect(JSON.parse(run("need").stdout)).not.toContainEqual({ kind: "month", start: first });
    expect(put("1,000,000원을 받았습니다.").status).toBe(2); expect(put("새 글이다.").stderr).toContain("보고 말투"); expect(saved().briefs[0].sum).toEqual(["새 글입니다."]); expect(readdirSync(file("tmp"))).toEqual([]);
  }, 30000);
  it("쓰는 법이 틀리면 아무것도 하지 않는다", () => { expect(run("add").status).toBe(2); expect(run().status).toBe(2); });
});

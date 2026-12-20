// 두 PC가 같은 자금계획에서 서로 다른 지급을 기록하고, 새 PC에 이력을 복구한다.
// 브라우저마다 독립된 IndexedDB를 쓴다. 계좌·실제 파일·외부 연결은 사용하지 않는다.
import assert from "node:assert/strict";
import { chromium } from "playwright";
import { buildSync } from "esbuild";
import { LATEST, makeCloudSave } from "../server/cloudsave.mjs";
import { makeSavedValues } from "../server/savedvalues.mjs";

const code = buildSync({
  stdin: {
    contents: `
      import { indexedDbBackend } from "./web/src/localstore";
      import { payoutsOn } from "./web/src/transfer/build";
      import { addLog, readLog, logItems, repeats } from "./web/src/transfer/history";
      import { fetchSavedState, makeCloudBase, mergeSaved } from "./web/src/backup/saved";
      import { readBackupSnapshot } from "./web/src/backup/snapshot";
      import { saveToCloud } from "./web/src/cloud";
      const db = indexedDbBackend("cross-device");
      const base = makeCloudBase(fetchSavedState, values => mergeSaved(db, values));
      const at = "2026-12-01T00:00:00.000Z";
      const keys = ["A", "B", "new"];
      const rows = keys.map((id, i) => ({
        da_fplan: "04", yn_inout: "지급", cd_fitem: "F1", cd_trade: String(101 + i),
        nm_trade: "mock-" + id, mn_fplan: "1",
      }));
      const parts = { "date=202612&cd_fitem=F1": { at, rows } };
      const { picks } = payoutsOn(parts, "20261204");
      if (picks.length !== 3) throw Error("검사용 지급 세 건을 읽지 못했습니다");
      const line = id => ({ picks: picks.filter(p => p.tradeName === "mock-" + id) });
      window.restore = async () => {
        if (!await base.ready()) throw Error("최신 이력을 읽지 못했습니다");
        const logs = await readLog(db);
        const warnings = repeats(logs, keys.map(line), "2026-12-03T00:00:00.000Z");
        return { count: logs.length, warnings: warnings.map(w => [w.tradeName, w.file]) };
      };
      window.record = id => addLog(db, {
        madeAt: id === "A" ? at : "2026-12-02T00:00:00.000Z", payDate: "20261204",
        file: id + ".xlsx", items: logItems([line(id)]),
      });
      window.send = async () => saveToCloud({
        extension: { wehago_plan_detail: { label: "가상 자금계획", parts } },
        now: new Date("2026-12-02T02:00:00.000Z"), ...await readBackupSnapshot(db),
      });
    `,
    loader: "ts", resolveDir: process.cwd(),
  },
  bundle: true, platform: "browser", write: false,
}).outputFiles[0].text;

// GCS의 객체 본문과 메타데이터를 따로 취급하고 읽기·쓰기 모두 판 번호를 검사한다.
function fakeBucket(retry) {
  const objects = new Map(), writes = [];
  let serial = 0, conflicts = 0;
  async function fetchFn(url, options = {}) {
    const { pathname, searchParams: query } = new URL(url);
    const match = query.get("ifGenerationMatch");
    if (options.method === "POST") {
      const body = options.body;
      const boundary = options.headers["content-type"].split("boundary=")[1];
      const head = body.indexOf("\r\n\r\n") + 4;
      const split = body.indexOf("\r\n--" + boundary, head);
      const { name, metadata } = JSON.parse(body.subarray(head, split).toString());
      const start = body.indexOf("\r\n\r\n", split) + 4;
      const end = body.lastIndexOf("\r\n--" + boundary);
      const prior = objects.get(name);
      if (name === LATEST) {
        writes.push(match);
        // 두 번째 PC가 쓰기 직전, 다른 저장으로 서버의 판 번호만 바뀐 상황.
        if (retry && prior && !conflicts) prior.generation = String(++serial);
      }
      if (match !== null && match !== (prior?.generation ?? "0")) {
        if (name === LATEST) conflicts++;
        return new Response(null, { status: 412 });
      }
      const generation = String(++serial);
      objects.set(name, { generation, metadata, body: body.subarray(start, end) });
      return Response.json({ name, generation, metadata });
    }
    const name = decodeURIComponent(pathname.split("/o/")[1]);
    const obj = objects.get(name);
    if (!obj) return new Response(null, { status: 404 });
    const { generation, metadata, body } = obj;
    if (match !== null && match !== generation) return new Response(null, { status: 412 });
    return query.get("alt") === "media"
      ? new Response(body, { headers: { "x-goog-generation": generation } })
      : Response.json({ name, generation, metadata });
  }
  const deps = { bucket: "fake", token: async () => "mock", fetchFn };
  return { save: makeCloudSave(deps), saved: makeSavedValues(deps), writes, conflicts: () => conflicts };
}

async function device(browser, bucket) {
  const ctx = await browser.newContext();
  const page = await ctx.newPage();
  await page.route("**/*", async route => {
    const req = route.request(), path = new URL(req.url()).pathname;
    if (path === "/") return route.fulfill({ contentType: "text/html", body: "<html></html>" });
    const result = path === "/api/save" ? await bucket.save(req.postDataBuffer())
      : path === "/api/saved-values" ? await bucket.saved.get() : null;
    if (!result) return route.abort();
    return route.fulfill({ status: result.status, json: result });
  });
  await page.goto("http://127.0.0.1/");
  await page.addScriptTag({ content: code });
  return page;
}

async function scenario(browser, order, retry = false) {
  const bucket = fakeBucket(retry);
  // 두 기기 모두 최초 동기화를 마쳐 상대방의 새 기록은 로컬에 없는 상태다.
  const devices = new Map();
  for (const id of order) {
    const pc = await device(browser, bucket);
    devices.set(id, pc);
    assert.deepEqual(await pc.evaluate(() => window.restore()), { count: 0, warnings: [] });
    await pc.evaluate(id => window.record(id), id);
  }
  for (const [id, pc] of devices) {
    assert.deepEqual(await pc.evaluate(() => window.restore()), { count: 1, warnings: [["mock-" + id, id + ".xlsx"]] });
    const result = await pc.evaluate(() => window.send());
    assert.ok(result?.ok && result.saved, JSON.stringify(result));
    await pc.context().close();
  }
  const fresh = await device(browser, bucket);
  const actual = await fresh.evaluate(() => window.restore());
  assert.deepEqual(actual, { count: 2, warnings: [["mock-A", "A.xlsx"], ["mock-B", "B.xlsx"]] }, order + " 새 PC 중복 경고");
  await fresh.context().close();
  assert.equal(bucket.writes.length, retry ? 3 : 2);
  assert.equal(bucket.writes[0], "0");
  assert.ok(bucket.writes.slice(1).every(v => /^[1-9]\d*$/.test(v)), "최신본 수정에는 기존 판 번호가 필요합니다");
  assert.equal(bucket.conflicts(), retry ? 1 : 0);
  console.log(order, retry ? "충돌 후 재시도" : "순차 저장", "· 새 PC에서 이체 중복 2건, 신규 지급 오경고 0건");
}

const browser = await chromium.launch();
try {
  await scenario(browser, "AB");
  await scenario(browser, "BA");
  await scenario(browser, "AB", true);
} finally {
  await browser.close();
}

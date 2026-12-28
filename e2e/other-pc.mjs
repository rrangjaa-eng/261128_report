// 다른 PC에서 열어도 같은 자료인지(2026-12-28): 이 PC 확장에 옛 자료만 있어도 클라우드 최신본의 늦은 조각으로 보이고,
// 확장·올린 자료 칸에도 채워지며, 올리는 백업에 옛 조각이 들어가지 않는다. 가상 자료만 쓴다.
import assert from "node:assert/strict";
import { gunzipSync } from "node:zlib";
import { chromium } from "playwright";
import { fakeApi, fakeExtension, startServer } from "./server.mjs";
import { makeCaptures, makeLatest } from "./fixtures.mjs";
import { sourceSigs } from "../server/cloudsave.mjs";

const server = await startServer();
const browser = await chromium.launch();
/** 옛 PC: 24일 전에 받았고(통째로 받은 때 기록 없음), 분개장은 첫 줄뿐, 지급요청은 받은 적 없음. */
const oldPc = () => {
  const past = new Date(Date.now() - 24 * 86400_000).toISOString(), c = makeCaptures();
  for (const s of Object.values(c)) { delete s.at; for (const p of Object.values(s.parts)) p.at = past; }
  for (const p of Object.values(c.wehago_journal.parts)) p.rows = p.rows.slice(0, 1);
  delete c.intranet_payments;
  return c;
};
/** 이 브라우저에 남은 예상 기록(보고 예상·결산 연말 어림). */
const logs = (page) => page.evaluate(async () => {
  const done = (r) => new Promise((ok, no) => { r.onsuccess = () => ok(r.result); r.onerror = () => no(r.error); });
  const db = await done(indexedDB.open("report-261128")), st = db.transaction(db.objectStoreNames[0]).objectStore(db.objectStoreNames[0]);
  return Promise.all(["closing-estlog", "forecastLog"].map(async (k) => !!(await done(st.get(k)))));
});
const status = (page) => page.locator("#status").textContent();
async function open(captures, fresh, before) {
  const page = await (await browser.newContext({ timezoneId: "Asia/Seoul" })).newPage(), log = { unknownApi: [], worklogPosts: [], bodies: 0 }, sent = [];
  await fakeExtension(page, captures);
  await fakeApi(page, { latest: null, extension: true, fresh, log });
  await page.route("**/api/save", (r) => { sent.push(JSON.parse(gunzipSync(r.request().postDataBuffer()).toString("utf8"))); return r.fulfill({ contentType: "application/json", body: JSON.stringify({ saved: true }) }); });
  await before?.(page);
  await page.goto(server.url + "/#data");
  await page.waitForFunction(() => /\d+:\d\d/.test(document.getElementById("asof")?.textContent ?? "") && !!document.querySelector("#report-list .rep-nav"), null, { timeout: 30000 });
  return { page, log, sent };
}
/** 상대 시각·상태 줄에 흔들리지 않게 자료 표와 주간 보고의 글만 견준다. */
const shown = async (page) => {
  const data = await page.locator("#sources").innerText();
  await page.evaluate(() => { location.hash = "#report/week"; });
  await page.waitForFunction(() => (document.querySelector("#report > .fit-scroll")?.innerText ?? "").length > 100, null, { timeout: 15000 });
  return [data, await page.locator("#report > .fit-scroll").innerText()];
};
try {
  const fresh = makeLatest();
  const same = await open(fresh.extension, null), want = await shown(same.page);
  const stale = await open(oldPc(), null), before = await shown(stale.page);
  assert.notEqual(before[1], want[1], "검사용 옛 자료의 보고서가 최신과 달라야 한다");

  const other = await open(oldPc(), fresh);
  assert.match(await status(other.page), /다른 PC에서 받은 더 최근 자료/);
  const got = await shown(other.page);
  assert.equal(got[1], want[1], "옛 PC의 주간 보고가 최신 자료와 다름");
  assert.equal(other.log.bodies, 1);
  const merges = await other.page.evaluate(() => window.__merges);
  assert.equal(merges.length, 1);
  assert.deepEqual(Object.keys(merges[0]).sort(), Object.keys(fresh.extension).sort());
  for (let i = 0; i < 100 && !other.sent.length; i++) await other.page.waitForTimeout(100);
  const sent = other.sent.at(-1);
  assert.deepEqual(sourceSigs(sent), sourceSigs(fresh), "옛 조각이 든 백업을 올림");
  console.log("옛 자료만 있는 PC: 최신 자료로 보이고, 확장과 올린 자료에 채우고, 옛 조각은 올리지 않음");

  // 채운 확장으로 다시 열면 지문이 같아 본문을 받지 않는다(올린 엑셀도 이 브라우저에 남아 있어야 한다).
  await other.page.addInitScript((c) => { const real = chrome.runtime.sendMessage; chrome.runtime.sendMessage = (id, m, cb) => (m?.type === "getAll" ? setTimeout(() => cb({ ok: true, captures: structuredClone(c) }), 5) : real(id, m, cb)); }, merges[0]);
  await other.page.reload();
  await other.page.waitForFunction(() => /\d+:\d\d/.test(document.getElementById("asof")?.textContent ?? "") && !!document.querySelector("#report-list .rep-nav"), null, { timeout: 30000 });
  assert.equal(other.log.bodies, 1, "채운 뒤에도 최신본 본문을 다시 받음");
  assert.equal(await status(other.page), "확장 연결됨");
  console.log("다시 열기: 이미 최신이라 지문만 견줌");

  const down = await open(oldPc(), fresh, (page) => page.route("**/api/latest-sig", (r) => r.fulfill({ status: 502, contentType: "application/json", body: "{}" })));
  assert.match(await status(down.page), /최신 자료를 확인하지 못해 이 PC에 있는 자료로/);
  assert.equal((await shown(down.page))[1], before[1]);
  assert.deepEqual(await logs(same.page), [true, true]);
  assert.deepEqual(await logs(down.page), [false, false], "확인하지 못한 옛 자료로 예상 기록을 남김");
  console.log("클라우드를 확인하지 못하면: 이 PC 자료로 보이고 그 사실을 알림");

  // 자금계획 줄 기록은 서버가 백업을 저장할 때 채운다. 저장이 화면 계산보다 늦게 끝나도 열어 둔 업무일지와 자금계획 변동에 새 등록이 바로 보여야 한다(코덱스 검토 PR 414).
  for (const [hash, box, text] of [["#log/write", ".wl-ask > li", "자금계획 등록 1건"], ["#money/pchg", "#pchg", "검사등록상사"]]) {
    let saved = false, release;
    const held = new Promise((ok) => { release = ok; });
    const row = (t, tn, ...h) => ({ t, tn, f: "1", io: "지급", h: h.map(([at, date]) => [at, date, 2000000]) }), old = "2026-11-30T00:00:00.000Z";
    const late = await open(fresh.extension, null, async (page) => {
      await page.route("**/api/save", async (r) => { await held; saved = true; await r.fulfill({ contentType: "application/json", body: JSON.stringify({ saved: true }) }); });
      await page.route("**/api/planlog", (r) => r.fulfill({ contentType: "application/json", body: JSON.stringify({ status: 200, more: false, log: { version: 1, from: old, at: old, last: "",
        lines: { "999-2026110101": row("999", "검사상사", [old, "20261226"]), ...(saved ? { "998-2026110102": row("998", "검사등록상사", [old, "20261226"], [new Date().toISOString(), "20261228"]) } : {}) } } }) }));
    });
    await late.page.evaluate((h) => { location.hash = h; }, hash);
    // 저장 전 기록으로 다 그린 뒤에 저장을 끝낸다. 그사이 표의 찾기 칸에 적던 글과 초점도 그대로여야 한다.
    const find = late.page.locator("#pchg .ft-q");
    if (hash === "#log/write") await late.page.locator("#worklog .seg-btn").first().waitFor();
    else { await late.page.locator(box, { hasText: "검사상사" }).waitFor(); await find.focus(); await late.page.keyboard.type("검사"); }
    release();
    await late.page.locator(box, { hasText: text }).first().waitFor({ timeout: 10000 }).catch(() => assert.fail(`${hash}: 저장이 끝난 뒤에도 새 등록이 안 보임`));
    if (hash !== "#log/write") {
      await late.page.keyboard.type("등록");
      assert.equal(await find.inputValue(), "검사등록", "저장이 끝나 다시 그릴 때 찾기 칸에 적던 글이 끊김");
    }
    await late.page.close();
  }
  console.log("저장이 늦게 끝나도: 열어 둔 화면에 새 자금계획 등록이 보임");
} finally {
  await browser.close();
  await server.close();
}

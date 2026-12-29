// 자료 수집 도중 새로고침(문제 분석 2026-12-29 8-1·8-10): 끝난 뒤 다시 열어도 달라진 것과 못 받은 자료가 남고, 확장이 답하지 않으면 알린다. 가상 자료만 쓴다.
import assert from "node:assert/strict";
import { chromium } from "playwright";
import { fakeApi, fakeExtension, startServer } from "./server.mjs";
import { makeCaptures } from "./fixtures.mjs";

const server = await startServer();
const browser = await chromium.launch();
try {
  const ctx = await browser.newContext({ timezoneId: "Asia/Seoul" });
  const open = async (captures, status) => {
    const page = await ctx.newPage();
    page.on("pageerror", (e) => { throw e; });
    await fakeExtension(page, captures);
    if (status) await page.addInitScript((s) => { const at = new Date().toISOString(); window.__status = { ok: true, running: false, stopping: false, finishedAt: at, steps: s, last: Object.fromEntries(s.map((x) => [x.id, { at, state: x.state, note: x.note, label: x.label }])) }; }, status);
    await fakeApi(page, { latest: null, extension: true, log: { unknownApi: [], worklogPosts: [] } });
    await page.goto(server.url + "/#data/sources");
    return page;
  };
  const ready = (page) => page.waitForFunction(() => document.body.classList.contains("ready") && !!document.querySelector("#data-sheet"), null, { timeout: 60000 });

  const a = await open(makeCaptures());
  await ready(a);
  assert.equal(await a.locator("#collectdiff").textContent(), "");
  await a.evaluate(() => { window.__status = { ok: true, running: true, stopping: false, finishedAt: "", steps: [{ id: "journal", label: "분개장", state: "받는 중", note: "" }], last: {} }; });
  await a.click("#collect");
  await a.waitForFunction(() => document.querySelector("#run .step"), null, { timeout: 10000 });
  await a.waitForTimeout(1500);
  await a.close();   // 모으는 중에 창을 닫음

  const after = makeCaptures(), j = after.wehago_journal.parts, k = Object.keys(j)[0];
  j[k].rows = j[k].rows.slice(0, -2);
  const b = await open(after, [{ id: "journal", label: "분개장", state: "끝", note: "" }, { id: "card", label: "신용카드", state: "못 함", note: "로그인이 풀렸습니다" }]);
  await ready(b);
  await b.waitForFunction(() => document.querySelector("#collectdiff")?.textContent.includes("수집 전후 달라진 것"), null, { timeout: 10000 });
  assert.match(await b.locator("#collectdiff").innerText(), /전표/);
  const row = b.locator('#data-sheet tr[data-x="card"]');
  assert.match(await row.innerText(), /받지 못함/);
  assert.match(await row.getAttribute("class"), /\bnd\b/);
  assert.equal(await b.locator("#run .step").count(), 0, "표에 적힌 것을 위에서 되풀이함");
  await b.close();

  // 다시 열면 이미 견준 것을 또 견주지 않는다(직전 자료를 비움). 달라진 것은 마지막 것이 그대로.
  const c = await open(after, [{ id: "journal", label: "분개장", state: "끝", note: "" }]);
  await ready(c); await c.waitForTimeout(1000);
  assert.match(await c.locator("#collectdiff").innerText(), /전표/);
  // 모으는 중에 확장이 답하지 않으면 몇 번 더 묻고 알린다.
  await c.evaluate(() => { window.__status = { ok: true, running: true, stopping: false, finishedAt: "", steps: [{ id: "plan", label: "자금계획", state: "받는 중", note: "" }], last: {} }; });
  await c.click("#collect");
  await c.waitForFunction(() => document.querySelector("#run .step"), null, { timeout: 10000 });
  await c.evaluate(() => { window.__status = { ok: false }; });
  await c.waitForFunction(() => document.getElementById("status").textContent.includes("수집하던 확장이 답하지 않습니다"), null, { timeout: 30000 });
  assert.equal(await c.locator("#collect").isDisabled(), false);
  console.log("수집 도중 새로고침: 달라진 것·못 받은 자료가 남고, 확장이 답하지 않으면 알림");
} finally {
  await browser.close();
  await server.close();
}

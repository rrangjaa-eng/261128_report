// 자료 수집 도중 새로고침(문제 분석 2026-12-29 8-1·8-10): 끝난 뒤 다시 열어도 달라진 것과 못 받은 자료가 남고, 확장이 답하지 않으면 알린다. 가상 자료만 쓴다.
import assert from "node:assert/strict";
import { chromium } from "playwright";
import { fakeApi, fakeExtension, startServer } from "./server.mjs";
import { makeCaptures } from "./fixtures.mjs";

const server = await startServer();
const browser = await chromium.launch();
try {
  const ctx = await browser.newContext({ timezoneId: "Asia/Seoul" });
  const open = async (captures, status, log = { unknownApi: [], worklogPosts: [] }) => {
    const page = await ctx.newPage();
    page.on("pageerror", (e) => { throw e; });
    await fakeExtension(page, captures);
    if (status) await page.addInitScript((s) => { const at = localStorage.__doneAt ??= new Date().toISOString();   // 다시 열어도 같은 수집의 끝난 때(실제 확장은 기록을 그대로 준다)
      window.__status = { ok: true, running: false, stopping: false, finishedAt: at, steps: s, last: Object.fromEntries(s.map((x) => [x.id, { at, state: x.state, note: x.note, label: x.label }])) }; }, status);
    await fakeApi(page, { latest: null, extension: true, log });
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
  await c.close();

  // 매시간 자동 수집: 켜 둔 화면이 스스로 따라가고, 글을 적는 동안에는 미루며, 사이트를 닫아 둔 동안 끝난 것도 다음에 열면 견준다. 업무일지에 「자료 수집」은 남기지 않는다.
  const log = { unknownApi: [], worklogPosts: [] };
  const got = (cut, lead) => { const x = structuredClone(after), p = x.wehago_journal.parts[k]; p.rows = p.rows.slice(0, -cut); p.at = new Date(Date.parse(p.at) + lead).toISOString(); return x; };
  const auto = { on: true, ready: true, last: "2026-12-08T02:00:00Z", next: "2026-12-08T04:00:00Z" };
  const autoDone = ([captures, auto]) => { window.__captures = captures; window.__status = { ok: true, running: false, stopping: false, byAuto: true, finishedAt: new Date().toISOString(), steps: [{ id: "journal", label: "분개장", state: "끝", note: "" }], last: {}, auto }; window.__rev = (window.__rev ?? 1) + 1; };
  const diffText = (page) => page.locator("#collectdiff").innerText();
  const d = await open(after, null, log);
  await d.addInitScript((auto) => { window.__status = { ok: true, running: false, stopping: false, finishedAt: "", steps: [], last: {}, auto }; }, auto);
  await d.reload(); await ready(d);
  await d.waitForFunction(() => document.querySelector("#data-sheet")?.textContent.includes("매일 9시부터 19시까지 매시간"), null, { timeout: 10000 });
  await d.click('#data-sheet button[data-auto="off"]');
  await d.waitForSelector('#data-sheet button[data-auto="on"]', { timeout: 5000 });
  const seen = await diffText(d);
  await d.evaluate(() => { const i = document.createElement("textarea"); i.id = "typing"; document.body.append(i); i.focus(); });
  await d.evaluate(autoDone, [got(6, 3600e3), auto]);
  await d.waitForTimeout(4000);
  assert.equal(await diffText(d), seen, "글을 적는 중에 다시 그림");
  await d.evaluate(() => document.getElementById("typing").remove());
  await d.waitForFunction((x) => document.querySelector("#collectdiff").innerText !== x, seen, { timeout: 15000 });
  const first = await diffText(d);
  await d.waitForTimeout(500);
  await d.close();
  // 닫아 둔 동안 한 번 더
  const e = await open(got(14, 7200e3), null, log);
  await e.addInitScript((auto) => { const at = localStorage.__autoAt ??= new Date().toISOString(); window.__status = { ok: true, running: false, stopping: false, byAuto: true, finishedAt: at, steps: [{ id: "journal", label: "분개장", state: "끝", note: "" }], last: {}, auto }; }, auto);
  await e.reload(); await ready(e);
  await e.waitForFunction((x) => { const t = document.querySelector("#collectdiff").innerText; return t && t !== x; }, first, { timeout: 15000 });
  assert.match(await diffText(e), /전표/);
  assert.ok(!log.worklogPosts.some((x) => x.includes("자료 수집")), "자동 수집을 업무일지에 적음");
  await e.close();
  console.log("수집 도중 새로고침: 달라진 것·못 받은 자료가 남고, 확장이 답하지 않으면 알림. 매시간 자동 수집: 켜 둔 화면과 다음에 연 화면이 견줌");
} finally {
  await browser.close();
  await server.close();
}

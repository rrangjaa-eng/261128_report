// 작성·수신 이름을 읽는 동안 사람이 할 수 있는 일: 인쇄·이동·두 번 누름·줄 고치기·확정(검토 지적 2026-12-28). 가짜 자료만 쓴다.
import assert from "node:assert/strict";
import { chromium } from "playwright";
import { fakeApi, fakeExtension, startServer } from "./server.mjs";
import { makeCaptures, makeLatest } from "./fixtures.mjs";

const server = await startServer();
const browser = await chromium.launch();
const NAME = "사아자";
const at = "2026-01-01T00:00:00Z";
const body = JSON.stringify({ status: 200, data: { version: 1, entries: [], cases: [], reports: [], todos: [], paper: { from: { dept: "", name: NAME, title: "실장", at }, to: { dept: "", name: NAME, title: "사장", at } } }, generation: "1" });

/** 업무일지 응답을 붙잡아 둔 화면. answer() 를 불러야 이름이 온다. */
async function open(hash, first, captures = makeCaptures(), answers = null) {
  const ctx = await browser.newContext();
  ctx.setDefaultTimeout(20000);
  const page = await ctx.newPage();
  await fakeExtension(page, captures);
  await fakeApi(page, { latest: makeLatest(), extension: true, log: { unknownApi: [], worklogPosts: [] } });
  let answer; const held = new Promise((r) => { answer = r; });
  await page.route("**/api/worklog", async (route) => {
    if (route.request().method() !== "GET") return route.fallback();
    await held; await route.fulfill({ contentType: "application/json", body }).catch(() => {});   // 이미 닫힌 화면이면 그만
  });
  await page.addInitScript(() => { // 인쇄할 때마다 그 순간의 종이를 적어 둔다.
    window.prints = [];
    window.print = () => {
      window.dispatchEvent(new Event("beforeprint"));
      const text = (s) => document.querySelector(s)?.innerText ?? "";
      window.prints.push({ sheet: document.querySelector("#print-sheet")?.textContent ?? "", report: text("#report .kdoc-info"), miss: !!document.querySelector("#report-who-miss"), toast: text("#toast"), ev: document.querySelectorAll("#mgmt details.mg-ev[open]").length });
      window.dispatchEvent(new Event("afterprint"));
    }; });
  await page.goto(`${server.url}/${hash}`);
  if (answers) {   // 결산에 정한 값을 넣고 다시 연다
    await page.waitForFunction(async () => (await indexedDB.databases()).some((d) => d.name === "report-261128"));
    await page.evaluate((v) => new Promise((ok, no) => { const q = indexedDB.open("report-261128"); q.onerror = () => no(q.error); q.onsuccess = () => { const t = q.result.transaction("kv", "readwrite"); t.objectStore("kv").put(v, "closing-answers"); t.oncomplete = () => { q.result.close(); ok(); }; t.onerror = () => no(t.error); }; }), answers);
    await page.reload();
  }
  await page.locator(first).first().waitFor({ state: "attached" });
  return { page, answer, prints: () => page.evaluate(() => window.prints), close: () => ctx.close() };
}
const named = (page, root = "#report") => page.locator(`${root} .kdoc-info`, { hasText: NAME }).first().waitFor();
const go = (page, hash) => page.evaluate((h) => { location.hash = h; }, hash);
const openRow = async (page) => { await page.locator("#report-edit").click(); await page.locator("#report .report-doc tr[data-edit] td:last-child").first().click(); await page.locator("#ed-dialog[open]").waitFor(); };

const cases = {
  async "인쇄를 두 번 눌러도 이름이 온 뒤 한 번만"() {
    const x = await open("#report/week", "#report-print");
    await x.page.locator("#report-print").click(); await x.page.locator("#report-print").click();
    assert.equal((await x.prints()).length, 0);
    x.answer(); await named(x.page); await x.page.waitForTimeout(300);
    const p = await x.prints();
    assert.equal(p.length, 1); assert.match(p[0].report, new RegExp(NAME));
    await x.close();
  },
  async "인쇄를 기다리다 다른 보고로 옮기면 인쇄하지 않음"() {
    const x = await open("#report/week", "#report-print");
    await x.page.locator("#report-print").click();
    await go(x.page, "#report/month"); await x.page.locator("#report .kdoc-title", { hasText: "월간" }).waitFor();
    x.answer(); await named(x.page); await x.page.waitForTimeout(300);
    assert.equal((await x.prints()).length, 0);
    await x.close();
  },
  async "답이 없으면 알림을 띄운 뒤 인쇄(대표 보고)"() {
    const x = await open("#report/week", "#report-print");
    await x.page.locator("#report-print").click();
    await x.page.waitForFunction(() => window.prints.length === 1);
    assert.equal((await x.prints())[0].miss, true);
    x.answer(); await x.close();
  },
  async "배당 판단: 답이 없으면 5초 뒤 알리고 인쇄, 오면 그 이름으로 인쇄"() {
    const caps = makeCaptures();
    caps.wehago_opening = { label: "초기이월", ...caps.wehago_opening, parts: { ...caps.wehago_opening?.parts, bsflist_01: { at: new Date().toISOString(), rows: [{ cd_acctit: "37500", nm_acctit: "이월이익잉여금", mn_amt: 500_000_000 }] } } };
    const x = await open("#closing/credit", "[data-div-print]", caps, { dv_big: "없음", dv_wage: "없음", dv_gift: "없음", dv_retire: "없음", shareholders: "가상주주 / 100 / 아니오 / 30,000,000 / 0" });
    const press = () => x.page.evaluate(() => document.querySelector("[data-div-print]").click());   // 접힌 줄 안의 단추. 다시 그리는 사이 옛 단추를 누르지 않게 찾자마자 누른다.
    await press();
    await x.page.waitForFunction(() => window.prints.length === 1);
    assert.match((await x.prints())[0].toast, /업무일지를 읽지 못해/);
    x.answer(); await x.page.waitForTimeout(500);
    await press();
    await x.page.waitForFunction(() => window.prints.length === 2);
    assert.match((await x.prints())[1].sheet, new RegExp(NAME));
    await x.close();
  },
  async "줄을 고치는 중에는 적던 값이 남고, 창을 닫으면 이름이 바뀜"() {
    const x = await open("#report/year", "#report-edit");
    await openRow(x.page);
    const box = x.page.locator("#ed-dialog input[name=planRevenue]");
    await box.fill("1,234");
    x.answer(); await x.page.waitForTimeout(800);
    assert.equal(await box.inputValue(), "1,234");
    await x.page.keyboard.press("Escape");
    await named(x.page);
    await x.close();
  },
  async "인쇄를 기다리다 줄 고치기 창을 열면 인쇄하지 않고 알림"() {
    const x = await open("#report/year", "#report-edit");
    await x.page.locator("#report-print").click();
    await openRow(x.page);
    x.answer();
    await x.page.getByText("줄을 고치는 창이 열려 있어").waitFor();
    assert.equal((await x.prints()).length, 0);
    await x.close();
  },
  async "확정을 기다리다 다른 보고로 옮기면 확정하지 않고 알림"() {
    const x = await open("#report/week", "#report-confirm");
    await x.page.locator("#report-confirm").click();
    await go(x.page, "#report/month"); await x.page.locator("#report .kdoc-title", { hasText: "월간" }).waitFor();
    x.answer();
    await x.page.getByText("다른 보고로 옮겼습니다").waitFor();
    assert.equal(await x.page.locator("#report-confirm").textContent(), "제출 확정");
    assert.equal(await x.page.locator("#report-confirm").isDisabled(), false);
    assert.equal(await x.page.locator('#report-period option[value$="/p"]').count(), 0);   // 월간에도 확정본이 남지 않음
    await go(x.page, "#report/week"); await x.page.locator("#report .kdoc-title", { hasText: "주간" }).waitFor();
    assert.equal(await x.page.locator("#report-confirm").textContent(), "제출 확정");
    await x.close();
  },
  async "확정을 기다리다 「수정」을 켜면 확정하지 않고 까닭을 알림, 끝내고 누르면 그 이름으로 확정"() {
    const x = await open("#report/year", "#report-confirm");
    await x.page.locator("#report-confirm").click();
    await openRow(x.page);
    x.answer();
    await x.page.getByText("「수정」을 켰습니다").waitFor();
    assert.equal(await x.page.locator('#report-period option[value$="/p"]').count(), 0);   // 옛 이름의 확정본이 남지 않음
    await x.page.keyboard.press("Escape"); await named(x.page);
    await x.page.locator("#report-edit").click();
    await x.page.locator("#report-confirm").click();
    await x.page.locator("#report-confirm", { hasText: "확정 완료" }).waitFor();
    await x.close();
  },
  async "경영관리: 이름이 와서 다시 그려도 「근거 전표 줄까지」가 남음"() {
    const x = await open("#mgmt/week", "#mgmt-ev");
    await x.page.locator("#mgmt-ev").check();
    await x.page.locator("#mgmt-print").click();
    x.answer(); await named(x.page, "#mgmt");
    await x.page.waitForFunction(() => window.prints.length === 1);
    assert.equal(await x.page.locator("#mgmt-ev").isChecked(), true);
    assert.ok((await x.prints())[0].ev > 0, "근거 전표가 접힌 채 인쇄됨");
    await x.close();
  },
};
let bad = 0;
const todo = Object.entries(cases).filter(([n]) => n.includes(process.env.CASE ?? ""));
const work = async () => { for (let c; (c = todo.shift());) try { await c[1](); console.log(`✓ ${c[0]}`); } catch (e) { bad++; console.error(`✗ ${c[0]}\n  ${String(e.stack).split("\n").slice(0, 6).join("\n  ")}`); } };
try { await Promise.all([work(), work()]); } finally { await browser.close(); await server.close(); }
if (bad) { console.error(`작성·수신 이름 기다림: ${bad}개 실패`); process.exit(1); }
console.log("작성·수신 이름을 기다리는 동안의 인쇄·이동·고치기·확정 통과");

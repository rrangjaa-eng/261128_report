// 대표 보고 두 탭 회귀 검사. 로그인·실물 출력 없이 프로젝트의 가상 응답만 쓴다.
import assert from "node:assert/strict";
import { chromium } from "playwright";
import { fakeApi, fakeExtension, startServer } from "./server.mjs";
import { makeCaptures, makeLatest } from "./fixtures.mjs";

const server = await startServer();
const browser = await chromium.launch();
const ctx = await browser.newContext();
ctx.setDefaultTimeout(90000);

async function openReport(screen) {
  const page = await ctx.newPage();
  await fakeExtension(page, makeCaptures());
  await fakeApi(page, { latest: makeLatest(), extension: true, log: { unknownApi: [], worklogPosts: [] } });
  await page.addInitScript(() => { window.print = () => { window.printRequested = true; }; });
  await page.goto(server.url + "/#report/" + screen);
  await page.locator("#report-confirm").waitFor();
  return page;
}

async function counts(page) {
  return page.evaluate(async () => {
    const read = req => new Promise((resolve, reject) => {
      req.onsuccess = () => resolve(req.result);
      req.onerror = () => reject(req.error);
    });
    const db = await read(indexedDB.open("report-261128"));
    try {
      const archive = await read(db.transaction("kv").objectStore("kv").get("reportArchive"));
      return ["week", "month"].map(k => Object.values(archive?.[k] ?? {}).reduce((n, doc) => n + 1 + (doc.previous?.length ?? 0), 0));
    } finally { db.close(); }
  });
}
async function submit(page) {
  await page.locator("#report-confirm").click();
  await page.getByRole("button", { name: "확정 완료" }).waitFor();
}
try {
  const week = await openReport("week"), month = await openReport("month");
  await week.locator("#report-print").click();
  await week.waitForFunction(() => window.printRequested);
  assert.deepEqual(await counts(week), [0, 0]);
  await submit(week);
  assert.deepEqual(await counts(week), [1, 0]);
  await submit(month);
  assert.deepEqual(await counts(month), [1, 1]);
  await week.reload();
  await submit(week);
  assert.deepEqual(await counts(week), [2, 1]);
  const old = await week.locator('#report-period option[value$="/p/1"]').getAttribute("value");
  await week.locator("#report-period").selectOption(old);
  await week.locator("#report-reprint").waitFor();
  assert.equal(await week.locator("#report-confirm").count(), 0);
  assert.equal(await week.locator("#report-period").inputValue(), old);
  console.log("주간·월간 동시 보관, 인쇄 분리, 이전 확정본 열기 통과");
} finally {
  await browser.close();
  await server.close();
}

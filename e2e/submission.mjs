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
  await page.addInitScript(() => { // 실제 브라우저처럼 인쇄 창이 닫히면 afterprint 를 보낸다.
    window.print = () => { window.printRequested = true; window.dispatchEvent(new Event("afterprint")); }; });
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
  // 인쇄 뒤 「제출 확정」 알림: 화면에만 한 줄, 인쇄물에는 없음, 확정하면 사라짐.
  const ask = (page) => page.locator("#report-ask p");
  await ask(week).waitFor();
  // 아래로 내려 보던 중이어도 도구 줄 바로 밑에 보인다.
  const gap = () => week.evaluate(() => document.querySelector("#report-ask p").getBoundingClientRect().top - document.querySelector(".rv-bar").getBoundingClientRect().bottom);
  assert.ok(Math.abs(await gap()) < 40, `알림 위치 ${await gap()}`);
  await week.evaluate(() => { document.querySelector("#page-reports .fit-scroll").scrollTop = 600; });
  assert.ok(Math.abs(await gap()) < 40, `내린 뒤 알림 위치 ${await gap()}`);
  await week.evaluate(() => { document.querySelector("#page-reports .fit-scroll").scrollTop = 0; });
  assert.equal(await ask(month).count(), 0);
  if (process.env.SHOT) for (const [w, h] of [[1440, 900], [390, 844]]) { await week.setViewportSize({ width: w, height: h }); await week.screenshot({ path: `${process.env.SHOT}-${w}.png` }); }
  await week.emulateMedia({ media: "print" });
  assert.equal(await ask(week).isVisible(), false);
  await week.emulateMedia({ media: "screen" });
  await submit(week);
  assert.equal(await ask(week).count(), 0);
  // 확정한 뒤 다시 인쇄해도 알리지 않고, 「확정 완료」 표시도 풀리지 않는다.
  await week.locator("#report-print").click();
  assert.equal(await ask(week).count(), 0);
  assert.equal(await week.locator("#report-confirm").isDisabled(), true);
  // 월간·연간을 차례로 인쇄하고 월간으로 돌아와도 월간 알림이 남는다.
  const go = (page, screen) => page.evaluate((s) => { location.hash = `#report/${s}`; }, screen);
  const print = async (page, title) => { await page.locator(".kdoc-title", { hasText: title }).waitFor(); await page.locator("#report-print").click(); await ask(page).waitFor(); };
  await print(month, "월간");
  await go(month, "year");
  await print(month, "연간");
  await go(month, "month");
  await month.locator(".kdoc-title", { hasText: "월간" }).waitFor();
  assert.match(await ask(month).textContent(), /다음 달 비교 기준/);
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
  console.log("주간·월간 동시 보관, 인쇄 분리, 인쇄 뒤 확정 알림, 이전 확정본 열기 통과");
} finally {
  await browser.close();
  await server.close();
}

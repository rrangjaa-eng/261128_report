// 화면을 오갈 때 보던 자리와 키보드 초점(2026-12-29): 뒤로·새로고침·돌아가기는 보던 자리, 새로 누르면 맨 위. 처리한 줄이 사라지면 초점은 다음 줄의 같은 단추. 가상 자료만 쓴다.
import assert from "node:assert/strict";
import { chromium } from "playwright";
import { fakeApi, fakeExtension, startServer } from "./server.mjs";
import { makeCaptures } from "./fixtures.mjs";

const server = await startServer();
const browser = await chromium.launch();
const yOf = (p) => p.evaluate(() => { const b = document.querySelector("main > .page:not([hidden]) .pane:not([hidden]) .fit-scroll, main > .page:not([hidden]) > .fit-scroll"); return Math.round(b && b.scrollHeight > b.clientHeight + 1 && /auto|scroll/.test(getComputedStyle(b).overflowY) ? b.scrollTop : scrollY); });
const toY = (p, y) => p.evaluate((y) => { const b = document.querySelector("main > .page:not([hidden]) .pane:not([hidden]) .fit-scroll, main > .page:not([hidden]) > .fit-scroll"); if (b && b.scrollHeight > b.clientHeight + 1 && /auto|scroll/.test(getComputedStyle(b).overflowY)) b.scrollTop = y; else scrollTo(0, y); }, y);
const ready = async (p) => { await p.waitForFunction(() => /\d+:\d\d/.test(document.getElementById("asof")?.textContent ?? "") && !!document.querySelector("#report-list .rep-nav"), null, { timeout: 60000 }); await p.waitForTimeout(1500); };
try {
  for (const [name, viewport] of [["PC", { width: 1280, height: 520 }], ["휴대폰", { width: 390, height: 700 }]]) {
    const ctx = await browser.newContext({ timezoneId: "Asia/Seoul", viewport }), page = await ctx.newPage();
    page.on("pageerror", (e) => { throw e; });
    const captures = makeCaptures();
    for (const r of captures.intranet_projects.parts.p.rows.slice(0, 3)) { r.견적금액 = String(Number(r.견적금액) * 3); r.행사일 = r.행사일.replace(/^\d{4}-\d\d/, (m) => m.slice(0, 5) + "01"); }
    await fakeExtension(page, captures);
    await fakeApi(page, { latest: null, extension: true, log: { unknownApi: [], worklogPosts: [] } });
    await page.goto(server.url + "/#data/checks"); await ready(page);
    const near = async (y, what) => { await page.waitForTimeout(500); const n = await yOf(page); assert.ok(Math.abs(n - y) <= 2, `${name} · ${what}: ${n}(보던 자리 ${y})`); };
    await toY(page, 260); await page.waitForTimeout(100); const y = await yOf(page);
    assert.ok(y > 100, `${name}: 점검 화면이 구르지 않음(${y})`);
    await page.evaluate(() => { location.hash = "#today/todo"; }); await near(0, "새로 연 화면");
    await page.goBack(); await near(y, "뒤로");
    await page.goForward(); await near(0, "앞으로"); await page.goBack(); await near(y, "다시 뒤로");
    await page.reload(); await ready(page); await near(y, "새로고침");
    await page.evaluate(() => { location.hash = "#money/in"; }); await page.waitForTimeout(200);
    await page.evaluate(() => { location.hash = "#data/checks"; }); await near(0, "주소로 새로 들어옴");
    // 키보드로 이어서 처리: 처리한 줄이 사라지면 다음 줄의 같은 단추
    await page.evaluate(() => { location.hash = "#today/todo"; }); await page.waitForTimeout(500);
    const done = page.locator('#todo-sheet [data-own-act="invoice"][data-todo="done"]'), n = await done.count();
    assert.ok(n >= 2, `${name}: 검사용 계산서 미발행 줄이 ${n}개`);
    const next = await done.nth(1).getAttribute("data-key");
    await done.first().focus(); await page.keyboard.press("Enter");
    await page.waitForFunction((n) => document.querySelectorAll('#todo-sheet [data-own-act="invoice"][data-todo="done"]').length < n, n, { timeout: 20000 });
    await page.waitForTimeout(500);
    const at = await page.evaluate(() => { const e = document.activeElement; return { key: e?.dataset.key ?? null, label: e?.textContent ?? e?.tagName }; });
    assert.deepEqual(at, { key: next, label: "이 금액으로 끝났음" }, `${name}: 처리 뒤 초점`);
    await ctx.close();
  }
  console.log("옮겨 다니기: 뒤로·앞으로·새로고침은 보던 자리, 새로 열면 맨 위, 처리한 뒤 초점은 다음 줄 같은 단추(PC·휴대폰)");
} finally {
  await browser.close();
  await server.close();
}

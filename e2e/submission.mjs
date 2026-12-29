// 대표 보고 두 탭 회귀 검사. 로그인·실물 출력 없이 프로젝트의 가상 응답만 쓴다.
import assert from "node:assert/strict";
import { chromium } from "playwright";
import { fakeApi, fakeExtension, startServer } from "./server.mjs";
import { makeCaptures, makeLatest } from "./fixtures.mjs";

const server = await startServer();
const browser = await chromium.launch();
const ctx = await browser.newContext();
ctx.setDefaultTimeout(90000);

async function openReport(screen, before = async () => {}, hash = "#report/" + screen, first = "#report-confirm") {
  const page = await ctx.newPage();
  await fakeExtension(page, makeCaptures());
  await fakeApi(page, { latest: makeLatest(), extension: true, log: { unknownApi: [], worklogPosts: [] } });
  await before(page);
  await page.addInitScript(() => { // 실제 브라우저처럼 인쇄 창이 닫히면 afterprint 를 보낸다.
    window.print = () => { window.printRequested = true; window.dispatchEvent(new Event("afterprint")); }; });
  await page.goto(server.url + "/" + hash);
  await page.locator(first).first().waitFor();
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
  // 확정을 바로 되돌리면 제출본이 남지 않고 다시 확정할 수 있다(문제 분석 7-5).
  await submit(week);
  await week.locator("#toast button", { hasText: "되돌리기" }).click();
  await week.locator("#report-confirm", { hasText: "제출 확정" }).waitFor();
  assert.deepEqual(await counts(week), [0, 0]);
  await ask(week).waitFor();
  await submit(week);
  assert.equal(await ask(week).count(), 0);
  // 사라진 알림의 「되돌리기」는 그 자리를 눌러도 눌리지 않는다.
  const undo = week.locator("#toast button", { hasText: "되돌리기" }), at = await undo.boundingBox();
  await week.locator("#toast:not(.on)").waitFor({ state: "attached", timeout: 10000 });
  await week.mouse.click(at.x + at.width / 2, at.y + at.height / 2);
  assert.equal(await undo.isDisabled(), true);
  assert.equal(await week.locator("#report-confirm").isDisabled(), true);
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
  // 작성·수신 이름(사용자 카드 2026-12-28): 대표 보고에서 고치면 바로 바뀌고, 확정한 문서의 이름은 그대로다.
  const who = (page) => page.locator("#report .kdoc-info").first().innerText();
  const signs = (page, root = "#report") => page.locator(`${root} .approve`).first().evaluate((t) => [...t.querySelectorAll("th:not(.approve-side)")].map((x) => x.textContent));
  const name = async (page, v, title) => {
    await page.locator("#report-who").click();
    await page.locator('input[name="from-name"]').fill(v);
    if (title !== undefined) await page.locator('input[name="from-title"]').fill(title);
    await page.locator('dialog[open]:has(input[name="from-name"]) button[value="ok"]').click();
    await page.locator("#report .kdoc-info", { hasText: v }).first().waitFor();
  };
  const yr = await openReport("year");
  assert.match(await who(yr), /재무 담당 \/ 대표이사/);
  if (process.env.SHOT) for (const [w, h] of [[1440, 900], [1024, 768], [390, 844]]) { await yr.setViewportSize({ width: w, height: h }); await yr.screenshot({ path: `${process.env.SHOT}-who-${w}.png` }); }
  // 「고친 곳」 단추까지 있을 때도 조작 줄이 화면 밖으로 넘치지 않는다.
  for (const w of [1440, 1100, 1024, 900, 390]) {
    await yr.setViewportSize({ width: w, height: 844 });
    const over = await yr.evaluate(() => { const b = document.querySelector("#report .rv-bar"), x = document.createElement("button"); x.className = "rv-btn"; x.dataset.editsOpen = ""; x.innerHTML = "고친 곳 <b>12</b>"; b.querySelector("#report-who").before(x);
      const r = Math.max(...[...b.querySelectorAll(".rv-btn")].map((y) => y.getBoundingClientRect().right)); const out = { r, w: document.documentElement.clientWidth, h: b.offsetHeight }; x.remove(); return out; });
    assert.ok(over.r <= over.w, `조작 줄 넘침 ${JSON.stringify(over)}`); if (process.env.SHOT) console.log(over);
  }
  await yr.setViewportSize({ width: 1440, height: 900 });
  assert.deepEqual(await signs(yr), ["담당", "대표이사"]);
  // 이름 칸에 함께 적었던 직함을 직함 칸으로 옮기면 「작성 / 수신」 글은 같아도 결재란은 바뀐다.
  await name(yr, "가나다 실장", "");
  assert.deepEqual(await signs(yr), ["담당", "대표이사"]);
  await name(yr, "가나다", "실장");
  await yr.locator("#report .approve th", { hasText: "실장" }).waitFor({ timeout: 10000 });
  assert.deepEqual(await signs(yr), ["실장", "대표이사"]);
  assert.match(await who(yr), /가나다 실장 \/ 대표이사/);
  await submit(yr);
  await name(yr, "라마바", "이사");
  assert.equal(await yr.locator("#report-confirm").textContent(), "제출 확정");
  await go(yr, "month"); await yr.locator("#report .kdoc-title", { hasText: "월간" }).waitFor();
  assert.match(await who(yr), /라마바 이사/);
  await go(yr, "team"); await yr.locator("#report .kdoc-title", { hasText: "실적 보고" }).waitFor();
  assert.match(await who(yr), /라마바 이사/);
  await yr.evaluate(() => { location.hash = "#mgmt/week"; }); await yr.locator("#mgmt .kdoc-info", { hasText: "라마바" }).waitFor(); assert.deepEqual(await signs(yr, "#mgmt"), ["이사", "대표이사"]);
  await yr.evaluate(() => { location.hash = `#report/year/${new Date(Date.now() + 9 * 3600e3).getUTCFullYear()}/p`; });
  await yr.locator("#report-reprint").waitFor();
  assert.match(await who(yr), /가나다 실장/); assert.deepEqual(await signs(yr), ["실장", "대표이사"]); // 확정한 문서의 결재란도 그대로
  assert.equal(await yr.locator("#report-who").count(), 0);
  // 이름을 다 읽기 전에 확정을 눌러도 읽은 이름으로 확정한다. 다 읽을 때까지 두 번 눌러도 한 판만 남는다.
  const paper = { from: { dept: "", name: "사아자", title: "실장", at: "2026-01-01T00:00:00Z" } };
  let let_go; const held = new Promise((r) => { let_go = r; });
  const slow = await openReport("week", (page) => page.route("**/api/worklog", async (route) => {
    if (route.request().method() !== "GET") return route.fallback();
    await held; await route.fulfill({ contentType: "application/json", body: JSON.stringify({ status: 200, data: { version: 1, entries: [], cases: [], reports: [], todos: [], paper }, generation: "1" }) });
  }));
  const had = (await counts(slow))[0];
  assert.match(await who(slow), /재무 담당 \/ 대표이사/);
  await slow.locator("#report-confirm").click();
  assert.equal((await counts(slow))[0], had);
  let_go();
  await slow.getByRole("button", { name: "확정 완료" }).waitFor();
  assert.match(await who(slow), /사아자 실장/);
  await slow.waitForTimeout(1500);   // 처음 여는 계산이 이어서 끝나 다시 그려도 「확정 완료」가 풀리지 않는다
  assert.equal(await slow.locator("#report-confirm").textContent(), "확정 완료");
  assert.equal((await counts(slow))[0], had + 1);
  // 이름을 고친 직후, 서버 저장이 끝나기 전에 확정해도 고친 이름으로 남는다.
  let put; const putHeld = new Promise((r) => { put = r; });
  await slow.unroute("**/api/worklog");
  await slow.route("**/api/worklog", async (route) => { if (route.request().method() === "GET") return route.fallback(); await putHeld; await route.fulfill({ contentType: "application/json", body: JSON.stringify({ status: 200, generation: "2" }) }); });
  await slow.locator("#report-who").click();
  await slow.locator('input[name="from-name"]').fill("자차카");
  await slow.locator('dialog[open]:has(input[name="from-name"]) button[value="ok"]').click();
  await submit(slow);
  assert.match(await who(slow), /자차카 실장/);
  assert.equal((await counts(slow))[0], had + 2);
  put();
  // 경영관리 보고를 바로 열고 일지가 늦게 와도 적은 이름으로 바뀐다. 가장 긴 이름도 표가 넘치지 않는다.
  const log20 = "가".repeat(20), long = { from: { dept: log20, name: log20, title: log20, at: "2026-01-01T00:00:00Z" }, to: { dept: log20, name: log20, title: log20, at: "2026-01-01T00:00:00Z" } };
  const mgmt = await openReport("week", (page) => page.route("**/api/worklog", async (route) => {
    if (route.request().method() !== "GET") return route.fallback();
    await new Promise((r) => setTimeout(r, 4000)); await route.fulfill({ contentType: "application/json", body: JSON.stringify({ status: 200, data: { version: 1, entries: [], cases: [], reports: [], todos: [], paper: long }, generation: "1" }) });
  }), "#mgmt/week", "#mgmt .kdoc-info");
  assert.match(await mgmt.locator("#mgmt .kdoc-info").first().innerText(), /재무 담당/);
  await mgmt.locator("#mgmt-print").click();   // 인쇄도 이름을 다 읽은 뒤에
  await mgmt.locator("#mgmt .kdoc-info", { hasText: log20 }).first().waitFor();
  await mgmt.waitForFunction(() => window.printRequested);
  const wide = (page, root) => page.evaluate((r) => { const t = document.querySelector(`${r} .kdoc-info`), d = t.closest(".doc"); return t.getBoundingClientRect().right - d.getBoundingClientRect().right; }, root);
  assert.ok(await wide(mgmt, "#mgmt") <= 0, `경영관리 표 넘침 ${await wide(mgmt, "#mgmt")}`);
  await go(mgmt, "week"); await mgmt.locator("#report .kdoc-info", { hasText: log20 }).first().waitFor();
  assert.ok(await wide(mgmt, "#report") <= 0, `대표 보고 표 넘침 ${await wide(mgmt, "#report")}`);
  // 못 읽었으면 화면에만 알리고 기본 이름으로 확정하지 않는다.
  const broken = await openReport("week", (page) => page.route("**/api/worklog", (route) => route.fulfill({ status: 500, contentType: "application/json", body: "{}" })));
  await broken.locator("#report-who-miss").waitFor();
  await broken.locator("#report-confirm").click();
  await broken.getByText("작성·수신 이름을 읽지 못했습니다").waitFor();
  assert.equal((await counts(broken))[0], had + 2);
  await broken.locator("#report-who").click();
  await broken.getByText("작성·수신 정보를 열 수 없습니다").waitFor();
  await broken.evaluate(() => { location.hash = "#mgmt/week"; }); await broken.locator("#mgmt-who-miss").waitFor(); await go(broken, "week");
  await broken.emulateMedia({ media: "print" });
  assert.equal(await broken.locator("#report-who-miss").isVisible(), false);
  console.log("작성·수신 이름: 고치기, 확정본 그대로, 읽기 전 확정, 못 읽음 알림 통과");
  console.log("주간·월간 동시 보관, 인쇄 분리, 인쇄 뒤 확정 알림, 이전 확정본 열기 통과");
} finally {
  await browser.close();
  await server.close();
}

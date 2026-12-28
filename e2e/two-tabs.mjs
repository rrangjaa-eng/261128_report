// 같은 브라우저의 두 탭(2026-12-28): 한 탭에서 저장한 답을 다른 탭이 새로고침 없이 다시 읽어 계산한다. 가상 자료만 쓴다.
import assert from "node:assert/strict";
import { chromium } from "playwright";
import { fakeApi, fakeExtension, startServer } from "./server.mjs";
import { makeCaptures } from "./fixtures.mjs";

const server = await startServer();
const browser = await chromium.launch();
try {
  const ctx = await browser.newContext({ timezoneId: "Asia/Seoul" });
  const open = async () => {
    const page = await ctx.newPage();
    page.on("pageerror", (e) => { throw e; });
    // 계산서를 덜 낸 프로젝트 하나: 장부에 매출이 있는 첫 프로젝트의 견적을 장부보다 크게 둔다.
    const captures = makeCaptures(), rows = captures.intranet_projects.parts.p.rows;
    rows[0].견적금액 = String(Number(rows[0].견적금액) * 3); rows[0].행사일 = rows[0].행사일.replace(/^\d{4}-\d\d/, (m) => m.slice(0, 5) + "01");
    await fakeExtension(page, captures);
    await fakeApi(page, { latest: null, extension: true, log: { unknownApi: [], worklogPosts: [] } });
    await page.goto(server.url + "/#today/todo");
    await page.waitForFunction(() => /\d+:\d\d/.test(document.getElementById("asof")?.textContent ?? "") && !!document.querySelector("#report-list .rep-nav"), null, { timeout: 60000 });
    await page.waitForTimeout(3000);
    return page;
  };
  const a = await open(), b = await open();
  const ask = (p) => p.getByRole("button", { name: "이 금액으로 끝났음" });
  const n = await ask(b).count();
  assert.ok(n > 0, "검사용 계산서 미발행 줄이 없음");
  // 다른 탭에서 글을 적는 중이면 적던 글을 지키고, 다 적고 나온 뒤에 바뀐다.
  await b.evaluate(() => { const i = document.createElement("input"); i.id = "e2e-typing"; document.body.append(i); i.focus(); });
  await ask(a).first().dispatchEvent("click");
  await a.waitForFunction((n) => [...document.querySelectorAll("button")].filter((x) => x.textContent.trim() === "이 금액으로 끝났음").length < n, n, { timeout: 20000 });
  await b.waitForTimeout(5000);
  assert.equal(await ask(b).count(), n, "적는 중인데 화면을 다시 그림");
  await b.evaluate(() => document.getElementById("e2e-typing").remove());
  await b.waitForFunction((n) => [...document.querySelectorAll("button")].filter((x) => x.textContent.trim() === "이 금액으로 끝났음").length < n, n, { timeout: 20000 })
    .catch(() => assert.fail("다른 탭에서 답한 것이 새로고침 전까지 남음"));
  // 두 탭이 서로 알리며 끝없이 다시 계산하지 않는다.
  await a.waitForTimeout(6000);
  const quiet = async (p) => p.evaluate(() => new Promise((ok) => { let k = 0; const c = new BroadcastChannel("report-261128-saved"); c.onmessage = () => { k++; }; setTimeout(() => { c.close(); ok(k); }, 8000); }));
  assert.deepEqual(await Promise.all([quiet(a), quiet(b)]), [0, 0], "가만히 두어도 두 탭이 서로 계속 알림");
  // 올린 엑셀이 바뀌었다는 알림이면 자료부터 다시 받는다.
  const got = await b.evaluate(() => window.__getAll);
  await a.evaluate(() => { const c = new BroadcastChannel("report-261128-saved"); c.postMessage(["uploads"]); setTimeout(() => c.close(), 500); });
  await b.waitForFunction((k) => window.__getAll > k, got, { timeout: 20000 });
  console.log("두 탭: 한 탭의 답이 다른 탭에 새로고침 없이 반영, 적는 중에는 미룸, 끝없이 되풀이하지 않음");
} finally {
  await browser.close();
  await server.close();
}

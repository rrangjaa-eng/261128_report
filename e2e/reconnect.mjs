// 서버와 끊겼다 이어질 때: 못 올린 값을 저절로 다시 올리고, 올라가기 전에 창을 닫으려 하면 묻고, 새 판을 알린다(2026-12-29). 가상 자료만 쓴다.
import assert from "node:assert/strict";
import { gunzipSync } from "node:zlib";
import { chromium } from "playwright";
import { fakeApi, fakeExtension, startServer } from "./server.mjs";
import { makeCaptures, makeLatest } from "./fixtures.mjs";

const server = await startServer();
const browser = await chromium.launch();
const json = (r, status, body) => r.fulfill({ status, contentType: "application/json", body: JSON.stringify(body) });
const until = async (page, f, what) => { for (let i = 0; i < 300; i++) { if (await f()) return; await page.waitForTimeout(100); } assert.fail(what); };
try {
  const page = await browser.newPage({ viewport: { width: 1440, height: 900 } });
  await fakeExtension(page, makeCaptures());
  await fakeApi(page, { latest: makeLatest(), extension: true, log: { unknownApi: [], worklogPosts: [] } });
  let mode = "ok", build = "";
  const sent = [];
  await page.route("**/api/save", (r) => {
    if (mode === "down") return r.abort("internetdisconnected");
    if (mode === "login") return json(r, 401, {});
    sent.push(JSON.parse(gunzipSync(r.request().postDataBuffer()).toString("utf8")));
    return json(r, 200, { status: 200, saved: true });
  });
  await page.route("**/api/me", (r) => json(r, 200, { email: "tester@example.com", build }));
  await page.goto(server.url + "/#watch/leave");
  await page.locator('#x-a-leave [data-wnote="leave"]').click({ timeout: 90000 });
  const form = page.locator("#x-n-leave form[data-wn-form]");
  await form.waitFor({ state: "visible" });
  await until(page, () => sent.length, "처음 올리기가 없음");
  await page.waitForTimeout(3000);

  const fail = page.locator("#cloudfail");
  const put = async (days) => {
    const row = form.locator("tbody tr").first();
    await row.locator('[name="dept"]').fill("시험팀"); await row.locator('[name="days"]').fill(days);
    await form.locator('button[name="save"]').click();
  };
  const has = (days) => sent.some((b) => b.settings?.watchNotes?.leave?.some((x) => String(x.days) === days));

  mode = "down";
  await put("3");
  await fail.waitFor({ state: "visible", timeout: 30000 });
  assert.match(await fail.getAttribute("title"), /인터넷 연결/, "연결이 끊긴 까닭이 안 보임");
  const asked = await page.evaluate(() => { const e = new Event("beforeunload", { cancelable: true }); dispatchEvent(e); return e.defaultPrevented; });
  assert.equal(asked, true, "아직 안 올라간 값이 있는데 창 닫기를 묻지 않음");
  mode = "ok";
  await until(page, async () => { await page.evaluate(() => dispatchEvent(new Event("online"))); return has("3"); }, "이어진 뒤 저절로 다시 올리지 않음");
  await fail.waitFor({ state: "hidden", timeout: 10000 });
  const quiet = await page.evaluate(() => { const e = new Event("beforeunload", { cancelable: true }); dispatchEvent(e); return e.defaultPrevented; });
  assert.equal(quiet, false, "다 올라갔는데 창 닫기를 물음");
  console.log("끊겼다 이어짐: 까닭을 알리고, 저절로 다시 올리고, 올라가기 전에만 창 닫기를 물음");

  mode = "login";
  await put("4");
  await fail.waitFor({ state: "visible", timeout: 30000 });
  assert.match(await fail.getAttribute("title"), /새로고침해 다시 로그인/, "로그인이 풀린 것을 알리지 않음");
  mode = "ok";
  console.log("로그인 풀림: 새로고침해 다시 로그인하라고 알림");

  // 새 판: 같은 판이면 숨고, 다른 판이면 위 줄에 단추가 나온다. 눌러야만 새로고침한다.
  const btn = page.locator("#newbuild");
  build = await page.evaluate(() => document.querySelector('script[type="module"][src^="/assets/"]').getAttribute("src"));
  for (const [w, h] of [[1440, 900], [390, 844]]) {
    await page.setViewportSize({ width: w, height: h });
    const now = build; build = now;
    await page.reload(); await until(page, async () => (await page.locator("#who").textContent()) !== "", "계정을 못 읽음");
    assert.equal(await btn.isHidden(), true, "같은 판인데 새 판이라고 알림");
    build = "/assets/index-new.js";
    await page.reload(); await btn.waitFor({ state: "visible", timeout: 30000 });
    const [box, over] = [await btn.boundingBox(), await page.evaluate(() => document.documentElement.scrollWidth - innerWidth)];
    assert.ok(box.x >= 0 && box.x + box.width <= w, `새 판 단추가 ${w}px 화면 밖으로 나감`);
    assert.ok(over <= 0, `새 판 단추 때문에 ${w}px 화면이 가로로 넘침`);
    if (process.env.E2E_SHOT) await page.screenshot({ path: `${process.env.E2E_SHOT}-${w}.png`, clip: { x: 0, y: 0, width: w, height: 260 } });
    // 저장 실패까지 함께 떠도 두 알림의 글이 잘리지 않는다. 1280px 은 PC 에서 가장 빠듯한 폭.
    for (const ww of w > 860 ? [1440, 1280, 1100, 1000, 861] : [390, 360]) {
      await page.setViewportSize({ width: ww, height: h });
      const cut = await page.evaluate(() => {
        const f = document.getElementById("cloudfail"), was = f.hidden; f.hidden = false;
        const out = ["cloudfail", "newbuild"].map((id) => document.getElementById(id)).filter((e) => e.scrollWidth > e.clientWidth || e.getBoundingClientRect().right > innerWidth || e.getBoundingClientRect().left < 0).map((e) => e.id);
        const low = innerWidth <= 860 ? [f.getBoundingClientRect().height, document.querySelector(".topbar").getBoundingClientRect().bottom - f.getBoundingClientRect().bottom] : [36, 0];
        const wide = document.documentElement.scrollWidth - innerWidth; f.hidden = was;
        return { out, low, wide };
      });
      assert.deepEqual(cut.out, [], `${ww}px: 알림 둘이 함께 뜨면 잘림`);
      assert.ok(cut.low[0] >= 36 && cut.low[1] >= 0, `${ww}px: 알림이 낮거나 위 줄 밖으로 나감 ${cut.low}`);
      assert.ok(cut.wide <= 0, `${ww}px: 알림 둘 때문에 가로로 넘침`);
    }
    build = now;
  }
  console.log("새 판: 다른 판이 올라가면 PC·휴대폰 위 줄에 새로고침 단추가 나옴");
} finally {
  await browser.close();
  await server.close();
}

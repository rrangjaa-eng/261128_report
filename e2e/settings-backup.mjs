// 화면에서 직접 넣은 값이 저장 뒤 스스로 클라우드에 올라가는지(흩어진 곳 고치기 1묶음, 2026-12-25). 가상 자료만 쓴다.
import assert from "node:assert/strict";
import { gunzipSync } from "node:zlib";
import { chromium } from "playwright";
import { fakeApi, fakeExtension, startServer } from "./server.mjs";
import { makeCaptures, makeLatest } from "./fixtures.mjs";

const server = await startServer();
const browser = await chromium.launch();
try {
  const page = await browser.newPage();
  await fakeExtension(page, makeCaptures());
  await fakeApi(page, { latest: makeLatest(), extension: true, log: { unknownApi: [], worklogPosts: [] } });
  const sent = [];
  await page.route("**/api/save", (r) => { sent.push(JSON.parse(gunzipSync(r.request().postDataBuffer()).toString("utf8"))); return r.fulfill({ contentType: "application/json", body: JSON.stringify({ saved: true }) }); });
  await page.goto(server.url + "/#watch/leave");
  const form = page.locator('form[data-wn-kind="leave"]');
  await form.waitFor({ state: "attached", timeout: 90000 });
  while (!sent.length) await page.waitForTimeout(200);   // 처음 올리기가 끝난 뒤에 넣는다
  await page.waitForTimeout(3000);
  assert.equal(sent.some((b) => b.settings?.watchNotes), false);
  const row = form.locator("tbody tr").first();
  await row.locator('[name="dept"]').fill("시험팀");
  await row.locator('[name="days"]').fill("3");
  await form.locator('button[type="submit"]').click();
  for (let i = 0; i < 100 && !sent.some((b) => b.settings?.watchNotes); i++) await page.waitForTimeout(100);
  const last = sent.at(-1);
  assert.equal(last.settings?.watchNotes?.leave?.length, 1, "넣은 칸이 클라우드로 올라가지 않음");
  assert.ok(last.savedAt["s:watchNotes/leave"]?.at);
  console.log("경영 살핌에 넣은 칸: 저장 뒤 스스로 클라우드에 올라감");
} finally {
  await browser.close();
  await server.close();
}

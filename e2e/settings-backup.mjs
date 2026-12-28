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
  await page.locator('#x-a-leave [data-wnote="leave"]').click({ timeout: 90000 });   // 「남은 연차 적기」 → 「직접 적는 값」의 그 줄이 펴진다
  const form = page.locator("#x-n-leave form[data-wn-form]");
  await form.waitFor({ state: "visible" });
  while (!sent.length) await page.waitForTimeout(200);   // 처음 올리기가 끝난 뒤에 넣는다
  await page.waitForTimeout(3000);
  assert.equal(sent.some((b) => b.settings?.watchNotes), false);
  const row = form.locator("tbody tr").first();
  await row.locator('[name="dept"]').fill("시험팀");
  await row.locator('[name="days"]').fill("3");
  await form.locator('button[name="save"]').click();
  for (let i = 0; i < 100 && !sent.some((b) => b.settings?.watchNotes); i++) await page.waitForTimeout(100);
  const last = sent.at(-1);
  assert.equal(last.settings?.watchNotes?.leave?.length, 1, "넣은 칸이 클라우드로 올라가지 않음");
  assert.ok(Object.keys(last.savedAt).some((k) => k.startsWith("s:watchNotes/leave/") && last.savedAt[k].at), "넣은 줄마다 저장한 때가 없음");
  console.log("경영 살핌에 넣은 칸: 저장 뒤 스스로 클라우드에 올라감");

  // 계좌를 고치는 사이 다른 기기가 은행·계좌번호를 바꾸면: 섞지 않고 알리고, 칸을 닫으면 바뀐 계좌가 보여 다시 고칠 수 있다.
  const acc = (bank, number) => ({ version: 1, accounts: [{ id: "a1", code: "101", name: "가상무대", bank, number, holder: "가상무대", main: true, updatedAt: "2026-12-01T00:00:00.000Z" }] });
  const cloud = { gen: 1, data: acc("신한", "100000000001") };
  let other = true;
  await page.route("**/api/accounts", (r) => {
    const q = r.request(), json = (status, body) => r.fulfill({ status, contentType: "application/json", body: JSON.stringify(body) });
    if (q.method() === "GET") return json(200, { status: 200, data: cloud.data, generation: String(cloud.gen) });
    if (other) { other = false; cloud.gen++; cloud.data = acc("국민", "200000000002"); }
    if (q.headers()["x-store-generation"] !== String(cloud.gen)) return json(409, { error: "판 다름", data: cloud.data, generation: String(cloud.gen) });
    cloud.gen++; cloud.data = JSON.parse(q.postData());
    return json(200, { status: 200, generation: String(cloud.gen) });
  });
  await page.goto(server.url + "/#money/pay");
  await page.reload();
  await page.locator('#r-pay [data-span]', { hasText: "저장된 계좌 1곳" }).click();
  const edit = async () => { await page.locator('#r-acc-a1 [data-act="edit"]').click(); return page.locator('form[data-form="edit"]'); };
  let f = await edit();
  await f.locator('[name="bank"]').fill("우리");
  await f.locator('button[type="submit"]').click();
  await f.locator('[role="alert"]', { hasText: "다른 기기에서 바뀐 계좌" }).waitFor({ timeout: 5000 });
  assert.equal(cloud.data.accounts[0].bank, "국민", "다른 기기의 은행을 덮음");
  assert.equal(await f.locator('[name="bank"]').inputValue(), "우리", "넣던 값이 지워짐");
  await f.locator('[data-act="close"]').click();
  f = await edit();
  assert.equal(await f.locator('[name="bank"]').inputValue(), "국민", "칸을 닫고 다시 열어도 바뀐 계좌가 안 보임");
  await f.locator('[name="bank"]').fill("우리");
  await f.locator('button[type="submit"]').click();
  await f.waitFor({ state: "detached", timeout: 5000 });
  assert.deepEqual([cloud.data.accounts[0].bank, cloud.data.accounts[0].number], ["우리", "200000000002"]);
  console.log("계좌를 두 기기에서 동시에 고침: 섞지 않고 알리고, 바뀐 계좌를 보고 다시 고침");
} finally {
  await browser.close();
  await server.close();
}

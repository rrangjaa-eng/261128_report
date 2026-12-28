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
  const captures = makeCaptures();
  captures.wehago_opening.parts.bsflist_01.rows.push({ cd_acctit: "26000", nm_acctit: "단기차입금", cd_trade: "98000", nm_trade: "가상은행", mn_amt: 50_000_000 });
  await fakeExtension(page, captures);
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

  // 팀 목표·차입금 만기를 적는 사이 다른 탭에서 다른 칸을 넣으면: 고친 칸만 저장하고 다른 탭의 칸은 남는다(2026-12-28).
  const kv = (key, value) => page.evaluate(([k, v]) => new Promise((ok, no) => {
    const o = indexedDB.open("report-261128", 1);
    o.onsuccess = () => { const s = o.result.transaction("kv", v === null ? "readonly" : "readwrite").objectStore("kv"), q = v === null ? s.get(k) : s.put(v, k); q.onsuccess = () => { ok(v === null ? q.result : null); o.result.close(); }; q.onerror = () => no(q.error); };
  }), [key, value]);
  const saved = async (key, want) => { let v; for (let i = 0; i < 50; i++) { v = await kv(key, null); if (want(v)) break; await page.waitForTimeout(100); } return v; };
  await page.goto(server.url + "/#own/team-goal");
  const goals = page.locator("#own-targets");
  await goals.waitFor({ state: "visible" });
  const year = await goals.getAttribute("data-year"), team = await goals.locator("input").first().getAttribute("name");
  await kv("teamTargets", { [year]: { other: 7 }, 2020: { other: 8 } });
  await goals.locator("input").first().fill("1,000");
  await goals.locator('button[type="submit"]').click();
  assert.deepEqual(await saved("teamTargets", (v) => v?.[year]?.[team]), { [year]: { other: 7, [team]: 1000 }, 2020: { other: 8 } }, "다른 탭의 팀 목표를 지움");
  await page.goto(server.url + "/#own/loans");
  const loans = page.locator("#own-loans");
  await loans.waitFor({ state: "visible" });
  const key = (await loans.locator('input[name^="due:"]').first().getAttribute("name")).slice(4);
  await page.waitForTimeout(3000);   // 팀 목표를 저장한 뒤의 다시 계산이 끝나고 적는다(그 사이 화면을 통째로 다시 그린다)
  await kv("loanDue", { 999999: "20270101" }); await kv("loanDueState", { 999999: "예정" });
  await loans.locator('input[name^="due:"]').first().fill("2027-05-31");
  await loans.locator("select").first().selectOption("상환");
  await loans.locator('button[type="submit"]').click();
  assert.deepEqual(await saved("loanDueState", (v) => v?.[key]), { 999999: "예정", [key]: "상환" }, "다른 탭의 만기 상태를 지움");
  assert.deepEqual(await kv("loanDue", null), { 999999: "20270101", [key]: "20270531" }, "다른 탭의 차입금 만기를 지움");
  console.log("팀 목표·차입금 만기: 고친 칸만 저장하고 다른 탭에서 넣은 칸은 남음");
} finally {
  await browser.close();
  await server.close();
}

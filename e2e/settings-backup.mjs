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
  Object.values(captures.wehago_journal.parts)[0].rows.push(...Object.values(captures.wehago_journal_prev.parts)[0].rows);   // 분개장에 두 해가 있어 「결산할 해」를 바꿀 수 있다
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
  // 「만기 상환 예정」은 상환일이 있어야 저장된다: 날짜가 비면 말없이 버리지 않고 알린다(2026-12-28).
  await loans.locator('input[name^="due:"]').first().fill("");
  await loans.locator("select").first().selectOption("상환");
  await loans.locator('button[type="submit"]').click();
  const refused = () => loans.locator('input[name^="due:"]').first().evaluate((i) => i.validationMessage);
  assert.equal(await refused(), "만기 상환 예정이면 상환일을 넣어 주세요.");
  await loans.locator("select").first().selectOption("완료");
  assert.equal(await refused(), "", "연장으로 되돌려도 저장이 막혀 있음");
  await loans.locator("select").first().selectOption("상환");
  assert.deepEqual(await kv("loanDueState", null), { 999999: "예정" }, "상환일 없는 만기 상환 예정을 저장함");
  await loans.locator('input[name^="due:"]').first().fill("2027-05-31");
  await loans.locator('button[type="submit"]').click();
  assert.deepEqual(await saved("loanDueState", (v) => v?.[key]), { 999999: "예정", [key]: "상환" }, "다른 탭의 만기 상태를 지움");
  assert.deepEqual(await kv("loanDue", null), { 999999: "20270101", [key]: "20270531" }, "다른 탭의 차입금 만기를 지움");
  console.log("팀 목표·차입금 만기: 고친 칸만 저장하고 다른 탭에서 넣은 칸은 남음");

  // 한 칸을 저장해 전체를 다시 계산해도, 아직 저장하지 않은 다른 칸에 적던 값은 남는다(2026-12-28).
  await page.waitForTimeout(3000);
  const min = page.locator("#own-min");
  await min.evaluate((e) => { e.value = "1,234"; });   // 접힌 줄에 있어도 되게 값만 적는다
  await loans.locator('input[name^="due:"]').first().fill("2027-06-30");
  await loans.locator('button[type="submit"]').click();
  await saved("loanDue", (v) => v?.[key] === "20270630");
  await page.waitForTimeout(3000);
  assert.equal(await min.inputValue(), "1,234", "차입금 만기를 저장하자 최소 보유현금에 적던 값이 지워짐");
  assert.equal(await loans.locator('input[name^="due:"]').first().inputValue(), "2027-06-30");
  console.log("적던 값: 다른 칸을 저장해 다시 계산해도 남음");

  // 주주 줄을 적는 사이 다른 탭에서 다른 주주를 더하면 둘 다 남고, 이미 저장된 줄의 이름·값은 그대로다(2026-12-28).
  const old = { sh_1_name: "가상주주1", sh_1_share: 60, sh_4_name: "가상주주2", sh_4_share: 40 };
  await kv("closing-answers", old);
  await page.goto(server.url + "/#closing/dividend"); await page.reload();
  const sh = page.locator("#closing form.shareholders");
  await sh.waitFor({ state: "attached", timeout: 90000 }); await page.waitForTimeout(3000);
  const fields = () => sh.locator("[data-sh-row]").evaluateAll((rs) => rs.map((r) => r.querySelector('[data-q$="_name"]').value));
  assert.deepEqual(await fields(), ["가상주주1", "가상주주2"]);
  await sh.locator("[data-sh-add]").evaluate((b) => b.click());
  const id = await sh.locator("[data-sh-row]").last().evaluate((r) => { r.querySelector('[data-q$="_name"]').value = "가상주주3"; return r.dataset.shRow; });
  assert.match(id, /-/, "새 줄에 겹치지 않는 이름이 없음");
  await kv("closing-answers", { ...old, sh_other_name: "다른탭주주", region: "수도권 밖" });
  await sh.evaluate((f) => f.requestSubmit());
  const { byYear: _, ...got } = await saved("closing-answers", (v) => v?.[`sh_${id}_name`]);
  assert.deepEqual(got, { ...old, sh_other_name: "다른탭주주", region: "수도권 밖", [`sh_${id}_name`]: "가상주주3" });
  await page.waitForTimeout(3000);
  assert.deepEqual((await fields()).sort(), ["가상주주1", "가상주주2", "가상주주3", "다른탭주주"].sort());
  await sh.locator('[data-sh-row="1"] [data-sh-del]').evaluate((b) => b.click());
  await sh.evaluate((f) => f.requestSubmit());
  const left = await saved("closing-answers", (v) => v && !("sh_1_name" in v));
  assert.deepEqual([left.sh_1_name, left.sh_1_share, left.sh_4_name, left.sh_4_share, left.sh_other_name], [undefined, undefined, "가상주주2", 40, "다른탭주주"]);
  console.log("주주 칸: 두 탭에서 더한 줄이 모두 남고, 앞줄을 빼도 뒷줄은 그대로");
  // 다른 탭에서 결산할 해를 바꾸면, 이 탭에 적던 앞 해의 글은 새 해의 칸에 들어가지 않는다. 같은 해면 남는다.
  const typing = page.locator("#closing form.closing-form:not(.shareholders):not(.year) input[data-q]").first(), q = await typing.getAttribute("data-q");
  const typed = page.locator(`#closing [data-q="${q}"]`), yearBox = page.locator("#closing form.year select");
  const saveShareholders = async (name) => {
    await sh.locator('[data-sh-row="4"] [data-q$="_name"]').evaluate((e, v) => { e.value = v; }, name);
    await sh.evaluate((f) => f.requestSubmit());
    await saved("closing-answers", (v) => JSON.stringify(v).includes(name));
    await page.waitForTimeout(3000);
  };
  await page.waitForTimeout(3000);   // 앞 저장의 다시 그리기가 끝난 뒤에 적는다(검사가 화면에서 떨어진 옛 칸에 적지 않게)
  await typed.evaluate((e) => { e.value = "777"; });
  await saveShareholders("가상주주4");
  assert.equal(await typed.inputValue(), "777", "같은 해인데 적던 값이 지워짐");
  const to = await yearBox.evaluate((e) => { const now = /\d{4}/.exec(e.selectedOptions[0].text)[0]; return [...e.options].map((o) => o.value).find((y) => /^\d{4}$/.test(y) && y !== now); });
  assert.ok(to, "고를 다른 해가 없음");
  await kv("closing-answers", { ...(await kv("closing-answers", null)), closingYear: Number(to) });
  await sh.evaluate((f) => f.requestSubmit());
  await page.waitForTimeout(3000);
  assert.equal(await yearBox.inputValue(), to);
  assert.notEqual(await typed.inputValue(), "777", "앞 해에 적던 글이 다른 해의 칸에 들어감");
  await typed.evaluate((e) => { e.value = "888"; });
  await yearBox.evaluate((e) => { e.value = ""; e.dispatchEvent(new Event("change", { bubbles: true })); });   // 이 탭에서 바꿔도 같다
  await page.waitForTimeout(3000);
  assert.equal(await yearBox.inputValue(), "");
  assert.notEqual(await typed.inputValue(), "888", "이 탭에서 해를 바꿨는데 앞 해의 글이 남음");
  await kv("closing-answers", { ...(await kv("closing-answers", null)), closingYear: Number(to) });
  console.log("적던 값: 결산할 해가 바뀌면 다른 해의 칸에 들어가지 않음");

  // 다시 계산하는 사이에는 화면의 해와 계산 중인 해가 잠깐 다르다. 세법 확인은 화면에 보이던 해로 저장한다(2026-12-28).
  const law = page.locator("#closing form.law-form");
  await law.evaluate((f) => { f.closest("[data-year]").dataset.year = "2019"; f.querySelector("input[data-rk^='credit:']").checked = true; f.querySelector("[data-law-src]").value = "가상 근거"; const w = f.querySelector("[data-law-who]"); if (w) w.value = "가상 세무사"; f.requestSubmit(); });
  await page.waitForTimeout(3000);
  const rules = JSON.stringify(await kv("closing-rules", null));
  assert.match(rules ?? "", /2019/, "세법 확인이 화면에 보이던 해가 아닌 해로 저장됨: " + rules + (await page.locator("#closing [data-law-msg]").textContent()));
  await kv("closing-rules", {});
  console.log("세법 확인: 화면에 보이던 해로 저장");

  // 장부에 없는 사원 코드가 저장돼 있으면 그대로 보이고, 「미확인」으로 바꿔 저장할 수 있다.
  const sheets = await kv("closing-answers", null);
  await kv("closing-answers", { sh_4_name: "가상주주2", sh_4_wage: "987654", closingYear: sheets.closingYear });
  await page.reload();
  await sh.waitFor({ state: "attached", timeout: 90000 }); await page.waitForTimeout(3000);
  const wage = sh.locator('[data-q="sh_4_wage"]');
  assert.equal(await wage.inputValue(), "987654", "저장된 사원 코드가 화면에 안 보임");
  await wage.evaluate((e) => { e.value = ""; });
  await sh.evaluate((f) => f.requestSubmit());
  assert.equal("sh_4_wage" in (await saved("closing-answers", (v) => !JSON.stringify(v).includes("987654"))), false, "저장된 사원 코드를 지울 수 없음");
  console.log("주주 칸: 장부에 없는 사원 코드도 보이고 지울 수 있음");
} finally {
  await browser.close();
  await server.close();
}

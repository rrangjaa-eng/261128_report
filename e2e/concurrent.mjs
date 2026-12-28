// 같은 사이트 두 탭에서 서로 다른 지급·이력·파일을 저장한다. 임시 브라우저와 가상 데이터만 사용.
import assert from "node:assert/strict";
import { chromium } from "playwright";
import { buildSync } from "esbuild";
import { startServer } from "./server.mjs";

const code = buildSync({
  stdin: {
    contents: `
      import { indexedDbBackend, makeStore } from "./web/src/localstore";
      import { makePayoutChecks } from "./web/src/payouts/checks";
      import { addLog, readLog } from "./web/src/transfer/history";
      const db = indexedDbBackend("concurrent-test");
      const checks = makePayoutChecks(db), store = makeStore(db);
      window.ready = checks.load();
      window.save = async ([id, date]) => {
        await checks.set(date, "off", id, false);
        await addLog(db, { madeAt: "2026-12-01T01:00:00.000Z", payDate: date, file: id + date,
          items: [{ tradeName: "mock", sig: id + date, amount: 1 }] });
        await store.saveUpload(id + date, { label: id, parts: { x: { at: "2026-12-01T01:00:00.000Z", rows: [] } } });
      };
      window.counts = async date => {
        await checks.reload();
        return [checks.off(date).size, (await readLog(db)).filter(r => r.payDate === date).length,
          Object.keys(await store.loadUploads()).filter(k => k.endsWith(date)).length];
      };
    `,
    loader: "ts", resolveDir: process.cwd(),
  },
  write: false, bundle: true, platform: "browser",
}).outputFiles[0].text;
const server = await startServer();
const browser = await chromium.launch();
try {
  const ctx = await browser.newContext();
  const tabs = await Promise.all(["a", "b"].map(async id => {
    const page = await ctx.newPage();
    const url = server.url + "/localcheck";
    await page.route(url, r => r.fulfill({ contentType: "text/html", body: "<html></html>" }));
    await page.goto(url);
    await page.addScriptTag({ content: code });
    await page.evaluate(() => window.ready);
    return { id, page };
  }));
  for (let i = 0; i < 10; i++) {
    const date = "2026121" + i;
    await Promise.all(tabs.map(({ id, page }) => page.evaluate(args => window.save(args), [id, date])));
    assert.deepEqual(await tabs[0].page.evaluate(d => window.counts(d), date), [2, 2, 2]);
  }
  console.log("두 탭 동시 저장 10회 통과 · 출금 제외, 이체 이력, 업로드 각각 2건 유지");
} finally {
  await browser.close();
  await server.close();
}

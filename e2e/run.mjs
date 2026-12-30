// 화면 자동 검사: 만든 사이트(dist/)를 실제 브라우저(Chromium)로 열어 주요 화면이 오류 없이 그려지는지 본다.
//   npm run build && npm run e2e
// - 자료는 가짜(e2e/fixtures.mjs). 크롬 확장은 chrome.runtime.sendMessage 를 가짜로 넣고, 서버 API(/api/*)는 가짜 응답으로 가로챈다.
// - PC 1280×800, 휴대폰 390×844 두 크기로, 쪽 8개·대표 보고 주간·월간·연간·경영관리 보고를 차례로 연다.
// - 화면마다: ① 콘솔 오류·페이지 오류 없음 ② 핵심 제목·표가 있음 ③ 본문이 가로로 넘치지 않음(표 감싸개 안에서 밀리는 것은 허용)
// - 확장이 없는 경우: 「확장 받기」 안내와 읽기 전용 보기(/api/latest)가 뜨는지.
// 실패하면 e2e/out/ 에 스크린샷을 남기고 종료 코드 1.
import { createRequire } from "node:module";
import { existsSync, mkdirSync, readdirSync, rmSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { fakeApi, fakeExtension, startServer } from "./server.mjs";
import { INBOX, makeCaptures, makeLatest, nearDate } from "./fixtures.mjs";

// 저장소 node_modules 의 playwright, 없으면 전역(NODE_PATH) 것을 쓴다(ESM import 는 NODE_PATH 를 보지 않음).
const { chromium } = createRequire(import.meta.url)("playwright");

const OUT = fileURLToPath(new URL("./out/", import.meta.url));
// E2E_DIST: 다른 폴더의 만든 화면을 검사(검사 자체를 시험할 때). 기본은 dist/.
const ROOT = process.env.E2E_DIST || fileURLToPath(new URL("../dist", import.meta.url));
const DIST = `${ROOT}/index.html`;
const ALL_VIEWPORTS = [{ name: "pc", width: 1280, height: 800 }, { name: "phone", width: 390, height: 844 }];
const VIEWPORTS = ALL_VIEWPORTS.filter((v) => !process.env.E2E_VP || v.name === process.env.E2E_VP);   // E2E_VP=pc|phone: 나눠 동시에 돌릴 때
const SLACK = 2;   // 가로 넘침 허용 오차(px, 반올림)

// 열어 볼 화면: 주소 → 보여야 할 쪽(#page-…)·제목 글·표가 있어야 할 곳
const ROUTES = [
  { hash: "#today", page: "today", title: "주간 보고", must: '#check-week table.rck tr[data-ck="pay"]' },   // 첫 화면 = 보고 전 확인표(2026-12-25)
  { hash: "#today/month", page: "today", title: "월간 보고", must: '#check-month table.rck tr[data-ck="sales"]' },
  { hash: "#today/todo", page: "today", title: "현황", must: "#todo-sheet table.csh-todo tbody tr.csh-x[data-ft-row]" },   // 그 밖의 할 일(새 배치 2026-12-27): 표 한 장, 줄을 펴면 근거
  { hash: "#log", page: "log", title: "업무일지", must: "#worklog" },
  // 업무 보고는 업무일지 메뉴의 탭(사용자 2026-12-02): 업무일지에 불, 탭 줄에서 「업무 보고」가 눌림, 보고서 메뉴 위 단추에는 없음.
  { hash: "#log/report", page: "log", title: "업무일지", must: ".wl-rv .wl-parts a[href='#log/report'][aria-pressed='true']", cur: "log", notIn: ["#page-reports .menu-seg [data-go='log/report']"] },
  { hash: "#money", page: "money", title: "자금", table: "#page-money" },
  { hash: "#results", page: "results", title: "프로젝트", cur: "project", table: "#page-results" },
  { hash: "#results/pl", page: "results", title: "손익·세금", cur: "profit", must: "#r-o-sales table.csh-r tbody tr[data-row='net']" },
  { hash: "#results/cost", page: "results", title: "손익·세금", cur: "profit", must: "#r-cost-t table.csh-cost tbody tr.csh-x[data-ft-row]" },   // 비용표(보고 달)
  { hash: "#watch", page: "watch", title: "손익·세금", cur: "profit", must: "#r-watch-t table.csh-watch tbody tr.csh-x[data-ft-row]" },   // 「경영 살핌」 부분(새 배치 2026-12-27): 표 한 장, 줄을 펴면 자세히
  { hash: "#results/clients", page: "results", title: "프로젝트", cur: "project", must: "#r-o-client tbody tr[id^='r-cl-']" },   // 거래처 한눈에
  { hash: "#money/req", page: "money", title: "자금", must: "#r-o-req tbody tr[id^='r-rq-']:not(.ft-off)" },   // 지급 요청 한눈에
  // 4주 자금 표. has: 접힌 펼침 줄 안에 있어도 그려졌는지만 본다 — 카드 확정 대기(제목 h3 은 대기 줄이 있을 때만 그린다, 카드사 목록 자료로 땜빵 조사 묶음 6)
  { hash: "#money/cash", page: "money", title: "자금", must: "#r-o-cash table.csh-w tbody tr[data-row]", has: "h3#r-cardwait" },
  { hash: "#money/pay", page: "money", title: "자금", must: "#r-pay #pay-make", has: "#r-pay table.csh-l tr[data-x='log']" },   // 대량이체 파일
  { hash: "#money/pchg", page: "money", title: "자금", must: "#pchg tbody tr.csh-x[data-ft-row]" },   // 자금계획 변동(줄 기록 ↔ 지금)
  // 보고서: 넓은 화면은 먼저 낼 보고를 바로 열고 위 종류 단추에서, 휴대폰은 목록에서 업무 보고(업무일지 탭)로 간다
  { hash: "#reports", page: "reports", title: "다음은", must: "#report-list .rep-nav a[href='#log/report']", pc: { title: "주간", must: "#report .rv-tabs a[href='#log/report']" } },
  { hash: "#closing", page: "closing", title: "손익·세금", cur: "profit", table: "#closing", must: "#closing-sheet div[data-part-body]:not([hidden]) table.fs tbody tr" },
  { hash: "#data", page: "data", title: "자료", cur: "data", table: "#sources", must: "#extget" },
  { hash: "#report/week", page: "reports", title: "주간", table: "#report" },
  { hash: "#report/month", page: "reports", title: "월간", table: "#report" },
  { hash: "#report/year", page: "reports", title: "연간", table: "#report" },
  { hash: "#mgmt/week", page: "reports", title: "경영관리", table: "#mgmt" },
];

// 알려진 문제: 찾았지만 이 검사에서 고치지 않은 실제 화면 문제(고칠 사람에게 넘김). 배포를 막지 않고 「알려진 문제」로 크게 적는다.
// 고쳐져서 더 나오지 않으면 「이제 안 나옴 — 목록에서 빼세요」를 적는다. 새 문제는 여기에 넣지 말고 고친다.
const KNOWN = [];
const knownSeen = new Set();

/** 긴 표가 있는 화면(이어 보기·더 보기·인쇄 검사). */
const LONG = ["#today/todo", "#money/req", "#money/cash", "#money/in", "#results/proj", "#results/cost", "#own/gap-rows", "#watch"];

const results = [];   // { name, ok, problems[], known[], shot? }
const started = Date.now();

if (!VIEWPORTS.length) { console.error(`E2E_VP=${process.env.E2E_VP}: 없는 화면 크기입니다. ${ALL_VIEWPORTS.map((v) => v.name).join("·")} 중에서 적으세요.`); process.exit(2); }
if (!existsSync(DIST)) { console.error("dist/index.html 이 없습니다. 먼저 npm run build"); process.exit(2); }
mkdirSync(OUT, { recursive: true });
for (const f of readdirSync(OUT)) if (f.endsWith(".png")) rmSync(OUT + f, { force: true });   // PC·휴대폰 검사를 함께 돌리면 다른 쪽이 먼저 지울 수 있다

const srv = await startServer(ROOT);
const browser = await chromium.launch();
try {
  for (const vp of VIEWPORTS) await withExtension(vp);
  for (const vp of VIEWPORTS) await withoutExtension(vp);
  for (const vp of VIEWPORTS) if (vp.name === "pc") await restoredEdits(vp);   // 화면 크기와 상관없는 검사라 한 번만
  for (const vp of VIEWPORTS) await prev2Columns(vp);
} finally {
  await browser.close();
  await srv.close();
}

const bad = results.filter((r) => !r.ok);
console.log(`\n화면 검사: ${results.length - bad.length}/${results.length} 통과, ${((Date.now() - started) / 1000).toFixed(1)}초`);
for (const r of bad) {
  console.log(`✗ ${r.name}`);
  for (const p of r.problems) console.log(`    - ${p}`);
  if (r.shot) console.log(`    스크린샷: ${r.shot}`);
}
const knownHits = results.filter((r) => r.known.length);
if (knownHits.length) {
  console.log(`\n알려진 문제(배포를 막지 않음, 고쳐야 함) ${knownHits.reduce((n, r) => n + r.known.length, 0)}건:`);
  for (const r of knownHits) { for (const k of r.known) console.log(`  ! ${r.name}: ${k}`); if (r.shot) console.log(`    스크린샷: ${r.shot}`); }
}
for (const k of KNOWN) if (!knownSeen.has(k)) console.log(`  (이제 안 나옴 — e2e/run.mjs KNOWN 에서 빼세요) ${k.where}: ${k.note}`);
process.exit(bad.length ? 1 : 0);

// ───────────────────────────── 시나리오

/** 확장이 있고 자료를 받은 경우: 모든 화면. */
async function withExtension(vp) {
  const { page, log } = await openPage(vp, { extension: true });
  await step(`확장 있음 · ${vp.name} · 처음 열기`, page, log, async (problems) => {
    await page.goto(srv.url + "/#today");
    await waitReady(page, problems);
    // 열 때 확장 자료 받기·전체 계산은 한 번만(2026-12-16 점검: 수집 상태 확인이 한 번 더 돌렸음).
    await page.waitForTimeout(1500);
    const n = await page.evaluate(() => window.__getAll || 0);
    if (n !== 1) problems.push(`열 때 확장 자료를 ${n}번 받음(1번이어야 함)`);
  });
  for (const r of ROUTES) {
    await step(`확장 있음 · ${vp.name} · ${r.hash}`, page, log, async (problems) => {
      await page.evaluate((h) => { location.hash = h; }, r.hash);
      await checkRoute(page, r, problems);
    });
  }
  // 보고서에 넣을 항목(사용자 2026-12-27): 처음에는 보고서에 없고, 고르면 들어가고, 다시 열어도 남고, 빼면 없어진다. 기한은 직접 넣고 지운다.
  await step(`보고서에 넣을 항목 · ${vp.name}`, page, log, async (problems) => {
    const at = async () => { await page.evaluate(() => { location.hash = "#report/month"; }); await page.waitForSelector("#report-side li[data-extra]"); await page.waitForTimeout(400); };
    const see = () => page.evaluate(() => ({ items: [...document.querySelectorAll("#report-side li[data-extra]")].map((x) => x.dataset.extra).join(), on: [...document.querySelectorAll("#report-side li[data-extra] > input:checked")].length,
      heads: [...document.querySelectorAll("#report .report-doc h2")].map((h) => h.textContent), wide: document.documentElement.scrollWidth > document.documentElement.clientWidth }));
    const has = (s, w) => s.heads.some((h) => /^\d+\. /.test(h) && h.includes(w));
    const li0 = (id) => page.locator(`#report-side li[data-extra="${id}"]`);
    await at();
    const a = await see();
    if (a.items !== "usable,workload,deadlines,ended,card" || a.on || has(a, "회사 기한")) problems.push(`처음 상태가 「모두 넣지 않음」이 아님: ${JSON.stringify(a)}`);
    await page.locator('#report-side li[data-extra="deadlines"] > input').check(); await page.waitForTimeout(400);
    if (!has(await see(), "회사 기한")) problems.push("고른 항목이 보고서에 들어가지 않음");
    // 고른 항목의 숫자를 누르면 보고를 떠나지 않고 근거가 열린다(사용자 카드 2026-12-30).
    await li0("usable").locator("> input").check(); await page.waitForTimeout(400);
    const num = page.locator('#report .report-doc a[data-basis="x-usable"]').first();
    const wholeBtn = () => page.evaluate(() => { const p = [...document.querySelectorAll(".ck-proof")].find((x) => x.getClientRects().length > 0); return p ? p.parentElement.querySelectorAll(".proof-go a").length : null; });
    if (await num.count()) {
      await num.click(); await page.waitForTimeout(400);
      const p = await page.evaluate(() => ({ hash: location.hash, text: [...document.querySelectorAll(".ck-proof")].find((x) => x.getClientRects().length > 0)?.textContent ?? "" }));
      if (p.hash !== "#report/month" || !p.text.includes("쓸 수 있는 자금")) problems.push(`고른 항목 숫자의 근거가 열리지 않음: ${JSON.stringify({ hash: p.hash, text: p.text.slice(0, 80) })}`);
      await page.screenshot({ path: `e2e/out/ex_basis_${vp.name}.png` });
      if (!(await wholeBtn())) problems.push("넣은 항목의 근거에 「근거 보고서 전체 보기」가 없음");
      await page.keyboard.press("Escape"); await page.waitForTimeout(200);
    } else problems.push("「실제로 쓸 수 있는 자금」 숫자에 근거 링크가 없음");
    await li0("usable").locator("> input").uncheck(); await page.waitForTimeout(400);
    // 넣지 않은 항목은 옆 칸 미리보기에서 근거를 볼 수 있지만, 근거 보고서에는 없으므로 그리로 가는 단추가 없다.
    await li0("usable").locator("summary").click(); await page.waitForTimeout(200);
    await li0("usable").locator('a[data-basis="x-usable"]').first().click(); await page.waitForTimeout(400);
    if ((await wholeBtn()) !== 0) problems.push("넣지 않은 항목의 근거가 열리지 않거나, 근거 보고서에 없는데 「전체 보기」가 있음");
    await page.keyboard.press("Escape"); await page.waitForTimeout(200);
    await li0("usable").locator("summary").click(); await page.waitForTimeout(200);
    await page.locator('#report-side li[data-extra="deadlines"] summary').click();
    const due = await page.evaluate(() => { const d = new Date(); d.setDate(d.getDate() + 40); return d.toISOString().slice(0, 10); });
    await page.locator('[data-extra-date] [name="date"]').fill(due); await page.locator('[data-extra-date] [name="what"]').fill("사무실 계약 만료");
    await page.locator('#report-side li[data-extra="card"] > input').check(); await page.waitForTimeout(400); await page.locator('#report-side li[data-extra="card"] > input').uncheck(); await page.waitForTimeout(400);
    if ((await page.locator('[data-extra-date] [name="what"]').inputValue()) !== "사무실 계약 만료") problems.push("다른 항목을 고르면 적던 기한이 사라짐");
    await page.locator("[data-extra-date] button").click(); await page.waitForTimeout(400);
    const inDoc = () => page.evaluate(() => document.querySelector("#report .report-doc").textContent.includes("사무실 계약 만료"));
    if (!(await inDoc())) problems.push("직접 넣은 기한이 보고서 표에 없음");
    if (await page.locator('[data-extra-date] [name="what"]').inputValue()) problems.push("저장한 뒤 기한 칸이 비지 않음");
    if (!(await page.evaluate(() => document.querySelector('#report-side li[data-extra="deadlines"] details').open))) problems.push("다시 그리면 펼쳐 둔 항목이 닫힘");
    await page.reload(); await waitReady(page, problems); await at();
    const b = await see();
    if (b.on !== 1 || !has(b, "회사 기한") || !(await inDoc())) problems.push(`새로고침 뒤 고른 상태가 남지 않음: ${JSON.stringify(b)}`);
    if (b.wide) problems.push("가로로 넘침");
    await page.locator('#report-side li[data-extra="deadlines"] summary').click(); await page.locator("[data-date-del]").click(); await page.waitForTimeout(400);
    await page.locator('#report-side li[data-extra="deadlines"] > input').uncheck(); await page.waitForTimeout(400);
    const c = await see();
    if (c.on || has(c, "회사 기한") || (await page.locator("[data-date-del]").count())) problems.push(`뺀 항목·지운 기한이 남음: ${JSON.stringify(c)}`);
    await pickExtras(page, problems);
    // 순서 바꾸기: 바꾼 차례가 옆 칸과 보고서에 함께 나오고 새로고침 뒤에도 남는다. 주간(항목 없음)에는 단추가 없다.
    await at();
    const li = (id) => page.locator(`#report-side li[data-extra="${id}"]`), tail = async () => (await see()).heads.map((h) => h.replace(/^\d+\. /, "")).filter((h) => /^(실제로 쓸 수 있는 자금|회사 기한)/.test(h)).map((h) => h.slice(0, 2)).join();
    await li("usable").locator("> input").check(); await page.waitForTimeout(300); await li("deadlines").locator("> input").check(); await page.waitForTimeout(300);
    if ((await tail()) !== "실제,회사") problems.push(`바꾸기 전 차례가 다름: ${await tail()}`);
    await page.locator("[data-ex-order]").click(); await page.waitForTimeout(300);
    for (let i = 0; i < 2; i++) { await li("deadlines").locator('[data-ex-move="-1"]').click(); await page.waitForTimeout(400); }
    if (!(await li("deadlines").locator('[data-ex-move="1"]').evaluate((b) => b === document.activeElement))) problems.push("맨 위로 옮긴 뒤 누르던 자리를 잃음");
    // 「아래로」를 거듭 눌러도 같은 단추에 머물러 두 칸 내려간다(누른 뒤 초점이 다른 단추로 가면 오르내리기만 함).
    for (let i = 0; i < 2; i++) { await (i ? page.keyboard.press("Enter") : li("deadlines").locator('[data-ex-move="1"]').click()); await page.waitForTimeout(400); }
    if ((await see()).items !== "usable,workload,deadlines,ended,card") problems.push(`「아래로」 두 번이 두 칸 내려가지 않음: ${(await see()).items}`);
    for (let i = 0; i < 2; i++) { await li("deadlines").locator('[data-ex-move="-1"]').click(); await page.waitForTimeout(400); }
    if ((await page.evaluate(() => document.querySelector(".ex-side").scrollWidth - document.querySelector(".ex-side").clientWidth)) > 1) problems.push("순서 바꾸는 줄이 옆으로 넘침");
    await page.locator("#report-side .ex-side").screenshot({ path: `e2e/out/ex_order_${vp.name}.png` }).catch(() => problems.push("순서 바꾸기 사진을 못 찍음"));
    await page.locator("[data-ex-order]").click(); await page.waitForTimeout(300);
    await page.reload(); await waitReady(page, problems); await at();
    const o = await see();
    if (o.items !== "deadlines,usable,workload,ended,card" || (await tail()) !== "회사,실제") problems.push(`바꾼 차례가 남지 않음: ${o.items} / ${await tail()}`);
    for (const id of ["usable", "deadlines"]) { await li(id).locator("> input").uncheck(); await page.waitForTimeout(300); }
    await page.evaluate(() => { location.hash = "#report/week"; }); await page.waitForTimeout(500);
    if (await page.locator("[data-ex-order]").count()) problems.push("넣을 항목이 없는 주간에 순서 바꾸기 단추가 있음");
  });
  // 보고서(승인 시안 2026-12-25): 넓은 화면은 메뉴로 오면 먼저 낼 보고 + 오른쪽 내기 전 확인표·낸 것, 종류는 위 단추 한 줄. 휴대폰은 목록 한 화면.
  await step(`보고서 · ${vp.name} · 종류 단추·보고·내기 전 확인표`, page, log, async (problems) => {
    await page.evaluate(() => { location.hash = "#reports"; }); await page.waitForTimeout(600);
    const s = await page.evaluate(() => {
      const vis = (el) => !!el && el.getClientRects().length > 0, box = (s) => document.querySelector(s)?.getBoundingClientRect();
      const doc = box("#report .report-doc"), side = box("#report-side");
      return { hash: location.hash, nav: vis(document.querySelector("#report-list .rep-nav")), on: document.querySelector('#report .rv-tabs [aria-pressed="true"]')?.getAttribute("href") ?? null, tabs: document.querySelectorAll("#report .rv-tabs a").length,
        doc: vis(document.querySelector("#report .report-doc")), rows: document.querySelectorAll("#report-side .rck tr[data-ck]").length, home: document.querySelectorAll("#check-week .rck tr[data-ck]").length, printed: vis(document.querySelector("#report-side .rep-nav")), beside: !!doc && !!side && side.left >= doc.right && side.right <= document.documentElement.clientWidth };
    });
    if (vp.name === "phone") {
      const h = await page.evaluate(() => ({ next: document.querySelector("#report-list h2")?.textContent ?? "", btn: document.querySelector("#report-list .btn.pri")?.getAttribute("href") ?? "", rows: document.querySelectorAll("#report-list .rck tbody tr").length, wide: document.scrollingElement.scrollWidth - document.documentElement.clientWidth }));
      if (!h.next.startsWith("다음은") || !/^#report\//.test(h.btn) || h.rows !== 6 || h.wide > 1) problems.push(`휴대폰 첫 화면(다음 보고·여섯 줄)이 아님: ${JSON.stringify(h)}`);
    }
    if (vp.name === "phone") { if (s.hash !== "#reports" || !s.nav || s.doc) problems.push(`휴대폰 보고서 메뉴가 목록 한 화면이 아님: ${JSON.stringify(s)}`); return; }
    if (!/^#report\//.test(s.hash) || s.nav || !s.doc || s.on !== s.hash || s.tabs !== 6 || !s.printed || !s.beside) problems.push(`넓은 화면 보고서 메뉴가 보고+옆 칸이 아님: ${JSON.stringify(s)}`);
    if (s.hash === "#report/week" && (!s.rows || s.rows !== s.home)) problems.push(`보고서 옆 확인표 줄 수가 현황과 다름: ${JSON.stringify(s)}`);
    // 옆 확인표의 근거는 보고를 떠나지 않고 서랍에 열린다. 연간에는 확인표 없이 낸 것만.
    await page.locator("#report-check a[data-basis]").first().click(); await page.waitForTimeout(400);
    const d = await page.evaluate(() => ({ hash: location.hash, proof: [...document.querySelectorAll(".ck-proof")].some((x) => x.getClientRects().length > 0) }));
    if (d.hash !== s.hash || !d.proof) problems.push(`옆 확인표 근거가 서랍에 열리지 않음: ${JSON.stringify(d)}`);
    await page.keyboard.press("Escape"); await page.waitForTimeout(200);
    await page.evaluate(() => { location.hash = "#report/month"; }); await page.waitForTimeout(500);
    const m = await page.evaluate(() => ({ nd: document.querySelectorAll("#report-side tr.nd").length, say: document.querySelectorAll("#report-side td.say").length }));
    if (!m.nd || m.say !== m.nd) problems.push(`월간 옆 확인표에 까닭 줄이 노란 줄마다 있지 않음: ${JSON.stringify(m)}`);
    await page.evaluate(() => { location.hash = "#report/year"; }); await page.waitForTimeout(500);
    // 폭(검토 지적: 옆 칸이 먼저 넓어져 1280px 에서 보고서가 634px 로 줄고 표가 종이 밖으로 나감)
    const wide = await page.evaluate(() => { const d = document.querySelector("#report .report-doc").getBoundingClientRect(); return { w: Math.round(d.width), out: [...document.querySelectorAll("#report .report-doc table")].filter((t) => t.getBoundingClientRect().right > d.right + 1).length }; });
    if (wide.w < 800 || wide.out) problems.push(`보고서 폭·표 넘침 ${JSON.stringify(wide)}`);
    if (await page.evaluate(() => !!document.querySelector("#report-side .rck") || !document.querySelector("#report-side .rep-nav"))) problems.push("연간 보고 옆 칸은 「낸 것」만 있어야 함");
    // 다른 화면의 보고서 목록 링크로 오면 먼저 낼 보고로 바로 가도 돌아가기 줄은 남는다(검토 지적: replace 가 돌아가기 줄을 지움), 줄은 보고 조작 줄 위.
    await page.evaluate(() => { location.hash = "#today"; }); await page.waitForTimeout(500);
    await page.evaluate(() => { const a = document.createElement("a"); a.href = "#reports/list"; a.id = "e2e-list"; a.textContent = "보고서 목록"; document.querySelector("#check-week")?.append(a); });
    await page.locator("#e2e-list").click(); await page.waitForTimeout(700);
    const b = await page.evaluate(() => { const x = document.querySelector("#page-reports > .backbar"), n = document.querySelector("#report .rv-tabs"); return { hash: location.hash, back: x?.textContent ?? "", above: !!x && !!n && x.getBoundingClientRect().bottom <= n.getBoundingClientRect().top + 1 }; });
    if (!/^#report\//.test(b.hash) || !b.back.includes("현황") || !b.above) problems.push(`현황에서 온 보고서 돌아가기 줄 ${JSON.stringify(b)}`);
  });
  // 펼친 줄이 든 표를 다시 그려도(자료가 바뀌어 다시 계산) 그 줄이 펴진 채 숨지 않는다.
  if (vp.name === "pc") await step(`표 한 장 · ${vp.name} · 다시 그려도 펴 둔 줄이 보임`, page, log, async (problems) => {
    const check = async (when) => { if (!(await page.evaluate(() => { const box = [...document.querySelectorAll("#r-watch-t [data-ft]")].find((b) => b.offsetParent); return !!box.querySelector(":scope > .ft-scroll > table > tbody > tr.xr:not([hidden])")?.offsetHeight; }))) problems.push(`${when}: 펴 둔 줄이 안 보임`); };
    await page.evaluate(() => { location.hash = "#watch"; }); await page.waitForTimeout(300);
    await page.locator("#r-watch-t button[data-span]").nth(1).click();   // 줄이 많은 「모두」 보기
    await page.evaluate(() => { location.hash = "#watch/cost-trend"; }); await page.waitForTimeout(300);
    await check("주소로 폄");
    const to = page.locator('#watch select[data-k="to"]:visible'), was = await to.inputValue(), opts = await to.locator("option").evaluateAll((os) => os.map((o) => o.value));
    await to.selectOption(opts.find((v) => v !== was)); await page.waitForTimeout(700);
    await check("견주는 달을 바꿈");
    await to.selectOption(was); await page.waitForTimeout(700);
    await check("견주는 달을 되돌림");
  });
  // 경영 살핌: 항목마다 자세히 표가 칸 안에 들어가고(달 칸이 많으면 작은 탭), 이름이 세로로 쪼개지지 않는다(사용자 2026-12-26 「계정이 세로로 나오는 것도 불편한데」).
  await step(`경영 살핌 · ${vp.name} · 모든 항목 표가 칸 안에`, page, log, async (problems) => {
    await page.evaluate(() => { location.hash = "#watch"; }); await page.waitForTimeout(400);
    const keys = await page.evaluate(() => [...document.querySelectorAll('#watch tr[data-x^="a-"]')].map((t) => `#watch/${t.dataset.x.slice(2)}`));
    if (keys.length < 20) problems.push(`경영 살핌 항목이 ${keys.length}개뿐`);
    for (const k of keys) {
      await page.evaluate((h) => { location.hash = h; }, k); await page.waitForTimeout(120);
      const r = await page.evaluate((key) => {
        // 그 주소가 가리키는 줄이 펴져 있어야 한다(달라진 것에 있으면 거기, 없으면 모두에서).
        const box = ["c", "a"].map((id) => document.getElementById(`x-${id}-${key}`)).find((x) => x && !x.hidden && visible(x));
        if (!box) return { closed: true };
        const end = box.getBoundingClientRect().right;
        // 실제 금액 너비(열 자리)로 넓혀 본다: 가짜 자료는 금액이 짧아 넘침이 안 드러났다.
        document.querySelectorAll("#watch .w-detail td.n").forEach((td) => { if (/^[\u2212\d,]{4,}$/.test(td.textContent)) td.textContent = "123,456,789"; });
        const wr = box.firstElementChild, pad = getComputedStyle(wr).paddingRight; wr.style.paddingRight = `${parseFloat(pad) + 1}px`; setTimeout(() => { wr.style.paddingRight = ""; }, 20);   // 너비를 한 번 흔들어 탭 나눔을 다시 재게
        return new Promise((ok) => setTimeout(() => ok({ over: [...box.querySelectorAll("table")].filter((t) => visible(t) && t.getBoundingClientRect().right > end + 2).map((t) => Math.round(t.getBoundingClientRect().right - end)), split: window.__splitCells(box),
          narrow: [...box.querySelectorAll(".w-detail tbody td:first-child")].filter((td) => visible(td) && !/^\d+월/.test(td.textContent) && td.clientWidth < 80 && td.scrollWidth > td.clientWidth + 1).length,
          how: !!box.querySelector("details.how") }), 60));
      }, k.slice("#watch/".length));
      if (r.closed) { problems.push(`${k} 줄이 안 펴짐`); continue; }
      if (!r.how) problems.push(`${k} 계산 방법이 없음`);
      if (r.over.length) problems.push(`${k} 표가 칸 밖으로 ${r.over.join(",")}px`);
      if (r.split.length) problems.push(`${k} 낱말 쪼개짐 ${r.split.slice(0, 2).join(" / ")}`);
      if (r.narrow) problems.push(`${k} 이름이 80px 도 못 되게 잘림 ${r.narrow}칸`);
    }
    if (vp.name !== "pc") return;
    // 탭을 누르면 그 묶음 칸만, 이름 칸은 늘 보인다. 넓은 화면이면 탭 없이 모두.
    await page.evaluate(() => { location.hash = "#watch/cost-trend"; }); await page.waitForTimeout(200);
    await page.evaluate(() => document.querySelectorAll("#x-a-cost-trend .w-detail td.n").forEach((td) => { td.textContent = "123,456,789"; }));
    const heads = () => page.evaluate(() => [...document.querySelectorAll("#x-a-cost-trend .w-detail thead th")].filter(visible).map((x) => x.textContent));
    await page.setViewportSize({ width: 1240, height: 800 }); await page.waitForTimeout(400);
    const sum = await heads();
    if (sum[0] !== "계정" || !sum.includes("올해") || sum.some((x) => /^\d+월$/.test(x))) problems.push(`좁을 때 첫 탭은 합계 칸이어야 함: ${sum}`);
    await page.locator("#x-a-cost-trend .stabs button").nth(1).click();
    const mon = await heads();
    if (mon[0] !== "계정" || mon.length < 2 || !mon.slice(1).every((x) => /^\d+월$/.test(x))) problems.push(`달 탭은 이름과 달 칸만: ${mon}`);
    // 고르지 않은 칸은 화면에서만 숨긴다(인쇄 = 모든 칸).
    await page.emulateMedia({ media: "print" }); const paper = await heads(); await page.emulateMedia({ media: "screen" });
    if (!paper.includes("올해") || !paper.includes("1월")) problems.push(`인쇄에서 칸이 빠짐: ${paper}`);
    await page.setViewportSize({ width: 3200, height: 800 }); await page.waitForTimeout(400);
    const all = await heads();
    if (!all.includes("올해") || !all.includes("1월") || await page.locator("#x-a-cost-trend .stabs:visible").count()) problems.push(`넓으면 모든 칸을 탭 없이: ${all}`);
    await page.setViewportSize({ width: vp.width, height: vp.height }); await page.waitForTimeout(200);
  });
  // 현황 보고 전 확인표(사용자 승인 2026-12-25): 행마다 근거 화면이 실제로 열리고, 확인할 것이 있는 행만 노란 바탕, 배지 = 주간 노란 행 수.
  await step(`현황 · ${vp.name} · 확인표 행마다 근거로`, page, log, async (problems) => {
    for (const [hash, box] of [["#today", "#check-week"], ["#today/month", "#check-month"]]) {
      const open = async () => { await page.evaluate((h) => { location.hash = h; }, hash); await page.waitForTimeout(300); };
      await open(); if (process.env.E2E_SHOTS) await page.screenshot({ path: `${OUT}check_${vp.name}_${hash === "#today" ? "week" : "month"}.png` });
      const rows = await page.evaluate((b) => [...document.querySelectorAll(`${b} table.rck tr[data-ck]`)].map((r) => ({ id: r.dataset.ck, href: r.querySelector("a")?.getAttribute("href"), nd: r.classList.contains("nd"), bold: !!r.querySelector("td:last-child b"), bg: getComputedStyle(r).backgroundColor })), box);
      if (rows.length < 6) problems.push(`${hash} 행이 ${rows.length}개`);
      for (const x of rows) if (x.nd !== x.bold || x.nd !== (x.bg === "rgb(255, 249, 204)")) problems.push(`${hash} ${x.id} 노란 바탕과 확인할 것이 어긋남 ${JSON.stringify(x)}`);
      if (hash === "#today") { const n = rows.filter((x) => x.nd).length, b = await page.evaluate(() => document.querySelector('#menu a[data-tab="today"] .rn')?.textContent ?? ""); if (b !== (n ? `${n}건` : "")) problems.push(`현황 배지 ${b}, 노란 행 ${n}`); }
      for (const x of rows) {
        await open();
        await page.locator(`${box} tr[data-ck="${x.id}"] td.pv`).click(); await page.waitForTimeout(350);
        // 근거는 그 화면(표의 줄)이거나 오른쪽 근거 서랍(현황을 떠나지 않음, proof.ts)이다. 아무 데도 안 열리면 실패.
        const r = await page.evaluate((h) => { const ref = /^#own\/(.+)$/.exec(h)?.[1], t = ref ? document.getElementById(`r-${decodeURIComponent(ref)}`) : document.querySelector("main > .page:not([hidden])"), d = document.querySelector("#proof-drawer.open .drawer-b");
          return { hash: location.hash, shown: !!t && visible(t), page: document.querySelector("main > .page:not([hidden])")?.id, drawer: d ? d.innerText.replace(/\s+/g, " ").trim().slice(0, 60) : null }; }, x.href);
        if (!(r.drawer?.length > 10 || (r.hash === x.href && r.shown && r.page !== "page-today"))) problems.push(`${hash} 「${x.id}」 행(${x.href})이 근거로 안 열림 ${JSON.stringify(r)}`);
        else if (process.env.E2E_SHOTS) console.log(`    ${x.id} → ${r.drawer !== null ? `서랍 ${r.drawer}` : r.hash}`);
        if (r.drawer !== null) { await page.keyboard.press("Escape"); await page.waitForTimeout(250); }
      }
    }
    await page.evaluate(() => { location.hash = "#today"; }); await page.waitForTimeout(200);
  });
  // 결산·세금(closing/sheet.ts): 위에 서류 이름 한 줄, 고른 서류만 보인다. 주소·단추·줄이 같은 곳을 연다.
  const closingGo = async (h) => { await page.evaluate((x) => { location.hash = x; }, h); await page.waitForTimeout(400); };
  await step(`결산 · ${vp.name} · 서류 이름을 누르면 그 서류, 줄을 누르면 근거`, page, log, async (problems) => {
    const st = () => page.evaluate(() => {
      const on = (q) => [...document.querySelectorAll(q)].filter(visible);
      return { hash: decodeURIComponent(location.hash), on: on('#closing button[data-part][aria-pressed="true"]').map((x) => x.dataset.part).join(), bodies: on("#closing div[data-part-body]").map((x) => x.dataset.partBody).join(), rows: on("#closing div[data-part-body] .fs > tbody > tr.xr").map((x) => x.id).join() };
    });
    const want = async (say, w) => { const r = await st(); for (const [k, v] of Object.entries(w)) if (r[k] !== v) problems.push(`${say}: ${k} ${JSON.stringify(r[k])} (기대 ${JSON.stringify(v)})`); };
    const go = closingGo;
    await go("#closing/tax"); await want("처음", { on: "tax", bodies: "tax", rows: "" });
    await page.locator('#closing tr[data-x="cl-tax-t-base"] .cs-b').click(); await page.waitForTimeout(200);
    await want("과세표준", { rows: "x-cl-tax-t-base" });
    await page.locator('#closing tr[data-x="cl-tax-t-base"] .cs-b').click(); await page.waitForTimeout(200);
    await want("한 번 더 누르면 접힘", { rows: "" });
    await page.locator('#closing button[data-part="credits"]').click(); await page.waitForTimeout(400);
    await want("감면·공제", { hash: "#closing/credits", on: "credits", bodies: "credits" });
    const sy = await page.evaluate(() => Math.round(document.querySelector('#closing div[data-part-body="credits"] table.fs').getBoundingClientRect().top));
    if (sy < 0 || sy > vp.height * 0.75) problems.push(`고른 서류의 표가 화면 밖이거나 맨 아래(${sy}px)`);
    const top = () => page.evaluate(() => { const q = document.querySelector("#closing [data-budget-confirm]"); return visible(q) ? Math.round(q.getBoundingClientRect().top) : null; });
    const budget = async (say) => { await want(say, { on: "budget", rows: "x-cl-budget-base" }); const y = await top(); if (y === null || y < 0 || y > vp.height) problems.push(`${say}: 예산 확정 단추가 화면 밖(${y}px)`); };
    await go(`#closing/budget/${encodeURIComponent("기준 입력·확정")}`); await budget("주소로 예산 확정");
    // 계산이 끝나기 전에 그 주소로 들어와도(현황을 열자마자 「예산 확정」을 누름) 그린 뒤 그 줄이 열려 있어야 한다
    await go("#today"); await page.reload({ waitUntil: "domcontentloaded" });
    await page.evaluate((x) => { location.hash = x; }, `#closing/budget/${encodeURIComponent("기준 입력·확정")}`);
    await page.locator("#closing-sheet").waitFor({ timeout: 15000 }); await page.waitForTimeout(800);
    await budget("계산 전에 주소로 예산 확정");
    await go("#closing/tax");
  });
  // 정한 값(closing/valuesui.ts): 고르면 바로 저장하고 되돌릴 수 있다. 적던 칸은 다시 그려도 남고, 찾기·주소로 그 줄에 닿는다.
  const val = (k) => page.locator(`#closing [data-vals] tr[data-v="${k}"]`);
  const saved = async (k) => page.evaluate((x) => { const i = document.querySelector(`#closing [data-vals] input[data-set-value="${x}"]`); return i ? i.defaultValue : document.querySelector(`#closing [data-vals] [data-set-value="${x}"][aria-pressed="true"]`)?.textContent ?? null; }, k);
  await step(`결산 · ${vp.name} · 정한 값을 고르면 바로 저장·되돌리기, 적던 값은 남음`, page, log, async (problems) => {
    const is = async (say, k, w) => { const g = await saved(k); if (g !== w) problems.push(`${say}: ${k} 저장된 값 ${JSON.stringify(g)} (기대 ${JSON.stringify(w)})`); };
    await closingGo("#closing/vals/bg_growth");
    if (!(await val("bg_growth").isVisible())) problems.push("주소로 연 값이 안 보임(접힌 묶음)");
    const first = await saved("dv_big"), growth = val("bg_growth").locator("input");
    await growth.focus(); await page.keyboard.type("7");   // 적기만 하고 아직 저장하지 않은 칸
    // 다른 칸이 저장돼 다시 그려도(초점은 그대로) 적던 글과 초점이 남는다
    const rowTop = () => page.evaluate(() => Math.round(document.querySelector('#closing tr[data-v="bg_growth"]').getBoundingClientRect().top)), was = await rowTop();
    await page.evaluate(() => document.querySelector('#closing [data-set-value="dv_big"][data-to="없음"]').click()); await page.waitForTimeout(1500);
    if (Math.abs((await rowTop()) - was) > 90) problems.push(`값을 저장하자 보던 자리가 옮겨짐(${was}px → ${await rowTop()}px)`);
    await is("고르자마자", "dv_big", "없음");
    const kept = await page.evaluate(() => [document.querySelector('#closing [data-set-value="bg_growth"]').value, document.activeElement?.dataset?.setValue ?? document.activeElement?.tagName].join());
    if (kept !== "7,bg_growth") problems.push(`다시 그린 뒤 적던 값·초점: ${kept} (기대 7,bg_growth)`);
    await page.locator("#toast.on button").click(); await page.waitForTimeout(1500);
    await is("되돌리기", "dv_big", first);
    await page.locator("#closing [data-values-find]").fill("성장률"); await page.waitForTimeout(200);
    const hit = await page.evaluate(() => [...document.querySelectorAll("#closing [data-vals] tr.val")].filter(visible).map((r) => r.cells[0].textContent));
    if (!hit.length || !hit.every((t) => t.includes("성장률"))) problems.push(`「성장률」 찾기 결과: ${hit.join(", ")}`);
    await page.locator("#closing [data-values-find]").fill("");
    // 적던 7 은 찾기 칸으로 옮길 때 저장됐다. 비워 둔다(해를 바꿀 때 적던 글은 두 해가 있는 settings-backup.mjs 에서 본다).
    await growth.fill(""); await growth.press("Tab"); await page.waitForTimeout(1200);
    await is("비움", "bg_growth", "");
  });
  // 사람이 실제로 적는 속도로(코드 검토 2026-12-28): 저장·다시 그리기가 도는 사이 다음 칸을 적어도, 날짜를 키보드로 고쳐도 적은 그대로 저장된다.
  await step(`결산 · ${vp.name} · 정한 값을 빠르게 이어 적기·날짜 키보드로 고치기·되돌린 칸`, page, log, async (problems) => {
    const is = async (say, k, w) => { const g = await saved(k); if (g !== w) problems.push(`${say}: ${k} 저장된 값 ${JSON.stringify(g)} (기대 ${JSON.stringify(w)})`); };
    const shows = async (say, k, w) => { const g = await val(k).locator("input").inputValue(); if (g !== w) problems.push(`${say}: ${k} 칸에 보이는 값 ${JSON.stringify(g)} (기대 ${JSON.stringify(w)})`); };
    const wait = () => page.waitForTimeout(1500), leave = async () => { await page.keyboard.press("Tab"); await wait(); };
    await closingGo("#closing/vals/bg_growth");
    await val("bg_growth").locator("input").focus();
    await page.keyboard.type("7"); await page.keyboard.press("Tab"); await page.keyboard.type("3");   // 앞 칸을 저장하는 사이 바로 다음 칸
    await wait(); await leave();
    await is("이어 적기 앞 칸", "bg_growth", "7"); await is("이어 적기 다음 칸", "bg_raise", "3");
    await page.locator("#toast.on button").click(); await wait();
    await is("되돌리기", "bg_raise", ""); await shows("되돌리기", "bg_raise", "");
    // 칸을 떠나며 누른 단추도 눌린다(저장하고 다시 그리느라 단추가 바뀌어 누른 것이 사라지지 않게)
    await val("bg_raise").locator("input").fill("4"); await val("dv_gift").locator('button[data-to="있음"]').click({ delay: 250 }); await wait();
    await is("칸을 떠나며 단추 누름", "bg_raise", "4"); await is("칸을 떠나며 단추 누름", "dv_gift", "있음");
    await page.locator("#toast.on button").click(); await wait(); await is("단추 되돌리기", "dv_gift", null);
    for (const k of ["bg_growth", "bg_raise"]) { await val(k).locator("input").fill(""); await leave(); }
    // 날짜: 월 → 일 → 연도 칸을 키보드로. 연도를 적는 중간 값(0002년)은 저장하지 않는다.
    const meet = val("dv_meet").locator("input");
    await meet.fill("2027-03-25"); await wait(); await meet.press("Tab"); await wait(); await is("날짜 고르기", "dv_meet", "2027-03-25");
    await meet.focus(); await page.keyboard.press("ArrowRight"); await page.keyboard.press("ArrowRight");
    for (const c of "2028") { await page.keyboard.press(c); await page.waitForTimeout(500); }
    await is("연도를 적는 중", "dv_meet", "2027-03-25");
    await page.locator("#closing [data-values-find]").focus(); await wait(); await is("연도를 고친 뒤", "dv_meet", "2028-03-25");
    // 덜 적은 날짜는 저장하지 않고 알린다(저장된 날짜를 지우지 않음)
    await meet.focus(); await page.keyboard.press("Backspace"); await page.locator("#closing [data-values-find]").focus(); await wait();
    await is("월을 지우고 떠남", "dv_meet", "2028-03-25");
    await meet.fill(""); await page.locator("#closing [data-values-find]").focus(); await wait(); await is("날짜 비움", "dv_meet", "");
  });
  // 소수 칸(월평균 인원 등): 파일로 넣은 뒤 다른 칸을 고쳐도, 소수를 직접 고쳐도 저장된다(PR 417 코덱스 지적). 파일은 창 하나에서 전·후를 보고 넣고 한 번에 되돌린다.
  await step(`결산 · ${vp.name} · 값 파일(CSV) 넣기와 소수 칸 저장`, page, log, async (problems) => {
    const is = async (say, w) => { for (const [k, v] of Object.entries(w)) { const g = await saved(k); if (g !== v) problems.push(`${say}: ${k} 저장된 값 ${JSON.stringify(g)} (기대 ${JSON.stringify(v)})`); } };
    await closingGo("#closing/vals/pr_heads");
    const year = Number(await page.evaluate(() => document.querySelector("#closing [data-year]").dataset.year)) - 1;
    const put = async () => {
      await page.locator("#closing [data-csv-open]").click();
      await page.locator("dialog.csv-dialog [data-csv-file]").setInputFiles({ name: "법인세신고 (1).csv", mimeType: "text/csv", buffer: Buffer.from(`연도,구분,과세표준,상시근로자수,청년등상시근로자수\n${year},확정,1000,2.25,1.5\n`) });
      await page.locator("dialog.csv-dialog [data-csv-apply]").click(); await page.waitForTimeout(1500);
    };
    await put(); await is("파일로 넣음", { pr_base: "1,000", pr_heads: "2.25", pr_youth: "1.5" });
    await page.locator("#toast.on button").click(); await page.waitForTimeout(1500);
    await is("파일 되돌리기", { pr_base: "", pr_heads: "", pr_youth: "" });
    await put();
    const type = async (k, v) => { await val(k).locator("input").fill(v); await val(k).locator("input").press("Tab"); await page.waitForTimeout(1200); };
    await type("pr_base", "2000"); await is("파일로 넣은 뒤 다른 칸 고침", { pr_base: "2,000", pr_heads: "2.25", pr_youth: "1.5" });
    await type("pr_heads", "3.4"); await is("소수를 직접 고침", { pr_heads: "3.4", pr_youth: "1.5" });
    for (const k of ["pr_base", "pr_heads", "pr_youth"]) await type(k, "");
    await is("비움", { pr_base: "", pr_heads: "", pr_youth: "" });
    // 다시 계산하는 사이에 적기 시작한 글은 지워지지 않는다(계산을 쉬어 가며 하므로 그사이 적을 수 있다, 2026-12-28).
    await page.locator("#closing [data-csv-open]").click();
    await page.locator("dialog.csv-dialog [data-csv-file]").setInputFiles({ name: "법인세신고.csv", mimeType: "text/csv", buffer: Buffer.from(`연도,구분,과세표준,상시근로자수,청년등상시근로자수\n${year},확정,1000,2.25,1.5\n`) });
    await page.locator("dialog.csv-dialog [data-csv-apply]").waitFor();
    await page.evaluate(() => { document.querySelector("dialog.csv-dialog [data-csv-apply]").click(); const f = document.querySelector('#closing [data-set-value="bg_growth"]'); f.value = "7"; f.dispatchEvent(new Event("input", { bubbles: true })); });
    await page.waitForTimeout(1500);
    const kept = await page.evaluate(() => document.querySelector('#closing [data-set-value="bg_growth"]').value);
    if (kept !== "7") problems.push(`파일을 넣고 다시 계산하는 사이 적은 글이 지워짐: ${JSON.stringify(kept)}`);
    await is("그 파일 값", { pr_base: "1,000", pr_heads: "2.25" });
    await val("bg_growth").locator("input").fill(""); await val("bg_growth").locator("input").press("Tab"); await page.waitForTimeout(800);
    for (const k of ["pr_base", "pr_heads", "pr_youth"]) await type(k, "");
  });
  // 서류 일곱과 정한 값: 표가 화면 너비 안에 다 들어간다(휴대폰에서 오른쪽 칸이 잘리지 않게).
  await step(`손익·세금 · ${vp.name} · 표가 화면 너비 안에`, page, log, async (problems) => {
    for (const h of ["law", "tax", "credits", "cash", "credit", "budget", "pay", "vals"]) {
      await closingGo(`closing/${h}`);
      const over = await page.evaluate(() => { const box = document.querySelector("#closing-sheet"), right = box.getBoundingClientRect().right; return [...box.querySelectorAll("table.fs, table.vl")].filter((t) => t.offsetParent && !t.closest(".xr")).map((t) => Math.round(t.getBoundingClientRect().right - right)).filter((x) => x > 0); });
      if (h !== "vals" && !(await page.evaluate(() => { const n = document.querySelector("nav.docs").getBoundingClientRect(), b = document.querySelector('nav.docs [aria-pressed="true"]').getBoundingClientRect(); return b.left >= n.left - 1 && b.right <= n.right + 1; }))) problems.push(`#closing/${h}: 고른 서류 이름이 가려짐`);
      if (over.length) problems.push(`#closing/${h}: 표가 오른쪽으로 ${over.join("·")}px 넘침`);
    }
  });
  // 인쇄 창(printpick.ts): 지금 보는 것만·골라서·전부. 종이의 줄 수가 화면 표와 같고, 어느 장도 넘치거나 잘리지 않는다.
  await step(`손익·세금 · ${vp.name} · 항목별·전부 인쇄`, page, log, async (problems) => {
    const pick = "[data-print-pick]:visible";
    for (const [h, n] of [["#results/pl", 1], ["#results/cost", 1], ["#results/proj", 1], ["#results/clients", 1], ["#money/cash", 1], ["#money/pay", 1], ["#today", 0], ["#today/month", 0], ["#today/todo", 1], ["#watch", 1], ["#closing/tax", 1]]) {
      await closingGo(h); const c = await page.locator(pick).count(); if (c !== n) problems.push(`${h}: 인쇄 단추 ${c}개(기대 ${n}개)`);
    }
    const sheets = () => page.evaluate(() => [...document.querySelectorAll(".pp-view .paper-a4")].map((p) => { const b = p.querySelector(".paper-body"); return { name: p.querySelector("h1").textContent, info: p.querySelector(".paper-info").textContent, rows: [...p.querySelectorAll("tbody tr")].length, over: Math.max(b.scrollHeight - b.clientHeight, b.scrollWidth - b.clientWidth) }; }));
    const screen = (id) => page.evaluate((x) => document.querySelectorAll(`#closing div[data-part-body="${x}"] > .sheets > section:not(.fs-more) > .fs > tbody > tr:not(.xr)`).length, id);
    await page.evaluate(() => { window.__print = window.print; window.__printed = 0; window.print = () => { window.__printed = document.querySelectorAll("#print-sheet .paper-a4").length; }; });
    await page.locator(pick).click();
    const one = await sheets(), n = one.reduce((s, x) => s + x.rows, 0), w = await screen("tax");
    if (one.some((x) => x.name !== "법인세") || n !== w) problems.push(`지금 보는 것만: ${[...new Set(one.map((x) => x.name))].join()} ${n}줄(화면 법인세 ${w}줄)`);
    await page.locator('.pp-dialog input[value="law"]').check();
    const two = new Set((await sheets()).map((x) => x.name)); if ([...two].join() !== "세법 기준,법인세") problems.push(`골라서: ${[...two].join()}`);
    await page.locator('.pp-dialog [data-pp-set="all"]').click();
    const all = await sheets(), names = new Set(all.map((x) => x.name));
    if (names.size !== 10) problems.push(`전부: 항목 ${names.size}개(기대 10개)`);
    // 결산할 해는 기준일의 해와 다를 수 있어(1~5월의 작년 결산) 종이에도 적는다
    const year = await page.locator("#closing [data-year]").first().getAttribute("data-year");
    const noted = new Set(all.filter((x) => x.info.includes(`${year}년 결산`)).map((x) => x.name)); if (noted.size !== 7) problems.push(`결산할 해를 적은 서류 ${noted.size}개(기대 7개)`);
    for (const x of all) if (x.over > 1) problems.push(`${x.name}: 종이를 ${x.over}px 넘침`);
    const label = await page.locator("[data-pp-go]").textContent();
    const band = await page.evaluate(() => [...document.querySelectorAll(".pp-view .paper-a4 tbody tr")].find((r) => r.cells[0].textContent === "법인세율 구간")?.cells[1].textContent.split("\n").length ?? 0);
    if (band !== 4) problems.push(`종이의 법인세율 구간이 ${band}줄(기대 4줄, 구간마다 한 줄)`);
    if (label !== `${all.length}장 인쇄하기`) problems.push(`단추 「${label}」, 종이 ${all.length}장`);
    await page.locator("[data-pp-go]").click(); await page.waitForTimeout(200);
    const end = await page.evaluate(() => { const r = [window.__printed, !!document.querySelector("#print-sheet")]; window.print = window.__print; return r; });
    if (end[0] !== all.length || end[1]) problems.push(`인쇄한 종이 ${end[0]}장(기대 ${all.length}장), 인쇄 뒤 종이가 화면에 남음: ${end[1]}`);
    await page.locator("[data-pp-close]").click();
    await page.locator(".pp-dialog").waitFor({ state: "detached", timeout: 2000 }).catch(() => problems.push("닫은 창이 남음"));
  });
  // 브라우저의 인쇄(Ctrl+P, 9-5)와 엑셀로 받기(9-6): 표 한 장 화면은 종이 모양으로 나오고, 거르기에 남은 줄이 모두 들어가며, 종이를 넘지 않는다.
  await step(`표 화면 · ${vp.name} · Ctrl+P 종이와 엑셀로 받기`, page, log, async (problems) => {
    const titles = new Set();
    for (const h of ["#money/cash", "#money/in", "#money/req", "#money/pchg", "#results/proj", "#results/clients", "#today/todo", "#data/checks", "#results/pl", "#watch", "#data/sources", "#data/upload", "#data/docs", "#closing/vals"]) {
      await closingGo(h);
      const r = await page.evaluate(() => {
        const box = [...document.querySelectorAll(".page:not([hidden]) .sheet-box")].find((b) => b.offsetParent), t = [...box.querySelectorAll("table.csh:not(.csh-l), table.vl")].find((x) => x.offsetParent);
        const rows = t ? [...t.tBodies].flatMap((b) => [...b.rows]).filter((x) => x.dataset.ftRow !== undefined && !x.matches(".ft-off")).length : 0;
        // 「정한 값」은 접은 묶음의 줄까지 모두 들어가야 한다(재검토 2026-12-29: 접은 줄이 종이에서 빠졌다)
        const vals = t?.matches(".vl") ? [...t.tBodies[0].rows].filter((x) => !x.matches(".no-print")).length : null;
        window.dispatchEvent(new Event("beforeprint"));
        const info = document.querySelector("#print-sheet .paper-info")?.textContent ?? "";
        const ps = [...document.querySelectorAll("#print-sheet .paper-a4")], n = ps.reduce((s, p) => s + p.querySelectorAll("tbody tr").length, 0);
        const over = ps.map((p) => { const b = p.querySelector(".paper-body"); return Math.max(b.scrollHeight - b.clientHeight, b.scrollWidth - b.clientWidth); }).filter((x) => x > 1);
        const arrow = ps.some((p) => /[▲▼]/.test([...p.querySelectorAll("thead th")].map((x) => x.textContent).join("")));
        window.dispatchEvent(new Event("afterprint"));
        return { table: !!t, rows, vals, info, sheets: ps.length, n, over, left: !!document.querySelector("#print-sheet"), arrow, xlsx: box.querySelectorAll("[data-sheet-xlsx]").length };
      });
      if (r.table && (!r.sheets || r.n < r.rows)) problems.push(`${h}: 종이 ${r.sheets}장 ${r.n}줄(화면 ${r.rows}줄)`);
      if (r.vals !== null && (r.n !== r.vals || !/\d{4}년 결산/.test(r.info))) problems.push(`${h}: 종이 ${r.n}줄(모두 ${r.vals}줄), 머리 「${r.info}」`);
      if (/^#(money\/(cash|in)|data\/(sources|upload|docs)|closing)/.test(h) && r.table && r.info.includes("단위: 원") !== h.startsWith("#money")) problems.push(`${h}: 종이 머리의 단위가 틀림 「${r.info}」`);
      if (r.over.length) problems.push(`${h}: 종이를 ${r.over.join("·")}px 넘침`);
      if (r.arrow) problems.push(`${h}: 종이의 칸 이름에 정렬 화살표가 남음`);
      if (r.left) problems.push(`${h}: 인쇄 뒤 종이가 화면에 남음`);
      // 「인쇄」 단추는 고르는 창 없이 Ctrl+P 와 같은 종이를 바로 낸다. 탭 이름은 화면 이름이다.
      if (/^#(money|results\/(proj|clients)|today|data|closing)/.test(h)) {
        await page.evaluate(() => { window.__print = window.print; window.__printed = 0; window.print = () => { window.__printed++; }; });
        await page.locator("[data-print-pick]:visible").click(); await page.waitForTimeout(100);
        const p = await page.evaluate(() => { window.print = window.__print; return [window.__printed, !!document.querySelector(".pp-dialog"), document.title]; });
        if (p[0] !== (r.table ? 1 : 0) || p[1]) problems.push(`${h}: 인쇄 단추로 ${p[0]}번 인쇄, 고르는 창 ${p[1]}`);
        titles.add(p[2]);
      }
      if (!/^#(data\/(sources|upload|docs)|closing)/.test(h) && r.xlsx !== 1) problems.push(`${h}: 엑셀로 받기 단추 ${r.xlsx}개(기대 1개)`);
    }
    // 「정한 값」에서 찾은 뒤: 찾은 줄만, 무엇으로 찾았는지와 함께
    await page.fill("[data-values-find]", "주주"); await page.waitForTimeout(100);
    const f = await page.evaluate(() => { const on = [...document.querySelectorAll("table.vl tbody tr")].filter((x) => !x.hidden).length; window.dispatchEvent(new Event("beforeprint")); const n = document.querySelectorAll("#print-sheet tbody tr").length, info = document.querySelector("#print-sheet .paper-info")?.textContent ?? "", text = document.querySelector("#print-sheet")?.textContent ?? ""; window.dispatchEvent(new Event("afterprint")); return { on, n, info, text }; });
    if (!f.on || f.n !== f.on || !f.info.includes("「주주」")) problems.push(`정한 값에서 찾은 뒤 종이 ${f.n}줄(화면 ${f.on}줄), 머리 「${f.info}」`);
    if (/이 주주 빼기/.test(f.text)) problems.push("정한 값 종이에 단추 글이 찍힘");
    await page.fill("[data-values-find]", "없는말없는말"); await page.waitForTimeout(100);
    const e = await page.evaluate(() => { window.dispatchEvent(new Event("beforeprint")); const t = document.querySelector("#print-sheet tbody")?.textContent ?? ""; window.dispatchEvent(new Event("afterprint")); return t; });
    if (e !== "맞는 줄이 없습니다") problems.push(`찾은 값이 없을 때 종이 「${e}」`);
    await page.fill("[data-values-find]", "");
    if (titles.size !== 12) problems.push(`탭 이름이 화면마다 다르지 않음: ${[...titles].join(" · ")}`);
    if (vp.name === "pc") {
      await closingGo("#money/in");
      const [file] = await Promise.all([page.waitForEvent("download", { timeout: 8000 }), page.locator("[data-sheet-xlsx]:visible").click()]);
      if (!/^income_\d{4}-\d{2}-\d{2}\.xlsx$/.test(file.suggestedFilename())) problems.push(`엑셀 파일 이름 「${file.suggestedFilename()}」`);
    }
  });
  await step(`위 줄 · ${vp.name} · 찾기 목록이 화면 안에 들어옴`, page, log, async (problems) => {
    // 위 줄 알림(새 점검 어긋남·클라우드 저장 실패)이 앞에 있어도 목록은 화면 안에(PR 359 코덱스 지적)
    for (const alarm of [false, true]) {
      const was = await page.evaluate((on) => [...document.querySelectorAll(".topbar .newprob")].map((a) => { const h = a.hidden; if (on) { a.hidden = false; if (a.id === "newprob") a.textContent ||= "새로 어긋난 점검 1개"; } return h; }), alarm);
      await page.fill("#find", "프로"); await page.waitForTimeout(400);
      const r = await page.evaluate(() => { const b = document.getElementById("find-list").getBoundingClientRect(); return { l: b.left, r: b.right, w: document.documentElement.clientWidth, h: b.height }; });
      if (!r.h || r.l < 0 || r.r > r.w) problems.push(`찾기 목록이 화면 밖으로 나감(알림 ${alarm ? "있음" : "없음"}) ${JSON.stringify(r)}`);
      await page.fill("#find", ""); await page.keyboard.press("Escape"); await page.waitForTimeout(200);   // 닫힘은 100ms 뒤(shell.ts blur)
      await page.evaluate((h) => document.querySelectorAll(".topbar .newprob").forEach((a, i) => { a.hidden = h[i]; }), was);
    }
  });
  if (vp.name === "phone") await step(`휴대폰 · 작은 탭을 바꾸면 쪽 맨 위로`, page, log, async (problems) => {
    await page.evaluate(() => { location.hash = "#money/cash"; }); await page.waitForTimeout(400);
    await page.evaluate(() => scrollTo(0, 400)); await page.waitForTimeout(100);
    if (!(await page.evaluate(() => scrollY))) { problems.push("휴대폰 자금 화면이 위아래로 구르지 않음"); return; }
    await page.locator("#page-money .menu-seg [data-go='money/in']").click(); await page.waitForTimeout(400);
    const y = await page.evaluate(() => scrollY);
    if (y) problems.push(`작은 탭을 바꿔도 쪽이 ${y}px 내려가 있음`);
  });
  if (vp.name === "pc") await movedBox(page, log, vp);
  if (vp.name === "pc") await longTables(page, log, vp);
  if (vp.name === "pc") await wheelAfterMove(page, log, vp);
  else { await moreRows(page, log, vp); await keepSight(page, log, vp); }
  await printAllRows(page, log, vp);
  await tailFollow(page, log, vp);
  if (vp.name === "pc") await navChecks(page, log, vp);
  await topbarFits(page, log, vp);
  await editsSide(page, log, vp);
  await checkActs(page, log, vp);
  await collectEach(page, log, vp);
  await projYear(page, log, vp);
  await costSheet(page, log, vp);
  await ownLazy(page, log, vp);
  await gapTarget(page, log, vp);
  await clientSheet(page, log, vp);
  await manualOut(page, log, vp);
  await plTarget(page, log, vp);
  await transferAccount(page, log, vp);
  await payWeek(page, log, vp);
  if (vp.name === "pc") await expNotes(page, log, vp);
  if (vp.name === "pc") await mgmtPick(page, log, vp);
  if (vp.name === "phone") await mgmtHow(page, log, vp);
  if (vp.name === "pc") await printSizes(page, log, vp);
  await dailyReport(page, log); await fullPages(page, log, vp);
  await dayOffs(page, log, vp); await briefDigest(page, log, vp); if (vp.name === "pc") await briefFull(page, log, vp); await doneMany(page, log, vp);
  // E2E_SHOTS=1: 접어 둔 참고 표를 모두 펼친 모습을 e2e/out/ 에 남긴다(화면 점검표의 근거 캡처용, 검사 결과와 무관).
  if (process.env.E2E_SHOTS) for (const hash of ["#money", "#results", "#data", "#report/week"]) {
    await page.evaluate((h) => { location.hash = h; }, hash);
    await page.waitForTimeout(300);
    await page.evaluate(() => document.querySelectorAll("details.more").forEach((d) => { d.open = true; }));
    const wide = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
    console.log(`  캡처 ${vp.name} ${hash}: 펼친 뒤 쪽 가로 넘침 ${wide}px`);
    // 본문(main)이 안에서 구르므로 쪽 전체 대신 보이는 참고 칸을 하나씩 찍는다.
    for (const id of await page.evaluate(() => [...document.querySelectorAll("details.more[id], #extget")].filter((e) => visible(e)).map((e) => e.id)))
      await page.locator(`#${id}`).screenshot({ path: `${OUT}shot_${vp.name}_${id}.png` }).catch(() => {});
  }
  await page.context().close();
}

/** 자료 수집 항목별 받기(2026-12-08): 수집 자료 표 12줄, 줄 「받기」는 그 묶음 단계만, 매일·매주·매달 묶음은 그 주기까지(「전부 받기」는 위 「자료 수집」과 겹쳐 뺌). 줄마다 쓰는 보고, 누르면 맞춰 본 것·받은 기록. */
async function collectEach(page, log, vp) {
  await step(`자료 수집 항목별 받기 · ${vp.name}`, page, log, async (problems) => {
    await page.evaluate(() => { location.hash = "#data/sources"; window.__collects = []; }); await page.waitForTimeout(400);
    const n = await page.evaluate(() => document.querySelectorAll("#sources tr[data-x] button[data-collect-steps]").length);
    if (n !== 12) problems.push(`받기 단추 ${n}개(12개여야 함)`);
    const row = page.locator("#sources tr[data-x] button[data-collect-steps]").filter({ visible: true }).first();
    const want = await row.getAttribute("data-collect-steps");
    await row.click(); await page.waitForTimeout(200);
    const got = await page.evaluate(() => window.__collects.at(-1)?.only ?? null);
    if (JSON.stringify(got) !== JSON.stringify(want?.split(","))) problems.push(`줄 받기가 보낸 단계 ${JSON.stringify(got)} ≠ ${want}`);
    if (await page.locator("#sources button[data-collect-all]").count()) problems.push("표 위 「전부 받기」가 남아 있음(위 「자료 수집」과 겹침)");
    await page.locator('#sources button[data-collect-bundle="week"]').click(); await page.waitForTimeout(200);
    const week = await page.evaluate(() => window.__collects.at(-1)?.only ?? null);
    if (!week || !week.includes("journal") || !week.includes("card") || week.includes("loans")) problems.push(`매주 묶음이 보낸 단계 ${JSON.stringify(week)}`);
    const shape = await page.evaluate(() => ({ head: visible(document.querySelector("#sources thead")), wide: document.documentElement.scrollWidth - document.documentElement.clientWidth,
      out: [...document.querySelectorAll("#sources .btn")].filter((b) => visible(b) && b.getBoundingClientRect().right > document.documentElement.clientWidth + 1).length,
      use: [...document.querySelectorAll('#sources tr[data-x] > td[data-l="쓰는 보고"]')].filter((t) => visible(t) && t.textContent).length }));
    if (shape.out) problems.push(`화면 밖으로 넘친 단추 ${shape.out}개`);
    if (shape.head !== vp.width > 860) problems.push(`머리줄 보임 ${shape.head}`);
    if (shape.use !== 12) problems.push(`쓰는 보고가 적힌 줄 ${shape.use}개(12개여야 함)`);
    // 자료가 바뀌면(앞 검사의 올리기·받기) 다시 맞춰 볼 때까지 이 칸은 일부러 비워 둔다(main.ts checked). 느린 기기에서 그 사이를 읽지 않게 채워질 때까지 기다린다.
    await page.waitForFunction(() => /불일치|미확인|모두 맞음/.test(document.querySelector("#sources")?.textContent ?? ""), null, { timeout: 15000 }).catch(() => problems.push("맞춰 본 결과가 안 채워짐"));
    // 줄을 누르면 맞춰 본 것·받은 기록, 다시 그려도(자동 계산) 편 줄 그대로. 옆 단추는 자료별 항목.
    await page.locator("#sources tr[data-x] .cs-b").filter({ visible: true }).first().click(); await page.waitForTimeout(200);
    const open = await page.evaluate(() => [...document.querySelectorAll("#sources tr.xr")].filter((r) => visible(r)).map((r) => [...r.querySelectorAll("h3")].map((h) => h.textContent).join()));
    if (open.length !== 1 || !open[0].includes("받은 기록")) problems.push(`펼친 줄 ${JSON.stringify(open)}`);
    await page.locator("#sources .cs-seg button", { hasText: "자료별 항목" }).click(); await page.waitForTimeout(200);
    if (!await page.locator("#sources .src-grid").isVisible()) problems.push("자료별 항목이 안 열림");
    await page.locator("#sources .cs-seg button", { hasText: "받은 자료" }).click();
    if (shape.wide > 1) problems.push(`가로 넘침 ${shape.wide}px`);
    if (process.env.E2E_SHOTS) await page.screenshot({ path: `${OUT}collect_each_${vp.name}.png` });
  });
}

/** 점검 줄 바로 처리(2026-12-02 사용자 「점검을 했으면 처리를 바로」): 처리 칸 단추, [확인함] 누르면 그 줄이 내려가고 「직접 정한 것」에 생김, [보기] 창. */
async function checkActs(page, log, vp) {
  await step(`서류 올리기 · ${vp.name}`, page, log, async (problems) => {
    await page.evaluate(() => { location.hash = "#data/docs"; });
    await page.waitForFunction(() => /올릴 서류가 9가지/.test(document.querySelector("#docs-sheet")?.textContent ?? ""), null, { timeout: 8000 });
    const pdf = { name: "검사 명부.pdf", mimeType: "application/pdf", buffer: Buffer.from("%PDF-1.7 e2e") }, dlg = page.locator("#doc-dialog"), row = page.locator('#docs-sheet tr[data-up="shareholders"]');
    const wide = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
    if (wide > 0) problems.push(`가로로 ${wide}px 넘침`);
    // 주주명부는 가렸다고 표시해야만 보내진다
    await row.locator("[data-up-pick]").click();
    if (!/기준일/.test(await dlg.innerText())) problems.push("주주명부 날짜 이름이 「기준일」이 아님");
    await dlg.locator("#doc-file").setInputFiles(pdf); await dlg.locator("#doc-date").fill("2026-12-01");
    await dlg.locator("button[type=submit]").click(); await page.waitForTimeout(200);
    if (!(await dlg.isVisible())) problems.push("가렸다는 표시 없이 주주명부가 올라감");
    await dlg.locator("[name=mask]").check(); await dlg.locator("button[type=submit]").click();
    await page.waitForFunction(() => /올릴 서류가 8가지/.test(document.querySelector("#docs-sheet")?.textContent ?? ""), null, { timeout: 8000 });
    if (!/2026-12-01 기준[\s\S]*가장 최근 것[\s\S]*열기[\s\S]*새로 올리기/.test(await row.innerText())) problems.push(`올린 뒤 줄: ${await row.innerText()}`);
    // 끌어다 놓으면 그 파일이 담긴 창이 뜨고, 옆 칸(엑셀 업로드)은 받지 않는다
    const drop = (n) => page.evaluate((n) => { const dt = new DataTransfer(); for (let i = 0; i < n; i++) dt.items.add(new File(["%PDF-1.7"], `끈${i}.pdf`)); document.body.dispatchEvent(new DragEvent("drop", { bubbles: true, cancelable: true, dataTransfer: dt })); }, n);
    await drop(1); await page.waitForTimeout(200);
    if (await dlg.locator("#doc-file").evaluate((e) => e.files[0]?.name) !== "끈0.pdf") problems.push("끌어다 놓은 파일이 창에 담기지 않음");
    if (await dlg.locator("[data-mask]").isVisible()) problems.push("주주명부가 아닌데 가림 확인이 보임");
    // 창이 떠 있을 때 놓은 파일도 그 창에 담긴다(고른 서류·날짜는 그대로)
    await dlg.locator("#doc-kind").selectOption("sme"); await dlg.locator("#doc-date").fill("2027-03-31");
    await page.evaluate(() => { const dt = new DataTransfer(); dt.items.add(new File(["%PDF-1.7"], "바꾼.pdf")); document.querySelector("#doc-file").dispatchEvent(new DragEvent("drop", { bubbles: true, cancelable: true, dataTransfer: dt })); });
    const now = await dlg.evaluate((d) => [d.querySelector("#doc-file").files[0]?.name, d.querySelector("#doc-kind").value, d.querySelector("#doc-date").value].join());
    if (now !== "바꾼.pdf,sme,2027-03-31") problems.push(`창에 놓은 뒤: ${now}`);
    await dlg.locator('button[value="cancel"]').click();
    await drop(2);
    if (await dlg.isVisible() || !/한 번에 한 파일씩/.test(await page.locator("#docs .up-say").innerText())) problems.push("두 파일을 놓았을 때 안내가 없음");
    if (/읽/.test(await page.locator("#upload .up-say").innerText())) problems.push("엑셀 업로드가 서류를 받음");
    await row.locator(".cs-b").click();
    if (!/검사 명부\.pdf/.test(await page.locator("#x-shareholders").innerText())) problems.push("펼친 곳에 올린 파일이 없음");
    if (process.env.E2E_SHOTS) await page.screenshot({ path: `${OUT}docs_${vp.name}.png` });
  });
  await step(`엑셀 업로드 · ${vp.name}`, page, log, async (problems) => {
    await page.evaluate(() => { location.hash = "#data/upload"; }); await page.waitForTimeout(400);
    const row = page.locator('#upload-sheet tr[data-up="upload_old_projects"]'), said = page.locator("#upload .up-say");
    if (await page.locator("#upload-sheet tr[data-up]").count() !== 9) problems.push("줄이 9개가 아님");
    const csv = (n) => ({ name: `old_projects_${n}.csv`, mimeType: "text/csv", buffer: Buffer.from(`내부번호,행사명,사전견적,견적금액,실행가,수익율\n${n},검사 행사,100,100,80,20\n`) });
    await page.locator("#up-files").setInputFiles([csv(1), csv(2)]);
    await page.waitForFunction(() => /파일 2개를 읽었습니다/.test(document.querySelector("#upload .up-say")?.textContent ?? ""), null, { timeout: 8000 });
    await page.waitForTimeout(500);
    if (!/쓰는 중/.test(await row.innerText())) problems.push(`올린 뒤 줄: ${await row.innerText()}`);
    // 하나만 지우기 → 전부 지우기. 먼저 묻고, 아니라고 하면 그대로다.
    await row.locator(".cs-b").click();
    page.once("dialog", (d) => d.dismiss()); await page.locator('#upload-sheet [data-file="old_projects_1.csv"]').click(); await page.waitForTimeout(300);
    if (!/지우지 않았습니다/.test(await said.innerText())) problems.push("아니라고 했는데 지움");
    page.once("dialog", (d) => d.accept()); await page.locator('#upload-sheet [data-file="old_projects_1.csv"]').click();
    await page.waitForFunction(() => !document.querySelector("#upload-sheet [data-file]"), null, { timeout: 8000 });
    page.once("dialog", (d) => d.accept()); await row.locator("[data-up-del]").click();
    await page.waitForFunction(() => /올린 것 없음|올리면/.test(document.querySelector('#upload-sheet tr[data-up="upload_old_projects"]')?.textContent ?? ""), null, { timeout: 8000 });
    // 백업 파일을 받으면 받은 때가 적힌다. 「기록 보기」는 줄을 펴고 읽는다.
    const [file] = await Promise.all([page.waitForEvent("download", { timeout: 8000 }), page.locator('#upload [data-bk="save"]').click()]);
    if (!/\.json$/.test(file.suggestedFilename())) problems.push(`백업 파일 이름 ${file.suggestedFilename()}`);
    await page.waitForFunction(() => /\d+월 \d+일/.test(document.querySelector('#upload-sheet tr[data-up="save"]')?.textContent ?? ""), null, { timeout: 8000 });
    await page.locator('#upload [data-bk="look"]').click(); await page.waitForTimeout(500);
    if (!/기록 430곳/.test(await said.innerText())) problems.push(`「기록 보기」 결과 글 ${await said.innerText()}`);
    const first = page.locator("#x-saved tbody tr").first();
    if (!(await first.isVisible()) || !/12월 27일[\s\S]*거래처 연결 · 결산 질문 답/.test(await first.innerText()) || await page.locator("#x-saved [data-point]").count() !== 430) problems.push("「기록 보기」를 눌러도 기록 목록이 뜨지 않음");
    // 목록 아래쪽에서 눌러도 결과 글이 보이는 자리에 있다(사용자 2026-12-28 「변경된게 없는 것 같은데?」: 결과 글이 화면 밖 맨 위에만 나왔다).
    const btn = page.locator("#x-saved [data-point]").nth(12);
    await btn.scrollIntoViewIfNeeded(); await btn.click();
    await page.waitForFunction(() => /다른 곳이 2가지/.test(document.querySelector("#upload .tool-msg")?.textContent ?? ""), null, { timeout: 8000 });
    await page.waitForTimeout(300);
    const seen = await page.evaluate(() => { const p = document.querySelector("#upload .tool-msg"), r = p.getBoundingClientRect(), at = document.elementFromPoint(r.left + 10, r.top + r.height / 2); return !!at && p.parentElement.contains(at); });
    if (!seen) problems.push("목록 아래쪽에서 「지금 값과 견주기」를 누르면 결과 글이 화면에 안 보임");
    if (process.env.E2E_SHOTS) { await page.locator("#x-saved table").scrollIntoViewIfNeeded(); await page.screenshot({ path: `${OUT}upload_said_${vp.name}.png` }); }
    // 고른 것만 그때 값으로 바뀐다: 하나를 빼고 바꾼 뒤 다시 견주면 뺀 것만 남는다(문제 분석 3-4).
    const cells = page.locator("#x-saved [data-cell]"), swap = page.locator('#x-saved [data-bk="swap"]');
    if (await cells.count() !== 2 || !/고른 2가지/.test(await swap.innerText())) problems.push(`견준 표 ${await page.locator("#x-saved").innerText()}`);
    await page.locator('#x-saved [data-cell="s:minCash"]').uncheck();
    if (!/고른 1가지/.test(await swap.innerText())) problems.push("고른 수가 단추에 안 바뀜");
    await swap.click();
    await page.waitForFunction(() => /값으로 바꿨습니다/.test(document.querySelector("#upload .tool-msg")?.textContent ?? ""), null, { timeout: 15000 });
    await page.locator("#x-saved [data-point]").first().click();
    await page.waitForFunction(() => /다른 곳이 1가지/.test(document.querySelector("#upload .tool-msg")?.textContent ?? ""), null, { timeout: 8000 });
    await page.locator('#x-saved [data-bk="points"]').click();
    if (await page.locator("#x-saved [data-point]").count() !== 430) problems.push("「기록 목록으로」를 눌러도 목록이 안 뜸");
    const over = await page.evaluate(() => [document.documentElement.scrollWidth - document.documentElement.clientWidth, document.scrollingElement.scrollHeight - innerHeight]);
    if (over[0] > 1 || (vp.width > 860 && over[1] > 2)) problems.push(`넘침 ${over}`);
  });
  await step(`점검 바로 처리 · ${vp.name}`, page, log, async (problems) => {
    await page.evaluate(() => { location.hash = "#data/checks"; }); await page.waitForTimeout(400);
    // 접힌 묶음(맞는 것)을 펴고, 처리할 줄이 있는 점검을 하나씩 펼쳐 [확인함] 단추가 보이는 데서 멈춘다.
    const box = page.locator("#r-o-check"), rows = box.locator("tr.csh-x[data-check]");
    if (!(await rows.count())) { problems.push("점검 줄이 하나도 없음"); return; }
    const heads = await page.evaluate(() => ({ groups: [...document.querySelectorAll("#r-o-check tr.ft-gh")].filter((r) => visible(r)).map((r) => r.textContent.replace(/\s+/g, " ").trim()), yellow: document.querySelectorAll("#r-o-check tr.csh-x.nd").length }));
    if (!heads.groups[0]?.startsWith("내가 할 것") || !heads.yellow) problems.push(`묶음 ${JSON.stringify(heads.groups)}`);
    const shot = async (name) => { if (process.env.E2E_SHOTS) await page.screenshot({ path: `${OUT}acts_${vp.name}_${name}.png` }); };
    for (let i = 0, k = await rows.count(); i < k; i++) {
      if (await page.locator("button[data-seen]").filter({ visible: true }).count()) break;
      const r = rows.nth(i);
      if (!(await r.isVisible())) continue;
      const x = r.locator(".cs-b"); await x.click(); await page.waitForTimeout(120);
      if (await x.getAttribute("aria-expanded") !== "true") { problems.push(`점검 줄 ${i + 1}이 안 펴짐`); return; }
      if (!(await page.locator("button[data-seen]").filter({ visible: true }).count())) { await x.click(); await page.waitForTimeout(60); }
    }
    const seen = page.locator("button[data-seen]").filter({ visible: true }).first();
    if (!(await seen.count())) { problems.push(`[확인함] 단추가 안 보임`); return; }
    await seen.scrollIntoViewIfNeeded(); await shot("1_list");
    const key = await seen.getAttribute("data-seen");
    const look = page.locator(`button[data-look]`).filter({ visible: true }).first();
    if (await look.count()) {
      await look.click(); await page.waitForTimeout(250);
      const open = await page.evaluate(() => visible(document.querySelector("#proof-drawer.open")));   // 점검 근거는 오른쪽 근거 서랍(2026-12-08)
      if (!open) problems.push("[보기] 근거 서랍이 안 열림");
      await shot("2_look");
      await page.keyboard.press("Escape"); await page.waitForTimeout(150);
    }
    await page.locator(`button[data-seen="${key}"]`).filter({ visible: true }).first().click(); await page.waitForTimeout(500);
    const after = await page.evaluate((k) => ({ still: [...document.querySelectorAll(`button[data-seen="${CSS.escape(k)}"]`)].length, doc: document.scrollingElement.scrollHeight - innerHeight }), key);
    if (after.still) problems.push(`[확인함] 뒤에도 그 줄(${key})이 남음`);
    if (vp.width > 860 && after.doc > 2) problems.push(`쪽 전체가 ${after.doc}px 구름`);
    await shot("3_after");
    // 현황 「확인할 것」 점검 묶음: 같은 단추가 있고 [보기]는 원자료 창을 연다.
    await page.evaluate(() => { location.hash = "#today/todo"; }); await page.waitForTimeout(300);
    await shot("4_today");
    const tl = await todayFind(page, page.locator("#today-list [data-own-act]").filter({ hasText: /^보기$/ }).filter({ visible: true }).first());
    if (!(await tl.count())) problems.push("현황 확인할 것에 점검 [보기] 단추가 없음");
    else {
      await tl.click(); await page.waitForSelector("#proof-drawer.open", { timeout: 5000 }); await settled(page, "#proof-drawer");
      const d = await page.evaluate(() => { const x = [document.querySelector("#proof-drawer.open")].find((e) => e && visible(e)); const r = x?.getBoundingClientRect(); return { open: !!x, rows: x?.querySelectorAll("tbody tr").length ?? 0, inView: !!r && r.bottom <= innerHeight + 1 && r.right <= document.documentElement.clientWidth + 1 }; });
      if (!d.open || !d.rows || !d.inView) problems.push(`[보기] 창: ${JSON.stringify(d)}`);
      await shot("2_look");
      await page.keyboard.press("Escape"); await page.waitForTimeout(150);
    }
  });
}

/** 휴대폰에서는 15건까지만 보이므로 찾는 것이 보일 때까지 「더 보기」를 누른다(PC 는 모든 줄이 이어져 있다). */
async function todayFind(page, loc0) {
  const loc = loc0.filter({ visible: true }).first(), more = page.locator("#todo-sheet [data-more]").filter({ visible: true }).first();
  for (let i = 0; i < 40 && !(await loc.count()) && (await more.count()); i++) { await more.click(); await page.waitForTimeout(80); }
  return loc;
}

/** 본인 확인표 상자는 메뉴마다 자리를 옮긴다. 다른 메뉴에서 본 뒤 자료 점검으로 가도 칸이 화면 안에 있고 끝까지 내려간다(2026-12-28: 표 아래가 잘리고 구르지도 않던 오류). */
async function movedBox(page, log, vp) {
  await step(`자료 점검 · ${vp.name} · 다른 메뉴를 보고 와도 끝까지 보임`, page, log, async (problems) => {
    for (const from of ["#money/in", "#results/clients"]) {
      await page.evaluate((h) => { location.hash = h; }, from); await page.waitForTimeout(400);
      await page.evaluate(() => { location.hash = "#data/checks"; }); await page.waitForTimeout(400);
      const r = await page.evaluate(() => { const b = [...document.querySelectorAll("#page-data .fit-scroll")].find((x) => x.offsetParent), x = b?.getBoundingClientRect(); return b ? { end: Math.round(x.bottom), win: innerHeight, roll: getComputedStyle(b).overflowY } : null; });
      if (!r) problems.push(`${from} → 자료 점검: 스크롤 칸이 없음`);
      else if (r.end > r.win || r.roll !== "auto") problems.push(`${from} → 자료 점검: 칸 아래 끝 ${r.end}px 이 화면(${r.win}px) 밖 ${JSON.stringify(r)}`);
    }
  });
}

/** 다른 화면을 다녀온 뒤에도 목록 위에서 휠이 먹는지(사용자 2026-12-30 「스크롤바에 커서를 대고 해야 목록이 아래로 내려가」).
 *  본인 확인표 상자(#own)는 화면마다 옮겨 달린다. 떠난 자리에 스크롤 칸이 생기면 돌아왔을 때 두 겹이 되어 안쪽 칸이 휠을 붙잡는다. */
async function wheelAfterMove(page, log, vp) {
  await step(`다른 화면을 다녀온 뒤 휠 · ${vp.name}`, page, log, async (problems) => {
    await page.setViewportSize({ width: vp.width, height: 540 });
    const go = async (h) => { await page.evaluate((x) => { location.hash = x; }, h); await page.waitForTimeout(350); };
    const boxes = () => page.evaluate(() => { const b = [...document.querySelectorAll("main .fit-scroll")].filter(visible), x = b[0]?.getBoundingClientRect(); return { n: b.length, over: b.some((e) => e.scrollHeight > e.clientHeight + 1), top: Math.max(0, ...b.map((e) => e.scrollTop)), x: x && x.left + x.width / 2, y: x && x.top + x.height / 2 }; });
    const SLOTS = ["#today/todo", "#money/cash", "#money/in", "#money/req", "#results/pl", "#results/proj", "#results/clients", "#data/checks"];
    let rolled = 0;
    for (const h of SLOTS) {
      await go(h);
      await go(h.startsWith("#money") ? "#results/proj" : "#money/cash");   // 상자가 다른 쪽으로 떠났다가
      await go(h);                                                            // 돌아온다
      await page.evaluate(() => document.querySelectorAll("main .fit-scroll").forEach((e) => { e.scrollTop = 0; }));
      const a = await boxes();
      // 할 일 화면은 상자와 할 일 목록이 나란해 바깥 칸 하나만 구른다(17-mockup.css 가 안쪽을 풀어 둠)
      if (h !== "#today/todo" && a.n !== 1) problems.push(`${h}: 스크롤 칸이 ${a.n}겹(1겹이어야 함)`);
      if (!a.over) continue;
      await page.mouse.move(a.x, a.y); await page.mouse.wheel(0, 100);
      await page.waitForFunction(() => [...document.querySelectorAll("main .fit-scroll")].some((e) => e.scrollTop > 0), null, { timeout: 1500 }).then(() => { rolled++; }, () => problems.push(`${h}: 다른 화면을 다녀오면 목록 위에서 휠을 굴려도 내려가지 않음`));
    }
    if (rolled < 3 && !problems.length) problems.push(`휠을 굴려 본 화면이 ${rolled}곳뿐(가짜 자료가 짧아 검사가 비었음)`);
    await page.setViewportSize({ width: vp.width, height: vp.height });
  });
}

/** 긴 표(사용자 카드 「B 표 안에서 이어 보기」 2026-12-28): 쪽이 없고, 표 안에서 내리면 찾기 줄·머리줄·지금 묶음 이름·합계가 붙어 있다. 고른 줄은 정렬해도 보이고, 거르면 표 맨 위부터. */
async function longTables(page, log, vp) {
  await step(`긴 표 · ${vp.name} · 표 안에서 이어 보기`, page, log, async (problems) => {
    await page.setViewportSize({ width: vp.width, height: 560 });
    let rolled = 0, groups = 0, foots = 0;
    for (const h of LONG) {
      await page.evaluate((x) => { location.hash = x; }, h); await page.waitForTimeout(500);
      const r = await page.evaluate(async () => {
        const out = { bad: [], rolled: 0, groups: 0, foots: 0 }, wait = () => new Promise((ok) => requestAnimationFrame(() => requestAnimationFrame(ok)));
        if ([...document.querySelectorAll(".ft-pager, [data-tp], [data-ftp]")].some((n) => n.offsetParent)) out.bad.push("쪽 넘기는 단추가 있음");
        if ([...document.querySelectorAll("[data-more]")].some((n) => n.offsetParent)) out.bad.push("PC 에 「더 보기」가 보임");
        for (const ft of [...document.querySelectorAll(".page:not([hidden]) .ft")].filter((x) => x.offsetParent)) {
          const t = ft.querySelector(":scope > .ft-scroll > table"), body = t?.tBodies[0];
          if (!body) continue;
          // 접힌 묶음을 모두 편다(긴 표로)
          for (let i = 0; i < 30; i++) { const b = body.querySelector(':scope > tr.ft-gh button[aria-expanded="false"]'); if (!b) break; b.click(); }
          const rows = [...body.children].filter((x) => x.matches("[data-ft-row]") && !x.classList.contains("ft-off")), hid = rows.filter((x) => !x.offsetParent).length;
          if (hid) out.bad.push(`${ft.dataset.ft}: 거르지 않은 ${hid}줄이 안 보임`);
          let sc = ft; while (sc && !(/auto|scroll/.test(getComputedStyle(sc).overflowY) && sc.scrollHeight > sc.clientHeight + 200)) sc = sc.parentElement;
          if (!sc || !rows.length) continue;
          const mid = rows[Math.floor(rows.length * 0.6)], sb = sc.getBoundingClientRect();
          sc.scrollTop += mid.getBoundingClientRect().top - sb.top - sb.height / 2; await wait();
          if (mid.getBoundingClientRect().top - t.getBoundingClientRect().top < 260) continue;   // 짧은 표
          out.rolled++;
          // 붙은 것의 가운데를 눌러 보면 그것이 나와야 한다(가려지거나 화면 밖이면 다른 것)
          const seen = (el, name) => { const x = el.getBoundingClientRect(), at = document.elementFromPoint(x.left + Math.min(20, x.width / 2), x.top + x.height / 2); if (x.top < sb.top - 3 || x.bottom > sb.bottom + 1 || !(at && (el.contains(at) || at.contains(el)))) out.bad.push(`${ft.dataset.ft}: 내리면 ${name}이 안 보임(${Math.round(x.top - sb.top)}~${Math.round(x.bottom - sb.top)} / ${Math.round(sb.height)}px, 그 자리 ${at?.className || at?.tagName})`); return x; };
          const bar = ft.querySelector(":scope > .ft-bar"), th = t.tHead.rows[0].cells[0];
          const b = seen(bar, "찾기 줄"), hd = seen(th, "머리줄");
          if (hd.top > b.bottom + 1 || hd.top < b.bottom - 4) out.bad.push(`${ft.dataset.ft}: 찾기 줄과 머리줄이 안 이어짐(${Math.round(b.bottom)} / ${Math.round(hd.top)})`);
          let g = mid; while (g && !g.matches(".ft-gh")) g = g.previousElementSibling;
          if (g) { out.groups++; const x = seen(g.cells[0], "지금 묶음 이름"); if (x.top > hd.bottom + 1 || x.top < hd.bottom - 4) out.bad.push(`${ft.dataset.ft}: 머리줄과 묶음 이름이 안 이어짐(${Math.round(hd.bottom)} / ${Math.round(x.top)})`); }
          const sum = [...(t.tFoot?.rows ?? [])].filter((x) => x.matches(".sum")).pop();
          if (sum) { out.foots++; seen(sum.cells[0], "합계 줄"); }
          for (const c of [...ft.querySelectorAll(".ft-bar, thead th, tr.ft-gh > td, tfoot td")].filter((c) => c.offsetParent && getComputedStyle(c).position === "sticky")) if (/^rgba\(.*, 0\)$|transparent/.test(getComputedStyle(c).backgroundColor)) { out.bad.push(`${ft.dataset.ft}: 붙어 있는 ${c.tagName}.${c.className} 에 바탕이 없음`); break; }
          if ([...t.querySelectorAll("td thead th")].some((c) => c.offsetParent && getComputedStyle(c).position === "sticky")) out.bad.push(`${ft.dataset.ft}: 펼친 칸 안 표의 머리줄이 바깥 머리줄과 겹쳐 붙음`);
          // 고른 줄은 정렬해도 보이고, 고른 줄이 없으면 표 맨 위부터
          const sort = t.tHead.querySelector(".ft-sort");
          if (!sort) continue;
          mid.classList.add("is-sel"); sort.click(); await wait();
          const m = mid.getBoundingClientRect(); if (m.top < sb.top || m.bottom > sb.bottom) out.bad.push(`${ft.dataset.ft}: 정렬하니 고른 줄이 안 보임`);
          mid.classList.remove("is-sel"); sort.click(); await wait();
          const top = bar.getBoundingClientRect().top; if (rows.length && Math.min(...rows.map((x) => x.getBoundingClientRect().top)) < sb.top || top < sb.top - 3) out.bad.push(`${ft.dataset.ft}: 정렬했는데 표 맨 위로 안 감`);
          sort.click(); await wait();   // 처음 순서로(정렬은 저장된다)
          // 붙어 있는 묶음 이름을 눌러 접으면 그 묶음 이름이 그대로 보인다
          if (!g) continue;
          sc.scrollTop += mid.getBoundingClientRect().top - sb.top - sb.height / 2; await wait();
          g.querySelector("button").click(); await wait(); seen(g.cells[0], "접은 묶음 이름"); g.querySelector("button").click();
        }
        return out;
      });
      rolled += r.rolled; groups += r.groups; foots += r.foots;
      problems.push(...r.bad.map((x) => `${h} ${x}`));
    }
    await page.setViewportSize({ width: vp.width, height: vp.height });
    if (!rolled || !groups || !foots) problems.push(`긴 표가 모자라 검사를 못 함(가짜 자료) ${JSON.stringify({ rolled, groups, foots })}`);
  });
}

/** 휴대폰: 처음 15건, 「15건 더 보기」로 이어 편다. 보인 수를 단추가 말하고, 다 펴면 단추가 없어진다. */
async function moreRows(page, log, vp) {
  await step(`긴 표 · ${vp.name} · 15건 더 보기`, page, log, async (problems) => {
    let used = 0;
    for (const h of LONG) {
      await page.evaluate((x) => { location.hash = x; }, h); await page.waitForTimeout(500);
      const r = await page.evaluate(() => {
        const bad = []; let used = 0;
        for (const ft of [...document.querySelectorAll(".page:not([hidden]) .ft")].filter((x) => x.offsetParent)) {
          const body = ft.querySelector(":scope > .ft-scroll > table")?.tBodies[0];
          if (!body) continue;
          for (let i = 0; i < 30; i++) { const b = [...body.querySelectorAll(':scope > tr.ft-gh button[aria-expanded="false"]')].find((x) => x.offsetParent); if (!b) break; b.click(); }
          const all = [...body.children].filter((x) => x.matches("[data-ft-row]") && !x.matches(".ft-off, .shut-off")), n = () => all.filter((x) => x.offsetParent).length;
          const more = () => [...ft.querySelectorAll(":scope > .ft-scroll > table > tbody.show-more [data-more]")].find((x) => x.offsetParent);
          if (all.length > 15 && n() !== 15) bad.push(`${ft.dataset.ft}: 처음에 ${n()}줄(15줄이어야 함)`);
          for (let want = 15; more(); want += 15) {
            used++;
            const text = `${Math.min(15, all.length - want)}건 더 보기 (${want} / ${all.length.toLocaleString("en-US")})`;
            if (want === 15 && more().offsetWidth < ft.clientWidth - 24) bad.push(`${ft.dataset.ft}: 단추가 한 줄을 다 차지하지 않음(${more().offsetWidth}px / ${ft.clientWidth}px)`);
            if (more().textContent !== text) { bad.push(`${ft.dataset.ft}: 단추 글 「${more().textContent}」(「${text}」이어야 함)`); break; }
            more().click();
            if (n() !== Math.min(want + 15, all.length)) { bad.push(`${ft.dataset.ft}: 더 보기를 눌렀는데 ${n()}줄`); break; }
            if (want > 600) { bad.push(`${ft.dataset.ft}: 더 보기가 끝나지 않음`); break; }
          }
          if (n() !== all.length) bad.push(`${ft.dataset.ft}: 다 폈는데 ${n()} / ${all.length}줄`);
        }
        return { bad, used };
      });
      used += r.used; problems.push(...r.bad.map((x) => `${h} ${x}`));
    }
    if (!used) problems.push("15건 넘는 표가 없어 검사를 못 함(가짜 자료)");
  });
}

/** 휴대폰: 고른 줄이 있어도 찾기 칸이 화면에 남고, 넓은 창에서 펴 둔 줄은 창이 좁아져도 보이고, 마지막 「더 보기」 뒤에도 초점이 표 안에 남는다. */
async function keepSight(page, log, vp) {
  await step(`긴 표 · ${vp.name} · 찾기 칸·편 줄·초점 지키기`, page, log, async (problems) => {
    // 줄이 15개보다 많고 줄을 펴 볼 수 있는 첫 표
    let id = "";
    for (const h of LONG) {
      await page.evaluate((x) => { location.hash = x; }, h); await page.waitForTimeout(500);
      id = await page.evaluate(() => [...document.querySelectorAll(".page:not([hidden]) .ft")].find((x) => x.offsetParent && x.querySelectorAll(":scope > .ft-scroll > table > tbody > tr[data-ft-row]:not(.ft-off, .shut-off) .cs-b").length > 15)?.dataset.ft ?? "");
      if (id) break;
    }
    if (!id) { problems.push("줄이 15개 넘는 표가 없어 검사를 못 함(가짜 자료)"); return; }
    const ft = `.page:not([hidden]) .ft[data-ft="${id}"]`, rows = `${ft} > .ft-scroll > table > tbody > tr[data-ft-row]:not(.ft-off, .shut-off)`;
    // 1) 고른 줄이 아래에 있을 때 찾기
    const word = await page.evaluate((q) => { const r = [...document.querySelectorAll(q)].filter((x) => x.offsetParent).at(-1); r.classList.add("is-target"); scrollTo(0, 0); return r.cells[0].textContent.trim()[0]; }, rows);
    await page.fill(`${ft} .ft-q`, word); await page.waitForTimeout(200);
    const at = await page.evaluate((q) => { const b = document.querySelector(q).getBoundingClientRect(); return b.top >= 0 && b.bottom <= innerHeight ? "" : `${Math.round(b.top)}px`; }, `${ft} .ft-q`);
    if (at) problems.push(`글자를 치자 찾기 칸이 화면 밖으로 감(${at})`);
    await page.fill(`${ft} .ft-q`, ""); await page.evaluate((q) => document.querySelectorAll(q).forEach((r) => r.classList.remove("is-target")), rows);
    // 2) 마지막 「더 보기」를 자판으로
    for (let i = 0; i < 20; i++) { const b = page.locator(`${ft} > .ft-scroll > table > .show-more button`); if (!(await b.isVisible())) break; await b.focus(); await page.keyboard.press("Enter"); }
    if (!(await page.evaluate((q) => document.querySelector(q).contains(document.activeElement), ft))) problems.push("마지막 더 보기 뒤 초점이 표 밖으로 나감");
    // 3) 넓은 창에서 뒤쪽 줄을 펴고 다시 좁힘
    await page.fill(`${ft} .ft-q`, "가"); await page.fill(`${ft} .ft-q`, "");   // 다시 처음 15건
    await page.setViewportSize({ width: 1000, height: 800 }); await page.waitForTimeout(200);
    await page.evaluate((q) => [...document.querySelectorAll(q)].at(-1).querySelector(".cs-b").click(), rows);
    await page.setViewportSize({ width: vp.width, height: vp.height }); await page.waitForTimeout(200);
    if (!(await page.evaluate((q) => !![...document.querySelectorAll(q)].at(-1).offsetParent, rows))) problems.push("넓은 창에서 펴 둔 줄이 창을 좁히자 사라짐");
    await page.evaluate((q) => [...document.querySelectorAll(q)].at(-1).querySelector(".cs-b").click(), rows);
  });
}

/** 검사하려고 접은 묶음은 펴고 편 줄은 접는다(접은 상태는 이 브라우저에 남아 뒤 검사가 줄을 못 찾는다). */
function reopen(page) { return page.evaluate(() => document.querySelectorAll('.ft-gh button[data-back]').forEach((b) => { delete b.dataset.back; if (b.getAttribute("aria-expanded") === "false") b.click(); })
  || document.querySelectorAll('.cs-b[data-back]').forEach((b) => { delete b.dataset.back; b.click(); })); }

/** 긴 표 인쇄 = 모든 줄(사용자 카드 Q9, 2026-12-24): 접은 묶음·휴대폰에서 아직 안 편 줄도 인쇄에는 나온다. 거르기·찾기로 빠진 줄(ft-off)은 인쇄에도 빠진다. */
async function printAllRows(page, log, vp) {
  await step(`긴 표 인쇄 · ${vp.name} · 모든 줄`, page, log, async (problems) => {
    let hid = 0;
    // 줄 = 거르기에 남은 본 줄. 딸린 줄(근거 전표·펼친 내용)·묶음 머리 줄은 세지 않는다.
    const count = () => page.evaluate(() => [...document.querySelectorAll(".page:not([hidden]) .ft")].map((ft) => { const rows = [...ft.querySelectorAll(":scope > .ft-scroll > table > tbody > tr[data-ft-row]:not(.ft-off)")]; return { id: ft.dataset.ft, all: rows.length, shown: rows.filter((r) => getComputedStyle(r).display !== "none").length }; }));
    for (const h of LONG) {
      await page.evaluate((x) => { location.hash = x; }, h); await page.waitForTimeout(500);
      // 펴 둔 묶음 하나를 접어 숨은 줄을 만든다
      await page.evaluate(() => document.querySelectorAll(".page:not([hidden]) .ft").forEach((ft) => { const g = ft.offsetParent && ft.querySelector('tr.ft-gh button[aria-expanded="true"]'); if (g) { g.click(); g.dataset.back = ""; } }));
      const scr = await count();
      await page.emulateMedia({ media: "print" }); await page.waitForTimeout(200);
      for (const x of await count()) if (x.shown !== x.all) problems.push(`${h} ${x.id}: 인쇄 ${x.shown}줄 / 거른 결과 ${x.all}건(모든 줄이어야 함)`);
      await page.emulateMedia({ media: "screen" }); await page.waitForTimeout(150);
      await reopen(page);
      hid += scr.reduce((n, x) => n + x.all - x.shown, 0);
    }
    if (!hid) problems.push("화면에서 숨은 줄이 하나도 없어 인쇄 검사를 못 함(가짜 자료 확인)");
  });
}

/** 딸린 줄(근거 전표·펼친 내용·계좌 넣기 칸, pager.ts TAIL_ROW)은 몇 개든 제 윗줄과 함께 숨고 보인다(전수 조사 뒤 남은 것 1, 2026-12-24).
 *  찾기 표 tbody 의 줄은 본 줄(data-ft-row) 아니면 딸린 줄뿐이어야 한다(그 밖의 줄은 정렬에서 떨어져 남음). */
async function tailFollow(page, log, vp) {
  await step(`딸린 줄 · ${vp.name} · 윗줄과 함께 숨음`, page, log, async (problems) => {
    let tails = 0, hid = 0;
    for (const h of ["#money/req", "#results/proj", "#results/cost", "#own/gap-rows", "#own"]) {
      await page.evaluate((x) => { location.hash = x; }, h); await page.waitForTimeout(500);
      const r = await page.evaluate(() => {
        const TAIL = "tr.ev-row, tr.ft-sub, tr.xr";
        const shown = (e) => getComputedStyle(e).display !== "none";
        const out = { odd: [], bad: [], n: 0, hid: 0 };
        // 줄을 하나 편 채 그 묶음을 접는다
        for (const ft of [...document.querySelectorAll(".page:not([hidden]) .ft")].filter((x) => x.offsetParent)) {
          const row = [...ft.querySelectorAll("tr.csh-x[data-ft-row]")].find((x) => x.offsetParent);
          let g = row; while (g && !g.matches(".ft-gh")) g = g.previousElementSibling;
          if (g) { const x = row.querySelector(".cs-b"); if (x) { x.click(); x.dataset.back = ""; } const b = g.querySelector("button"); b.click(); b.dataset.back = ""; }
        }
        document.querySelectorAll(".ft tbody:not(.show-more) > tr").forEach((tr) => { if (tr.parentElement.closest("tr")) return;   // 딸린 줄 안에 든 표의 줄
          if (!tr.matches("[data-ft-row], .ft-gh") && !tr.matches(TAIL)) out.odd.push(tr.outerHTML.slice(0, 80)); });
        document.querySelectorAll(TAIL).forEach((t) => {
          let head = t.previousElementSibling;
          while (head && head.matches(TAIL)) head = head.previousElementSibling;
          if (!head) return;
          out.n++;
          if (!shown(head)) { out.hid++; if (shown(t)) out.bad.push(`${head.id || head.textContent.trim().slice(0, 20)} → ${t.className}`); }
        });
        return out;
      });
      await reopen(page);
      tails += r.n; hid += r.hid;
      if (r.odd.length) problems.push(`${h}: 찾기 표에 본 줄도 딸린 줄도 아닌 줄 ${r.odd.length}개(${r.odd[0]})`);
      if (r.bad.length) problems.push(`${h}: 윗줄이 숨었는데 보이는 딸린 줄 ${r.bad.length}개(${r.bad[0]})`);
    }
    if (!tails) problems.push("딸린 줄이 하나도 없어 검사를 못 함(가짜 자료 확인)");
    if (!hid) problems.push("숨은 윗줄이 하나도 없어 검사를 못 함(가짜 자료 확인)");
  });
}

/** 비용표: 줄을 펴면 그달 전표, 「달마다」의 숫자를 누르면 그 기간 전표, 묶음 소계의 비율, 고른 것을 바꿔도 표가 남음. */
async function costSheet(page, log, vp) {
  await step(`비용표 · ${vp.name}`, page, log, async (problems) => {
    await page.evaluate(() => { location.hash = "#results/cost"; }); await page.waitForTimeout(300);
    const box = page.locator("#r-cost-t"), month = box.locator("table.csh-cost"), years = box.locator("table.csh-costy");
    const row = month.locator("tbody tr.csh-x[data-ft-row]:visible").first();
    await row.locator(".cs-b").click(); await page.waitForTimeout(150);
    if (!(await month.locator("tr.xr:visible table.cost-ev, tr.xr:visible p.meta").count())) problems.push("줄을 펴도 그달 전표가 안 보임");
    const heads = await month.locator("tbody tr.ft-gh [data-ft-pct]").allTextContents();
    if (!heads.length || heads.some((t) => !/%$/.test(t))) problems.push(`묶음 소계의 비율이 비었음: ${heads.join(", ")}`);
    if (!(await month.locator("tbody tr.ft-gh [data-ft-note]").first().textContent())) problems.push("매출원가 줄에 까닭이 없음");
    await box.locator('[data-span="y"]').click(); await page.waitForTimeout(150);
    const cell = years.locator("tbody tr[data-ft-row] button.cn:visible").first(), want = await cell.textContent();
    await cell.click(); await page.waitForTimeout(150);
    const got = await years.locator("tr.xr:visible h3 .meta").first().textContent().catch(() => "");
    if (!got?.includes(want ?? "?")) problems.push(`누른 숫자 ${want}와 펼친 전표 합계 「${got}」가 다름`);
    await box.locator('#cost-f-y [data-k="subs"]').check(); await page.waitForTimeout(150);
    if (!(await years.isVisible())) problems.push("세부 보기를 켜자 달마다 표가 사라짐");
    await page.screenshot({ path: `${OUT}cost_${vp.name}.png` });
    await box.locator('#cost-f-y [data-k="subs"]').uncheck(); await box.locator('[data-span="m"]').click();
  });
}

/** 프로젝트 표 연도 고르기(2026-12-02 사용자 결정): 작년을 고르면 작년에 끝난 프로젝트가 작년 장부 값으로 보이고, 올해 표는 숨는다. */
async function projYear(page, log, vp) {
  await step(`손익·프로젝트 · ${vp.name} · 작년 프로젝트`, page, log, async (problems) => {
    await page.evaluate(() => { location.hash = "#results/proj"; }); await page.waitForTimeout(300);
    await page.screenshot({ path: `${OUT}proj_cur_${vp.name}.png` });
    const cut = await page.evaluate(() => [...document.querySelectorAll("#r-o-proj > header > .cs-seg button")].filter((b) => b.getBoundingClientRect().right > document.documentElement.clientWidth).map((b) => b.textContent));
    if (cut.length) problems.push(`화면 밖으로 잘린 단추: ${cut.join(", ")}`);
    // 계산서가 다른 곳(2026-12-28): 단추를 누르면 그 표만 보이고 줄이 있다.
    const inv = page.locator('#page-results #r-o-proj button[data-span="inv"]');
    if (!(await inv.count())) problems.push("「계산서가 다른 곳」 단추가 없음");
    else {
      await inv.click(); await page.waitForTimeout(200);
      const n = await page.evaluate(() => [...document.querySelectorAll('#r-o-proj > [data-span-pane="inv"] tbody tr[data-ft-row]')].filter((r) => visible(r)).length);
      if (!n) problems.push("「계산서가 다른 곳」 표에 보이는 줄이 없음");
      await page.screenshot({ path: `${OUT}proj_inv_${vp.name}.png` });
    }
    const btn = page.locator('#page-results #r-o-proj button[data-span="p"]');
    if (!(await btn.count())) { problems.push("프로젝트 표에 작년 고르는 단추가 없음"); return; }
    await btn.click(); await page.waitForTimeout(200);
    const st = await page.evaluate(() => {
      const prev = document.querySelector('#r-o-proj > [data-span-pane="p"]'), cur = document.querySelector('#r-o-proj > [data-span-pane="all"]');
      // 표는 쪽으로 나뉘므로(2026-12-02) 줄은 표 안에 있는지, 첫 쪽에 보이는 줄이 있는지 본다.
      const all = prev ? [...prev.querySelectorAll("tbody tr[data-ft-row]")] : [];
      const rows = all.map((r) => r.dataset.code);
      return { prevShown: !!prev && visible(prev), curHidden: !cur || !visible(cur), rows, shown: all.filter((r) => visible(r)).length };
    });
    if (!st.prevShown) problems.push("작년을 골라도 작년 표가 안 보임");
    if (!st.curHidden) problems.push("작년을 골랐는데 올해 표가 그대로 보임");
    for (const c of ["071", "084", "092", "P01"]) if (!st.rows.includes(c)) problems.push(`작년 표에 ${c} 없음`);
    if (!st.shown) problems.push("작년 표 첫 쪽에 보이는 줄이 없음");
    await page.screenshot({ path: `${OUT}proj_prev_${vp.name}.png` });
    await page.locator('#page-results #r-o-proj button[data-span="all"]').click();
  });
}

/** 다른 화면에서 #own/gap-<번호> 로 오면 그 줄이 펴진 채 화면 안에 보인다(숨은 화면에서 먼저 찾아 PC 는 다른 쪽, 휴대폰은 화면 밖이던 것, 2026-12-26). */
async function gapTarget(page, log, vp) {
  await step(`프로젝트 · ${vp.name} · 다른 화면에서 차이 줄 찾아가기`, page, log, async (problems) => {
    await page.evaluate(() => { location.hash = "#results/proj"; }); await page.waitForTimeout(300);
    const id = await page.evaluate(() => [...document.querySelectorAll('[data-ft="gap"] tr[data-ft-row][id^="r-"]')].at(-1)?.id.slice(2) ?? null);
    if (!id) { problems.push("차이 줄이 없어 시험하지 못함"); return; }
    await page.evaluate(() => { location.hash = "#today"; }); await page.waitForTimeout(300);
    await page.evaluate((r) => { location.hash = `#own/${r}`; }, id); await page.waitForTimeout(500);
    const got = await page.evaluate((r) => { const e = document.getElementById(`r-${r}`), b = e?.getBoundingClientRect(); return { shown: !!e?.offsetParent, open: !!e?.nextElementSibling?.getClientRects().length, inView: !!b && b.height > 0 && b.top >= 0 && b.bottom <= innerHeight, top: Math.round(b?.top ?? -1) }; }, id);
    if (!got.shown || !got.open || !got.inView) problems.push(`찾아간 줄 ${id} 이 화면에 안 보임(${JSON.stringify(got)})`);
    // 거르거나 찾아 둔 채(그 묶음의 머리 줄도 없음) 링크로 와도 거르기를 풀고 그 묶음을 편다.
    await page.evaluate(() => { location.hash = "#results/proj"; }); await page.waitForTimeout(300);
    await page.locator('[data-ft="gap"] tr.ft-gh[data-gh] button[aria-expanded="true"]').first().click();   // 묶음을 접고
    await page.locator('[data-ft="gap"] .ft-q').fill("없는 말"); await page.waitForTimeout(200);   // 맞는 줄이 없게 찾는다
    await page.evaluate((r) => { location.hash = `#own/${r}`; }, id); await page.waitForTimeout(500);
    if (!await page.evaluate((r) => !!document.getElementById(`r-${r}`)?.offsetParent, id)) problems.push(`찾기를 걸어 둔 채 찾아간 줄 ${id} 이 접힌 묶음에 숨음`);
  });
}

/** 본인 확인표는 보는 부분만 그린다(2026-12-28 느림 고침). 열어 둔 화면에 적던 값은 다른 화면에서 저장해 다시 그려져도 남고, 근거 서랍은 안 연 화면의 줄도 연다. */
async function ownLazy(page, log, vp) {
  await step(`본인 확인표 · ${vp.name} · 보는 부분만 그리기`, page, log, async (problems) => {
    const go = async (h) => { await page.evaluate((x) => { location.hash = x; }, h); await page.waitForTimeout(300); };
    const drawn = () => page.evaluate(() => [...document.querySelectorAll("#own .opart[data-opart]:not([data-opart=todo])")].filter((d) => d.firstElementChild).map((d) => d.dataset.opart).join());
    const save = async (v) => { await page.evaluate((x) => { const f = document.querySelector("#own-set"); f.querySelector("[name=minCash]").value = x; f.requestSubmit(); }, v); await page.waitForTimeout(700); };
    await go("#money/cash"); await save("1,000");
    if (await drawn() !== "cash") problems.push(`자금만 보는데 그린 부분: ${await drawn()}`);
    await go("#results/proj");
    if (await drawn() !== "cash,proj") problems.push(`프로젝트를 연 뒤 그린 부분: ${await drawn()}`);
    const typed = await page.evaluate(() => { const i = document.querySelector("#own-targets input[name]"); if (!i) return null; i.value = "77"; return i.name; });
    if (!typed) { problems.push("팀 목표 칸이 없어 적던 값을 시험하지 못함"); return; }
    await go("#money/cash"); await save("2,000"); await save("");
    if (await drawn() !== "cash") problems.push(`저장한 뒤 그린 부분: ${await drawn()}`);
    await go("#results/proj");
    const kept = await page.evaluate((n) => { const i = document.querySelector(`#own-targets input[name="${n}"]`), v = i?.value; if (i) i.value = i.defaultValue; return v; }, typed);
    if (kept !== "77") problems.push(`다른 화면에서 저장하니 적던 팀 목표가 사라짐(${kept})`);
    // 아직 안 연 부분의 줄도 주소와 근거 서랍으로 열린다
    const ref = await page.evaluate(() => [...document.querySelectorAll('#r-o-proj tr[id^="r-gap-"]')].at(-1)?.id.slice(2) ?? null);
    await go("#money/cash"); await save("3,000"); await save("");
    if (!ref) { problems.push("차이 줄이 없어 서랍을 시험하지 못함"); return; }
    await page.evaluate((r) => { const a = document.createElement("a"); a.href = `#own/${r}`; a.id = "e2e-ref"; document.querySelector("#own .opart:not([hidden])").append(a); a.click(); a.remove(); }, ref); await page.waitForTimeout(300);
    const dr = await page.evaluate(() => ({ open: document.querySelector("#proof-drawer").classList.contains("open"), text: document.querySelector("#proof-drawer .drawer-b").textContent.length, hash: location.hash }));
    if (!dr.open || !dr.text || dr.hash !== "#money/cash") problems.push(`안 연 화면의 줄이 근거 서랍에 안 열림(${JSON.stringify(dr)})`);
    await page.keyboard.press("Escape");
  });
}

/** 거래처 표(새 배치 2026-12-27): 줄을 펴면 받을 것·낼 것 내역이 그때 생기고, 다른 화면에서 #own/cl-<거래처> 로 와도 그 줄이 펴져 보인다. */
async function clientSheet(page, log, vp) {
  await step(`프로젝트 · ${vp.name} · 거래처 줄 펴기와 찾아가기`, page, log, async (problems) => {
    await page.evaluate(() => { location.hash = "#results/clients"; }); await page.waitForTimeout(400);
    const row = page.locator("#r-o-client tr[id^='r-cl-']:visible").first(), id = (await row.getAttribute("id")).slice(2);
    await row.locator("button.csh-t, button[aria-controls], button").first().click(); await page.waitForTimeout(200);
    const body = await page.evaluate((r) => document.getElementById(`x-${r}`)?.innerText ?? "", id);
    if (!body.includes("올해 프로젝트")) problems.push(`편 줄에 내역이 없음(${body.slice(0, 80)})`);
    // 처음 거르기에서 숨은 줄(없으면 끝 줄)로 바로 와도 거르기를 풀고 편다.
    const last = await page.evaluate(() => { const rs = [...document.querySelectorAll("#r-o-client tr[id^='r-cl-']")]; return (rs.find((r) => r.classList.contains("ft-off")) ?? rs.at(-1)).id.slice(2); });
    await page.evaluate(() => { location.hash = "#today"; }); await page.waitForTimeout(300);
    await page.evaluate((r) => { location.hash = `#own/${r}`; }, last); await page.waitForTimeout(500);
    const got = await page.evaluate((r) => ({ row: !!document.getElementById(`r-${r}`)?.offsetParent, open: !!document.getElementById(`x-${r}`)?.innerText.trim() }), last);
    if (!got.row || !got.open) problems.push(`찾아간 거래처 ${last} 가 펴져 보이지 않음(${JSON.stringify(got)})`);
  });
}

/** 예정 출금 직접 넣기(사용자 결정 2026-12-04): 자금 현황 › 자세히에서 넣으면 줄이 생기고 이번 주 건별에 출금으로 보이며, 지우면 사라진다. */
/** 대표 주간 「보고 기간」에서 바로 앞 지급 주를 고르면 그 출금일 전날 기준으로 다시 센 보고(사용자 카드 2026-12-17). */
async function payWeek(page, log, vp) {
  await step(`대표 주간 · ${vp.name} · 앞 지급 주 고르기`, page, log, async (problems) => {
    await page.evaluate(() => { location.hash = "#report/week"; }); await page.waitForTimeout(500);
    // 종이 아래 문서번호: 인쇄 직전에 @page 가 읽을 변수로 넘어간다(글 속 <style> 은 CSP 가 막음, 2026-12-25).
    const no = await page.evaluate(() => { dispatchEvent(new Event("beforeprint")); return { set: document.documentElement.style.getPropertyValue("--doc-no"), info: document.querySelector("#page-reports .kdoc-info td")?.textContent ?? "" }; });
    if (!no.info || !no.set || !no.info.startsWith(JSON.parse(no.set)) || JSON.parse(no.set) === "") problems.push(`종이 아래 문서번호가 안 넘어감(${no.set} / ${no.info})`);
    const opt = await page.evaluate(() => [...document.querySelectorAll("#report-period option")].map((o) => [o.value, o.textContent]).find(([v, t]) => /^\d{4}-\d{2}-\d{2}$/.test(v) && t.includes("기준 재계산")));
    if (!opt) { problems.push("보고 기간에 앞 지급 주가 없음"); return; }
    await page.selectOption("#report-period", opt[0]); await page.waitForTimeout(600);
    const st = await page.evaluate(() => ({ hash: location.hash, note: document.querySelector("#page-reports .report-past")?.textContent ?? "", state: document.querySelector("#page-reports .rv-state, #page-reports [class*=state]")?.textContent ?? "", doc: !!document.querySelector("#page-reports .report-doc") }));
    const md = `${+opt[0].slice(5, 7)}/${+opt[0].slice(8, 10)}`;
    if (!st.hash.endsWith(`/${opt[0]}`)) problems.push(`주소가 고른 주로 안 바뀜(${st.hash})`);
    if (!st.note.includes(`${md} 지급 주를`)) problems.push(`고른 주 안내 줄이 없음(${st.note})`);
    if (!st.doc) problems.push("고른 주 보고서가 없음");
    await page.screenshot({ path: `${OUT}payweek_${vp.name}.png` }).catch(() => {});
    await page.evaluate(() => { location.hash = "#report/week"; }); await page.waitForTimeout(300);
  });
  // 아직 오지 않은 다음 지급 주(사용자 지시 2026-12-30): 예상임이 보이고, 확정 단추는 없고, 근거가 모두 맞는다.
  await step(`대표 주간 · ${vp.name} · 다음 지급 주 고르기`, page, log, async (problems) => {
    await page.evaluate(() => { location.hash = "#report/week"; }); await page.waitForTimeout(400);
    const v = await page.evaluate(() => [...document.querySelectorAll("#report-period option")].find((o) => o.textContent.endsWith("지급 주 · 예상"))?.value);
    if (!v) { problems.push("보고 기간에 다음 지급 주가 없음"); return; }
    await page.selectOption("#report-period", v); await page.waitForTimeout(600);
    const got = await page.evaluate(() => ({ hash: location.hash, note: document.querySelector("#page-reports .report-past")?.textContent ?? "", doc: document.querySelector("#page-reports .report-doc")?.textContent ?? "", confirm: !!document.querySelector("#report-confirm"), print: !!document.querySelector("#report-print"), wide: document.documentElement.scrollWidth > innerWidth + 1 }));
    if (!got.hash.endsWith(`/${v}`)) problems.push(`주소가 다음 지급 주로 안 바뀜(${got.hash})`);
    if (!got.note.includes("미리 센 예상")) problems.push(`예상이라는 안내 줄이 없음(${got.note})`);
    if (!got.doc.includes("(예상)") || !got.doc.includes("예상 이월 잔액")) problems.push("문서에 예상 표시가 없음");
    if (got.confirm || !got.print) problems.push(`단추가 잘못됨(확정 ${got.confirm} · 인쇄 ${got.print})`);
    if (got.wide) problems.push("화면이 옆으로 넘침");
    await page.screenshot({ path: `${OUT}nextweek_${vp.name}.png` }).catch(() => {});
    await page.evaluate((d) => { location.hash = `#mgmt/week/${d}`; }, v); await page.waitForTimeout(600);
    const mg = await page.evaluate(() => document.querySelector("#page-reports").innerText);   // 보이는 글만
    if (!mg.includes("모두 일치")) problems.push("경영관리 보고 근거가 어긋남");
    await page.screenshot({ path: `${OUT}nextweek_mgmt_${vp.name}.png` }).catch(() => {});
    await page.evaluate(() => { location.hash = "#report/week"; }); await page.waitForTimeout(300);
  });
}

/** 손익 표: 펼친 칸 안 긴 표의 뒤쪽 줄도 주소로 찾아가면 화면 안에 보인다(휴대폰은 「더 보기」 뒤에 있던 줄까지 편다). */
async function plTarget(page, log, vp) {
  await step(`손익 · ${vp.name} · 긴 표 뒤쪽 줄 찾아가기`, page, log, async (problems) => {
    await page.evaluate(() => { location.hash = "#results/pl"; }); await page.waitForTimeout(300);
    const id = await page.evaluate(() => { const xs = [...document.querySelectorAll("#r-o-sales .xr table")].map((t) => [...t.tBodies[0].rows].filter((r) => /^r-/.test(r.id))).sort((a, b) => b.length - a.length)[0]; return xs?.length > 10 ? xs[xs.length - 1].id.slice(2) : null; });
    if (!id) { problems.push("긴 표가 없어 시험하지 못함(가짜 자료의 줄 수를 늘릴 것)"); return; }
    await page.evaluate((r) => { location.hash = `#own/${r}`; }, id); await page.waitForTimeout(300);
    const got = await page.evaluate((r) => { const e = document.getElementById(`r-${r}`), b = e?.getBoundingClientRect(); return { shown: !!e?.offsetParent && b.top >= 0 && b.bottom <= innerHeight, mark: !!e?.classList.contains("is-target") }; }, id);
    if (!got.shown || !got.mark) problems.push(`찾아간 줄 ${id} 이 안 보임(${JSON.stringify(got)})`);
  });
}

async function manualOut(page, log, vp) {
  const go = async () => { await page.evaluate(() => { location.hash = "#money/cash"; }); await page.waitForTimeout(300); };
  await step(`자금 · ${vp.name} · 줄 펼치기와 4주·3개월`, page, log, async (problems) => {
    await go();
    const opened = () => page.evaluate(() => [...document.querySelectorAll("#r-o-cash tr.xr")].filter((x) => x.offsetParent).map((x) => x.id));
    const ids = await page.evaluate(() => [...document.querySelectorAll("#r-o-cash tr[data-x]")].map((x) => x.dataset.x));
    for (const id of ids) {   // 줄마다: 눌러 그 줄 하나만 펼쳐지고, 펼친 내용이 창 너비를 넘지 않는다
      await page.locator(`#r-o-cash tr[data-x="${id}"] .cs-b`).click(); await page.waitForTimeout(80);
      const on = await opened();
      if (on.join() !== `x-${id}`) problems.push(`「${id}」 줄을 눌렀는데 펼친 줄이 ${on.join() || "없음"}`);
      const wide = await page.evaluate((k) => { const b = document.querySelector(`#x-${k} > td`); return b ? b.scrollWidth - b.clientWidth : 0; }, id);
      if (wide > 1) problems.push(`「${id}」 펼친 내용이 옆으로 ${wide}px 넘침`);
    }
    await page.locator(`#r-o-cash tr[data-x="${ids.at(-1)}"] .cs-b`).click(); await page.waitForTimeout(80);
    if ((await opened()).length) problems.push("다시 눌러도 접히지 않음");
    // 숫자 칸을 눌러도 그 줄만 펼쳐진다(오른쪽 근거 서랍은 안 열림)
    await page.locator('#r-o-cash tr[data-x="in"] td.tot').click(); await page.waitForTimeout(200);
    if ((await opened()).join() !== "x-in" || await page.evaluate(() => !!document.querySelector("#proof-drawer.open"))) problems.push(`숫자 칸을 누르면 줄만 펼쳐져야 함(${await opened()})`);
    const panes = () => page.evaluate(() => ["table.csh-w", "table.csh-m"].map((q) => !!document.querySelector(`#r-o-cash ${q}`)?.offsetParent).join());
    await page.locator('#r-o-cash [data-span="3m"]').click(); await page.waitForTimeout(150);
    if (await panes() !== "false,true") problems.push(`「3개월」 표가 안 바뀜(${await panes()})`);
    await page.locator('#r-o-cash [data-span="4w"]').click(); await page.waitForTimeout(150);
    if (await panes() !== "true,false") problems.push(`「4주」 표로 안 돌아옴(${await panes()})`);
    // 3개월을 보다가 4주 표의 줄을 찾아온 뒤 다시 그려져도 4주 표가 남는다
    await page.locator('#r-o-cash [data-span="3m"]').click();
    await page.evaluate(() => { location.hash = "#own/fw-low"; }); await page.waitForTimeout(300);
    if (await panes() !== "true,false" || (await opened()).join() !== "x-low") problems.push(`찾아온 줄이 안 보임(${await panes()} ${await opened()})`);
  });
  await step(`자금 · ${vp.name} · 예정 출금 직접 넣기`, page, log, async (problems) => {
    await go();
    await page.locator('#r-o-cash tr[data-x="manual"] .cs-b').click(); await page.waitForTimeout(100);
    const f = page.locator("#own-manual");
    if (!(await f.count())) { problems.push("예정 출금 넣는 칸(#own-manual)이 없음"); return; }
    // 이번 주 안 날짜: 4주 표 첫 주 머리(「12/5~12/6」)의 끝날. 해는 오늘(서울)에 가장 가까운 해(주가 해를 넘으면 12/28 ~ 1/3).
    const day = await page.evaluate(() => document.querySelector("#r-fw-w0")?.textContent ?? "");
    const mt = /~\s*(\d{1,2})\/(\d{1,2})/.exec(day);
    const date = mt ? nearDate(+mt[1], +mt[2]) : "";
    if (!date) { problems.push(`이번 주 날짜를 못 찾음(${day})`); return; }
    await f.locator('input[name="date"]').fill(date);
    await f.locator('input[name="label"]').fill("시험 예정 출금");
    await f.locator('input[name="amount"]').fill("1234567");
    await f.locator('button[name="add"]').click(); await page.waitForTimeout(150);
    await f.locator('input[name="label"]').pressSequentially("이어 적는 글", { delay: 60 }); await page.waitForTimeout(400);   // 저장 뒤 뒤따르는 다시 그리기가 적던 글을 지우지 않는다
    const kept = await page.evaluate(() => [document.querySelector('#own-manual input[name="label"]')?.value, document.activeElement?.getAttribute("name")].join());
    if (kept !== "이어 적는 글,label") problems.push(`저장 뒤 적던 글·초점이 사라짐(${kept})`);
    if (await page.evaluate(() => !document.querySelector("#r-o-cash table.csh-w")?.offsetParent)) problems.push("찾아온 뒤 다시 그리자 3개월 표로 돌아감");
    if (!(await f.isVisible())) problems.push("입력한 뒤 펼친 줄이 접힘");
    const st = await page.evaluate(() => ({ row: [...document.querySelectorAll("#own-manual tbody tr")].some((r) => r.textContent?.includes("시험 예정 출금")),
      week: [...document.querySelectorAll("#x-out tbody tr, #x-pay tbody tr")].some((r) => r.textContent?.includes("시험 예정 출금") && r.textContent.includes("출금") && !r.textContent.includes("예상 출금")) }));
    if (!st.row) problems.push("넣은 예정 출금이 목록에 없음");
    if (!st.week) problems.push("넣은 예정 출금이 나갈 금액 내역에 확정 출금으로 없음");
    await page.locator("#own-manual").screenshot({ path: `${OUT}manual_${vp.name}.png` }).catch(() => {});
    await page.locator('#own-manual button[name="del"]').first().click(); await page.waitForTimeout(400);
    const gone = await page.evaluate(() => ![...document.querySelectorAll("#own-manual tbody tr")].some((r) => r.textContent?.includes("시험 예정 출금")));
    if (!gone) problems.push("지우기를 눌러도 예정 출금이 남음");
  });
}

/** 대량이체 계좌 입력 칸(사용자 카드 2026-12-23): 넣던 중 화면을 다시 그려도 값·커서가 남고, 고치면 지난 오류가 사라지고, 흔한 은행 이름·구분 기호를 알아듣는다. */
async function transferAccount(page, log, vp) {
  await step(`대량이체 · ${vp.name} · 예정 출금 적기`, page, log, async (problems) => {
    await page.evaluate(() => { location.hash = "#money/pay"; }); await page.waitForTimeout(400);
    await page.screenshot({ path: `${OUT}pay_${vp.name}.png` });
    // 넣는 칸으로 바로 가야 한다(근거 서랍이 먼저 열리면 값을 넣을 수 없다, 2026-12-29)
    await page.locator('#page-money a[href="#own/manual"], #r-pay a[href="#own/manual"]').first().click(); await page.waitForTimeout(500);
    if (!(await page.locator("#own-manual").isVisible().catch(() => false))) problems.push("예정 출금 넣는 칸이 보이지 않음");
    if (await page.evaluate(() => [...document.querySelectorAll("dialog")].some((d) => d.open))) problems.push("서랍·창이 열려 칸을 가림");
  });
  await step(`대량이체 · ${vp.name} · 계좌 입력 칸`, page, log, async (problems) => {
    await page.evaluate(() => { location.hash = "#money/pay"; });
    // 가짜 자금계획의 가상외주 지급일 = 다음 달 4일(fixtures.mjs)
    const seoul = new Date(Date.now() + 9 * 3600e3), day = new Date(Date.UTC(seoul.getUTCFullYear(), seoul.getUTCMonth() + 1, 4)).toISOString().slice(0, 10);
    await page.locator("#pay-date").fill(day);
    await page.locator('[data-act="add"]').first().click();
    const f = page.locator('form[data-form="add"]'), bank = f.locator('[name="bank"]'), number = f.locator('[name="number"]'), alert = f.locator('[role="alert"]');
    // 체크를 껐다 켬: 그 지급 줄과 입력 칸이 사라졌다 다시 나온다.
    const toggle = async () => { for (let i = 0; i < 2; i++) { await page.evaluate(() => document.querySelector("input[data-pick]").click()); await page.waitForTimeout(150); } };
    // 커서를 둔 채 화면만 다시 그림(자료 갱신·저장 값 다시 읽기 때와 같은 그리기). 체크 상태는 그대로다.
    const redraw = async () => { await page.evaluate(() => document.querySelector("input[data-pick]").dispatchEvent(new Event("change", { bubbles: true }))); await page.waitForTimeout(150); };
    await bank.fill("수협중앙회"); await number.fill("110-000-000000");
    await f.locator('button[type="submit"]').click();
    if (!/회원수협/.test(await alert.textContent({ timeout: 2000 }).catch(() => ""))) problems.push("둘 이상일 수 있는 은행 이름에 고를 이름을 알리지 않음");
    await bank.fill("BNK부산은행");
    if (await alert.count()) problems.push("값을 고쳐도 지난 오류 문구가 남음");
    await number.fill("110.000.00000"); await toggle();
    if (await bank.inputValue() !== "BNK부산은행" || await number.inputValue() !== "110.000.00000") problems.push("화면을 다시 그리면 넣던 은행·계좌번호가 지워짐");
    await number.press("End"); await redraw(); await page.keyboard.type("1");
    if (await number.inputValue() !== "110.000.000001") problems.push("화면을 다시 그리면 커서를 잃어 이어 친 숫자가 칸에 안 들어감");
    if (await page.evaluate(() => location.hash) !== "#money/pay") { problems.push("이어 친 숫자가 메뉴 단축키로 먹힘"); return; }
    await f.locator('button[type="submit"]').click(); await page.waitForTimeout(300);
    if (await f.count()) { problems.push(`저장되지 않음: ${await alert.textContent({ timeout: 500 }).catch(() => "까닭 없음")}`); return; }
    // 나누기: 줄을 더하고 금액을 넣던 중 다시 그려도 줄 수·금액이 남는다. 닫았다 열면 처음부터.
    await page.locator('#r-pay tr.xr:not([hidden]) [data-act="split"]').first().click();
    const sp = page.locator('form[data-form="split"]'), amounts = () => sp.locator("input[data-split]").evaluateAll((els) => els.map((i) => i.value));
    await sp.locator('[data-act="addrow"]').click();
    const n = (await amounts()).length;
    await sp.locator("input[data-split]").last().fill("12345");
    await toggle();
    const after = await amounts();
    if (after.length !== n || after.at(-1) !== "12345") problems.push(`화면을 다시 그리면 나누던 줄이 지워짐(${n}줄 → ${after.join("/")})`);
    await sp.locator('[data-act="close"]').click();
    await page.locator('#r-pay tr.xr:not([hidden]) [data-act="split"]').first().click();
    if ((await amounts()).includes("12345")) problems.push("칸을 닫았다 열어도 버린 금액이 남음");
    await sp.locator('[data-act="close"]').click();
  });
}

/** 확정·어림 예상 나누기(사용자 결정 2026-12-04): 대표 주간·월간 표에 「예상까지」 칸이 없고, 표 아래 한 줄 안내로만. 월간 자금계획 표는 3개월 뒤까지. */
async function expNotes(page, log, vp) {
  for (const [hash, name] of [["#report/week", "주간"], ["#report/month", "월간"]]) await step(`대표 ${name} · ${vp.name} · 예상까지 한 줄`, page, log, async (problems) => {
    await page.evaluate((h) => { location.hash = h; }, hash); await page.waitForTimeout(400);
    const st = await page.evaluate(() => {
      const doc = document.querySelector("#report .report-doc");
      return { head: [...(doc?.querySelectorAll("th") ?? [])].some((t) => /예상까지/.test(t.textContent ?? "")),
        note: [...(doc?.querySelectorAll("p.remark") ?? [])].filter((p) => p.textContent?.includes("예상까지 계산한")).length,
        months: [...(doc?.querySelectorAll("h4, h3, .sub-h") ?? [])].some((h) => /앞으로 6개월/.test(h.textContent ?? "")) };
    });
    if (st.head) problems.push("표에 「예상까지」 칸이 남아 있음");
    // 검사 자료에 어림 예상이 없으면 안내 줄도 없다(확정과 같으면 안 씀). 있으면 한 줄만.
    if (st.note > 1) problems.push(`「예상까지 계산한」 안내가 ${st.note}줄(한 줄이어야 함)`);
    if (st.months) problems.push("「앞으로 6개월」이 남아 있음(3개월 뒤까지만)");
    await page.locator("#report .report-doc").screenshot({ path: `${OUT}exp_${hash.slice(8)}_${vp.name}.png` }).catch(() => {});
  });
}

/** 일일 업무 보고(2026-12-25): 초안을 만들고 작성·수신 정보를 적으면 문서에 바로 나온다. 결재란은 없다. */
async function dailyReport(page, log) {
  await step("일일 업무 보고 · 작성·수신 정보", page, log, async (problems) => {
    await page.evaluate(() => { location.hash = "#log/report"; }); await page.waitForTimeout(500);
    await page.locator('[data-rk="day"]').click();
    if (!(await page.locator(".wl-doc").count())) await page.locator('[data-ract="new"]').first().click();
    await page.locator('[data-ract="who"]').click();
    await page.locator('input[name="from-name"]').fill("가나다");
    await page.locator('dialog[open]:has(input[name="from-name"]) button[value="ok"]').click(); await page.waitForTimeout(500);
    const t = await page.locator(".wl-doc").innerText();
    if (!t.includes("일일 업무 보고") || !t.includes("가나다 재무 담당")) problems.push("일일 업무 보고에 작성자가 안 나옴");
    if (/결재/.test(t)) problems.push("업무 보고에 결재란이 남음");
  });
}

/** 월간 업무 보고 두 쪽, 연간 세 쪽(사용자 카드 2026-12-28 「A 글로 읽는 안」)은 모든 쪽이 A4 아래까지 찬다(사용자 2026-12-27 「페이지를 다 채워야 될거 아냐」): 업무가 많은 달·적은 달·모두 진행 중인 달 다 쪽 수가 맞고 마지막 줄이 쪽 끝에 닿는다. 줄 수 어림(worklog/pagefit.ts)과 인쇄 CSS 가 어긋나거나, 보안 설정이 높이 나누기를 막으면 여기서 걸린다. */
async function fullPages(page, log, vp) {
  await step("월간·연간 업무 보고가 모든 쪽을 채움", page, log, async (problems) => {
    const day = new Date(Date.now() + 9 * 3600e3).toISOString().slice(0, 10), at = `${day}T01:00:00.000Z`;
    const job = ["거래처 대금 지급 자료 대조", "매출 세금계산서 발행 내역 확인", "급여 자료 확인과 4대 보험 신고", "사무실 비품 구매 견적 비교", "임대차 계약 조건 검토"], area = ["자금·지급", "회계·세무", "인사·급여", "구매·조달", "총무"];
    const works = (n, off = 0) => Array.from({ length: n }, (_, i) => ({ id: `w${i}`, date: off > 1 ? `${day.slice(0, 8)}${String((i % off) + 1).padStart(2, "0")}` : day, kind: "개선", area: area[i % 5], text: `${job[i % 5]} ${i + 1}`, qty: [], caseId: null, fromEvent: null, createdAt: at, updatedAt: at,
      detail: { problem: "받은 자료와 장부 내역이 서로 달라 다시 확인이 필요함", action: `자료를 건별로 대조함, 담당자에게 PO-${2000 + i} 내역을 다시 받음, 고친 내용을 정리함`, result: "차이를 모두 정리하고 관련 부서에 알림" } }));
    // 문서 머리의 「근무 사항」(dayoff.ts)이 한 줄이든 여러 줄이든 두 쪽이 유지되는가
    const offs = (n, note) => Object.fromEntries(Array.from({ length: n }, (_, i) => [`${day.slice(0, 8)}${String(i + 1).padStart(2, "0")}`, note ? { why: "기타", note, at } : { why: ["연차", "외근·출장"][i % 2], at }]));
    const LONG = "가상회사와거래처실무자가함께하는외부교육과정에하루종일참석하고자료를정리함";   // 「기타」에 길게 적은 사유(띄어쓰기 없이 37자)
    for (const [n, going, off = 0, note = ""] of [[45, false], [3, false], [45, true], [3, true], [45, false, 1], [45, false, 28], [3, false, 28], [45, false, 14, LONG]]) {
      const p2 = await page.context().browser().newPage({ viewport: { width: vp.width, height: vp.height }, locale: "ko-KR", timezoneId: "Asia/Seoul" }), log2 = { errors: [], unknownApi: [], worklogPosts: [] };
      try {
        await fakeApi(p2, { latest: makeLatest(), extension: false, log: log2 });
        const data = { version: 1, entries: works(n, off), cases: [], reports: [], dayOff: offs(off, note),
          todos: going ? works(n).map((e, i) => ({ id: `t${i}`, title: "담당자 회신 확인", fromEntry: e.id, createdAt: at, updatedAt: at })) : [] }, name = `${n}건${going ? "(모두 진행 중)" : ""}${off ? `(근무 사항 ${off}일${note ? ", 긴 사유" : ""})` : ""}`;
        await p2.route("**/api/worklog", (r) => (r.request().method() === "GET" ? r.fulfill({ status: 200, contentType: "application/json", body: JSON.stringify({ status: 200, data, generation: "1" }) }) : r.fallback()));
        await p2.goto(new URL("/#log/report", page.url()).href); await p2.locator('[data-rk="month"]').waitFor(); await p2.waitForTimeout(800);
        for (const k of ["month", "year"]) {
          await p2.locator(`[data-rk="${k}"]`).click(); await p2.waitForTimeout(300);
          if (!(await p2.locator(".wl-doc").count())) { await p2.locator('[data-ract="new"]').first().click(); await p2.waitForTimeout(500); }
          const pages = ((await p2.pdf({ format: "A4", preferCSSPageSize: true })).toString("latin1").match(/\/Type\s*\/Page\b/g) ?? []).length;
          if (process.env.E2E_SHOTS && k === "month" && off && !note) await p2.pdf({ path: `${OUT}wl_dayoff_month_${off}.pdf`, format: "A4", preferCSSPageSize: true });
          if (pages !== (k === "month" ? 2 : 3)) problems.push(`${k} ${name}: 인쇄가 ${pages}쪽`);
          if ((await p2.locator(".wl-doc .wl-off", { hasText: "근무 사항" }).count() > 0) !== (k === "month" && off > 0)) problems.push(`${k} ${name}: 근무 사항 줄이 ${k === "month" && off ? "없음" : "보임"}`);
          if (k === "month" && off > 1) { const has = (await p2.locator(".wl-doc .wl-off").innerText()).match(/업무\s\d+건\s처리/g)?.length ?? 0; if (has < Math.min(n, off)) problems.push(`${k} ${name}: 처리 건수가 붙은 날 ${has}일`); }   // 가짜 장부의 오늘 전표도 붙는다
          await p2.emulateMedia({ media: "print" }); await p2.setViewportSize({ width: 688, height: 1016 });
          const r = await p2.evaluate(() => [...document.querySelectorAll(".wl-doc .wl-pg")].map((g) => { const b = g.getBoundingClientRect(), t = [...g.querySelectorAll(".wl-sec table, .wl-sec > p, .wl-sec > ol")].at(-1), rows = g.querySelectorAll(".wl-main tbody > tr").length; return { h: b.height, gap: b.bottom - t.getBoundingClientRect().bottom, rows }; }));
          await p2.emulateMedia({ media: null }); await p2.setViewportSize({ width: vp.width, height: vp.height });
          for (const [i, x] of r.entries()) { if (x.h > 1016 || x.h < 1000) problems.push(`${k} ${name} ${i + 1}쪽 높이 ${x.h.toFixed(0)}px(A4 안쪽 1,016px)`); if (x.gap > 4) problems.push(`${k} ${name} ${i + 1}쪽 아래가 ${x.gap.toFixed(0)}px 빔`); }
          // 근무 사항이 28일이면 날마다 건수가 붙어 문서 머리가 길어진 만큼 주요 업무가 덜 실린다. 쪽이 차는지는 위에서 본다.
          if (r[0].rows < Math.min(n, note ? 1 : k === "month" && off > 1 ? 7 : 9)) problems.push(`${k} ${name}: 1쪽에 ${r[0].rows}줄뿐`);
          const done = going ? await p2.locator(".wl-main tbody tr td:last-child").evaluateAll((xs) => xs.filter((x) => !x.textContent.startsWith("진행 중")).length) : 0;
          if (done) problems.push(`${k} ${name}: 결과 칸에 「진행 중」이 없는 줄 ${done}개`);
        }
        problems.push(...log2.errors.map((x) => `콘솔 오류: ${x}`));
      } finally { await p2.close(); }
    }
  });
}

/** 요약 글을 칸마다 가장 길게 채워도(digest.ts MAX) 인쇄한 쪽이 A4 를 넘지 않는다: 어느 한 칸이 다른 칸의 자리를 먹지 않는지 연간·월간을 실제 높이로 잰다. */
async function briefFull(page, log, vp) {
  await step(`업무 보고 · ${vp.name} · 가장 길게 채운 요약 글도 쪽을 넘지 않음`, page, log, async (problems) => {
    const day = new Date(Date.now() + 9 * 3600e3).toISOString().slice(0, 10), at = `${day}T01:00:00.000Z`, long = (n) => "가나다라 마바사 ".repeat(40).slice(0, n - 1) + "끝";
    const areas = ["자금·지급", "회계·증빙", "세무·신고", "인사·급여·복리", "구매·조달", "경영 보고·분석", "내부통제·개선", "기타"], types = ["세금계산서 발행", "부가세", "급여", "채용", "은행 대출", "구매 견적", "지원금", "연말정산", "회의", "지급"], why = ["대표 지시", "다른 부서 요청", "스스로"];
    const entries = Array.from({ length: 160 }, (_, i) => ({ id: `g${i}`, date: day, kind: ["정기", "이슈", "개선"][i % 3], area: areas[i % 8], text: `${types[i % 10]} ${i} ${long(60)}`, qty: [], createdAt: at, updatedAt: at, detail: { trigger: why[i % 3] } }));
    const brief = (kind, start) => ({ kind, start, at, sum: [long(90), long(90), long(90)], topics: Array.from({ length: 14 }, (_, i) => ({ name: `${long(20)}${i}`, title: long(44), what: long(260), mean: long(130), ids: entries.filter((_e, j) => j % 14 === i).map((e) => e.id) })), areas: Object.fromEntries(areas.map((a) => [a, long(60)])), steps: Array.from({ length: 16 }, (_, i) => ({ id: `g${i}`, text: long(60) })), open: Array.from({ length: 10 }, (_, i) => ({ id: `g${i}`, what: long(50), left: long(60) })) });
    const data = { version: 1, entries, cases: [], todos: [], reports: [] }, briefs = [brief("year", `${day.slice(0, 4)}-01-01`), brief("month", `${day.slice(0, 7)}-01`)];
    for (const [kind, n] of [["year", 3], ["month", 2]]) {
      const p2 = await page.context().newPage(), log2 = { errors: [], unknownApi: [], worklogPosts: [] };
      try {
        await fakeApi(p2, { latest: makeLatest(), extension: false, inbox: { ...INBOX, items: [], briefs }, log: log2 });
        await p2.route("**/api/worklog", (r) => (r.request().method() === "GET" ? r.fulfill({ status: 200, contentType: "application/json", body: JSON.stringify({ status: 200, data, generation: "1" }) }) : r.fallback()));
        await p2.goto(new URL("/#log/report", page.url()).href); await p2.locator(`[data-rk="${kind}"]`).click(); await p2.waitForTimeout(800);
        if (!(await p2.locator(".wl-doc").count())) await p2.locator('[data-ract="new"]').first().click(); await p2.waitForTimeout(500);
        await p2.emulateMedia({ media: "print" }); await p2.setViewportSize({ width: 688, height: 1016 }); await p2.waitForTimeout(200);
        const pages = await p2.evaluate(() => [...document.querySelectorAll(".wl-doc .wl-pg")].map((x) => { const full = x.getBoundingClientRect().height; x.style.minHeight = "0"; const own = x.getBoundingClientRect().height; x.style.minHeight = ""; return { full: Math.round(full), own: Math.round(own), ai: x.querySelectorAll(".wl-ai").length }; }));
        if (pages.length !== n || pages.some((x) => x.own > 1013 || x.full > 1014 || !x.ai)) problems.push(`${kind === "year" ? "연간" : "월간"} 쪽 높이(A4 1013): ${JSON.stringify(pages)}`);
        problems.push(...log2.errors.map((x) => `콘솔 오류: ${x}`));
      } finally { await p2.close(); }
    }
  });
}

/** 요약 글 초안(사용자 2026-12-28 「앞으로도 네가 정리한 식으로 매년」): 노란 초안이 보이고, 고치고 일지를 넣고 뺀 것이 저장되고, 확인한 뒤에만 확정본에 들어간다. */
async function briefDigest(page, log, vp) {
  await step(`업무 보고 · ${vp.name} · 요약 글 초안 확인·고치기`, page, log, async (problems) => {
    const day = new Date(Date.now() + 9 * 3600e3).toISOString().slice(0, 10), at = `${day}T01:00:00.000Z`, start = `${day.slice(0, 4)}-01-01`, p2 = await page.context().newPage(), log2 = { errors: [], unknownApi: [], worklogPosts: [] };
    try {
      const entries = Array.from({ length: 12 }, (_, i) => ({ id: `g${i}`, date: day, kind: "정기", area: "총무", text: `${i < 6 ? "바람개비 지원금 서류" : "구름은행 회신"} ${i + 1}`, qty: [], createdAt: at, updatedAt: at }));
      const brief = { kind: "year", start, at, sum: ["초안 요약 문장"], topics: [{ name: "바람개비", title: "바람개비 지원금을 맡음", what: "서류를 모아 냈다.", mean: "부담을 덜었다.", ids: ["g0", "g1", "g2"] }, { name: "은행", ids: ["g6"] }], areas: { 총무: "지원금과 은행" }, steps: [{ id: "g3", text: "서류 이름을 하나로 정함" }], open: [{ id: "g6", what: "은행 회신", left: "답 기다림" }] };
      await fakeApi(p2, { latest: makeLatest(), extension: false, inbox: { ...INBOX, items: [], briefs: [brief] }, log: log2 });
      const data = { version: 1, entries, cases: [], todos: [], reports: [] }, last = () => { const j = JSON.parse(log2.worklogPosts.at(-1) ?? "{}"); return (j.data ?? j).reports?.at(-1) ?? {}; };
      await p2.route("**/api/worklog", (r) => (r.request().method() === "GET" ? r.fulfill({ status: 200, contentType: "application/json", body: JSON.stringify({ status: 200, data, generation: "1" }) }) : r.fallback()));
      await p2.goto(new URL("/#log/report", page.url()).href); await p2.locator('[data-rk="year"]').click(); await p2.waitForTimeout(800);
      if (!(await p2.locator(".wl-doc").count())) await p2.locator('[data-ract="new"]').first().click(); await p2.waitForTimeout(500);
      const doc = p2.locator(".report-doc.wl-paper .wl-doc").first(), text = () => doc.innerText();
      if (!(await p2.locator(".wl-doc .wl-ai").count()) || !/바람개비 지원금을 맡음/.test(await text())) problems.push("초안 글이 노랗게 보이지 않음");
      await p2.locator('[data-ract="confirm"]').click(); if (!/요약 글을 아직 확인하지 않아/.test(await p2.locator("#wl-modal").innerText())) problems.push("확인 전 확정에 알림이 없음");
      await p2.locator('#wl-modal button[value="cancel"]').click();
      await p2.locator('[data-dg="edit"]').click();
      // 글을 고치고 바로 다음 단추를 눌러도 둘 다 된다
      await p2.locator('[name="t.0.title"]').fill("고친 제목"); await p2.locator('details[data-fold="글t.0"] > summary').click(); await p2.waitForTimeout(400);
      if (!/고친 제목/.test(await text()) || last().digest?.topics[0].title !== "고친 제목") problems.push("고친 제목이 문서나 저장에 없음");
      // 주제 이름을 고치면 연간 업무 고르는 칸의 「주요 과제」 이름도 함께 바뀌고, 펼쳐 둔 칸은 그대로다
      await p2.locator(".rv-picks > summary").click(); await p2.locator('[name="t.0.name"]').fill("새 바람개비"); await p2.locator('[name="t.0.title"]').focus(); await p2.waitForTimeout(400);
      if (!(await p2.locator(".rv-picks li", { hasText: "주요 과제 「새 바람개비」에 들어감" }).count()) || !(await p2.locator(".rv-picks").evaluate((x) => x.open))) problems.push("요약 글을 고친 뒤 고르는 칸이 옛 이름이거나 접힘");
      await p2.locator('[name="t.0.name"]').fill("바람개비"); await p2.locator('[name="t.0.title"]').focus(); await p2.locator(".rv-picks > summary").click(); await p2.waitForTimeout(400);
      if (await p2.locator(".rv-picks").evaluate((x) => x.open)) problems.push("고친 뒤 바로 누른 고르는 칸이 접히지 않음");
      if (!(await p2.locator('details[data-fold="글t.0"]').evaluate((x) => x.open))) problems.push("글을 고친 뒤 누른 것이 먹지 않음");
      await p2.locator('[name="q.t.0"]').fill("구름은행"); await p2.locator('[data-dgr="t.0"] [data-dg="in"]').first().click(); await p2.waitForTimeout(500);
      const ids = last().digest?.topics.map((x) => x.ids.length); if (JSON.stringify(ids) !== "[9,0]") problems.push(`모두 넣기 뒤 ${JSON.stringify(ids)}`);
      if (await p2.locator('[name="q.t.0"]').inputValue() !== "구름은행") problems.push("찾던 말이 지워짐");
      await p2.locator('[data-dg="add"]').click(); await p2.waitForTimeout(400); await p2.locator('[name="t.2.name"]').fill("새 묶음"); await p2.locator('[name="t.2.name"]').press("Tab"); await p2.waitForTimeout(300);
      await p2.locator('[data-dg="up"][data-at="t.2"]').click(); await p2.waitForTimeout(400);
      if (last().digest?.topics.map((x) => x.name).join() !== "바람개비,새 묶음,은행") problems.push(`차례 ${last().digest?.topics.map((x) => x.name).join()}`);
      // 요약 문장 셋은 서로 섞이지 않고, 비운 절차 뒤의 단추는 그 줄에만 듣는다
      for (const i of [1, 2]) { await p2.locator(`[name="sum.${i}"]`).fill(`문장 ${i}`); } await p2.locator('[name="sum.2"]').press("Tab"); await p2.waitForTimeout(300);
      await p2.locator('[name="q.s"]').fill("구름은행"); await p2.locator('[data-dgr="s"] [data-dg="in"]').first().click(); await p2.waitForTimeout(400);
      await p2.locator('[data-dgr="s"] [data-dg="in"]').first().click(); await p2.waitForTimeout(400);
      if (last().digest?.sum.join() !== "초안 요약 문장,문장 1,문장 2") problems.push(`요약 문장 ${last().digest?.sum.join()}`);
      const steps = last().digest?.steps.map((x) => x.id) ?? [];
      await p2.locator('[name="s.0.text"]').fill(""); await p2.locator('[data-dg="del"][data-at="s.1"]').click(); await p2.waitForTimeout(400);
      if (steps.length !== 3 || last().digest?.steps.map((x) => x.id).join() !== steps[2]) problems.push(`비운 줄 뒤 지우기: ${steps} → ${last().digest?.steps.map((x) => x.id)}`);
      // 저장하는 사이 새로 친 찾는 말이 옛말로 돌아가지 않는다
      let slow; const hold = async (r) => { if (r.request().method() !== "GET") await new Promise((ok) => { slow = ok; }); return r.fallback(); }; await p2.route("**/api/worklog", hold);
      await p2.locator('[name="q.s"]').fill("구름은행");
      await p2.locator('[data-dgr="s"] [data-dg="in"]').first().click(); await p2.waitForTimeout(200); await p2.locator('[name="q.s"]').fill("바람개비"); slow?.(); await p2.waitForTimeout(500);
      if (await p2.locator('[name="q.s"]').inputValue() !== "바람개비" || !/바람개비/.test(await p2.locator('[data-dgr="s"]').innerText())) problems.push("저장하는 사이 친 찾는 말이 옛말로 돌아감");
      await p2.locator('[data-dg="del"][data-at="s.1"]').click(); await p2.waitForTimeout(100); slow?.(); await p2.waitForTimeout(400); await p2.unroute("**/api/worklog", hold);
      // 칸을 고친 뒤 바로 인쇄해도 쪽이 채워진다
      await p2.locator('[name="t.0.mean"]').fill("뜻을 고침"); await p2.locator('[name="t.0.mean"]').press("Tab"); await p2.waitForTimeout(300);
      if (await p2.locator(".wl-doc .wl-part[data-rows]").evaluateAll((xs) => xs.some((x) => x.style.flexGrow !== x.dataset.rows))) problems.push("고친 뒤 쪽을 채우는 값이 빠짐");
      const out = await p2.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth); if (out > 1) problems.push(`화면이 옆으로 ${out}px 넘침`);
      await p2.screenshot({ path: `${OUT}wl_digest_${vp.name}.png`, fullPage: true });
      await p2.locator(".report-edits").screenshot({ path: `${OUT}wl_digest_form_${vp.name}.png` });
      await p2.locator('[data-dg="edit"]').click(); await p2.locator('[data-dg="ok"]').click(); await p2.waitForTimeout(500);
      if (await p2.locator(".wl-doc .wl-ai").count()) problems.push("확인했는데 노란 표시가 남음");
      await p2.locator('[data-ract="confirm"]').click(); await p2.locator('#wl-modal button[value="ok"]').click(); await p2.waitForTimeout(500);
      if (!/고친 제목/.test(await text()) || !last().confirmed?.html.includes("고친 제목")) problems.push("확인한 글이 확정본에 없음");
      if (await p2.locator(".wl-dgbar").count()) problems.push("확정본에 고치는 줄이 보임");
      problems.push(...log2.errors.map((x) => `콘솔 오류: ${x}`));
    } finally { await p2.close(); }
  });
}

/** 업무 기록이 없는 평일(사용자 2026-12-28): 「오늘」에서 사유를 누르면 그 줄이 사라지고, 「한 주」에서 고치고 지울 수 있다. 메일·드라이브 초안을 못 읽었으면 묻지 않는다. */
async function dayOffs(page, log, vp) {
  await step(`업무일지 · ${vp.name} · 업무 기록이 없는 평일`, page, log, async (problems) => {
    const p2 = await page.context().newPage(), log2 = { errors: [], unknownApi: [], worklogPosts: [] };
    try {
      await fakeApi(p2, { latest: makeLatest(), extension: false, inbox: { ...INBOX, items: [] }, log: log2 });
      const data = { version: 1, entries: [], cases: [], todos: [], reports: [] }, last = () => { const j = JSON.parse(log2.worklogPosts.at(-1) ?? "{}"); return (j.data ?? j).dayOff ?? {}; };
      await p2.route("**/api/worklog", (r) => (r.request().method() === "GET" ? r.fulfill({ status: 200, contentType: "application/json", body: JSON.stringify({ status: 200, data, generation: "1" }) }) : r.fallback()));
      await p2.goto(new URL("/#log/write", page.url()).href);
      const li = p2.locator(".wl-blank > li"); await li.first().waitFor({ timeout: 8000 }).catch(() => {});
      const n = await li.count(); if (n < 2) { problems.push(`물을 날이 ${n}일`); return; }
      await p2.screenshot({ path: `${OUT}wl_dayoff_${vp.name}.png` });
      const out = await li.first().evaluate((x) => x.scrollWidth - x.clientWidth); if (out > 1) problems.push(`줄이 ${out}px 넘침`);
      const day = await li.first().locator("[data-dayoff]").first().getAttribute("data-dayoff"), etc = await li.nth(1).locator("[data-dayoff]").first().getAttribute("data-dayoff");
      await li.first().locator('[data-why="연차"]').click(); await p2.waitForTimeout(500);
      if (last()[day]?.why !== "연차" || (await li.count()) !== n - 1) problems.push(`연차를 눌렀는데 ${JSON.stringify(last())}`);
      await p2.locator(`[data-dayoff="${etc}"][data-why="기타"]`).click(); await p2.locator("dialog[open] [name=note]").fill("검사용 사유");
      if (process.env.E2E_SHOTS) await p2.screenshot({ path: `${OUT}wl_dayoff_etc_${vp.name}.png` });
      await p2.locator('dialog[open] button[value="ok"]').first().click(); await p2.waitForTimeout(500);
      if (last()[etc]?.note !== "검사용 사유") problems.push(`기타 ${JSON.stringify(last()[etc])}`);
      await p2.evaluate(() => { location.hash = "#log/week"; }); await p2.locator(".wl-week").waitFor();
      const edit = p2.locator(`[data-dayoffedit="${day}"]`); for (let i = 0; i < 5 && !(await edit.count()); i++) { await p2.locator('[data-wkmove="-1"]').click(); await p2.waitForTimeout(200); }
      if (process.env.E2E_SHOTS) await p2.screenshot({ path: `${OUT}wl_dayoff_week_${vp.name}.png` });
      await edit.click(); if (await p2.locator("dialog[open] [name=note]").isVisible()) problems.push("연차인데 「기타」에 적는 칸이 보임");
      await p2.locator("dialog[open] [name=why]").selectOption("반차"); await p2.locator('dialog[open] button[value="ok"]').first().click(); await p2.waitForTimeout(500);
      if (last()[day]?.why !== "반차") problems.push(`고친 사유 ${JSON.stringify(last()[day])}`);
      await edit.click(); await p2.locator("dialog[open] button[name=del]").click(); await p2.waitForTimeout(500);
      if (last()[day]?.why !== "") problems.push(`지운 사유 ${JSON.stringify(last()[day])}`);
      await p2.route("**/api/worklog-inbox", (r) => r.fulfill({ status: 500, body: "" })); await p2.goto("about:blank");
      await p2.goto(new URL("/#log/write", page.url()).href); await p2.locator("#wl-log-add").waitFor(); await p2.waitForTimeout(1200);
      if (await li.count()) problems.push("메일·드라이브 초안을 못 읽었는데 사유를 물음");
      problems.push(...log2.errors.filter((x) => !/500/.test(x)).map((x) => `콘솔 오류: ${x}`));
    } finally { await p2.close(); }
  });
}

/** 확정한 보고가 많을 때(주간 20건, 맨 앞 주는 두 판): 기간 칸으로 옛 보고를 골라도 목록에서 지금 보는 줄이 보이고, 좁은 화면에서도 판 번호가 잘리지 않는다. */
async function doneMany(page, log, vp) {
  await step(`업무 보고 · ${vp.name} · 확정한 보고 20건`, page, log, async (problems) => {
    const p2 = await page.context().newPage(), log2 = { errors: [], unknownApi: [], worklogPosts: [] };
    try {
      await fakeApi(p2, { latest: makeLatest(), extension: false, log: log2 });
      const iso = (n) => new Date(Date.UTC(2026, 6, 6 + n)).toISOString().slice(0, 10);   // 2026-07-06 월요일부터
      const one = (i, version = 1) => ({ id: `r${i}-${version}`, kind: "week", start: iso(i * 7), end: iso(i * 7 + 6), version, items: [], edits: {}, generatedAt: `${iso(i * 7 + 6)}T01:00:00.000Z`, updatedAt: `${iso(i * 7 + 6)}T01:00:00.000Z`,
        confirmed: { at: `${iso(i * 7 + 6)}T01:00:00.000Z`, items: [], html: "<p>검사용 확정본</p>" } });
      const data = { version: 1, entries: [], cases: [], todos: [], reports: [...Array.from({ length: 20 }, (_, i) => one(i)), one(0, 2)] };
      await p2.route("**/api/worklog", (r) => (r.request().method() === "GET" ? r.fulfill({ status: 200, contentType: "application/json", body: JSON.stringify({ status: 200, data, generation: "1" }) }) : r.fallback()));
      await p2.goto(new URL("/#log/report", page.url()).href); await p2.locator('[data-rk="week"]').waitFor(); await p2.waitForTimeout(800);
      await p2.locator('[data-rk="week"]').click(); await p2.locator(".wl-done > summary").click();
      const pick = p2.locator("#wl-rper");
      const old = await pick.locator("option").evaluateAll((xs) => xs.at(-1).value);
      await pick.selectOption(old); await p2.waitForTimeout(400);
      const cur = p2.locator('.wl-done a[aria-current="page"]');
      if (await cur.count() !== 1 || !(await cur.isVisible())) { problems.push("옛 보고를 고르면 목록에 지금 보는 줄이 안 보임"); return; }
      const cut = await p2.locator(".wl-done .rn-t", { hasText: "2판" }).evaluateAll((xs) => xs.filter((x) => {
        const r = document.createRange(), t = x.firstChild; r.setStart(t, 0); r.setEnd(t, 2); return r.getBoundingClientRect().right > x.getBoundingClientRect().right; }).length);
      if (cut) problems.push("판 번호가 잘림");
      await cur.scrollIntoViewIfNeeded(); await p2.screenshot({ path: `${OUT}wl_done_many_${vp.name}.png` });
      problems.push(...log2.errors.map((x) => `콘솔 오류: ${x}`));
    } finally { await p2.close(); }
  });
}

/** 인쇄 글씨 9pt(12px) 아래 없음(STANDARD 5절, 2026-12-17): 인쇄 매체·A4 본문 너비로 종이마다 실제 그려진 글자 크기를 잰다.
 *  CSS 글을 읽는 검사(styles.standard.test)가 못 보는 em·%·상속·미디어 조건과, 비율로 줄어드는 그림(SVG) 글자까지 본다. */
async function printSizes(page, log, vp) {
  for (const [hash, sel] of [["#report/week", "#report .kdoc"], ["#report/month", "#report .kdoc"], ["#report/year", "#report .kdoc"], ["#report/team", "#report .kdoc"], ["#mgmt/week", "#mgmt .kdoc"], ["#log/report", ".wl-doc"]]) await step(`인쇄 글씨 9pt 이상 · ${hash}`, page, log, async (problems) => {
    await page.evaluate((h) => { location.hash = h; }, hash); await page.waitForTimeout(500);
    // 업무 보고는 초안이 있어야 종이가 나온다(검사 자료엔 없음): 초안을 만든다.
    if (hash === "#log/report" && !(await page.locator(".wl-doc").count())) { await page.locator('[data-ract="new"]').first().click().catch(() => {}); await page.waitForTimeout(800); }
    await page.emulateMedia({ media: "print" }); await page.setViewportSize({ width: 718, height: 1000 });
    try {
      const r = await page.evaluate((sel) => {
        const doc = document.querySelector(sel);
        if (!doc) return { none: true, small: [] };
        const small = [];
        for (const e of doc.querySelectorAll("*")) {
          if (![...e.childNodes].some((c) => c.nodeType === 3 && c.textContent.trim())) continue;
          const cs = getComputedStyle(e);
          if (cs.display === "none" || cs.visibility === "hidden" || e.closest(".no-print, title, script, style")) continue;
          let px = parseFloat(cs.fontSize);
          const svg = e.closest("svg");
          if (svg && svg.viewBox.baseVal && svg.viewBox.baseVal.width) px *= svg.getBoundingClientRect().width / svg.viewBox.baseVal.width;
          if (px < 11.9) small.push(`${e.tagName.toLowerCase()}.${[...e.classList].join(".")} ${px.toFixed(1)}px 「${e.textContent.trim().slice(0, 12)}」`);
        }
        return { none: false, small };
      }, sel);
      if (r.none) problems.push(`${sel} 종이가 없음`);
      problems.push(...[...new Set(r.small)].slice(0, 8).map((x) => `인쇄 글씨가 9pt 아래: ${x}`));
    } finally { await page.emulateMedia({ media: "screen" }); await page.setViewportSize({ width: vp.width, height: vp.height }); }
  });
}

/** 경영관리 보고 근거 목차·고른 것만 인쇄(사용자 2026-12-17, 시안 A): 목차 = 근거 묶음 전부, 이동, 고르기, 인쇄 때 설명·목차는 안 나오고 고른 것만. */
/** 휴대폰: 계산 방법이 딸린 표는 옆으로 밀지 않아도 보이고, 합계 줄만 굵다(칸이 셋으로 줄며 풀렸던 것, 2026-12-28). */
async function mgmtHow(page, log, vp) {
  await step(`경영관리 주간 · ${vp.name} · 계산 방법이 화면 너비 안에`, page, log, async (problems) => {
    await page.evaluate(() => { location.hash = "#mgmt/week"; }); await page.waitForTimeout(400);
    // 가짜 자료에는 계산 방법이 딸린 줄이 없어, 쌓는 표에 같은 모양의 줄을 넣어 잰다(표를 쌓을지는 mgmtBasis.test.ts 가 본다).
    const n = await page.evaluate(() => {
      const row = [...document.querySelectorAll("#mgmt .mg-basis table.grid.stack > tbody > tr")].find((x) => x.getClientRects().length);
      row?.insertAdjacentHTML("afterend", `<tr class="mg-how"><td colspan="4"><table class="how-t"><tbody><tr><th>사전견적으로 낸 예산</th><td class="n">10,000,000원</td><td>사전견적 13,000,000원 × 원가율 72.6% = 회사 전체 완료된 프로젝트의 장부 원가 ÷ 장부 매출</td></tr><tr class="sum"><th>= 예산</th><td class="n">10,000,000원</td><td>둘 중 큰 금액</td></tr></tbody></table></td></tr>`);
      const xs = [...document.querySelectorAll("#mgmt .mg-how")].filter((x) => x.getClientRects().length);
      return { all: xs.length, wide: xs.filter((x) => x.closest(".grid").getBoundingClientRect().right > document.documentElement.clientWidth + 1).length, bold: xs.flatMap((x) => [...x.querySelectorAll(".how-t tr:not(.sum) > td")]).filter((x) => +getComputedStyle(x).fontWeight >= 600).length }; });
    if (!n.all) problems.push("계산 방법 줄이 없음");
    if (n.wide) problems.push(`화면보다 넓은 계산 방법 표 ${n.wide}개`);
    if (n.bold) problems.push(`합계가 아닌데 굵은 칸 ${n.bold}개`);
  });
}

async function mgmtPick(page, log, vp) {
  await step(`경영관리 주간 · ${vp.name} · 근거 목차·고른 것만 인쇄`, page, log, async (problems) => {
    await page.evaluate(() => { location.hash = "#mgmt/week"; }); await page.waitForTimeout(400);
    const n = await page.evaluate(() => ({ toc: document.querySelectorAll("#mgmt .mg-toc .mg-toc-row").length, sec: document.querySelectorAll("#mgmt .mg-basis").length,
      say: document.querySelectorAll("#mgmt .mg-basis > .sub-item > aside.mg-say.no-print").length, rowBox: document.querySelectorAll("#mgmt tr[data-pick] input.mg-rowpick").length, rows: document.querySelectorAll("#mgmt tr[data-pick]").length }));
    if (!n.sec || n.toc !== n.sec) problems.push(`목차 줄 ${n.toc} ≠ 근거 묶음 ${n.sec}`);
    if (n.say !== n.sec) problems.push(`설명 상자 ${n.say} ≠ 근거 묶음 ${n.sec}`);
    if (!n.rows || n.rowBox !== n.rows) problems.push(`줄 고르기 칸 ${n.rowBox} ≠ 고를 수 있는 줄 ${n.rows}`);
    // 목차에서 누르면 그 묶음이 보이는 자리로(주소는 그대로)
    const before = await page.evaluate(() => location.hash);
    await page.locator("#mgmt .mg-go[data-go='mgb-w-budget']").click(); await page.waitForTimeout(200);
    const at = await page.evaluate(() => { const r = document.querySelector("#mgb-w-budget")?.getBoundingClientRect(); return { top: r?.top ?? -1, h: innerHeight, hash: location.hash }; });
    if (at.top < 0 || at.top > at.h * 0.6) problems.push(`목차 「프로젝트 남은 예산」을 눌러도 그 자리가 안 보임(top ${Math.round(at.top)})`);
    if (at.hash !== before) problems.push(`목차 이동이 주소를 바꿈: ${at.hash}`);
    // 고르기: 금요일 출금 묶음 전체 + 매출채권은 첫 줄만
    await page.locator("#mgmt .mg-toc input.mg-pick[data-basis='w-pay']").check();
    const arRow = page.locator("#mgb-w-ar tr[data-pick] input.mg-rowpick").first();
    if (await arRow.count()) await arRow.check();
    const btn = await page.evaluate(() => { const b = document.querySelector("#mgmt-print-pick"); return { dis: b?.disabled, n: b?.textContent }; });
    if (btn.dis !== false) problems.push(`「고른 N개 인쇄」 단추가 켜지지 않음(${JSON.stringify(btn)})`);
    // 인쇄 창이 떠 있는 동안의 모습은 print() 안에서 잰다(진짜 브라우저는 print 가 창이 닫힐 때까지 멈춤).
    // 미리보기는 beforeprint 를 또 보낼 수 있다(PDF 저장 등): 요약은 한 번만, 문서 정보 표 바로 아래.
    await page.emulateMedia({ media: "print" });
    await page.evaluate(() => {
      window.print = () => {
        dispatchEvent(new Event("beforeprint"));
        dispatchEvent(new Event("beforeprint"));
        const shown = (el) => !!el && el.getClientRects().length > 0;
        const q = (s) => document.querySelector(s);
        const sums = document.querySelectorAll("#mgmt .mg-picksum");
        window.__pr = { sumN: sums.length, sumAfter: sums[0]?.parentElement?.previousElementSibling?.className ?? "",
          sum: shown(sums[0]), say: [...document.querySelectorAll("#mgmt .mg-say")].some(shown), toc: shown(q("#mgmt .mg-toc")),
          pay: shown(q("#mgb-w-pay")), sales: shown(q("#mgb-w-sales")), gist: shown(q("#mgmt .gist-sec")),
          arShown: [...document.querySelectorAll("#mgb-w-ar tr[data-pick]")].filter(shown).length, box: [...document.querySelectorAll("#mgmt .mg-rowpick")].some(shown) };
      };
    });
    await page.evaluate(() => document.querySelector("#mgmt-print-pick")?.click());   // 인쇄 매체에선 단추가 숨으므로 직접 누름
    const pr = await page.evaluate(() => window.__pr);
    await page.emulateMedia({ media: "screen" });
    if (!pr) problems.push("「고른 N개 인쇄」가 인쇄를 부르지 않음");
    else {
      if (pr.sumN !== 1) problems.push(`「고른 근거 요약」이 ${pr.sumN}번 들어감(beforeprint 두 번)`);
      if (!/kdoc-info/.test(pr.sumAfter)) problems.push(`「고른 근거 요약」이 문서 정보 표 아래가 아님(앞: ${pr.sumAfter})`);
      if (!pr.sum) problems.push("고른 것만 인쇄에 「고른 근거 요약」이 없음");
      if (pr.say || pr.toc || pr.box) problems.push(`인쇄에 화면 전용(설명 ${pr.say}·목차 ${pr.toc}·고르기 칸 ${pr.box})이 나옴`);
      if (!pr.pay || pr.sales || pr.gist) problems.push(`고른 것만 인쇄가 고른 묶음만이 아님(출금 ${pr.pay}·매출 ${pr.sales}·보고 요약 ${pr.gist})`);
      if (await arRow.count() && pr.arShown !== 1) problems.push(`매출채권 줄 하나만 골랐는데 인쇄 줄 ${pr.arShown}`);
    }
    // afterprint 가 오지 않는 브라우저도 있다: 인쇄 창이 닫히면(print 가 돌아오면) 스스로 되돌린다.
    await page.waitForTimeout(50);
    if (await page.locator("#mgmt .mg-picksum").count()) problems.push("인쇄 창이 닫힌 뒤에도 「고른 근거 요약」이 남음(afterprint 없이)");
    if (await page.evaluate(() => document.querySelector("#mgmt .report-doc")?.dataset.print ?? "")) problems.push("인쇄 창이 닫힌 뒤에도 고른 것만 인쇄 상태가 남음(다음 Ctrl+P 가 고른 것만 찍음)");
    await page.evaluate(() => { document.querySelector("[data-pickall='0']")?.click(); });
  });
}

/** 대표 보고 「고친 곳」(승인 시안 2026-12-27): 고치면 보고 옆 칸 표에 모이고, 누르면 보고서의 그 줄이 노랗게 화면 안에 보이고, 되돌리기가 됨. */
async function editsSide(page, log, vp) {
  await step(`대표 보고 · ${vp.name} · 옆 칸 「고친 곳」`, page, log, async (problems) => {
    // 고치는 중에는 근거가 달린 금액을 눌러도 근거 서랍이 아니라 고치는 창이 열린다(2026-12-27 찾은 오류).
    await page.evaluate(() => { location.hash = "#report/week"; }); await page.waitForTimeout(300);
    await page.click("#report-edit"); await page.waitForTimeout(150);
    const link = page.locator('#report .report-doc tr[data-edit] a[href^="#own/"]:visible').first();
    if (!(await link.count())) problems.push("주간 보고에 근거가 달린 고칠 줄이 없음");
    else { await link.click(); await page.waitForTimeout(200); if (!(await page.locator("#ed-dialog[open]").count())) problems.push("고치는 중 금액을 누르면 고치는 창이 안 열림"); await page.evaluate(() => document.querySelector("#ed-dialog")?.close()); }
    await page.click("#report-edit");
    await page.evaluate(() => { location.hash = "#report/year"; }); await page.waitForTimeout(300);
    await page.click("#report-edit"); await page.waitForTimeout(150);
    const row = page.locator("#report .report-doc tr[data-edit] td:last-child").first();
    if (!(await row.count())) { problems.push("연간 보고에 고칠 수 있는 줄이 없음"); return; }
    await row.click(); await page.waitForSelector("#ed-dialog[open]");
    const amt = page.locator("#ed-dialog input[name=planRevenue]");
    await amt.fill(String(Number((await amt.inputValue()).replace(/\D/g, "") || 0) + 1000));
    await page.click("#ed-dialog button[value=save]"); await page.waitForTimeout(300);
    await page.click("#report-edit"); await page.waitForTimeout(150);
    const btn = page.locator("#report [data-edits-open]");
    if (!(await btn.isVisible())) { problems.push("위 줄에 「고친 곳」 단추가 없음"); return; }
    await btn.click(); await page.waitForTimeout(150);
    const see = () => page.evaluate(() => {
      const inView = (el) => { const r = el?.getBoundingClientRect(); return !!r && r.height > 0 && r.top >= -1 && r.bottom <= innerHeight + 1 && r.left >= -1 && r.right <= document.documentElement.clientWidth + 1; };
      const box = document.querySelector("#report-side #report-edits"), on = document.querySelectorAll("#report .report-doc .ed-on");
      return { title: inView(box?.querySelector("h2")), rows: box?.querySelectorAll("[data-undo]").length ?? 0, wide: box ? box.scrollWidth - box.clientWidth : -1, on: on.length, onView: inView(on[0]), pressed: box?.querySelectorAll('[aria-pressed="true"]').length ?? 0, doc: document.scrollingElement.scrollHeight - innerHeight };
    });
    const a = await see();
    if (!a.title || a.rows !== 1 || a.wide > 1 || a.on) problems.push(`옆 칸 「고친 곳」이 보이지 않거나 넘침: ${JSON.stringify(a)}`);
    if (vp.name !== "phone" && a.doc > 2) problems.push(`쪽 전체가 ${a.doc}px 구름`);
    await page.click("#report-edits [data-ed-go]"); await page.waitForTimeout(200);
    const b = await see();
    if (b.on !== 1 || !b.onView || b.pressed !== 1) problems.push(`누른 줄이 보고서에 노랗게 보이지 않음: ${JSON.stringify(b)}`);
    await page.click("#report-edits [data-undo]"); await page.waitForTimeout(300);
    const c = await see();
    if (c.rows || c.on || (await page.locator("#report [data-edits-open]").count())) problems.push(`되돌린 뒤에도 고친 곳이 남음: ${JSON.stringify(c)}`);
  });
}

/** 메뉴·기능 이동(2026-12-02 승인 제안): 할 일 → 그 줄, 돌아가기 줄, 고르기 창 바로 열기, 찾기, 숫자 키, 마지막 부분 기억. */
async function navChecks(page, log, vp) {
  const firstSearchResult = () => page.evaluate(() => document.querySelector("#find-list li[data-i]")?.textContent ?? "");
  const closingState = () => page.evaluate(() => ({ hash: location.hash, on: document.querySelector('#page-closing button[data-part][aria-pressed="true"]')?.getAttribute("data-part") }));
  const go = async (h) => { await page.evaluate((x) => { location.hash = x; }, h); await page.waitForTimeout(250); };
  // 할 일 링크는 지난번 본 탭이 아니라 그 숫자가 있는 곳으로(2026-12-17 코덱스 제안서 지적).
  await step(`이동 · ${vp.name} · 할 일 「차이 표 전부」는 지난번 본 탭과 상관없이 그 자리로`, page, log, async (problems) => {
    await go("#closing/credit"); await go("#results/proj");
    await page.locator('#page-results #r-o-proj button[data-span="p"]').click().catch(() => {});
    await go("#today/todo");
    await page.locator('#today-list a:text-is("차이 표 전부")').click(); await page.waitForTimeout(500);
    const g = await page.evaluate(() => { const b = document.querySelector('#r-o-proj button[data-span="d"][aria-pressed="true"]'), c = document.querySelector("#r-gap-rows"); return { hash: location.hash, shown: !!b && visible(b) && !!c && visible(c) }; });
    if (!g.shown) problems.push(`「차이 표 전부」를 누르자 프로젝트별 차이 사유가 안 보임(${g.hash}, 작년 표를 보던 중)`);
    await page.locator('#page-results #r-o-proj button[data-span="d"]').click().catch(() => {});
  });
  // 공용 규칙(2026-12-17): 「마지막 본 탭 기억」은 왼쪽 메뉴·숫자 키로 메뉴를 고를 때만. 쪽 안 링크는 적힌 주소 그대로 연다.
  await step(`이동 · ${vp.name} · 쪽 안 링크는 마지막 본 탭을 되살리지 않고, 메뉴는 되살림`, page, log, async (problems) => {
    await go("#closing/credit"); await go("#today");
    await page.evaluate(() => { const a = document.createElement("a"); a.href = "#closing"; a.id = "e2e-bare"; a.textContent = "결산 링크"; document.querySelector("#page-today .pane:not([hidden])")?.prepend(a); });
    await page.locator("#e2e-bare").click(); await page.waitForTimeout(400);
    const l = await closingState();
    if (l.on === "credit" || l.hash === "#closing/credit") problems.push(`쪽 안 링크 #closing 이 마지막 본 ${l.on} 을 되살림(${l.hash})`);
    await go("#closing/credit"); await go("#today");
    await page.locator('.menu a[data-tab="profit"]:visible').first().click(); await page.waitForTimeout(400);
    const m = await closingState();
    if (m.hash !== "#closing/credit" || m.on !== "credit") problems.push(`위 메뉴 손익·세금이 마지막 본 곳을 못 되살림(${m.hash}, ${m.on})`);
    // 단계 단추로 고른 단계도 기억(주소를 바꾸는 길이 하나)
    await page.locator('#page-closing button[data-part="pay"]').click(); await page.waitForTimeout(300);
    await go("#money/cash");
    await page.locator('.menu a[data-tab="profit"]:visible').first().click(); await page.waitForTimeout(400);
    const k = await page.evaluate(() => document.querySelector('#page-closing button[data-part][aria-pressed="true"]')?.getAttribute("data-part"));
    if (k !== "pay") problems.push(`단계 단추로 고른 납부 단계를 메뉴가 못 되살림(${k})`);
    // 메뉴만 적힌 링크로 본 곳(첫 탭)도 「마지막 본 곳」
    await go("#money/pchg"); await go("#money"); await go("#today");
    await page.locator('.menu a[data-tab="money"]:visible').first().click(); await page.waitForTimeout(400);
    const mh = await page.evaluate(() => location.hash);
    if (mh === "#money/pchg") problems.push(`메뉴만 적힌 주소로 본 뒤에도 메뉴가 그 전 탭(${mh})을 되살림`);
  });
  await step(`이동 · ${vp.name} · 확인할 것 → 서랍 → 점검 그 줄 → 돌아가기`, page, log, async (problems) => {
    await go("#today/todo");
    const link = '.acts a[href^="#own/chk-"]', c = await todayFind(page, page.locator(`#todo-sheet tr.csh-x:has(+ tr.xr ${link}) .cs-b`).first());
    if (!(await c.count())) { problems.push("그 밖의 할 일에 「해당 행 보기」(#own/chk-…)가 없음"); return; }
    await c.click(); await page.waitForTimeout(200);
    const a = page.locator(`#todo-sheet tr.xr ${link}`).filter({ visible: true }).first();
    if (!(await a.count())) { problems.push("줄을 펴도 「해당 행 보기」가 안 보임"); return; }
    await a.click(); await page.waitForTimeout(400);
    const d = await page.evaluate(() => ({ hash: location.hash, open: !!document.querySelector("#proof-drawer.open") }));
    if (d.hash !== "#today/todo") problems.push(`「해당 행 보기」를 누르자 주소가 ${d.hash}로 바뀜(서랍이어야 함)`);
    if (!d.open) { problems.push("「해당 행 보기」를 눌러도 오른쪽 서랍이 안 열림"); return; }
    await page.locator("#proof-drawer .proof-go a").first().click(); await page.waitForTimeout(400);
    const r = await page.evaluate(() => { const t = document.querySelector("tr[data-check].is-target"); const sub = t?.nextElementSibling; return { hash: location.hash, row: !!t && visible(t), open: !!sub?.matches("tr.xr") && visible(sub) && !!sub.querySelector(".chk-b"), back: [...document.querySelectorAll(".backbar")].some((b) => visible(b)) }; });
    if (!r.hash.startsWith("#own/chk-")) problems.push(`주소가 ${r.hash}`);
    if (!r.row) problems.push("강조된 점검 줄이 안 보임");
    if (!r.open) problems.push("점검 줄이 안 펼쳐짐");
    if (!r.back) problems.push("돌아가기 줄이 안 보임");
    const b = page.locator(".backbar a[data-back]").filter({ visible: true }).first();
    if (await b.count()) { await b.click(); await page.waitForTimeout(300); const h = await page.evaluate(() => location.hash); if (h !== "#today/todo") problems.push(`돌아가기 뒤 주소 ${h}`);
      // 할 일 칸 안의 본인 확인표 스크롤 칸이 보이는 글 없이 높이를 차지하면 빈칸(보이는 줄이 있으면 괜찮음)
      const gap = await page.evaluate(() => { const fs = document.querySelector('[data-own="todo"] .fit-scroll'); return fs && !fs.innerText.trim() ? Math.round(fs.getBoundingClientRect().height) : 0; }).catch(() => 0);
      if (gap > 4) problems.push(`돌아온 뒤 할 일 위에 본인 확인표 빈칸 ${gap}px`); }
  });
  await step(`이동 · ${vp.name} · 할 일 [잇기] → 고르기 창`, page, log, async (problems) => {
    await go("#today/todo");
    await page.waitForTimeout(200);
    const f = await todayFind(page, page.locator("#today-list [data-todo-fix]").first());
    if (!(await f.count())) { problems.push(`오늘 할 일에 직접 고칠 건([잇기] 등)이 없음 · 점검 표의 고치기 단추 ${await page.evaluate(() => [...document.querySelectorAll("button[data-fix]")].map((b) => b.dataset.fix).join(","))} · 할 일 ${await page.evaluate(() => document.querySelectorAll("#today-list tbody tr").length)}줄`); return; }
    await f.click(); await page.waitForTimeout(300);
    const open = await page.evaluate(() => { const d = document.querySelector("dialog#fix-dialog[open]"); return !!d && visible(d); });
    if (!open) problems.push("고르기 창이 안 열림");
    await page.keyboard.press("Escape"); await page.waitForTimeout(150);
  });
  // 관리팀 칸 「반려」는 관리팀이 승인한 요청이다(단추 글자, 2026-12-04 사용자). 지급 요청 표에 반려로 보이면 안 된다.
  await step(`이동 · ${vp.name} · 지급 요청 · 관리팀 승인함`, page, log, async (problems) => {
    await go("#money/req");
    await page.locator("#r-o-req .ft-g").selectOption("all");
    await page.waitForTimeout(200);
    const r = await page.evaluate(() => { const sec = document.querySelector("#r-o-req"); return { rej: sec?.textContent?.includes("반려") ?? true, ok: [...(sec?.querySelectorAll("tbody tr") ?? [])].some((tr) => (tr.textContent ?? "").includes("관리팀 승인함 · 대표 승인 전")) }; });
    if (r.rej) problems.push("지급 요청에 「반려」 글자가 보임");
    if (!r.ok) problems.push("관리팀이 승인한 요청이 「관리팀 승인함 · 대표 승인 전」으로 안 보임");
  });
  // 옆 단추 둘(사용자 카드 2026-12-27): 요청 안 올라온 지급 · 매입 증빙 없는 요청. 누르면 그 표가 보이고 줄이 있으며 옆으로 넘치지 않는다.
  await step(`이동 · ${vp.name} · 지급 요청 · 요청 안 올라온 지급과 매입 증빙 없는 요청`, page, log, async (problems) => {
    await go("#money/req");
    for (const [k, id] of [["noreq", "nr"], ["noev", "ne"]]) {
      await page.locator(`#r-o-req button[data-span="${k}"]`).click(); await page.waitForTimeout(200);
      const r = await page.evaluate((id) => ({ rows: [...document.querySelectorAll(`#r-o-req tr[id^="r-${id}-"]`)].filter((x) => x.getClientRects().length).length, none: [...document.querySelectorAll("#r-o-req [data-span-pane] p.meta")].some((x) => x.getClientRects().length && x.textContent.includes("모두 지급 요청이 있습니다")), wide: document.documentElement.scrollWidth > document.documentElement.clientWidth + 1 }), id);
      if (!r.rows && !(k === "noreq" && r.none)) problems.push(`${k} 표에 보이는 줄이 없음`);
      if (r.wide) problems.push(`${k} 표가 화면 옆으로 넘침`);
    }
    await page.locator('#r-o-req button[data-span="req"]').click();
  });
  await step(`이동 · ${vp.name} · Ctrl+K 찾기 「거래처 연결」`, page, log, async (problems) => {
    await go("#money");
    await page.keyboard.press("Control+k");
    const focused = await page.evaluate(() => document.activeElement?.id);
    if (focused !== "find") problems.push(`Ctrl+K 뒤 초점 ${focused}`);
    await page.keyboard.type("거래처 연결"); await page.waitForTimeout(150);
    const first = await firstSearchResult();
    if (!first.includes("거래처 연결")) problems.push(`첫 결과가 「${first}」`);
    await page.keyboard.press("Enter"); await page.waitForTimeout(400);
    const h = await page.evaluate(() => location.hash);
    if (!/^#(own\/chk-|data\/checks)/.test(h)) problems.push(`찾기 뒤 주소 ${h}`);
  });
  await step(`이동 · ${vp.name} · 찾기 「일지 작성」은 팝업`, page, log, async (problems) => {
    await go("#money");
    const before = await page.evaluate(() => location.hash);   // 마지막 본 탭이 붙을 수 있다(#money/cash)
    await page.keyboard.press("Control+k");
    await page.keyboard.type("일지 작성"); await page.waitForTimeout(150);
    const first = await firstSearchResult();
    if (!first.includes("일지 작성")) problems.push(`첫 결과가 「${first}」`);
    await page.keyboard.press("Enter"); await page.waitForTimeout(400);
    const r = await page.evaluate(() => ({ h: location.hash, open: document.getElementById("log-drawer")?.classList.contains("open") ?? false, form: !!document.querySelector("#log-drawer-body #wl-form") }));
    if (r.h !== before) problems.push(`찾기 뒤 주소 ${r.h} (화면 그대로여야 함)`);
    if (!r.open || !r.form) problems.push(`일지 팝업이 안 열림 open=${r.open} form=${r.form}`);
    await page.keyboard.press("Escape"); await page.waitForTimeout(150);
  });
  // 적기 창(2026-12-25 다시 설계): 처음에는 한 일·날짜·결과·프로젝트만, 「보고에 쓸 내용 더 적기」를 펴면 3탭. 저장이 막히면 막힌 칸이 든 곳이 열린다.
  await step(`업무일지 · ${vp.name} · 적기 창`, page, log, async (problems) => {
    await go("#log");
    await page.keyboard.press("Control+k"); await page.keyboard.type("일지 작성"); await page.waitForTimeout(150);
    await page.keyboard.press("Enter"); await page.waitForTimeout(400);
    const f = page.locator("#log-drawer-body #wl-form");
    const look = () => f.evaluate((x) => {
      const vis = (q) => !!x.querySelector(q)?.getClientRects().length;
      return { tabs: [...x.querySelectorAll(".stabs [role=tab]")].map((b) => b.textContent.trim()).join("|"), sel: x.querySelector(".stabs [aria-selected=true]")?.textContent.trim(),
        text: vis("[name=text]"), res: vis("[name=result]"), next: vis("[name=nextWhat]"), save: vis("button.primary[type=submit]"), focus: document.activeElement?.getAttribute("name") };
    });
    const a = await look();
    if (!a.text || !a.res || a.next || !a.save || a.focus !== "text") problems.push(`처음 보이는 것 ${JSON.stringify(a)}`);
    if (a.tabs !== "1. 자세히|2. 다음 할 일|3. 결과 확인") problems.push(`탭 ${a.tabs}`);
    await f.locator("details.wl-deep > summary").click();
    await f.locator("[data-wlgo=next]").click(); await page.waitForTimeout(150);
    const b = await look();
    if (!b.next || b.focus !== "nextWhat") problems.push(`「다음 할 일 적기」 뒤 ${JSON.stringify(b)}`);
    // 접힌 칸에서 막히면 그 칸이 열리고 초점이 간다.
    await f.locator(".stabs [role=tab]", { hasText: "1. 자세히" }).click(); await f.locator("details.wl-more > summary").first().click(); await f.locator("[name=decBy]").fill("대표이사");
    await f.locator("[name=text]").fill("E2E 막힌 칸 확인"); await f.locator("details.wl-deep > summary").click();
    await f.locator("button.primary[type=submit]").click(); await page.waitForTimeout(200);
    const c = await look();
    if (c.sel !== "1. 자세히" || c.focus !== "decBy") problems.push(`막힌 칸 ${JSON.stringify(c)} ${await f.locator("#wl-err").textContent()}`);
    await f.locator("[name=decBy]").fill(""); await f.locator("[name=text]").fill("");
    await page.keyboard.press("Escape"); await page.waitForTimeout(150);
  });
  // 다음 할 일 여러 개(사용자 2026-12-07): 줄을 더해 두 건 적고 저장하면 할 일 두 건이 이 일지에서 올라간다.
  await step(`업무일지 · ${vp.name} · 다음 할 일 여러 개`, page, log, async (problems) => {
    await go("#log");
    await page.keyboard.press("Control+k"); await page.keyboard.type("일지 작성"); await page.waitForTimeout(150);
    await page.keyboard.press("Enter"); await page.waitForTimeout(400);
    const f = page.locator("#log-drawer-body #wl-form");
    await f.locator("[name=text]").fill("E2E 증빙 요청 메일 발송"); await f.locator("details.wl-deep > summary").click();
    await f.locator(".stabs [role=tab]", { hasText: "2. 다음 할 일" }).click();
    await f.locator(".wl-nrow [name=nextWhat]").first().fill("E2E 증빙 수령 확인");
    await f.locator("[data-add=next]").click();
    await f.locator(".wl-nrow").nth(1).locator("[data-duechip=next]").click();
    await f.locator(".wl-nrow [name=nextWhat]").nth(1).fill("E2E 대표 결재 올리기");
    const n = await f.locator(".wl-nrow").count(), cnt = await f.locator("#wl-ncount").textContent();
    if (n !== 2) problems.push(`줄 ${n}개(2개여야 함)`);
    if (!cnt?.includes("2건")) problems.push(`안내 「${cnt}」`);
    const pressed = await f.locator(".wl-nrow").evaluateAll((rs) => rs.map((r) => r.querySelector("[aria-pressed=true]")?.dataset.duechip ?? ""));
    if (pressed.join(",") !== "week,next") problems.push(`기한 단추 눌림 ${pressed}`);
    const before = log.worklogPosts.length;
    await f.locator("button.primary[type=submit]").click(); await page.waitForTimeout(600);
    const body = log.worklogPosts.slice(before).pop() ?? "";
    const todos = body ? JSON.parse(body).data?.todos ?? JSON.parse(body).todos ?? [] : [];
    const mine = todos.filter((x) => x.title.startsWith("E2E "));
    if (mine.length !== 2 || new Set(mine.map((x) => x.fromEntry)).size !== 1) problems.push(`올라간 할 일 ${JSON.stringify(mine.map((x) => [x.title, x.fromEntry, x.fromIdx]))}`);
    // 고치기: 첫 줄을 지우고 새 줄을 더해도 번호가 밀리지 않아 새 줄이 할 일로 올라간다(검토 지적 2026-12-07).
    await page.keyboard.press("Escape"); await page.waitForTimeout(150);
    await go("#log"); await page.locator(`[data-open="${mine[0]?.fromEntry}"]`).first().click(); await page.waitForTimeout(150); await page.locator(`[data-edit="${mine[0]?.fromEntry}"]`).first().click(); await page.waitForTimeout(500);
    const g = page.locator("#log-drawer-body #wl-form");
    if (await g.locator(".wl-nrow").count() !== 2) problems.push(`고치기 창 줄 ${await g.locator(".wl-nrow").count()}개`);
    if (!(await g.locator("details.wl-deep").evaluate((d) => d.open))) await g.locator("details.wl-deep > summary").click();
    await g.locator(".stabs [role=tab]", { hasText: "2. 다음 할 일" }).click();
    await g.locator(".wl-nrow").first().locator("[data-nxdel]").click();
    await g.locator("[data-add=next]").click();
    await g.locator(".wl-nrow [name=nextWhat]").last().fill("E2E 세무사에 전달");
    // 「기한 없음」(사용자 2026-12-24): 한 번에 날짜가 비고, 기한 없는 할 일로 올라간다.
    const none = g.locator(".wl-nrow").last().locator("[data-duechip=none]");
    if (await none.count()) await none.click(); else problems.push("「기한 없음」 단추 없음");
    if (await g.locator(".wl-nrow [name=nextDue]").last().inputValue() !== "") problems.push("「기한 없음」을 눌러도 날짜가 남음");
    // 눌린 단추는 날짜 칸과 늘 맞는다: 날짜를 직접 넣으면 풀리고, 지우면 「기한 없음」.
    const lastRow = g.locator(".wl-nrow").last(), chipOn = () => lastRow.locator("[data-duechip][aria-pressed=true]").evaluateAll((xs) => xs.map((x) => x.dataset.duechip).join());
    const seen = [await chipOn()];
    for (const v of ["2027-01-15", ""]) { await lastRow.locator("[name=nextDue]").fill(v); await lastRow.locator("[name=nextDue]").dispatchEvent("change"); seen.push(await chipOn()); }
    if (seen.join("|") !== "none||none") problems.push(`기한 단추 눌림(누름|날짜 넣음|지움) ${seen.join("|")}`);
    const b2 = log.worklogPosts.length;
    await g.locator("button.primary[type=submit]").click(); await page.waitForTimeout(600);
    const body2 = log.worklogPosts.slice(b2).pop() ?? "";
    const todos2 = body2 ? JSON.parse(body2).data?.todos ?? JSON.parse(body2).todos ?? [] : [];
    const mine2 = todos2.filter((x) => x.title.startsWith("E2E ")).map((x) => `${x.title}#${x.fromIdx ?? 0}`).sort();
    const free = todos2.find((x) => x.title === "E2E 세무사에 전달");
    if (!free || free.due) problems.push(`기한 없는 할 일 ${JSON.stringify(free ?? null)}`);
    if (mine2.join(",") !== "E2E 대표 결재 올리기#1,E2E 세무사에 전달#2,E2E 증빙 수령 확인#0") problems.push(`고친 뒤 할 일 ${mine2}`);
    await page.keyboard.press("Escape"); await page.waitForTimeout(150);
  });
  // 한 줄만 적어도 끝(사용자 2026-12-25): 한 줄 적기 → 줄을 펼쳐 결과·이름표 → 할 일은 「끝남」 한 번 → 일지에 넣을지 고르기 → 진행 건 옮기기. 한 주·이달에도 같은 기록이 나온다.
  await step(`업무일지 · ${vp.name} · 한 줄 적기·끝내기·옮기기`, page, log, async (problems) => {
    const last = () => { const b = log.worklogPosts.at(-1) ?? "{}", j = JSON.parse(b); return j.data ?? j; };
    await go("#log/write"); await page.waitForTimeout(300);
    const add = page.locator("#wl-log-add [name=text]");
    await add.fill("E2E 부가세 신고 자료 확인"); await add.press("Enter"); await page.waitForTimeout(500);
    const mine = () => last().entries?.filter((x) => x.text === "E2E 부가세 신고 자료 확인") ?? [];
    if (mine().length !== 1) { problems.push(`한 줄 저장 ${mine().length}건`); return; }
    const id = mine()[0].id;
    const after = await page.evaluate(() => ({ v: document.querySelector("#wl-log-add input")?.value, on: document.activeElement?.closest("#wl-log-add") !== null }));
    if (after.v !== "" || !after.on) problems.push(`적은 뒤 칸 ${JSON.stringify(after)}(비고 초점이 남아야 함)`);
    await page.locator(`[data-open="${id}"]`).first().click(); await page.waitForTimeout(200);
    await page.locator("#wl-line-form [name=result]").fill("E2E 결과");
    await page.locator("#wl-line-form [data-ltrig]").first().click(); await page.waitForTimeout(500);   // 이름표를 눌러도 적던 결과가 남는다
    if (mine()[0]?.detail?.result !== "E2E 결과") problems.push(`이름표와 함께 저장된 결과 ${JSON.stringify(mine()[0]?.detail)}`);
    await page.locator("#wl-line-form button.primary").click(); await page.waitForTimeout(400);
    if (await page.locator("#wl-line-form").count()) problems.push("저장 뒤에도 줄이 펼쳐져 있음");
    const todo = page.locator("#wl-todo-add [name=title]");
    await todo.fill("E2E 회신 받을 일"); await todo.press("Enter"); await page.waitForTimeout(500);
    const t = last().todos?.find((x) => x.title === "E2E 회신 받을 일");
    if (!t) { problems.push("할 일 한 줄이 저장 안 됨"); return; }
    const n0 = last().entries.length;
    await page.locator(`[data-done="${t.id}"]`).first().click(); await page.waitForTimeout(500);
    if (!last().todos.find((x) => x.id === t.id)?.doneOn || last().entries.length !== n0) problems.push("「끝남」 한 번에 끝나지 않거나 일지가 저절로 생김");
    const ask = page.locator(`.wl-ask > li`, { hasText: "E2E 회신 받을 일" });
    if (!(await ask.count())) { problems.push("끝낸 할 일이 「확인할 줄」에 없음"); return; }
    await ask.locator("[data-ask=ok]").click(); await page.waitForTimeout(500);
    if (last().entries.filter((x) => x.text.includes("E2E 회신 받을 일")).length !== 1) problems.push("「넣기」 뒤 일지가 한 건이 아님");
    if (await ask.count()) problems.push("넣은 줄이 「확인할 줄」에 남음");
    await go("#log/week"); await page.waitForTimeout(300);
    if (!(await page.locator(".wl-week").textContent())?.includes("E2E 부가세 신고 자료 확인")) problems.push("한 주에 오늘 기록이 없음");
    await go("#log/month"); await page.waitForTimeout(300);
    if (!(await page.locator(".wl-month, .block .meta").count())) problems.push("이달 업무표가 비어 있음");
    await go("#log/board"); await page.waitForTimeout(300);
    if (await page.locator(".wl-kcol").count() !== 4) problems.push("진행 건 칸이 넷이 아님");
    const sel = page.locator("select[data-move]").first();
    if (await sel.count()) {
      const key = await sel.getAttribute("data-move");
      await sel.selectOption("회신 기다림"); await page.waitForTimeout(200);
      await page.locator("dialog[open] [name=who]").fill("E2E 팀"); await page.locator("dialog[open] button[value=ok]").click(); await page.waitForTimeout(500);
      if (!(await page.locator(`[data-stage="회신 기다림"] [data-card="${key}"]`).textContent().catch(() => ""))?.includes("E2E 팀")) problems.push("옮긴 카드가 「회신 기다림」에 없음");
    } else problems.push("진행 건 카드가 하나도 없음");
  });
  // 적던 글은 어느 탭에 다녀와도 남는다(2026-12-28: 업무 보고 탭만 보관을 건너뛰어 사라졌음). 저장하면 비고, 달이 다른 칸에는 옮겨 가지 않는다.
  await step(`업무일지 · ${vp.name} · 적던 글은 다른 탭에 다녀와도 남음`, page, log, async (problems) => {
    const p2 = await page.context().newPage();   // 보고 종류·기간을 바꾸므로 다른 검사와 섞이지 않게 따로 연다
    p2.on("pageerror", (e) => problems.push(`화면 오류: ${e.message}`));
    await p2.goto(srv.url + "/#log/write"); await p2.locator("#wl-log-add").waitFor(); await p2.waitForTimeout(800);
    const visit = async (h) => { await p2.evaluate((x) => { location.hash = x; }, h); await p2.waitForTimeout(300); };
    const same = async (sel, want, what) => { const l = p2.locator(sel); const v = (await l.count()) ? await l.first().inputValue() : "(칸 없음)"; if (v !== want) problems.push(`${what}: 「${v}」(「${want}」여야 함)`); };
    await p2.locator("#wl-log-add [name=text]").fill("E2E 고칠 일지"); await p2.locator("#wl-log-add button").click(); await p2.waitForTimeout(500);
    await p2.locator("[data-open]:not([data-open=''])").first().click(); await p2.waitForTimeout(200);
    const was = await p2.locator("#wl-line-form [name=result]").inputValue();
    await p2.locator("#wl-line-form [name=result]").fill("E2E 고치던 결과");
    await p2.locator("#wl-log-add [name=text]").fill("E2E 적던 한 일");
    await p2.locator("#wl-todo-add [name=title]").fill("E2E 적던 할 일");
    for (const h of ["#log/report", "#log/week", "#log/month", "#log/board", "#log/past", "#log/report"]) await visit(h);
    await visit("#log/write");
    await same("#wl-log-add [name=text]", "E2E 적던 한 일", "한 일 한 줄");
    await same("#wl-todo-add [name=title]", "E2E 적던 할 일", "할 일 한 줄");
    await same("#wl-line-form [name=result]", "E2E 고치던 결과", "펼쳐 고치던 줄");
    await p2.locator("#wl-log-add [name=text]").fill(""); await p2.locator("#wl-todo-add [name=title]").fill("");
    if (await p2.locator("#wl-line-form").count()) { await p2.locator("#wl-line-form [name=result]").fill(was); await p2.locator("#wl-line-form button[data-open='']").click(); }
    // 업무 보고 안의 칸: 월 결산 소요일은 그 달의 것
    await visit("#log/report"); await p2.locator('[data-rk="month"]').click(); await p2.waitForTimeout(300);
    const days = "#wl-close-form [name=closeDays]", day0 = await p2.locator(days).inputValue();
    await p2.locator(days).fill("17");
    await p2.locator('[data-rmove="-1"]').click(); await p2.waitForTimeout(300);
    if ((await p2.locator(days).inputValue()) === "17") problems.push("적던 결산 소요일이 앞 달 칸으로 옮겨 감");
    await p2.locator('[data-rmove="1"]').click(); await p2.waitForTimeout(300);
    await visit("#log/week"); await visit("#log/report");
    await same(days, "17", "월 결산 소요일");
    await p2.locator(days).fill(day0);
    // 적기 창을 연 채 뒤로 가기로 「오늘」에 와도 적던 새 기록이 남는다
    await visit("#log/week"); await p2.locator('[data-act="write"]').click(); await p2.waitForTimeout(200);
    await p2.locator("#log-drawer-body #wl-form [name=text]").fill("E2E 창에 적던 글");
    await visit("#log/write"); await p2.locator('[data-act="write"]').click(); await p2.waitForTimeout(200);
    await same("#log-drawer-body #wl-form [name=text]", "E2E 창에 적던 글", "적기 창");
    await p2.locator("#log-close").click(); await p2.waitForTimeout(150);
    await p2.close();
  });
  // 지난 일지(사용자 카드 2026-12-28 「달력에서 날짜 고르기」): 한 주에서 날짜로 와서 찾고, 펼치고, 고친다.
  await step(`업무일지 · ${vp.name} · 지난 일지 달력`, page, log, async (problems) => {
    const last = () => { const j = JSON.parse(log.worklogPosts.at(-1) ?? "{}"); return j.data ?? j; };
    await go("#log/past"); await page.waitForTimeout(300);
    const day = page.locator('.wl-pcal button[aria-pressed="false"]:not([disabled])').last();
    if (!(await day.count())) { problems.push("달력에 일지 있는 날이 없음"); return; }
    await day.click(); await page.waitForTimeout(200);
    if (await page.locator(".wl-dayh").count() !== 1) problems.push("날을 골랐는데 날짜 머리줄이 하나가 아님");
    const find = page.locator("#wl-past-find [name=q]");
    await find.pressSequentially("E2E 부가세"); await page.waitForTimeout(200);
    if (!(await find.evaluate((x) => x === document.activeElement)) || await find.inputValue() !== "E2E 부가세") problems.push("찾는 말을 치는 동안 초점이나 글자를 잃음");
    if (await page.locator(".wl-pbtn").count() !== 1 || !(await page.locator(".wl-past mark").count())) problems.push(`찾은 줄 ${await page.locator(".wl-pbtn").count()}개, 표시 ${await page.locator(".wl-past mark").count()}개`);
    await page.locator(".wl-pbtn").first().click(); await page.locator(".wl-plist [data-open]").first().click(); await page.waitForTimeout(200);
    await page.locator("#wl-line-form [name=result]").fill("E2E 지난 결과"); await page.locator("#wl-line-form button.primary").click(); await page.waitForTimeout(500);
    if (!last().entries?.some((x) => x.detail?.result === "E2E 지난 결과")) problems.push("지난 일지에서 고친 결과가 저장 안 됨");
    if (await find.inputValue() !== "E2E 부가세" || await page.locator(".wl-pbtn").count() !== 1) problems.push("저장한 뒤 찾던 상태가 풀림");
    await find.fill("없는말없는말"); await page.waitForTimeout(200);
    if (!(await page.locator(".wl-pnone").count())) problems.push("못 찾았을 때 안내가 없음");
    await find.fill(""); await page.waitForTimeout(100);
  });
  // 제안서 2차 6-2 3·5번(2026-12-11): Esc 로 닫은 새 기록은 다시 열면 적던 그대로. 할 일 「고치기」로 제목·기한(다음 주 칩)을 바꾼다.
  await step(`업무일지 · ${vp.name} · Esc 보관·할 일 고치기`, page, log, async (problems) => {
    await go("#log");
    await page.keyboard.press("Control+k"); await page.keyboard.type("일지 작성"); await page.waitForTimeout(150);
    await page.keyboard.press("Enter"); await page.waitForTimeout(400);
    await page.locator("#log-drawer-body #wl-form [name=text]").fill("E2E 적다 만 글");
    await page.locator("#log-drawer-body details.wl-deep > summary").click(); await page.locator("#log-drawer-body .stabs [role=tab]", { hasText: "2. 다음 할 일" }).click();
    await page.locator("#log-drawer-body [data-duechip=none]").first().click();
    await page.keyboard.press("Escape"); await page.waitForTimeout(200);
    await page.keyboard.press("Control+k"); await page.keyboard.type("일지 작성"); await page.waitForTimeout(150);
    await page.keyboard.press("Enter"); await page.waitForTimeout(400);
    const kept = await page.locator("#log-drawer-body #wl-form [name=text]").inputValue();
    if (kept !== "E2E 적다 만 글") problems.push(`다시 연 글 「${kept}」`);
    const keptDue = await page.locator("#log-drawer-body .wl-nrow").first().evaluate((r) => `${r.querySelector("[aria-pressed=true]")?.dataset.duechip}:${r.querySelector("[name=nextDue]").value}`);
    if (keptDue !== "none:") problems.push(`다시 연 기한 「${keptDue}」(기한 없음이어야 함)`);
    await page.locator("#log-close").click(); await page.waitForTimeout(200);
    await go("#log/todo"); await page.waitForTimeout(300);
    const ed = page.locator("[data-tedit]").first();
    if (!(await ed.count())) { problems.push("할 일 「고치기」 단추 없음"); return; }
    const id = await ed.getAttribute("data-tedit");
    await ed.click(); await page.waitForTimeout(300);
    const dlg = page.locator("dialog[open]");
    await dlg.locator("[name=title]").fill("E2E 고친 할 일");
    const due = dlg.locator("[name=due]"), nx = dlg.locator("[data-duechip=next]");   // 반복 업무 할 일이면 기한 칸이 없다
    let want = null;
    if (await nx.count()) {
      await dlg.locator("[data-duechip=none]").click();
      if (await due.inputValue() !== "") problems.push("「할 일 고치기」 기한 없음을 눌러도 날짜가 남음");
      await nx.click(); want = await due.inputValue();
      if (!want) problems.push("「다음 주」를 눌러도 날짜가 비어 있음");
    }
    const before = log.worklogPosts.length;
    await dlg.locator("button.primary[value=ok]").click(); await page.waitForTimeout(500);
    const body = log.worklogPosts.slice(before).pop() ?? "";
    const t = (body ? JSON.parse(body).data?.todos ?? JSON.parse(body).todos ?? [] : []).find((x) => x.id === id);
    if (t?.title !== "E2E 고친 할 일" || (want !== null && t?.due !== want)) problems.push(`고친 할 일 ${JSON.stringify(t)} (기한 ${want})`);
  });
  // 화면을 켜 둔 채 날짜가 바뀌면(밤새, 달이 바뀔 때) 다시 들어온 한 주·이달·일일 보고는 새 날이어야 한다. 본인이 옮겨 둔 기간은 그대로(2026-12-29).
  await step(`업무일지 · ${vp.name} · 켜 둔 채 날짜가 바뀜`, page, log, async (problems) => {
    const o = await openPage(vp, { extension: true }), p2 = o.page;
    await p2.goto(srv.url + "/#log/report"); await waitReady(p2, problems);
    const visit = async (h) => { await p2.evaluate((x) => { location.hash = x; }, h); await p2.waitForTimeout(300); };
    const day = () => p2.locator("#wl-rper").inputValue(), label = (b) => p2.locator(`[${b}]`).first().evaluate((x) => x.parentElement.textContent);
    const see = async () => { await visit("#log/week"); const week = await label("data-wkmove"); await visit("#log/month"); const month = await label("data-momove"); await visit("#log/report"); await p2.locator('[data-rk="day"]').click(); await p2.waitForTimeout(200); return { week, month, day: await day() }; };
    const later = () => p2.evaluate(() => { window.__clock.offset += 40 * 86400e3; return new Date(Date.now() + 9 * 3600e3).toISOString().slice(0, 10); });
    const a = await see(), t = await later();
    await visit("#today"); const b = await see();
    if (b.day !== t || b.week === a.week || b.month === a.month) problems.push(`날짜가 바뀐 뒤(${t})에도 옛 기간: ${JSON.stringify(b)}`);
    await p2.locator('[data-rmove="-1"]').click(); await p2.waitForTimeout(200); const kept = await day();
    await later(); await visit("#today"); await visit("#log/report");
    if (await day() !== kept) problems.push(`본인이 옮겨 둔 날 ${kept} 이 ${await day()} 로 바뀜`);
    problems.push(...o.log.errors); await p2.context().close();
  });
  // 하루 흐름은 없앴다(사용자 2026-12-28). 거기에만 있던 전표 내역은 일일 업무 보고 아래 본인 화면에만: 초안이 없어도 보이고, 쪽 없이 이어지고(휴대폰은 15건씩), 업무 보고 인쇄에는 없음.
  await step(`업무일지 · ${vp.name} · 일일 전표 내역`, page, log, async (problems) => {
    await go("#log/flow"); await page.waitForTimeout(300);
    if (!(await page.locator("[data-tview=site]").count()) || (await page.locator("[data-tview=flow]").count())) problems.push("옛 하루 흐름 주소가 「오늘」로 가지 않거나 탭이 남음");
    await go("#log/report"); await page.locator('[data-rk="day"]').click(); await page.waitForTimeout(300);
    const box = page.locator(".wl-detail"), rows = box.locator("tbody:not(.show-more) tr");
    if ((await box.count()) !== 1) { problems.push("전표 내역 칸이 없음"); return; }
    if (await rows.first().isVisible()) problems.push("처음부터 펼쳐져 있음");
    await box.locator(":scope > summary").click(); await page.waitForTimeout(300);
    const r = await box.evaluate((d) => { const trs = [...d.querySelectorAll("tbody:not(.show-more) tr")], vis = trs.filter((x) => x.offsetParent), t = d.querySelector(".grid"); return { head: d.querySelector("h3")?.textContent ?? "", all: trs.length, vis: vis.length, over: t.scrollWidth - t.parentElement.clientWidth, zero: vis.filter((x) => x.lastElementChild.textContent.trim() === "0").length }; });
    if (!r.head.includes("입력한 전표") || !r.vis || r.vis !== ((vp.name === "phone") ? Math.min(15, r.all) : r.all) || r.zero || r.over > 1) problems.push(`전표 내역 ${JSON.stringify(r)}`);
    if (!(vp.name === "phone")) {   // 전표가 많은 날: 내려도 머리줄이 붙어 있다
      const top = await box.evaluate(async (d) => { const t = d.querySelector(".grid"), b = t.tBodies[0], add = []; for (let i = 0; i < 80; i++) { const c = b.rows[i % 5].cloneNode(true); add.push(c); b.append(c); }
        let p = t.parentElement; while (p && !(/auto|scroll/.test(getComputedStyle(p).overflowY) && p.scrollHeight > p.clientHeight + 1)) p = p.parentElement;
        if (!p) return "구르는 칸 없음"; add[60].scrollIntoView({ block: "center" }); await new Promise((r) => requestAnimationFrame(r));
        const gap = Math.round(t.tHead.getBoundingClientRect().top - p.getBoundingClientRect().top), th = Math.round(t.tHead.rows[0].cells[0].getBoundingClientRect().top - p.getBoundingClientRect().top); p.scrollTop = 0; add.forEach((x) => x.remove()); return { gap, th, cls: p.className }; });
      if (typeof top === "string" || Math.abs(top.th) > 4) problems.push(`전표 내역 머리줄 ${JSON.stringify(top)}`);
    }
    if (process.env.E2E_SHOTS) await box.screenshot({ path: `${OUT}wl_day_vouchers_${vp.name}.png` });
    await page.emulateMedia({ media: "print" });
    if (await box.isVisible()) problems.push("전표 내역이 인쇄에 나옴");
    await page.emulateMedia({ media: null });
    // 전표 내역만 인쇄(사용자 2026-12-28 「전표 내역만 출력할 수 있는 방법이 있어?」): 화면이 몇 줄만 보이든 종이에는 모든 줄, 업무 보고는 없음.
    await page.evaluate(() => { window.__print = window.print; window.print = () => { window.__sheet = document.querySelector("#print-sheet")?.outerHTML ?? ""; }; });
    await box.locator("[data-vprint]").click(); await page.waitForTimeout(200);
    const left = await page.locator("#print-sheet").count();
    await page.evaluate(() => { window.print = window.__print; if (window.__sheet) { document.body.insertAdjacentHTML("beforeend", window.__sheet); document.body.classList.add("print-sheet-on"); } });
    await page.emulateMedia({ media: "print" });
    const p = await page.evaluate(() => { const s = document.querySelector("#print-sheet"), trs = [...(s?.querySelectorAll("tbody tr") ?? [])]; return { vis: trs.filter((x) => x.offsetParent).length, others: [...document.body.children].filter((x) => x !== s && x.offsetParent).length, over: Math.max(0, ...[...(s?.querySelectorAll(".grid") ?? [])].map((t) => t.scrollWidth - s.clientWidth)), px: Math.min(99, ...trs.map((x) => parseFloat(getComputedStyle(x.cells[0]).fontSize))), title: s?.querySelector("h1")?.textContent }; });
    if (left || p.vis !== r.all || p.others || p.over > 1 || p.px < 12 || p.title !== "전표 내역") problems.push(`전표 내역 인쇄 ${JSON.stringify({ ...p, all: r.all, left })}`);
    if (process.env.E2E_SHOTS && vp.name === "pc") { await page.emulateMedia({ media: null }); await page.pdf({ path: `${OUT}wl_voucher_sheet.pdf`, preferCSSPageSize: true }); }
    await page.evaluate(() => { document.querySelector("#print-sheet")?.remove(); document.body.classList.remove("print-sheet-on"); });
    await page.emulateMedia({ media: null }); await box.locator(":scope > summary").click();
    await page.locator('[data-rk="week"]').click(); await page.waitForTimeout(200);
    if (await page.locator('.wl-detail[data-fold="전표"]').count()) problems.push("주간에 전표 내역이 보임");
  });
  // 자동 초안(사용자 2026-12-25): 확인하면 일지 한 건, 안 씀은 표시로 남음.
  await step(`업무일지 · ${vp.name} · 확인할 줄(자동 초안)`, page, log, async (problems) => {
    await go("#log/write"); await page.waitForTimeout(300);
    const n = await page.locator("[data-ask=ok]").count();
    if (!n) { problems.push("전표를 입력한 날의 초안이 없음"); return; }
    await page.locator(".wl-ask details.wl-vlist > summary").first().click(); await page.waitForTimeout(200);
    if (!(await page.locator(".wl-ask details.wl-vlist[open] tbody tr").count())) problems.push("초안 근거 목록이 비어 있음");
    const before = log.worklogPosts.length;
    await page.locator(".wl-ask > li:has(details.wl-vlist) [data-ask=ok]").first().click(); await page.waitForTimeout(500);
    const body = log.worklogPosts.slice(before).pop() ?? "{}", d = JSON.parse(body).data ?? JSON.parse(body);
    const e = (d.entries ?? []).filter((x) => x.drafts?.length);
    if (e.length !== 1 || !/^(장부 전표|지급요청)/.test(e[0].text) || e[0].qty.length) problems.push(`확인한 일지 ${JSON.stringify(e)}`);
    if ((await page.locator("[data-ask=ok]").count()) !== n - 1) problems.push("확인한 초안이 목록에 남음");
  });
  // 프로젝트 관리팀 승인(사용자 2026-12-26): 본인이 인트라넷 수익을 확인한 일로 올라오고, 근거에 그 프로젝트가 보인다.
  await step(`업무일지 · ${vp.name} · 확인할 줄(프로젝트 수익 확인)`, page, log, async (problems) => {
    await go("#log/write"); await page.waitForTimeout(300);
    const li = page.locator(".wl-ask > li", { hasText: "프로젝트별 인트라넷 수익 확인 1건" });
    if (!(await li.count())) { problems.push("관리팀 승인 초안이 없음"); return; }
    await li.locator("details.wl-vlist > summary").click(); await page.waitForTimeout(200);
    if (!/사내 교육 영상/.test(await li.locator("details.wl-vlist tbody").innerText())) problems.push("근거에 프로젝트가 없음");
    await page.screenshot({ path: `${OUT}wl_proj_${vp.name}.png` });
    await li.locator("[data-ask=ok]").click(); await page.waitForTimeout(500);
    const j = JSON.parse(log.worklogPosts.at(-1) ?? "{}"), e = ((j.data ?? j).entries ?? []).filter((x) => x.drafts?.some((d) => d.id.startsWith("초안|프로젝트 수익 확인|")));
    if (e.length !== 1) problems.push(`넣은 일지 ${JSON.stringify(e)}`);
    if (await li.count()) problems.push("넣은 초안이 목록에 남음");
  });
  // 자금계획 등록(사용자 카드 2026-12-28 「등록한 건 모두 세기」): 새로 나타난 줄과 예정일을 바꾼 줄이 한 줄로 올라오고, 넣으면 일지가 된다.
  await step(`업무일지 · ${vp.name} · 확인할 줄(자금계획 등록)`, page, log, async (problems) => {
    await go("#log/write"); await page.waitForTimeout(500);
    const li = page.locator(".wl-ask > li", { hasText: "자금계획 등록 2건(새 등록 1 · 예정일 변경 1)" });
    if (!(await li.count())) { problems.push("자금계획 등록 초안이 없음"); return; }
    await li.locator("details.wl-vlist > summary").click(); await page.waitForTimeout(200);
    const t = await li.locator("details.wl-vlist tbody").innerText();
    if (!/검사등록상사/.test(t) || !/예정일 변경\(12\/26에서\)/.test(t)) problems.push(`근거 ${t}`);
    await li.scrollIntoViewIfNeeded(); await page.screenshot({ path: `${OUT}wl_plan_${vp.name}.png` });
    await li.locator("[data-ask=ok]").click(); await page.waitForTimeout(500);
    const j = JSON.parse(log.worklogPosts.at(-1) ?? "{}"), e = ((j.data ?? j).entries ?? []).filter((x) => x.drafts?.some((d) => d.id.startsWith("초안|자금계획 등록|") && d.n === 2));
    if (e.length !== 1) problems.push(`넣은 일지 ${JSON.stringify(e)}`);
    if (await li.count()) problems.push("넣은 초안이 목록에 남음");
  });
  // 메일·드라이브 초안(업무일지 2단계): 한 일은 일지로, 할 일 후보는 할 일로, 뺀 줄은 되돌릴 수 있다. 원본은 링크로만.
  await step(`업무일지 · ${vp.name} · 확인할 줄(메일·드라이브)`, page, log, async (problems) => {
    await go("#log/write"); await page.waitForTimeout(300);
    const row = (t) => page.locator(".wl-ask > li", { hasText: t }), last = () => { const j = JSON.parse(log.worklogPosts.at(-1) ?? "{}"); return j.data ?? j; };
    if (!(await row("E2E 정산 자료 회신").locator('a[href^="https://mail.google.com/"]').count())) { problems.push("메일 초안이나 메일 링크가 없음"); return; }
    await row("E2E 정산 자료 회신").locator("[data-ask=ok]").click(); await page.waitForTimeout(500);
    const e = last().entries?.filter((x) => x.src?.id === "e2e-mail") ?? [];
    if (e.length !== 1 || e[0].createdAt !== INBOX.items[0].at) problems.push(`메일에서 넣은 일지 ${JSON.stringify(e)}`);
    if (await row("E2E 정산 자료 회신").count()) problems.push("넣은 메일 초안이 목록에 남음");
    await row("E2E 견적서 보내기").locator("[data-ask=edit]").click(); await page.waitForTimeout(500);
    if (await page.locator("dialog[open] [name=title]").inputValue().catch(() => "") !== "E2E 견적서 보내기") problems.push("「고쳐서 넣기」에 할 일 고치기 창이 안 열림");
    await page.keyboard.press("Escape"); await page.waitForTimeout(300);
    if (last().todos?.filter((x) => x.src?.id === "e2e-todo").length !== 1) problems.push("할 일 후보가 할 일 한 건이 되지 않음");
    await row("E2E 계약서 고침").locator("[data-ask=off]").click(); await page.waitForTimeout(500);
    await page.locator(".wl-offs > summary").click(); await page.locator(".wl-offs li", { hasText: "E2E 계약서 고침" }).locator("[data-evback]").click(); await page.waitForTimeout(500);
    if (!(await row("E2E 계약서 고침").count())) problems.push("뺀 줄이 되돌아오지 않음");
  });
  // 업무 보고 왜·어떻게(사용자 2026-12-26): 초안의 까닭·방법이 붙임의 두 칸에. 「다시 만들기」 없이 열 때 지금 일지로.
  await step(`업무 보고 · ${vp.name} · 왜·어떻게`, page, log, async (problems) => {
    await go("#log/report"); await page.waitForTimeout(400);
    await page.locator('[data-rk="week"]').click(); await page.waitForTimeout(300);
    if (!(await page.locator(".wl-doc").count())) await page.locator('[data-ract="new"]').first().click();
    const tr = page.locator(".wl-doc tr", { has: page.locator('td[data-l="무엇을"]', { hasText: "E2E 정산 자료 회신" }) });
    for (const [l, v] of [["왜", "공단의 정산 자료 제출 요청"], ["어떻게", "가입자별 내역을 대조해 회신"]]) { const t = (await tr.locator(`td[data-l="${l}"]`).allTextContents()).join(); if (!t.includes(v)) problems.push(`「${l}」 칸이 「${t}」`); }
    // 「왜」 칸 너비(사용자 2026-12-27 「왜 칸이 너무 좁은데?」): 한 줄 까닭(40자 안팎)이 화면·인쇄에서 네 줄을 넘지 않는다. 휴대폰은 칸을 세로로 쌓으므로 PC 와 인쇄만.
    if (vp.name === "pc") for (const media of ["screen", "print"]) {
      await page.emulateMedia({ media });
      if (media === "print") await page.setViewportSize({ width: 688, height: 1000 });   // A4 에서 여백 14mm 를 뺀 너비
      const n = await tr.locator('td[data-l="왜"]').first().evaluate((td) => {
        const was = td.innerHTML; td.textContent = "거래처가 정산 내역이 서로 다르다고 알려 와 지급 전에 금액을 다시 확인해야 함";
        const g = document.createRange(); g.selectNodeContents(td);
        const lines = Math.round(g.getBoundingClientRect().height / parseFloat(getComputedStyle(td).lineHeight));
        td.innerHTML = was; return lines;
      });
      if (n > 4) problems.push(`「왜」 칸이 좁아 한 줄 까닭이 ${n}줄로 쪼개짐(${media})`);
    }
    await page.emulateMedia({ media: null }); await page.setViewportSize({ width: vp.width, height: vp.height });
    await tr.locator("xpath=ancestor::table").screenshot({ path: `e2e/out/wl_why_${vp.name}.png` }).catch(() => problems.push("업무 보고 사진을 못 찍음"));
  });
  // 연간 업무 고르기(사용자 카드 2026-12-28 「날짜순 목록에서 체크」): 체크하면 맨 위로, 1쪽에 실림, 화살표로 차례, 싣지 않기, 고를 때마다 목록이 접히지 않는다.
  await step(`업무 보고 · ${vp.name} · 연간 업무 고르기`, page, log, async (problems) => {
    await go("#log/report"); await page.waitForTimeout(300);
    await page.locator('[data-rk="year"]').click(); await page.waitForTimeout(300);
    if (!(await page.locator(".wl-doc").count())) await page.locator('[data-ract="new"]').first().click();
    await page.locator(".rv-picks > summary").click();
    if (await page.locator("[data-pickauto]").count()) { await page.locator("[data-pickauto]").click(); await page.waitForTimeout(300); }
    const look = () => page.locator(".rv-picks").evaluate((x) => ({ open: x.open, keys: [...x.querySelectorAll("[data-pick]")].map((i) => i.dataset.pick), on: [...x.querySelectorAll("[data-pick]:checked")].map((i) => i.dataset.pick) }));
    const s0 = await look(), [k1, k2] = [s0.keys[2], s0.keys[1]], box = (k) => page.locator(`[data-pick="${k}"]`), name = (await box(k1).locator("xpath=..").innerText()).replace(/^\s*\d+\. \d+\.\s*/, "").trim();
    if (s0.on.length || s0.keys.length < 3) problems.push(`처음부터 체크돼 있음 ${JSON.stringify(s0)}`);
    await box(k1).click(); await page.waitForTimeout(300); await box(k2).click(); await page.waitForTimeout(300); let s = await look();
    if (!s.open || s.on.join() !== [k1, k2].join() || s.keys.slice(0, 2).join() !== s.on.join()) problems.push(`체크 뒤 ${JSON.stringify(s)}`);
    if (!(await page.locator(".wl-pg").first().innerText()).includes(name.slice(0, 12))) problems.push(`체크한 업무가 1쪽에 없음: ${name}`);
    await page.locator(".rv-picks").screenshot({ path: `e2e/out/wl_yearpick_${vp.name}.png` }).catch(() => {});
    await page.locator('.rv-picks [data-up="1"]').click(); await page.waitForTimeout(300); s = await look();
    if (s.on.join() !== [k2, k1].join()) problems.push(`차례 바꾼 뒤 ${JSON.stringify(s)}`);
    await box(k2).click(); await page.waitForTimeout(300); await page.locator("[data-pickout]").first().click(); await page.waitForTimeout(300); s = await look();
    if (!s.open || s.on.join() !== k1 || (await page.locator(".rv-picks li", { hasText: "싣지 않음" }).count()) !== 2) problems.push(`뺀 뒤 ${JSON.stringify(s)}`);
    await page.locator("[data-pickauto]").click(); await page.waitForTimeout(300); s = await look();
    if (s.on.length || s.keys.join() !== s0.keys.join()) problems.push(`자동으로 고른 뒤 ${JSON.stringify(s)}`);
    // 초안이 없는 연간은 세 쪽(사용자 카드 2026-12-28): 자동으로 고른 주요 업무와 업무 처리 현황이 들어가고, 날짜별 내역은 펼쳐 보고 인쇄에는 없다. 다시 그려도 펼침이 남는다.
    const heads = await page.locator(".wl-doc").first().locator("h2").allTextContents();
    if (["주요 업무", "월별 기록", "분야별 업무", "업무 처리 현황", "진행 중인 업무"].some((x) => !heads.some((h) => h.startsWith(x)))) problems.push(`연간 문서 항목 ${heads.join("|")}`);
    await page.locator(".wl-detail > summary").click(); await page.locator("[data-pick]").nth(1).click(); await page.waitForTimeout(300);
    if (!(await page.locator(".wl-detail .wl-work").first().isVisible())) problems.push("날짜별 내역이 안 보이거나 다시 그리면 접힘");
    await page.emulateMedia({ media: "print" });
    if (await page.locator(".wl-detail").isVisible()) problems.push("날짜별 내역이 인쇄에 나옴");
    await page.emulateMedia({ media: null }); await page.locator(".wl-detail > summary").click();
    await page.locator("[data-pickauto]").click(); await page.waitForTimeout(300);
    if (await page.locator("[data-pickauto]").count()) problems.push("「자동으로 고르기」를 눌러도 고른 것이 남음");
    await page.locator('[data-rk="week"]').click();
  });
  // 확정한 보고 목록(사용자 2026-12-28 「넣어」): 확정하면 모이고, 다른 보고를 보다가 누르면 그때 확정본이 열린다. 인쇄에는 없다.
  await step(`업무 보고 · ${vp.name} · 확정한 보고 목록`, page, log, async (problems) => {
    await go("#log/report"); await page.waitForTimeout(300);
    await page.locator('[data-rk="month"]').click(); await page.waitForTimeout(300);
    if (!(await page.locator(".wl-doc").count())) await page.locator('[data-ract="new"]').first().click();
    await page.locator('[data-ract="confirm"]').click(); await page.locator('#wl-modal button[value="ok"]').click(); await page.waitForTimeout(500);
    await page.locator('[data-rk="year"]').click(); await page.locator(".wl-done > summary").click(); await page.waitForTimeout(200);
    const rows = page.locator(".wl-done a[data-rid]");
    if (await rows.count() !== 1) problems.push(`확정한 보고 ${await rows.count()}줄`);
    await rows.first().click(); await page.waitForTimeout(300);
    if (!(await page.locator(".rv-state").innerText()).includes("확정본")) problems.push("눌러도 확정본이 안 열림");
    if (!(await page.locator('.wl-done[open] a[aria-current="page"]').isVisible())) problems.push("펼침이나 지금 보는 줄 표시가 사라짐");
    if (await page.locator(".wl-done").evaluate((e) => e.scrollWidth > e.clientWidth + 1)) problems.push("목록이 옆으로 넘침");
    await page.screenshot({ path: `e2e/out/wl_done_${vp.name}.png` });
    await page.emulateMedia({ media: "print" });
    if (await page.locator(".wl-done").isVisible()) problems.push("확정한 보고 목록이 인쇄에 나옴");
    await page.emulateMedia({ media: null }); await page.locator(".wl-done > summary").click(); await page.locator('[data-rk="week"]').click();
  });
  // 메일·드라이브 「지금 읽기」(사용자 2026-12-30): 누르면 읽는 중, 다 읽으면 새 줄이 그 자리에. 적던 글은 그대로.
  await step(`업무일지 · ${vp.name} · 메일·드라이브 지금 읽기`, page, log, async (problems) => {
    const p2 = await page.context().newPage(), log2 = { errors: [], unknownApi: [], worklogPosts: [], runFail: true };
    await fakeApi(p2, { latest: makeLatest(), extension: false, inbox: INBOX, log: log2 });
    const line = p2.locator(".wl-run"), btn = line.locator("button"), shot = (n) => p2.locator(".wl-day2 > section").nth(1).screenshot({ path: `e2e/out/wl_run_${n}_${vp.name}.png` });
    await p2.goto(srv.url + "/#log/write"); await btn.waitFor(); await p2.waitForTimeout(500);
    if (!/까지 읽음/.test(await line.innerText()) || await btn.isDisabled()) problems.push(`처음 줄: ${await line.innerText()}`);
    await shot("idle");
    await btn.click(); await p2.waitForTimeout(500);
    if (!(await line.innerText()).includes("열쇠가 맞지 않습니다") || await btn.isDisabled()) problems.push(`시작 실패: ${await line.innerText()}`);
    await shot("fail"); log2.runFail = false;
    await p2.locator("#wl-log-add [name=text]").fill("E2E 적던 글");
    await btn.click(); await p2.waitForTimeout(500);
    if (!(await line.innerText()).includes("읽는 중") || !(await btn.isDisabled())) problems.push(`읽는 중: ${await line.innerText()}`);
    if (!(await line.locator('a[href="https://claude.ai/code/session_e2e"]').count())) problems.push("진행 보기 링크가 없음");
    await shot("reading");
    await p2.reload(); await btn.waitFor(); await p2.waitForTimeout(500);
    if (!(await btn.isDisabled())) problems.push("새로고침하니 읽는 중인 것을 잊음");
    await p2.locator("#wl-log-add [name=text]").fill("E2E 적던 글");
    log2.runDone = true; await p2.getByText("새 줄 1건을 「확인할 줄」에 올렸습니다").waitFor({ timeout: 30_000 }).catch(() => problems.push("다 읽었는데 결과가 안 뜸"));
    if (!(await p2.locator(".wl-ask li", { hasText: "E2E 지금 읽은 메일" }).count())) problems.push("새 줄이 확인할 줄에 없음");
    if (await btn.isDisabled()) problems.push("다 읽었는데 다시 누를 수 없음");
    if (await p2.locator("#wl-log-add [name=text]").inputValue() !== "E2E 적던 글") problems.push("적던 글이 사라짐");
    if (log2.runs !== 1) problems.push(`시작 요청 ${log2.runs}번`);
    if (await line.evaluate((e) => e.scrollWidth > e.clientWidth + 1)) problems.push("줄이 옆으로 넘침");
    await shot("done"); await p2.close();
  });
  // 적어 둔 일지를 못 읽으면 이미 넣은 줄인지 알 수 없으므로 초안을 보이지 않는다.
  await step(`업무일지 · ${vp.name} · 일지를 못 읽으면 초안도 안 보임`, page, log, async (problems) => {
    let down = true;
    const p2 = await page.context().newPage(), log2 = { errors: [], unknownApi: [], worklogPosts: [] };
    await fakeApi(p2, { latest: makeLatest(), extension: false, inbox: INBOX, log: log2 });
    await p2.route("**/api/worklog", (r) => (down ? r.fulfill({ status: 502, contentType: "application/json", body: "{}" }) : r.fallback()));
    const read = p2.waitForResponse("**/api/worklog-inbox");
    await p2.goto(srv.url + "/#log/write"); await read; await p2.locator("#wl-log-add").waitFor(); await p2.waitForTimeout(800);
    if (await p2.locator(".wl-ask [data-ask]").count()) problems.push("일지를 못 읽었는데 초안이 보임");
    if (!(await p2.getByText("적어 둔 일지를 읽지 못해").count())) problems.push("초안을 안 보이는 까닭이 없음");
    // 서버가 돌아와 저장되면(서버 것과 합쳐짐) 새로고침 없이 다시 보인다.
    down = false; await p2.locator("#wl-log-add [name=text]").fill("E2E 직접 적은 일"); await p2.locator("#wl-log-add button").click(); await p2.waitForTimeout(800);
    if (!(await p2.locator(".wl-ask li", { hasText: "E2E 정산 자료 회신" }).count())) problems.push("저장된 뒤에도 초안이 안 보임");
    await p2.close();
  });
  await step(`이동 · ${vp.name} · 숫자 키·마지막 부분 기억`, page, log, async (problems) => {
    await go("#data/checks"); await go("#today");
    await page.locator("body").click({ position: { x: 600, y: 5 } }).catch(() => {});
    await page.evaluate(() => document.activeElement instanceof HTMLElement && document.activeElement.blur());
    const at = () => page.evaluate(() => location.hash);
    await page.keyboard.press("7"); await page.waitForTimeout(300);
    if (await at() !== "#data/checks") problems.push(`7 키 뒤 주소 ${await at()} (자료의 마지막 본 「점검」이어야 함)`);
    await page.keyboard.press("4"); await page.waitForTimeout(200);
    if (!(await at()).startsWith("#money")) problems.push("4 키가 자금으로 안 감");
    await page.keyboard.press("1"); await page.waitForTimeout(200);
    if (await at() !== "#today") problems.push(`1 키가 현황 첫 화면으로 안 감(${await at()})`);
    // 부분 단추도 그 부분에서 마지막에 본 곳으로(결산·세금의 단계)
    await go("#closing/credit"); await go("#results/pl");
    await page.locator('#page-results .menu-seg [data-go="closing"]').click(); await page.waitForTimeout(300);
    if (await at() !== "#closing/credit") problems.push(`결산·세금 단추가 마지막 본 단계로 안 감(${await at()})`);
    // 돌아오면 두고 간 그대로: 주소로 연 줄을 접고 다른 줄을 폈으면, 부분 단추로 돌아와도 편 줄이 그대로이고 접은 줄이 다시 펴지지 않는다
    for (const [part, hash] of [["watch", "#watch/cost-trend"], ["closing", "#closing/tax/cl-tax-t-base"]]) {
      await go(hash); await page.waitForTimeout(200);
      const open = () => page.evaluate((p) => [...document.querySelectorAll(`#page-${p} .csh-x button[aria-expanded="true"]`)].map((x) => x.getAttribute("aria-controls")).join(), part);
      const first = await open();
      await page.evaluate((p) => document.querySelectorAll(`#page-${p} .csh-x button[aria-expanded="true"]`).forEach((x) => x.click()), part);
      const left = await open();
      if (first === left) problems.push(`${part}: 편 줄을 접지 못함(${first})`);
      await go("#results/pl");
      await page.locator(`#page-results .menu-seg [data-go="${part}"]`).click(); await page.waitForTimeout(400);
      if (await at() !== hash) problems.push(`${part}: 주소 ${await at()}`);
      if (await open() !== left) problems.push(`${part}: 돌아오니 두고 간 화면이 아님(두고 감 [${left}] → 돌아옴 [${await open()}])`);
      await go("#today"); await go(hash);   // 링크·주소로 오면 그 줄을 다시 편다
      if (!(await open()).includes(hash.split("/").at(-1))) problems.push(`${part}: 링크로 왔는데 그 줄이 안 펴짐([${await open()}])`);
    }
    // 글쇠로 누른 단추·메뉴에 초점이 남는다(다시 그려도 잃지 않음)
    const focused = () => page.evaluate(() => { const x = document.activeElement; return x?.getClientRects().length ? x.getAttribute("data-go") ?? x.getAttribute("data-tab") : null; });
    await page.locator('#page-closing .menu-seg [data-go="results/cost"]').focus(); await page.keyboard.press("Enter"); await page.waitForTimeout(300);
    if (await focused() !== "results/cost") problems.push(`부분 단추를 Enter 로 누른 뒤 초점 ${await focused()}`);
    await page.locator('#menu [data-tab="money"]').focus(); await page.keyboard.press("Enter"); await page.waitForTimeout(300);
    if (await focused() !== "money") problems.push(`메뉴를 Enter 로 누른 뒤 초점 ${await focused()}`);
    await go("#today");
  });
  // 모으는 도중 확장이 답을 못 하면 「수집 중…」이 남지 않는다.
  await step(`자료 수집 · ${vp.name} · 도중에 끊김`, page, log, async (problems) => {
    await go("#data/sources");
    await page.evaluate(() => { window.__status = { ok: true, running: true, finishedAt: "", steps: [] }; });
    await page.locator("#collect").click(); await page.waitForTimeout(400);
    const st = () => page.evaluate(() => ({ run: document.querySelector("#to-data").classList.contains("is-run"), text: document.querySelector("#collect").textContent, off: document.querySelector("#collect").disabled }));
    const on = await st(); if (!on.run || on.text !== "수집 중…") problems.push(`모으는 동안 표시 ${JSON.stringify(on)}`);
    await page.evaluate(() => { window.__status = { ok: false }; });
    // 크롬이 확장을 다시 시작하는 틈일 수 있어 약 10초 더 물어본 뒤 끊겼다고 알린다.
    await page.waitForFunction(() => !document.querySelector("#collect").disabled, null, { timeout: 20_000 }).catch(() => {});
    const off = await st(); if (off.run || off.off || off.text !== "자료 수집") problems.push(`끊긴 뒤 표시 ${JSON.stringify(off)}`);
    await page.evaluate(() => { delete window.__status; });
  });
}

/** 위 줄 끝의 「자료」는 어느 너비에서도 화면 안에(PC·휴대폰 모두). */
async function topbarFits(page, log, vp) {
  // 알림 둘·오래됨이 함께 떠도 위 줄 끝의 「자료」가 화면 안에 있다(좁은 창까지).
  await step(`위 줄 · ${vp.name} · 알림이 다 떠도 넘치지 않음`, page, log, async (problems) => {
    const was = page.viewportSize();
    await page.evaluate(() => { const n = document.querySelector("#newprob"), a = document.querySelector("#asof"); n.textContent = "새 문제 없음"; n.hidden = false; document.querySelector("#cloudfail").hidden = false;
      window.__asof = a.innerHTML; a.innerHTML = a.innerHTML.replace(/(\d+:\d\d)/, "$1 · 2025년 말 잔액으로 이월") + (a.textContent.includes("오래됨") ? "" : "<b>오래됨</b>"); });
    for (const w of vp.name === "phone" ? [390, 360, 320] : [1280, 1201, 1200, 1100, 961, 861]) {
      await page.setViewportSize({ width: w, height: was.height }); await page.waitForTimeout(120);
      const r = await page.evaluate(() => { const b = { left: document.querySelector("#to-data").getBoundingClientRect().left, right: Math.max(...[...document.querySelectorAll("#to-data, #to-data *")].filter((x) => x.getClientRects().length && !x.closest(".wide")).map((x) => x.getBoundingClientRect().right)) }, l = document.querySelector("#log-open").getBoundingClientRect(), m = [...document.querySelectorAll("#menu a")].pop().getBoundingClientRect(), t = document.querySelector(".top-rt").getBoundingClientRect(), W = document.documentElement.clientWidth;
        return { W, end: Math.round(b.right), over: b.right > W || document.documentElement.scrollWidth > W, hit: l.right > b.left + 1 || (m.top < t.bottom && m.right > t.left + 1) }; });
      if (r.over || r.hit) problems.push(`너비 ${w}: 위 줄이 넘치거나 겹침 ${JSON.stringify(r)}`);
      if (process.env.E2E_SHOTS) await page.screenshot({ path: `${OUT}top_${w}.png`, clip: { x: 0, y: 0, width: w, height: 100 } });
    }
    await page.setViewportSize(was);
    await page.evaluate(() => { document.querySelector("#newprob").hidden = true; document.querySelector("#cloudfail").hidden = true; document.querySelector("#asof").innerHTML = window.__asof; });
  });
}

/** 주간·월간·연간 보고서의 「넣을 항목」 첫 줄을 화면에서 눌러 고르고 뺀다: 보고서에 들어갔다 없어지는지(2026-12-27 확장 없는 기기에서 칸이 막혀 있던 일). */
async function pickExtras(page, problems) {
  // 주간에는 넣을 항목이 없다(「실제로 쓸 수 있는 자금」은 월간에만, 2026-12-30): 빈 칸이 뜨지 않는지만 본다.
  await page.evaluate(() => { location.hash = "#report/week"; }); await page.waitForTimeout(500);
  if (await page.locator("#report-side li[data-extra]").count()) problems.push("#report/week: 주간에 넣을 항목이 보임");
  for (const k of ["month", "year"]) {
    await page.evaluate((h) => { location.hash = h; }, `#report/${k}`); await page.waitForTimeout(500);
    const box = page.locator("#report-side li[data-extra] > input").first(), n = () => page.locator("#report .report-doc h2").count(), was = await n();
    if (await box.isDisabled()) { problems.push(`#report/${k}: 「보고서에 넣을 항목」 칸이 막혀 있음`); continue; }
    await box.click(); await page.waitForTimeout(400);
    if (!(await box.isChecked()) || (await n()) !== was + 1) problems.push(`#report/${k}: 골라도 보고서에 들어가지 않음`);
    await box.click(); await page.waitForTimeout(400);
    if ((await box.isChecked()) || (await n()) !== was) problems.push(`#report/${k}: 빼도 보고서에 남음`);
  }
}

/** 확장이 없는 기기: 「확장 받기」 안내 + 읽기 전용 보기(/api/latest). */
async function withoutExtension(vp) {
  const { page, log } = await openPage(vp, { extension: false });
  await step(`확장 없음 · ${vp.name} · 읽기 전용 보기`, page, log, async (problems) => {
    await page.goto(srv.url + "/#data");
    await waitReady(page, problems);
    const s = await page.evaluate(() => ({
      status: document.getElementById("status")?.textContent ?? "",
      asof: document.getElementById("asof")?.textContent ?? "",
      ver: document.getElementById("extget-ver")?.textContent ?? "",
      extget: visible(document.getElementById("extget")),
      link: document.getElementById("extget-link")?.getAttribute("href") ?? "",
      collect: (document.getElementById("collect"))?.disabled ?? null,
    }));
    if (!s.extget) problems.push("「확장 받기」 칸이 보이지 않음");
    if (!/설치 안 됨/.test(s.ver)) problems.push(`확장 받기 버전 글이 「설치 안 됨」이 아님: ${s.ver}`);
    if (!/\.zip$/.test(s.link)) problems.push(`확장 내려받기 링크가 zip 이 아님: ${s.link}`);
    if (!/읽기 전용 보기/.test(s.status)) problems.push(`읽기 전용 보기 안내가 없음: ${s.status}`);
    // 제목 옆 설명은 한 줄(사용자 2026-12-28). 휴대폰은 폭이 좁아 이어서 흐른다.
    if (vp.name === "pc") { const l = await page.evaluate(() => { const e = document.getElementById("status"); return { h: e.getBoundingClientRect().height, cut: e.scrollWidth > e.clientWidth + 1 }; }); if (l.h > 26 || l.cut) problems.push(`자료 제목 옆 설명이 한 줄이 아님 ${JSON.stringify(l)}`); }
    if (!/^읽기 전용/.test(s.asof)) problems.push(`위 줄 자료 기준에 「읽기 전용」이 없음: ${s.asof}`);
    if (!await page.evaluate(() => [...document.querySelectorAll("#asof *")].some((x) => x.getClientRects().length && /읽기 전용/.test(x.textContent)))) problems.push("위 줄에서 「읽기 전용」이 안 보임");
    if (s.collect !== true) problems.push("확장이 없는데 「자료 수집」 단추가 눌림");
    await checkRoute(page, ROUTES.find((x) => x.hash === "#data"), problems);
  });
  await step(`확장 없음 · ${vp.name} · 엑셀 업로드는 읽기 전용`, page, log, async (problems) => {
    await page.evaluate(() => { location.hash = "#data/upload"; }); await page.waitForTimeout(400);
    const s = await page.evaluate(() => ({ title: document.querySelector("#upload-sheet h2")?.textContent ?? "", row: document.querySelector('#upload-sheet tr[data-up="upload_fundplan"]')?.textContent ?? "",
      on: document.querySelectorAll('#upload [data-up-pick]:enabled, #upload [data-bk="restore"]:enabled, #upload [data-up-del]').length }));
    if (!/읽기 전용/.test(s.title) || s.on) problems.push(`저장되지 않는 일을 막지 않음 ${JSON.stringify(s)}`);
    if (!/보관만 합니다/.test(s.row)) problems.push(`클라우드에 올려 둔 자료가 「없음」으로 보임: ${s.row}`);
  });
  await step(`확장 없음 · ${vp.name} · 보고서에 넣을 항목 고르기`, page, log, async (problems) => {
    await pickExtras(page, problems);
    if (!/저장되지 않습니다/.test(await page.evaluate(() => document.querySelector("#report-side .ex-side")?.textContent ?? ""))) problems.push("고른 것이 저장되지 않는다는 안내가 없음");
    // 고른 것은 화면을 옮겨도 남고, 새로고침하면 저장된 대로 돌아간다.
    const go = async (h) => { await page.evaluate((x) => { location.hash = x; }, h); await page.waitForTimeout(500); }, box = page.locator("#report-side li[data-extra] > input").first();
    await go("#report/month"); await box.click(); await page.waitForTimeout(300); await go("#money"); await go("#report/month");
    if (!(await box.isChecked())) problems.push("다른 화면에 다녀오면 고른 것이 풀림");
    await page.reload(); await waitReady(page, problems); await go("#report/month");
    if (await box.isChecked()) problems.push("새로고침해도 저장된 대로 돌아가지 않음");
  });
  for (const hash of ["#today", "#today/month", "#today/todo", "#report/month"]) {
    await step(`확장 없음 · ${vp.name} · ${hash}`, page, log, async (problems) => {
      await page.evaluate((h) => { location.hash = h; }, hash);
      await checkRoute(page, ROUTES.find((x) => x.hash === hash), problems);
    });
  }
  await page.context().close();
}

// ───────────────────────────── 도우미

/** 다른 기기에서 고친 대표 보고 줄을 받아 올 때(클라우드 직접 정한 값): 받아 온 것은 오늘 고친 것이 아니므로
 *  업무일지에 「대표 보고 고침」을 남기지 않는다(2026-12-04: 받은 줄마다 일지를 따로 저장해 첫 화면을 23번 다시 그렸음). */
async function restoredEdits(vp) {
  const saved = { reportEdits: { "proj|E2E-없는-코드|planRevenue": { kind: "proj", key: "E2E-없는-코드", field: "planRevenue", value: 2000, orig: 1000, at: "2026-11-01T00:00:00.000Z" } } };
  const { page, log } = await openPage(vp, { extension: true, saved });
  await step(`확장 있음 · ${vp.name} · 받아 온 보고 고친 줄`, page, log, async (problems) => {
    await page.goto(srv.url + "/#today");
    await waitReady(page, problems);
    await page.waitForTimeout(1500);
    const n = log.worklogPosts.filter((b) => b.includes("대표 보고 고침")).length;
    if (n) problems.push(`받아 온 고친 줄을 오늘 고친 것으로 업무일지에 ${n}번 남김`);
  });
  await page.context().close();
}

/** 재작년 장부가 있으면 견주는 표에 재작년 칸이 생기고(2026-12-27), 칸이 늘어도 화면을 넘지 않는다. */
async function prev2Columns(vp) {
  const captures = makeCaptures(), parts = Object.values(captures.wehago_journal.parts), at = parts[0].at;
  const rows = parts.flatMap((p) => p.rows), Y = Math.max(...rows.map((r) => +String(r.da_date).slice(0, 4)));
  const past = (n) => ({ [`from=${Y - n}0101&to=${Y - n}1231`]: { at, rows: rows.filter((r) => +String(r.da_date).slice(0, 4) === Y).map((r) => ({ ...r, da_date: `${Y - n}${String(r.da_date).slice(4)}` })) } });
  captures.wehago_journal_prev = { label: "작년 분개장", parts: { ...past(1), ...past(2) } };
  const { page, log } = await openPage(vp, { extension: true, captures });
  for (const [hash, sel, want] of [["#results/pl", "#page-results", `${Y - 2}년 달마다`], ["#results/proj", "#page-results button[data-span]", `${Y - 2}년`], ["#report/year", ".kdoc", `${Y - 2}년 동기`], ["#watch", "table.csh-watch", "재작년"], ["#results/cost", "table.csh-cost", "재작년"]])
    await step(`확장 있음 · ${vp.name} · 재작년 칸 ${hash}`, page, log, async (problems) => {
      await page.goto(srv.url + "/" + hash);
      await waitReady(page, problems);
      await page.waitForFunction(([s, w]) => [...document.querySelectorAll(s)].some((e) => window.visible(e) && (e.innerText.includes(w) || !!e.querySelector(`[data-l*="${w}"]`))), [sel, want], { timeout: 5000 }).catch(() => problems.push(`「${want}」이 보이지 않음`));
      const over = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
      if (over > 0) problems.push(`가로로 ${over}px 넘침`);
      if (vp.name === "phone") return;
      for (const w of [1000, 1180, vp.width]) {   // 좁은 PC 에서도 머리글이 한 줄(칸 수를 정해 둔 격자)
        await page.setViewportSize({ width: w, height: vp.height });
        const tops = await page.evaluate(() => [...document.querySelectorAll("table.csh > thead > tr:first-child")].filter(window.visible).map((tr) => new Set([...tr.children].filter((c) => window.visible(c) && c.matches(".n")).map((c) => Math.round(c.getBoundingClientRect().bottom))).size));
        if (tops.some((n) => n > 1)) problems.push(`${w}px 에서 머리글이 두 줄로 나뉨`);
        const off = await page.evaluate(() => [...document.querySelectorAll("table.csh")].filter(window.visible).flatMap((t) => {
          const head = [...t.querySelectorAll(":scope > thead > tr:first-child > th")], row = [...t.querySelectorAll(":scope > tbody > tr:not(.xr)")].find((tr) => window.visible(tr) && tr.children.length === head.length);
          return row ? head.filter((c, i) => c.matches(".n") && window.visible(c) && window.visible(row.children[i]) && Math.abs(c.getBoundingClientRect().right - row.children[i].getBoundingClientRect().right) > 1).map((c) => c.textContent.trim()) : [];
        }));
        if (off.length) problems.push(`${w}px 에서 머리글과 숫자 칸이 어긋남: ${off.join(", ")}`);
      }
    });
  await page.context().close();
}

async function openPage(vp, { extension, saved = null, captures = makeCaptures() }) {
  const ctx = await browser.newContext({ viewport: { width: vp.width, height: vp.height }, locale: "ko-KR", timezoneId: "Asia/Seoul", ...(vp.name === "phone" ? { isMobile: true, hasTouch: true, deviceScaleFactor: 2 } : {}) });
  const page = await ctx.newPage();
  const log = { errors: [], unknownApi: [], worklogPosts: [] };
  page.on("console", (m) => { if (m.type() === "error") log.errors.push(`콘솔 오류: ${m.text()}${m.location()?.url ? ` (${m.location().url})` : ""}`); });
  page.on("pageerror", (e) => log.errors.push(`페이지 오류: ${e.message}`));
  // 화면 공통 함수(검사 쪽 evaluate 에서 씀)
  await page.addInitScript(() => {
    // 표 칸에서 한 낱말이 두 줄로 쪼개진 칸(글자마다 끊김). 낱말 = 한글·영문이 이어진 덩어리. 화면의 표만(보고서 종이·입력 칸은 뺌).
    // 칸 하나보다 긴 낱말(긴 상호 등, 열 자 넘음)은 넘칠 때만 끊는 것이 맞으므로 세지 않는다.
    window.__splitCells = (root) => [...root.querySelectorAll("th, td")].filter((c) => window.visible(c) && !c.closest(".kdoc, .report-doc") && !c.querySelector("table, input, select, textarea")).flatMap((c) => {
      const w = document.createTreeWalker(c, NodeFilter.SHOW_TEXT);
      for (let x; (x = w.nextNode()); ) for (const m of x.data.matchAll(/[가-힣A-Za-z]{2,10}(?![가-힣A-Za-z])/g)) {
        if (m.index && /[가-힣A-Za-z]/.test(x.data[m.index - 1])) continue;
        const r = document.createRange(); r.setStart(x, m.index); r.setEnd(x, m.index + m[0].length);
        const rs = [...r.getClientRects()].filter((q) => q.width > 0);
        if (rs.length > 1 && rs.some((q) => q.top >= rs[0].bottom - 2)) return [`${c.closest("table")?.className ?? ""}「${c.textContent.trim().slice(0, 14)}」`];
      }
      return [];
    });
    window.visible = (el) => !!el && !!(el.offsetWidth || el.offsetHeight || el.getClientRects().length) && getComputedStyle(el).visibility !== "hidden";
  });
  if (extension) await fakeExtension(page, captures);
  await fakeApi(page, { latest: makeLatest(), extension, saved, inbox: INBOX, log });
  return { page, log };
}

/** 첫 그리기(확장·클라우드 자료 받기 → 다시 계산)가 끝날 때까지: 위 줄 자료 기준 시각이 채워지고 대표 보고가 그려짐. */
async function waitReady(page, problems) {
  try {
    await page.waitForFunction(() => /\d+:\d\d|읽기 전용/.test(document.getElementById("asof")?.textContent ?? "") && !!document.querySelector("#report-list .rep-nav"), null, { timeout: 15000 });
  } catch { problems.push("15초 안에 첫 화면 계산이 끝나지 않음(위 줄 자료 기준 시각·보고서 목록이 비어 있음)"); }
}

async function checkRoute(page, route, problems) {
  const r = page.viewportSize().width > 860 ? { ...route, ...route.pc } : route;
  try {
    await page.waitForFunction((r) => {
      const pg = document.getElementById(`page-${r.page}`);
      if (!pg || pg.hidden) return false;
      const headText = [...pg.querySelectorAll("h1, h2")].filter(visible).map((h) => h.textContent).join(" ");
      return headText.includes(r.title);
    }, r, { timeout: 8000 });
  } catch { problems.push(`쪽 #page-${r.page} 가 안 보이거나 제목 「${r.title}」이 없음`); }
  await page.waitForTimeout(250);   // 높이 맞추기(fit.ts)·늦은 그리기
  const s = await page.evaluate((r) => {
    const out = [];
    const pg = document.getElementById(`page-${r.page}`);
    const others = [...document.querySelectorAll("main > .page")].filter((p) => p !== pg && !p.hidden).map((p) => p.id);
    if (others.length) out.push(`다른 쪽도 보임: ${others.join(", ")}`);
    if (r.must) { const el = document.querySelector(r.must); if (!visible(el) || !el.textContent.trim()) out.push(`${r.must} 가 비었거나 안 보임`); }
    if (r.has && !document.querySelector(r.has)?.textContent.trim()) out.push(`${r.has} 가 그려지지 않음`);
    // 메뉴 이름과 화면 제목이 같아야 한다(사용자 2026-12-02 「요약 할일에 회사 현황이 나오잖아」). 보고서 보기처럼 제목 줄을 숨긴 화면은 뺀다.
    const h1 = [...pg.querySelectorAll(":scope > .page-head h1")].filter(visible)[0];
    const cur = document.querySelector('[data-tab][aria-current="page"] b');
    if (h1 && cur && h1.textContent.trim() !== cur.textContent.trim()) out.push(`메뉴 「${cur.textContent.trim()}」과 화면 제목 「${h1.textContent.trim()}」이 다름`);
    if (r.cur && !document.querySelector(`[data-tab="${r.cur}"][aria-current="page"]`)) out.push(`메뉴 「${r.cur}」에 불이 안 켜짐`);
    for (const q of r.notIn ?? []) if (document.querySelector(q)) out.push(`있으면 안 되는 것이 있음: ${q}`);
    if (r.table && ![...document.querySelectorAll(`${r.table} table`)].some(visible)) out.push(`${r.table} 안에 보이는 표가 없음`);
    // 쪽으로 나눈 표에 보이는 줄이 하나도 없으면 안 된다(쪽 크기가 0 이 되어 줄이 모두 숨던 오류, 2026-12-02).
    for (const t of [...(pg?.querySelectorAll("table[data-paged]") ?? [])].filter(visible)) if (t.tBodies[0]?.rows.length && ![...t.tBodies[0].rows].some(visible)) out.push(`쪽으로 나눈 표에 보이는 줄이 없음: ${t.className || t.parentElement?.id || "표"}`);
    const text = pg?.innerText ?? "";
    for (const w of ["NaN", "undefined", "[object Object]", "Infinity"]) if (text.includes(w)) out.push(`화면에 「${w}」 글자가 있음: …${text.slice(Math.max(0, text.indexOf(w) - 30), text.indexOf(w) + 20).replace(/\s+/g, " ")}…`);
    // 가로 넘침. 이 사이트는 body·main 이 overflow:hidden(화면 높이 고정, fit.ts)이라 문서 scrollWidth 만으로는 넘침이 안 잡히고
    // 넘친 것이 잘려 보이지 않는다. 그래서 ⓐ 문서 scrollWidth ≤ 창 너비 ⓑ 보이는 쪽 안의 요소가 본문(main) 오른쪽 끝을 넘지 않음을 함께 본다.
    // 표 감싸개(.tw 등 overflow-x 가 auto·scroll·hidden 인 칸) 안에서 옆으로 밀리는 것은 허용한다. 높이 맞추기 칸(.fit-scroll)과 main 은 감싸개로 치지 않는다.
    // 창 너비는 clientWidth: 휴대폰 흉내에서는 넘친 만큼 innerWidth 도 늘어나 넘침이 가려졌다(2026-12-25 위 줄).
    const W = document.documentElement.clientWidth, sw = document.documentElement.scrollWidth, slack = r.slack;
    if (sw > W + slack) out.push(`문서가 가로로 넘침: scrollWidth ${sw} > 창 ${W}`);
    const main = document.querySelector("main"), mr = main.getBoundingClientRect(), ms = getComputedStyle(main);
    const right = Math.min(W, mr.right - parseFloat(ms.paddingRight)), left = Math.max(0, mr.left + parseFloat(ms.paddingLeft));   // main 의 글 칸(안쪽 여백 뺀 곳)
    const name = (el) => el.tagName.toLowerCase() + (el.id ? `#${el.id}` : "") + (el.classList.length ? `.${[...el.classList].slice(0, 3).join(".")}` : "")
      + (el.tagName === "TABLE" ? `「${(el.querySelector("th")?.textContent ?? "").trim().slice(0, 10)}」` : "");   // 표는 첫 머리 칸 글로 알아보게
    const wrapped = (el) => { for (let a = el.parentElement; a && a !== main; a = a.parentElement) { if (a.classList.contains("fit-scroll")) continue; const o = getComputedStyle(a).overflowX; if (o !== "visible") return true; } return false; };
    const off = [...pg.querySelectorAll("*")].filter((el) => {
      if (!visible(el)) return false;
      const b = el.getBoundingClientRect();
      if (b.width < 2 || b.height < 2) return false;   // 화면 읽기용 숨김 글(.vh 등)
      return (b.right > right + slack || b.left < left - slack) && !wrapped(el);
    });
    const outer = off.filter((el) => !off.includes(el.parentElement));   // 넘친 덩어리의 가장 바깥 것만
    for (const el of outer.slice(0, 8)) { const b = el.getBoundingClientRect(); out.push(`본문이 가로로 넘침(본문 칸 ${Math.round(left)}~${Math.round(right)}px): ${name(el)}[${Math.round(b.left)}~${Math.round(b.right)}]`); }
    if (outer.length > 8) out.push(`본문이 가로로 넘침: 그 밖에 ${outer.length - 8}개`);
    // 휴대폰(860px 이하)은 쪽 전체가 위아래로 흐른다(사용자 2026-12-05 시안 A 「아래 메뉴만 고정」): 본문 안에 따로 위아래로 구르는 칸이 없어야 한다.
    if (W <= 860) {
      const rollers = [...main.querySelectorAll("*")].filter((el) => visible(el) && !el.closest("dialog, .drawer, textarea, select, .find-list") && /auto|scroll/.test(getComputedStyle(el).overflowY) && el.scrollHeight > el.clientHeight + 4);
      for (const el of rollers.slice(0, 4)) out.push(`휴대폰 본문 안에 따로 구르는 칸: ${name(el)} ${el.clientHeight}/${el.scrollHeight}px`);
      for (const q of [...pg.querySelectorAll(".gist-box td.q")].filter(visible).slice(0, 3)) if (q.getBoundingClientRect().width < main.clientWidth * 0.45) out.push(`휴대폰 보고 요약 「확인할 것」 칸이 좁음: ${Math.round(q.getBoundingClientRect().width)}px`);
      for (const td of [...pg.querySelectorAll("[data-own='cash'] table tbody td:first-child")].filter(visible).slice(0, 6)) if (/~/.test(td.textContent) && td.getClientRects().length && (() => { const r = document.createRange(); r.selectNodeContents(td); return new Set([...r.getClientRects()].map((x) => Math.round(x.top))).size > 1; })()) out.push(`휴대폰 주별 예상 날짜 칸이 여러 줄: ${td.textContent.trim()}`);
    }
    // 내려도 붙어 있는 표 제목 줄(position: sticky)은 바탕이 차 있어야 한다: 비어 있으면 내릴 때 아래 내용과 글자가 겹쳐 보인다(2026-12-02 대량이체 파일).
    const clear = (c) => c === "transparent" || /^rgba\(.*,\s*0\)$/.test(c);
    const bare = [...pg.querySelectorAll("thead th")].filter((th) => visible(th) && getComputedStyle(th).position === "sticky" && clear(getComputedStyle(th).backgroundColor));
    // 표 칸의 낱말이 글자 단위로 쪼개지면 안 된다(이름 칸이 한 글자 너비로 눌려 세로로 쌓이던 오류, 사용자 2026-12-26).
    const split = window.__splitCells(pg);
    if (split.length) out.push(`표 칸의 낱말이 줄 사이에서 쪼개짐 ${split.length}칸: ${split.slice(0, 3).join(" / ")}`);
    if (bare.length) out.push(`붙어 있는 표 제목 줄에 바탕이 없음(내리면 내용과 겹침): ${name(bare[0].closest("table"))} 등 ${bare.length}칸`);
    return out;
  }, { ...r, slack: SLACK });
  problems.push(...s);
}

/** 서랍·창이 열리는 움직임(transform .18s)이 끝날 때까지 기다린다. 정해 둔 시간만 쉬면 느린 CI 에서 움직이는 중에 재서 「화면 밖」으로 잘못 나온다(2026-12-17 배포 검사). */
async function settled(page, sel) {
  await page.waitForFunction((s) => { const el = document.querySelector(s); return !!el && el.getAnimations({ subtree: false }).every((a) => a.playState !== "running" && !a.pending); }, sel, { timeout: 5000 });
}

/** 한 검사: 그동안 난 콘솔·페이지 오류와 모르는 API 를 함께 본다. 실패하면 스크린샷. */
async function step(name, page, log, fn) {
  log.errors.length = 0; log.unknownApi.length = 0;
  const problems = [];
  try { await fn(problems); } catch (e) { problems.push(`검사 중 예외: ${e.message}`); }
  await page.waitForTimeout(50);
  problems.push(...log.errors, ...log.unknownApi.map((x) => `검사에 없는 API 요청: ${x}`));
  const known = [];
  for (let i = problems.length - 1; i >= 0; i--) {
    const k = KNOWN.find((k) => k.where === name && k.match.test(problems[i]));
    if (k) { known.unshift(`${problems[i]} — ${k.note}`); knownSeen.add(k); problems.splice(i, 1); }
  }
  const res = { name, ok: problems.length === 0, problems, known };
  if (!res.ok || known.length) {
    res.shot = `${OUT}${name.replace(/[^\w가-힣]+/g, "_")}.png`;
    await page.screenshot({ path: res.shot, fullPage: true }).catch(() => { res.shot = undefined; });
  }
  console.log(`${res.ok ? "✓" : "✗"} ${name}${known.length ? ` (알려진 문제 ${known.length})` : ""}`);
  results.push(res);
}

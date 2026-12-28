// 그려진 화면에서 읽기 어려운 긴 글을 찾는다(docs/design/STANDARD.md 4절, 사용자 2026-12-28 「증상만 덮지 말고 근원을 고쳐」).
// 글이 어느 파일에서 만들어졌든 화면에 나온 결과를 보므로, 코드를 읽는 how.guard.test.ts 가 못 보는 「변수로 받은 글」도 잡는다.
//   npm run build && npm run e2e:text                      가짜 자료(GitHub 자동 검사)
//   E2E_LATEST=<latest.json> [E2E_WORKLOG=<worklog.json>] npm run e2e:text   실제 자료(머지 전). 글은 찍지 않고 자리와 길이만 찍는다(E2E_SHOW=<파일>: 글까지 그 파일에)
// 화면마다 접힌 줄·표·근거 서랍을 모두 펴고, 문장 둘 이상이면 60자, 아니면 90자를 넘는 한 덩어리 글이 있으면 종료 코드 1.
import { createRequire } from "node:module";
import { existsSync, readFileSync, writeFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { fakeApi, fakeExtension, startServer } from "./server.mjs";
import { INBOX, makeCaptures } from "./fixtures.mjs";

const { chromium } = createRequire(import.meta.url)("playwright");
const ROOT = process.env.E2E_DIST || fileURLToPath(new URL("../dist", import.meta.url));
if (!existsSync(`${ROOT}/index.html`)) { console.error("dist/index.html 이 없습니다. 먼저 npm run build"); process.exit(2); }
const read = (p) => (p ? JSON.parse(readFileSync(p, "utf8")) : null);
const latest = read(process.env.E2E_LATEST), worklog = read(process.env.E2E_WORKLOG);

const ROUTES = ["today", "today/month", "today/todo", "log", "log/report", "money/cash", "money/in", "money/req", "money/pchg", "money/pay", "results/pl", "results/cost", "watch", "results/proj", "results/clients",
  "closing/fs", "closing/law", "closing/tax", "closing/credits", "closing/cash", "closing/credit", "closing/budget", "closing/pay", "closing/vals", "data", "data/sources", "data/checks", "data/upload", "data/docs", "reports", "report/week", "report/month", "mgmt/week", "mgmt/month"];
/** 그대로 두는 글과 까닭. 새 글을 여기에 넣어 지나가게 하지 말고, 만드는 쪽에서 줄로 나눈다(calc/how.ts linesOf·howRows). */
const KEEP = {
  ".kdoc:not(.mgdoc)": "대표 보고서·업무 보고 문서(인쇄 양식)",
  ".csh-rq td.t, .mgdoc td.raw": "지급 요청에 사람이 적은 내용과 본인이 고친 값(원문)",
  "#report-edits": "본인이 고친 보고서 글의 원래 값과 고친 값",
  "#data-foot": "자료마다 받은 때를 이은 기준 시각 줄",
};
const LIMIT = { one: 90, many: 60 };

/** 화면 안에서 도는 찾기. 줄(.say 안의 칸)과 글칸을 하나씩 본다. 이름만 늘어놓은 목록(쉼표·가운뎃점으로 나눈 낱말)은 지나간다. */
const scan = ({ keep, limit }) => {
  const INLINE = new Set(["B", "SPAN", "STRONG", "SMALL", "EM", "A", "I", "BR", "CODE", "BUTTON", "MARK", "SUP", "SUB"]);
  const line = (n) => n.classList?.contains("say") || n.parentElement?.classList.contains("say");
  const inline = (n) => n.nodeType === 3 || (n.nodeType === 1 && INLINE.has(n.nodeName) && !line(n) && getComputedStyle(n).display.startsWith("inline"));
  const at = (e) => { const a = []; for (let x = e; x && a.length < 5; x = x.parentElement) { a.unshift(x.tagName.toLowerCase() + (typeof x.className === "string" && x.className.trim() ? "." + x.className.trim().split(/\s+/).slice(0, 2).join(".") : "") + (x.id && !/\d{3}/.test(x.id) ? `#${x.id}` : "")); if (x.id) break; } return a.join(" > "); };
  const out = [];
  for (const e of document.querySelectorAll("body *")) {
    if (!e.firstChild || !e.getClientRects().length || inline(e) || e.closest(`script, style, template, select, textarea, svg, ${keep}`)) continue;
    // 이 칸에 바로 놓인 글: 블록이 끼면 거기서 끊긴다.
    let t = "";
    const flush = () => { const s = t.replace(/\s+/g, " ").trim(); t = ""; const many = (s.match(/[가-힣)」]\.(?=\s)/g) ?? []).length > 0, words = s.split(/, | · /); if (!many && words.length > 3 && s.length / words.length < 20) return; if (s.length > (many ? limit.many : limit.one)) out.push([at(e), s]); };
    const walk = (n) => { for (const c of n.childNodes) { if (c.nodeName === "BR") flush(); else if (c.nodeType === 3) t += c.data; else if (inline(c)) walk(c); else if (c.nodeType === 1) flush(); } };
    walk(e); flush();
  }
  // 쪽 제목 옆 글은 잘리지 않는 한 줄(사용자 2026-12-28 「맨 위에 자료에 설명은 한줄로 하게 해」).
  for (const e of document.querySelectorAll(".page-head > .meta")) {
    if (!e.getClientRects().length || !e.textContent.trim()) continue;
    const r = document.createRange(); r.selectNodeContents(e);
    const tops = new Set([...r.getClientRects()].filter((x) => x.width > 1).map((x) => Math.round((x.top + x.bottom) / 2 / 8)));
    if (tops.size > 1 && r.getBoundingClientRect().height > 26 || e.scrollWidth > e.clientWidth + 1) out.push([`제목 옆 글이 한 줄이 아님 ${at(e)}`, e.textContent.trim()]);
  }
  // 줄로 나눈 글이 제 칸 밖으로 나가 옆 글자와 겹치는 곳.
  for (const e of document.querySelectorAll(".say > span, .ln")) {
    const box = e.closest("td, th, li, dd, p"); if (!box || !e.getClientRects().length || e.closest(keep)) continue;
    const r = document.createRange(); r.selectNodeContents(e);
    if (r.getBoundingClientRect().right > box.getBoundingClientRect().right + 2) out.push([`칸을 넘음 ${at(box)}`, e.textContent.trim()]);
  }
  return out;
};

const srv = await startServer(ROOT), browser = await chromium.launch(), started = Date.now(), found = new Map();
let failed = "";
try {
  const page = await (await browser.newContext({ viewport: { width: 1440, height: 900 }, locale: "ko-KR", timezoneId: "Asia/Seoul" })).newPage();
  page.on("dialog", (d) => d.dismiss());
  const log = { errors: [], unknownApi: [], worklogPosts: [] };
  if (!latest) await fakeExtension(page, makeCaptures());
  await fakeApi(page, latest ? { latest, saved: { settings: latest.settings, checkFixes: latest.checkFixes, reportEdits: latest.reportEdits ?? {} }, log } : { extension: true, inbox: INBOX, log });
  if (worklog) await page.route("**/api/worklog", (r) => (r.request().method() === "GET" ? r.fulfill({ json: { status: 200, data: worklog, generation: "1" } }) : r.fulfill({ json: { status: 200, generation: "2" } })));
  await page.goto(`${srv.url}/#today`);
  await page.waitForSelector("#check-week table.rck", { timeout: 90000 });
  await page.waitForTimeout(2000);
  const look = async (where) => { for (const [at, text] of await page.evaluate(scan, { keep: Object.keys(KEEP).join(", "), limit: LIMIT })) { const k = `${at}|${text.replace(/[\d,.]+/g, "#")}`; if (!found.has(k)) found.set(k, { where, at, text }); } };

  // 찾기 자체를 먼저 시험한다: 긴 글은 잡고, 줄로 나눈 같은 글은 지나가야 한다.
  const probe = await page.evaluate(() => { const l = "가".repeat(50) + "입니다."; document.body.insertAdjacentHTML("beforeend", `<div id="e2e-probe"><p>${l} ${l}</p><p><span class="say"><span>${l}</span> <span>${l}</span></span></p></div>`); return l; });
  const seen = (await page.evaluate(scan, { keep: Object.keys(KEEP).join(", "), limit: LIMIT })).filter(([, t]) => t.includes(probe));
  if (seen.length !== 1) throw new Error(`찾기 시험: 긴 글 1개를 잡아야 하는데 ${seen.length}개`);
  await page.evaluate(() => document.querySelector("#e2e-probe").remove());

  for (const h of ROUTES) {
    await page.evaluate((x) => { location.hash = x; }, h);
    await page.waitForTimeout(700);
    await look(h);
    for (let k = 0; k < 4; k++) {   // 펼친 안에 또 접힌 것이 있다
      const n = await page.evaluate(() => {
        let n = 0; const pg = [...document.querySelectorAll('[id^="page-"]')].find((x) => x.getClientRects().length);
        for (const d of pg?.querySelectorAll("details:not([open])") ?? []) { d.open = true; n++; }
        for (const c of pg?.querySelectorAll('.caret[aria-expanded="false"], .fold-b[aria-expanded="false"]') ?? []) { if (c.dataset.e2e) continue; c.dataset.e2e = "1"; c.click(); n++; }
        return n;
      });
      if (!n) break;
      await page.waitForTimeout(500); await look(h);
    }
    // 근거 서랍: 숫자마다 여는 창. 같은 셈은 글이 같아 화면마다 앞쪽 120개까지만 연다.
    const proofs = await page.evaluate(() => { const pg = [...document.querySelectorAll('[id^="page-"]')].find((x) => x.getClientRects().length); return [...new Set([...(pg?.querySelectorAll("[data-proof]") ?? [])].map((x) => x.dataset.proof))].slice(0, 120); });
    for (const id of proofs) { await page.evaluate((x) => { const all = [...document.querySelectorAll("[data-proof]")].filter((e) => e.dataset.proof === x); (all.find((e) => e.getClientRects().length) ?? all[0])?.click(); }, id); await page.waitForTimeout(25); await look(`${h} 근거`); }
    if (proofs.length) await page.keyboard.press("Escape");
    if (process.env.E2E_SHOW) console.error(h, proofs.length, found.size);
  }
} catch (e) { failed = latest ? e?.name ?? "오류" : e?.message ?? "오류"; } finally { await browser.close(); await srv.close(); }

const bad = [...found.values()], secs = ((Date.now() - started) / 1000).toFixed(1);
if (process.env.E2E_SHOW) writeFileSync(process.env.E2E_SHOW, JSON.stringify(bad, null, 1));
for (const x of bad) console.log(`✗ #${x.where}: ${x.at} · ${x.text.length}자${latest ? "" : ` 「${x.text}」`}`);
if (failed) console.log(`검사를 끝내지 못했습니다: ${failed}`);
console.log(`긴 글 검사: 화면 ${ROUTES.length}개, 나누지 않은 긴 글 ${bad.length}개, ${secs}초`);
process.exit(failed ? 2 : bad.length ? 1 : 0);

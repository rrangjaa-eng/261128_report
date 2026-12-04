// 겉모양 그대로 검사: CSS 를 정리(합치기·!important 없애기)하기 전·후의 두 화면(dist)을 같은 가짜 자료로 열고,
// 모든 요소(::before·::after 포함)의 계산된 스타일(getComputedStyle 전부)을 견준다. 하나라도 다르면 어디·무엇이 다른지 적고 종료 코드 1.
//   node e2e/style-diff.mjs <전 dist 폴더> <후 dist 폴더>
// 안 보이는(display:none) 덩이는 그 요소만 보고 속은 건너뛴다(속은 그 덩이가 보이는 주소에서 본다).
// 화면: PC 1280·1920, 휴대폰 390 에서 아래 주소들 + 보고서 4종은 인쇄(print) 모양도. 마우스를 올린 모양(:hover)·열린 창은 보지 않는다.
import { createRequire } from "node:module";
import { resolve } from "node:path";
import { startServer } from "./server.mjs";
import { makeCaptures, makeLatest } from "./fixtures.mjs";

const { chromium } = createRequire(import.meta.url)("playwright");
const [A, B] = process.argv.slice(2).map((p) => resolve(p));
if (!A || !B) { console.error("쓰기: node e2e/style-diff.mjs <전 dist> <후 dist>"); process.exit(2); }

const VPS = [{ name: "pc", width: 1280, height: 800 }, { name: "wide", width: 1920, height: 1080 }, { name: "phone", width: 390, height: 844 }];
const HASHES = ["#today", "#today/todo", "#log", "#log/todo", "#log/past", "#log/flow", "#log/report",
  "#money", "#money/req", "#money/cash", "#money/in", "#money/pay", "#money/pchg", "#results", "#results/proj", "#results/pl", "#results/cost", "#results/clients",
  "#reports", "#closing", "#closing/pay", "#closing/law", "#data", "#data/checks", "#data/sources", "#data/upload",
  "#report/week", "#report/month", "#report/year", "#mgmt/week", "#mgmt/month"];
// SD_ONLY="#money,#closing" 처럼 주면 그 주소만, SD_VP="pc" 처럼 주면 그 크기만 본다(고치는 중에 빨리 볼 때).
const ONLY = process.env.SD_ONLY?.split(","), VPONLY = process.env.SD_VP?.split(",");
const PRINT = new Set(["#report/week", "#report/month", "#report/year", "#mgmt/week", "#mgmt/month"]);

const captures = makeCaptures(), latest = makeLatest();
const browser = await chromium.launch();
const [sa, sb] = await Promise.all([startServer(A), startServer(B)]);
let diffs = 0, checked = 0;
try {
  for (const vp of VPS.filter((v) => !VPONLY || VPONLY.includes(v.name))) {
    const [pa, pb] = await Promise.all([open(sa.url, vp), open(sb.url, vp)]);
    for (const h of HASHES.filter((x) => !ONLY || ONLY.includes(x))) for (const media of PRINT.has(h) ? ["screen", "print"] : ["screen"]) {
      const [ma, mb] = await Promise.all([pa, pb].map((p) => go(p, h, media)));
      checked++;
      const keys = [...new Set([...Object.keys(ma), ...Object.keys(mb)])].filter((k) => ma[k] !== mb[k]);
      if (!keys.length) { console.log(`✓ ${vp.name} ${h} ${media} (${Object.keys(ma).length}개 요소)`); continue; }
      diffs += keys.length;
      console.log(`✗ ${vp.name} ${h} ${media}: 다른 요소 ${keys.length}개`);
      // 크기·자리만 바뀐 요소(바뀐 자식을 품은 부모)는 뒤로 미루고, 다른 속성이 바뀐 요소(원인)를 먼저 보인다.
      const [da, db] = await Promise.all([pa, pb].map((p) => p.evaluate(detail, keys.slice(0, 400))));
      const SIZE = /^(block-size|inline-size|height|width|min-|max-|perspective-origin|transform-origin|inset-|top|bottom|left|right)/;
      const ch = (k) => (da[k] && db[k] ? Object.keys(da[k]).filter((p) => da[k][p] !== db[k][p]) : []);
      const cause = (k) => !da[k] || !db[k] || ch(k).some((p) => !SIZE.test(p.replace(/^::(before|after) /, "")));
      const show = [...keys.slice(0, 400).filter(cause), ...keys.slice(0, 400).filter((k) => !cause(k))].slice(0, 8);
      for (const k of show) {
        if (!da[k] || !db[k]) { console.log(`    ${k}: ${da[k] ? "후에 없음" : "전에 없음"}`); continue; }
        const props = ch(k).sort((x, y) => SIZE.test(x) - SIZE.test(y));
        console.log(`    ${k}: ${props.slice(0, 6).map((p) => `${p} ${da[k][p]} → ${db[k][p]}`).join("; ")}`);
      }
    }
    await pa.context().close(); await pb.context().close();
  }
} finally {
  await browser.close(); await sa.close(); await sb.close();
}
console.log(diffs ? `\n다름: ${diffs}개 요소` : `\n같음: ${checked}개 화면, 모든 요소의 계산된 스타일이 같습니다.`);
process.exit(diffs ? 1 : 0);

async function open(url, vp) {
  const ctx = await browser.newContext({ viewport: { width: vp.width, height: vp.height }, locale: "ko-KR", timezoneId: "Asia/Seoul",
    ...(vp.name === "phone" ? { isMobile: true, hasTouch: true } : {}) });
  const page = await ctx.newPage();
  await page.addInitScript((captures) => {
    const runtime = { lastError: undefined, sendMessage(_id, msg, cb) {
      const t = msg && msg.type;
      const v = t === "ping" ? { ok: true, version: "9.9.9" } : t === "getAll" ? { ok: true, captures: structuredClone(captures) }
        : t === "status" ? { ok: true, running: false, finishedAt: "", steps: [] } : t === "collect" ? { ok: true, started: false }
        : t === "restore" ? { ok: true } : t === "law" ? { status: 503, error: "검사용 확장" } : undefined;
      setTimeout(() => cb(v), 5);
    } };
    window.chrome = Object.assign(window.chrome || {}, { runtime });
  }, captures);
  await page.route("**/api/**", (route) => {
    const p = new URL(route.request().url()).pathname, get = route.request().method() === "GET";
    const body = p === "/api/me" ? { email: "tester@example.com" }
      : p === "/api/worklog" || p === "/api/accounts" ? (get ? { status: 200, data: null, generation: "0" } : { status: 200, generation: "1" })
      : p === "/api/saved-values" ? { status: 200, name: "latest", madeAt: null, checkFixes: {}, settings: {}, reportEdits: {} }
      : p === "/api/saved-points" ? { status: 200, points: [] }
      : p === "/api/planlog" ? { status: 200, more: false, log: { version: 1, from: "2026-11-30T00:00:00.000Z", at: "2026-11-30T00:00:00.000Z", last: "", lines: {} } }
      : p === "/api/latest" ? null : { status: 200 };
    return route.fulfill({ status: body ? 200 : 404, contentType: "application/json; charset=utf-8", body: JSON.stringify(body ?? { error: "없음" }) });
  });
  await page.goto(url + "/#today");
  await page.waitForFunction(() => /수집|읽기 전용/.test(document.getElementById("asof")?.textContent ?? "") && !!document.querySelector("#report-list table"), null, { timeout: 20000 });
  return page;
}

/** 주소로 가서 화면이 자리 잡은 뒤, 요소마다 계산된 스타일의 지문을 받는다(키 = 문서 안 위치). */
async function go(page, hash, media) {
  await page.emulateMedia({ media });
  await page.evaluate((h) => { location.hash = h; }, hash);
  // 높이 맞추기·늦은 그리기가 끝나 두 번 잇달아 같은 지문이 나올 때까지 기다린다.
  let prev = null;
  for (let i = 0; i < 6; i++) {
    await page.waitForTimeout(400);
    const cur = await walk(page);
    if (prev && JSON.stringify(cur) === JSON.stringify(prev)) return cur;
    prev = cur;
  }
  return prev;
}

function walk(page) {
  return page.evaluate(() => {
    const out = {};
    const fnv = (s) => { let h = 2166136261; for (let i = 0; i < s.length; i++) h = Math.imul(h ^ s.charCodeAt(i), 16777619); return (h >>> 0).toString(36); };
    const sig = (cs) => { let s = ""; for (let i = 0; i < cs.length; i++) s += cs[i] + ":" + cs.getPropertyValue(cs[i]) + ";"; return s; };
    const walk = (el, key) => {
      // ::before·::after 는 content 가 있을 때만 그려지므로 그때만 본다(모든 요소에서 보면 세 배 느려짐).
      const pse = (p) => { const cs = getComputedStyle(el, p); return cs.content === "none" ? "" : sig(cs); };
      out[key] = fnv(sig(getComputedStyle(el)) + "|" + pse("::before") + "|" + pse("::after"));
      if (getComputedStyle(el).display === "none") return;   // 안 보이는 덩이의 속은 그 덩이가 보이는 화면에서 본다
      [...el.children].forEach((c, i) => walk(c, `${key}>${c.tagName.toLowerCase()}${c.id ? "#" + c.id : ""}:${i}`));
    };
    walk(document.documentElement, "html");
    return out;
  });
}

/** 다른 요소의 속성값(본체·::before·::after)을 자세히. */
function detail(keys) {
  const find = (key) => key.split(">").slice(1).reduce((el, part) => el?.children[+part.split(":").at(-1)], document.documentElement);
  const props = (cs, pre) => { const o = {}; for (let i = 0; i < cs.length; i++) o[pre + cs[i]] = cs.getPropertyValue(cs[i]); return o; };
  const out = {};
  for (const k of keys) {
    const el = find(k);
    if (el) out[k] = { ...props(getComputedStyle(el), ""), ...props(getComputedStyle(el, "::before"), "::before "), ...props(getComputedStyle(el, "::after"), "::after ") };
  }
  return out;
}

// 겉모양 그대로 검사: CSS 를 정리(합치기·!important 없애기)하기 전·후의 두 화면(dist)을 같은 가짜 자료로 열고,
// 모든 요소(::before·::after 포함)의 계산된 스타일(getComputedStyle 전부)을 견준다. 하나라도 다르면 어디·무엇이 다른지 적고 종료 코드 1.
//   node e2e/style-diff.mjs <전 dist 폴더> <후 dist 폴더>
// SD_LOOK=1 이면 계산된 스타일 전부 대신 자리·크기와 그리는 속성만 본다(효과 없는 선언을 지운 정리용).
// 안 보이는(display:none) 덩이는 그 요소만 보고 속은 건너뛴다(속은 그 덩이가 보이는 주소에서 본다).
// 화면: PC 1280·1920, 태블릿 768, 휴대폰 390, 낮은 화면 1280×480 에서 아래 주소들 + 보고서 4종은 인쇄(print) 모양도. 마우스를 올린 모양(:hover)·열린 창은 보지 않는다.
import { createRequire } from "node:module";
import { resolve } from "node:path";
import { startServer } from "./server.mjs";
import { makeCaptures, makeLatest } from "./fixtures.mjs";

const { chromium } = createRequire(import.meta.url)("playwright");
const [A, B] = process.argv.slice(2).map((p) => resolve(p));
if (!A || !B) { console.error("쓰기: node e2e/style-diff.mjs <전 dist> <후 dist>"); process.exit(2); }

const VPS = [{ name: "pc", width: 1280, height: 800 }, { name: "wide", width: 1920, height: 1080 }, { name: "tablet", width: 768, height: 1024 }, { name: "phone", width: 390, height: 844 },
  // 낮은 화면(높이 520px 이하, 가로로 눕힌 휴대폰 등)은 페이지 흐름이라 따로 본다.
  { name: "low", width: 1280, height: 480 },
  // 종이(A4)는 약 700px 너비로 인쇄되므로, 인쇄 모양만 이 너비에서 따로 본다.
  { name: "paper", width: 700, height: 1000, printOnly: true }];
const HASHES = ["#today", "#today/todo", "#log", "#log/todo", "#log/past", "#log/flow", "#log/report",
  "#money", "#money/req", "#money/cash", "#money/in", "#money/pay", "#money/pchg", "#results", "#results/proj", "#results/pl", "#results/cost", "#results/clients",
  "#reports", "#closing", "#closing/pay", "#closing/law", "#data", "#data/checks", "#data/sources", "#data/upload",
  "#report/week", "#report/month", "#report/year", "#report/team", "#mgmt/week", "#mgmt/month",
  "#closing@sheet"];   // 「설명 한 장 인쇄」(body.print-sheet-on) 모양
// SD_ONLY="#money,#closing" 처럼 주면 그 주소만, SD_VP="pc" 처럼 주면 그 크기만 본다(고치는 중에 빨리 볼 때).
// SD_SHOT=폴더 이면 화면 사진(실제 화면 크기로 쪽 끝까지, 고정 틀이면 가장 큰 안쪽 칸 끝까지 한 화면씩)도 두 쪽에서 찍어 바이트로 견주고, 다르면 두 사진을 그 폴더에 남긴다(겉모양 대조).
const SHOT = process.env.SD_SHOT;
let shotDiffs = 0;
const ONLY = process.env.SD_ONLY?.split(","), VPONLY = process.env.SD_VP?.split(",");
const PRINT = new Set(["#report/week", "#report/month", "#report/year", "#report/team", "#mgmt/week", "#mgmt/month", "#closing@sheet"]);
const ONLY_PRINT = new Set(["#closing@sheet"]);
let sheet = null;   // 「설명 한 장 인쇄」 종이 HTML(sheetHtml)

const captures = makeCaptures(), latest = makeLatest();
const browser = await chromium.launch();
const [sa, sb] = await Promise.all([startServer(A), startServer(B)]);
let diffs = 0, checked = 0;
try {
  for (const vp of VPS.filter((v) => !VPONLY || VPONLY.includes(v.name))) {
    const [pa, pb] = await Promise.all([open(sa.url, vp), open(sb.url, vp)]);
    for (const h of HASHES.filter((x) => (!ONLY || ONLY.includes(x)) && (!vp.printOnly || PRINT.has(x))))
    for (const media of vp.printOnly || ONLY_PRINT.has(h) ? ["print"] : PRINT.has(h) ? ["screen", "print"] : ["screen"]) {
      const [ma, mb] = await Promise.all([pa, pb].map((p) => go(p, h, media)));
      checked++;
      if (SHOT) await shot(pa, pb, vp, h, media);
      const keys = [...new Set([...Object.keys(ma), ...Object.keys(mb)])].filter((k) => ma[k] !== mb[k]);
      if (!keys.length) { console.log(`✓ ${vp.name} ${h} ${media} (${Object.keys(ma).length}개 요소)`); continue; }
      diffs += keys.length;
      console.log(`✗ ${vp.name} ${h} ${media}: 다른 요소 ${keys.length}개`);
      // 크기·자리만 바뀐 요소(바뀐 자식을 품은 부모)는 뒤로 미루고, 다른 속성이 바뀐 요소(원인)를 먼저 보인다.
      const [da, db] = await Promise.all([pa, pb].map((p) => p.evaluate(detail, keys.slice(0, 400))));
      const SIZE = /^(block-size|inline-size|height|width|min-|max-|perspective-origin|transform-origin|inset-|top|bottom|left|right)/;
      const ch = (k) => (da[k] && db[k] ? Object.keys(da[k]).filter((p) => da[k][p] !== db[k][p]) : []);
      const cause = (k) => !da[k] || !db[k] || ch(k).some((p) => !SIZE.test(p.replace(/^::(before|after) /, "")));
      // SD_SHOW: 보일 요소 수(기본 8), SD_KEY: 요소 경로에 이 글자가 든 것만 보인다(원인 좁히기).
      const pick = keys.slice(0, 400).filter((k) => !process.env.SD_KEY || k.includes(process.env.SD_KEY));
      const show = [...pick.filter(cause), ...pick.filter((k) => !cause(k))].slice(0, +(process.env.SD_SHOW || 8));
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
if (!checked) { console.error("본 화면이 없습니다(SD_ONLY·SD_VP 를 확인)."); process.exit(2); }
if (SHOT) console.log(shotDiffs ? `\n화면 사진 다름: ${shotDiffs}장(${SHOT})` : `\n화면 사진: 모두 같음`);
console.log(diffs ? `\n다름: ${diffs}개 요소` : `\n같음: ${checked}개 화면, 모든 요소의 계산된 스타일이 같습니다.`);
process.exit(diffs ? 1 : 0);

async function shot(pa, pb, vp, h, media) {
  const { mkdirSync, writeFileSync } = await import("node:fs");
  // fullPage 사진은 화면 높이를 늘려 찍어 높이 조건(min-height 등)이 실제와 달라진다. 실제 화면 크기 그대로 쪽을 한 화면씩 내려가며 찍는다.
  const snaps = (p) => p.evaluate(() => Math.max(document.documentElement.scrollHeight, document.body.scrollHeight)).then(async (H) => {
    const out = [];
    for (let y = 0; y < H; y += vp.height) {
      await p.evaluate((y) => window.scrollTo(0, y), y);
      out.push(await p.screenshot({ animations: "disabled", caret: "hide" }));
    }
    await p.evaluate(() => window.scrollTo(0, 0));
    // 고정 틀(넓고 높은 화면)은 쪽이 아니라 안쪽 칸(.fit-scroll)이 구른다 — 가장 큰 칸도 한 화면씩 내려가며 찍는다.
    const inner = await p.evaluate(() => { const b = [...document.querySelectorAll(".fit-scroll")].filter((e) => e.offsetParent && e.scrollHeight > e.clientHeight + 1).sort((x, y) => y.clientHeight - x.clientHeight)[0];
      if (!b) return 0; b.setAttribute("data-sd-scroll", ""); return Math.ceil(b.scrollHeight / b.clientHeight); });
    for (let k = 1; k < inner; k++) {
      await p.evaluate((k) => { const b = document.querySelector("[data-sd-scroll]"); b.scrollTop = k * b.clientHeight; }, k);
      out.push(await p.screenshot({ animations: "disabled", caret: "hide" }));
    }
    if (inner) await p.evaluate(() => { const b = document.querySelector("[data-sd-scroll]"); b.scrollTop = 0; b.removeAttribute("data-sd-scroll"); });
    return out;
  });
  const [a, b] = await Promise.all([pa, pb].map(snaps));
  const i = a.length !== b.length ? Math.min(a.length, b.length) - 1 : a.findIndex((x, k) => !x.equals(b[k]));
  if (i < 0) { console.log(`  📷 같음 ${vp.name} ${h} ${media}`); return; }
  shotDiffs++;
  mkdirSync(SHOT, { recursive: true });
  const n = `${vp.name}_${h.replace(/[#/@]/g, "_")}_${media}_${i}`;
  writeFileSync(`${SHOT}/${n}_전.png`, a[i]); writeFileSync(`${SHOT}/${n}_후.png`, b[i]);
  console.log(`  📷 다름 ${vp.name} ${h} ${media} → ${n}${a.length !== b.length ? `(쪽 길이 다름 ${a.length}→${b.length}화면)` : ""}`);
}

async function open(url, vp) {
  const ctx = await browser.newContext({ viewport: { width: vp.width, height: vp.height }, locale: "ko-KR", timezoneId: "Asia/Seoul",
    ...(vp.name === "phone" ? { isMobile: true, hasTouch: true } : {}) });
  const page = await ctx.newPage();
  if (process.env.SD_LOOK) await page.addInitScript(() => { window.__sdLook = true; });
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

/** 「설명 한 장 인쇄」 종이 HTML. 배당 설명 시험(divprint.test.ts)과 같은 가짜 자료로 지금 소스에서 만든다. */
async function sheetHtml() {
  if (sheet) return sheet;
  const { build } = await import("esbuild");
  const src = `import { buildClosing } from "./web/src/closing/build"; import { dividendSheet } from "./web/src/closing/divprint";
const j = (da_date, no_acct, cd_acctit, nm_acctit, mn_bungae1, mn_bungae2) => ({ da_date, no_acct, cd_acctit, nm_acctit, mn_bungae1, mn_bungae2, nm_remark: "" });
const caps = { wehago_journal: { label: "분개장", parts: { a: { at: "x", rows: [
  j("20261105", "1", "10300", "보통예금", 500000000, 0), j("20261105", "1", "40100", "용역매출", 0, 500000000),
  j("20261110", "2", "81300", "접대비", 30000000, 0), j("20261110", "2", "10300", "보통예금", 0, 30000000)] } } },
  wehago_opening: { label: "초기이월", parts: { bsflist_01: { at: "x", rows: [{ cd_acctit: "37500", nm_acctit: "이월이익잉여금", mn_amt: 100000000 }] } } } };
const answers = { dv_big: "없음", dv_wage: "없음", dv_gift: "없음", dv_retire: "없음", shareholders: "가 / 100 / 아니오 / 30,000,000 / 0" };
export default dividendSheet(buildClosing(caps, answers, "20261130"));`;
  const out = await build({ stdin: { contents: src, resolveDir: resolve(import.meta.dirname, ".."), loader: "ts" }, bundle: true, write: false,
    platform: "node", format: "esm", logLevel: "error", loader: { ".css": "empty" }, define: { __EXPECTED_EXT_VERSION__: '"0"' } });
  sheet = (await import("data:text/javascript;base64," + Buffer.from(out.outputFiles[0].text).toString("base64"))).default;
  return sheet;
}

/** 주소로 가서 화면이 자리 잡은 뒤, 요소마다 계산된 스타일의 지문을 받는다(키 = 문서 안 위치). */
async function go(page, hash, media) {
  await page.emulateMedia({ media });
  await page.evaluate((h) => { location.hash = h.split("@")[0]; }, hash);
  if (hash.endsWith("@sheet")) {
    // 인쇄 창을 띄우지 않고, 인쇄하는 동안의 모양(#print-sheet 를 붙이고 body.print-sheet-on)을 그대로 만든다.
    // 가짜 자료에는 배당이 없어, 같은 종이(가짜 금액)를 두 쪽에 똑같이 붙인다. 견주는 것은 CSS 뿐이다.
    await page.evaluate((html) => {
      document.getElementById("print-sheet")?.remove();
      document.body.appendChild(Object.assign(document.createElement("div"), { id: "print-sheet", innerHTML: html }));
      document.body.classList.add("print-sheet-on");
    }, await sheetHtml());
  }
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
    // 속성 순서는 CSS 규칙 순서(사용자 정의 속성 --x 가 나온 차례)에 따라 바뀌므로 이름순으로 견준다.
    const sig = (cs) => { const a = []; for (let i = 0; i < cs.length; i++) a.push(cs[i] + ":" + cs.getPropertyValue(cs[i])); return a.sort().join(";"); };
    // SD_LOOK=1: 계산된 스타일 전부 대신 「보이는 것」만 견준다 — 자리·크기(getBoundingClientRect)와 그리는 속성.
    // 효과 없는 선언(블록 칸의 gap, 너비 0 인 테두리의 색 등)을 지운 정리를 확인할 때 쓴다.
    const LOOK = ["display", "visibility", "opacity", "color", "background-color", "background-image", "font-family", "font-size", "font-weight", "font-style",
      "text-decoration-line", "text-align", "text-overflow", "letter-spacing", "line-height", "cursor", "overflow-x", "overflow-y", "position", "z-index", "box-shadow", "outline-style",
      ...["top", "right", "bottom", "left"].flatMap((s) => [`border-${s}-width`, `border-${s}-style`])];
    const look = (el, cs) => { const r = el.getBoundingClientRect(); const a = [r.x, r.y, r.width, r.height].map((v) => v.toFixed(2)).concat(LOOK.map((p) => p + ":" + cs.getPropertyValue(p)));
      for (const s of ["top", "right", "bottom", "left"]) if (cs.getPropertyValue(`border-${s}-width`) !== "0px") a.push(`b${s}:` + cs.getPropertyValue(`border-${s}-color`));
      return a.join(";"); };
    const LOOKMODE = window.__sdLook;
    const walk = (el, key) => {
      // ::before·::after 는 content 가 있을 때만 그려지므로 그때만 본다(모든 요소에서 보면 세 배 느려짐).
      const pse = (p) => { const cs = getComputedStyle(el, p); return cs.content === "none" ? "" : LOOKMODE ? cs.content + LOOK.map((q) => cs.getPropertyValue(q)).join(";") : sig(cs); };
      out[key] = fnv((LOOKMODE ? look(el, getComputedStyle(el)) : sig(getComputedStyle(el))) + "|" + pse("::before") + "|" + pse("::after"));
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
